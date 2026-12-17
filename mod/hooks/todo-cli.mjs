// Lista, anota e fecha itens do to-do do projeto da pasta atual. O mod não tem Node nem como importar o
// project-todo.mjs, então o /todo e as ferramentas chamam este arquivo: a regra do caminho fica num lugar só.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { claim, isLinked, todoPath } from "./project-todo.mjs";
import { PY_SPACE, splitLines, strip } from "./py-compat.mjs";

const OPEN_ITEM = new RegExp(`^(${PY_SPACE}*)- \\[ \\] `, "u");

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

/** @param {string} text @param {string} item @param {string} today @returns {string} */
export function add(text, item, today) {
  const oneLine = strip(item.replace(/\s+/gu, " "));
  if (oneLine === "") throw new Error("item vazio: informe o que falta fazer");
  const separator = text === "" || text.endsWith("\n") ? "" : "\n";
  return `${text}${separator}- [ ] ${today} ${oneLine}\n`;
}

/** Fecha o n-ésimo item aberto, na numeração do list. @param {string} text @param {string} number @param {string} today */
export function done(text, number, today) {
  const lines = text.split("\n");
  const open = lines.flatMap((line, index) => (OPEN_ITEM.test(line) ? [index] : []));
  const at = /^\d+$/u.test(number) ? open[Number(number) - 1] : undefined;
  if (at === undefined) throw new Error(`item ${JSON.stringify(number)} não existe: há ${open.length} aberto(s)`);
  lines[at] = `${(lines[at] ?? "").replace(OPEN_ITEM, "$1- [x] ").replace(/\r$/u, "")} done ${today}`;
  return lines.join("\n");
}

/** @param {string} path @param {string} text */
function save(path, text) {
  if (isLinked(path)) throw new Error(`${path} é um symlink: não gravo através dele`);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

/** @param {readonly string[]} args @param {string} cwd @param {NodeJS.ProcessEnv} env @param {string} today @returns {string} */
export function run(args, cwd, env, today) {
  const [action = "list", ...rest] = args;
  claim(cwd, env);
  const path = todoPath(cwd, env);
  const text = read(path);
  if (action === "list") return `${list(text)}\n(${path})`;
  if (action !== "add" && action !== "done") throw new Error(`ação ${JSON.stringify(action)}: use list, add ou done`);
  const next = action === "add" ? add(text, rest.join(" "), today) : done(text, rest[0] ?? "", today);
  save(path, next);
  return `${list(next)}\n(${path})`;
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
