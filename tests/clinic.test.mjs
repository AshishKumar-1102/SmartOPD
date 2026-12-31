import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, generateKeyPairSync, sign, createHash } from "node:crypto";
import { turn } from "../lib/turn.ts";
import { openStore } from "../backend/sqlite.mjs";
import { handleClinic, today, googleProof, googleConfig, smsConfig, whatsappConfig, drainJobs } from "../backend/clinic.mjs";

// Deterministic entropy for the six test digits only. The application has no bypass.
const randomValues = globalThis.crypto.getRandomValues.bind(globalThis.crypto);
test.mock.method(globalThis.crypto, "getRandomValues", (buffer) =>
  buffer instanceof Uint8Array && buffer.length === 6
    ? (buffer.set([0, 1, 9, 6, 4, 7]), buffer)
    : randomValues(buffer),
);
const answer = "019647";
function harness() {
  const rows = new Map();
  const store = {
    async archives(offset) {
      return [...rows.values()]
        .filter((r) => r.id.startsWith("history:"))
        .slice(offset, offset + 6);
    },
    async list() {
      return [...rows.values()]
        .filter((r) => r.id.startsWith("q:"))
        .map((r) => ({ ...r }));
    },
    async read(id) {
      return rows.get(id) || null;
    },
    async commit(id, revision, value) {
      if ((rows.get(id)?.revision || 0) !== revision) return false;
      rows.set(id, { id, revision: revision + 1, value });
      return true;
    },
  };
  const password = randomUUID();
  const administrator = actor(store, "admin");
  const api = (action = "read", opts = {}, privileged = false, status = 200) =>
    (privileged ? administrator : actor(store, "patient"))(
      action,
      { email: "admin@example.com", name: "Clinic Admin", ...opts },
      status,
    );
  const setup = async () => {
    const signup = await api("setup", { password }, true);
    assert.equal(signup.me, undefined);
    return (await api("login", { password }, true)).doctors[0];
  };
  const command = (q, action, extra = {}, status = 200) =>
    api(
      action,
      { code: q.code, revision: q.revision, round: q.round, ...extra },
      true,
      status,
    );
  return { api, setup, command, rows, password, store };
}
const booking = (q, name = "Example Visitor") => ({
  code: q.code,
  round: q.round,
  name,
  key: randomUUID().replaceAll("-", ""),
  phone: "9876543210",
  age: 25,
  gender: "Female",
});

test("Compact polling excludes audit history and audit pages require a scoped operator session", async t => {
  const store = openStore(":memory:");
  t.after(() => store.close());
  const api = actor(store, "admin"), owner = account();
  await api("setup", owner);
  let q = (await api("login", owner)).doctors[0];
  const staff = actor(store, "staff"), details = account();
  await api("add-member", { ...details, kind: "staff", hospital: q.hospital });
  await staff("login", details);
  for (let i = 0; i < 3; i++) q = (await api("pause", ref(q))).doctors[0];
  const other = (await api()).doctors.find(d => d.hospital !== q.hospital);
  await api("pause", ref(other));
  assert.ok((await staff("read", { compact: true })).doctors.every(d => !d.audit));
  const first = await staff("audit", { limit: 2 });
  const second = await staff("audit", { limit: 2, offset: 2 });
  assert.equal(first.events.length, 2);
  assert.equal(second.events.length, 1);
  assert.equal(first.total, 3);
  assert.equal((await api("audit")).total, 4);
  const visits = await api("records", { limit: 2, hospital: q.hospital });
  assert.equal(visits.records.length, 2);
  assert.ok(visits.total > 2);
  assert.doesNotMatch(JSON.stringify(visits), /subscription|whatsappOptInAt|owner/);
  assert.equal((await api("records", { query: "' OR 1=1 --" })).records.length, 0);
  await staff("records", {}, 403);
  assert.equal((await staff("audit", { query: "resumed" })).total, 1);
  await staff("audit", { limit: 101 }, 400);
  await staff("audit", { offset: -1 }, 400);
  await actor(store, "patient")("audit", {}, 403);
  await staff("summary", ref(q), 403);
  await staff("listing", ref(q), 403);
  await staff("pause", ref(other), 403);
});

test("A day change across all queues needs no per-doctor follow-up reads", async () => {
  const { api, rows, store } = harness();
  const first = await api();
  for (const row of rows.values()) {
    if (row.id.startsWith("q:")) row.value = JSON.stringify({ ...JSON.parse(row.value), date: "2020-01-01" });
  }
  let reads = 0;
  const read = store.read;
  store.read = id => { if (id.startsWith("q:")) reads++; return read(id); };
  const next = await api();
  assert.equal(next.doctors.length, first.doctors.length);
  assert.ok(next.doctors.every(d => d.date === today()));
  assert.equal(reads, 0);
});

test("No public access to contact details, tracking keys or staff operations", async () => {
  const { api } = harness();
  const q = (await api()).doctors[0];
  const input = booking(q);
  const receipt = await api("book", input);
  assert.equal(receipt.tickets.length, 1);
  assert.equal(receipt.tickets[0].number, 29);
  const snapshot = await api("read", { staff: true });
  assert.equal(snapshot.staff, false);
  for (const text of [
    input.name,
    input.phone,
    input.key,
    "visits",
    "Demo patient",
  ])
    assert.ok(!JSON.stringify(snapshot).includes(text));
  for (const action of [
    "pause",
    "skip",
    "next",
    "walk-in",
    "edit",
    "create",
    "reset",
    "restore",
    "finish",
  ])
    await api(action, input, false, 401);
  await api("cancel", { ...input, key: booking(q).key }, false, 409);
  const result = await api("cancel", { ...input, keys: [input.key] });
  assert.equal(result.tickets[0].status, "cancelled");
  assert.ok(!result.doctors[0].waiting.includes(29));
});
test("Setup, sign-in, logout, failed passwords and lockout", async () => {
  const { api, setup, password } = harness();
  await setup();
  assert.ok((await api("read", {}, true)).me.admin);
  await api("setup", { password }, true, 409);
  await api("logout", {}, true);
  assert.equal((await api("read", {}, true)).me, undefined);
  assert.ok((await api("login", { password }, true)).me.admin);
  await api("logout", {}, true);
  for (let n = 0; n < 5; n++)
    await api("login", { password: "invalid-test" }, true, 401);
  await api("login", { password }, true, 429);
});
test("Parallel bookings have unique serials. Retries return the original token.", async () => {
  const { api } = harness();
  const q = (await api()).doctors[0];
  const inputs = Array.from({ length: 16 }, (_, i) =>
    booking(q, "Patient " + i),
  );
  const results = await Promise.all(inputs.map((x) => api("book", x)));
  const serials = results.map((r) => r.tickets[0].number);
  assert.equal(new Set(serials).size, 16);
  assert.equal((await api("book", inputs[0])).tickets[0].number, serials[0]);
  await api("book", booking(q, "Patient 0"), false, 409);
  assert.equal((await api()).doctors[0].waiting.length, 20);
});
test("Two staff actions on one revision cannot advance twice", async () => {
  const { api, setup, command } = harness();
  const q = await setup();
  await Promise.all([command(q, "next"), command(q, "next", {}, 409)]);
  const updated = (await api("read", {}, true)).doctors[0];
  assert.equal(updated.served, 25);
  assert.equal(updated.visits.filter((t) => t.status === "called").length, 1);
  assert.equal(updated.visits.find((t) => t.number === 24).status, "completed");
});
test("Pause applies to staff and patients. Skipped tokens rejoin at the tail.", async () => {
  const { setup, command, api } = harness();
  let q = await setup();
  q = (await command(q, "pause")).doctors[0];
  await api("book", booking(q), false, 409);
  await command(q, "walk-in", booking(q), 409);
  await command(q, "next", {}, 409);
  q = (await command(q, "pause")).doctors[0];
  const key = q.visits.find((v) => v.number === 25).key;
  q = (await command(q, "skip", { key })).doctors[0];
  assert.ok(!q.waiting.includes(25));
  q = (await command(q, "restore", { key })).doctors[0];
  assert.equal(q.waiting.at(-1), 25);
  q = (await command(q, "finish")).doctors[0];
  assert.equal(q.served, null);
  await command(
    q,
    "skip",
    { key: q.visits.find((v) => v.number === 24).key },
    409,
  );
});
test("Reset invalidates prior tickets and empty queues do not display a stale number", async () => {
  const { setup, command, api } = harness();
  let q = await setup();
  const old = booking(q);
  q = (await command(q, "reset")).doctors[0];
  assert.equal(q.served, null);
  assert.equal(q.waiting.length, 0);
  await api("book", old, false, 409);
  await command(q, "next", {}, 409);
  const walk = booking(q);
  q = (await command(q, "walk-in", walk)).doctors[0];
  assert.deepEqual(q.waiting, [1]);
  const found = await api("read", { keys: [walk.key] });
  assert.equal(found.tickets[0].name, walk.name);
  q = (await command(q, "next")).doctors[0];
  assert.equal(q.served, 1);
  q = (await command(q, "finish")).doctors[0];
  assert.equal(q.served, null);
  await command(q, "reset");
  assert.equal((await api("read", { keys: [walk.key] })).tickets.length, 0);
});
test("Input checks and doctor queue isolation", async () => {
  const { api, setup, command } = harness();
  const q = await setup();
  for (const change of [
    { phone: undefined },
    { phone: "" },
    { age: undefined },
    { age: -1 },
    { age: 121 },
    { age: 5.5 },
    { age: "22" },
    { gender: undefined },
    { gender: "" },
    { gender: "not-an-option" },
    { emergency: "true" },
    { phone: "123" },
    { phone: 55 },
    { name: "  " },
    { key: "a" },
    { name: "<>x" },
  ])
    await api("book", { ...booking(q), ...change }, false, 400);
  const add = {
    hospital: "Example Hospital",
    doctor: "Dr. Example",
    code: "TEST",
    room: "12",
    minutes: 14,
    threshold: 2,
    specialty: "Testing",
  };
  await command(q, "create", { ...add, minutes: 0 }, 400);
  const created = await command(q, "create", add);
  const doctor = created.doctors.find((d) => d.code === add.code);
  await command(q, "create", add, 409);
  await command(doctor, "edit", { ...add, threshold: 5 });
  const output = await api("book", booking(doctor));
  assert.equal(output.doctors.find((d) => d.code === add.code).threshold, 5);
  assert.deepEqual(output.doctors.find((d) => d.code === add.code).waiting, [
    1,
  ]);
  assert.deepEqual(output.doctors[0].waiting, q.waiting);
});
test("India midnight rolls the queue and clears yesterday’s visits", async () => {
  assert.equal(today(Date.parse("2026-02-01T18:29:59Z")), "2026-02-01");
  assert.equal(today(Date.parse("2026-02-01T18:30:00Z")), "2026-02-02");
  const { api, rows } = harness();
  const q = (await api()).doctors[0];
  const row = rows.get("q:" + q.code);
  row.value = JSON.stringify({ ...JSON.parse(row.value), date: "2020-02-01" });
  const fresh = (await api()).doctors[0];
  assert.notEqual(fresh.round, q.round);
  assert.deepEqual(fresh.waiting, []);
});

// Each actor has a separate cookie jar and can only use actions exposed by the API.
function actor(store, portal, cookies = new Map()) {
  const tab = randomUUID().replaceAll("-", "");
  return async function send(
    action = "read",
    params = {},
    status = 200,
    upload,
  ) {
    if (portal === "admin") {
      params = { adminKey: tab, ...params };
      if (["login", "setup"].includes(action) && !("challenge" in params)) {
        const proof = await send("captcha");
        params = { challenge: proof.challenge, answer, ...params };
      }
    }
    const req = new Request("https://example.test/api/clinic", {
      method: "POST",
      headers: {
        "x-opd": "1",
        "content-type": "application/json",
        ...(upload
          ? {
              "content-type": "application/octet-stream",
              "x-opd-file": encodeURIComponent(
                JSON.stringify({ portal, action, ...params }),
              ),
            }
          : {}),
        cookie: [...cookies]
          .map(([name, value]) => name + "=" + value)
          .join("; "),
      },
      body: upload || JSON.stringify({ portal, action, ...params }),
    });
    const res = await handleClinic(req, store);
    if (action === "download" && res.ok) {
      assert.equal(res.status, status);
      return res;
    }
    const body = await res.json();
    assert.equal(
      res.status,
      status,
      portal + " " + action + " " + (body.error || ""),
    );
    const cookie = res.headers.get("set-cookie");
    if (cookie) {
      assert.match(cookie, /HttpOnly; SameSite=Strict; Secure/);
      const [name, value] = cookie.split(";")[0].split("=");
      cookies.set(name, value);
    }
    return body;
  };
}
const ref = (q) => ({ code: q.code, round: q.round, revision: q.revision });
const account = () => ({
  email: randomUUID() + "@example.com",
  password: randomUUID(),
  name: "Example User",
});

test("Patient accounts recover today's own tokens on a new device and keep the public display anonymous", async () => {
  const { store } = harness();
  const patient = actor(store, "patient"),
    other = actor(store, "patient"),
    secondDevice = actor(store, "patient");
  const person = account();
  const initial = await patient("register", person);
  const q = initial.doctors[0],
    input = booking(q);
  const receipt = await patient("book", input);
  assert.equal(receipt.tickets[0].owned, true);
  await patient("next", ref(q), 403);
  await patient("approve-member", { ...person, memberRole: "staff" }, 403);
  assert.equal((await other("register", account())).tickets.length, 0);
  assert.equal(
    (
      await secondDevice("login", {
        ...person,
        email: person.email.toUpperCase(),
      })
    ).tickets[0].key,
    input.key,
  );
  const board = await patient("read", { portal: "display", keys: [input.key] });
  assert.equal(board.tickets.length, 0);
  assert.equal(board.me, undefined);
  await patient("logout");
  assert.equal((await patient()).tickets.length, 0);
  await secondDevice("cancel", input);
  await secondDevice("forget", input);
  assert.equal((await secondDevice()).tickets.length, 0);
});

test("Only administrators assign staff and doctors. Roster access and queue changes follow the assignment and revocation", async () => {
  const { store, api, setup } = harness();
  const q = await setup();
  const doc = actor(store, "doctor"),
    desk = actor(store, "staff"),
    doctorAccount = account(),
    receptionist = account();
  await doc("login", doctorAccount, 401);
  await desk("login", receptionist, 401);
  const unapproved = await doc("register", {
    ...doctorAccount,
    admin: true,
    assigned: q.code,
  });
  assert.equal(unapproved.me, undefined);
  assert.equal(unapproved.doctors[0].roster, undefined);
  assert.equal((await desk("register", receptionist)).staff, false);
  await desk("login", receptionist, 403);
  await doc("login", doctorAccount, 403);
  await doc("register", doctorAccount, 409);
  const pending = (await api("read", {}, true)).members;
  assert.equal(pending.filter((m) => m.pending).length, 2);
  const doctorId = pending.find((a) => a.role === "doctor").id;
  await api(
    "approve-member",
    {
      member: pending.find((a) => a.role === "staff").id,
      hospital: q.hospital,
    },
    true,
  );
  await desk("approve-member", { member: doctorId, assigned: q.code }, 403);
  await api(
    "approve-member",
    { member: doctorId, assigned: "MISSING" },
    true,
    400,
  );
  const result = await api(
    "approve-member",
    { member: doctorId, assigned: q.code },
    true,
  );
  assert.equal((await doc()).me, undefined);
  const other = result.doctors[1];
  const deskPage = await desk("login", receptionist);
  assert.ok(deskPage.staff);
  assert.equal(deskPage.members, undefined);
  await desk("remove-member", { member: doctorId }, 403);
  await desk("google-client", { clientId: "" }, 403);
  const snapshot = await doc("login", doctorAccount);
  assert.equal(snapshot.me.code, q.code);
  assert.ok(snapshot.doctors[0].roster.length);
  assert.equal(snapshot.doctors.filter((d) => d.roster).length, 1);
  assert.equal(snapshot.doctors[0].visits, undefined);
  assert.ok(
    !JSON.stringify(snapshot).includes('"phone"') &&
      !JSON.stringify(snapshot).includes('"key"'),
  );
  await doc("next", ref(other), 403);
  await doc("reset", ref(q), 403);
  const progressed = await doc("next", ref(q));
  assert.equal(progressed.doctors[0].served, q.waiting[0]);
  const skipped = await doc("skip", {
    ...ref(progressed.doctors[0]),
    number: q.waiting[1],
  });
  assert.ok(!skipped.doctors[0].waiting.includes(q.waiting[1]));
  await api("remove-member", { member: doctorId }, true);
  assert.equal((await doc()).me, undefined);
  await doc("next", ref(skipped.doctors[0]), 401);
});

test("A shared browser must sign out to switch portals, including direct API and OAuth requests", async () => {
  const { setup, api, store } = harness();
  const q = await setup();
  const doctor = account(), staff = account();
  await api("add-member", { ...doctor, kind: "doctor", assigned: q.code }, true);
  await api("add-member", { ...staff, kind: "staff", hospital: q.hospital }, true);
  const cookies = new Map();
  const doc = actor(store, "doctor", cookies), desk = actor(store, "staff", cookies);
  const patient = actor(store, "patient", cookies);
  const input = booking(q);
  await patient("book", input);
  await doc("login", staff, 401);
  await desk("login", doctor, 401);
  for (const [role, current, credentials, other, second] of [
    ["doctor", doc, doctor, desk, staff], ["staff", desk, staff, doc, doctor],
  ]) {
    assert.equal((await current("login", credentials)).me.role, role);
    const signedIn = new Map(cookies);
    for (const blocked of [other, patient, actor(store, "admin", cookies)]) {
      const hidden = await blocked("read", { keys: [input.key], staff: true });
      assert.equal(hidden.blockedBy, role);
      assert.equal(hidden.me, undefined);
      assert.deepEqual(hidden.tickets, []);
      assert.deepEqual(hidden.doctors, []);
    }
    await other("login", second, 403);
    await other("challenge", {}, 403);
    await actor(store, "admin", cookies)("captcha", {}, 403);
    await other("next", ref(q), 403);
    await other("logout", {}, 403);
    await patient("cancel", input, 403);
    assert.equal((await current()).me.role, role);
    const tv = await current("read", { portal: "display", keys: [input.key] });
    assert.equal(tv.doctors[0].waiting.at(-1), 29);
    assert.equal(tv.me, undefined);
    assert.deepEqual(tv.tickets, []);
    await current("logout");
    assert.equal((await actor(store, role, signedIn)()).me, undefined);
  }
  assert.equal((await patient()).tickets[0].status, "waiting");
});

test("All five views agree on the live line and emergency review, cancellation and calls are audited once", async t => {
  const store = openStore(":memory:");
  t.after(() => store.close());
  const admin = actor(store, "admin"), doc = actor(store, "doctor");
  const desk = actor(store, "staff"), patient = actor(store, "patient");
  const owner = account(), doctor = account(), staff = account();
  await admin("setup", owner);
  const q = (await admin("login", owner)).doctors[0];
  await admin("add-member", { ...doctor, kind: "doctor", assigned: q.code });
  await admin("add-member", { ...staff, kind: "staff", hospital: q.hospital });
  await desk("login", staff);
  await doc("login", doctor);
  const compare = async () => {
    const states = await Promise.all([patient(), doc(), desk(), admin(), patient("read", { portal: "display" })]);
    const line = ({ revision, round, date, paused, waiting, served, fullSlots, delayUntil }) =>
      ({ revision, round, date, paused, waiting, served, fullSlots, delayUntil });
    const expected = line(states[0].doctors[0]);
    for (const state of states) assert.deepEqual(line(state.doctors[0]), expected);
    for (const v of states[0].tickets) {
      for (const list of [states[1].doctors[0].roster, states[2].doctors[0].visits, states[3].doctors[0].visits]) {
        assert.equal(list.find(item => item.number === v.number).status, v.status);
      }
    }
    return states[3].doctors[0];
  };
  const normal = booking(q, "Routine Example");
  const urgent = { ...booking(q, "Emergency Example"), emergency: true };
  await patient("book", normal);
  await patient("book", urgent);
  await patient("book", urgent);
  let latest = await compare();
  assert.equal(latest.served, 24);
  assert.equal(latest.waiting[0], 30);
  await doc("priority", { ...ref(latest), number: 30, reason: "Emergency" });
  await patient("cancel", normal);
  await patient("cancel", normal, 409);
  latest = await compare();
  assert.ok(!latest.waiting.includes(29));
  await desk("pause", ref(latest));
  latest = await compare();
  assert.equal(latest.paused, true);
  await desk("pause", ref(latest));
  await doc("next", ref(await compare()));
  assert.equal((await compare()).served, 30);
  await patient("cancel", urgent, 409);
  const log = (await desk("audit")).events;
  assert.deepEqual(log.filter(e => e.number === 29).map(e => e.action),
    ["Cancelled", "Booked online"]);
  assert.deepEqual(log.filter(e => e.number === 30).map(e => [e.action, e.role]), [
    ["Called", "doctor"], ["Confirmed emergency priority", "doctor"],
    ["Emergency requested online", "patient"],
  ]);
  for (const value of [normal.key, normal.name, urgent.key, urgent.name, urgent.phone])
    assert.ok(!JSON.stringify(log).includes(value));
});

test("Two ahead counts actual waiting order and an active consultation", () => {
  const v = { number: 27, status: "waiting" };
  const queue = { paused: false, served: 45, waiting: [100, 27, 10] };
  assert.equal(turn(queue, v), "two");
  assert.equal(turn({ ...queue, paused: true }, v), null);
  assert.equal(turn({ ...queue, served: null }, v), null);
  assert.equal(turn({ ...queue, served: null, waiting: [100, 10, 27] }, v), "two");
  for (const status of ["missed", "skipped", "scheduled", "cancelled", "expired"])
    assert.equal(turn(queue, { ...v, status }), null);
});

test("A real queue transition triggers three, two, next, then called and clears", async () => {
  const { setup, api, command } = harness();
  let q = await setup();
  const input = booking(q);
  const status = async () => {
    const s = await api("read", { keys: [input.key] });
    q = s.doctors[0];
    return turn(q, s.tickets[0]);
  };
  await api("book", input);
  assert.equal(await status(), null);
  for (let i = 0; i < 4; i++) {
    await command(q, "next");
    assert.equal(await status(), [null, "three", "two", "next"][i]);
  }
  await command(q, "pause");
  assert.equal(await status(), null);
  await command(q, "pause");
  assert.equal(await status(), "next");
  await command(q, "skip", { key: input.key });
  assert.equal(await status(), null);
  await command(q, "restore", { key: input.key });
  assert.equal(await status(), "next");
  await command(q, "next");
  assert.equal(await status(), "called");
  await command(q, "finish");
  assert.equal(await status(), null);
});

// Use the same test key across requests, as the verifier caches Google's keys.
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
function mockGoogle(t, tokenEndpoint) {
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (tokenEndpoint && String(url) === "https://oauth2.googleapis.com/token")
      return tokenEndpoint(options);
    assert.equal(String(url), "https://www.googleapis.com/oauth2/v3/certs");
    return Response.json({
      keys: [{ ...publicKey.export({ format: "jwk" }), kid: "fixture", alg: "RS256", use: "sig" }],
    });
  });
}
function googleSigner({ challenge, googleClient }) {
  const encode = (obj) =>
    Buffer.from(JSON.stringify(obj)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  return (changes = {}) => {
    const header = encode({ alg: "RS256", kid: "fixture" });
    const claims = encode({
      iss: "https://accounts.google.com",
      sub: "fixture-user",
      email: "opd@example.com",
      email_verified: true,
      iat: now,
      exp: now + 90,
      nonce: challenge,
      aud: googleClient,
      ...changes,
    });
    const message = header + "." + claims;
    return (
      message +
      "." +
      sign("sha256", Buffer.from(message), privateKey).toString("base64url")
    );
  };
}
test("Google sign-in checks signed claims, rejects replay and requires staff to link from a password session", async (t) => {
  const { store, setup } = harness();
  await setup();
  const patient = actor(store, "patient"),
    doctor = actor(store, "doctor"),
    staff = actor(store, "staff");
  const { challenge, googleClient } = await patient("challenge");
  const signed = googleSigner({ challenge, googleClient });
  for (const change of [
    { nonce: "wrong" },
    { aud: "different" },
    { email_verified: false },
    { iss: "https://example.org" },
    { exp: Math.floor(Date.now() / 1000) - 30 },
  ])
    await assert.rejects(() =>
      googleProof(
        signed(change),
        googleClient,
        challenge,
        async () => publicKey,
      ),
    );
  mockGoogle(t);
  const google = await patient("google", { credential: signed() });
  assert.equal(google.me.role, "patient");
  assert.ok(google.me.linked);
  await patient("logout");
  await patient("google", { credential: signed() }, 401);
  await doctor(
    "google",
    { credential: signed({ nonce: (await doctor("challenge")).challenge }) },
    403,
  );
  const admin = account();
  const { store: privateStore, setup: seed, api: manage } = harness();
  const clinic = await seed();
  const owner = actor(privateStore, "staff");
  await manage(
    "add-member",
    { kind: "staff", ...admin, hospital: clinic.hospital },
    true,
  );
  await owner("login", admin);
  const link = async (action, email) =>
    owner(
      action,
      {
        credential: signed({
          nonce: (await owner("challenge")).challenge,
          email,
        }),
      },
      email === admin.email ? 200 : 403,
    );
  await link("link-google", "other@example.com");
  assert.ok((await link("link-google", admin.email)).me.linked);
  await owner("logout");
  assert.equal((await link("google", admin.email)).me.role, "staff");
  await staff("google", { credential: "invalid" }, 401);
});

const webClient = "12345-clinic.apps.googleusercontent.com";
const googleEnv = {
  GOOGLE_CLIENT_ID: webClient, GOOGLE_CLIENT_SECRET: "test-secret-only",
  GOOGLE_OAUTH_ORIGIN: "https://example.test",
};
test("Google settings use the current Web client and never expose a private credential", async () => {
  const { setup, api, store } = harness();
  await setup();
  assert.equal(googleConfig({}), undefined);
  const changed = await api("google-client", { clientId: webClient }, true);
  assert.equal(changed.googleClient, webClient);
  const staff = actor(store, "staff");
  const popup = await staff("challenge");
  assert.deepEqual(Object.keys(popup).sort(), ["challenge", "googleClient"]);
  assert.equal(popup.googleClient, webClient);
  for (const env of [
    { GOOGLE_CLIENT_ID: webClient },
    { ...googleEnv, GOOGLE_OAUTH_ORIGIN: "https://other.test" },
    { ...googleEnv, GOOGLE_CLIENT_ID: googleEnv.GOOGLE_CLIENT_SECRET },
  ]) {
    store.config = { google: googleConfig(env) };
    const info = await staff();
    assert.equal(info.googleManaged, true);
    assert.equal(info.googleRedirect, false);
    assert.doesNotMatch(JSON.stringify(info), /test-secret-only/);
    await staff("challenge", { flow: "redirect" }, 403);
    await api("google-client", { clientId: "" }, true, 409);
  }
  store.config = { google: googleConfig(googleEnv) };
  for (const role of ["patient", "admin"])
    await actor(store, role)("challenge", { flow: "redirect" }, 403);
});

for (const role of ["doctor", "staff"]) {
  test(role + " OAuth 2.0 binds the code to its browser, account, purpose and portal", async t => {
    const { setup, api, store } = harness();
    const q = await setup(), member = account();
    await api("add-member", { ...member, kind: role, assigned: q.code, hospital: q.hospital }, true);
    store.config = { google: googleConfig(googleEnv) };
    const cookies = new Map(), portal = actor(store, role, cookies);
    const info = await portal();
    assert.equal(info.googleRedirect, true);
    assert.equal(info.googleClient, webClient);
    assert.doesNotMatch(JSON.stringify(info), /test-secret-only/);
    const flow = "redirect", redirect = "https://example.test/api/oauth/google/callback";
    const issued = new Map(), exchanges = [];
    const begin = async link => {
      const { authorizationUrl } = await portal("challenge", { flow, link });
      const url = new URL(authorizationUrl), params = url.searchParams;
      assert.equal(url.origin + url.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
      assert.doesNotMatch(authorizationUrl, /test-secret-only|code_verifier/);
      assert.equal(params.get("client_id"), webClient);
      assert.equal(params.get("redirect_uri"), redirect);
      assert.equal(params.get("scope"), "openid email");
      assert.equal(params.get("response_type"), "code");
      assert.equal(params.get("code_challenge_method"), "S256");
      assert.match(params.get("nonce"), /^[0-9a-f]{64}$/);
      const code = randomUUID(), state = params.get("state");
      issued.set(code, params);
      return { code, state, flow };
    };
    mockGoogle(t, ({ body, method, redirect }) => {
      exchanges.push({ params: Object.fromEntries(body), method, redirect });
      const params = issued.get(body.get("code"));
      const signed = googleSigner({ challenge: params.get("nonce"), googleClient: webClient });
      return Response.json({ id_token: signed({ email: member.email }) });
    });
    await portal("challenge", { flow, link: true }, 401);
    await portal("google", await begin(false), 409);
    assert.equal((await portal()).me, undefined);
    await portal("login", member);
    const link = await begin(true);
    await portal("google", link, 401);
    await portal("link-google", { ...link, state: link.state + "a" }, 401);
    await portal("logout");
    await portal("login", member);
    await portal("link-google", link, 401);
    assert.equal(exchanges.length, 1);
    assert.deepEqual(await portal("link-google", await begin(true)), { ok: true });
    assert.ok((await portal()).me.linked);
    await portal("logout");
    const login = await begin(false);
    await actor(store, role)("google", login, 401);
    await actor(store, role === "doctor" ? "staff" : "doctor", cookies)("google", login, 401);
    assert.equal(exchanges.length, 2);
    // Simulate a concurrent update while Google verifies the authorization code.
    const commit = store.commit;
    store.commit = async () => { store.commit = commit; return false; };
    assert.deepEqual(await portal("google", login), { ok: true });
    assert.equal((await portal()).me.role, role);
    await portal("google", login, 401);
    assert.equal(exchanges.length, 3);
    for (const { params, method, redirect: policy } of exchanges) {
      assert.equal(method, "POST");
      assert.equal(policy, "manual");
      assert.equal(params.client_id, webClient);
      assert.equal(params.client_secret, googleEnv.GOOGLE_CLIENT_SECRET);
      assert.equal(params.grant_type, "authorization_code");
      assert.equal(params.redirect_uri, redirect);
      assert.equal(createHash("sha256").update(params.code_verifier).digest("base64url"),
        issued.get(params.code).get("code_challenge"));
    }
  });
}

test("Existing password-only administrator must authenticate to attach an email. Password changes revoke older sessions", async () => {
  const { store, setup, rows, password } = harness();
  await setup();
  const row = rows.get("staff"),
    { salt, password: hash } = JSON.parse(row.value).accounts[0];
  row.value = JSON.stringify({
    salt,
    password: hash,
    failures: 0,
    lockedUntil: 0,
    sessions: [],
  });
  const first = actor(store, "admin"),
    second = actor(store, "admin"),
    details = { email: "admin@example.org", password };
  assert.ok((await first()).legacy);
  await first("login", account(), 401);
  assert.ok((await first("login", details)).me.admin);
  assert.equal((await second()).legacy, false);
  await second("login", details);
  const replacement = randomUUID();
  await second("password", { current: password, password: replacement });
  assert.equal((await first()).me, undefined);
  await first("login", details, 401);
  assert.ok(
    (await first("login", { ...details, password: replacement })).me.admin,
  );
});

test("Only a verified site owner may bootstrap a public installation", async () => {
  const { store } = harness();
  store.config = {
    origin: "https://example.test",
    ownerOnly: true,
    isOwner: false,
  };
  const desk = actor(store, "admin");
  assert.equal((await desk()).ownerRequired, true);
  await desk("setup", account(), 403);
  const person = account();
  const falseClaim = { ...person, password: randomUUID() };
  await actor(store, "staff")("register", falseClaim);
  store.config.isOwner = true;
  assert.equal((await desk("setup", person)).me, undefined);
  await desk("login", falseClaim, 401);
  assert.ok((await desk("login", person)).me.admin);
});

test("Priority and one-time two-slot hold preserve serials and the active consultation", async () => {
  const { api, setup, command } = harness();
  let q = await setup();
  const v = (n) => q.visits.find((t) => t.number === n);
  const item = () => ({ code: q.code, round: q.round, key: v(25).key });
  await api("hold", item());
  await api("hold", item(), false, 409);
  q = (await api("read", {}, true)).doctors[0];
  assert.deepEqual(q.waiting, [26, 27, 25, 28]);
  q = (await command(q, "priority", { key: v(28).key, reason: "Pregnancy" }))
    .doctors[0];
  q = (await command(q, "priority", { key: v(27).key, reason: "Emergency" }))
    .doctors[0];
  assert.deepEqual(q.waiting, [27, 28, 26, 25]);
  assert.equal(q.served, 24);
  const publicData = await api("read", { keys: [v(27).key] });
  assert.ok(!JSON.stringify(publicData).includes("Emergency"));
  q = (await command(q, "delay", { delay: 15 })).doctors[0];
  assert.ok(q.delayUntil > Date.now() + 14 * 60000);
  assert.equal((await api()).doctors[0].delay, "Stepped out");
  q = (await command(q, "delay", { delay: 0 })).doctors[0];
  assert.equal(q.delayUntil, 0);
  assert.ok(
    q.audit.some((e) => e.action.includes("Emergency") && e.role === "admin"),
  );
});

test("No show requires two recalls and a third timeout. Requeue and confirmed arrival stop the timer", async () => {
  const { api, setup, command, rows } = harness();
  let q = await setup();
  q = (await command(q, "timer", { minutes: 1 })).doctors[0];
  q = (await command(q, "next")).doctors[0];
  const timeOut = async () => {
    const row = rows.get("q:" + q.code),
      entry = JSON.parse(row.value);
    entry.visits.find((v) => v.status === "called").deadline = Date.now() - 10;
    row.value = JSON.stringify(entry);
    q = (await api("read", {}, true)).doctors[0];
  };
  const token = () => q.visits.find((v) => v.number === 25);
  await timeOut();
  assert.equal(token().recalls, 1);
  await timeOut();
  assert.equal(token().recalls, 2);
  assert.equal(q.served, 25);
  await timeOut();
  assert.equal(q.served, null);
  assert.equal(token().status, "missed");
  q = (await command(q, "restore", { key: token().key })).doctors[0];
  assert.equal(q.waiting.at(-1), 25);
  q = (await command(q, "next")).doctors[0];
  const key = q.visits.find((v) => v.number === 26).key;
  q = (await command(q, "check-in", { key })).doctors[0];
  const confirmed = q.visits.find((v) => v.number === 26);
  assert.ok(confirmed.responded);
  assert.equal(confirmed.deadline, undefined);
  assert.ok(
    q.audit.some((e) => e.role === "system" && e.action === "Marked missed"),
  );
});

function reportStore(store) {
  const files = new Map();
  store.files = {
    async clear(ids) {
      ids.forEach((id) => files.delete(id));
    },
    async put(k, b) {
      files.set(k, b);
    },
    async get(k) {
      return files.get(k)?.slice().buffer;
    },
    async remove(k) {
      files.delete(k);
    },
  };
  return files;
}

test("Patient upload, physician access, summary history and service routing keep one token without disclosing files or notes via receipt", async () => {
  const { store, setup, api, command } = harness();
  const files = reportStore(store);
  let q = await setup();
  q = (await command(q, "reset")).doctors[0];
  const patient = actor(store, "patient"),
    doctor = actor(store, "doctor"),
    stranger = actor(store, "patient"),
    other = actor(store, "doctor");
  const d = account(),
    o = account();
  for (const [actor, account, assigned] of [
    [doctor, d, q.code],
    [other, o, "DOC102"],
  ]) {
    await actor("register", account);
    const { members } = await api("read", {}, true);
    await api(
      "approve-member",
      { member: members.find((m) => m.email === account.email).id, assigned },
      true,
    );
  }
  await stranger("register", account());
  await doctor("login", d);
  await other("login", o);
  const params = booking(q);
  await patient("book", params);
  const upload = { ...params, name: "example-report.pdf" };
  const bytes = Buffer.from("%PDF-1.6\n" + "synthetic test data".repeat(8));
  await stranger("upload", upload, 403, bytes);
  await patient("upload", upload, 400, Buffer.from("not a document"));
  await patient("upload", upload, 200, bytes);
  q = (await doctor()).doctors[0];
  const file = q.roster[0].files[0];
  assert.equal(file.name, upload.name);
  const which = { ...ref(q), number: 1, file: file.id };
  await other("download", which, 403);
  await stranger("download", { ...which, key: params.key }, 403);
  const read = await doctor("download", which);
  assert.equal(read.headers.get("content-type"), "application/pdf");
  assert.deepEqual(Buffer.from(await read.arrayBuffer()), bytes);
  q = (await doctor("next", ref(q))).doctors[0];
  q = (
    await doctor("summary", {
      ...ref(q),
      number: 1,
      diagnosis: "Synthetic example",
      medicines: "Test field",
      dosage: "Test directions",
      followUp: "2099-06-02",
    })
  ).doctors[0];
  assert.equal((await patient()).history[0].diagnosis, "Synthetic example");
  assert.equal((await stranger()).history.length, 0);
  const publicData = JSON.stringify(await api("read", { keys: [params.key] }));
  for (const label of [file.id, upload.name, "Synthetic example"])
    assert.ok(!publicData.includes(label));
  q = (await doctor("route", { ...ref(q), number: 1, stage: "ECG" }))
    .doctors[0];
  assert.equal(q.served, null);
  assert.equal((await patient()).tickets[0].stage, "ECG");
  q = (await api("read", {}, true)).doctors[0];
  assert.ok(JSON.stringify(q).includes("Synthetic example"));
  assert.equal(
    (await api("archive", {}, true)).notes[0].diagnosis,
    "Synthetic example",
  );
  const desk = actor(store, "staff"),
    employee = account();
  await api(
    "add-member",
    { kind: "staff", ...employee, hospital: q.hospital },
    true,
  );
  const office = await desk("login", employee);
  assert.ok(!JSON.stringify(office).includes("Synthetic example"));
  await desk("archive", {}, 403);
  await desk("download", { ...which, key: params.key }, 403);
  const privateReport = await api(
    "download",
    { ...which, key: params.key },
    true,
  );
  assert.deepEqual(Buffer.from(await privateReport.arrayBuffer()), bytes);
  q = (
    await command(q, "payment", { key: params.key, method: "UPI", amount: 350 })
  ).doctors[0];
  assert.equal((await patient()).tickets[0].fee.amount, 350);
  q = (await command(q, "desk-next", { key: params.key })).doctors[0];
  assert.ok((await patient()).tickets[0].serviceCalled);
  q = (await command(q, "desk-finish", { key: params.key })).doctors[0];
  assert.equal((await patient()).tickets[0].status, "completed");
  await command(q, "reset");
  assert.equal(files.size, 0);
  assert.equal((await patient()).history.length, 1);
  assert.equal((await patient()).tickets.length, 0);
});

test("Web Push requests prompt delivery at two ahead, next and called without repeating two ahead", async (t) => {
  const { store, api, setup, command } = harness();
  const pair = () =>
    generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({
      format: "jwk",
    });
  const pub = (k) =>
    Buffer.concat([
      Buffer.from([4]),
      Buffer.from(k.x, "base64url"),
      Buffer.from(k.y, "base64url"),
    ]).toString("base64url");
  const server = pair(),
    browser = pair();
  store.config = {
    origin: "https://example.test",
    VAPID_PUBLIC: pub(server),
    VAPID_PRIVATE: server.d,
  };
  const endpoint = "https://fcm.googleapis.com/fcm/send/test-only";
  const subscription = {
    endpoint,
    keys: {
      auth: Buffer.alloc(16, 2).toString("base64url"),
      p256dh: pub(browser),
    },
  };
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url, options });
    return new Response(null, { status: 201 });
  });
  let q = await setup();
  const input = booking(q);
  await api("book", { ...input, subscription });
  const refresh = async () => (await api("read", {}, true)).doctors[0];
  q = await refresh();
  await api(
    "alerts",
    {
      ...input,
      subscription: {
        ...subscription,
        endpoint: "https://unrelated.example.com/push",
      },
    },
    false,
    400,
  );
  for (let i = 0; i < 3; i++) q = (await command(q, "next")).doctors[0];
  assert.equal(calls.length, 3);
  const high = new Headers(calls[2].options.headers);
  assert.equal(high.get("urgency"), "high");
  assert.equal(high.get("ttl"), "60");
  for (const action of ["pause", "pause", "next", "next"])
    q = (await command(q, action)).doctors[0];
  assert.equal(calls.length, 5);
  assert.deepEqual(calls.map(c => new Headers(c.options.headers).get("urgency") === "high"),
    [false, false, true, true, true]);
  for (const c of calls) {
    assert.equal(c.url, endpoint);
    assert.ok(c.options.body.byteLength > 50);
    assert.equal(
      new Headers(c.options.headers).get("content-encoding"),
      "aes128gcm",
    );
  }
  assert.ok(!JSON.stringify(await refresh()).includes(endpoint));
});

const testSms = {
  TWILIO_ACCOUNT_SID: "AC" + "2".repeat(32),
  TWILIO_AUTH_TOKEN: "fake-sms-token",
  TWILIO_SMS_FROM: "+14155550123",
  TWILIO_SMS_DAILY_LIMIT: "10",
};
test("SMS needs configuration, patient consent and an unchanged booking number", async t => {
  const { setup, api, command, store } = harness();
  const calls = t.mock.method(globalThis, "fetch", async () => new Response());
  for (const field of Object.keys(testSms))
    assert.equal(smsConfig({ ...testSms, [field]: "" }), undefined);
  for (const limit of ["0", "-1", "1.5", "invalid"])
    assert.equal(smsConfig({ ...testSms, TWILIO_SMS_DAILY_LIMIT: limit }), undefined);
  const q = await setup();
  assert.equal((await api()).smsReady, false);
  await api("book", { ...booking(q, "No sender"), sms: true });
  store.config = { origin: "https://example.test", sms: smsConfig(testSms) };
  assert.equal((await api()).smsReady, true);
  await api("book", { ...booking(q, "No consent"), sms: "true" });
  const changed = { ...booking(q, "New phone"), sms: true };
  let doc = (await api("book", changed)).doctors[0];
  assert.equal(calls.mock.callCount(), 1);
  doc = (await command(doc, "edit-token", { ...changed, phone: "9123456789" })).doctors[0];
  doc = (await command(doc, "walk-in", { ...booking(doc, "Walk in"), sms: true })).doctors[0];
  for (let i = 0; i < 7; i++) doc = (await command(doc, "next")).doctors[0];
  assert.equal(calls.mock.callCount(), 1);
});

test("SMS confirms booking and sends one reminder on entering the 2–3 range", async t => {
  const { setup, api, command, store, rows } = harness();
  store.config = { origin: "https://example.test", sms: smsConfig(testSms) };
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url, options });
    return new Response(null, { status: 201 });
  });
  const input = { ...booking(await setup()), phone: "+91 98765 43210", sms: true };
  const booked = await api("book", input);
  assert.doesNotMatch(JSON.stringify(booked), /smsOptInAt|smsReminderClaimed|fake-sms-token|9876543210/);
  await api("book", input);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.body.get("Body"), "SmartOPD: Token #029 booked.");
  let q = booked.doctors[0];
  for (const action of ["next", "next", "pause", "pause", "next", "next", "next"])
    q = (await command(q, action)).doctors[0];
  assert.equal(calls.length, 2);
  assert.equal(calls[1].options.body.get("Body"), "SmartOPD: Token #029. 3 patients ahead. Please get ready.");
  for (const { url, options } of calls) {
    assert.equal(url, "https://api.twilio.com/2010-04-01/Accounts/" + testSms.TWILIO_ACCOUNT_SID + "/Messages.json");
    assert.equal(options.redirect, "manual");
    assert.equal(options.body.get("From"), testSms.TWILIO_SMS_FROM);
    assert.equal(options.body.get("To"), "+919876543210");
    assert.equal(options.body.get("ValidityPeriod"), "60");
    assert.ok(!options.body.toString().includes(input.key));
  }
  assert.ok(![...rows.keys()].some(key => key.includes("9876543210")));
});

test("Booking already two away combines SMS, enforces daily limits and tolerates a provider failure", async t => {
  const { setup, api, store } = harness();
  store.config = { origin: "https://example.test", sms: smsConfig({ ...testSms, TWILIO_SMS_DAILY_LIMIT: "1" }) };
  const calls = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 400 }));
  t.mock.method(console, "warn", () => {});
  await setup();
  for (const q of (await api()).doctors.slice(2, 4)) {
    const input = { ...booking(q), sms: true };
    await api("book", input);
    await api("book", input);
    assert.equal(calls.mock.callCount(), 1);
  }
  assert.match(calls.mock.calls[0].arguments[1].body.get("Body"), /booked\. 2 patients ahead/);
});

test("Background SMS uses the current position, drops cancelled bookings and honors the recipient cap", async t => {
  const store = openStore(":memory:");
  t.after(() => store.close());
  store.config = { origin: "https://example.test", sms: smsConfig(testSms) };
  const calls = [];
  t.mock.method(globalThis, "fetch", async (_, options) => {
    calls.push(options.body.get("Body"));
    return new Response(null, { status: 201 });
  });
  const admin = actor(store, "admin"), patient = actor(store, "patient"), owner = account();
  await admin("setup", owner);
  let q = (await admin("login", owner)).doctors[0];
  const first = { ...booking(q), sms: true };
  q = (await patient("book", first)).doctors[0];
  const [job] = await store.pendingJobs();
  assert.doesNotMatch(job.payload, /9876543210|Example Visitor|fake-sms-token/);
  await Promise.all([drainJobs(store), drainJobs(store)]);
  assert.equal(calls.length, 1);
  for (let i = 0; i < 3; i++) q = (await admin("next", ref(q))).doctors[0];
  await drainJobs(store);
  assert.equal(calls.length, 2);
  assert.match(calls[1], /2 patients ahead/);
  const cancelled = { ...booking(q, "Cancelled"), sms: true };
  await patient("book", cancelled);
  await patient("cancel", cancelled);
  await drainJobs(store);
  assert.equal(calls.length, 2);
  const visitDate = new Date(Date.parse(q.date) + 86400000).toISOString().slice(0, 10);
  for (const [name, slot] of [["One", "12:00"], ["Two", "13:00"], ["Three", "14:00"]]) {
    await store.clean(Math.floor(Date.now() / 60000) - 1);
    await patient("book", { ...booking(q, name), visitDate, slot, sms: true });
    await drainJobs(store);
  }
  assert.equal(calls.length, 4);
  assert.ok(calls[2].endsWith("booked for " + visitDate + " at 12:00 IST."));
});

const testWhatsApp = {
  TWILIO_ACCOUNT_SID: "AC" + "0".repeat(32),
  TWILIO_AUTH_TOKEN: "demo-secret",
  TWILIO_WHATSAPP_FROM: "+14155550123",
  TWILIO_WHATSAPP_CONTENT_SID: "HX" + "1".repeat(32),
  TWILIO_WHATSAPP_DAILY_LIMIT: "1",
};

test("WhatsApp stays off without a sender, explicit budget and patient consent", async (t) => {
  const { store, setup, api, command } = harness();
  const calls = t.mock.method(globalThis, "fetch", async () => new Response());
  const q = await setup();
  assert.equal(whatsappConfig({}), undefined);
  for (const field of Object.keys(testWhatsApp))
    assert.equal(whatsappConfig({ ...testWhatsApp, [field]: "" }), undefined);
  const settings = { origin: "https://example.test" };
  store.config = settings;
  assert.equal((await api()).whatsappReady, false);
  const input = booking(q);
  await api("book", { ...input, whatsapp: true });
  store.config.whatsapp = whatsappConfig(testWhatsApp);
  assert.equal((await api()).whatsappReady, true);
  await api("book", booking(q, "No consent"));
  const changed = booking(q, "Changed details");
  await api("book", { ...changed, whatsapp: true });
  let doc = (await api()).doctors[0];
  doc = (await command(doc, "edit-token", { ...changed, phone: "9123456789" })).doctors[0];
  for (let i = 0; i < 5; i++) doc = (await command(doc, "next")).doctors[0];
  assert.equal(calls.mock.callCount(), 0);
});

test("Only the opted-in booking number gets a WhatsApp request at two ahead, once even on failure", async (t) => {
  const { store, setup, api, command } = harness();
  store.config = { origin: "https://example.test", whatsapp: whatsappConfig(testWhatsApp) };
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url, options });
    return Response.json({ code: 63003 }, { status: 400 });
  });
  t.mock.method(console, "warn", () => {});
  let q = await setup();
  const input = { ...booking(q), phone: "+91 98765 43210", whatsapp: true };
  const booked = await api("book", input);
  assert.doesNotMatch(JSON.stringify(booked), /whatsappOptInAt|demo-secret|9876543210/);
  q = booked.doctors[0];
  for (let i = 0; i < 2; i++) q = (await command(q, "next")).doctors[0];
  assert.equal(calls.length, 0);
  q = (await command(q, "next")).doctors[0];
  assert.equal(calls.length, 1);
  const { url, options } = calls[0];
  assert.equal(url, "https://api.twilio.com/2010-04-01/Accounts/" + testWhatsApp.TWILIO_ACCOUNT_SID + "/Messages.json");
  assert.equal(options.body.get("To"), "whatsapp:+919876543210");
  assert.equal(options.body.get("From"), "whatsapp:" + testWhatsApp.TWILIO_WHATSAPP_FROM);
  assert.equal(options.body.get("ContentSid"), testWhatsApp.TWILIO_WHATSAPP_CONTENT_SID);
  assert.deepEqual(JSON.parse(options.body.get("ContentVariables")), { 1: "029" });
  for (const value of [input.name, input.key, input.gender, "demo-secret"])
    assert.ok(!decodeURIComponent(options.body.toString()).includes(value));
  for (const action of ["pause", "pause", "next", "next"])
    q = (await command(q, action)).doctors[0];
  assert.equal(q.served, 29);
  assert.equal(calls.length, 1);
});

test("A new token already two away gets the alert immediately and respects the daily cap", async (t) => {
  const { store, setup, api } = harness();
  store.config = { origin: "https://example.test", whatsapp: whatsappConfig(testWhatsApp) };
  const calls = t.mock.method(globalThis, "fetch", async () => new Response());
  await setup();
  // Both doctors initially have one consultation in progress and one waiting.
  for (const q of (await api()).doctors.slice(2, 4)) {
    const input = { ...booking(q), whatsapp: true };
    await api("book", input);
    await api("book", input);
    assert.equal(calls.mock.callCount(), 1);
  }
});

test("Opt-in email sends the three milestones with no clinical details, and leaves no email in public responses", async (t) => {
  const { store, setup, command, api, rows } = harness();
  let q = await setup();
  const patient = actor(store, "patient"),
    person = account();
  await patient("register", person);
  const row = rows.get("staff"),
    dir = JSON.parse(row.value);
  dir.accounts.find((u) => u.role === "patient").google =
    "verified-test-account";
  row.value = JSON.stringify(dir);
  store.config = {
    origin: "https://example.test",
    RESEND_FROM: "notify@example.test",
    RESEND_API_KEY: "test-only",
  };
  const emails = [];
  t.mock.method(globalThis, "fetch", async (url, p) => {
    emails.push({ url, ...JSON.parse(p.body) });
    return Response.json({ id: "example" });
  });
  const input = booking(q);
  await patient("book", { ...input, mail: true });
  q = (await api("read", {}, true)).doctors[0];
  for (let i = 0; i < 5; i++) q = (await command(q, "next")).doctors[0];
  assert.equal(emails.length, 3);
  assert.ok(emails[0].text.includes("booked"));
  assert.ok(emails[1].text.includes("3 patients"));
  assert.ok(emails[2].text.includes("your turn"));
  for (const mail of emails) {
    assert.equal(mail.to[0], person.email);
    assert.ok(!mail.text.includes(input.name));
    assert.ok(!mail.text.includes(input.key));
  }
  assert.ok(
    !JSON.stringify(await api("read", { keys: [input.key] })).includes(
      person.email,
    ),
  );
});

test("No-login booking, emergency review, private demographics and confirmed priority ordering", async () => {
  const { api, setup, command, store } = harness();
  let q = await setup();
  const guest = actor(store, "patient"),
    another = actor(store, "patient"),
    doc = actor(store, "doctor");
  const person = account();
  await doc("register", person);
  const member = (await api("read", {}, true)).members[0].id;
  await api("approve-member", { member, assigned: q.code }, true);
  await doc("login", person);
  const input = {
    ...booking(q, "Baby Example"),
    age: 0,
    phone: "+91 98765 43210",
    emergency: true,
  };
  const booked = await guest("book", input);
  assert.equal(booked.me, undefined);
  assert.equal(booked.tickets[0].emergencyRequested, true);
  assert.equal(booked.doctors[0].served, 24);
  assert.deepEqual(booked.doctors[0].waiting, [29, 25, 26, 27, 28]);
  assert.equal((await guest()).tickets[0].owned, true);
  assert.equal((await another()).tickets.length, 0);
  const shared = (await another("read", { keys: [input.key] })).tickets[0];
  for (const k of [
    "phone",
    "age",
    "gender",
    "emergencyRequested",
    "priority",
    "files",
    "fee",
    "note",
  ])
    assert.equal(shared[k], undefined);
  assert.equal(shared.owned, false);
  assert.equal((await guest("book", input)).tickets.length, 1);
  await another("book", { ...booking(q, "Another visitor"), emergency: true });
  await api("book", { ...booking(q, "Ordinary"), priority: "Emergency" });
  q = (await api("read", {}, true)).doctors[0];
  assert.deepEqual(q.waiting, [29, 30, 25, 26, 27, 28, 31]);
  const v = q.visits.find((v) => v.key === input.key);
  assert.equal(v.age, 0);
  assert.equal(v.gender, "Female");
  assert.equal(v.phone, "9876543210");
  assert.equal(v.emergencyRequested, true);
  assert.ok(
    q.audit.some((e) => e.number === 29 && e.action.includes("Emergency")),
  );
  const roster = (await doc()).doctors[0].roster.find((v) => v.number === 29);
  assert.equal(roster.age, 0);
  assert.equal(roster.gender, "Female");
  assert.equal(roster.phone, undefined);
  assert.ok(roster.emergencyRequested);
  q = (
    await command(q, "priority", {
      key: q.visits.find((v) => v.number === 26).key,
      reason: "Emergency",
    })
  ).doctors[0];
  assert.deepEqual(q.waiting, [26, 29, 30, 25, 27, 28, 31]);
  q = (await command(q, "priority", { key: v.key, reason: "" })).doctors[0];
  assert.equal((await guest()).tickets[0].emergencyRequested, undefined);
  assert.deepEqual(q.waiting, [26, 30, 25, 27, 28, 31, 29]);
  q = (await command(q, "next")).doctors[0];
  assert.equal(q.served, 26);
  assert.equal((await guest("read", { portal: "display" })).tickets.length, 0);
});
test("Declined team applicants have no access and may reapply", async () => {
  const { setup, api, store } = harness();
  await setup();
  const desk = actor(store, "staff");
  const person = account();
  await desk("register", person);
  const request = (await api("read", {}, true)).members[0];
  await api("remove-member", { member: request.id }, true);
  await desk("login", person, 401);
  await desk("register", person);
  await api("approve-member", { member: request.id }, true, 409);
  await desk("login", person, 403);
});

test("Clearing patient access from a shared browser keeps the visit and the team account intact", async () => {
  const { store, api, setup } = harness();
  const q = await setup();
  const device = actor(store, "patient");
  const ticket = booking(q);
  await device("book", ticket);
  assert.equal((await device()).tickets.length, 1);
  assert.equal(
    (await device("logout", { keys: [ticket.key] })).tickets.length,
    0,
  );
  assert.equal((await device()).tickets.length, 0);
  const tracking = (await device("read", { keys: [ticket.key] })).tickets[0];
  assert.equal(tracking.owned, false);
  assert.equal(tracking.status, "waiting");
  const clinic = await api("read", {}, true);
  assert.ok(clinic.me.admin);
  assert.equal(clinic.doctors[0].waiting.at(-1), 29);
});

test("Administrator CAPTCHA requires the issuing browser, a fresh answer, password and a separate tab session", async () => {
  const { setup, store, password, rows } = harness();
  await setup();
  const a = actor(store, "admin"),
    b = actor(store, "admin");
  const id = { email: "admin@example.com", password };
  await a("login", { ...id, challenge: "" }, 403);
  const challenge = await a("captcha");
  assert.ok(challenge.image.startsWith("data:image/"));
  assert.ok(challenge.audio.startsWith("data:audio/wav"));
  assert.equal(challenge.answer, undefined);
  const attempt = { ...id, challenge: challenge.challenge, answer };
  await b("login", attempt, 403);
  await a("login", { ...attempt, answer: "" }, 403);
  await a("login", attempt, 403);
  const stale = await a("captcha");
  const row = rows.get("admin-captcha");
  row.value = JSON.stringify(
    JSON.parse(row.value).map((c) => ({ ...c, expires: Date.now() - 1 })),
  );
  await a("login", { ...attempt, challenge: stale.challenge }, 403);
  const fresh = { ...attempt, challenge: (await a("captcha")).challenge };
  assert.equal((await a("login", fresh)).me.role, "admin");
  await a("login", fresh, 403);
  assert.equal(
    (await a("read", { adminKey: randomUUID().replaceAll("-", "") })).me,
    undefined,
  );
  for (const portal of ["staff", "doctor", "patient", "display"]) {
    const snapshot = await a("read", { portal });
    assert.equal(snapshot.members, undefined);
    assert.equal(snapshot.patients, undefined);
    assert.equal(snapshot.me, undefined);
  }
  for (const action of ["register", "challenge", "google", "link-google"])
    await a(action, id, 403);
});
test("Old staff administrator moves to Administration and must sign in again", async () => {
  const { setup, store, rows, password } = harness();
  await setup();
  const row = rows.get("staff"),
    old = JSON.parse(row.value);
  old.accounts[0].role = "staff";
  old.accounts[0].google = "legacy";
  row.value = JSON.stringify(old);
  const id = { email: "admin@example.com", password };
  await actor(store, "staff")("login", id, 401);
  const migrated = await actor(store, "admin")("login", id);
  assert.equal(migrated.me.role, "admin");
  assert.equal(migrated.me.linked, false);
  assert.equal(JSON.parse(row.value).accounts[0].role, "staff");
  assert.equal(JSON.parse(rows.get("staff").value).accounts[0].role, "admin");
});
test("Hospital separation, direct enrollment and unlisting preserve existing visits", async () => {
  const { api, setup, store, command } = harness();
  let q = await setup();
  const pub = await api();
  assert.ok(new Set(pub.doctors.map((d) => d.hospital)).size >= 3);
  const other = pub.doctors.find((d) => d.hospital !== q.hospital);
  const employee = account();
  const desk = actor(store, "staff");
  const result = await api(
    "add-member",
    { ...employee, kind: "staff", hospital: other.hospital },
    true,
  );
  const roster = await desk("login", employee);
  assert.ok(roster.doctors.every((d) => d.hospital === other.hospital));
  assert.equal(roster.members, undefined);
  assert.equal(roster.patients, undefined);
  await desk("pause", ref(q), 403);
  await desk("setup", account(), 403);
  await desk("add-member", { kind: "staff", ...account() }, 403);
  for (const action of ["reset", "create", "edit", "listing"])
    await desk(action, ref(other), 403);
  await desk("archive", {}, 403);
  await api("book", { ...booking(q), hospital: other.hospital }, false, 409);
  const guest = actor(store, "patient");
  await guest("book", { ...booking(q), hospital: q.hospital });
  q = (await api("read", {}, true)).doctors[0];
  q = (await command(q, "listing", { hidden: true })).doctors[0];
  assert.equal(q.hidden, true);
  await guest("book", booking(q, "Second"), 409);
  assert.equal((await guest()).tickets[0].number, 29);
  await api("remove-member", { member: result.members[0].id }, true);
  assert.equal((await desk()).me, undefined);
  const doc = actor(store, "doctor"),
    identity = account();
  const created = await api(
    "add-member",
    { kind: "doctor", ...identity, assigned: other.code },
    true,
  );
  assert.equal((await doc("login", identity)).me.code, other.code);
  await doc("remove-member", { member: created.members[0].id }, 403);
  await api("remove-member", { member: created.members[0].id }, true);
  assert.equal((await doc()).me, undefined);
});

// A browser shares cookies across tabs. Changes outside the active form must
// never desynchronise its displayed digits from the submitted challenge.
test("Two open Administration tabs can each submit the challenge they see", async () => {
  const { store } = harness();
  const jar = new Map();
  const first = actor(store, "admin", jar);
  const second = actor(store, "admin", jar);
  const user = account();
  const a = await first("captcha");
  const b = await second("captcha");
  assert.notEqual(a.challenge, b.challenge);
  await first("setup", { ...user, challenge: a.challenge, answer });
  const loggedIn = await second("login", {
    ...user,
    challenge: b.challenge,
    answer,
  });
  assert.equal(loggedIn.me.role, "admin");
  assert.equal((await first()).me, undefined);
  assert.equal((await second()).me.role, "admin");
});

test("Admin setup and login validate the visible code even if a CAPTCHA cookie is dropped", async () => {
  const { store } = harness();
  const jar = new Map();
  const admin = actor(store, "admin", jar);
  const user = account();
  for (const action of ["setup", "login"]) {
    const { challenge } = await admin("captcha");
    jar.clear();
    const response = await admin(action, { ...user, challenge, answer });
    if (action === "setup") assert.equal(response.me, undefined);
    else assert.equal(response.me.role, "admin");
  }
  assert.ok(jar.has("smartopd_session"));
  assert.equal((await admin()).me.role, "admin");
  jar.clear();
  assert.equal((await admin()).me, undefined);
});

test("A late CAPTCHA response cannot invalidate a different displayed challenge", async () => {
  const { store, setup, password } = harness();
  await setup();
  const admin = actor(store, "admin");
  const displayed = await admin("captcha");
  await admin("captcha");
  const payload = {
    challenge: displayed.challenge,
    answer,
    email: "admin@example.com",
    password,
  };
  const ok = await admin("login", payload);
  assert.equal(ok.me.role, "admin");
  await admin("login", payload, 403);
});

test("Refreshing the CAPTCHA retires only its predecessor and preserves leading zeroes", async () => {
  const { store, setup, password } = harness();
  await setup();
  const a = actor(store, "admin");
  const b = actor(store, "admin");
  const creds = { email: "admin@example.com", password };
  await a("captcha", { adminKey: "" }, 400);
  const old = await a("captcha");
  const current = await a("captcha", { replaceChallenge: old.challenge });
  const stale = await a(
    "login",
    { ...creds, challenge: old.challenge, answer },
    403,
  );
  assert.match(stale.error, /expired or was already used/);
  await b("captcha", { replaceChallenge: current.challenge });
  const bad = await a(
    "login",
    { ...creds, challenge: current.challenge, answer: "019646" },
    403,
  );
  assert.match(bad.error, /digits did not match/);
  await a("login", { ...creds, challenge: current.challenge, answer }, 403);
  const fresh = await a("captcha");
  assert.ok(fresh.expiresIn > 0 && fresh.expiresIn <= 180000);
  const successful = await a("login", {
    ...creds,
    challenge: fresh.challenge,
    answer: "019647",
  });
  assert.equal(successful.me.role, "admin");
});

test("A valid CAPTCHA still requires the correct password and cannot be reused after a wrong password", async () => {
  const { store, setup, password } = harness();
  await setup();
  const admin = actor(store, "admin");
  const { challenge } = await admin("captcha");
  const attempt = { email: "admin@example.com", challenge, answer, password };
  const bad = await admin("login", { ...attempt, password: randomUUID() }, 401);
  assert.match(bad.error, /email or password/);
  await admin("login", attempt, 403);
  assert.equal((await admin()).me, undefined);
  const retry = { ...attempt, challenge: (await admin("captcha")).challenge };
  assert.equal((await admin("login", retry)).me.role, "admin");
});

function clinicClock(t, when = "2027-02-18T08:00") {
  let now = Date.parse(when + ":00+05:30");
  t.mock.method(Date, "now", () => now);
  return (next) => {
    now = Date.parse(next + ":00+05:30");
  };
}

test("A scheduled visit survives reset and India midnight, then enters once at the requested time", async (t) => {
  const at = clinicClock(t, "2027-02-18T23:59");
  const { setup, store, api, command, password } = harness();
  let q = await setup();
  const guest = actor(store, "patient");
  const input = { ...booking(q), visitDate: "2027-02-19", slot: "11:00" };
  const booked = await guest("book", input);
  assert.deepEqual(booked.doctors[0].waiting, q.waiting);
  assert.equal(booked.tickets[0].status, "scheduled");
  assert.equal(booked.tickets[0].number, 1);
  assert.equal(booked.doctors[0].upcoming, undefined);
  assert.ok(!JSON.stringify(await api()).includes(input.name));
  q = (await api("read", {}, true)).doctors[0];
  assert.equal(q.upcoming[0].slot, input.slot);
  assert.equal(q.bookingHours[23], 1);
  assert.equal(booked.doctors[0].bookingHours, undefined);
  await command(q, "reset");
  at("2027-02-19T00:00");
  q = (await guest()).doctors[0];
  assert.deepEqual(q.waiting, []);
  assert.equal((await guest()).tickets[0].key, input.key);
  const walk = await api("book", booking(q, "Visitor Two"));
  assert.deepEqual(walk.doctors[0].waiting, [2]);
  at("2027-02-19T10:59");
  assert.equal((await guest()).tickets[0].status, "scheduled");
  at("2027-02-19T11:00");
  const [x, y] = await Promise.all([guest(), guest()]);
  for (const snap of [x, y]) {
    assert.deepEqual(snap.doctors[0].waiting, [2, 1]);
    assert.equal(snap.tickets[0].status, "waiting");
    assert.equal(snap.tickets[0].slot, "11:00");
    assert.equal(snap.tickets[0].joinedAt, Date.now());
  }
  assert.equal((await guest()).tickets.length, 1);
  // The simulated day change also expires our administrator session.
  assert.equal(
    (await api("read", {}, true)).doctors[0].bookingHours,
    undefined,
  );
  const counts = (await api("login", { password }, true)).doctors[0]
    .bookingHours;
  assert.equal(counts[0], 1);
  assert.equal(counts[23], 0);
});

test("Scheduled reports stay private, follow the correct day's token and expire on cancellation or rollover", async (t) => {
  const clock = clinicClock(t);
  const { store, setup, api, command } = harness();
  const files = reportStore(store);
  let q = (await command(await setup(), "reset")).doctors[0];
  const patient = actor(store, "patient");
  const stranger = actor(store, "patient");
  const doctor = actor(store, "doctor");
  const staff = actor(store, "staff");
  const other = actor(store, "doctor");
  const credentials = account();
  const first = booking(q, "Today");
  const later = { ...booking(q, "Later"), visitDate: "2027-02-20", slot: "10:00" };
  const cancel = { ...booking(q, "Cancel"), visitDate: "2027-02-21", slot: "10:00" };
  const bytes = Buffer.from("%PDF-1.7\n" + "sample".repeat(10));
  for (const input of [first, later, cancel]) {
    const result = await patient("book", input);
    assert.equal(result.tickets.find((v) => v.key === input.key).number, 1);
    await patient("upload", { ...input, name: input.name + ".pdf" }, 200, bytes);
  }
  assert.equal(files.size, 3);
  for (const [who, kind, user, assignment] of [
    [doctor, "doctor", credentials, { assigned: q.code }],
    [staff, "staff", account(), { hospital: q.hospital }],
    [other, "doctor", account(), { assigned: "DOC102" }],
  ]) {
    await api("add-member", { kind, ...user, ...assignment }, true);
    await who("login", user);
  }
  q = (await doctor()).doctors[0];
  const pending = q.upcoming[0];
  assert.equal(pending.files[0].name, "Later.pdf");
  assert.equal(pending.key, undefined);
  assert.equal(pending.phone, undefined);
  const file = pending.files[0].id;
  const params = { ...ref(q), number: 1, file, visitDate: later.visitDate };
  for (const snapshot of [await staff(), await other(), await stranger("read", { keys: [later.key] })]) {
    assert.ok(!JSON.stringify(snapshot).includes(file));
    assert.ok(!JSON.stringify(snapshot).includes("Later.pdf"));
  }
  for (const denied of [staff, other, stranger])
    await denied("download", { ...params, key: later.key }, denied === stranger ? 401 : 403);
  await doctor("download", { ...params, visitDate: q.date }, 404);
  await doctor("download", { ...params, visitDate: cancel.visitDate }, 404);
  await doctor("upload", { ...params, name: "x.pdf" }, 403, bytes);
  const response = await doctor("download", params);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
  await patient("download", { ...later, file });
  for (const name of ["second.pdf", "third.pdf"])
    await patient("upload", { ...cancel, name }, 200, bytes);
  await patient("upload", { ...cancel, name: "fourth.pdf" }, 409, bytes);
  assert.equal(files.size, 5);
  await patient("cancel", cancel);
  assert.equal(files.size, 2);
  await patient("upload", cancel, 409, bytes);
  q = (await command((await api("read", {}, true)).doctors[0], "reset")).doctors[0];
  assert.deepEqual([...files.keys()], [file]);
  clock("2027-02-20T09:59");
  q = (await doctor("login", credentials)).doctors[0];
  assert.equal(q.upcoming[0].files[0].id, file);
  await doctor("download", { ...params, ...ref(q) });
  clock("2027-02-20T10:00");
  q = (await doctor()).doctors[0];
  assert.equal(q.roster[0].files[0].id, file);
  await doctor("download", { ...ref(q), number: 1, file });
  clock("2027-02-21T08:00");
  await patient();
  assert.equal(files.size, 0);
});

test("Date bounds, stale slots, duplicates and emergency rules are checked by the server", async (t) => {
  clinicClock(t, "2027-02-18T11:15");
  const { setup, store, api } = harness();
  const q = await setup();
  const guest = actor(store, "patient");
  for (const [visitDate, slot, status] of [
    ["2027-02-17", "12:00", 400],
    ["2027-02-30", "15:00", 400],
    ["2027-03-05", "12:00", 400],
    ["2027-02-18", "11:00", 409],
    ["2027-02-19", "now", 400],
    ["2027-02-19", "09:30", 400],
    ["2027-02-19", "17:00", 400],
    ["2027-02-19", null, 400],
    ["", "12:00", 400],
  ])
    await guest("book", { ...booking(q), visitDate, slot }, status);
  const future = { ...booking(q), visitDate: "2027-03-04", slot: "12:00" };
  await guest("book", { ...future, emergency: true }, 400);
  await api("walk-in", future, true, 400);
  await guest("book", future);
  assert.equal((await guest("book", future)).tickets.length, 1);
  await guest("book", { ...future, key: booking(q).key, slot: "13:00" }, 409);
  const emergency = await guest("book", {
    ...booking(q),
    emergency: true,
    slot: "now",
    visitDate: q.date,
  });
  assert.equal(emergency.doctors[0].waiting[0], 29);
  assert.equal(
    emergency.tickets.find((v) => v.emergencyRequested).status,
    "waiting",
  );
});

test("Only one concurrent booking wins a doctor slot. Cancellation releases it with a fresh token", async (t) => {
  const at = clinicClock(t, "2027-02-18T09:54");
  const { setup, store, api, command } = harness();
  const q = await setup();
  const slot = { visitDate: q.date, slot: "10:00" };
  const attempts = await Promise.all(Array.from({ length: 8 }, async (_, i) => {
    const input = { action: "book", ...booking(q, "Patient " + i), ...slot };
    const response = await handleClinic(new Request("https://example.test/api/clinic", {
      method: "POST", headers: { "X-OPD": "1", "Content-Type": "application/json" },
      body: JSON.stringify(input),
    }), store);
    return { status: response.status, body: await response.json() };
  }));
  assert.equal(attempts.filter(a => a.status === 200).length, 1);
  for (const a of attempts.filter(a => a.status !== 200)) {
    assert.equal(a.status, 409);
    assert.match(a.body.error, /time slot is full/);
  }
  const updated = (await api("read", {}, true)).doctors[0];
  assert.ok(updated.fullSlots.includes(q.date + " 10:00"));
  assert.equal(updated.upcoming.length, 1);
  const other = (await api()).doctors[1];
  await api("book", { ...booking(other), ...slot });
  const v = updated.upcoming[0];
  const freed = await api("cancel", { ...ref(updated), key: v.key }, true);
  assert.ok(!freed.doctors[0].fullSlots.includes(q.date + " 10:00"));
  assert.ok(freed.doctors[1].fullSlots.includes(q.date + " 10:00"));
  assert.match(freed.doctors[0].audit.at(-1).action, /Cancelled booking/);
  const replacement = await api("book", {
    ...booking(q, "New visitor"),
    ...slot,
  });
  assert.equal(replacement.tickets[0].number, 30);
  let now = (await api("read", {}, true)).doctors[0];
  await command(now, "reset");
  now = (await api("read", {}, true)).doctors[0];
  assert.deepEqual(now.waiting, []);
  assert.equal(now.upcoming.length, 1);
  at("2027-02-18T10:01");
  const active = (await api("read", {}, true)).doctors[0];
  assert.equal(active.waiting.length, 1);
  assert.ok(!active.waiting.includes(v.number));
  assert.equal(active.upcoming.length, 0);
});

test("Slot start closes booking and slot end expires waiting tokens before a write, even when paused", async t => {
  const at = clinicClock(t, "2027-02-18T09:59");
  const { setup, api, store, rows } = harness();
  const q = await setup();
  const patient = actor(store, "patient"), desk = actor(store, "staff");
  const staff = account();
  await api("add-member", { ...staff, kind: "staff", hospital: q.hospital }, true);
  await desk("login", staff);
  const input = { ...booking(q), visitDate: q.date, slot: "10:00" };
  const next = { ...booking(q, "Next slot"), visitDate: q.date, slot: "11:00" };
  await patient("book", input);
  await patient("book", next);
  at("2027-02-18T10:00");
  const closed = await patient("book", { ...input, ...booking(q, "Too late") }, 409);
  assert.match(closed.error, /started/);
  const live = (await desk()).doctors[0];
  assert.equal(live.waiting.at(-1), 29);
  await desk("pause", ref(live));
  at("2027-02-18T10:59");
  assert.equal((await patient()).tickets.find(v => v.key === input.key).status, "waiting");
  at("2027-02-18T11:00");
  const denied = await desk("check-in", input, 409);
  assert.match(denied.error, /expired/);
  const saved = JSON.parse(rows.get("q:" + q.code).value);
  assert.equal(saved.visits.find(v => v.key === input.key).status, "expired");
  await patient("cancel", input, 409);
  await patient("respond", input, 409);
  await patient("book", input, 409);
  await desk("restore", input, 409);
  await desk("payment", { ...input, method: "Cash", amount: 250 }, 409);
  const state = await patient();
  assert.equal(state.tickets.find(v => v.key === input.key).status, "expired");
  assert.equal(state.tickets.find(v => v.key === next.key).status, "waiting");
  const updated = (await desk()).doctors[0];
  assert.deepEqual(updated.waiting, [25, 26, 27, 28, 30]);
  assert.equal(updated.audit.filter(e => e.action.startsWith("Expired booking")).length, 1);
  assert.equal(updated.audit.find(e => e.action.startsWith("Expired booking")).role, "system");
  await patient("forget", input);
  assert.equal((await patient()).tickets.length, 1);
});

test("After an idle hour a reservation expires directly and never triggers a turn or a live queue entry", async t => {
  const at = clinicClock(t, "2027-02-18T15:59");
  const { setup, api, store, password } = harness();
  const q = await setup();
  const patient = actor(store, "patient");
  const input = { ...booking(q), visitDate: q.date, slot: "16:00" };
  await patient("book", input);
  at("2027-02-18T17:00");
  const [a, b] = await Promise.all([patient(), patient()]);
  for (const state of [a, b]) {
    assert.equal(state.tickets[0].status, "expired");
    assert.equal(state.tickets[0].joinedAt, undefined);
    assert.deepEqual(state.doctors[0].waiting, q.waiting);
    assert.equal(turn(state.doctors[0], state.tickets[0]), null);
  }
  const latest = (await api("login", { password }, true)).doctors[0];
  assert.deepEqual(latest.upcoming, []);
  assert.equal(latest.audit.filter(e => e.action.startsWith("Expired booking")).length, 1);
  assert.ok(!latest.audit.some(e => e.action.includes("joined the queue")));
  const fresh = await patient("book", booking(q));
  assert.equal(fresh.doctors[0].waiting.at(-1), 30);
});

test("An expired call cannot be acknowledged, skipped or restored. Confirmed consultations can finish", async t => {
  const at = clinicClock(t, "2027-02-18T09:59");
  const { setup, api, command, store } = harness();
  const q = (await command(await setup(), "reset")).doctors[0];
  const patient = actor(store, "patient"), doc = actor(store, "doctor");
  const doctor = account();
  await api("add-member", { ...doctor, kind: "doctor", assigned: q.code }, true);
  await doc("login", doctor);
  for (const slot of ["10:00", "11:00", "12:00"]) {
    await patient("book", { ...booking(q, "Patient " + slot), visitDate: q.date, slot });
  }
  at("2027-02-18T10:59");
  const first = (await doc("next", ref((await doc()).doctors[0]))).doctors[0];
  assert.equal(first.served, 1);
  at("2027-02-18T11:00");
  await doc("respond", { ...ref(first), number: 1 }, 409);
  await doc("skip", { ...ref(first), number: 1 }, 409);
  const second = (await doc()).doctors[0];
  assert.equal(second.served, null);
  assert.equal(second.roster[0].deadline, undefined);
  assert.equal(second.roster[0].status, "expired");
  await doc("skip", { ...ref(second), number: 2 });
  at("2027-02-18T12:00");
  const third = (await doc()).doctors[0];
  assert.equal(third.roster[1].status, "expired");
  await doc("restore", { ...ref(third), number: 2 }, 409);
  const called = (await doc("next", ref(third))).doctors[0];
  await doc("respond", { ...ref(called), number: 3 });
  at("2027-02-18T13:00");
  const confirmed = (await doc()).doctors[0];
  assert.equal(confirmed.served, 3);
  const done = (await doc("finish", ref(confirmed))).doctors[0];
  assert.equal(done.roster[2].status, "completed");
});

test("Only assigned staff, doctors and administration see scheduled visits", async (t) => {
  clinicClock(t);
  const { setup, store, api } = harness();
  const q = await setup();
  const scheduled = { ...booking(q), slot: "15:00", visitDate: q.date };
  await api("book", scheduled);
  const admin = await api("read", {}, true);
  assert.equal(admin.doctors[0].upcoming[0].key, scheduled.key);
  const other = admin.doctors.find((d) => d.hospital !== q.hospital);
  for (const [kind, assignment, visible] of [
    ["doctor", { assigned: q.code }, true],
    ["doctor", { assigned: other.code }, false],
    ["staff", { hospital: q.hospital }, true],
    ["staff", { hospital: other.hospital }, false],
  ]) {
    const credentials = account();
    await api("add-member", { kind, ...credentials, ...assignment }, true);
    const team = await actor(store, kind)("login", credentials);
    const pending = team.doctors.flatMap((d) => d.upcoming || []);
    assert.equal(pending.length, visible ? 1 : 0);
    if (visible && kind === "doctor") {
      assert.equal(pending[0].key, undefined);
      assert.equal(pending[0].phone, undefined);
    }
  }
  const publicBoard = JSON.stringify(await api("read", { portal: "display" }));
  assert.ok(!publicBoard.includes(scheduled.name));
  assert.ok(!publicBoard.includes(scheduled.key));
});
