import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unstable_startWorker as startWorker } from "wrangler";

const key = () => randomUUID().replaceAll("-", "");
const setupKey = key();

async function start(persist, bindings = {}, outboundService) {
  const worker = await startWorker({
    config: "wrangler.jsonc",
    sendMetrics: false,
    envFiles: [],
    bindings: { OPD_SETUP_KEY: { type: "plain_text", value: setupKey }, ...bindings },
    dev: {
      outboundService,
      persist,
      remote: false,
      watch: false,
      inspector: false,
      server: { hostname: "127.0.0.1", port: 0 },
      logLevel: "error",
    },
  });
  const { origin } = await worker.url;
  return {
    stop: () => worker.dispose(),
    get: (path) => fetch(origin + path),
    post: (data, headers = {}, file) =>
      fetch(origin + "/api/clinic", {
        method: "POST",
        headers: {
          origin,
          "X-OPD": "1",
          "Content-Type": file ? "application/octet-stream" : "application/json",
          ...(file && { "X-OPD-File": encodeURIComponent(JSON.stringify(data)) }),
          ...headers,
        },
        body: file || JSON.stringify(data),
      }),
  };
}

async function success(response) {
  const body = await response.json();
  assert.equal(response.status, 200, body.error);
  assert.match(response.headers.get("cache-control"), /no-store/);
  return body;
}

test("Workers serves the app, protects setup and routes API requests to D1", async (t) => {
  const site = await start(false);
  t.after(site.stop);
  const home = await site.get("/");
  assert.equal(home.status, 200);
  assert.match(await home.text(), /src="\/app.js"/);
  assert.match(home.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  assert.equal((await site.get("/events")).status, 204);
  assert.equal((await site.get("/api/clinic")).status, 405);
  assert.equal((await site.get("/backend/schema.sql")).status, 404);
  const read = { action: "read", portal: "admin", adminKey: key() };
  assert.equal((await site.post(read, { origin: "https://other.test" })).status, 403);
  assert.equal((await site.post(read, { "X-OPD": "" })).status, 403);
  const initial = await success(await site.post(read));
  assert.ok(initial.doctors.length);
  assert.equal(initial.ownerRequired, true);
  assert.equal(initial.setupConfigured, true);
  assert.ok(!JSON.stringify(initial).includes(setupKey));
  const setup = { ...read, action: "setup", isOwner: true };
  for (const headers of [{}, { "X-OPD-Setup-Key": key() }]) {
    const denied = await site.post(setup, headers);
    assert.equal(denied.status, 403);
    assert.match((await denied.json()).error, /setup key/);
  }
  const guarded = await site.post(setup, { "X-OPD-Setup-Key": setupKey });
  assert.equal(guarded.status, 403);
  assert.match((await guarded.json()).error, /CAPTCHA/);
  const captcha = await success(await site.post({ ...read, action: "captcha" }));
  assert.match(captcha.image, /^data:image/);
  const account = {
    action: "register", portal: "staff", name: "Demo Staff",
    email: "staff@example.test", password: key(),
  };
  await success(await site.post(account));
});

test("Worker sends an encrypted two-ahead push with WhatsApp disabled", async (t) => {
  const pair = () => {
    const k = generateKeyPairSync("ec", { namedCurve: "prime256v1" })
      .privateKey.export({ format: "jwk" });
    const raw = Buffer.concat([
      Buffer.from([4]), Buffer.from(k.x, "base64url"), Buffer.from(k.y, "base64url"),
    ]);
    return { publicKey: raw.toString("base64url"), privateKey: k.d };
  };
  const server = pair();
  const calls = [];
  const site = await start(false, {
    VAPID_PUBLIC: { type: "plain_text", value: server.publicKey },
    VAPID_PRIVATE: { type: "plain_text", value: server.privateKey },
  }, async (request) => {
    calls.push({
      url: request.url,
      urgency: request.headers.get("urgency"),
      encoding: request.headers.get("content-encoding"),
      body: Buffer.from(await request.arrayBuffer()),
    });
    return new Response(null, { status: 201 });
  });
  t.after(site.stop);
  const data = await success(await site.post({ action: "read" }));
  assert.equal(data.whatsappReady, false);
  assert.equal(data.pushKey, server.publicKey);
  assert.ok(!JSON.stringify(data).includes(server.privateKey));
  const { code, round } = data.doctors.find((q) => q.code === "DOC103");
  const endpoint = "https://fcm.googleapis.com/fcm/send/worker-test";
  const booked = await success(await site.post({
    action: "book", code, round, name: "Demo Visitor", phone: "9876543210",
    gender: "Other", age: 28, key: key(), whatsapp: true,
    subscription: {
      endpoint,
      keys: { auth: Buffer.alloc(16, 3).toString("base64url"), p256dh: pair().publicKey },
    },
  }));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, endpoint);
  assert.equal(calls[0].urgency, "high");
  assert.equal(calls[0].encoding, "aes128gcm");
  assert.ok(calls[0].body.length > 80);
  assert.ok(!calls[0].body.includes("Demo Visitor"));
  assert.ok(!JSON.stringify(booked).includes(endpoint));
});

test("D1 preserves simultaneous bookings and private reports across a Worker restart", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "smartopd-worker-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  let site = await start(dir);
  const read = { action: "read", portal: "patient" };
  const { code, round } = (await success(await site.post(read))).doctors[0];
  const visit = { code, round, key: key() };
  const book = {
    ...visit, action: "book", name: "Demo Visitor", phone: "9876543210",
    age: 32, gender: "Other",
  };
  const bytes = Buffer.alloc(4 * 1024 * 1024, 45);
  bytes.write("%PDF-1.7");
  bytes[bytes.length - 1] = 32;
  let cookie;
  try {
    const [a, b] = await Promise.all([
      site.post(book),
      site.post({ ...book, name: "Another Visitor", key: key() }),
    ]);
    const one = await success(a);
    const two = await success(b);
    assert.notEqual(one.tickets[0].number, two.tickets[0].number);
    assert.match(a.headers.get("set-cookie"), /HttpOnly; SameSite=Strict; Secure/);
    cookie = a.headers.get("set-cookie").split(";")[0];
    const again = await success(await site.post(book, { cookie }));
    assert.equal(again.tickets[0].number, one.tickets[0].number);
    const upload = { ...visit, action: "upload", name: "example.pdf" };
    await success(await site.post(upload, { cookie }, bytes));
  } finally {
    await site.stop();
  }
  site = await start(dir);
  try {
    const guest = await success(await site.post(read));
    assert.deepEqual(guest.tickets, []);
    assert.ok(!JSON.stringify(guest).includes(book.name));
    const saved = await success(await site.post(read, { cookie }));
    assert.equal(saved.tickets[0].name, book.name);
    const file = saved.tickets[0].files[0].id;
    const download = { ...visit, action: "download", file };
    assert.equal((await site.post(download)).status, 401);
    const response = await site.post(download, { cookie });
    assert.equal(response.headers.get("content-type"), "application/pdf");
    assert.ok(bytes.equals(Buffer.from(await response.arrayBuffer())));
    const cancelled = await success(await site.post({ ...visit, action: "cancel" }, { cookie }));
    assert.equal(cancelled.tickets[0].status, "cancelled");
  } finally {
    await site.stop();
  }
});
