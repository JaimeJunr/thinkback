import { expect, test } from "bun:test";
import { type AdoptInput, type AdoptPlan, planAdopt } from "../src/adopt/plan";
import { markedIndex, memory } from "./fixtures";

const PERSONAL_INDEX: string = markedIndex("<!-- thinkback-scope: personal -->\n- [Antiga](antiga.md) — fato antigo\n");

function input(over: Partial<AdoptInput> = {}): AdoptInput {
  return {
    nativeFiles: new Map(),
    personalFiles: new Map([
      ["MEMORY.md", PERSONAL_INDEX],
      ["LOG.md", ""],
      ["antiga.md", memory("antiga")],
    ]),
    indexName: "index-jaime.md",
    ...over,
  };
}

function change(plan: AdoptPlan, file: string): string | undefined {
  return [...plan.copies, ...plan.merges].find((item): boolean => item.file === file)?.content;
}

test("copies native memories that the personal memory does not have, never the index or the log", (): void => {
  const plan: AdoptPlan = planAdopt(
    input({
      nativeFiles: new Map([
        ["MEMORY.md", markedIndex("- [Fato](fato.md) — gancho nativo\n")],
        ["LOG.md", ""],
        ["fato.md", memory("fato")],
      ]),
    }),
  );
  expect(plan.problems).toEqual([]);
  expect(plan.copies.map((item): string => item.file)).toEqual(["fato.md"]);
  expect(plan.copies[0]?.before).toBeUndefined();
  expect(plan.copies[0]?.content).toBe(memory("fato"));
});

test("a native file equal to the personal one is skipped; a different one is a problem naming it", (): void => {
  const native: Map<string, string> = new Map([
    ["antiga.md", memory("antiga")],
    ["MEMORY.md", markedIndex()],
  ]);
  expect(planAdopt(input({ nativeFiles: native })).skipped).toEqual(["antiga.md"]);
  native.set("antiga.md", memory("antiga", "type: project", "outra descrição"));
  const plan: AdoptPlan = planAdopt(input({ nativeFiles: native }));
  expect(plan.problems.join("\n")).toContain("antiga.md");
  expect(plan.copies).toEqual([]);
});

test("the native index line is reused verbatim in a new domain index, which MEMORY.md then points to", (): void => {
  const plan: AdoptPlan = planAdopt(
    input({
      nativeFiles: new Map([
        ["MEMORY.md", markedIndex("- [Fato](fato.md) — gancho nativo\n")],
        ["fato.md", memory("fato")],
      ]),
    }),
  );
  expect(change(plan, "index-jaime.md")).toContain("- [Fato](fato.md) — gancho nativo\n");
  expect(change(plan, "MEMORY.md")).toContain("](index-jaime.md)");
  expect(change(plan, "MEMORY.md")?.startsWith(PERSONAL_INDEX)).toBe(true);
});

test("an existing domain index only receives the new lines, appended, and MEMORY.md stays untouched", (): void => {
  const existing: string = "# Jaime\n\n- [Antiga](antiga.md) — fato antigo\n";
  const plan: AdoptPlan = planAdopt(
    input({
      personalFiles: new Map([
        ["MEMORY.md", PERSONAL_INDEX],
        ["LOG.md", ""],
        ["antiga.md", memory("antiga")],
        ["index-jaime.md", existing],
      ]),
      nativeFiles: new Map([
        ["MEMORY.md", markedIndex("- [Fato](fato.md) — gancho nativo\n")],
        ["fato.md", memory("fato")],
      ]),
    }),
  );
  expect(change(plan, "index-jaime.md")).toBe(`${existing}- [Fato](fato.md) — gancho nativo\n`);
  expect(change(plan, "MEMORY.md")).toBeUndefined();
});

test("a memory missing from the native index gets a line built from its name and description", (): void => {
  const plan: AdoptPlan = planAdopt(
    input({
      nativeFiles: new Map([
        ["MEMORY.md", markedIndex()],
        ["solta.md", memory("solta", "type: project", "Fato sem linha")],
      ]),
    }),
  );
  expect(change(plan, "index-jaime.md")).toContain("- [solta](solta.md) — Fato sem linha\n");
});

test("log lines are appended once, keeping what the personal log already has", (): void => {
  const personal: Map<string, string> = new Map([
    ["MEMORY.md", PERSONAL_INDEX],
    ["LOG.md", "2026-11-26 | event | já tem\n"],
  ]);
  const plan: AdoptPlan = planAdopt(
    input({
      personalFiles: personal,
      nativeFiles: new Map([
        ["MEMORY.md", markedIndex()],
        ["LOG.md", "2026-11-26 | event | já tem\n2026-12-08 | event | nova\n"],
      ]),
    }),
  );
  expect(change(plan, "LOG.md")).toBe("2026-11-26 | event | já tem\n2026-12-08 | event | nova\n");
});

test("an unchanged personal log produces no log change", (): void => {
  const plan: AdoptPlan = planAdopt(
    input({
      nativeFiles: new Map([
        ["MEMORY.md", markedIndex()],
        ["LOG.md", ""],
      ]),
    }),
  );
  expect(change(plan, "LOG.md")).toBeUndefined();
});

test("a destination that is not a personal memory is refused", (): void => {
  for (const index of [
    markedIndex("- [A](a.md) — x\n"),
    markedIndex("<!-- thinkback-scope: shared -->\n"),
    undefined,
  ]) {
    const files: Map<string, string> = new Map([["LOG.md", ""]]);
    if (index !== undefined) files.set("MEMORY.md", index);
    const plan: AdoptPlan = planAdopt(input({ personalFiles: files }));
    expect(plan.problems.join("\n")).toContain("personal");
  }
});

test("blank native log lines are not copied and a log without final newline gets one before the new lines", (): void => {
  const plan: AdoptPlan = planAdopt(
    input({
      personalFiles: new Map([
        ["MEMORY.md", PERSONAL_INDEX],
        ["LOG.md", "2026-11-26 | event | já tem"],
      ]),
      nativeFiles: new Map([["LOG.md", "\n2026-12-08 | event | nova\n\n"]]),
    }),
  );
  expect(change(plan, "LOG.md")).toBe("2026-11-26 | event | já tem\n2026-12-08 | event | nova\n");
});

test("a superseded native memory is copied but gets no index line, since check refuses links to superseded files", (): void => {
  const plan: AdoptPlan = planAdopt(
    input({
      nativeFiles: new Map([
        ["MEMORY.md", markedIndex("- [Velha](velha.md) — antes\n- [Nova](nova.md) — agora\n")],
        ["velha.md", memory("velha", "type: project\nstatus: superseded\nsuperseded_by: nova")],
        ["nova.md", memory("nova")],
      ]),
    }),
  );
  expect(plan.copies.map((item): string => item.file)).toEqual(["velha.md", "nova.md"]);
  const domain: string = change(plan, "index-jaime.md") ?? "";
  expect(domain).toContain("](nova.md)");
  expect(domain).not.toContain("](velha.md)");
});
