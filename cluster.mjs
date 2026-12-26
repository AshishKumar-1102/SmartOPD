// Optional single-host load balancing for the offline edition. A shared
// SQLite file is local to this machine. Multi-host deployments use D1.
import cluster from "node:cluster";
import { fileURLToPath } from "node:url";

const size = Number(process.env.OPD_WORKERS || 2);
if (!Number.isInteger(size) || size < 2 || size > 8)
  throw Error("Set OPD_WORKERS to a number from 2 to 8.");
cluster.schedulingPolicy = cluster.SCHED_RR;
cluster.setupPrimary({ exec: fileURLToPath(new URL("./server.mjs", import.meta.url)) });
let stopping = false, ready = false;
function launch(slot) {
  const child = cluster.fork({ OPD_SLOT: String(slot) });
  child.on("message", event => {
    if (event !== "changed") return;
    for (const peer of Object.values(cluster.workers)) {
      if (peer !== child && peer.isConnected()) peer.send("changed");
    }
  });
  child.on("exit", () => {
    if (stopping) return;
    if (!ready) {
      process.exitCode = 1;
      return;
    }
    setTimeout(() => { if (!stopping) launch(slot); }, 1500);
  });
  return child;
}
// Complete first-run setup and key generation before opening other workers.
launch(0).once("listening", () => {
  ready = true;
  for (let slot = 1; slot < size; slot++) launch(slot);
});
function stop() {
  stopping = true;
  for (const child of Object.values(cluster.workers))
    if (child.isConnected()) child.send("stop");
  if (process.connected) process.disconnect();
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
process.on("message", event => { if (event === "stop") stop(); });
