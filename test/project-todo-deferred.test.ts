import { afterEach, beforeEach, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Decision, decide } from "../mod/hooks/check-deferred-work.mjs";
import {
  assistantText,
  assistantTool,
  type Entry,
  metaNotice,
  type Sandbox,
  SUSSURRO_REPORT,
  sandbox,
  toolResult,
  userPrompt,
} from "./project-todo-fixtures";

// O hook Stop barra o fim do turno que adia trabalho sem deixar registro (issue, ticket, to-do).
let box: Sandbox;
beforeEach((): void => {
  box = sandbox();
});
afterEach((): void => box.done());

function runHook(entries: readonly Entry[], stopHookActive = false, extra: object = {}): Decision | null {
  const transcript: string = join(box.tmp, "t.jsonl");
  writeFileSync(transcript, entries.map((entry: Entry): string => `${JSON.stringify(entry)}\n`).join(""));
  const payload = { session_id: "s1", hook_event_name: "Stop", transcript_path: transcript, ...extra };
  return decide({ ...payload, stop_hook_active: stopHookActive }, box.env);
}

export function expectBlocks(decision: Decision | null): void {
  expect(decision?.decision).toBe("block");
  expect(decision?.reason).toContain("not a record");
}

test("barra o caso do Sussurro", (): void => {
  expectBlocks(
    runHook([
      userPrompt("Open with gh"),
      assistantTool("Bash", { command: "gh pr create --body x" }),
      toolResult("https://github.com/o/r/pull/8"),
      assistantText(SUSSURRO_REPORT),
    ]),
  );
});

test("barra adiamento em inglês e em português", (): void => {
  const phrases = [
    "We can handle these in a follow-up PR.",
    "That is out of scope; next PR.",
    "I'll fix them later.",
    "Deixo isso para um próximo PR.",
    "Fica fora do escopo.",
  ];
  for (const phrase of phrases) expectBlocks(runHook([userPrompt("go"), assistantText(phrase)]));
});

test("passa quando uma issue foi criada no turno", (): void => {
  const create = assistantTool("Bash", { command: "gh issue create --title x" });
  const done = toolResult("https://github.com/o/r/issues/9");
  expect(runHook([userPrompt("go"), create, done, assistantText(SUSSURRO_REPORT)])).toBeNull();
});

test("passa quando o relatório linka uma issue", (): void => {
  const text = `${SUSSURRO_REPORT}\nRecorded in https://github.com/o/r/issues/9 and https://x.atlassian.net/browse/CAP-1`;
  expect(runHook([userPrompt("go"), assistantText(text)])).toBeNull();
});

test("passa quando usou ferramenta de tracker ou arquivo de backlog", (): void => {
  const tools: readonly (readonly [string, object])[] = [
    ["mcp__atlassian__createJiraIssue", { summary: "x" }],
    ["Edit", { file_path: "/repo/BACKLOG.md", old_string: "a", new_string: "b" }],
    ["Write", { file_path: "/repo/docs/backlog.md", content: "x" }],
  ];
  for (const [name, input] of tools) {
    const entries = [userPrompt("go"), assistantTool(name, input), toolResult("ok"), assistantText(SUSSURRO_REPORT)];
    expect(runHook(entries)).toBeNull();
  }
});

test("passa quando usou app de to-do", (): void => {
  for (const name of ["mcp__todoist__add_task", "mcp__microsoft-todo__create_task", "mcp__trello__add_card"]) {
    const entries = [userPrompt("go"), assistantTool(name, { content: "x" }), toolResult("ok")];
    expect(runHook([...entries, assistantText(SUSSURRO_REPORT)])).toBeNull();
  }
});

test("passa quando o relatório linka um item de to-do", (): void => {
  for (const link of ["https://app.todoist.com/app/task/abc-123", "https://trello.com/c/AbC12345/9-x"]) {
    expect(runHook([userPrompt("go"), assistantText(`${SUSSURRO_REPORT}\n${link}`)])).toBeNull();
  }
});

test("a lista de tarefas do próprio agente não é registro", (): void => {
  // Lista de tarefas da sessão e card de sessão somem com a sessão: o usuário não vê depois.
  const sessionTools = ["TodoWrite", "TaskCreate", "mcp__ccd_turn__update_plan", "mcp__ccd_session__start_session"];
  // mcp__ccd_turn__create_task casaria como ferramenta de to-do: o filtro de sessão vem antes.
  for (const name of [...sessionTools, "mcp__ccd_turn__create_task"]) {
    const entries = [userPrompt("go"), assistantTool(name, { items: [] }), toolResult("ok")];
    expectBlocks(runHook([...entries, assistantText(SUSSURRO_REPORT)]));
  }
});

test("registro que falhou não é registro", (): void => {
  // Apontado pelo Codex no PR 17: tool_use com tool_result is_error não criou nada.
  const tools: readonly (readonly [string, object])[] = [
    ["Write", { file_path: "/repo/BACKLOG.md", content: "x" }],
    ["Bash", { command: "gh issue create --title x" }],
  ];
  for (const [name, input] of tools) {
    const failed = [assistantTool(name, input), toolResult("permission denied", true)];
    expectBlocks(runHook([userPrompt("go"), ...failed, assistantText("I will fix them later; the record failed.")]));
  }
});

test("barra adiamento escrito só no corpo do PR", (): void => {
  // Apontado pelo Codex no PR 17: o caso B9 com a lista só no corpo do PR e a resposta só com o link.
  const body = "## What\nx\n\n## Fica para depois\n- testes do capture.rs";
  const tools: readonly (readonly [string, object])[] = [
    ["mcp__github__create_pull_request", { title: "x", body }],
    ["Bash", { command: `gh pr create --title x --body-file - <<'EOF'\n${body}\nEOF` }],
  ];
  for (const [name, input] of tools) {
    const entries = [
      userPrompt("open the PR"),
      assistantTool(name, input),
      toolResult("https://github.com/o/r/pull/8"),
    ];
    expectBlocks(runHook([...entries, assistantText("Opened https://github.com/o/r/pull/8.")]));
  }
});

test("entrada isMeta injetada não reinicia o turno", (): void => {
  // Apontado pelo Codex no PR 17: aviso injetado (isMeta) no meio do turno apagava o registro feito antes.
  const recorded = [assistantTool("Edit", { file_path: "/repo/BACKLOG.md" }), toolResult("ok")];
  const notice = metaNotice("<system-reminder>x</system-reminder>");
  const report = assistantText("Tests are left for later and recorded in BACKLOG.md.");
  expect(runHook([userPrompt("go"), ...recorded, notice, report])).toBeNull();
});

test("passa sem adiamento", (): void => {
  expect(runHook([userPrompt("go"), assistantText("Done. Tests pass.")])).toBeNull();
});

test("ignora adiamento de turnos anteriores", (): void => {
  const entries = [userPrompt("a"), assistantText("Fica para depois: X"), userPrompt("b"), assistantText("Done.")];
  expect(runHook(entries)).toBeNull();
});

test("ignora frases dentro de código", (): void => {
  const text = "Done.\n```\n# TODO: fix later\n```\nThe flag is `--later`.";
  expect(runHook([userPrompt("go"), assistantText(text)])).toBeNull();
});

test("não barra duas vezes", (): void => {
  // stop_hook_active: já barrou uma vez; barrar de novo prende o agente em loop.
  expect(runHook([userPrompt("go"), assistantText(SUSSURRO_REPORT)], true)).toBeNull();
});

test("sem transcript, usa a última mensagem do payload", (): void => {
  const payload = { hook_event_name: "Stop", transcript_path: join(box.tmp, "missing.jsonl") };
  expectBlocks(decide({ ...payload, last_assistant_message: SUSSURRO_REPORT }, box.env));
  expectBlocks(decide({ last_assistant_message: SUSSURRO_REPORT }, box.env));
});

test("lê a resposta final que ainda não está no transcript", (): void => {
  // Visto no /verify: no Stop, o transcript às vezes ainda não tem a resposta final gravada;
  // o payload traz ela em last_assistant_message.
  const entries = [userPrompt("go"), assistantTool("Write", { file_path: "/r/hello.py" }), toolResult("ok")];
  const last = "Tests are out of scope and stay for a next PR.";
  expectBlocks(runHook(entries, false, { last_assistant_message: last }));
});
