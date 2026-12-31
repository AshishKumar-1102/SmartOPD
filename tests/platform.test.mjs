import test from "node:test";
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pbkdf2Sync, randomUUID } from "node:crypto";
import { openStore } from "../backend/sqlite.mjs";
import { handleClinic } from "../backend/clinic.mjs";
import { dailyBackup } from "../backend/backups.mjs";
import { directoryCache, protectedCall } from "../backend/services.mjs";
import { p95, observe, withDeadline } from "../backend/telemetry.mjs";
import { healthy, verifyRelease } from "../scripts/deploy.mjs";

const key = () => randomUUID().replaceAll("-", "");
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "smartopd-platform-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}
function request(body, headers = {}) {
  return new Request("https://clinic.test/api/clinic", {
    method: "POST",
    headers: { "X-OPD": "1", "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}
const read = { action: "read" };
const book = q => ({ action: "book", key: key(), code: q.code, round: q.round,
  name: "Private Demo", age: 30, gender: "Other", phone: "9876543210" });

test("Legacy password is upgraded only after successful login and stays usable", async t => {
  const db = openStore(":memory:");
  t.after(() => db.close());
  const password = key(), salt = key(), email = "migration@example.test";
  const old = pbkdf2Sync(password, salt, 100000, 32, "sha256").toString("hex");
  await db.commit("staff", 0, JSON.stringify({ challenges: [], googleClient: "", accounts: [{
    id: key(), name: "Demo", password: old, salt, role: "patient", email,
    sessions: [], failures: 0, lockedUntil: 0,
  }] }));
  const send = pw => handleClinic(request({ action: "login", email, password: pw }), db);
  assert.equal((await send(key())).status, 401);
  assert.match((await db.read("staff")).value, /"salt"/);
  const login = await send(password);
  assert.equal(login.status, 200);
  assert.match(login.headers.get("set-cookie"), /HttpOnly; SameSite=Strict; Secure/);
  const stored = JSON.parse((await db.read("staff")).value).accounts[0];
  assert.match(stored.password, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  assert.equal(stored.salt, undefined);
  assert.equal((await send(password)).status, 200);
  assert.doesNotMatch(await login.text(), /argon2id|password|salt/);
});

test("Redis REST caches only public data, bypasses private reads and invalidates on writes", async t => {
  const now = Date.now();
  t.mock.method(Date, "now", () => now);
  const db = openStore(":memory:");
  t.after(() => db.close());
  const redis = new Map(), calls = [], tasks = [];
  db.cache = directoryCache({ UPSTASH_REDIS_REST_URL: "https://example.test",
    UPSTASH_REDIS_REST_TOKEN: "server-only" }, job => tasks.push(job));
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    const [command, id, value, ex, seconds] = JSON.parse(options.body);
    calls.push(command);
    if (command === "SET") {
      assert.equal(ex, "EX");
      assert.equal(seconds, 5);
      redis.set(id, value);
    }
    return Response.json({ result: command === "GET" ? redis.get(id) ?? null : "OK" });
  });
  const first = await (await handleClinic(request(read), db)).json();
  await Promise.all(tasks);
  const list = t.mock.method(db, "list");
  await handleClinic(request(read), db);
  assert.equal(list.mock.callCount(), 0);
  const input = book(first.doctors[0]);
  const res = await handleClinic(request(input), db);
  await handleClinic(request({ ...read, keys: [input.key] }), db);
  await handleClinic(request(read, { cookie: res.headers.get("set-cookie").split(";")[0] }), db);
  assert.deepEqual(calls, ["GET", "SET", "GET"]);
  const latest = await (await handleClinic(request(read), db)).json();
  await Promise.all(tasks);
  assert.ok(latest.doctors[0].revision > first.doctors[0].revision);
  assert.equal(redis.size, 2);
  for (const value of redis.values())
    for (const secret of [input.key, input.name, input.phone, "server-only", "visits", "tickets"])
      assert.ok(!value.includes(secret));
});

test("Shared SQLite revisions, rate limits, job claims and SQL parameter binding", async t => {
  const now = Date.now();
  t.mock.method(Date, "now", () => now);
  const path = join(await fixture(t), "db.sqlite");
  const a = openStore(path), b = openStore(path);
  try {
    const id = "q:'; DROP TABLE clinic_state; --";
    await a.commit(id, 0, "{}");
    assert.equal(await a.commit(id, 1, "{}", "one"), true);
    assert.equal(await b.commit(id, 1, "{}", "duplicate"), false);
    assert.equal((await b.read(id)).revision, 2);
    const jobs = await a.pendingJobs();
    assert.deepEqual(jobs.map(j => j.payload), ["one"]);
    const ids = jobs.map(j => j.id);
    assert.deepEqual((await Promise.all([a.claimJobs(ids), b.claimJobs(ids)])).flat(), ids);
    a.client = b.client = "test-client";
    let response;
    for (let i = 0; i < 31; i++)
      response = await handleClinic(request({ action: "login", email: "" }), i % 2 ? a : b);
    assert.equal(response.status, 429);
    assert.ok(Number(response.headers.get("retry-after")) > 0);
    assert.equal(await a.read("unrelated"), null);
  } finally { a.close(); b.close(); }
});

test("Idempotency keys replay a successful change, reject reuse and survive restart", async t => {
  const path = join(await fixture(t), "db.sqlite");
  let db = openStore(path);
  const q = (await (await handleClinic(request(read), db)).json()).doctors[0];
  const input = book(q);
  const headers = { "Idempotency-Key": key() };
  const send = async value => handleClinic(request(value, headers), db);
  const first = await (await send(input)).json();
  db.close();
  db = openStore(path);
  try {
    const again = await (await send(input)).json();
    assert.equal(again.doctors[0].revision, first.doctors[0].revision);
    assert.equal((await send(book(q))).status, 409);
    assert.equal((await handleClinic(request(input, { "Idempotency-Key": "bad" }), db)).status, 400);
    assert.doesNotMatch(JSON.stringify(again), /fingerprint|requests/);
  } finally { db.close(); }
});

test("Seven rotating desktop backups restore a database plus original and preview", async t => {
  const root = await fixture(t);
  const db = openStore(join(root, "clinic.sqlite"));
  const file = { id: key(), size: 3, preview: { id: key(), size: 2 } };
  await mkdir(join(root, "reports"));
  await writeFile(join(root, "push.json"), "{}");
  await writeFile(join(root, "reports", file.id), "abc");
  await writeFile(join(root, "reports", file.preview.id), "ab");
  await db.commit("q:DEMO", 0, JSON.stringify({ visits: [{ files: [file] }] }));
  try {
    for (let i = 1; i <= 8; i++) await dailyBackup(db, root, Date.UTC(2026, 1, i));
    assert.equal(await dailyBackup(db, root, Date.UTC(2026, 1, 8)), false);
    assert.equal((await readdir(join(root, "backups"))).length, 7);
    const latest = join(root, "backups", "2026-02-08");
    const restored = openStore(join(latest, "clinic.sqlite"));
    try { assert.equal((await restored.read("q:DEMO")).value, (await db.read("q:DEMO")).value); }
    finally { restored.close(); }
    assert.equal(await readFile(join(latest, "reports", file.id), "utf8"), "abc");
    assert.equal(await readFile(join(latest, "reports", file.preview.id), "utf8"), "ab");
  } finally { db.close(); }
});

test("Circuit opens after repeated failures, OTLP excludes secrets and timeouts reject late commits", async t => {
  const run = t.mock.fn(async () => { throw Error("failed"); });
  for (let i = 0; i < 4; i++) await assert.rejects(protectedCall("demo", run));
  assert.equal(run.mock.callCount(), 3);
  const logged = t.mock.method(console, "log", () => {});
  const exported = t.mock.method(globalThis, "fetch", async () => new Response());
  const tasks = [];
  const env = { OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: "https://example.test/v1/traces", OTEL_TOKEN: "private" };
  let late;
  const response = await observe(env, job => tasks.push(job), async signal => {
    late = withDeadline({ commit: () => true }, signal);
    return new Promise(() => {});
  }, 5);
  await Promise.all(tasks);
  assert.equal(response.status, 504);
  assert.throws(() => late.commit("x"));
  const body = exported.mock.calls[0].arguments[1].body;
  const span = JSON.parse(body).resourceSpans[0].scopeSpans[0].spans[0];
  assert.equal(span.traceId, response.headers.get("X-Request-Id"));
  assert.equal(span.status.code, 2);
  assert.doesNotMatch(body + logged.mock.calls[0].arguments[0], /private/);
  assert.equal(p95([...Array(19).fill(10), 999]), 10);
});

test("Request logs distinguish booking, cancellation and emergency outcomes without patient details", async t => {
  const db = openStore(":memory:");
  t.after(() => db.close());
  const logged = t.mock.method(console, "log", () => {});
  const send = body => observe({}, () => {}, (signal, activity) =>
    handleClinic(request(body), withDeadline(db, signal, activity)));
  const q = (await (await send(read)).json()).doctors[0];
  const visitDate = new Date(Date.parse(q.date) + 86400000).toISOString().slice(0, 10);
  const input = { ...book(q), visitDate, slot: "12:00" };
  const cancel = { ...input, action: "cancel" };
  for (const [body, flow, status, reason] of [
    [input, "booking", 200],
    [{ ...input, key: key() }, "booking", 409, "slot_taken"],
    [cancel, "cancellation", 200],
    [cancel, "cancellation", 409, "not_cancellable"],
    [{ ...input, key: key(), emergency: true }, "emergency", 400, "immediate_only"],
    [{ ...book(q), emergency: true }, "emergency", 200],
  ]) {
    const result = await send(body);
    const raw = logged.mock.calls.at(-1).arguments[0], entry = JSON.parse(raw);
    assert.equal(entry.event, "clinic_api");
    assert.equal(entry.traceId, result.headers.get("X-Request-Id"));
    assert.equal(entry.status, status);
    assert.equal(entry.flow, flow);
    assert.equal(entry.outcome, status === 200 ? "success" : "rejected");
    assert.equal(entry.reason, reason);
    for (const secret of [body.name, body.phone, body.key, body.round, body.code])
      assert.ok(!raw.includes(secret));
  }
});

test("Release checks reject missing chunks, roll back failures and protect newer releases", async () => {
  const version = key(), previous = key();
  const request = async url => url.endsWith("clinic")
    ? Response.json({ doctors: [{}], tickets: [] }, { headers: { "X-OPD-Version": version } })
    : url.endsWith("app.css") ? new Response("", { headers: { "Content-Type": "text/css" } })
    : url.endsWith("app.js") ? new Response('import "./chunks/missing.js";' + " ".repeat(1200),
      { headers: { "Content-Type": "text/javascript" } })
    : url.endsWith("/") ? new Response('<script src="/app.js">') : new Response("", { status: 404 });
  assert.equal(await healthy("https://example.test", version, request), false);
  let current = version, calls = 0;
  const options = { previous, version, active: () => current, sleep: () => {},
    check: () => false, rollback: id => { current = id; calls++; } };
  await verifyRelease({ ...options, check: () => true });
  assert.equal(calls, 0);
  await assert.rejects(verifyRelease(options), /Reverted/);
  assert.equal(current, previous);
  current = key();
  await assert.rejects(verifyRelease(options), /newer/);
  assert.equal(calls, 1);
});

test("Two load-balanced Node processes serve Brotli assets and share bookings", async t => {
  const dir = await fixture(t);
  const socket = createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  await new Promise(done => socket.close(done));
  const cluster = fork(new URL("../cluster.mjs", import.meta.url), [], {
    env: { ...process.env, PORT: String(port), OPD_DATA_DIR: dir, OPD_WORKERS: "2" },
    silent: true, windowsHide: true,
  });
  try {
    let logs = "";
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error("Cluster failed to start")), 12000);
      cluster.stdout.on("data", bytes => {
        logs += bytes;
        if (logs.split("SmartOPD is ready").length >= 3) { clearTimeout(timer); resolve(); }
      });
    });
    const origin = "http://127.0.0.1:" + port;
    const callback = await fetch(origin + "/api/oauth/google/callback?code=private-code");
    assert.equal(callback.status, 200);
    assert.equal(callback.headers.get("referrer-policy"), "no-referrer");
    assert.doesNotMatch(await callback.text(), /private-code/);
    assert.match((await fetch(origin + "/google-callback.js")).headers.get("content-type"), /javascript/);
    const asset = await fetch(origin + "/app.js", { headers: { "accept-encoding": "br" } });
    assert.equal(asset.headers.get("content-encoding"), "br");
    assert.ok((await asset.text()).includes("SmartOPD"));
    const plain = await fetch(origin + "/app.js", { headers: { "accept-encoding": "br;q=0" } });
    assert.equal(plain.headers.get("content-encoding"), null);
    const chunk = (await plain.text()).match(/\.\/(chunks\/chunk-[\w-]+\.js)/)[1];
    assert.equal((await fetch(origin + "/" + chunk)).status, 200);
    const post = data => fetch(origin + "/api/clinic", {
      method: "POST", headers: { "X-OPD": "1", "Content-Type": "application/json", Connection: "close" },
      body: JSON.stringify(data),
    });
    const q = (await (await post(read)).json()).doctors[0];
    const input = book(q);
    const booking = await post(input);
    assert.equal(booking.status, 200);
    const cookie = booking.headers.get("set-cookie").split(";")[0];
    for (let i = 0; i < 4; i++) {
      const r = await fetch(origin + "/api/clinic", { method: "POST",
        headers: { "X-OPD": "1", "Content-Type": "application/json", cookie, Connection: "close" },
        body: JSON.stringify(read) });
      assert.equal((await r.json()).tickets[0].name, input.name);
    }
    assert.doesNotMatch(logs, /Private Demo|9876543210|backup_failed/);
  } finally {
    if (cluster.connected) cluster.send("stop");
    if (cluster.exitCode === null) await once(cluster, "exit");
  }
});
