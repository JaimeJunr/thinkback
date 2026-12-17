// Tipos do hook de comando em JavaScript puro (project-todo.mjs), para os testes e o tsc.
export type Env = Readonly<Record<string, string | undefined>>;

export const MAX_LISTED: number;
export function purePath(path: string): string;
export function projectRoot(cwd: string, env: Env): string;
export function encodeProject(path: string): string;
export function todoPath(cwd: string, env?: Env): string;
export function sessionContext(cwd: string, env: Env): string;
export function claim(cwd: string, env: Env): void;
export function isLinked(path: string): boolean;
export function allows(payload: unknown, env: Env): boolean;
export function respond(mode: string, payload: unknown, env: Env): object | null;
export function answer(raw: string, mode: string, env: Env): string;
