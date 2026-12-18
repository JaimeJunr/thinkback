import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkPrRules } from "../scripts/check-pr-rules";

// Contrato do to-do dentro do plugin principal: hooks de comando, versão e regra de PR.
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

const INJECT: string = `node "${PLUGIN_ROOT}/hooks/inject-context.mjs"`;
const TODO: string = `node "${PLUGIN_ROOT}/hooks/project-todo.mjs"`;

test("o thinkback-escopo traz os hooks do to-do e da checagem de trabalho adiado", (): void => {
  expect(commandsOf("mod/hooks/hooks.json")).toEqual({
    SessionStart: [INJECT, TODO],
    UserPromptSubmit: [INJECT],
    PreToolUse: [`${TODO} allow`],
    Stop: [`node "${PLUGIN_ROOT}/hooks/check-deferred-work.mjs"`],
  });
  const config = readJson("mod/hooks/hooks.json").hooks as Record<string, readonly HookEntry[]>;
  expect(config.PreToolUse?.[0]?.matcher).toBe(
    "Read|Write|Edit|MultiEdit|mcp__thinkback-escopo__(list_todos|add_todo|edit_todo|done_todo)",
  );
});

test("o marketplace continua com um plugin só, numa versão nova para o update puxar", (): void => {
  const plugins = readJson(".claude-plugin/marketplace.json").plugins as readonly Record<string, string>[];
  expect(plugins).toEqual([{ name: "thinkback-escopo", source: "./mod" }]);
  expect(readJson("mod/.claude-plugin/plugin.json").version).toBe("0.6.0");
});

test("mudança no to-do sem CHANGELOG reprova, teste não exige", (): void => {
  expect(checkPrRules(["mod/hooks/project-todo.mjs"])).toEqual([expect.stringContaining("CHANGELOG.md")]);
  expect(checkPrRules(["mod/hooks/project-todo.mjs", "CHANGELOG.md"])).toEqual([]);
  expect(checkPrRules(["mod/hooks/x.test.ts"])).toEqual([]);
});
