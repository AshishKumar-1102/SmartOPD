import { DatabaseSync } from "node:sqlite";
import { chmod, copyFile, mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";

// Publish only complete snapshots. A simultaneous report deletion causes a
// retry on the next check, leaving the last good snapshot intact.
export async function dailyBackup(store, root, now = Date.now()) {
  const dir = join(root, "backups");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const date = new Date(now).toISOString().slice(0, 10);
  const existing = (await readdir(dir, { withFileTypes: true }))
    .filter(f => f.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(f.name))
    .map(f => f.name).sort();
  if (existing.includes(date)) return false;
  const temp = join(dir, "." + crypto.randomUUID());
  await mkdir(join(temp, "reports"), { recursive: true, mode: 0o700 });
  try {
    const target = join(temp, "clinic.sqlite");
    await store.backup(target);
    await chmod(target, 0o600);
    const db = new DatabaseSync(target, { readOnly: true });
    try {
      if (db.prepare("PRAGMA quick_check").get().quick_check !== "ok")
        throw Error("Backup integrity check failed");
      const rows = db.prepare("SELECT value FROM clinic_state WHERE id GLOB 'q:*'").all();
      for (const row of rows) {
        const q = JSON.parse(row.value);
        for (const visit of [...q.visits, ...(q.reservations || [])]) {
          for (const file of (visit.files || []).flatMap(f => f.preview ? [f, f.preview] : [f])) {
            if (!/^[a-f0-9]{32}$/.test(file.id)) throw Error("Invalid report");
            const dest = join(temp, "reports", file.id);
            await copyFile(join(root, "reports", file.id), dest);
            if ((await stat(dest)).size !== file.size) throw Error("Incomplete report");
          }
        }
      }
    } finally { db.close(); }
    await copyFile(join(root, "push.json"), join(temp, "push.json"));
    await rename(temp, join(dir, date));
  } catch (error) {
    await rm(temp, { recursive: true, force: true });
    throw error;
  }
  for (const name of existing.slice(0, -6))
    await rm(join(dir, name), { recursive: true, force: true });
  return true;
}
