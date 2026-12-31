import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve, sep } from "node:path";
import { brotliCompress, constants } from "node:zlib";
import { promisify } from "node:util";
import { generateKeyPairSync } from "node:crypto";
import { writeFileSync, existsSync } from "node:fs";
import { readFile, writeFile, rm, stat } from "node:fs/promises";
import { handleClinic, tick, smsConfig, whatsappConfig, drainJobs,
  googleCallback, googleCallbackPath, googleConfig } from "./backend/clinic.mjs";
import { openStore } from "./backend/sqlite.mjs";
import { dailyBackup } from "./backend/backups.mjs";
import { directoryCache } from "./backend/services.mjs";
import { observe, withDeadline } from "./backend/telemetry.mjs";

const port = Number(process.env.PORT || 5000);
const main = !process.env.OPD_SLOT || process.env.OPD_SLOT === "0";
const clients = new Set();
const broadcast = () => {
  for (const client of clients) client.write("data: changed\n\n");
};
const heartbeat = setInterval(() => {
  for (const client of clients) client.write(": keep-alive\n\n");
}, 25000);
const folder = process.env.OPD_DATA_DIR
  ? pathToFileURL(resolve(process.env.OPD_DATA_DIR) + sep)
  : new URL("./data/", import.meta.url);
mkdirSync(folder, { recursive: true, mode: 0o700 });
const existingDatabase = existsSync(new URL("clinic.sqlite", folder));
const store = openStore(
  fileURLToPath(new URL("clinic.sqlite", folder)),
  () => {
    broadcast();
    if (process.connected) process.send("changed");
  },
);
const keyfile = new URL("push.json", folder);
if (!existsSync(keyfile)) {
  const key = generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  }).privateKey.export({ format: "jwk" });
  const raw = Buffer.concat([
    Buffer.from([4]),
    Buffer.from(key.x, "base64url"),
    Buffer.from(key.y, "base64url"),
  ]);
  writeFileSync(
    keyfile,
    JSON.stringify({
      VAPID_PUBLIC: raw.toString("base64url"),
      VAPID_PRIVATE: key.d,
    }),
    { mode: 0o600, flag: "wx" },
  );
}
store.config = {
  ...JSON.parse(readFileSync(keyfile, "utf8")),
  origin: "http://127.0.0.1:" + port,
  RESEND_API_KEY: process.env.RESEND_API_KEY,
  RESEND_FROM: process.env.RESEND_FROM,
  whatsapp: whatsappConfig(process.env),
  sms: smsConfig(process.env),
  google: googleConfig(process.env),
};
store.client = "loopback";
store.defer = task => void task.catch(() => console.error('{"event":"task_failed"}'));
store.cache = directoryCache(process.env, store.defer);
async function maintenance() {
  await store.clean(Math.floor(Date.now()/60000) - 1);
  if (await dailyBackup(store, fileURLToPath(folder)))
    console.log('{"event":"backup_complete"}');
}
const maintain = () => maintenance().catch(() => console.error('{"event":"backup_failed"}'));
const backupTimer = main && setInterval(maintain, 3600000);
// Give a new installation time to create its first accounts and bookings.
const firstBackup = main && !existingDatabase && setTimeout(maintain, 60000);
const jobTimer = main && setInterval(() => store.defer(drainJobs(store)), 10000);
const reports = new URL("reports/", folder);
mkdirSync(reports, { recursive: true, mode: 0o700 });
const pathFor = (id) => {
  if (!/^[a-f0-9]{32}$/.test(id)) throw new Error("Invalid file reference");
  return new URL(id, reports);
};
store.files = {
  async put(id, bytes) {
    await writeFile(pathFor(id), bytes, { mode: 0o600, flag: "wx" });
  },
  async get(id) {
    try {
      return Uint8Array.from(await readFile(pathFor(id))).buffer;
    } catch {
      return null;
    }
  },
  async remove(id) {
    await rm(pathFor(id), { force: true });
  },
  async clear(ids) {
    for (const id of ids) await this.remove(id);
  },
};
const checkCalls = main && setInterval(
  () => tick(store).catch(() => console.warn('{"event":"timer_failed"}')),
  5000,
);
const assets = new Map([
  ["/manifest.webmanifest", "application/manifest+json"],
  ["/offline.html", "text/html; charset=utf-8"],
  ...["192", "512", "180", "mask"].map((size) => [
    "/opd-" + size + ".png",
    "image/png",
  ]),
  ["/", "text/html; charset=utf-8"],
  ["/index.html", "text/html; charset=utf-8"],
  ["/app.js", "text/javascript; charset=utf-8"],
  ["/app.css", "text/css; charset=utf-8"],
  ["/favicon.svg", "image/svg+xml"],
  ["/alerts.js", "text/javascript; charset=utf-8"],
  ["/google-callback.js", "text/javascript; charset=utf-8"],
  ["/lora.woff", "font/woff"],
  ["/lora-license.txt", "text/plain"],
  ["/inter.woff2", "font/woff2"],
  ["/inter-license.txt", "text/plain"],
  ["/lucide-license.txt", "text/plain"],
]);
const compress = promisify(brotliCompress);
const compressed = new Map();
function acceptsBrotli(header = "") {
  return header.split(",").some(item => {
    const [name, quality] = item.trim().toLowerCase().split(/\s*;\s*q\s*=\s*/);
    return name === "br" && (quality === undefined || Number(quality) > 0);
  });
}
let minute = 0, hits = 0;
const server = createServer({ requestTimeout: 30000, headersTimeout: 10000 }, async (req, res) => {
  const host = req.headers.host;
  if (
    !["127.0.0.1:" + port, "localhost:" + port].includes(host) ||
    (req.headers.origin && req.headers.origin !== "http://" + host)
  ) {
    res.writeHead(403).end();
    return;
  }
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      "script-src 'self' https://accounts.google.com/gsi/client",
      "frame-src 'self' https://accounts.google.com/gsi/",
      "connect-src 'self' https://accounts.google.com/gsi/",
      "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
      "img-src 'self' data: blob: https://*.googleusercontent.com",
      "media-src 'self' data:",
      "worker-src 'self'",
      "base-uri 'none'",
      "object-src 'none'",
      "frame-ancestors 'none'",
      "form-action 'self'",
    ].join("; "),
  );
  try {
    const url = new URL(req.url, "http://" + host);
    if (url.pathname === googleCallbackPath && req.method === "GET") {
      const response = googleCallback();
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(await response.text());
      return;
    }
    if (url.pathname === "/api/clinic" && req.method === "POST") {
      let size = 0;
      const chunks = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (
          size >
          (req.headers["content-type"] === "application/octet-stream"
            ? 4194304
            : 16384)
        ) {
          res.writeHead(413).end();
          return;
        }
        chunks.push(chunk);
      }
      const request = new Request(url, {
        method: "POST",
        body: Buffer.concat(chunks),
        headers: req.headers,
      });
      const response = await observe(process.env, store.defer, (signal, activity) => {
        const window = Math.floor(Date.now()/60000);
        if (minute !== window) { hits = 0; minute = window; }
        if (++hits > 600) return Response.json({ error: "Please wait a minute." },
          { status: 429, headers: { "Retry-After": "60" } });
        return handleClinic(request, withDeadline(store, signal, activity), true);
      });
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
      return;
    }
    if (req.method === "GET" && url.pathname === "/events") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        Connection: "keep-alive",
      });
      res.write("retry: 3000\n\n");
      clients.add(res);
      res.on("close", () => clients.delete(res));
      return;
    }
    const chunk = /^\/chunks\/[\w-]+-[A-Z0-9]{8}\.js$/.test(url.pathname);
    if (
      (req.method === "GET" || req.method === "HEAD") &&
      (chunk || assets.has(url.pathname))
    ) {
      const name = url.pathname === "/" ? "/index.html" : url.pathname;
      const path = new URL("./public" + name, import.meta.url);
      const type = chunk ? "text/javascript; charset=utf-8" : assets.get(name);
      const info = await stat(path);
      const tag = 'W/"' + info.size + "-" + info.mtimeMs + '"';
      res.setHeader("Cache-Control", chunk ? "public, max-age=31536000, immutable" : "no-cache");
      res.setHeader("ETag", tag);
      res.setHeader("Vary", "Accept-Encoding");
      if (req.headers["if-none-match"] === tag) return res.writeHead(304).end();
      let data;
      if (info.size >= 512 && /^(text\/|image\/svg|application\/manifest)/.test(type) &&
          acceptsBrotli(req.headers["accept-encoding"])) {
        res.setHeader("Content-Encoding", "br");
        if (compressed.get(name)?.tag !== tag) {
          const body = readFile(path).then(bytes => compress(bytes, {
            params: { [constants.BROTLI_PARAM_QUALITY]: 5 },
          }));
          compressed.set(name, { tag, body });
          body.catch(() => compressed.delete(name));
        }
        data = await compressed.get(name).body;
      } else data = await readFile(path);
      res.writeHead(200, { "Content-Type": type, "Content-Length": data.length });
      res.end(req.method === "HEAD" ? undefined : data);
      return;
    }
    res.writeHead(404).end();
  } catch (error) {
    if (!res.headersSent) res.writeHead(error.code === "ENOENT" ? 404 : 500);
    res.end();
  }
});
server.once("error", (error) => {
  console.error(
    error.code === "EADDRINUSE"
      ? "Port " +
          port +
          " is busy. Close the other server or set PORT to a different number."
      : error.message,
  );
  process.exit(1);
});
server.listen(port, "127.0.0.1", () => {
  if (main && existingDatabase) void maintain();
  const address = "http://127.0.0.1:" + port + "/";
  console.log("SmartOPD is ready at " + address + "\nPress Ctrl+C to stop.");
  if (process.platform === "win32" && process.argv.includes("--open")) {
    const opener = spawn("explorer.exe", [address], {
      stdio: "ignore",
      detached: true,
    });
    opener.on("error", () =>
      console.log("Open the address above in your browser."),
    );
    opener.unref();
  }
});
function stop() {
  clearInterval(heartbeat);
  clearInterval(checkCalls);
  clearInterval(backupTimer);
  clearTimeout(firstBackup);
  clearInterval(jobTimer);
  for (const client of clients) client.end();
  server.close(() => {
    store.close();
    process.exit(0);
  });
}
process.on("message", message => {
  if (message === "changed") broadcast();
  if (message === "stop") stop();
});
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
if (process.connected) process.once("disconnect", stop);
