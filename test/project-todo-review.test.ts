// Apontamentos da segunda revisão do PR 20: GitLab, prompt sem texto, symlink, colisão de pasta e comando.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { decide } from "../mod/hooks/check-deferred-work.mjs";
import { allows, sessionContext, todoPath } from "../mod/hooks/project-todo.mjs";
import {
  assistantText,
  assistantTool,
  type Entry,
  encoded,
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

function ran(name: string, input: unknown): readonly Entry[] {
  return [userPrompt("go"), assistantTool(name, input), toolResult("ok"), assistantText(SUSSURRO_REPORT)];
}

function project(name: string): string {
  const path: string = join(box.tmp, name);
  mkdirSync(path, { recursive: true });
  return path;
}

test("domínio que só começa com gitlab.com não é registro; self-hosted continua valendo", (): void => {
  expect(blocked(deferredWith("https://gitlab.com.evil/-/issues/9"))).toBe(true);
  expect(blocked(deferredWith("https://gitlab.com/o/r/-/issues/9"))).toBe(false);
  expect(blocked(deferredWith("https://gitlab.com.br/o/r/-/issues/9"))).toBe(false);
  expect(blocked(deferredWith("https://gitlab.acme.io:8443/o/r/-/issues/9"))).toBe(false);
});

test("prompt só com imagem abre um turno novo", (): void => {
  const image: Entry = { type: "user", message: { role: "user", content: [{ type: "image", source: {} }] } };
  expect(blocked([userPrompt("go"), assistantText(SUSSURRO_REPORT), image, assistantText("pronto")])).toBe(false);
});

test("to-do que é symlink, ou pasta que é symlink, não é liberado", (): void => {
  const repo: string = project("repo");
  const file: string = todoFileOf(box.home, repo);
  const payload = { cwd: repo, tool_name: "Read", tool_input: { file_path: file } };
  mkdirSync(dirname(file), { recursive: true });
  expect(allows(payload, box.env)).toBe(true);
  writeFileSync(join(box.tmp, "secreto"), "x");
  symlinkSync(join(box.tmp, "secreto"), file);
  expect(allows(payload, box.env)).toBe(false);
  const other: string = project("outro");
  symlinkSync(box.tmp, dirname(todoFileOf(box.home, other)));
  const linked = { cwd: other, tool_name: "Read", tool_input: { file_path: todoFileOf(box.home, other) } };
  expect(allows(linked, box.env)).toBe(false);
});

test("foo.bar e foo-bar não dividem o to-do; o primeiro fica com a pasta antiga", (): void => {
  const dotted: string = project("foo.bar");
  const dashed: string = project("foo-bar");
  expect(encoded(dotted)).toBe(encoded(dashed));
  const legacy: string = todoFileOf(box.home, dotted);
  mkdirSync(dirname(legacy), { recursive: true });
  writeFileSync(legacy, "- [ ] 2026-01-01 antigo\n");
  expect(sessionContext(dotted, box.env)).toContain("antigo");
  expect(sessionContext(dashed, box.env)).not.toContain("antigo");
  expect(todoPath(dotted, box.env)).toBe(legacy);
  expect(todoPath(dashed, box.env)).toMatch(/foo-bar-[0-9a-f]{8}\/todo\.md$/);
  expect(readFileSync(join(dirname(legacy), "project-root"), "utf8")).toBe(dotted);
});

test.each([
  "gh issue create --title x",
  "cd repo && gh issue create -t x",
  "URL=$(gh issue create -t x)",
  "GH_TOKEN=x glab issue create",
  "true\njira issue create",
])("comando que cria issue é registro: %s", (command: string): void => {
  expect(blocked(ran("Bash", { command }))).toBe(false);
});

test("texto que só menciona o comando não é registro", (): void => {
  expect(blocked(ran("Bash", { command: "echo 'gh issue create --title x'" }))).toBe(true);
  expect(blocked(ran("Write", { file_path: "/tmp/doc.md", content: "rode gh issue create" }))).toBe(true);
});

test("add_todo do plugin é registro", (): void => {
  expect(blocked(ran("mcp__thinkback-escopo__add_todo", { text: "x" }))).toBe(false);
});
