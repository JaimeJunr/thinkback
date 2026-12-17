import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { answer, MAX_LISTED, respond, todoPath } from "../todo/hooks/project-todo.mjs";
import {
  addWorktree,
  type Env,
  encoded,
  gitRepo,
  HOOKS_DIR,
  runNode,
  type Sandbox,
  sandbox,
  todoFileOf,
} from "./project-todo-fixtures";

// No início da sessão o agente vê onde fica o to-do do projeto e os itens abertos.
function withRepo(run: (box: Sandbox, repo: string) => void): void {
  const box: Sandbox = sandbox();
  try {
    run(box, gitRepo(box.tmp));
  } finally {
    box.done();
  }
}

function sessionHook(cwd: string, env: Env, raw?: string): string | undefined {
  const payload: string = raw ?? JSON.stringify({ hook_event_name: "SessionStart", cwd });
  const printed: string = answer(payload, "session", env);
  if (printed.trim() === "") return undefined;
  return JSON.parse(printed).hookSpecificOutput.additionalContext;
}

function seedTodo(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

test("sem arquivo, diz onde criar e para onde vai cada coisa", (): void => {
  withRepo(({ home, env }, repo): void => {
    const context: string = sessionHook(repo, env) ?? "";
    expect(context).toContain(todoFileOf(home, repo));
    expect(context).toContain("no file yet");
    // Visto ao vivo: o agente tentou `ls` pelo Bash, que pede permissão; Read/Write/Edit o hook libera.
    const rules = ["a reminder that is not a task", "tracker", "only when there is none", "- [ ]", "- [x]"];
    for (const rule of [...rules, "Read, Write and Edit", "not Bash"]) expect(context).toContain(rule);
    expect(context).not.toContain("MEMORY.md");
  });
});

test("lista só os itens abertos, no máximo dez", (): void => {
  withRepo(({ home, env }, repo): void => {
    const lines: string[] = Array.from({ length: 12 }, (_, n: number): string => `- [ ] 2026-11-20 item ${n}`);
    seedTodo(todoFileOf(home, repo), `# To-do\n${[...lines, "- [x] 2026-11-19 old done 2026-11-20"].join("\n")}\n`);
    const context: string = sessionHook(repo, env) ?? "";
    expect(MAX_LISTED).toBe(10);
    expect(context).toContain("12 open");
    expect(context).toContain("item 9");
    expect(context).not.toContain("item 10");
    expect(context).toContain("+2 more");
    expect(context).not.toContain("old done");
    expect(context).not.toContain("no file yet");
  });
});

test("com exatamente dez itens não há linha de 'mais'", (): void => {
  withRepo(({ home, env }, repo): void => {
    const lines: string[] = Array.from({ length: 10 }, (_, n: number): string => `  - [ ] item ${n}  `);
    seedTodo(todoFileOf(home, repo), `${lines.join("\r\n")}\r\n`);
    const context: string = sessionHook(repo, env) ?? "";
    expect(context).toContain("10 open");
    expect(context).toContain("\n- [ ] item 9");
    expect(context).not.toContain("more in the file");
  });
});

test("worktrees e subpastas dividem o arquivo do projeto", (): void => {
  withRepo(({ tmp, home, env }, repo): void => {
    addWorktree(repo, join(tmp, "wt"));
    mkdirSync(join(repo, "sub"));
    for (const cwd of [join(tmp, "wt"), join(repo, "sub")]) {
      expect(sessionHook(cwd, env)).toContain(todoFileOf(home, repo));
    }
  });
});

test("fora do git usa a própria pasta, normalizada como o pathlib", (): void => {
  withRepo(({ tmp, home, env }): void => {
    const plain: string = join(tmp, "plain");
    mkdirSync(plain);
    expect(sessionHook(plain, env)).toContain(todoFileOf(home, plain));
    expect(sessionHook(`${plain}//./`, env)).toContain(todoFileOf(home, plain));
  });
});

test("caracteres fora de [A-Za-z0-9] viram um hífen cada, por code point", (): void => {
  withRepo(({ tmp, home, env }): void => {
    const accented: string = join(tmp, "Portfólio 😀");
    mkdirSync(accented);
    expect(todoPath(accented, env)).toBe(todoFileOf(home, accented));
    expect(todoPath(accented, env)).toContain("-Portf-lio--/todo.md");
  });
});

test("HOME vazio cai na raiz, como o Path.home() do Python", (): void => {
  withRepo(({ tmp }): void => {
    const plain: string = join(tmp, "plain");
    mkdirSync(plain);
    expect(todoPath(plain, { PATH: process.env.PATH, HOME: "" })).toBe(
      `/.local/share/claude-project-todo/${encoded(plain)}/todo.md`,
    );
  });
});

test("entrada ruim nunca quebra a sessão", (): void => {
  withRepo(({ tmp, env }): void => {
    for (const raw of ["not json", "{}", "[]", "null", JSON.stringify({ cwd: join(tmp, "missing") })]) {
      expect(answer(raw, "session", env)).toBe("");
    }
  });
});

test("o XDG_DATA_HOME é respeitado", (): void => {
  withRepo(({ tmp, home, env }, repo): void => {
    const data: string = join(tmp, "xdg");
    const context: string = sessionHook(repo, { ...env, XDG_DATA_HOME: data }) ?? "";
    expect(context).toContain(todoFileOf(home, repo).replace(join(home, ".local", "share"), data));
  });
});

test("arquivo ilegível (pasta no lugar do to-do) sai calado", (): void => {
  withRepo(({ home, env }, repo): void => {
    mkdirSync(todoFileOf(home, repo), { recursive: true });
    expect((): unknown => respond("session", { cwd: repo }, env)).toThrow();
    expect(respond("session", { cwd: `${repo}/missing` }, env)).toBeNull();
    expect(answer(JSON.stringify({ cwd: repo }), "session", env)).toBe("");
  });
});

test("rodado pelo node, imprime o JSON do SessionStart e nada com entrada ruim", (): void => {
  withRepo(({ home, env }, repo): void => {
    const file: string = join(HOOKS_DIR, "project-todo.mjs");
    const ok = runNode(file, JSON.stringify({ hook_event_name: "SessionStart", cwd: repo }), env);
    expect(ok.code).toBe(0);
    expect(JSON.parse(ok.stdout).hookSpecificOutput.additionalContext).toContain(todoFileOf(home, repo));
    expect(runNode(file, "not json", env)).toEqual({ code: 0, stdout: "", stderr: "" });
  });
});
