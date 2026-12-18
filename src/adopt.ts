import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { backUp, readMarkdownFiles, readOptional, writeChanges, writeFileWithBackup } from "./adopt/disk";
import { type AdoptPlan, planAdopt } from "./adopt/plan";
import { planSettings, type SettingsPlan } from "./adopt/settings";
import { formatIssue } from "./cli";
import type { FileChange } from "./file-changes";
import { receivedIssue } from "./issue";
import { destinationPath, expandHome } from "./paths";

const USAGE: string = "thinkback adopt <dir> [--personal <dir>] [--index <file>.md] [--apply]";

interface AdoptResult {
  readonly exitCode: 0 | 1;
  readonly output: readonly string[];
}

interface AdoptOptions {
  readonly folder: string;
  readonly personal: string;
  readonly index: string;
  readonly apply: boolean;
}

function usageError(args: readonly string[]): Error {
  return new Error(formatIssue(receivedIssue("adopt", "arguments", args, USAGE)));
}

interface RawArguments {
  readonly folder: string | undefined;
  readonly values: ReadonlyMap<string, string>;
  readonly apply: boolean;
}

interface Flags {
  readonly values: { apply?: boolean; personal?: string; index?: string };
  readonly positionals: string[];
}

function parseFlags(args: readonly string[]): Flags {
  try {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { apply: { type: "boolean" }, personal: { type: "string" }, index: { type: "string" } },
    });
    return { values: { apply: values.apply, personal: values.personal, index: values.index }, positionals };
  } catch {
    throw usageError(args);
  }
}

function readArguments(args: readonly string[]): RawArguments {
  const parsed = parseFlags(args);
  if (parsed.positionals.length > 1) throw usageError(args);
  const values: Map<string, string> = new Map();
  if (parsed.values.personal !== undefined) values.set("--personal", parsed.values.personal);
  if (parsed.values.index !== undefined) values.set("--index", parsed.values.index);
  return { folder: parsed.positionals[0], values, apply: parsed.values.apply === true };
}

function parseOptions(args: readonly string[], home: string): AdoptOptions {
  const { folder, values, apply }: RawArguments = readArguments(args);
  const index: string = values.get("--index") ?? "index-pasta-raiz.md";
  if (folder === undefined || folder === "" || !/^index-[\w-]+\.md$/.test(index)) throw usageError(args);
  const personal: string = expandHome(values.get("--personal") || "~/.claude/thinkback", home);
  return { folder: destinationPath(expandHome(folder, home)), personal: destinationPath(personal), index, apply };
}

// Mesma regra do Claude Code para a pasta do projeto: o caminho com tudo que não é letra ou número virando "-".
export function nativeMemoryDir(home: string, folder: string): string {
  return join(home, ".claude", "projects", folder.replace(/[^A-Za-z0-9]/g, "-"), "memory");
}

// "~/" quando a pasta pessoal mora no HOME: o valor que o Claude Code aceita e que não amarra a máquina.
function settingsValue(personal: string, home: string): string {
  return personal.startsWith(`${home}/`) ? `~${personal.slice(home.length)}` : personal;
}

function describe(options: AdoptOptions, native: string, plan: AdoptPlan, settings: SettingsPlan): string[] {
  const verb: string = options.apply ? "Apply" : "Dry run";
  const rows: string[] = [`${verb}: adopt ${native} into ${options.personal}`];
  for (const { file } of plan.copies) rows.push(`  copy ${file}`);
  for (const file of plan.skipped) rows.push(`  skip ${file} (identical in both)`);
  for (const { file, before } of plan.merges) rows.push(`  ${before === undefined ? "create" : "append to"} ${file}`);
  const how: string = settings.kind === "set" ? "set" : settings.kind;
  rows.push(`  settings.local.json: ${how} autoMemoryDirectory`);
  return rows;
}

function stamp(now: Date): string {
  return now.toISOString().slice(0, 19).replaceAll(/[-:]/g, "");
}

function applyAll(options: AdoptOptions, plan: AdoptPlan, settings: SettingsPlan, now: Date): string[] {
  const changes: readonly FileChange[] = [...plan.copies, ...plan.merges];
  const backup: string = `${options.personal}.backup-adopt-${stamp(now)}`;
  backUp(options.personal, backup, changes);
  writeChanges(options.personal, changes);
  const rows: string[] = [`Backup: ${backup}`];
  if (settings.kind === "set") {
    const path: string = join(options.folder, ".claude", "settings.local.json");
    const before: string | undefined = readOptional(path);
    writeFileWithBackup(path, before, settings.content, `${path}.backup-adopt-${stamp(now)}`);
    rows.push(`Settings: ${path}${before === undefined ? "" : ` (backup ${path}.backup-adopt-${stamp(now)})`}`);
  }
  return rows;
}

function run(args: readonly string[], home: string, now: Date): AdoptResult {
  const options: AdoptOptions = parseOptions(args, home);
  const native: string = nativeMemoryDir(home, options.folder);
  const plan: AdoptPlan = planAdopt({
    nativeFiles: readMarkdownFiles(native),
    personalFiles: readMarkdownFiles(options.personal),
    indexName: options.index,
  });
  const settingsFile: string = join(options.folder, ".claude", "settings.local.json");
  const settings: SettingsPlan = planSettings(readOptional(settingsFile), settingsValue(options.personal, home));
  const problems: string[] = [...plan.problems, ...(settings.kind === "refused" ? [settings.reason] : [])];
  if (problems.length > 0) return { exitCode: 1, output: problems };
  const output: string[] = describe(options, native, plan, settings);
  if (options.apply) output.push(...applyAll(options, plan, settings, now));
  return { exitCode: 0, output };
}

export function runAdopt(args: readonly string[], home: string = homedir(), now: Date = new Date()): AdoptResult {
  try {
    return run(args, home, now);
  } catch (error: unknown) {
    return { exitCode: 1, output: [error instanceof Error ? error.message : String(error)] };
  }
}

if (import.meta.main) {
  const result: AdoptResult = runAdopt(Bun.argv.slice(2));
  for (const line of result.output) console.log(line);
  process.exitCode = result.exitCode;
}
