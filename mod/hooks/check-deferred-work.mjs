// Hook Stop: barra o fim do turno que adia trabalho sem deixar registro.
//
// A regra "Deferred work" do Stack Focus sozinha não bastou: só 6% dos adiamentos tinham registro
// (docs/GOALS.md, G6), e no Sussurro (2026-11-20) seis achados de revisão ficaram numa seção
// "Fica para depois" da descrição do PR. O hook lê o turno atual no transcript e, se o texto
// adia algo sem registro onde o usuário anota trabalho futuro (issue, ticket, item na lista de
// to-do) no mesmo turno, devolve "block" uma única vez. A lista de tarefas da própria sessão não
// conta: some com a sessão. Tarefa vai para o tracker; lembrete, ou tarefa sem tracker, para o
// to-do do projeto (project-todo.mjs).
// Qualquer falha de leitura sai sem bloquear: o hook nunca pode travar a sessão.
// Porte em JavaScript puro de check_deferred_work.py (communication-stack); tipos em check-deferred-work.d.mts.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isNegated } from "./deferral-negation.mjs";
import {
  decodeStrict,
  get,
  isDict,
  iterate,
  orEmpty,
  orFallback,
  pyRepr,
  pyStr,
  PY_SPACE as S,
  splitLines,
  truthy,
  WORD_END,
  WORD_START,
} from "./py-compat.mjs";

// O módulo irmão entra por import dinâmico: quebrado, não pode derrubar a checagem nem a sessão.
/** @type {((cwd: string, env: NodeJS.ProcessEnv) => string) | undefined} */
let todoPath;
try {
  ({ todoPath } = await import("./project-todo.mjs"));
} catch {
  todoPath = undefined;
}

// \b e \s do re do Python (Unicode) emulados por WORD_START, WORD_END e PY_SPACE: "próximo" e "à parte" valem.
const DEFERRAL_ALTERNATIVES = [
  `fica(?:m)?${S}+(?:para|pra)${S}+depois|deix(?:o|a|amos|ar)${S}+(?:isso${S}+|isto${S}+)?(?:para|pra)${S}+depois`,
  `|(?:para|pra|num|em)${S}+(?:um${S}+)?(?:próximo|proximo|outro)${S}+PR|PR${S}+(?:separado|à${S}+parte|futuro)`,
  `|fora${S}+do${S}+escopo`,
  `|follow-?up${S}+PR|next${S}+PR|separate${S}+PR|future${S}+PR|out${S}+of${S}+scope`,
  `|(?:do|fix|handle|address|tackle)${S}+(?:this|these|that|them|it)${S}+later|for${S}+later|left${S}+for${S}+later`,
].join("");
export const DEFERRAL = new RegExp(`${WORD_START}(?:${DEFERRAL_ALTERNATIVES})${WORD_END}`, "iu");
// Corpo da classe PY_SPACE, para entrar em [^/\s]; \p{Nd} é o \d Unicode do Python.
const SP = S.slice(1, -1);
// Host inteiro (notgithub.com não vale) e id do item: link pela metade não é registro.
const LINK_START = "(?<![\\p{L}\\p{N}.-])(?:www\\.|app\\.)?";
const ITEM_ID = "[A-Za-z0-9]";
// Depois do número, nada que o cole a letras ou dígitos: "issues/9fake" não é a issue 9.
const ID_END = "(?![\\p{L}\\p{N}])";
const RECORD_LINK = new RegExp(
  `${LINK_START}(?:${[
    `github\\.com/[^/${SP}]+/[^/${SP}]+/issues/\\p{Nd}+${ID_END}`,
    // gitlab.<qualquer coisa> vale (self-hosted); gitlab.com.<outro domínio> não, fora gitlab.com.br e afins.
    `gitlab\\.(?!com\\.(?![a-z]{2}/))[A-Za-z0-9.-]+(?::\\p{Nd}+)?/(?:[^${SP}]*/)?-/issues/\\p{Nd}+${ID_END}`,
    `(?:[\\p{L}\\p{N}-]+\\.)*atlassian\\.net/browse/[A-Z][A-Z0-9]+-\\p{Nd}+${ID_END}`,
    // Linear: chave do time e número (ENG-123).
    `linear\\.app/[^${SP}]*/issue/[A-Za-z][A-Za-z0-9]*-\\p{Nd}+`,
    `todoist\\.com/[^${SP}]*task/${ITEM_ID}`,
    // Trello: link curto de 8 caracteres, ou o id completo de 24 hexadecimais.
    `trello\\.com/c/(?:[A-Za-z0-9]{8}|[0-9a-f]{24})(?![A-Za-z0-9])`,
    // Microsoft To Do: só a rota de uma tarefa (/tasks/id/<id>) é registro; /tasks e /tasks/inbox não.
    `to-do\\.(?:office|live)\\.com/tasks/id/[A-Za-z0-9_=-]+`,
  ].join("|")})`,
  "u",
);
// Só no começo de um comando (linha, &&, ;, |, $( ), com variáveis antes): citar o comando não é criar issue.
const RECORD_COMMAND = /(?:^|[;&|\n(])\s*(?:[A-Za-z_]\w*=[^\s;&|]*\s+)*(?:gh|glab|jira)\s+issue\s+create\b/;
// Texto entre aspas some antes de procurar o comando: "echo 'a; gh issue create'" só executa o echo.
const QUOTED = /'[^']*'|"(?:[^"\\]|\\.)*"/gu;
// "echo a\; gh issue create": o separador com barra invertida é argumento do echo.
const ESCAPED = /\\[\s\S]/gu;
const RECORD_TOOL = new RegExp(
  `create[^\\n]?(?:jira)?[^\\n]?issue|issue[^\\n]?create|add_list_record|(?:add|create)[^\\n]?(?:task|todo|reminder|card)${WORD_END}`,
  "iu",
);
// Ferramentas da própria sessão (lista de tarefas, plano, card de sessão): somem com a sessão.
// O \n? antes do $ é o $ do Python, que aceita uma quebra de linha final.
const SESSION_TOOL = /^(?:TodoWrite|TaskCreate|TaskUpdate)\n?$|^mcp__ccd_/u;
const BACKLOG_FILE = /(?:backlog|todo)[^/]*\.md\n?$/iu;
const PR_COMMAND = new RegExp(`${WORD_START}gh${S}+pr${S}+(?:create|edit|comment)${WORD_END}`, "u");
const CODE = /```[\s\S]*?```|`[^`\n]*`/gu;

/** O primeiro adiamento que o texto afirma, ou null. @param {string} text */
export function assertedDeferral(text) {
  const all = new RegExp(DEFERRAL.source, "giu");
  return [...text.matchAll(all)].find((found) => !isNegated(text, found.index)) ?? null;
}

/** @param {string} phrase @param {string} todo */
function reason(phrase, todo) {
  return (
    `Deferred work without a record: this turn sets work aside (${pyRepr(phrase)}) but recorded it ` +
    "nowhere the user tracks later work. A list in a PR description, a commit, a code comment, " +
    "this report or the session task list is not a record: it is gone once the PR or session " +
    "closes. Record each item now: a task goes to the project's tracker (GitHub issue, Jira " +
    "ticket; in your own repo, create the issue); with no tracker, or for a reminder that is not " +
    `a task, add a line to the project to-do ${todo} (add_todo tool, when available). Cite the links or the file in the report. If ` +
    "the tracker is shared or unclear, show the ready-to-create title and body and ask where, in " +
    "the closing line. If nothing was actually set aside, finish as is."
  );
}

/** @param {unknown} entry @returns {unknown} */
function contentOf(entry) {
  return get(orEmpty(get(entry, "message")), "content");
}

/** @param {unknown} entry */
function isRealPrompt(entry) {
  // isMeta: contexto injetado (aviso, system-reminder) no meio do turno, não prompt da pessoa.
  if (get(entry, "type") !== "user" || truthy(get(entry, "isMeta")) || truthy(get(entry, "isSidechain"))) return false;
  const content = contentOf(entry);
  if (typeof content === "string") return true;
  // Imagem ou documento sem texto também é prompt; só o resultado de ferramenta não abre turno.
  return Array.isArray(content) && content.some((block) => get(block, "type") !== "tool_result");
}

/** @param {unknown} entry @returns {Map<unknown, boolean>} */
function toolFailures(entry) {
  const content = contentOf(entry);
  if (!Array.isArray(content)) return new Map();
  const results = content.filter((block) => get(block, "type") === "tool_result");
  return new Map(results.map((block) => [get(block, "tool_use_id", ""), truthy(get(block, "is_error"))]));
}

/** @param {string} line @returns {{ entry: unknown } | undefined} */
function parseLine(line) {
  try {
    return { entry: JSON.parse(line) };
  } catch {
    return undefined;
  }
}

/** @typedef {{ turn: unknown[], failed: Map<unknown, boolean> }} TurnState */

/** @param {TurnState} state @param {unknown} entry @returns {TurnState} */
function step(state, entry) {
  if (truthy(get(entry, "isSidechain"))) return state;
  if (get(entry, "type") === "assistant") state.turn.push(entry);
  else if (get(entry, "type") === "user") for (const [id, error] of toolFailures(entry)) state.failed.set(id, error);
  return state;
}

// De trás para a frente até o último prompt: o hook roda a cada turno e o transcript só cresce.
/** @param {readonly string[]} lines @returns {unknown[]} */
function entriesSincePrompt(lines) {
  /** @type {unknown[]} */
  const tail = [];
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const parsed = parseLine(lines[index] ?? "");
    if (parsed === undefined) continue;
    if (isRealPrompt(parsed.entry)) break;
    tail.push(parsed.entry);
  }
  return tail.reverse();
}

/** Mensagens do assistente no turno atual e, por tool_use_id, se o resultado deu erro. @param {readonly string[]} lines */
export function currentTurn(lines) {
  /** @type {TurnState} */
  const empty = { turn: [], failed: new Map() };
  return entriesSincePrompt(lines).reduce(step, empty);
}

/** @param {readonly unknown[]} turn @returns {unknown[]} */
function blocksOf(turn) {
  return turn.flatMap((entry) => iterate(orFallback(contentOf(entry), [])));
}

// block.get(key, ""), que o Python depois usa como str: outro tipo lança e o hook sai calado.
/** @param {unknown} block @param {string} key */
function textField(block, key) {
  const value = get(block, key, "");
  if (typeof value !== "string") throw new TypeError(`${key} não é texto`);
  return value;
}

/** @param {unknown} block */
function toolRecords(block) {
  const name = textField(block, "name");
  const input = orEmpty(get(block, "input"));
  if (SESSION_TOOL.test(name)) return false;
  if (RECORD_TOOL.test(name)) return true;
  if (["Write", "Edit", "MultiEdit"].includes(name) && BACKLOG_FILE.test(pyStr(get(input, "file_path", ""))))
    return true;
  return RECORD_COMMAND.test(
    pyStr(get(input, "command", ""))
      .replace(ESCAPED, " ")
      .replace(QUOTED, '""'),
  );
}

/** @param {readonly unknown[]} turn @param {Map<unknown, boolean>} failed @param {string} text */
function turnRecords(turn, failed, text) {
  // Link de exemplo em código não é registro: o mesmo recorte que decide() faz para achar o adiamento.
  if (RECORD_LINK.test(text.replace(CODE, " "))) return true;
  // Só conta a chamada que voltou sem erro: escrita negada ou comando que falhou não registrou nada.
  return blocksOf(turn).some(
    (block) => get(block, "type") === "tool_use" && failed.get(get(block, "id", "")) === false && toolRecords(block),
  );
}

/** Texto que o agente publica por ferramenta (corpo de PR), onde o adiamento também se esconde. @param {unknown} block */
function authoredProse(block) {
  const input = orEmpty(get(block, "input"));
  const parts = ["body", "description"].map((key) => pyStr(get(input, key, "")));
  const command = pyStr(get(input, "command", ""));
  if (PR_COMMAND.test(command)) parts.push(command);
  return parts.filter((part) => part !== "").join("\n");
}

// Path(payload["transcript_path"]).read_text(): só chave ausente, caminho inválido ou erro de disco caem no
// fallback; UTF-8 inválido lança, como no Python, e o hook sai calado.
/** @param {unknown} payload @returns {string[] | undefined} */
function transcriptLines(payload) {
  const path = get(payload, "transcript_path");
  if (typeof path !== "string") return undefined;
  /** @type {Buffer} */
  let bytes;
  try {
    bytes = readFileSync(path === "" ? "." : path);
  } catch {
    return undefined;
  }
  return splitLines(decodeStrict(bytes));
}

/** @param {unknown} payload @returns {{ turn: unknown[], failed: Map<unknown, boolean>, text: string }} */
export function readTurn(payload) {
  // No Stop, o transcript às vezes ainda não tem a resposta final gravada (visto no /verify);
  // last_assistant_message do payload sempre tem, então entra junto.
  const last = pyStr(orFallback(get(payload, "last_assistant_message"), ""));
  const lines = transcriptLines(payload);
  if (lines === undefined) return { turn: [], failed: new Map(), text: last };
  const { turn, failed } = currentTurn(lines);
  const blocks = blocksOf(turn).filter((block) =>
    ["text", "tool_use"].includes(/** @type {string} */ (get(block, "type"))),
  );
  const texts = blocks.map((block) =>
    get(block, "type") === "text" ? textField(block, "text") : authoredProse(block),
  );
  return { turn, failed, text: [...texts, last].join("\n") };
}

/** @param {unknown} payload @param {NodeJS.ProcessEnv} env */
function todoOf(payload, env) {
  const cwd = get(payload, "cwd");
  if (typeof cwd !== "string" || todoPath === undefined)
    return "file (~/.local/share/claude-project-todo/<project>/todo.md)";
  return todoPath(cwd, env);
}

/** @param {unknown} payload @param {NodeJS.ProcessEnv} [env] @returns {{ decision: "block", reason: string } | null} */
export function decide(payload, env = process.env) {
  // stop_hook_active: o hook já barrou uma vez neste fim de turno; barrar de novo vira loop.
  if (truthy(get(payload, "stop_hook_active"))) return null;
  const { turn, failed, text } = readTurn(payload);
  const found = assertedDeferral(text.replace(CODE, " "));
  if (!found || turnRecords(turn, failed, text)) return null;
  return { decision: "block", reason: reason(found[0], todoOf(payload, env)) };
}

/** O que o hook imprime para a entrada crua do stdin. @param {string} raw @param {NodeJS.ProcessEnv} env */
export function answer(raw, env) {
  try {
    const payload = JSON.parse(raw);
    const decision = isDict(payload) ? decide(payload, env) : null;
    return decision ? `${JSON.stringify(decision)}\n` : "";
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

if (process.argv[1] === fileURLToPath(import.meta.url)) process.stdout.write(answer(readStdin(), process.env));
