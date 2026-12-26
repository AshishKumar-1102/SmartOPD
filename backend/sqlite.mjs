import { DatabaseSync, backup } from "node:sqlite";
import { readFileSync } from "node:fs";
import { tables, countHit, cleanLimits, versions, enqueue, pendingJobs,
  claimJobs, readMany, auditPage, recordsPage } from "./operations.mjs";

export function openStore(location, onChange = () => {}) {
  const db = new DatabaseSync(location);
  db.exec("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;");
  db.exec(readFileSync(new URL("schema.sql", import.meta.url), "utf8"));
  for (const sql of tables) db.exec(sql);
  const hit = db.prepare(countHit), clean = db.prepare(cleanLimits),
    queue = db.prepare(enqueue), jobs = db.prepare(pendingJobs), claim = db.prepare(claimJobs),
    many = db.prepare(readMany), revisions = db.prepare(versions);
  const list = db.prepare("SELECT * FROM clinic_state WHERE id LIKE 'q:%'");
  const audit = db.prepare(auditPage), records = db.prepare(recordsPage);
  const read = db.prepare("SELECT * FROM clinic_state WHERE id=?");
  const update = db.prepare(
    "UPDATE clinic_state SET value=?, revision=revision+1 WHERE id=? AND revision=?",
  );
  const insert = db.prepare(
    "INSERT OR IGNORE INTO clinic_state (id,revision,value) VALUES (?,1,?)",
  );
  return {
    backup: (path) => backup(db, path),
    async versions() { return revisions.all(); },
    async page(action, ...params) {
      return (action === "audit" ? audit : records).all(...params);
    },
    async countHit(bucket, window) { return hit.get(bucket, window).hits; },
    async clean(window) { clean.run(window); },
    async pendingJobs() { return jobs.all(); },
    async claimJobs(ids) { return claim.all(JSON.stringify(ids)).map(row => row.id); },
    async readMany(ids) { return many.all(JSON.stringify(ids)); },
    async archives(offset) {
      return db.prepare("SELECT * FROM clinic_state WHERE id LIKE 'history:%' ORDER BY id LIMIT 6 OFFSET ?").all(offset);
    },
    async list() {
      return list.all();
    },
    async read(id) {
      return read.get(id) ?? null;
    },
    async commit(id, rev, value, job) {
      if (job) db.exec("BEGIN IMMEDIATE");
      let changed;
      try {
        if (job) queue.run(crypto.randomUUID(), Date.now(), job, id, rev);
        changed = rev
          ? update.run(value, id, rev).changes
          : insert.run(id, value).changes;
        if (job) db.exec("COMMIT");
      } catch (error) {
        if (job) db.exec("ROLLBACK");
        throw error;
      }
      if (changed) onChange();
      return changed === 1;
    },
    close() {
      db.close();
    },
  };
}
