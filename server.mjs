import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { generateKeyPairSync } from "node:crypto";
import { writeFileSync, existsSync } from "node:fs";
import { readFile, writeFile, rm } from "node:fs/promises";
import { handleClinic, tick, whatsappConfig } from "./backend/clinic.mjs";
import { openStore } from "./backend/sqlite.mjs";

const port = Number(process.env.PORT || 5000);
const clients = new Set();
const broadcast = () => {
  for (const client of clients) client.write("data: changed\n\n");
};
const heartbeat = setInterval(() => {
  for (const client of clients) client.write(": keep-alive\n\n");
}, 25000);
const folder = new URL("./data/", import.meta.url);
mkdirSync(folder, { recursive: true, mode: 0o700 });
const store = openStore(
  fileURLToPath(new URL("clinic.sqlite", folder)),
  broadcast,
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
};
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
const checkCalls = setInterval(
  () => tick(store).catch(() => console.warn("Could not check recall timers.")),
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
  ["/lora.woff", "font/woff"],
  ["/lora-license.txt", "text/plain"],
  ["/inter.woff2", "font/woff2"],
  ["/inter-license.txt", "text/plain"],
  ["/lucide-license.txt", "text/plain"],
]);
const server = createServer(async (req, res) => {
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
      const response = await handleClinic(request, store, true);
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
    if (
      (req.method === "GET" || req.method === "HEAD") &&
      assets.has(url.pathname)
    ) {
      const name = url.pathname === "/" ? "/index.html" : url.pathname;
      const data = readFileSync(new URL("./public" + name, import.meta.url));
      res.writeHead(200, { "Content-Type": assets.get(name) });
      res.end(data);
      return;
    }
    res.writeHead(404).end();
  } catch {
    if (!res.headersSent) res.writeHead(500);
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
  for (const client of clients) client.end();
  server.close(() => {
    store.close();
    process.exit(0);
  });
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
