// Lista, anota e fecha itens do to-do do projeto da pasta atual. O mod não tem Node nem como importar o
// project-todo.mjs, então o /todo e as ferramentas chamam este arquivo: a regra do caminho fica num lugar só.
import { chmodSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { claim, isLinked, todoPath } from "./project-todo.mjs";
import { PY_SPACE, splitLines, strip } from "./py-compat.mjs";
import { withLock } from "./todo-lock.mjs";

const OPEN_ITEM = new RegExp(`^(${PY_SPACE}*)- \\[ \\] `, "u");
// O começo que a edição preserva (caixa e data) e a origem no fim da linha.
const ITEM_HEAD = new RegExp(`^${PY_SPACE}*- \\[ \\] (?:\\d{4}-\\d{2}-\\d{2} )?`, "u");
const ITEM_SOURCE = / \(from [^()]*\)$/u;

/** @param {string} path @returns {string} */
function read(path) {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === "ENOENT") return "";
    throw error;
  }
}

/** @param {string} text @returns {string} */
export function list(text) {
  const open = splitLines(text).filter((line) => OPEN_ITEM.test(line));
  if (open.length === 0) return "nenhum item aberto";
  return open.map((line, index) => `${index + 1}. ${strip(line.replace(OPEN_ITEM, ""))}`).join("\n");
}

/** @param {string} item @returns {string} */
function singleLine(item) {
  const oneLine = strip(item.replace(/\s+/gu, " "));
  if (oneLine === "") throw new Error("item vazio: informe o que falta fazer");
  return oneLine;
}

/** @param {string} text @param {string} item @param {string} today @returns {string} */
export function add(text, item, today) {
  const oneLine = singleLine(item);
  const separator = text === "" || text.endsWith("\n") ? "" : "\n";
  return `${text}${separator}- [ ] ${today} ${oneLine}\n`;
}

/** Fecha o n-ésimo item aberto, na numeração do list. @param {string} text @param {string} number @param {string} today */
export function done(text, number, today) {
  return rewrite(text, number, (line) => `${line.replace(OPEN_ITEM, "$1- [x] ")} done ${today}`);
}

/** Troca o texto do n-ésimo item aberto, mantendo a data e, se o texto novo não trouxer outra, a origem. @param {string} text @param {string} number @param {string} item */
export function edit(text, number, item) {
  const oneLine = singleLine(item);
  return rewrite(text, number, (line) => {
    const source = oneLine.includes("(from ") ? "" : (ITEM_SOURCE.exec(line)?.[0] ?? "");
    return `${ITEM_HEAD.exec(line)?.[0] ?? ""}${oneLine}${source}`;
  });
}

/** @param {string} text @param {string} number @param {(line: string) => string} change @returns {string} */
function rewrite(text, number, change) {
  const lines = text.split("\n");
  const open = lines.flatMap((line, index) => (OPEN_ITEM.test(line) ? [index] : []));
  const at = /^\d+$/u.test(number) ? open[Number(number) - 1] : undefined;
  if (at === undefined) throw new Error(`item ${JSON.stringify(number)} não existe: há ${open.length} aberto(s)`);
  lines[at] = change((lines[at] ?? "").replace(/\r$/u, ""));
  return lines.join("\n");
}

/** @param {string} path @returns {number | undefined} */
function modeOf(path) {
  try {
    return statSync(path).mode & 0o777;
  } catch {
    return undefined;
  }
}

// Arquivo novo e rename: quem lista ao mesmo tempo nunca vê o to-do pela metade. O novo nasce privado e
// fica com a permissão do antigo (chmod 600 não vira 644); to-do sem arquivo ainda é pessoal: 600.
/** @param {string} path @param {string} text */
function save(path, text) {
  const temporary = `${path}.${process.pid}.tmp`;
  const mode = modeOf(path);
  writeFileSync(temporary, text, { flag: "wx", mode: 0o600 });
  if (mode !== undefined) chmodSync(temporary, mode);
  renameSync(temporary, path);
}

/** @param {string} action @param {string} text @param {string[]} rest @param {string} today @returns {string} */
function changed(action, text, rest, today) {
  const [first = "", ...others] = rest;
  if (action === "add") return add(text, rest.join(" "), today);
  if (action === "done") return done(text, first, today);
  if (action === "edit") return edit(text, first, others.join(" "));
  throw new Error(`ação ${JSON.stringify(action)}: use list, add, edit ou done`);
}

/** @param {readonly string[]} args @param {string} cwd @param {NodeJS.ProcessEnv} env @param {string} today @returns {string} */
export function run(args, cwd, env, today) {
  const [action = "list", ...rest] = args;
  claim(cwd, env);
  const path = todoPath(cwd, env);
  if (isLinked(path)) throw new Error(`${path} passa por um symlink: não leio nem gravo através dele`);
  const shown = (/** @type {string} */ text) => `${list(text)}\n(${path})`;
  if (action === "list") return shown(read(path));
  return withLock(path, () => {
    const next = changed(action, read(path), rest, today);
    save(path, next);
    return shown(next);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const today = new Date().toLocaleDateString("sv-SE");
    process.stdout.write(`${run(process.argv.slice(2), process.cwd(), process.env, today)}\n`);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
