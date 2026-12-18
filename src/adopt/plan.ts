// Plano puro da adoção: o que a memória nativa de uma pasta ganha ao virar a memória pessoal. Só calcula; quem lê
// e grava o disco é adopt/disk.ts.

import type { FileChange } from "../file-changes";
import { declaredScope, MEMORY_INDEX } from "../format";
import { splitFrontmatter } from "../frontmatter";
import { isDomainIndex, OVERFLOW_HINT, overflowIssues } from "../indexes";

const LOG: string = "LOG.md";

export interface AdoptInput {
  readonly nativeFiles: ReadonlyMap<string, string>;
  readonly personalFiles: ReadonlyMap<string, string>;
  readonly indexName: string;
}

export interface AdoptPlan {
  readonly copies: readonly FileChange[];
  readonly merges: readonly FileChange[];
  readonly skipped: readonly string[];
  readonly problems: readonly string[];
}

const NO_CHANGES: Pick<AdoptPlan, "copies" | "merges" | "skipped"> = { copies: [], merges: [], skipped: [] };

function isMemoryFile(file: string): boolean {
  return file.endsWith(".md") && file !== MEMORY_INDEX && file !== LOG && !isDomainIndex(file);
}

function withNewline(text: string): string {
  return text === "" || text.endsWith("\n") ? text : `${text}\n`;
}

function fields(content: string): { name?: string; description?: string } {
  try {
    const parsed: unknown = Bun.YAML.parse(splitFrontmatter(content).yaml ?? "");
    const map: Record<string, unknown> = typeof parsed === "object" && parsed !== null ? { ...parsed } : {};
    const { name, description } = map;
    return {
      ...(typeof name === "string" ? { name } : {}),
      ...(typeof description === "string" ? { description } : {}),
    };
  } catch {
    return {};
  }
}

// A linha do índice nativo vale como está; memória sem linha ganha uma feita do nome e da descrição.
function indexLine(file: string, content: string, nativeIndex: string): string {
  const own: string | undefined = nativeIndex
    .split(/\r?\n/)
    .find((line: string): boolean => line.startsWith("- [") && line.includes(`](${file})`));
  if (own !== undefined) return own;
  const { name, description } = fields(content);
  const title: string = name ?? file.replace(/\.md$/, "");
  return `- [${title}](${file}) — ${description ?? title}`;
}

function planLog(native: string, personal: string): FileChange | undefined {
  const have: Set<string> = new Set(personal.split(/\r?\n/));
  const added: string[] = native
    .split(/\r?\n/)
    .filter((line: string): boolean => line.trim() !== "" && !have.has(line));
  if (added.length === 0) return undefined;
  return { file: LOG, before: personal, content: `${withNewline(personal)}${added.join("\n")}\n` };
}

function isSuperseded(content: string): boolean {
  try {
    const parsed: unknown = Bun.YAML.parse(splitFrontmatter(content).yaml ?? "");
    const metadata: unknown =
      typeof parsed === "object" && parsed !== null ? (parsed as { metadata?: unknown }).metadata : undefined;
    return (
      typeof metadata === "object" && metadata !== null && (metadata as { status?: unknown }).status === "superseded"
    );
  } catch {
    return false;
  }
}

// `thinkback check` recusa link do índice para memória superada: ela é copiada, mas fica sem linha.
function planIndexes(input: AdoptInput, all: readonly FileChange[], index: string): FileChange[] {
  const copied: readonly FileChange[] = all.filter(({ content }): boolean => !isSuperseded(content));
  if (copied.length === 0) return [];
  const nativeIndex: string = input.nativeFiles.get(MEMORY_INDEX) ?? "";
  const lines: string = copied
    .map(({ file, content }): string => `${indexLine(file, content, nativeIndex)}\n`)
    .join("");
  const domain: string | undefined = input.personalFiles.get(input.indexName);
  if (domain !== undefined) return [{ file: input.indexName, before: domain, content: withNewline(domain) + lines }];
  const title: string = "Memórias da pasta raiz";
  const pointer: string = `- [${title}](${input.indexName}) — memórias adotadas da pasta raiz (${copied.length} memórias)\n`;
  return [
    { file: input.indexName, before: undefined, content: `# ${title}\n\n${lines}` },
    { file: MEMORY_INDEX, before: index, content: withNewline(index) + pointer },
  ];
}

function planCopies(input: AdoptInput, problems: string[]): { copies: FileChange[]; skipped: string[] } {
  const copies: FileChange[] = [];
  const skipped: string[] = [];
  for (const [file, content] of [...input.nativeFiles].filter(([name]): boolean => isMemoryFile(name))) {
    const there: string | undefined = input.personalFiles.get(file);
    if (there === undefined) copies.push({ file, before: undefined, content });
    else if (there === content) skipped.push(file);
    else problems.push(`${file}: received different contents in both memories, expected one of them to be renamed`);
  }
  return { copies, skipped };
}

function destinationProblem(index: string | undefined): string | undefined {
  if (index !== undefined && declaredScope(index) === "personal") return undefined;
  const received: string = index === undefined ? "no MEMORY.md" : `scope ${declaredScope(index) ?? "project"}`;
  return `destination: received ${received}, expected a personal memory`;
}

function budgetProblems(merges: readonly FileChange[], index: string): string[] {
  const merged: string = merges.find(({ file }): boolean => file === MEMORY_INDEX)?.content ?? index;
  return overflowIssues(merged).map((issue): string => `${issue.message}; ${OVERFLOW_HINT}`);
}

export function planAdopt(input: AdoptInput): AdoptPlan {
  const index: string = input.personalFiles.get(MEMORY_INDEX) ?? "";
  const wrong: string | undefined = destinationProblem(input.personalFiles.get(MEMORY_INDEX));
  if (wrong !== undefined) return { ...NO_CHANGES, problems: [wrong] };
  const problems: string[] = [];
  const { copies, skipped } = planCopies(input, problems);
  const merges: FileChange[] = planIndexes(input, copies, index);
  const log: FileChange | undefined = planLog(input.nativeFiles.get(LOG) ?? "", input.personalFiles.get(LOG) ?? "");
  if (log !== undefined) merges.push(log);
  problems.push(...budgetProblems(merges, index));
  if (problems.length > 0) return { ...NO_CHANGES, problems };
  return { copies, merges, skipped, problems };
}
