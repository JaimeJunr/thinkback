// Sexta rodada de revisão: registro só com o formato certo, comando fora de aspas, código não conta,
// permissão do arquivo preservada e nada de git para quem não mexe no to-do.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { decide } from "../mod/hooks/check-deferred-work.mjs";
import { allows } from "../mod/hooks/project-todo.mjs";
import { run } from "../mod/hooks/todo-cli.mjs";
import {
  assistantText,
  assistantTool,
  type Entry,
  type Sandbox,
  SUSSURRO_REPORT,
  sandbox,
  todoFileOf,
  toolResult,
  userPrompt,
} from "./project-todo-fixtures";

let box: Sandbox;
beforeEach((): void => {
  box = sandbox();
});
afterEach((): void => box.done());

function blocked(entries: readonly Entry[]): boolean {
  const transcript: string = join(box.tmp, "t.jsonl");
  writeFileSync(transcript, entries.map((entry: Entry): string => `${JSON.stringify(entry)}\n`).join(""));
  return decide({ transcript_path: transcript }, box.env)?.decision === "block";
}

function deferredWith(text: string): readonly Entry[] {
  return [userPrompt("go"), assistantText(`Fica para depois: ${text}`)];
}

function ranCommand(command: string): readonly Entry[] {
  return [userPrompt("go"), assistantTool("Bash", { command }), toolResult("ok"), assistantText(SUSSURRO_REPORT)];
}

test.each([
  ["https://trello.com/c/a", true],
  ["https://trello.com/c/AbCd123", true],
  ["https://trello.com/c/AbCd1234/12-titulo", false],
  ["https://trello.com/c/AbCd1234", false],
  ["https://linear.app/time/issue/x", true],
  ["https://linear.app/time/issue/ENG-123/titulo", false],
])("id do item no link: %s", (link: string, isBlocked: boolean): void => {
  expect(blocked(deferredWith(link))).toBe(isBlocked);
});

test.each([
  "echo 'docs; gh issue create --title x'",
  'echo "docs; gh issue create --title x"',
  "printf '%s' 'a && gh issue create -t x'",
])("separador dentro de aspas não abre comando: %s", (command: string): void => {
  expect(blocked(ranCommand(command))).toBe(true);
});

test.each([
  'gh issue create --title "a; b" --body "c"',
  `echo "it's"; gh issue create -t x`,
  "echo 'a' && gh issue create -t 'b'",
])("comando de verdade fora das aspas segue valendo: %s", (command: string): void => {
  expect(blocked(ranCommand(command))).toBe(false);
});

test("comando citado fora das aspas, como argumento, também não é registro", (): void => {
  expect(blocked(ranCommand("echo rode gh issue create depois"))).toBe(true);
});

test("link de issue só em código não é registro", (): void => {
  const link = "https://github.com/o/r/issues/1";
  expect(blocked(deferredWith(`\`${link}\``))).toBe(true);
  expect(blocked(deferredWith(`\n\`\`\`\n${link}\n\`\`\``))).toBe(true);
  expect(blocked(deferredWith(link))).toBe(false);
});

test("gravar o to-do mantém a permissão que a pessoa deu ao arquivo", (): void => {
  const repo: string = join(box.tmp, "repo");
  mkdirSync(repo);
  run(["add", "um"], repo, box.env, "2026-12-17");
  const file: string = todoFileOf(box.home, repo);
  chmodSync(file, 0o640);
  run(["add", "dois"], repo, box.env, "2026-12-17");
  expect(statSync(file).mode & 0o777).toBe(0o640);
});

function fakeGit(): { readonly env: Record<string, string>; readonly marker: string } {
  const bin: string = join(box.tmp, "bin");
  const marker: string = join(box.tmp, "git-chamado");
  mkdirSync(bin);
  writeFileSync(join(bin, "git"), `#!/bin/sh\ntouch ${marker}\nexit 1\n`, { mode: 0o755 });
  return { env: { PATH: `${bin}:${process.env.PATH}`, HOME: box.home }, marker };
}

test("arquivo que não é o to-do é recusado sem chamar o git", (): void => {
  const { env, marker } = fakeGit();
  const repo: string = join(box.tmp, "repo");
  mkdirSync(repo);
  for (const tool_name of ["Read", "Write", "Edit", "MultiEdit"]) {
    expect(allows({ cwd: repo, tool_name, tool_input: { file_path: join(repo, "src.ts") } }, env)).toBe(false);
  }
  expect(existsSync(marker)).toBe(false);
  const todo = todoFileOf(box.home, repo);
  mkdirSync(dirname(todo), { recursive: true });
  expect(allows({ cwd: repo, tool_name: "Read", tool_input: { file_path: todo } }, env)).toBe(true);
  expect(existsSync(marker)).toBe(true);
});

test.each([
  ["https://github.com/o/r/issues/9fake", true],
  ["https://github.com/o/r/issues/99x", true],
  ["https://gitlab.acme.io/o/r/-/issues/9fake", true],
  ["https://acme.atlassian.net/browse/CAP-1fake", true],
  ["https://github.com/o/r/issues/9#issuecomment-1", false],
  ["https://github.com/o/r/issues/9?x=1", false],
  ["https://acme.atlassian.net/browse/CAP-12/", false],
])("fim do id no link de issue: %s", (link: string, isBlocked: boolean): void => {
  expect(blocked(deferredWith(link))).toBe(isBlocked);
});

test.each([
  ["https://to-do.office.com/tasks", true],
  ["https://to-do.office.com/tasks/inbox", true],
  ["https://to-do.office.com/tasks/id/AAMkAD123/details", false],
])("link do Microsoft To Do precisa ser de uma tarefa: %s", (link: string, isBlocked: boolean): void => {
  expect(blocked(deferredWith(link))).toBe(isBlocked);
});

test.each(["echo foo\\; gh issue create --title x", "echo a \\&\\& gh issue create -t x", "echo a\\|gh issue create"])(
  "separador com barra invertida é argumento, não comando: %s",
  (command: string): void => {
    expect(blocked(ranCommand(command))).toBe(true);
  },
);

function says(text: string): boolean {
  return blocked([userPrompt("go"), assistantText(text)]);
}

test.each([
  "No follow-up PR is needed; all tests passed.",
  "There is no need for a follow-up PR.",
  "Não precisa de PR separado, tudo foi feito.",
  "Nothing is left for later.",
  "Sem PR futuro: o escopo coube neste.",
])("frase que nega o adiamento não barra: %s", (text: string): void => {
  expect(says(text)).toBe(false);
});

test.each([
  "Tests pass. Follow-up PR for the rest.",
  "Não consegui terminar, fica para depois.",
  "I did not test it; next PR handles the rest.",
  "Fica para depois a migração.",
])("frase que afirma o adiamento segue barrando: %s", (text: string): void => {
  expect(says(text)).toBe(true);
});
