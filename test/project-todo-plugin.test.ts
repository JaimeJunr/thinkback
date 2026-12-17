import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { checkPrRules } from "../scripts/check-pr-rules";
import { HOOKS_DIR } from "./project-todo-fixtures";

// Contrato do plugin opcional project-todo: o to-do do projeto e a checagem de trabalho adiado.
const ROOT: string = join(import.meta.dir, "..");
// Variável que o Claude Code expande no comando do hook; montada assim para não parecer template.
const PLUGIN_ROOT: string = ["$", "{CLAUDE_PLUGIN_ROOT}"].join("");

interface HookEntry {
  readonly matcher?: string;
  readonly hooks: readonly { readonly command: string }[];
}

function readJson(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(ROOT, path), "utf8")) as Record<string, unknown>;
}

function commandsOf(path: string): Record<string, string[]> {
  const config = readJson(path).hooks as Record<string, readonly HookEntry[]>;
  const commands: Record<string, string[]> = {};
  for (const [event, entries] of Object.entries(config)) {
    commands[event] = entries.flatMap((entry: HookEntry): string[] => entry.hooks.map((hook) => hook.command));
  }
  return commands;
}

test("o plugin traz os hooks do to-do e da checagem de trabalho adiado, em node", (): void => {
  expect(readdirSync(HOOKS_DIR).sort()).toEqual([
    "check-deferred-work.d.mts",
    "check-deferred-work.mjs",
    "hooks.json",
    "project-todo.d.mts",
    "project-todo.mjs",
    "py-compat.d.mts",
    "py-compat.mjs",
  ]);
  expect(commandsOf("todo/hooks/hooks.json")).toEqual({
    SessionStart: [`node "${PLUGIN_ROOT}/hooks/project-todo.mjs"`],
    PreToolUse: [`node "${PLUGIN_ROOT}/hooks/project-todo.mjs" allow`],
    Stop: [`node "${PLUGIN_ROOT}/hooks/check-deferred-work.mjs"`],
  });
  const config = readJson("todo/hooks/hooks.json").hooks as Record<string, readonly HookEntry[]>;
  expect(config.PreToolUse?.[0]?.matcher).toBe("Read|Write|Edit|MultiEdit");
});

test("o manifesto é o project-todo 0.1.0, sem hooks declarados nele", (): void => {
  const manifest: Record<string, unknown> = readJson("todo/.claude-plugin/plugin.json");
  expect(manifest.name).toBe("project-todo");
  expect(manifest.version).toBe("0.1.0");
  expect(manifest).not.toHaveProperty("hooks");
});

test("o marketplace oferece o project-todo separado do thinkback-escopo", (): void => {
  const plugins = readJson(".claude-plugin/marketplace.json").plugins as readonly Record<string, string>[];
  expect(plugins).toContainEqual({ name: "project-todo", source: "./todo" });
  expect(plugins).toContainEqual({ name: "thinkback-escopo", source: "./mod" });
});

test("o thinkback-escopo não traz a checagem de trabalho adiado", (): void => {
  expect(commandsOf("mod/hooks/hooks.json")).not.toHaveProperty("Stop");
  expect(readdirSync(join(ROOT, "mod", "hooks"))).not.toContain("check-deferred-work.mjs");
});

test("mudança em todo/ sem CHANGELOG reprova, teste do todo não exige", (): void => {
  expect(checkPrRules(["todo/hooks/project-todo.mjs"])).toEqual([expect.stringContaining("CHANGELOG.md")]);
  expect(checkPrRules(["todo/hooks/project-todo.mjs", "CHANGELOG.md"])).toEqual([]);
  expect(checkPrRules(["todo/hooks/x.test.ts"])).toEqual([]);
});
