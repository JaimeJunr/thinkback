// O plugin project-todo nasceu em Python (communication-stack, hooks/project_todo.py e check_deferred_work.py) e
// veio para cá em JavaScript puro, rodado pelo node sem build. Este módulo guarda o que o porte precisa do
// comportamento do Python para não mudar o resultado: \s e \b Unicode do re, splitlines, strip, str(), repr()
// e a verdade de `x or {}`. Os tipos ficam em py-compat.d.mts.

// Caracteres em que str.isspace() do Python dá verdadeiro: é o \s do re para str. O \s do JavaScript não tem
// \x1c-\x1f e tem \ufeff, então os padrões usam esta classe.
export const PY_SPACE =
  "[\\t\\n\\v\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]";
// \w do re para str (letra, número ou _), com a flag u: o \b do JavaScript só conhece ASCII.
const PY_WORD = "[\\p{L}\\p{N}_]";
export const WORD_START = `(?<!${PY_WORD})`;
export const WORD_END = `(?!${PY_WORD})`;
// Separadores de linha de str.splitlines().
// biome-ignore lint/suspicious/noControlCharactersInRegex: \x1c-\x1e também quebram linha no str.splitlines() do Python.
const PY_LINE_BREAK = /\r\n|[\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029]/u;
const PY_EDGE_SPACE = new RegExp(`^${PY_SPACE}+|${PY_SPACE}+$`, "gu");

/** @param {string} text @returns {string[]} */
export function splitLines(text) {
  if (text === "") return [];
  const lines = text.split(PY_LINE_BREAK);
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

/** str.strip() sem argumento. @param {string} text */
export function strip(text) {
  return text.replace(PY_EDGE_SPACE, "");
}

// UTF-8 estrito e com o BOM preservado, como read_text(encoding="utf-8"): byte inválido lança erro.
/** @param {Uint8Array} bytes */
export function decodeStrict(bytes) {
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
export function isDict(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Verdade do Python: None, False, 0, "", [] e {} são falsos. @param {unknown} value */
export function truthy(value) {
  if (Array.isArray(value)) return value.length > 0;
  if (isDict(value)) return Object.keys(value).length > 0;
  return value !== null && value !== undefined && value !== false && value !== 0 && value !== "";
}

// dict.get(key, fallback): chave ausente dá fallback (None por padrão, aqui null). Em algo que não é dict o
// Python lança AttributeError, e o hook sai calado; aqui também.
/** @param {unknown} dict @param {string} key @param {unknown} [fallback] @returns {unknown} */
export function get(dict, key, fallback = null) {
  if (!isDict(dict)) throw new TypeError(`não é dict: ${key}`);
  return Object.hasOwn(dict, key) ? dict[key] : fallback;
}

/** `(x or fallback)` do Python. @param {unknown} value @param {unknown} fallback @returns {unknown} */
export function orFallback(value, fallback) {
  return truthy(value) ? value : fallback;
}

/** `(x or {})`, que precisa ser dict depois. @param {unknown} value @returns {unknown} */
export function orEmpty(value) {
  return orFallback(value, {});
}

// O que `for item in x` percorre: str por code point, list por item, dict pelas chaves; o resto lança.
/** @param {unknown} value @returns {unknown[]} */
export function iterate(value) {
  if (typeof value === "string") return [...value];
  if (Array.isArray(value)) return value;
  if (isDict(value)) return Object.keys(value);
  throw new TypeError("não é iterável");
}

/** str() do Python para os valores que vêm de JSON. @param {unknown} value @returns {string} */
export function pyStr(value) {
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return "None";
  if (typeof value === "boolean") return value ? "True" : "False";
  return typeof value === "number" ? String(value) : JSON.stringify(value);
}

/** @param {string} char */
function escapeForRepr(char) {
  const named = { "\t": "\\t", "\n": "\\n", "\r": "\\r", "\\": "\\\\" }[char];
  if (named !== undefined) return named;
  const code = char.codePointAt(0) ?? 0;
  return code < 0x100 ? `\\x${code.toString(16).padStart(2, "0")}` : `\\u${code.toString(16).padStart(4, "0")}`;
}

// repr() de str, para a frase achada: só letras e espaço chegam aqui, então basta escapar o que não imprime.
/** @param {string} text */
export function pyRepr(text) {
  return `'${text.replace(/[\\\t\n\r]|[^\P{Z} ]|[\p{C}]/gu, escapeForRepr)}'`;
}

// json.dumps com ensure_ascii: fora do ASCII vira \uXXXX (par substituto acima do BMP, igual ao Python).
/** @param {unknown} value */
export function asciiJson(value) {
  return (JSON.stringify(value) ?? "null").replace(
    /[\u0080-\uffff]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}
