import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

export function openStore(location, onChange = () => {}) {
  const db = new DatabaseSync(location);
  db.exec("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;");
  db.exec(readFileSync(new URL("schema.sql", import.meta.url), "utf8"));
  const list = db.prepare("SELECT * FROM clinic_state WHERE id LIKE 'q:%'");
  const read = db.prepare("SELECT * FROM clinic_state WHERE id=?");
  const update = db.prepare(
    "UPDATE clinic_state SET value=?, revision=revision+1 WHERE id=? AND revision=?",
  );
  const insert = db.prepare(
    "INSERT OR IGNORE INTO clinic_state (id,revision,value) VALUES (?,1,?)",
  );
  return {
    async archives(offset) {
      return db.prepare("SELECT * FROM clinic_state WHERE id LIKE 'history:%' ORDER BY id LIMIT 6 OFFSET ?").all(offset);
    },
    async list() {
      return list.all();
    },
    async read(id) {
      return read.get(id) ?? null;
    },
    async commit(id, rev, value) {
      const changed = rev
        ? update.run(value, id, rev).changes
        : insert.run(id, value).changes;
      if (changed) onChange();
      return changed === 1;
    },
    close() {
      db.close();
    },
  };
}
