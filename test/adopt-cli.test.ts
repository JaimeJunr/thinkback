import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nativeMemoryDir, runAdopt } from "../src/adopt";
import { markedIndex, memory } from "./fixtures";

const temporary: string[] = [];
const NOW: Date = new Date("2026-12-18T16:00:00Z");

afterEach((): void => {
  for (const path of temporary.splice(0)) rmSync(path, { recursive: true, force: true });
});

interface World {
  readonly home: string;
  readonly folder: string;
  readonly native: string;
  readonly personal: string;
}

function world(): World {
  const home: string = mkdtempSync(join(tmpdir(), "thinkback-adopt-"));
  temporary.push(home);
  const folder: string = join(home, "raiz");
  const native: string = nativeMemoryDir(home, folder);
  const personal: string = join(home, ".claude", "thinkback");
  for (const directory of [folder, native, personal]) mkdirSync(directory, { recursive: true });
  writeFileSync(join(native, "MEMORY.md"), markedIndex("- [Fato](fato.md) — gancho nativo\n"));
  writeFileSync(join(native, "fato.md"), memory("fato"));
  writeFileSync(join(native, "LOG.md"), "2026-12-08 | event | do nativo\n");
  writeFileSync(join(personal, "MEMORY.md"), markedIndex("<!-- thinkback-scope: personal -->\n"));
  writeFileSync(join(personal, "LOG.md"), "");
  return { home, folder, native, personal };
}

test("dry run lists the plan and writes nothing", (): void => {
  const w: World = world();
  const result: ReturnType<typeof runAdopt> = runAdopt([w.folder], w.home, NOW);
  expect(result.exitCode).toBe(0);
  expect(result.output.join("\n")).toContain("copy fato.md");
  expect(existsSync(join(w.personal, "fato.md"))).toBe(false);
  expect(existsSync(join(w.folder, ".claude"))).toBe(false);
});

test("apply copies, merges, backs up the changed files and sets the key last", (): void => {
  const w: World = world();
  const settings: string = join(w.folder, ".claude", "settings.local.json");
  mkdirSync(join(w.folder, ".claude"));
  writeFileSync(settings, '{"permissions":{"allow":["Bash(ssh *)"]}}\n');
  const result: ReturnType<typeof runAdopt> = runAdopt([w.folder, "--index", "index-raiz.md", "--apply"], w.home, NOW);
  expect(result.exitCode).toBe(0);
  expect(readFileSync(join(w.personal, "fato.md"), "utf8")).toBe(memory("fato"));
  expect(readFileSync(join(w.personal, "index-raiz.md"), "utf8")).toContain("- [Fato](fato.md) — gancho nativo");
  expect(readFileSync(join(w.personal, "LOG.md"), "utf8")).toBe("2026-12-08 | event | do nativo\n");
  const saved: { permissions: unknown; autoMemoryDirectory: string } = JSON.parse(readFileSync(settings, "utf8"));
  expect(saved.autoMemoryDirectory).toBe("~/.claude/thinkback");
  expect(saved.permissions).toEqual({ allow: ["Bash(ssh *)"] });
  const backup: string = `${w.personal}.backup-adopt-20261218T160000`;
  expect(readdirSync(backup).sort()).toEqual(["LOG.md", "MEMORY.md"]);
  expect(readFileSync(`${settings}.backup-adopt-20261218T160000`, "utf8")).toBe(
    '{"permissions":{"allow":["Bash(ssh *)"]}}\n',
  );
  expect(readdirSync(w.native).sort()).toEqual(["LOG.md", "MEMORY.md", "fato.md"]);
});

test("a second apply changes nothing more", (): void => {
  const w: World = world();
  runAdopt([w.folder, "--apply"], w.home, NOW);
  const again: ReturnType<typeof runAdopt> = runAdopt([w.folder, "--apply"], w.home, NOW);
  expect(again.exitCode).toBe(0);
  expect(again.output.join("\n")).toContain("skip fato.md");
  expect(again.output.join("\n")).toContain("settings.local.json: same");
});

test("a conflict refuses everything and leaves both memories as they were", (): void => {
  const w: World = world();
  writeFileSync(join(w.personal, "fato.md"), memory("fato", "type: project", "outra"));
  const result: ReturnType<typeof runAdopt> = runAdopt([w.folder, "--apply"], w.home, NOW);
  expect(result.exitCode).toBe(1);
  expect(result.output.join("\n")).toContain("fato.md");
  expect(existsSync(join(w.folder, ".claude"))).toBe(false);
  expect(readFileSync(join(w.personal, "LOG.md"), "utf8")).toBe("");
});

test("bad arguments print the usage", (): void => {
  for (const args of [[], ["--apply"], ["/x", "--index", "nome.md"], ["/x", "/y"], ["/x", "--wat"]]) {
    const result: ReturnType<typeof runAdopt> = runAdopt(args, "/tmp", NOW);
    expect(result.exitCode).toBe(1);
    expect(result.output.join("\n")).toContain("thinkback adopt <dir>");
  }
});
