// O to-do do projeto como comando (/todo) e ferramentas do modelo, para ninguém editar o markdown à mão.
import type { Register } from "claude-code";

type On = Parameters<Register>[0];
type Api = Parameters<Parameters<On>[2]>[0];

interface TodoRun {
  readonly isDone: boolean;
  readonly text: string;
}

const TRUNCATED =
  "[saída cortada: o to-do é grande demais para mostrar inteiro; os últimos itens abertos ficaram de fora]";

async function runTodo($: Api, args: readonly string[]): Promise<TodoRun> {
  const argv: string[] = ["node", `${$.plugin.root}/hooks/todo-cli.mjs`, ...args];
  const result = await $.process.run(argv, { cwd: await $.session.cwd() });
  const isDone: boolean = result.exitCode === 0;
  const cut: string = isDone && result.isStdoutTruncated ? `\n${TRUNCATED}` : "";
  return { isDone, text: `${(isDone ? result.stdout : result.stderr).trim()}${cut}` };
}

/** "" lista; "add <texto>" anota; "edit <n> <texto>" troca; "done <n>" fecha; qualquer outro texto é anotado. */
export function commandArgs(typed: string): string[] {
  const [first = "", ...rest] = typed.trim().split(/\s+/);
  if (first === "" || first === "list") return ["list"];
  if (first === "done") return ["done", ...rest];
  if (first === "edit") return ["edit", rest[0] ?? "", rest.slice(1).join(" ")];
  return ["add", first === "add" ? rest.join(" ") : typed.trim()];
}

// Chamado pelo session.start de session-hooks.ts: o motor recusa dois session.start sem matcher.
export async function registerTodoSpecs($: Api): Promise<void> {
  await $.command.register({
    name: "todo",
    description: "To-do do projeto: lista, add <texto>, edit <n> <texto>, done <n>",
  });
  await $.tool.register({
    name: "list_todos",
    description: "Lists the open items of this project's personal to-do, numbered.",
    inputSchema: { type: "object", properties: {} },
    isReadOnly: true,
  });
  await registerWriteTools($);
}

async function registerWriteTools($: Api): Promise<void> {
  await $.tool.register({
    name: "add_todo",
    description:
      "Records work set aside for later in this project's personal to-do. A task goes to the project's tracker (GitHub issue, Jira) instead; use this for reminders or when there is no tracker.",
    inputSchema: {
      type: "object",
      properties: { text: { type: "string", description: "What is left, and where it came from." } },
      required: ["text"],
    },
  });
  await $.tool.register({
    name: "edit_todo",
    description: "Rewrites one open to-do item, by the number list_todos shows. Keeps its date and source.",
    inputSchema: {
      type: "object",
      properties: { number: { type: "integer" }, text: { type: "string" } },
      required: ["number", "text"],
    },
  });
  await $.tool.register({
    name: "done_todo",
    description: "Marks one open to-do item as done, by the number list_todos shows.",
    inputSchema: { type: "object", properties: { number: { type: "integer" } }, required: ["number"] },
  });
}

async function answer($: Api, args: readonly string[]): Promise<{ result: string } | { deny: string }> {
  const run: TodoRun = await runTodo($, args);
  return run.isDone ? { result: run.text } : { deny: run.text };
}

export function registerTodo(on: On): void {
  on("command.run", { command: "todo" }, async ($, e) => ({ text: (await runTodo($, commandArgs(e.args))).text }));

  // tool.call, e não tool.run: o Claude Code 2.1.323 (o do CI) não tem tool.run. Responder aqui dispensa a
  // pergunta de permissão, o mesmo que o PreToolUse já faz para o arquivo do to-do.
  on("tool.call", { tool: "mcp__thinkback-escopo__list_todos" }, ($) => answer($, ["list"]));
  on("tool.call", { tool: "mcp__thinkback-escopo__add_todo" }, ($, e) => answer($, ["add", String(e.text)]));
  on("tool.call", { tool: "mcp__thinkback-escopo__edit_todo" }, ($, e) =>
    answer($, ["edit", String(e.number), String(e.text)]),
  );
  on("tool.call", { tool: "mcp__thinkback-escopo__done_todo" }, ($, e) => answer($, ["done", String(e.number)]));
}
