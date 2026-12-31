import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unstable_startWorker as startWorker } from "wrangler";
import { healthy } from "../scripts/deploy.mjs";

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
    origin,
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
  const callback = await site.get("/api/oauth/google/callback?code=do-not-reflect");
  assert.equal(callback.status, 200);
  assert.match(callback.headers.get("cache-control"), /no-store/);
  assert.equal(callback.headers.get("referrer-policy"), "no-referrer");
  assert.match(callback.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  const page = await callback.text();
  assert.doesNotMatch(page, /do-not-reflect/);
  assert.match(page, /src="\/google-callback.js"/);
  assert.match((await site.get("/google-callback.js")).headers.get("content-type"), /javascript/);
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
  const patient = { ...account, portal: "patient", email: "migration@example.test" };
  await success(await site.post(patient));
  const login = await site.post({ ...patient, action: "login" });
  assert.equal((await success(login)).me.role, "patient");
  assert.match(login.headers.get("set-cookie"), /HttpOnly; SameSite=Strict; Secure/);
  assert.match(login.headers.get("x-request-id"), /^[a-f0-9]{32}$/);
  assert.match(login.headers.get("server-timing"), /^clinic;dur=/);
  const version = login.headers.get("x-opd-version");
  assert.ok(version);
  assert.equal(await healthy(site.origin, version), true);
  for (const action of ["records", "audit"])
    assert.equal((await site.post({ ...read, action })).status, 403);
});

test("Background push requests sound without an open page, including repeated token updates", async () => {
  const events = {};
  const shown = [];
  const self = {
    addEventListener(name, handler) { events[name] = handler; },
    registration: {
      async showNotification(title, options) { shown.push({ title, ...options }); },
    },
  };
  runInNewContext(await readFile(new URL("../public/alerts.js", import.meta.url), "utf8"), { self });
  for (const twoAhead of [true, false]) {
    let pending;
    events.push({
      data: { json: () => ({ twoAhead, tag: "ticket", body: "Queue update" }) },
      waitUntil(promise) { pending = promise; },
    });
    assert.ok(pending);
    await pending;
  }
  assert.equal(shown.length, 2);
  for (const note of shown) {
    assert.equal(note.silent, false);
    assert.equal(note.renotify, true);
    assert.equal(note.tag, "ticket");
  }
  assert.deepEqual([...shown[0].vibrate], [300, 140, 300, 140, 500]);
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
  assert.equal(data.smsReady, false);
  assert.equal(data.pushKey, server.publicKey);
  assert.ok(!JSON.stringify(data).includes(server.privateKey));
  const { code, round } = data.doctors.find((q) => q.code === "DOC103");
  const endpoint = "https://fcm.googleapis.com/fcm/send/worker-test";
  const booked = await success(await site.post({
    action: "book", code, round, name: "Demo Visitor", phone: "9876543210",
    gender: "Other", age: 28, key: key(), whatsapp: true, sms: true,
    subscription: {
      endpoint,
      keys: { auth: Buffer.alloc(16, 3).toString("base64url"), p256dh: pair().publicKey },
    },
  }));
  // Delivery runs after the API response through waitUntil.
  for (let i = 0; !calls.length && i < 100; i++) await new Promise(resolve => setTimeout(resolve, 20));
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
  const { code, round, date } = (await success(await site.post(read))).doctors[0];
  const visit = { code, round, key: key() };
  const scheduled = {
    code, round, key: key(), slot: "12:00",
    visitDate: new Date(Date.parse(date) + 2 * 86400000).toISOString().slice(0, 10),
  };
  const book = {
    ...visit, action: "book", name: "Demo Visitor", phone: "9876543210",
    age: 32, gender: "Other",
  };
  const bytes = Buffer.alloc(4 * 1024 * 1024, 45);
  bytes.write("%PDF-1.7");
  bytes[bytes.length - 1] = 32;
  let cookie, scheduledCookie;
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
    const retryHeaders = { cookie, "Idempotency-Key": key() };
    await success(await site.post(upload, retryHeaders, bytes));
    await success(await site.post(upload, retryHeaders, bytes));
    assert.equal((await site.post(upload, retryHeaders, bytes.subarray(0, 100))).status, 409);
    const attempts = await Promise.all([0, 1, 2].map(i =>
      site.post({ ...book, ...scheduled, name: "Scheduled " + i, key: key() })));
    assert.deepEqual(attempts.map(res => res.status).sort(), [200, 409, 409]);
    const reserved = attempts.find(res => res.ok);
    for (const rejected of attempts.filter(res => !res.ok))
      assert.match((await rejected.json()).error, /time slot is full/);
    const ticket = (await success(reserved)).tickets[0];
    assert.equal(ticket.status, "scheduled");
    scheduled.key = ticket.key;
    scheduledCookie = reserved.headers.get("set-cookie").split(";")[0];
    await success(await site.post({ ...upload, ...scheduled }, { cookie: scheduledCookie }, bytes.subarray(0, 100)));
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
    assert.equal(saved.tickets[0].files.length, 1);
    const file = saved.tickets[0].files[0].id;
    const download = { ...visit, action: "download", file };
    assert.equal((await site.post(download)).status, 401);
    const response = await site.post(download, { cookie });
    assert.equal(response.headers.get("content-type"), "application/pdf");
    assert.ok(bytes.equals(Buffer.from(await response.arrayBuffer())));
    const cancelled = await success(await site.post({ ...visit, action: "cancel" }, { cookie }));
    assert.equal(cancelled.tickets[0].status, "cancelled");
    assert.equal(cancelled.tickets[0].files, undefined);
    assert.equal((await site.post(download, { cookie })).status, 404);
    const auth = { cookie: scheduledCookie };
    const savedReservation = await success(await site.post(read, auth));
    const report = savedReservation.tickets[0].files[0];
    const fetchReport = { ...scheduled, action: "download", file: report.id };
    assert.equal((await site.post(fetchReport, { cookie })).status, 403);
    const result = await site.post(fetchReport, auth);
    assert.deepEqual(Buffer.from(await result.arrayBuffer()), bytes.subarray(0, 100));
  } finally {
    await site.stop();
  }
});
