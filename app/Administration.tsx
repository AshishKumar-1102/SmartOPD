import { ClinicScene } from "./Artwork";
import { useBackStep } from "./controls";
import React, { useState, useEffect, useRef } from "react";
import {
  ShieldCheck,
  RefreshCw,
  Volume2,
  Search,
  Building2,
  Users,
  FileText,
  CalendarDays,
} from "lucide-react";
import { Team } from "./Access";
import { Files, History, Markers } from "./Care";
import { Documents, summaryPage, feePage } from "./Documents";
import { Modal, number, type Run } from "./controls";
import type { Snapshot, Note } from "../lib/clinic";

type Props = { data: Snapshot; run: Run; busy: boolean };
type Proof = {
  challenge: string;
  image: string;
  audio: string;
  expiresIn: number;
};
async function api<T>(payload: Record<string, unknown>) {
  const res = await fetch("/api/clinic", {
    method: "POST",
    headers: { "content-type": "application/json", "x-opd": "1" },
    body: JSON.stringify({ portal: "admin", ...payload }),
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw Error("Request failed");
  return res.json() as Promise<T>;
}
export function AdminAuth({
  data,
  run,
  busy,
  adminKey,
}: Props & { adminKey: string }) {
  const [proof, setProof] = useState<Proof>(),
    [attempt, renew] = useState<{ replaceChallenge?: string }>({}),
    [notice, setNotice] = useState(""),
    [error, setError] = useState(""),
    [email, setEmail] = useState("");
  const audio = useRef<HTMLAudioElement>(null);
  const owner = data.setup && data.ownerRequired;
  const setupBlocked = owner && !data.setupConfigured;
  const reload = () => {
    setProof(undefined);
    setError("");
    renew({ replaceChallenge: proof?.challenge });
  };
  useEffect(() => {
    if (setupBlocked) return;
    let active = true;
    let timer: number;
    const started = Date.now();
    api<Proof>({ action: "captcha", adminKey, ...attempt })
      .then((payload: Proof) => {
        if (!active) return;
        setProof(payload);
        timer = window.setTimeout(
          () => {
            setProof(undefined);
            setError("CAPTCHA expired. Refresh to get a new one.");
          },
          Math.max(0, payload.expiresIn - (Date.now() - started)),
        );
      })
      .catch(() => {
        if (active) setError("Could not load CAPTCHA. Refresh to retry.");
      });
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [setupBlocked, adminKey, attempt]);
  return (
    <main className="container welcome sign-in access-layout admin-auth enter">
      <ClinicScene />
      <section className="card">
        <span className="row kicker">
          <ShieldCheck />
          Administration
        </span>
        <h1>{data.setup ? "Set up administration" : "Administrator login"}</h1>
        {setupBlocked ? (
          <p>
            Administrator setup is locked. The site owner must configure the
            OPD_SETUP_KEY secret in Cloudflare before creating the first account.
          </p>
        ) : (
          <>
            <p className={notice ? "approval-message" : "muted"} role="status">
              {notice ||
                (data.setup
                  ? "Choose your administrator credentials. You’ll sign in separately after setup."
                  : data.legacy
                    ? "Enter the previous administrator password and the email to use for future sign-ins."
                    : "Use your administrator email and password. Team accounts cannot open this portal.")}
            </p>
            <form
              className="form"
              key={String(data.setup)}
              onSubmit={async (e) => {
                e.preventDefault();
                if (!proof || busy) return;
                const fields = new FormData(e.currentTarget);
                const { name, password, repeat, answer } = Object.fromEntries(fields);
                if (data.setup && password !== repeat) {
                  setError("Passwords do not match.");
                  return;
                }
                setError("");
                const ok = await run(data.setup ? "setup" : "login", {
                  setupKey: owner ? fields.get("setupKey") : undefined,
                  email: email.trim(),
                  name,
                  password,
                  answer,
                  challenge: proof.challenge,
                });
                if (data.setup && ok)
                  setNotice(
                    "Administrator created. Enter your password and the new CAPTCHA to sign in.",
                  );
                if (!ok || data.setup) reload();
              }}
            >
              {owner && (
                <label>
                  Site owner setup key
                  <input
                    required
                    type="password"
                    name="setupKey"
                    minLength={32}
                    autoComplete="off"
                  />
                  <small>Enter the OPD_SETUP_KEY secret from Cloudflare.</small>
                </label>
              )}
              {data.setup && (
                <label>
                  Full name
                  <input
                    required
                    maxLength={60}
                    name="name"
                    autoComplete="name"
                  />
                </label>
              )}
              <label>
                Administrator email
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  maxLength={200}
                  autoComplete="username"
                  name="email"
                />
              </label>
              <label>
                Password
                <input
                  required
                  minLength={8}
                  maxLength={128}
                  type="password"
                  name="password"
                  autoComplete={
                    data.setup ? "new-password" : "current-password"
                  }
                  placeholder={
                    data.setup
                      ? "At least 8 characters"
                      : "Administrator password"
                  }
                />
              </label>
              {data.setup && (
                <label>
                  Confirm password
                  <input
                    type="password"
                    required
                    name="repeat"
                    autoComplete="new-password"
                  />
                </label>
              )}
              <div className="challenge">
                <div className="row spread">
                  <b>CAPTCHA</b>
                  <small className="muted">6 digits · 3 minutes</small>
                </div>
                <div className="row">
                  {proof ? (
                    <img
                      key={proof.challenge}
                      src={proof.image}
                      alt="Six CAPTCHA digits. Use the audio button to listen."
                    />
                  ) : (
                    <span className="muted grow">
                      {error ? "Unavailable" : "Loading…"}
                    </span>
                  )}
                  <audio ref={audio} src={proof?.audio} preload="none" />
                  <button
                    type="button"
                    aria-label="Listen to CAPTCHA"
                    title="Listen"
                    className="outline"
                    disabled={!proof || busy}
                    onClick={() => {
                      if (audio.current) {
                        audio.current.currentTime = 0;
                        void audio.current
                          .play()
                          .catch(() =>
                            setError(
                              "Audio unavailable. Refresh for a new challenge.",
                            ),
                          );
                      }
                    }}
                  >
                    <Volume2 />
                  </button>
                  <button
                    type="button"
                    aria-label="Refresh CAPTCHA"
                    title="Refresh"
                    className="outline"
                    disabled={busy || (!proof && !error)}
                    onClick={reload}
                  >
                    <RefreshCw />
                  </button>
                </div>
                <label>
                  Enter the digits
                  <input
                    key={proof?.challenge}
                    name="answer"
                    type="text"
                    disabled={!proof || busy}
                    required
                    inputMode="numeric"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    autoComplete="off"
                    placeholder="6-digit code"
                  />
                </label>
              </div>
              {error && (
                <small className="error" role="alert">
                  {error}
                </small>
              )}
              <button className="primary full" disabled={busy || !proof}>
                {busy
                  ? "Checking…"
                  : data.setup
                    ? "Create administrator"
                    : "Sign in"}
              </button>
            </form>
          </>
        )}
      </section>
    </main>
  );
}

function Archive({ adminKey }: { adminKey: string }) {
  const [offset, set] = useState(0),
    [archive, put] = useState<{ notes: Note[]; more: boolean }>(),
    [failed, fail] = useState(false),
    [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    fail(false);
    put(undefined);
    api<{ notes: Note[]; more: boolean }>({
      action: "archive",
      adminKey,
      offset,
    })
      .then((r) => {
        if (active) put(r);
      })
      .catch(() => {
        if (active) fail(true);
      });
    return () => {
      active = false;
    };
  }, [adminKey, offset, attempt]);
  return (
    <section className="card admin-section">
      <h2>Saved summaries</h2>
      <p className="muted">
        Retained prescriptions and visit summaries across hospitals. Each page
        covers up to five booking histories.
      </p>
      {failed ? (
        <button className="outline" onClick={() => retry((a) => a + 1)}>
          Retry loading history
        </button>
      ) : archive ? (
        <>
          <History notes={archive.notes} />
          <div className="row spread">
            <button
              className="outline"
              disabled={!offset}
              onClick={() => set(offset - 5)}
            >
              Previous
            </button>
            Page {1 + offset / 5}
            <button
              className="outline"
              disabled={!archive.more}
              onClick={() => set(offset + 5)}
            >
              Next
            </button>
          </div>
        </>
      ) : (
        <p>Loading records…</p>
      )}
    </section>
  );
}
function Records({ data, adminKey }: { data: Snapshot; adminKey: string }) {
  const [search, filter] = useState(""),
    [hospital, choose] = useState(""),
    [selected, select] = useState(""),
    [limit, more] = useState(30);
  const all = data.doctors
    .flatMap((q) => (q.visits || []).map((v) => ({ q, v })))
    .sort((a, b) => b.v.time - a.v.time);
  const rows = all.filter(
    ({ q, v }) =>
      (!hospital || q.hospital === hospital) &&
      [v.phone, v.name, q.doctor, q.specialty, number(v.number), v.status]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const record = all.find(({ v }) => v.key === selected);
  return (
    <section className="card admin-section">
      <h2>Today’s patient records</h2>
      <div className="row stack-sm filter-records">
        <label className="field grow">
          <Search size={18} />
          <input
            aria-label="Search visits"
            placeholder="Name, phone, doctor or token"
            value={search}
            onChange={(e) => {
              more(30);
              filter(e.target.value);
            }}
          />
        </label>
        <select
          aria-label="Filter hospital"
          value={hospital}
          onChange={(e) => {
            more(30);
            choose(e.target.value);
          }}
        >
          <option value="">All hospitals</option>
          {[...new Set(data.doctors.map((q) => q.hospital))].map((h) => (
            <option key={h}>{h}</option>
          ))}
        </select>
      </div>
      <p className="muted">{rows.length} visits</p>
      {rows.slice(0, limit).map(({ q, v }) => (
        <div className="record-row" key={v.key}>
          <b>{number(v.number)}</b>
          <div className="wrap">
            <b>{v.name}</b>
            <small>
              {v.phone || "No mobile"} · {v.status}
            </small>
          </div>
          <div className="wrap">
            {q.doctor}
            <small>{q.hospital}</small>
          </div>
          <button className="outline" onClick={() => select(v.key)}>
            View record
          </button>
        </div>
      ))}
      {rows.length > limit && (
        <button className="outline" onClick={() => more((n) => n + 30)}>
          Show more
        </button>
      )}
      {!!data.patients?.length && (
        <details className="old-patients">
          <summary>
            Previous patient registrations ({data.patients.length})
          </summary>
          {data.patients.map((p) => (
            <p className="wrap" key={p.id}>
              {p.name} · {p.email}
            </p>
          ))}
        </details>
      )}
      {record && (
        <Modal
          wide
          title={record.v.name + " · " + number(record.v.number)}
          close={() => select("")}
        >
          <p>
            {record.q.hospital} · {record.q.doctor} · {record.q.date}
          </p>
          <p className="wrap">
            {record.v.phone || "No mobile"} · {record.v.source} ·{" "}
            {record.v.status} {record.v.email}
          </p>
          <Markers v={record.v} />
          {record.v.fee && (
            <Documents
              doc={feePage(
                record.v.fee,
                record.q,
                record.v.name,
                record.v.number,
              )}
            />
          )}
          <h3>Reports</h3>
          {record.v.files?.length ? (
            <Files v={record.v} q={record.q} adminKey={adminKey} />
          ) : (
            <p className="muted">No uploaded files.</p>
          )}
          <h3>Visit summary</h3>
          {record.v.note ? (
            <>
              <div className="wrap">
                {summaryPage(record.v.note).fields.map(([label, value]) =>
                  value ? (
                    <p key={label}>
                      <b>{label}</b>
                      <br />
                      {value}
                    </p>
                  ) : null,
                )}
              </div>
              <Documents doc={summaryPage(record.v.note)} />
            </>
          ) : (
            <p className="muted">No summary saved.</p>
          )}
        </Modal>
      )}
    </section>
  );
}
export function Administration({
  data,
  run,
  busy,
  adminKey,
  children,
}: Props & { adminKey: string; children: React.ReactNode }) {
  const [view, set] = useState("Registrations");
  useBackStep(view === "Registrations" ? null : () => set("Registrations"));
  const pending = data.members?.filter((m) => m.pending).length || 0;
  return (
    <>
      <div className="container admin-head enter">
        <span className="kicker">SmartOPD · All hospitals</span>
        <h1>Administration</h1>
        <div className="admin-nav row" aria-label="Administration sections">
          {(
            [
              ["Registrations", Users],
              ["Hospital queues", Building2],
              ["Patient records", FileText],
              ["Saved summaries", CalendarDays],
            ] as const
          ).map(([label, Icon]) => (
            <button
              key={label}
              aria-pressed={view === label}
              onClick={() => set(label)}
            >
              <Icon size={18} />
              {label}
              {label === "Registrations" && pending > 0 && (
                <b className="count">{pending}</b>
              )}
            </button>
          ))}
        </div>
      </div>
      {view === "Hospital queues" ? (
        children
      ) : (
        <main className="container admin-body enter" key={view}>
          {view === "Registrations" ? (
            <Team data={data} run={run} busy={busy} />
          ) : view === "Patient records" ? (
            <Records data={data} adminKey={adminKey} />
          ) : (
            <Archive adminKey={adminKey} />
          )}
        </main>
      )}
    </>
  );
}
