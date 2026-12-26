import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as wait } from "node:timers/promises";

const cli = fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url));
async function wrangler(...args) {
  const { stdout, stderr } = await promisify(execFile)(process.execPath, [cli, ...args], {
    windowsHide: true, maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, NO_COLOR: "1", CI: "true" },
  });
  if (stderr) process.stderr.write(stderr);
  return stdout;
}

async function current() {
  const { versions } = JSON.parse(await wrangler("deployments", "status", "--json"));
  if (versions?.length !== 1 || versions[0].percentage !== 100)
    throw Error("A traffic split is active. The automatic deployer only handles single-version releases.");
  return versions[0].version_id;
}

export async function healthy(origin, version, request = fetch) {
  const options = { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000) };
  const [home, app, css, api] = await Promise.all([
    request(origin + "/", options), request(origin + "/app.js", options),
    request(origin + "/app.css", { ...options, method: "HEAD" }),
    request(origin + "/api/clinic", { ...options, method: "POST",
      headers: { "X-OPD": "1", "Content-Type": "application/json" },
      body: JSON.stringify({ action: "read", portal: "display" }) }),
  ]);
  if (!home.ok || !app.ok || !api.ok || api.headers.get("X-OPD-Version") !== version) return false;
  if (!css.ok || !css.headers.get("Content-Type")?.includes("text/css")) return false;
  const data = await api.json();
  if (!data.doctors?.length || data.tickets?.length !== 0 || !(await home.text()).includes('src="/app.js"'))
    return false;
  const bundle = await app.text();
  if (!app.headers.get("Content-Type")?.includes("javascript") || bundle.length < 1000) return false;
  const chunks = new Set([...bundle.matchAll(/["']\.\/(chunks\/[\w-]+\.js)["']/g)].map(m => m[1]));
  return (await Promise.all([...chunks].map(async file => {
    const res = await request(origin + "/" + file, { ...options, method: "HEAD" });
    return res.ok && res.headers.get("Content-Type")?.includes("javascript");
  }))).every(Boolean);
}

export async function verifyRelease({ previous, version, check, active = current,
  sleep = wait, rollback = id => wrangler("rollback", id, "--yes", "--message", "SmartOPD health check failed") }) {
  for (const delay of [2000, 5000, 10000, 15000]) {
    await sleep(delay);
    try { if (await check()) return; } catch { /* Retry during propagation. */ }
  }
  if (await active() !== version)
    throw Error("Release changed during verification. Left the newer deployment in place.");
  await rollback(previous);
  if (await active() !== previous) throw Error("Rollback could not be verified. Check Worker deployments.");
  throw Error("Health checks failed. Reverted the Worker to " + previous + ". Database unchanged.");
}

async function deploy() {
  if (process.argv.includes("--dry-run")) {
    process.stdout.write(await wrangler("deploy", "--dry-run"));
    return;
  }
  if (process.argv.length > 2) throw Error("Supported deploy option is --dry-run.");
  const previous = await current();
  const output = await wrangler("deploy");
  process.stdout.write(output);
  const version = output.match(/Current Version ID:\s*([a-f0-9-]{36})/i)?.[1];
  const origin = process.env.OPD_ORIGIN || output.match(/https:\/\/[\w.-]+\.workers\.dev\b/)?.[0];
  if (!version || !origin || !origin.startsWith("https://"))
    throw Error("Cannot identify release or HTTPS origin. Check deployment and configure OPD_ORIGIN.");
  await verifyRelease({ previous, version, check: () => healthy(new URL(origin).origin, version) });
  console.log("Worker, static assets and clinic read verified.");
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await deploy();
