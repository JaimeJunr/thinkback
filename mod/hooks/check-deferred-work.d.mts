// Tipos do hook Stop em JavaScript puro (check-deferred-work.mjs), para os testes e o tsc.
import type { Env } from "./project-todo.mjs";

export interface Decision {
  readonly decision: "block";
  readonly reason: string;
}

export interface Turn {
  readonly turn: unknown[];
  readonly failed: Map<unknown, boolean>;
  readonly text: string;
}

export const DEFERRAL: RegExp;
export function currentTurn(lines: readonly string[]): Omit<Turn, "text">;
export function readTurn(payload: unknown): Turn;
export function decide(payload: unknown, env?: Env): Decision | null;
export function answer(raw: string, env: Env): string;
