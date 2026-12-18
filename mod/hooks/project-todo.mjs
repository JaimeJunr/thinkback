// To-do do projeto: um arquivo por repo em ~/.local/share/claude-project-todo/<pasta>/todo.md.
//
// Fica fora de qualquer pasta versionada: a memory/ do projeto em ~/.claude/projects às vezes é
// versionada com o time (repos *-context), e o to-do é pessoal. É o mesmo arquivo para todas as
// worktrees e subpastas do repo. Fora da pasta de trabalho o Claude Code pede permissão para ler e
// gravar; o hook PreToolUse (modo "allow") libera só o to-do do projeto da sessão. Em ~/.claude isso
// não funciona: lá o arquivo é "sensível" e nem o "allow" passa (testado em 2026-11-20).
// Uso: o que só precisa ser lembrado no projeto vai sempre para cá; tarefa vai para o tracker
// (issue, Jira) e só vem para cá quando o projeto não tem tracker.
// SessionStart: imprime onde fica o arquivo e os itens abertos. Qualquer falha sai calada.
// Porte em JavaScript puro de project_todo.py (communication-stack); os tipos ficam em project-todo.d.mts.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { posix } from "node:path";
import { fileURLToPath } from "node:url";
import { decodeStrict, get, isDict, orEmpty, PY_SPACE, pyStr, splitLines, strip, truthy } from "./py-compat.mjs";

export const MAX_LISTED = 10;
const OPEN_ITEM = new RegExp(`^${PY_SPACE}*- \\[ \\] `, "u");
const FILE_TOOLS = ["Read", "Write", "Edit", "MultiEdit"];
const TODO_TOOL = /^mcp__thinkback-escopo__(?:list_todos|add_todo|edit_todo|done_todo)$/u;
// Guarda de quem é a pasta: a codificação troca todo sinal por hífen, e "foo.bar" e "foo-bar" colidem.
const OWNER_FILE = "project-root";

/** @param {string} path @param {string} status */
function usage(path, status) {
  return (
    `Project to-do: ${path} (${status}). Prefer the list_todos, add_todo, edit_todo and done_todo tools ` +
    `(thinkback-escopo) when they are available. Use it for work set aside for later in this project: ` +
    "a reminder that is not a task always goes here; a task goes to the project's tracker " +
    "(GitHub issue, Jira ticket) and comes here only when there is none. One line per item: " +
    "`- [ ] YYYY-MM-DD <what is left> (from <PR, session or file>)`. When an item is done, " +
    "change it to `- [x]` and append `done YYYY-MM-DD`; never delete it. Use Read, Write and Edit " +
    "on this file (no permission prompt), not Bash."
  );
}

// str(Path(x)) do pathlib: junta barras repetidas, tira "." e a barra final, mas não resolve "..".
/** @param {string} path */
export function purePath(path) {
  const parts = path.split("/").filter((part) => part !== "" && part !== ".");
  const root = path.startsWith("//") && !path.startsWith("///") ? "//" : path.startsWith("/") ? "/" : "";
  return root + parts.join("/") || ".";
}

/** Pasta principal do repositório (a mesma para worktrees); fora do git, a própria pasta. @param {string} cwd @param {NodeJS.ProcessEnv} env */
export function projectRoot(cwd, env) {
  const args = ["rev-parse", "--path-format=absolute", "--git-common-dir"];
  const common = spawnSync("git", args, { cwd, env, encoding: "utf8", timeout: 5000 });
  const out = strip(common.stdout ?? "");
  if (common.error || common.status !== 0 || out === "") return purePath(cwd);
  const gitDir = purePath(out);
  return posix.basename(gitDir) === ".git" ? posix.dirname(gitDir) : gitDir;
}

// Mesmo nome de pasta que o Claude Code usa em ~/.claude/projects para o projeto: cada code point fora de
// [A-Za-z0-9] vira um hífen ("Portfólio" -> "Portf-lio"). As pastas já gravadas dependem disto.
/** @param {string} path */
export function encodeProject(path) {
  return path.replace(/[^A-Za-z0-9]/gu, "-");
}

// Path.home() / ".local" / "share": com HOME vazio o pathlib cai na raiz ("/").
/** @param {NodeJS.ProcessEnv} env */
function dataHome(env) {
  const home = env.HOME ?? homedir();
  return env.XDG_DATA_HOME || `${(home || "/").replace(/\/+$/, "")}/.local/share`;
}

/** @param {string} cwd @param {NodeJS.ProcessEnv} [env] */
export function todoPath(cwd, env = process.env) {
  return `${projectFolder(projectRoot(purePath(cwd), env), env)}/todo.md`;
}

/** @param {string} folder @returns {string | undefined} */
function ownerOf(folder) {
  try {
    return readFileSync(`${folder}/${OWNER_FILE}`, "utf8");
  } catch {
    return undefined;
  }
}

// A pasta antiga fica com o primeiro projeto que a marcar; um segundo com o mesmo nome ganha um sufixo.
/** @param {string} root @param {NodeJS.ProcessEnv} env */
function projectFolder(root, env) {
  const base = purePath(`${dataHome(env)}/claude-project-todo/${encodeProject(root)}`);
  const owner = ownerOf(base);
  if (owner === undefined || owner === root) return base;
  return `${base}-${createHash("sha256").update(root).digest("hex").slice(0, 8)}`;
}

/** Marca a pasta como deste projeto, se ainda não tiver dono. @param {string} cwd @param {NodeJS.ProcessEnv} env */
export function claim(cwd, env) {
  const root = projectRoot(purePath(cwd), env);
  const folder = projectFolder(root, env);
  if (isLinked(`${folder}/${OWNER_FILE}`)) return; // não grava através de symlink
  try {
    mkdirSync(folder, { recursive: true });
    writeFileSync(`${folder}/${OWNER_FILE}`, root, { flag: "wx" });
  } catch {
    // já marcada, ou disco só de leitura: o to-do segue no mesmo caminho
  }
}

/** @param {string} path @returns {string | undefined} */
function readTodo(path) {
  try {
    return decodeStrict(readFileSync(path));
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === "ENOENT") return undefined;
    throw error;
  }
}

/** @param {string} cwd @param {NodeJS.ProcessEnv} env */
export function sessionContext(cwd, env) {
  claim(cwd, env);
  const path = todoPath(cwd, env);
  if (isLinked(path)) return `Project to-do: ${path} is behind a symlink, so it is not read or written.`;
  const text = readTodo(path);
  if (text === undefined) return usage(path, "no file yet; create it with the first item");
  const items = splitLines(text)
    .filter((line) => OPEN_ITEM.test(line))
    .map(strip);
  const more = items.length > MAX_LISTED ? [`+${items.length - MAX_LISTED} more in the file`] : [];
  return [usage(path, `${items.length} open`), ...items.slice(0, MAX_LISTED), ...more].join("\n");
}

// os.path.normpath(os.path.expanduser(x)): resolve "." e ".." no texto, sem olhar o disco.
/** @param {string} path @param {NodeJS.ProcessEnv} env */
function normalized(path, env) {
  const expanded = path === "~" || path.startsWith("~/") ? `${env.HOME ?? homedir()}${path.slice(1)}` : path;
  const normal = posix.normalize(expanded);
  return normal.length > 1 && normal.endsWith("/") ? normal.slice(0, -1) : normal;
}

// Um symlink no to-do, na pasta do projeto ou em claude-project-todo levaria a leitura e a gravação para
// outro arquivo. Acima disso é configuração da pessoa (~/.local em outro disco, por exemplo) e vale.
/** @param {string} path */
export function isLinked(path) {
  const folder = posix.dirname(path);
  return [path, folder, posix.dirname(folder)].some((part) => {
    try {
      return lstatSync(part).isSymbolicLink();
    } catch (error) {
      return /** @type {NodeJS.ErrnoException} */ (error).code !== "ENOENT";
    }
  });
}

/** PreToolUse: libera ler e gravar só o to-do do projeto desta sessão, caminho normalizado. @param {unknown} payload @param {NodeJS.ProcessEnv} env */
export function allows(payload, env) {
  const tool = /** @type {string} */ (get(payload, "tool_name"));
  // As ferramentas do plugin só mexem no to-do do projeto, e recusam symlink por conta própria.
  if (TODO_TOOL.test(tool)) return true;
  if (!FILE_TOOLS.includes(tool)) return false;
  const target = get(orEmpty(get(payload, "tool_input")), "file_path");
  if (!truthy(target)) return false;
  const wanted = normalized(pyStr(target), env);
  // Antes de procurar o projeto (um git por chamada): fora da pasta dos to-dos, não é o to-do de ninguém.
  if (!wanted.startsWith(`${normalized(dataHome(env), env).replace(/\/$/, "")}/claude-project-todo/`)) return false;
  const expected = todoPath(cwdOf(payload), env);
  return wanted === normalized(expected, env) && !isLinked(expected);
}

// payload["cwd"]: sem a chave, ou com algo que não é caminho, o Python lança e o hook sai calado.
/** @param {unknown} payload @returns {string} */
function cwdOf(payload) {
  const cwd = get(payload, "cwd");
  if (typeof cwd !== "string") throw new TypeError("cwd ausente");
  return cwd;
}

/** @param {string} path */
function isDirectory(path) {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** @param {string} mode @param {unknown} payload @param {NodeJS.ProcessEnv} env @returns {object | null} */
export function respond(mode, payload, env) {
  if (mode === "allow") {
    if (!allows(payload, env)) return null;
    const reason = "project to-do (thinkback)";
    return {
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "allow",
        permissionDecisionReason: reason,
      },
    };
  }
  const cwd = purePath(cwdOf(payload));
  if (!isDirectory(cwd)) return null;
  return { hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: sessionContext(cwd, env) } };
}

/** O que o hook imprime para a entrada crua do stdin: a linha JSON, ou "" para não fazer nada. @param {string} raw @param {string} mode @param {NodeJS.ProcessEnv} env */
export function answer(raw, mode, env) {
  try {
    const payload = JSON.parse(raw);
    const decision = respond(mode, payload, env);
    return decision && isDict(decision) ? `${JSON.stringify(decision)}\n` : "";
  } catch {
    return ""; // o hook nunca pode quebrar a sessão
  }
}

/** @returns {string} */
function readStdin() {
  try {
    return decodeStrict(readFileSync(0));
  } catch {
    return "";
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.stdout.write(answer(readStdin(), process.argv[2] ?? "session", process.env));
