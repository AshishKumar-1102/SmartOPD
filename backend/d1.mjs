import schema from "./schema.sql";
import { ClinicError } from "../lib/clinic.ts";
import { daysAhead } from "../lib/schedule.ts";
import { tables, countHit, cleanLimits, versions, enqueue, pendingJobs,
  claimJobs, readMany, auditPage, recordsPage } from "./operations.mjs";

// A 4 MiB report exceeds D1's 2 MB row limit. Store 1 MiB parts in one
// transaction. Base64 avoids expanding every byte into a JSON number in D1.
const partSize = 1024 * 1024;
const reportsSchema = `
  CREATE TABLE IF NOT EXISTS clinic_reports (
    id TEXT NOT NULL, part INTEGER NOT NULL, created INTEGER NOT NULL,
    size INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (id, part)
  )`;

function reports(db) {
  return {
    async put(id, bytes) {
      const now = Date.now();
      // Reclaim orphaned uploads as well as the normal reset/rollover cleanup.
      await db.prepare("DELETE FROM clinic_reports WHERE created < ?")
        .bind(now - (daysAhead + 1) * 86400000).run();
      const used = await db.prepare("SELECT SUM(size) AS used FROM clinic_reports")
        .first("used");
      // Reserve room for queue changes even if the demo gets many large files.
      if ((used ?? 0) + bytes.length > 128 * 1024 * 1024)
        throw new ClinicError("Report storage is full. Please contact reception.", 503);
      const insert = db.prepare(
        "INSERT INTO clinic_reports (id,part,created,size,data) VALUES (?,?,?,?,?)",
      );
      const parts = [];
      for (let i = 0; i < bytes.length; i += partSize) {
        const part = bytes.subarray(i, i + partSize);
        parts.push(insert.bind(id, parts.length, now, part.length, part.toBase64()));
      }
      await db.batch(parts);
    },
    async get(id) {
      const { results } = await db
        .prepare("SELECT size,data FROM clinic_reports WHERE id=? ORDER BY part")
        .bind(id)
        .all();
      if (!results.length) return null;
      const bytes = new Uint8Array(results.reduce((n, part) => n + part.size, 0));
      let offset = 0;
      for (const part of results) {
        bytes.subarray(offset).setFromBase64(part.data);
        offset += part.size;
      }
      return bytes.buffer;
    },
    async remove(id) {
      await this.clear([id]);
    },
    async clear(ids) {
      await db
        .prepare("DELETE FROM clinic_reports WHERE id IN (SELECT value FROM json_each(?))")
        .bind(JSON.stringify(ids))
        .run();
    },
  };
}

// Each isolate checks the schema once. Concurrent cold starts are safe because
// the shared SQLite schema uses CREATE TABLE IF NOT EXISTS.
let initialized = false;

export async function openStore(db) {
  if (!initialized) {
    await db.batch([schema, reportsSchema, ...tables].map(sql => db.prepare(sql)));
    initialized = true;
  }

  return {
    async versions() {
      return (await db.prepare(versions).all()).results;
    },
    async page(action, ...params) {
      return (await db.prepare(action === "audit" ? auditPage : recordsPage).bind(...params).all()).results;
    },
    async countHit(bucket, window) {
      return db.prepare(countHit).bind(bucket, window).first("hits");
    },
    async clean(window) {
      await db.prepare(cleanLimits).bind(window).run();
    },
    async pendingJobs() {
      return (await db.prepare(pendingJobs).all()).results;
    },
    async claimJobs(ids) {
      const rows = await db.prepare(claimJobs).bind(JSON.stringify(ids)).all();
      return rows.results.map(row => row.id);
    },
    async seedMany(rows) {
      const insert = db.prepare("INSERT OR IGNORE INTO clinic_state(id,revision,value) VALUES (?,1,?)");
      await db.batch(rows.map(row => insert.bind(row.id, row.value)));
    },
    async readMany(ids) {
      return (await db.prepare(readMany).bind(JSON.stringify(ids)).all()).results;
    },
    async list() {
      const rows = await db
        .prepare("SELECT * FROM clinic_state WHERE id GLOB 'q:*'")
        .all();
      return rows.results;
    },
    async archives(offset) {
      const rows = await db
        .prepare(
          "SELECT * FROM clinic_state WHERE id GLOB 'history:*' ORDER BY id LIMIT 6 OFFSET ?",
        )
        .bind(offset)
        .all();
      return rows.results;
    },
    async read(id) {
      return db.prepare("SELECT * FROM clinic_state WHERE id=?").bind(id).first();
    },
    async commit(id, revision, value, job) {
      const statement = revision
        ? db
            .prepare(
              "UPDATE clinic_state SET value=?, revision=revision+1 WHERE id=? AND revision=?",
            )
            .bind(value, id, revision)
        : db
            .prepare(
              "INSERT OR IGNORE INTO clinic_state (id,revision,value) VALUES (?,1,?)",
            )
            .bind(id, value);
      if (!job) return (await statement.run()).meta.changes === 1;
      const [, result] = await db.batch([
        db.prepare(enqueue).bind(crypto.randomUUID(), Date.now(), job, id, revision),
        statement,
      ]);
      return result.meta.changes === 1;
    },
    files: reports(db),
  };
}
