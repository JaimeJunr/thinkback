// Tipos de todo-lock.mjs, para os testes e o tsc.
export const STALE_MS: number;
export const WAIT_MS: number;

export function withLock<T>(path: string, change: () => T, waitMs?: number): T;
