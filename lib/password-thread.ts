import { parentPort } from "node:worker_threads";
import { passwordHash, verifyHash } from "./password.ts";

parentPort!.on("message", async ({ id, password, encoded }) => {
  try {
    const result = encoded === undefined
      ? await passwordHash(password)
      : await verifyHash(encoded, password);
    parentPort!.postMessage({ id, result });
  } catch {
    parentPort!.postMessage({ id });
  }
});
