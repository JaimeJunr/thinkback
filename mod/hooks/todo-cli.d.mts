// Tipos de todo-cli.mjs, para os testes e o tsc.
import type { Env } from "./project-todo.mjs";

export function list(text: string): string;
export function add(text: string, item: string, today: string): string;
export function done(text: string, number: string, today: string): string;
export function edit(text: string, number: string, item: string): string;
export function run(args: readonly string[], cwd: string, env: Env, today: string): string;
