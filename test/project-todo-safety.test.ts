// Symlink não expõe nem recebe o to-do, e sessões gravando juntas não apagam a mudança uma da outra.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { allows, sessionContext } from "../mod/hooks/project-todo.mjs";
import { run } from "../mod/hooks/todo-cli.mjs";
import { withLock } from "../mod/hooks/todo-lock.mjs";
import { HOOKS_DIR, type Sandbox, sandbox, todoFileOf } from "./project-todo-fixtures";

let box: Sandbox;
let repo: string;
beforeEach((): void => {
  box = sandbox();
  repo = join(box.tmp, "repo");
  mkdirSync(repo);
});
afterEach((): void => box.done());

function outside(name: string): string {
  const folder: string = join(box.tmp, name);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "todo.md"), "- [ ] conteudo alheio\n");
  return folder;
}

test("to-do que é symlink não é lido pela lista nem na abertura", (): void => {
  const file: string = todoFileOf(box.home, repo);
  mkdirSync(dirname(file), { recursive: true });
  symlinkSync(join(outside("alvo"), "todo.md"), file);
  expect((): string => run(["list"], repo, box.env, "d")).toThrow("symlink");
  expect(sessionContext(repo, box.env)).not.toContain("alheio");
});

test("pasta claude-project-todo que é symlink não é lida nem gravada", (): void => {
  const base: string = dirname(dirname(todoFileOf(box.home, repo)));
  const target: string = outside("alvo");
  mkdirSync(dirname(base), { recursive: true });
  symlinkSync(target, base);
  expect((): string => run(["list"], repo, box.env, "d")).toThrow("symlink");
  expect((): string => run(["add", "x"], repo, box.env, "d")).toThrow("symlink");
  expect(sessionContext(repo, box.env)).toContain("symlink");
  const read = { cwd: repo, tool_name: "Read", tool_input: { file_path: todoFileOf(box.home, repo) } };
  expect(allows(read, box.env)).toBe(false);
  expect(readdirSync(target)).toEqual(["todo.md"]);
});

test("symlink acima da pasta do to-do é configuração da pessoa e segue valendo", (): void => {
  const real: string = join(box.tmp, "disco");
  mkdirSync(real);
  const linked: string = join(box.tmp, "dados");
  symlinkSync(real, linked);
  const env = { ...box.env, XDG_DATA_HOME: linked };
  run(["add", "um"], repo, env, "2026-12-17");
  expect(run(["list"], repo, env, "")).toContain("1. 2026-12-17 um");
});

test("sessões anotando ao mesmo tempo não perdem item", async (): Promise<void> => {
  const items: string[] = Array.from({ length: 24 }, (_, index: number): string => `item-${index}`);
  const codes: number[] = await Promise.all(
    items.map(
      (item: string): Promise<number> =>
        Bun.spawn(["node", join(HOOKS_DIR, "todo-cli.mjs"), "add", item], { cwd: repo, env: box.env }).exited,
    ),
  );
  expect(codes).toEqual(items.map((): number => 0));
  const lines: string[] = readFileSync(todoFileOf(box.home, repo), "utf8").trim().split("\n");
  expect(lines.length).toBe(items.length);
});

test("trava viva faz desistir com o motivo; trava de processo morto é retomada", (): void => {
  const file: string = todoFileOf(box.home, repo);
  const lock = `${file}.lock`;
  mkdirSync(lock, { recursive: true });
  expect((): number => withLock(file, (): number => 1, 30)).toThrow("outra sessão");
  const old = new Date(Date.now() - 60_000);
  utimesSync(lock, old, old);
  expect(withLock(file, (): number => 1, 30)).toBe(1);
  expect(existsSync(lock)).toBe(false);
});

test("a trava sai mesmo quando a mudança falha", (): void => {
  expect((): string => run(["done", "9"], repo, box.env, "d")).toThrow("não existe");
  expect(existsSync(`${todoFileOf(box.home, repo)}.lock`)).toBe(false);
});
