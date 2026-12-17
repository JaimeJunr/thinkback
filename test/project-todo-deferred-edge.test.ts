import { afterEach, beforeEach, expect, test } from "bun:test";
import { copyFileSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { answer, DEFERRAL, type Decision, decide } from "../todo/hooks/check-deferred-work.mjs";
import {
  assistantText,
  assistantTool,
  type Entry,
  encoded,
  HOOKS_DIR,
  runNode,
  type Sandbox,
  SUSSURRO_REPORT,
  sandbox,
  toolResult,
  userPrompt,
} from "./project-todo-fixtures";

// Casos do porte: rota do motivo, falhas que não podem travar a sessão e a fronteira de palavra do Python.
let box: Sandbox;
beforeEach((): void => {
  box = sandbox();
});
afterEach((): void => box.done());

function writeTranscript(lines: readonly string[]): string {
  const transcript: string = join(box.tmp, "t.jsonl");
  writeFileSync(transcript, lines.map((line: string): string => `${line}\n`).join(""));
  return transcript;
}

function runHook(entries: readonly Entry[], extra: object = {}): Decision | null {
  const transcript: string = writeTranscript(entries.map((entry: Entry): string => JSON.stringify(entry)));
  return decide({ hook_event_name: "Stop", transcript_path: transcript, ...extra }, box.env);
}

function blocks(decision: Decision | null): boolean {
  return decision?.decision === "block" && decision.reason.includes("not a record");
}

test("o motivo manda tarefa para o tracker e lembrete para o to-do do projeto", (): void => {
  const repo: string = join(box.tmp, "repo");
  mkdirSync(repo);
  const decision = runHook([userPrompt("go"), assistantText(SUSSURRO_REPORT)], { cwd: repo });
  expect(blocks(decision)).toBe(true);
  expect(decision?.reason).toContain(`/.local/share/claude-project-todo/${encoded(repo)}/todo.md`);
  expect(decision?.reason).toContain("tracker");
  expect(decision?.reason).toContain("a reminder that is not a task");
  expect(decision?.reason).toContain("('Fica para depois')");
});

test("sem cwd, o motivo aponta o to-do genérico", (): void => {
  const decision = runHook([userPrompt("go"), assistantText(SUSSURRO_REPORT)]);
  expect(decision?.reason).toContain("file (~/.local/share/claude-project-todo/<project>/todo.md)");
});

test("gravar o to-do do projeto é registro", (): void => {
  const todo = `/home/u/.local/share/claude-project-todo/${encoded(box.tmp)}/todo.md`;
  const entries = [userPrompt("go"), assistantTool("Edit", { file_path: todo }), toolResult("ok")];
  expect(runHook([...entries, assistantText(SUSSURRO_REPORT)])).toBeNull();
});

test("módulo do to-do quebrado não derruba a checagem", (): void => {
  // Visto ao mexer no project_todo.py: erro de sintaxe nele derrubava o hook com traceback.
  const hooks: string = join(box.tmp, "hooks");
  mkdirSync(hooks);
  for (const name of readdirSync(HOOKS_DIR)) copyFileSync(join(HOOKS_DIR, name), join(hooks, name));
  writeFileSync(join(hooks, "project-todo.mjs"), "this is not javascript");
  const payload = { transcript_path: join(box.tmp, "missing.jsonl"), last_assistant_message: SUSSURRO_REPORT };
  const run = runNode(join(hooks, "check-deferred-work.mjs"), JSON.stringify({ ...payload, cwd: box.tmp }), box.env);
  expect([run.code, run.stderr]).toEqual([0, ""]);
  expect(JSON.parse(run.stdout).reason).toContain("file (~/.local/share/claude-project-todo/<project>/todo.md)");
});

test("entrada ruim nunca quebra a sessão", (): void => {
  expect(runNode(join(HOOKS_DIR, "check-deferred-work.mjs"), "not json", box.env)).toEqual({
    code: 0,
    stdout: "",
    stderr: "",
  });
  for (const raw of ["[]", "null", "5", '{"stop_hook_active": true}']) expect(answer(raw, box.env)).toBe("");
});

test("rodado pelo node, imprime o block como JSON", (): void => {
  const payload = JSON.stringify({ last_assistant_message: SUSSURRO_REPORT });
  const run = runNode(join(HOOKS_DIR, "check-deferred-work.mjs"), payload, box.env);
  expect(run.code).toBe(0);
  expect(JSON.parse(run.stdout).decision).toBe("block");
});

test("fronteira de palavra como o \\b do Python: letra, número e _ Unicode colam na palavra", (): void => {
  // Conferido contra o re do Python 3 (o check_deferred_work.py original) em 2026-12-17.
  const matched = (text: string): string | undefined => DEFERRAL.exec(text)?.[0];
  expect(matched("PARA UM PRÓXIMO PR")).toBe("PARA UM PRÓXIMO PR");
  expect(matched("—fica para depois")).toBe("fica para depois");
  expect(matched("fica para depois\u0301")).toBe("fica para depois");
  for (const text of ["éfica para depois", "fica para depoisñ", "fica para depois٢", "out of scopeção"]) {
    expect(matched(text)).toBeUndefined();
  }
  expect(matched("fica para depois_")).toBeUndefined();
  expect(matched("ﬁca para depois")).toBeUndefined();
});

test("espaço como o \\s do Python: \\x1c e \\u3000 contam, \\ufeff não", (): void => {
  const matched = (text: string): string | undefined => DEFERRAL.exec(text)?.[0];
  expect(matched("fica\u3000para depois")).toBe("fica\u3000para depois");
  expect(matched("fica\x1cpara depois")).toBe("fica\x1cpara depois");
  expect(matched("fica\ufeffpara depois")).toBeUndefined();
  const decision = runHook([userPrompt("go"), assistantText("fica\u3000para\ndepois")]);
  expect(decision?.reason).toContain("('fica\\u3000para\\ndepois')");
});

test("comando de issue depois de pontuação não ASCII não conta (JSON com ensure_ascii)", (): void => {
  const entries = (command: string): Entry[] => [
    userPrompt("go"),
    assistantTool("Bash", { command }),
    toolResult("ok"),
    assistantText(SUSSURRO_REPORT),
  ];
  expect(blocks(runHook(entries("—gh issue create")))).toBe(true);
  expect(runHook(entries("— gh issue create"))).toBeNull();
});

test("$ do Python aceita quebra de linha final no nome da ferramenta e no arquivo", (): void => {
  const recorded = (name: string, input: object): Decision | null =>
    runHook([userPrompt("go"), assistantTool(name, input), toolResult("ok"), assistantText(SUSSURRO_REPORT)]);
  expect(blocks(recorded("TodoWrite\n", { items: [] }))).toBe(true);
  expect(recorded("Edit", { file_path: "/r/BACKLOG.md\n" })).toBeNull();
});

test("linha quebrada no transcript é pulada; forma inesperada cala o hook, como no Python", (): void => {
  const report = JSON.stringify(assistantText(SUSSURRO_REPORT));
  const prompt = JSON.stringify(userPrompt("go"));
  const skip = writeTranscript([prompt, "not json", "", report]);
  expect(blocks(decide({ transcript_path: skip }, box.env))).toBe(true);
  for (const odd of ["5", '{"type":"assistant","message":{"content":"texto solto"}}']) {
    const transcript = writeTranscript([prompt, report, odd]);
    expect(answer(JSON.stringify({ transcript_path: transcript }), box.env)).toBe("");
  }
});

test("body nulo vira 'None' e texto vira None pelo str() do Python, sem quebrar", (): void => {
  const entries = [userPrompt("go"), assistantTool("mcp__x", { body: null, description: 0 }), toolResult("ok")];
  expect(runHook([...entries, assistantText("Done.")])).toBeNull();
  expect(blocks(runHook([...entries], { last_assistant_message: "Done; next PR." }))).toBe(true);
});

test("frase de adiamento de verdade dentro de bloco ou trecho de código não conta", (): void => {
  // O caso portado ("fix later", "--later") não casa com o padrão nem fora do código; este casa.
  const text = "Done.\n```\nleft for later: next PR\n```\nRun `fix it later` and `fora do escopo`.";
  expect(runHook([userPrompt("go"), assistantText(text)])).toBeNull();
  expect(blocks(runHook([userPrompt("go"), assistantText(text.replaceAll("`", ""))]))).toBe(true);
});

// Apontamentos da revisão do PR 20: link só conta com host certo e id; turnos antigos não são relidos.
const NOT_A_RECORD: readonly string[] = [
  "https://notgithub.com/o/r/issues/9",
  "https://trello.com/c/",
  "https://linear.app/acme/issue/",
  "https://todoist.com/app/task/",
  "https://to-do.office.com/",
  "https://evilatlassian.net/browse/CAP-1",
];
const A_RECORD: readonly string[] = [
  "https://github.com/o/r/issues/9",
  "https://www.github.com/o/r/issues/9",
  "https://gitlab.acme.com/o/r/-/issues/3",
  "https://acme.atlassian.net/browse/CAP-1",
  "https://linear.app/acme/issue/ENG-4",
  "https://app.todoist.com/app/task/comprar-leite-6X",
  "https://trello.com/c/a1B2",
  "https://to-do.office.com/tasks/id/AAMk",
];

test.each(NOT_A_RECORD)("link sem host certo ou sem id não é registro: %s", (link: string): void => {
  expect(blocks(runHook([userPrompt("go"), assistantText(`Fica para depois: ${link}`)]))).toBe(true);
});

test.each(A_RECORD)("link de issue ou card é registro: %s", (link: string): void => {
  expect(runHook([userPrompt("go"), assistantText(`Fica para depois: (${link}).`)])).toBeNull();
});

test("linha de turno antigo não é lida: só o turno atual é interpretado", (): void => {
  // Um JSON que não é objeto derrubaria a leitura se o histórico inteiro fosse percorrido.
  const lines = ["5", JSON.stringify(userPrompt("go")), JSON.stringify(assistantText(SUSSURRO_REPORT))];
  expect(blocks(decide({ transcript_path: writeTranscript(lines) }, box.env))).toBe(true);
});
