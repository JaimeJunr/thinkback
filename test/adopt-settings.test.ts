import { expect, test } from "bun:test";
import { planSettings } from "../src/adopt/settings";

const VALUE: string = "~/.claude/thinkback";

test("settings: file missing gets only the key", (): void => {
  expect(planSettings(undefined, VALUE)).toEqual({
    kind: "set",
    content: `{\n  "autoMemoryDirectory": "${VALUE}"\n}\n`,
  });
});

test("settings: keeps every existing key and adds the new one last", (): void => {
  const before: string = '{\n  "permissions": {\n    "allow": [\n      "Bash(ssh *)"\n    ]\n  }\n}\n';
  const plan: ReturnType<typeof planSettings> = planSettings(before, VALUE);
  if (plan.kind !== "set") throw new Error(`expected set, received ${plan.kind}`);
  expect(JSON.parse(plan.content)).toEqual({
    permissions: { allow: ["Bash(ssh *)"] },
    autoMemoryDirectory: VALUE,
  });
  expect(Object.keys(JSON.parse(plan.content))).toEqual(["permissions", "autoMemoryDirectory"]);
});

test("settings: key already pointing at the same directory changes nothing", (): void => {
  const before: string = `{"autoMemoryDirectory":"${VALUE}"}`;
  expect(planSettings(before, VALUE)).toEqual({ kind: "same" });
});

test("settings: key pointing elsewhere is refused with both values", (): void => {
  const plan: ReturnType<typeof planSettings> = planSettings('{"autoMemoryDirectory":"/outro"}', VALUE);
  expect(plan.kind).toBe("refused");
  if (plan.kind === "refused") {
    expect(plan.reason).toContain('"/outro"');
    expect(plan.reason).toContain(VALUE);
  }
});

test("settings: invalid JSON and non-object roots are refused", (): void => {
  for (const before of ["{ not json", "[]", "null", '"text"', ""]) {
    expect(planSettings(before, VALUE).kind).toBe("refused");
  }
});
