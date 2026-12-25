import { openStore } from "../backend/sqlite.mjs";
import { handleClinic } from "../backend/clinic.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
test("Local SQLite persists bookings and rejects stale revisions after reopening", async () => {
  const dir = mkdtempSync(join(tmpdir(), "opd-test-"));
  const file = join(dir, "clinic.sqlite");
  let db = openStore(file);
  async function send(body) {
    const res = await handleClinic(
      new Request("http://localhost/api/clinic", {
        method: "POST",
        headers: { "content-type": "application/json", "x-opd": "1" },
        body: JSON.stringify(body),
      }),
      db,
      true,
    );
    assert.equal(res.status, 200);
    return res.json();
  }
  try {
    const q = (await send({ action: "read" })).doctors[0];
    const key = crypto.randomUUID().replaceAll("-", "");
    const booking = await send({
      action: "book",
      code: q.code,
      round: q.round,
      name: "Test visitor",
      phone: "9876543210", age: 31, gender:"Other",
      key,
    });
    assert.equal(booking.tickets[0].number, 29);
    db.close();
    db = openStore(file);
    assert.equal(await db.commit("q:" + q.code, q.revision, "{}"), false);
    const reopened = await send({ action: "read", keys: [key] });
    assert.equal(reopened.tickets[0].name, "Test visitor");
    assert.deepEqual(reopened.doctors[0].waiting, [25, 26, 27, 28, 29]);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
