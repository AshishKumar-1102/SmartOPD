// Fixed statements used by both D1 and SQLite. All request values are bound.
export const tables = [
  "CREATE TABLE IF NOT EXISTS clinic_limits (bucket TEXT PRIMARY KEY, window INTEGER NOT NULL, hits INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS clinic_jobs (id TEXT PRIMARY KEY, created INTEGER NOT NULL, payload TEXT NOT NULL)",
  "CREATE INDEX IF NOT EXISTS clinic_jobs_created ON clinic_jobs(created)",
];
export const countHit = `INSERT INTO clinic_limits(bucket,window,hits) VALUES(?,?,1)
  ON CONFLICT(bucket) DO UPDATE SET
    hits=CASE WHEN window=excluded.window THEN hits+1 ELSE 1 END, window=excluded.window
  RETURNING hits`;
export const cleanLimits = "DELETE FROM clinic_limits WHERE window < ?";
export const versions = "SELECT id,revision FROM clinic_state WHERE id GLOB 'q:*' ORDER BY id";
// In the same transaction as the revision update, only the winner queues work.
export const enqueue = `INSERT INTO clinic_jobs(id,created,payload)
  SELECT ?,?,? FROM clinic_state WHERE id=? AND revision=?`;
export const pendingJobs = "SELECT id,created,payload FROM clinic_jobs ORDER BY created LIMIT 8";
// Claim only after loading the necessary data. A read failure leaves work
// pending. An ambiguous external response must never repeat a paid delivery.
export const claimJobs = `DELETE FROM clinic_jobs WHERE id IN
  (SELECT value FROM json_each(?)) RETURNING id`;
export const readMany = "SELECT * FROM clinic_state WHERE id IN (SELECT value FROM json_each(?))";

// Expand each queue inside SQLite so only one page crosses the D1 boundary.
// The JSON paths, columns, sort order and predicates are all fixed.
export const auditPage = `WITH filters AS (SELECT ? AS hospital, ? AS fallback, ? AS term)
  SELECT substr(q.id,3) AS code, e.value AS item, count(*) OVER() AS total
  FROM clinic_state q, filters f, json_each(q.value, '$.audit') e
  WHERE q.id GLOB 'q:*'
    AND (f.hospital='' OR coalesce(nullif(json_extract(q.value,'$.hospital'),''),f.fallback)=f.hospital)
    AND (f.term='' OR instr(lower(substr(q.id,3) || ' ' || json_extract(e.value,'$.action') ||
      ' ' || json_extract(e.value,'$.by') || ' ' || json_extract(e.value,'$.role') ||
      ' ' || coalesce(printf('#%03d', json_extract(e.value,'$.number')),'')),f.term)>0)
  ORDER BY json_extract(e.value,'$.at') DESC, q.id, e.key DESC LIMIT ? OFFSET ?`;
export const recordsPage = `WITH filters AS (SELECT ? AS hospital, ? AS fallback, ? AS term)
  SELECT substr(q.id,3) AS code, v.value AS item, count(*) OVER() AS total
  FROM clinic_state q, filters f, json_each(q.value, '$.visits') v
  WHERE q.id GLOB 'q:*'
    AND (f.hospital='' OR coalesce(nullif(json_extract(q.value,'$.hospital'),''),f.fallback)=f.hospital)
    AND (f.term='' OR instr(lower(coalesce(json_extract(v.value,'$.phone'),'') || ' ' ||
      json_extract(v.value,'$.name') || ' ' || json_extract(q.value,'$.doctor') || ' ' ||
      json_extract(q.value,'$.specialty') || ' ' || printf('#%03d',json_extract(v.value,'$.number')) ||
      ' ' || json_extract(v.value,'$.status')), f.term)>0)
  ORDER BY json_extract(v.value,'$.time') DESC, q.id, v.key DESC LIMIT ? OFFSET ?`;
