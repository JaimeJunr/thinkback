// Apoio dos testes do plugin project-todo (porte de test_project_todo.py, que vinha do communication-stack).
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type Env = Readonly<Record<string, string | undefined>>;
export type Entry = Readonly<Record<string, unknown>>;

export const HOOKS_DIR: string = join(import.meta.dir, "..", "todo", "hooks");

// Mesmo nome de pasta que o Claude Code usa em ~/.claude/projects (memória do projeto).
export function encoded(path: string): string {
  return path.replace(/[^A-Za-z0-9]/gu, "-");
}

export interface Sandbox {
  readonly tmp: string;
  readonly home: string;
  readonly env: Env;
  readonly done: () => void;
}

export function sandbox(): Sandbox {
  const tmp: string = realpathSync(mkdtempSync(join(tmpdir(), "project-todo-")));
  const home: string = join(tmp, "home");
  const env: Env = { PATH: process.env.PATH, HOME: home };
  return { tmp, home, env, done: (): void => rmSync(tmp, { recursive: true, force: true }) };
}

function git(cwd: string, ...args: string[]): void {
  const result = Bun.spawnSync(["git", ...args], { cwd, env: { PATH: process.env.PATH ?? "" } });
  if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr.toString("utf8")}`);
}

// Repo git temporário (my.repo, com ponto, para cobrir a codificação do nome).
export function gitRepo(tmp: string, name: string = "my.repo"): string {
  const repo: string = join(tmp, name);
  mkdirSync(repo, { recursive: true });
  git(repo, "init", "-q", "-b", "main");
  git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "init");
  return repo;
}

export function addWorktree(repo: string, path: string): void {
  git(repo, "worktree", "add", "-q", path, "-b", "wt");
}

// Fora de ~/.claude/projects/<repo>/memory/: em alguns projetos essa pasta é versionada com o time.
export function todoFileOf(home: string, project: string): string {
  return join(home, ".local", "share", "claude-project-todo", encoded(project), "todo.md");
}

export function userPrompt(text: string): Entry {
  return { type: "user", message: { role: "user", content: text } };
}

export function assistantText(text: string): Entry {
  return { type: "assistant", message: { role: "assistant", content: [{ type: "text", text }] } };
}

export function assistantTool(name: string, input: unknown): Entry {
  const content: unknown[] = [{ type: "tool_use", id: "t1", name, input }];
  return { type: "assistant", message: { role: "assistant", content } };
}

export function toolResult(text: string, isError: boolean = false): Entry {
  const content: unknown[] = [{ type: "tool_result", tool_use_id: "t1", content: text, is_error: isError }];
  return { type: "user", message: { role: "user", content } };
}

export function metaNotice(text: string): Entry {
  return { type: "user", isMeta: true, message: { role: "user", content: [{ type: "text", text }] } };
}

// Caso real que originou o hook (Sussurro, 2026-11-20): seis achados da revisão listados numa
// seção "Fica para depois" da descrição do PR, sem issue nenhuma.
export const SUSSURRO_REPORT: string =
  'I opened the PR. The review\'s six suggestions are listed under "Fica para depois", ' +
  "so they don't get lost.\n\n**Fica para depois**\n- Tests for `capture.rs`\n- A `FocusGuard`";

export interface NodeRun {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

// Roda o hook como o Claude Code roda: `node <arquivo>`, payload no stdin.
export function runNode(file: string, stdin: string, env: Env, args: readonly string[] = []): NodeRun {
  const result = Bun.spawnSync(["node", file, ...args], {
    stdin: new TextEncoder().encode(stdin),
    env: env as Record<string, string>,
  });
  return { code: result.exitCode, stdout: result.stdout.toString("utf8"), stderr: result.stderr.toString("utf8") };
}
