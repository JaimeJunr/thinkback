import { copyFileSync, lstatSync, mkdirSync, readdirSync, readFileSync, type Stats } from "node:fs";
import { dirname, join } from "node:path";
import type { FileChange } from "../file-changes";
import { stageAndWrite, verifyChange, withWriteLock } from "../file-writes";

export function readMarkdownFiles(directory: string): Map<string, string> {
  const files: Map<string, string> = new Map();
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith(".md"))
      files.set(entry.name, readFileSync(join(directory, entry.name), "utf8"));
  }
  return files;
}

export function readOptional(path: string): string | undefined {
  const stat: Stats | undefined = lstatSync(path, { throwIfNoEntry: false });
  return stat === undefined ? undefined : readFileSync(path, "utf8");
}

// Guarda cada arquivo que vai mudar como estava, na pasta ao lado; arquivo novo não tem o que guardar.
export function backUp(directory: string, backup: string, changes: readonly FileChange[]): void {
  for (const { file, before } of changes) {
    if (before === undefined) continue;
    mkdirSync(backup, { recursive: true });
    copyFileSync(join(directory, file), join(backup, file));
  }
}

export function writeChanges(directory: string, changes: readonly FileChange[]): void {
  withWriteLock(directory, (): void => {
    for (const change of changes) verifyChange(join(directory, change.file), change);
    for (const change of changes) {
      const path: string = join(directory, change.file);
      stageAndWrite(path, change, verifyChange(path, change));
    }
  });
}

// Arquivo solto (o settings.local.json): copia o que havia e grava só se ninguém mexeu desde o plano.
export function writeFileWithBackup(path: string, before: string | undefined, content: string, backup: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const change: FileChange = { file: path, before, content };
  const stat: Stats | undefined = verifyChange(path, change);
  if (before !== undefined) copyFileSync(path, backup);
  stageAndWrite(path, change, stat);
}
