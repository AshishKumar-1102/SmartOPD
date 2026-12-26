import { Worker } from "node:worker_threads";
export { timingSafeEqual } from "node:crypto";

// One bounded desktop worker keeps hashing off the HTTP event loop.
let worker: Worker | undefined;
const pending = new Map<string, (result?: string | boolean) => void>();
function submit(password: string, encoded?: string) {
  if (pending.size >= 24) throw new Error("Password service busy");
  if (!worker) {
    const thread = new Worker(new URL("./password.mjs", import.meta.url));
    worker = thread;
    thread.on("message", ({ id, result }) => {
      pending.get(id)?.(result);
      pending.delete(id);
      if (!pending.size) thread.unref();
    });
    thread.on("error", () => console.error('{"event":"password_worker_error"}'));
    thread.on("exit", () => {
      worker = undefined;
      for (const finish of pending.values()) finish();
      pending.clear();
    });
  }
  const id = crypto.randomUUID();
  const thread = worker;
  return new Promise<string | boolean>((resolve, reject) => {
    pending.set(id, result => result === undefined
      ? reject(new Error("Password service unavailable")) : resolve(result));
    thread.ref();
    thread.postMessage({ id, password, encoded });
  });
}
export const passwordHash = (password: string) => submit(password) as Promise<string>;
export const verifyHash = (encoded: string, password: string) =>
  submit(password, encoded) as Promise<boolean>;
