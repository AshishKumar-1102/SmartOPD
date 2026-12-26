import { ClinicScene } from "./Artwork";
import { Timing, Delay, Attendance, Chart, Markers, PrevisitReports } from "./Care";
import React, { useState, useRef, useEffect } from "react";
import {
  Stethoscope,
  LogOut,
  Ticket,
  ContactRound,
  ShieldCheck,
  UserPlus,
  ShieldUser,
  Pause,
  Play,
  SkipForward,
  RotateCcw,
  Check,
  Copy,
  Monitor,
} from "lucide-react";
import type { Role, Snapshot, Summary } from "../lib/clinic";
import { slotLabel } from "../lib/schedule";
import {
  useBackStep,
  PasswordField,
  ScheduledVisits,
  Modal,
  number,
  type Run,
  type Tr,
} from "./controls";
export const titles = {
  patient: "Patient",
  staff: "Staff",
  doctor: "Doctor",
  admin: "Administration",
};
const icons = {
  patient: Ticket,
  staff: ContactRound,
  doctor: Stethoscope,
  admin: ShieldUser,
};
type AccessProps = {
  data: Snapshot;
  run: Run;
  busy: boolean;
  role: "staff" | "doctor";
};
type Gsi = {
  accounts: {
    id: {
      initialize: (o: {
        client_id: string;
        nonce: string;
        callback: (r: { credential: string }) => void;
      }) => void;
      renderButton: (el: HTMLDivElement, o: Record<string, unknown>) => void;
    };
  };
};
let googleSDK: Promise<Gsi> | undefined;
function googleScript() {
  return (googleSDK ??= new Promise<Gsi>((resolve, reject) => {
    const script = document.createElement("script");
    script.async = true;
    const fail = () => {
      clearTimeout(timer);
      script.remove();
      googleSDK = undefined;
      reject(new Error("Cannot load Google sign-in."));
    };
    const timer = setTimeout(fail, 12000);
    script.onload = () => {
      clearTimeout(timer);
      const sdk = (window as Window & { google?: Gsi }).google;
      if (sdk?.accounts.id) resolve(sdk);
      else fail();
    };
    script.onerror = fail;
    script.src = "https://accounts.google.com/gsi/client";
    document.head.appendChild(script);
  }));
}
function GoogleAddress({ client, redirect = false }: { client: string; redirect?: boolean }) {
  const [copied, setCopied] = useState(false);
  const addressField = useRef<HTMLElement>(null);
  const address = location.origin + (redirect ? "/api/oauth/google/callback" : "");
  const consoleUrl = "https://console.cloud.google.com/auth/clients" +
    (client.startsWith("578421588599-") ? "?project=smartopd-518406" : "");
  return (
    <div className="google-address small">
      <p>
        In <a href={consoleUrl} target="_blank" rel="noreferrer">Google Cloud Console</a>,
        open the Web application client below.
      </p>
      <code>{client || "No client selected"}</code>
      <p>
        Add this exact address to <b>{redirect ? "Authorized redirect URIs" : "Authorized JavaScript origins"}</b> and save.
        {" "}Doctor and Staff use the same address.
      </p>
      <code ref={addressField}>{address}</code>
      <button className="text" type="button" onClick={async () => {
        try {
          await navigator.clipboard.writeText(address);
          setCopied(true);
        } catch {
          if (addressField.current) window.getSelection()?.selectAllChildren(addressField.current);
        }
      }}>
        {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy address"}
      </button>
    </div>
  );
}

function GoogleRedirect({ role, link }: { role: Role; link: boolean }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  async function start() {
    if (pending) return;
    setError("");
    setPending(true);
    const request = new AbortController();
    controller.current = request;
    try {
      const res = await fetch("/api/clinic", {
        method: "POST", cache: "no-store",
        headers: { "Content-Type": "application/json", "X-OPD": "1" },
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(12000)]),
        body: JSON.stringify({ action: "challenge", flow: "redirect", portal: role, link }),
      });
      const { authorizationUrl } = await res.json();
      if (!res.ok || !authorizationUrl) throw Error();
      const target = new URL(authorizationUrl);
      if (target.origin !== "https://accounts.google.com" || target.pathname !== "/o/oauth2/v2/auth")
        throw Error();
      if (!request.signal.aborted) location.assign(target.href);
    } catch {
      if (!request.signal.aborted) setError("Could not open Google. Use your password or retry.");
    } finally {
      if (!request.signal.aborted) setPending(false);
    }
  }
  return (
    <>
      <button className="outline full" type="button" onClick={start} disabled={pending}>
        {pending ? "Opening Google…" : link ? "Connect Google account" : "Continue with Google"}
      </button>
      {error && <small className="error" role="alert">{error}</small>}
    </>
  );
}

function GoogleButton({ data, role, run, link = false }: {
  data: Snapshot; role: Role; run: Run; link?: boolean;
}) {
  if (!data.googleClient)
    return <p className="google-unset small muted">Google sign-in is unavailable. Please use your password.</p>;
  return (
    <>
      {data.googleRedirect
        ? <GoogleRedirect role={role} link={link} />
        : <GooglePopup role={role} client={data.googleClient} run={run} link={link} />}
      <details className="google-help">
        <summary>Google says “Access blocked”?</summary>
        <p className="small muted">
          Use your password and share these settings with the clinic administrator.
        </p>
        <GoogleAddress client={data.googleClient} redirect={data.googleRedirect} />
      </details>
    </>
  );
}

function GooglePopup({
  role,
  client,
  run,
  link = false,
}: {
  role: Role;
  client: string;
  run: Run;
  link?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null),
    callback = useRef(run);
  useEffect(() => {
    callback.current = run;
  }, [run]);
  const [message, setMessage] = useState("Loading Google sign-in…");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    async function mount() {
      try {
        const g = await googleScript();
        if (!active) return;
        const response = await fetch("/api/clinic", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-OPD": "1" },
          signal: AbortSignal.timeout(12000),
          body: JSON.stringify({ action: "challenge", portal: role }),
        });
        const { challenge, googleClient } = await response.json();
        if (!active || !box.current) return;
        if (!response.ok || !challenge || googleClient !== client) throw Error();
        g.accounts.id.initialize({
          client_id: client,
          nonce: challenge,
          callback: async ({ credential }) => {
            if (!active) return;
            const ok = await callback.current(
              link ? "link-google" : "google",
              { credential },
              link ? "Google account linked" : "Signed in",
            );
            if (!ok && active) setAttempt((x) => x + 1);
          },
        });
        box.current.replaceChildren();
        g.accounts.id.renderButton(box.current, {
          type: "standard",
          theme: "outline",
          size: "large",
          width: Math.min(360, box.current.clientWidth || 280),
          text: "continue_with",
        });
        setMessage("");
      } catch {
        if (active)
          setMessage("Google is unavailable. Use your email or retry.");
      }
    }
    void mount();
    const timer = setInterval(() => setAttempt((v) => v + 1), 8 * 60 * 1000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [client, role, attempt, link]);
  return (
    <div className="google">
      <div ref={box} />
      {message && <small>{message}</small>}
      {message.includes("unavailable") && (
        <button className="text" onClick={() => setAttempt((x) => x + 1)}>
          Retry
        </button>
      )}
    </div>
  );
}
export function Portals({ go, t }: { go: (r: Role) => void; t: Tr }) {
  const choices = [
    [
      "patient",
      t("Patient", "मरीज़"),
      t(
        "Book a token or track your visit.",
        "टोकन बुक करें या अपनी बारी देखें।",
      ),
    ],
    [
      "doctor",
      t("Doctor", "डॉक्टर"),
      t(
        "Call patients and manage consultations.",
        "मरीज़ों को बुलाएँ और परामर्श दर्ज करें।",
      ),
    ],
    [
      "staff",
      t("Staff", "स्टाफ़"),
      t(
        "Check in patients and manage queues.",
        "मरीज़ों का चेक-इन और कतार संभालें।",
      ),
    ],
    [
      "admin",
      t("Administration", "प्रशासन"),
      t(
        "Review registrations and manage hospitals.",
        "पंजीकरण और अस्पतालों का प्रबंधन करें।",
      ),
    ],
  ] as const;
  return (
    <main className="container welcome enter">
      <ClinicScene />
      <section className="chooser" aria-labelledby="choose-role">
        <div className="kicker">
          {t("SmartOPD network", "स्मार्ट ओपीडी नेटवर्क")}
        </div>
        <h1 id="choose-role">{t("Choose your role", "अपनी भूमिका चुनें")}</h1>
        <div className="role-choices">
          {choices.map(([role, title, description]) => {
            const Icon = icons[role];
            return (
              <button
                key={role}
                className={"choose-" + role}
                onClick={() => go(role)}
              >
                <span className="role-symbol">
                  <Icon strokeWidth={1.65} />
                </span>
                <span>
                  <b>{title}</b>
                  <small>{description}</small>
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </main>
  );
}
export function Auth({ data, run, busy, role }: AccessProps) {
  const [register, setRegister] = useState(true),
    [error, setError] = useState(""),
    [confirmation, setConfirmation] = useState(""),
    [email, setEmail] = useState("");
  const Icon = icons[role];
  useBackStep(
    !register
      ? () => {
          setRegister(true);
          setConfirmation("");
          setError("");
        }
      : null,
  );
  return (
    <main className="container welcome sign-in access-layout enter">
      <ClinicScene />
      <section className="card">
        <span className="kicker row">
          <Icon size={19} />
          {titles[role]} portal
        </span>
        <h1>{register ? titles[role] + " registration" : "Sign in"}</h1>
        <p
          className={confirmation ? "approval-message" : "muted"}
          role="status"
        >
          {confirmation ||
            (register
              ? "Create your account. An administrator must approve it before you can sign in."
              : "Use the email and password you registered with.")}
        </p>
        <form
          key={register ? "register" : "login"}
          className="form"
          onSubmit={async (e) => {
            e.preventDefault();
            setError("");
            const { name, password, repeat } = Object.fromEntries(
              new FormData(e.currentTarget),
            );
            if (register && password !== repeat)
              return setError("Passwords do not match.");
            const ok = await run(register ? "register" : "login", {
              email: email.trim(),
              name,
              password,
            });
            if (ok && register) {
              setRegister(false);
              setConfirmation(
                "Registration submitted. Ask the administrator to approve your account before you sign in.",
              );
            }
          }}
        >
          {register && (
            <label>
              Full name
              <input
                name="name"
                placeholder="Full name"
                required
                maxLength={60}
                autoComplete="name"
              />
            </label>
          )}
          <label>
            Email address
            <input
              name="email"
              placeholder="you@example.com"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="username"
              required
              maxLength={200}
            />
          </label>
          <PasswordField
            label="Password"
            name="password"
            minLength={8}
            maxLength={128}
            placeholder={
              register ? "At least 8 characters" : "Enter password"
            }
            autoComplete={register ? "new-password" : "current-password"}
            required
          />
          {register && (
            <PasswordField
              label="Confirm password"
              name="repeat"
              required
              autoComplete="new-password"
            />
          )}
          {error && (
            <small role="alert" className="error">
              {error}
            </small>
          )}
          <button className="primary full" disabled={busy}>
            {register ? "Register as " + titles[role].toLowerCase() : "Sign in"}
          </button>
        </form>
        {!register && (
          <>
            <div className="divider">or</div>
            <GoogleButton data={data} run={run} role={role} />
            <small className="muted link-hint">
              For Google, sign in by email first and link your account in
              Account settings.
            </small>
          </>
        )}
        <button
          className="text full-alt"
          disabled={busy}
          onClick={() => {
            setRegister(!register);
            setError("");
            setConfirmation("");
          }}
        >
          {register ? "Already registered? Sign in" : "New here? Register"}
        </button>
      </section>
    </main>
  );
}
export function Account({
  data,
  role,
  run,
  busy,
  close,
}: {
  data: Snapshot;
  role: Role;
  run: Run;
  busy: boolean;
  close: () => void;
}) {
  const u = data.me!;
  const [err, error] = useState("");
  return (
    <Modal title="Account settings" close={close}>
      <p className="wrap">
        <b>{u.name}</b>
        <br />
        {u.email}
      </p>
      {role !== "admin" && (
        <>
          <div className="divider">Google sign-in</div>
          {u.linked ? (
            <p className="row">
              <ShieldCheck />
              Google account connected
            </p>
          ) : (
            <>
              <p className="muted small">
                Connect the Google account with this email to sign in next time.
              </p>
              <GoogleButton
                role={role}
                data={data}
                run={run}
                link
              />
            </>
          )}
        </>
      )}
      <details className="change-password">
        <summary>{u.hasPassword ? "Change password" : "Set password"}</summary>
        <form
          className="form"
          onSubmit={async (e) => {
            e.preventDefault();
            const { current, password, repeat } = Object.fromEntries(
              new FormData(e.currentTarget),
            );
            if (password !== repeat) {
              error("The passwords do not match.");
              return;
            }
            if (await run("password", { current, password }, "Password saved"))
              close();
          }}
        >
          {u.hasPassword && (
            <PasswordField
              label="Current password"
              required
              name="current"
              autoComplete="current-password"
            />
          )}
          <PasswordField
            label="New password"
            required
            minLength={8}
            name="password"
            autoComplete="new-password"
          />
          <PasswordField
            label="Confirm password"
            required
            name="repeat"
            autoComplete="new-password"
          />
          {err && <small className="error">{err}</small>}
          <button className="primary" disabled={busy}>
            Save password
          </button>
        </form>
      </details>
      <button
        className="outline full"
        disabled={busy}
        onClick={async () => {
          if (await run("logout")) close();
        }}
      >
        <LogOut />
        Sign out
      </button>
    </Modal>
  );
}
type Props = { data: Snapshot; run: Run; busy: boolean };
export function AddMember({
  data,
  run,
  busy,
  close,
}: Props & { close: () => void }) {
  const [role, setRole] = useState("doctor");
  return (
    <Modal title="Add team member" close={close}>
      <p className="muted">
        This creates an approved account immediately. Verify the person and
        share the initial password privately.
      </p>
      <form
        className="form"
        onSubmit={async (e) => {
          e.preventDefault();
          const fields = Object.fromEntries(new FormData(e.currentTarget));
          if (await run("add-member", fields, "Approved account created"))
            close();
        }}
      >
        <label>
          Role
          <select
            name="kind"
            value={role}
            onChange={(e) => setRole(e.target.value)}
          >
            <option value="doctor">Doctor</option>
            <option value="staff">Staff</option>
          </select>
        </label>
        <label>
          Full name
          <input name="name" required maxLength={60} autoComplete="off" />
        </label>
        <label>
          Email address
          <input
            name="email"
            required
            type="email"
            maxLength={200}
            autoComplete="off"
          />
        </label>
        <PasswordField
          label="Initial password"
          name="password"
          minLength={8}
          maxLength={128}
          required
          autoComplete="new-password"
        />
        <Assignment role={role} data={data} />
        <button className="primary" disabled={busy}>
          <UserPlus size={18} />
          Add and approve
        </button>
      </form>
    </Modal>
  );
}
export function Assignment({ role, data }: { role: string; data: Snapshot }) {
  return role === "doctor" ? (
    <label>
      Assign doctor’s queue
      <select name="assigned" defaultValue="" required>
        <option value="" disabled>
          Choose a doctor
        </option>
        {data.doctors.map((q) => (
          <option key={q.code} value={q.code}>
            {q.hospital} · {q.doctor} · Room {q.room}
            {q.hidden ? " (unlisted)" : ""}
          </option>
        ))}
      </select>
    </label>
  ) : (
    <label>
      Assign hospital
      <select name="hospital" defaultValue="" required>
        <option value="" disabled>
          Choose a hospital
        </option>
        {[...new Set(data.doctors.map((q) => q.hospital))].map((h) => (
          <option key={h}>{h}</option>
        ))}
      </select>
    </label>
  );
}

export function Team({ data, run, busy }: Props) {
  const [adding, setAdding] = useState(false);
  const [mode, setMode] = useState("team"),
    [selected, select] = useState("");
  useBackStep(mode === "team" ? null : () => setMode("team"));
  return (
    <section className="card admin-section">
      {adding && (
        <AddMember
          busy={busy}
          run={run}
          data={data}
          close={() => setAdding(false)}
        />
      )}
      <div className="row spread stack-sm">
        <h2>{mode === "team" ? "Team access" : "Google sign-in settings"}</h2>
        <div className="row actions">
          <button
            className="text"
            onClick={() => setMode(mode === "team" ? "Google OAuth" : "team")}
          >
            {mode === "team" ? "Google settings" : "View team"}
          </button>
          <button className="primary" onClick={() => setAdding(true)}>
            <UserPlus size={18} />
            Add member
          </button>
        </div>
      </div>
      {mode === "team" && (
        <>
          <h3>Registration requests</h3>
          <p className="muted small">
            Verify each person and their email with the clinic before approval.
            Assign staff to a hospital and doctors to a queue. Create new
            listings under Hospital queues.
          </p>
          {!data.members?.some((m) => m.pending) && (
            <p className="muted">No requests waiting for review.</p>
          )}
          {data.members
            ?.filter((m) => m.pending)
            .map((m) => (
              <form
                key={m.id}
                className="form application"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const fields = Object.fromEntries(
                    new FormData(e.currentTarget),
                  );
                  await run(
                    "approve-member",
                    { member: m.id, ...fields },
                    "Registration approved",
                  );
                }}
              >
                <div className="wrap">
                  <b>{m.name}</b> · {titles[m.role]}
                  <div>{m.email}</div>
                </div>
                <Assignment role={m.role} data={data} />
                <div className="row spread">
                  <button disabled={busy} className="primary">
                    Approve
                  </button>
                  {selected === m.id ? (
                    <>
                      <button
                        type="button"
                        className="text"
                        onClick={() => select("")}
                      >
                        Keep
                      </button>
                      <button
                        type="button"
                        className="text danger"
                        disabled={busy}
                        onClick={() =>
                          run(
                            "remove-member",
                            { member: m.id },
                            "Request declined",
                          )
                        }
                      >
                        Confirm decline
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="text danger"
                      disabled={busy}
                      onClick={() => select(m.id)}
                    >
                      Decline
                    </button>
                  )}
                </div>
              </form>
            ))}
          <h3>Approved team</h3>
          {!data.members?.some((m) => !m.pending) && (
            <p className="muted">No other team members yet.</p>
          )}
          {data.members
            ?.filter((m) => !m.pending)
            .map((m) => (
              <div className="row visit" key={m.id}>
                <div className="grow wrap">
                  <b>{m.name}</b>
                  <div className="small">{m.email}</div>
                  <small>
                    {titles[m.role]} · {m.hospital} {m.code}
                  </small>
                </div>
                {selected === m.id ? (
                  <>
                    <button className="text" onClick={() => select("")}>
                      Keep
                    </button>
                    <button
                      className="text danger"
                      onClick={() =>
                        run("remove-member", { member: m.id }, "Access removed")
                      }
                    >
                      Confirm removal
                    </button>
                  </>
                ) : (
                  <button className="text danger" onClick={() => select(m.id)}>
                    Remove
                  </button>
                )}
              </div>
            ))}
        </>
      )}
      {mode === "Google OAuth" && (
        <form
          className="form"
          onSubmit={async (e) => {
            e.preventDefault();
            const clientId = new FormData(e.currentTarget).get("clientId");
            if (
              await run("google-client", { clientId }, "Google settings saved")
            )
              setMode("team");
          }}
        >
          <GoogleAddress client={data.googleClient} redirect={data.googleRedirect} />
          {data.googleManaged ? (
            <p className="small muted">
              The server manages this OAuth 2.0 client. Update GOOGLE_CLIENT_ID on the server to change it.
            </p>
          ) : <>
          <label>
            Google OAuth client ID
            <input
              name="clientId"
              autoComplete="off"
              defaultValue={data.googleClient}
              placeholder="…apps.googleusercontent.com"
            />
          </label>
          <small className="muted">
            Use the public client ID only. Leave blank to disable Google
            sign-in. No client secret is needed.
          </small>
          <button className="primary" disabled={busy}>
            Save configuration
          </button>
          </>}
        </form>
      )}
    </section>
  );
}
export function DoctorDesk({
  q,
  run,
  busy,
}: {
  q: Summary;
  run: Run;
  busy: boolean;
}) {
  const list = q.roster || [],
    current = list.find((v) => v.status === "called"),
    pending = list.filter((v) =>
      ["waiting", "missed", "skipped"].includes(v.status),
    );
  const [chart, setChart] = useState<number>();
  const selected = list.find((v) => v.number === chart);
  const requests = list.filter(
    (v) => v.emergencyRequested && v.status === "waiting",
  );
  const [skip, setSkip] = useState<number>();
  return (
    <main className="container staff enter">
      <div className="row spread stack-sm">
        <div>
          <div className="kicker">
            {q.hospital} · Room {q.room}
          </div>
          <h1>{q.doctor}</h1>
        </div>
        <div className="row actions">
          <button
            className="outline"
            onClick={() =>
              window.open("/#display/" + q.code, "_blank", "noopener")
            }
          >
            <Monitor />
            Queue display
          </button>
          <button
            className="outline"
            disabled={busy}
            onClick={() => run("pause")}
          >
            {q.paused ? <Play /> : <Pause />}
            {q.paused ? "Resume" : "Pause queue"}
          </button>
        </div>
      </div>
      {requests.length > 0 && (
        <div className="emergency-note row spread stack-sm" role="alert">
          <b>
            Emergency review ·{" "}
            {requests.map((v) => number(v.number)).join(", ")}
          </b>
          <button
            className="outline"
            onClick={() => setChart(requests[0].number)}
          >
            Review request
          </button>
        </div>
      )}
      <Timing q={q} run={run} busy={busy} />
      <Delay q={q} />
      <PrevisitReports q={q} />
      {selected && (
        <Chart
          q={q}
          v={selected}
          run={run}
          busy={busy}
          close={() => setChart(undefined)}
        />
      )}
      <div className="doctor-grid">
        <section className="card consult">
          <span className="kicker">
            {q.paused ? "Queue paused" : "In consultation"}
          </span>
          <h1 key={q.served}>{number(q.served)}</h1>
          <h2 className="wrap">{current?.name || "No active patient"}</h2>
          {current && (
            <>
              <Markers v={current} />
              <Attendance v={current} run={run} busy={busy} />
              <button
                className="outline full"
                onClick={() => setChart(current.number)}
              >
                Reports, prescription & routing
              </button>
            </>
          )}
          <p>
            {q.specialty} ·{" "}
            {list.filter((v) => v.status === "completed").length} completed
            today
          </p>
          <button
            disabled={busy || q.paused || !q.waiting.length}
            className="primary full"
            onClick={() => run("next", {}, "Next patient called")}
          >
            <Play />
            {current ? "Finish & call next" : "Call next"}{" "}
            {q.waiting.length ? number(q.waiting[0]) : ""}
          </button>
          {current && (
            <div className="row spread">
              <button
                className="text"
                disabled={busy}
                onClick={() => run("finish")}
              >
                <Check />
                Finish visit
              </button>
              <button
                className="text"
                disabled={busy}
                onClick={() => setSkip(current.number)}
              >
                <SkipForward />
                Skip
              </button>
            </div>
          )}
        </section>
        <section className="card">
          <div className="row spread">
            <h2>Waiting room</h2>
            <span>{q.waiting.length} waiting</span>
          </div>
          {pending.map((v) => (
            <div className="row visit" key={v.number}>
              <strong>{number(v.number)}</strong>
              <div className="grow wrap">
                <b>{v.name}</b>
                <Markers v={v} />
                <button className="text" onClick={() => setChart(v.number)}>
                  Visit details
                  {v.files?.length ? " · " + v.files.length + " reports" : ""}
                </button>
                <div className="small muted">
                  {v.source} · {v.status}
                  {v.slot && " · " + slotLabel(v.slot) + " IST"}
                </div>
              </div>
              {v.status === "waiting" ? (
                <button
                  disabled={busy}
                  className="outline"
                  onClick={() => setSkip(v.number)}
                >
                  Skip
                </button>
              ) : (
                <button
                  disabled={busy}
                  className="outline"
                  onClick={() => run("restore", { number: v.number })}
                >
                  <RotateCcw />
                  Re-queue
                </button>
              )}
            </div>
          ))}
          {!pending.length && <p className="empty">No patients waiting.</p>}
        </section>
      </div>
      <ScheduledVisits q={q} busy={busy} />
      {list.some(
        (v) => !v.sample && ["completed", "service"].includes(v.status),
      ) && (
        <details className="card charts">
          <summary>Today’s consultations</summary>
          {list
            .filter(
              (v) => ["completed", "service"].includes(v.status) && !v.sample,
            )
            .map((v) => (
              <div key={v.number} className="row spread">
                <span>
                  {number(v.number)} · {v.name}
                </span>
                <button className="text" onClick={() => setChart(v.number)}>
                  Visit summary
                </button>
              </div>
            ))}
        </details>
      )}
      {skip && (
        <Modal
          title={"Skip " + number(skip) + "?"}
          close={() => setSkip(undefined)}
        >
          <p>You can bring this patient back at the end of the queue.</p>
          <button
            className="primary full"
            disabled={busy}
            onClick={async () => {
              if (await run("skip", { number: skip })) setSkip(undefined);
            }}
          >
            Skip patient
          </button>
        </Modal>
      )}
    </main>
  );
}
