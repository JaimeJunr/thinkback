// O que o /todo e as ferramentas fazem no arquivo: listar, anotar e fechar.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { allows } from "../mod/hooks/project-todo.mjs";
import { add, done, edit, list, run } from "../mod/hooks/todo-cli.mjs";
import { HOOKS_DIR, runNode, type Sandbox, sandbox, todoFileOf } from "./project-todo-fixtures";

let box: Sandbox;
let repo: string;
beforeEach((): void => {
  box = sandbox();
  repo = join(box.tmp, "repo");
  mkdirSync(repo);
});
afterEach((): void => box.done());

test("anota, lista numerado e fecha sem apagar a linha", (): void => {
  expect(run([], repo, box.env, "2026-12-17")).toContain("nenhum item aberto");
  run(["add", "medir", "a retomada"], repo, box.env, "2026-12-17");
  run(["add", "revisar\no README"], repo, box.env, "2026-12-18");
  expect(run(["list"], repo, box.env, "")).toContain("2. 2026-12-18 revisar o README");
  expect(run(["done", "1"], repo, box.env, "2026-12-19")).toContain("1. 2026-12-18 revisar o README");
  expect(readFileSync(todoFileOf(box.home, repo), "utf8")).toBe(
    "- [x] 2026-12-17 medir a retomada done 2026-12-19\n- [ ] 2026-12-18 revisar o README\n",
  );
});

test("mantém o resto do arquivo e junta linha nova mesmo sem quebra no fim", (): void => {
  expect(add("# to-do", "x", "2026-12-17")).toBe("# to-do\n- [ ] 2026-12-17 x\n");
  expect(done("# to-do\n  - [ ] a\n- [x] b\n", "1", "d")).toBe("# to-do\n  - [x] a done d\n- [x] b\n");
  expect(list("- [x] b\n")).toBe("nenhum item aberto");
});

test("editar troca o texto e mantém a data e a origem", (): void => {
  const before = "- [x] z\n- [ ] 2026-12-01 velho (from PR 1)\n- [ ] sem data\n";
  expect(edit(before, "1", "novo\ntexto")).toBe("- [x] z\n- [ ] 2026-12-01 novo texto (from PR 1)\n- [ ] sem data\n");
  expect(edit(before, "1", "novo (from PR 2)")).toContain("- [ ] 2026-12-01 novo (from PR 2)\n");
  expect(edit(before, "2", "outro $& valor")).toContain("- [ ] outro $& valor\n");
  expect((): string => edit(before, "3", "x")).toThrow("há 2 aberto(s)");
  expect((): string => edit(before, "1", "  ")).toThrow("item vazio");
});

test("editar pela linha de comando grava no arquivo", (): void => {
  run(["add", "um"], repo, box.env, "2026-12-17");
  expect(run(["edit", "1", "dois"], repo, box.env, "")).toContain("1. 2026-12-17 dois");
});

test.each(["0", "2", "um", "", "1.5"])("número que não existe é recusado: %p", (number: string): void => {
  expect((): string => done("- [ ] a\n", number, "d")).toThrow("há 1 aberto(s)");
});

test("item vazio, ação desconhecida e symlink são recusados", (): void => {
  expect((): string => run(["add", "  "], repo, box.env, "d")).toThrow("item vazio");
  expect((): string => run(["apagar"], repo, box.env, "d")).toThrow("use list, add, edit ou done");
  const file: string = todoFileOf(box.home, repo);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(join(box.tmp, "alvo"), "intacto");
  symlinkSync(join(box.tmp, "alvo"), file);
  expect((): string => run(["add", "x"], repo, box.env, "d")).toThrow("symlink");
  expect(readFileSync(join(box.tmp, "alvo"), "utf8")).toBe("intacto");
});

test("as ferramentas do plugin passam sem pedir permissão, outra com nome parecido não", (): void => {
  const named = (tool_name: string): boolean => allows({ cwd: repo, tool_name, tool_input: {} }, box.env);
  expect(named("mcp__thinkback-escopo__add_todo")).toBe(true);
  expect(named("mcp__outro__add_todo")).toBe(false);
});

test("pela linha de comando, erro sai no stderr com código 1", (): void => {
  const cli: string = join(HOOKS_DIR, "todo-cli.mjs");
  const bad = runNode(cli, "", box.env, ["done", "9"]);
  expect([bad.code, bad.stdout]).toEqual([1, ""]);
  expect(bad.stderr).toContain("não existe");
});
