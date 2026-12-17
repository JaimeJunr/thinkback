// Tipos de py-compat.mjs (JavaScript puro rodado pelo node), para os testes e o tsc.
export const PY_SPACE: string;
export const WORD_START: string;
export const WORD_END: string;
export function splitLines(text: string): string[];
export function strip(text: string): string;
export function decodeStrict(bytes: Uint8Array): string;
export function isDict(value: unknown): value is Record<string, unknown>;
export function truthy(value: unknown): boolean;
export function get(dict: unknown, key: string, fallback?: unknown): unknown;
export function orFallback(value: unknown, fallback: unknown): unknown;
export function orEmpty(value: unknown): unknown;
export function iterate(value: unknown): unknown[];
export function pyStr(value: unknown): string;
export function pyRepr(text: string): string;
export function asciiJson(value: unknown): string;
