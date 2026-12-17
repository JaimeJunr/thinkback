import { expect, test } from "bun:test";
import { join } from "node:path";
import { allows, answer } from "../todo/hooks/project-todo.mjs";
import {
  addWorktree,
  type Env,
  gitRepo,
  HOOKS_DIR,
  runNode,
  type Sandbox,
  sandbox,
  todoFileOf,
} from "./project-todo-fixtures";

// Fora da pasta de trabalho o Claude Code pede permissão; o hook libera só o to-do deste projeto.
function withRepo(run: (box: Sandbox, repo: string) => void): void {
  const box: Sandbox = sandbox();
  try {
    run(box, gitRepo(box.tmp));
  } finally {
    box.done();
  }
}

function allow(env: Env, tool: string, filePath: string, cwd: string): string | undefined {
  const payload = { hook_event_name: "PreToolUse", tool_name: tool, cwd, tool_input: { file_path: filePath } };
  const printed: string = answer(JSON.stringify(payload), "allow", env);
  if (printed.trim() === "") return undefined;
  return JSON.parse(printed).hookSpecificOutput.permissionDecision;
}

test("libera ler e gravar o to-do deste projeto", (): void => {
  withRepo(({ home, env }, repo): void => {
    for (const tool of ["Read", "Write", "Edit", "MultiEdit"]) {
      expect(allow(env, tool, todoFileOf(home, repo), repo)).toBe("allow");
    }
  });
});

test("a resposta é a do PreToolUse, com o motivo", (): void => {
  withRepo(({ home, env }, repo): void => {
    const payload = { tool_name: "Read", cwd: repo, tool_input: { file_path: todoFileOf(home, repo) } };
    expect(JSON.parse(answer(JSON.stringify(payload), "allow", env))).toEqual({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "allow",
        permissionDecisionReason: "project to-do (project-todo plugin)",
      },
    });
  });
});

test("libera também a partir de uma worktree do mesmo repo", (): void => {
  withRepo(({ tmp, home, env }, repo): void => {
    addWorktree(repo, join(tmp, "wt"));
    expect(allow(env, "Edit", todoFileOf(home, repo), join(tmp, "wt"))).toBe("allow");
  });
});

test("caminho com ~ e com ./ e // cai no mesmo arquivo", (): void => {
  withRepo(({ home, env }, repo): void => {
    const todo: string = todoFileOf(home, repo);
    expect(allow(env, "Read", todo.replace(home, "~"), repo)).toBe("allow");
    expect(allow(env, "Read", todo.replace("/todo.md", "/./x/..//todo.md"), repo)).toBe("allow");
  });
});

test("fica calado para qualquer outro arquivo", (): void => {
  withRepo(({ home, env }, repo): void => {
    const todo: string = todoFileOf(home, repo);
    const otherProject: string = join(home, ".local", "share", "claude-project-todo", "-other", "todo.md");
    const cases: readonly (readonly [string, string])[] = [
      ["Edit", otherProject],
      ["Edit", join(todo, "..", "notes.md")],
      ["Write", join(repo, "todo.md")],
      ["Bash", todo],
      ["Edit", `${join(todo, "..")}/../-other/todo.md`],
    ];
    for (const [tool, path] of cases) expect(allow(env, tool, path, repo)).toBeUndefined();
  });
});

test("sem file_path, ou file_path vazio, não libera", (): void => {
  withRepo(({ env }, repo): void => {
    expect(allows({ tool_name: "Read", cwd: repo }, env)).toBe(false);
    expect(allows({ tool_name: "Read", cwd: repo, tool_input: { file_path: "" } }, env)).toBe(false);
    expect(allows({ tool_name: "Read", cwd: repo, tool_input: null }, env)).toBe(false);
  });
});

test("entrada ruim nunca quebra a sessão", (): void => {
  withRepo(({ env }, repo): void => {
    for (const raw of ["not json", "{}", "null", JSON.stringify({ tool_name: "Edit", cwd: repo })]) {
      expect(answer(raw, "allow", env)).toBe("");
    }
    const noCwd = { tool_name: "Edit", tool_input: { file_path: "/x/todo.md" } };
    expect(answer(JSON.stringify(noCwd), "allow", env)).toBe("");
  });
});

test("rodado pelo node com o argumento allow, imprime a liberação", (): void => {
  withRepo(({ home, env }, repo): void => {
    const payload = { tool_name: "Write", cwd: repo, tool_input: { file_path: todoFileOf(home, repo) } };
    const run = runNode(join(HOOKS_DIR, "project-todo.mjs"), JSON.stringify(payload), env, ["allow"]);
    expect(run.code).toBe(0);
    expect(JSON.parse(run.stdout).hookSpecificOutput.permissionDecision).toBe("allow");
    expect(runNode(join(HOOKS_DIR, "project-todo.mjs"), "{}", env, ["allow"]).stdout).toBe("");
  });
});
