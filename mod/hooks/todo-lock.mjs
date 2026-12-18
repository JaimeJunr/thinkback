// Um processo por vez no ler, mudar e gravar do to-do: duas sessões gravando juntas apagavam a mudança
// uma da outra. A trava é uma pasta, porque criá-la é atômico.
import { mkdirSync, rmdirSync, statSync } from "node:fs";
import { dirname } from "node:path";

// Gravar leva milissegundos: uma trava mais velha que isto é de um processo que morreu no meio.
export const STALE_MS = 10_000;
export const WAIT_MS = 5_000;

/** @param {number} ms */
function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** @param {string} lock @returns {boolean} */
function isStale(lock) {
  try {
    return Date.now() - statSync(lock).mtimeMs > STALE_MS;
  } catch {
    return false; // sumiu entre uma olhada e outra: a próxima volta tenta criar
  }
}

/** @param {string} lock */
function remove(lock) {
  try {
    rmdirSync(lock);
  } catch {
    // outra sessão já tirou
  }
}

/** @param {string} lock @returns {boolean} */
function created(lock) {
  try {
    mkdirSync(lock);
    return true;
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code !== "EEXIST") throw error;
    return false;
  }
}

/** @param {string} lock @param {number} waitMs */
function acquire(lock, waitMs) {
  const deadline = Date.now() + waitMs;
  while (!created(lock)) {
    if (Date.now() > deadline) {
      throw new Error(`outra sessão está gravando o to-do; se não houver nenhuma, apague a pasta ${lock}`);
    }
    if (isStale(lock)) remove(lock);
    else sleep(20);
  }
}

/** Roda a mudança com o arquivo travado. @template T @param {string} path @param {() => T} change @param {number} [waitMs] @returns {T} */
export function withLock(path, change, waitMs = WAIT_MS) {
  mkdirSync(dirname(path), { recursive: true });
  const lock = `${path}.lock`;
  acquire(lock, waitMs);
  try {
    return change();
  } finally {
    remove(lock);
  }
}
