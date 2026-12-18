// Plano da chave autoMemoryDirectory no settings.local.json da pasta: preserva toda chave que já existe.

const KEY: string = "autoMemoryDirectory";

export type SettingsPlan =
  | { readonly kind: "set"; readonly content: string }
  | { readonly kind: "same" }
  | { readonly kind: "refused"; readonly reason: string };

function parseObject(text: string): Record<string, unknown> | string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return `settings: received invalid JSON, expected a JSON object`;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return `settings: received ${JSON.stringify(parsed)}, expected a JSON object`;
  }
  return parsed as Record<string, unknown>;
}

export function planSettings(before: string | undefined, value: string): SettingsPlan {
  const current: Record<string, unknown> | string = before === undefined ? {} : parseObject(before);
  if (typeof current === "string") return { kind: "refused", reason: current };
  const existing: unknown = current[KEY];
  if (existing === value) return { kind: "same" };
  if (existing !== undefined) {
    const reason: string = `${KEY}: received ${JSON.stringify(existing)}, expected it absent or ${JSON.stringify(value)}`;
    return { kind: "refused", reason };
  }
  return { kind: "set", content: `${JSON.stringify({ ...current, [KEY]: value }, null, 2)}\n` };
}
