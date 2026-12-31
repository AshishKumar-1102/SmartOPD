import { lastDate, slots, slotExpired, startTime } from "./schedule.ts";
import { issue, verify } from "./captcha.ts";
import { passwordHash, verifyHash, timingSafeEqual } from "#password";
import { authorizeGoogle, exchangeGoogle, redirectClient, webClientId } from "./google.ts";
export { googleCallback, googleCallbackPath, googleConfig } from "./google.ts";
import {
  deliver,
  deliveryJob,
  drainJobs,
  deliveryEvents,
  subscription,
  type Settings,
  type Subscription,
} from "./delivery.ts";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
export { smsConfig, whatsappConfig, drainJobs } from "./delivery.ts";
// Shared by the hosted Worker and the standalone Node server.
export type Row = { id: string; revision: number; value: string };
export type Store = {
  activity?: { flow?: string; reason?: string };
  config?: Settings;
  client?: string;
  countHit?(bucket: string, window: number): Promise<number>;
  versions?(): Promise<Pick<Row, "id" | "revision">[]>;
  page?(action: "audit" | "records", hospital: string, fallback: string, query: string,
    limit: number, offset: number): Promise<{ code: string; item: string; total: number }[]>;
  cache?: {
    get(key: string): Promise<Summary[] | undefined>;
    put(key: string, doctors: Summary[], expires: number): void;
  };
  defer?(job: Promise<unknown>): void;
  pendingJobs?(): Promise<{id: string; created: number; payload: string}[]>;
  claimJobs?(ids: string[]): Promise<string[]>;
  seedMany?(rows: Pick<Row, "id" | "value">[]): Promise<void>;
  readMany?(ids: string[]): Promise<Row[]>;
  files?: {
    clear: (ids: string[]) => Promise<void>;
    put: (id: string, data: Uint8Array) => Promise<void>;
    get: (id: string) => Promise<ArrayBuffer | null>;
    remove: (id: string) => Promise<void>;
  };
  list(): Promise<Row[]>;
  archives?(offset: number): Promise<Row[]>;
  read(id: string): Promise<Row | null>;
  // Expected revision 0 means insert only. False indicates a conflicting write.
  commit(id: string, revision: number, data: string, job?: string): Promise<boolean>;
};
export type Status =
  | "scheduled"
  | "expired"
  | "waiting"
  | "called"
  | "completed"
  | "skipped"
  | "missed"
  | "service"
  | "cancelled";
export type Note = {
  hospital?: string;
  id: string;
  date: string;
  doctor: string;
  patient: string;
  number: number;
  diagnosis: string;
  medicines: string;
  dosage: string;
  followUp: string;
  advice: string;
};
export type Report = {
  id: string; name: string; mime: string; size: number;
  preview?: { id: string; size: number };
};
export type Payment = {
  amount: number;
  method: "Pending" | "Cash" | "UPI";
  time: number;
  receipt: string;
};
export type Log = {
  at: number;
  by: string;
  action: string;
  number?: number;
  role: string;
};
type Progress = {
  visitDate?: string;
  slot?: string;
  joinedAt?: number;
  emergencyRequested?: boolean;
  priority?: string;
  priorityActive?: boolean;
  checked?: number;
  snoozed?: boolean;
  firstCall?: number;
  recalls?: number;
  deadline?: number;
  responded?: number;
  missed?: number;
  stage?: string;
  serviceAt?: number;
  serviceCalled?: number;
};
type Extra = { delayUntil?: number; delay?: string; recallMinutes?: number };
export type Clinical = { note?: Note; files?: Report[] };
export type Visit = Progress &
  Clinical & {
    fee?: Payment;
    email?: string;
    smsOptInAt?: number;
    smsReminderClaimed?: boolean;
    whatsappOptInAt?: number;
    twoAheadSent?: boolean;
    subscription?: Subscription;
    key: string;
    number: number;
    name: string;
    phone: string;
    age?: number;
    gender?: string;
    status: Status;
    source: "online" | "walk-in";
    time: number;
    sample?: boolean;
    owner?: string;
  };
export type Doctor = {
  hospital?: string;
  hidden?: boolean;
  code: string;
  doctor: string;
  specialty: string;
  room: string;
  minutes: number;
  threshold: number;
  portrait?: number;
};
export type Queue = Doctor &
  Extra & {
    audit?: Log[];
    requests?: Receipt[];
    date: string;
    round: string;
    paused: boolean;
    visits: Visit[];
    reservations?: Visit[];
  };
export type Ticket = Pick<
  Visit,
  "key" | "number" | "name" | "status" | "time"
> &
  Progress &
  Clinical & {
    code: string;
    owned?: boolean;
    fee?: Payment;
    aheadAtDesk?: number;
  };
export type PendingVisit = Pick<
  Visit,
  "number" | "name" | "visitDate" | "slot"
> & { phone?: string; key?: string; files?: Report[] };
export type Summary = Doctor &
  Extra & {
    audit?: Log[];
    served: number | null;
    waiting: number[];
    paused: boolean;
    revision: number;
    round: string;
    date: string;
    clock: number;
    fullSlots: string[];
    upcoming?: PendingVisit[];
    bookingHours?: number[];
    samples: boolean;
    visits?: Visit[];
    roster?: Roster[];
  };
export type Roster = Pick<
  Visit,
  "status" | "name" | "number" | "source" | "sample" | "age" | "gender"
> &
  Progress &
  Clinical;
export type Snapshot = {
  history?: Note[];
  pushKey?: string;
  mailReady?: boolean;
  whatsappReady?: boolean;
  smsReady?: boolean;
  ownerRequired?: boolean;
  setupConfigured?: boolean;
  doctors: Summary[];
  tickets: Ticket[];
  setup: boolean;
  staff: boolean;
  portal: Role;
  blockedBy?: Role;
  me?: Profile;
  members?: Profile[];
  patients?: Profile[];
  legacy: boolean;
  googleClient: string;
  googleManaged?: boolean;
  googleRedirect?: boolean;
};
export class ClinicError extends Error {
  status: number;
  reason?: string;
  constructor(message: string, status = 400, reason?: string) {
    super(message);
    this.status = status;
    this.reason = reason;
  }
}
export const today = (now = Date.now()) =>
  new Date(now + 19800000).toISOString().slice(0, 10);
const secret = () => crypto.randomUUID().replaceAll("-", "");
const base = "City Care Polyclinic";
const initial: Doctor[] = [
  {
    code: "DOC101",
    doctor: "Dr. R. K. Verma",
    specialty: "General Medicine",
    room: "101",
    minutes: 10,
    threshold: 3,
    portrait: 1,
  },
  {
    code: "DOC102",
    doctor: "Dr. Neha Iyer",
    specialty: "Paediatrics",
    room: "102",
    minutes: 15,
    threshold: 2,
    portrait: 2,
  },
  {
    code: "DOC103",
    doctor: "Dr. Arjun Rao",
    specialty: "Orthopaedics",
    room: "103",
    minutes: 12,
    threshold: 3,
    portrait: 3,
  },
  {
    code: "LAK201",
    hospital: "Lakeview Hospital",
    doctor: "Dr. Aditi Kapoor",
    specialty: "General Medicine",
    room: "201",
    minutes: 12,
    threshold: 3,
    portrait: 4,
  },
  {
    code: "LAK202",
    hospital: "Lakeview Hospital",
    doctor: "Dr. Nikhil Sen",
    specialty: "Cardiology",
    room: "202",
    minutes: 15,
    threshold: 2,
    portrait: 5,
  },
  {
    code: "MED301",
    hospital: "Aarav Medical Centre",
    doctor: "Dr. Maya Joshi",
    specialty: "Dermatology",
    room: "301",
    minutes: 10,
    threshold: 3,
    portrait: 6,
  },
  {
    code: "MED302",
    hospital: "Aarav Medical Centre",
    doctor: "Dr. Kabir Ali",
    specialty: "Paediatrics",
    room: "302",
    minutes: 12,
    threshold: 2,
    portrait: 7,
  },
];
function start(doctor: Doctor): Queue {
  return {
    ...doctor,
    date: today(),
    round: secret(),
    paused: false,
    recallMinutes: 2,
    delayUntil: 0,
    delay: "",
    visits: [],
  };
}
function seed(doctor: Doctor) {
  const q = start(doctor);
  const [serving, pending] =
    doctor.portrait === 1 ? [24, 4] : doctor.portrait === 2 ? [12, 2] : [7, 1];
  for (let number = 1; number <= serving + pending; number++) {
    q.visits.push({
      number,
      name: "Demo patient " + number,
      phone: "",
      sample: true,
      key: secret(),
      time: Date.now() - (serving + pending - number) * 60000,
      status:
        number < serving
          ? "completed"
          : number === serving
            ? "called"
            : "waiting",
      source: number % 2 ? "online" : "walk-in",
    });
  }
  return q;
}
function clean(v: unknown, max = 60) {
  if (
    typeof v !== "string" ||
    !v.trim() ||
    v.trim().length > max ||
    /[\x00-\x1f<>]/.test(v)
  )
    throw new ClinicError("Check the required text fields and their length.");
  return v.trim();
}
function numeric(v: unknown, max = 90) {
  if (typeof v !== "number" || !Number.isInteger(v) || v < 1 || v > max)
    throw new ClinicError("Enter a whole number from 1 to " + max + ".");
  return v;
}
function doctorInfo(q: Doctor): Doctor {
  return {
    code: q.code,
    hospital: q.hospital || base,
    hidden: q.hidden,
    doctor: q.doctor,
    specialty: q.specialty,
    room: q.room,
    minutes: q.minutes,
    threshold: q.threshold,
    portrait: q.portrait,
  };
}
function queueId(code: unknown) {
  const s = clean(code, 12).toUpperCase();
  if (!/^[A-Z0-9-]{2,12}$/.test(s))
    throw new ClinicError(
      "Use 2–12 letters, digits or hyphens for the queue code.",
    );
  return "q:" + s;
}
async function change(
  store: Store,
  id: string,
  update: (queue: Queue, revision: number) => void,
  receipt?: Receipt,
) {
  for (let n = 0; n < 24; n++) {
    const row = await store.read(id);
    if (!row) throw new ClinicError("Doctor not found.", 404);
    const q: Queue = JSON.parse(row.value);
    if (q.date !== today()) {
      if (await commitQueue(store, row, q, rollover(q)))
        throw new ClinicError(
          "The clinic day changed. Review the new queue and retry.",
          409,
        );
      continue;
    }
    const before: Queue = JSON.parse(row.value);
    // Persist timer transitions even if the following action is rejected.
    // A stale Next must never call a different patient after an expiry.
    if (advanceQueue(q)) {
      await commitQueue(store, row, before, q);
      continue;
    }
    if (receipt && repeated(q, receipt)) return false;
    update(q, row.revision);
    if (JSON.stringify(q) === row.value) return false;
    if (receipt) q.requests = [...(q.requests || []).slice(-127), receipt];
    if (await commitQueue(store, row, before, q)) return true;
  }
  throw new ClinicError("The queue is busy. Refresh and try again.", 409);
}
async function readQueues(store: Store): Promise<Row[]> {
  let rows = (await store.list()).filter((r) => r.id.startsWith("q:"));
  const present = new Set(rows.map(r => r.id));
  const missing = initial.filter(d => !present.has("q:" + d.code));
  if (missing.length) {
    const seeds = missing.map(d => ({ id: "q:" + d.code, value: JSON.stringify(seed(d)) }));
    if (store.seedMany) await store.seedMany(seeds);
    else for (const row of seeds) await store.commit(row.id, 0, row.value);
    rows = (await store.list()).filter((r) => r.id.startsWith("q:"));
  }
  let conflict = false;
  for (const row of rows) {
    const q: Queue = JSON.parse(row.value);
    const next = q.date !== today() ? rollover(q) :
      advanceQueue(q) ? q : undefined;
    if (!next) continue;
    if (await commitQueue(store, row, JSON.parse(row.value), next)) {
      row.value = JSON.stringify(next);
      row.revision++;
    } else conflict = true;
  }
  // Refresh all contested rows with one read, even at midnight.
  if (conflict) rows = (await store.list()).filter(r => r.id.startsWith("q:"));
  return rows.sort((a, b) => a.id.localeCompare(b.id));
}
const bytes = (s: string) => new TextEncoder().encode(s);
const hex = (buffer: ArrayBuffer) =>
  Array.from(new Uint8Array(buffer), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
async function legacyHash(password: string, salt: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    bytes(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  return hex(
    await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        hash: "SHA-256",
        salt: bytes(salt),
        iterations: 100000,
      },
      key,
      256,
    ),
  );
}
async function matchesPassword(account: Account | undefined, password: string) {
  if (!account?.password) {
    await passwordHash(password);
    return false;
  }
  if (account.password.startsWith("$argon2id$"))
    return verifyHash(account.password, password);
  if (!account.salt || !/^[0-9a-f]{64}$/.test(account.password)) return false;
  const attempt = await legacyHash(password, account.salt);
  return timingSafeEqual(bytes(attempt), bytes(account.password));
}
async function digest(text: string) {
  return hex(await crypto.subtle.digest("SHA-256", bytes(text)));
}
type Receipt = { key: string; fingerprint: string };
async function receiptFor(req: Request, user: Account | undefined, raw: string, file?: Uint8Array) {
  const key = req.headers.get("Idempotency-Key");
  if (key === null) return;
  if (!/^[a-zA-Z0-9_-]{16,100}$/.test(key))
    throw new ClinicError("Invalid idempotency key.");
  const fileHash = file ? hex(await crypto.subtle.digest("SHA-256", file)) : "";
  // The first anonymous booking assigns a new cookie, which may be lost in transit.
  const actor = user?.id.startsWith("device-") ? "guest" : user?.id || "guest";
  return { key: await digest(actor + ":" + key), fingerprint: await digest(raw + ":" + fileHash) };
}
function repeated(queue: Queue, receipt: Receipt) {
  const previous = queue.requests?.find(r => r.key === receipt.key);
  if (previous && previous.fingerprint !== receipt.fingerprint)
    throw new ClinicError("This request key was already used for a different operation.", 409);
  return !!previous;
}
const SESSION_SECONDS = 6 * 3600;
export type Role = "patient" | "staff" | "doctor" | "admin";
type Account = {
  id: string;
  email: string;
  name: string;
  role: Role;
  code?: string;
  admin?: boolean;
  hospital?: string;
  pending?: boolean;
  google?: string;
  salt?: string;
  password: string;
  failures: number;
  lockedUntil: number;
  sessions: { hash: string; until: number; adminTab?: string }[];
};
type Directory = {
  accounts: Account[];
  googleClient: string;
  challenges: {
    hash: string; role: Role; until: number;
    oauth?: { state: string; redirect: string; client: string; session?: string };
  }[];
};
export type Profile = Pick<
  Account,
  "id" | "name" | "role" | "email" | "code" | "admin" | "pending" | "hospital"
> & { linked: boolean; hasPassword: boolean };
const DEFAULT_CLIENT =
  "578421588599-e55akiabu6e2m2rt6iskoc1u651244ed.apps.googleusercontent.com";
function profile(u: Account): Profile {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    code: u.code,
    admin: u.admin,
    hospital:
      u.hospital || (u.role === "staff" && !u.pending ? base : undefined),
    pending: u.pending,
    linked: !!u.google,
    hasPassword: !!u.password,
  };
}
const keySet = createRemoteJWKSet(
  new URL("https://www.googleapis.com/oauth2/v3/certs"),
  { timeoutDuration: 6000 },
);
export async function googleProof(
  token: string,
  client: string,
  nonce: string,
  keys: JWTVerifyGetKey = keySet,
) {
  const { payload } = await jwtVerify(token, keys, {
    audience: client,
    issuer: ["https://accounts.google.com", "accounts.google.com"],
    algorithms: ["RS256"],
    requiredClaims: ["exp", "iat", "sub", "nonce", "email", "email_verified"],
    maxTokenAge: "10 minutes",
    clockTolerance: 5,
  });
  if (
    payload.email_verified !== true ||
    payload.nonce !== nonce ||
    !payload.sub ||
    typeof payload.email !== "string" ||
    (payload.azp && payload.azp !== client)
  )
    throw new Error("Invalid Google credentials");
  return {
    email: emailOf(payload.email),
    sub: payload.sub,
    name:
      typeof payload.name === "string" ? payload.name.slice(0, 60) : "Patient",
  };
}
function emailOf(value: unknown) {
  const email = clean(value, 200).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new ClinicError("Enter a valid email address.");
  return email;
}
function passwordOf(value: unknown) {
  if (
    typeof value !== "string" ||
    value.length > 128 ||
    value.trim().length < 8
  )
    throw new ClinicError("Use 8–128 characters for your password.");
  return value;
}
function makeAccount(role: Role, email: string, name: string): Account {
  return {
    role,
    email,
    name,
    id: secret(),
    password: "",
    failures: 0,
    lockedUntil: 0,
    sessions: [],
  };
}
const operations = new Set([
  "setup",
  "login",
  "register",
  "logout",
  "add-member",
  "approve-member",
  "remove-member",
  "password",
  "google-client",
  "challenge",
  "google",
  "link-google",
]);
function directory(value: string | undefined): Directory {
  if (!value)
    return { accounts: [], googleClient: DEFAULT_CLIENT, challenges: [] };
  const old = JSON.parse(value);
  if (old.accounts) {
    // The former staff administrator moves to a distinct portal. Invalidate old sign-ins.
    for (const a of old.accounts as Account[])
      if (a.admin && a.role !== "admin") {
        a.role = "admin";
        a.sessions = [];
        delete a.google;
      }
    return old;
  }
  // A password-only administrator must prove the previous password to attach an email.
  return {
    accounts: [
      {
        ...makeAccount("admin", "", "Clinic administrator"),
        id: "legacy",
        password: old.password,
        salt: old.salt,
        admin: true,
        failures: old.failures,
        lockedUntil: old.lockedUntil,
      },
    ],
    googleClient: DEFAULT_CLIENT,
    challenges: [],
  };
}
async function access(
  req: Request,
  headers: Headers,
  store: Store,
  data: Input,
  local: boolean,
) {
  const action = String(data.action);
  const role: Role = data.portal === "admin" || data.portal === "doctor" ||
    data.portal === "staff" ? data.portal : "patient";
  // One login across tabs. Google challenges still belong to their own portal.
  const cookieName = "smartopd_session";
  const challengeCookie = "smartopd_" + role;
  const readCookie = (name: string) =>
    req.headers
      .get("cookie")
      ?.split(";")
      .map((x) => x.trim())
      .find((x) => x.startsWith(name + "="))
      ?.slice(name.length + 1) || "";
  const setCookie = (name: string, raw: string, seconds: number) =>
    headers.set(
      "Set-Cookie",
      name +
        "=" +
        raw +
        "; Max-Age=" +
        seconds +
        "; Path=/; HttpOnly; SameSite=Strict" +
        (local && new URL(req.url).protocol === "http:" &&
          ["127.0.0.1", "localhost"].includes(new URL(req.url).hostname)
          ? "" : "; Secure"),
    );
  const session = data.portal === "display" ? "" : readCookie(cookieName);
  if (action === "setup" && role !== "admin")
    throw new ClinicError("Use the administration portal.", 403);
  if (
    role === "admin" &&
    ["register", "google", "link-google", "challenge"].includes(action)
  )
    throw new ClinicError(
      "Administration requires a password and CAPTCHA.",
      403,
    );
  if (role === "admin" && (action === "login" || action === "setup")) {
    if (!validKey(data.adminKey))
      throw new ClinicError("Open a new administrator sign-in.", 403);
    const result = await verify(
      store,
      data.adminKey,
      data.challenge,
      data.answer,
    );
    if (result !== "ok")
      throw new ClinicError(
        result === "stale"
          ? "That CAPTCHA expired or was already used. Enter the new digits."
          : "The digits did not match. Try the new CAPTCHA.",
        403,
      );
  }
  const sessionHash = (raw: string) => digest("session:" + raw);
  const adminTab = (raw: string) => digest(raw + ":" + String(data.adminKey));
  const hash = session ? await sessionHash(session) : "";
  const tab = role === "admin" && session && validKey(data.adminKey)
    ? await adminTab(session) : undefined;
  const isGoogle = action === "google" || action === "link-google";
  const managed = store.config?.google;
  const redirect = redirectClient(managed, new URL(req.url).origin);
  const team = role === "doctor" || role === "staff";
  const codeFlow = data.flow === "redirect" && (action === "challenge" || isGoogle);
  if (codeFlow && (!team || !redirect))
    throw new ClinicError("Google OAuth is unavailable at this address.", 403);
  // A concurrent directory write can force a retry. A Google code is single-use.
  let exchanged: string | undefined;
  for (let attempt = 0; attempt < 8; attempt++) {
    const row = await store.read("staff");
    const dir = directory(row?.value);
    const googleClient = managed?.client ?? dir.googleClient;
    const now = Date.now();
    const active = hash ? dir.accounts.find(u => !u.pending &&
      u.sessions.some(s => s.hash === hash && s.until > now)) : undefined;
    const blockedBy = active && active.role !== role ? active.role : undefined;
    if (blockedBy && action !== "read")
      throw new ClinicError("Sign out of the active portal before switching roles.", 403, "wrong_portal");
    // Recognizing an admin cookie can block a second login, but only the
    // original tab may read or change administrator data.
    let user = active && !blockedBy && (role !== "admin" ||
      (active.admin && tab && active.sessions.some(s => s.hash === hash && s.adminTab === tab)))
      ? active : undefined;
    const admin = dir.accounts.find((u) => u.admin);
    const same = (email: string) =>
      dir.accounts.find((a) => a.email === email && a.role === role);
    const commit = () =>
      store.commit("staff", row?.revision || 0, JSON.stringify(dir));
    let challenge: string | undefined;
    let authorizationUrl: string | undefined;
    if (operations.has(action)) {
      dir.challenges = dir.challenges.filter((c) => c.until > now);
      let login: Account | undefined;
      if (action === "challenge") {
        if (!googleClient)
          throw new ClinicError(
            "Ask the administrator to configure Google sign-in.",
            409,
          );
        dir.challenges = dir.challenges.slice(-59);
        if (codeFlow && redirect) {
          const link = data.link === true;
          if (link && !user) throw new ClinicError("Sign in first to link Google.", 401);
          const verifier = secret() + secret();
          const nonce = await digest("nonce:" + verifier);
          const state = role + "." + (link ? "link-google" : "google") + "." + secret();
          authorizationUrl = await authorizeGoogle(redirect, verifier, nonce, state);
          dir.challenges.push({
            role, hash: nonce, until: now + 600000,
            oauth: { state, redirect: redirect.redirect, client: googleClient, session: link ? hash : undefined },
          });
          setCookie(challengeCookie + "_oauth", verifier, 600);
        } else {
          const token = secret();
          challenge = await digest(token);
          dir.challenges.push({ role, hash: challenge, until: now + 600000 });
          setCookie(challengeCookie + "_challenge", token, 600);
        }
      } else if (isGoogle) {
        const token = readCookie(challengeCookie + (codeFlow ? "_oauth" : "_challenge"));
        const proof = await digest(codeFlow ? "nonce:" + token : token);
        const attempt = dir.challenges.find(c => c.hash === proof && c.role === role);
        if (!token || !googleClient || !attempt || !!attempt.oauth !== codeFlow)
          throw new ClinicError("Please reopen Google sign-in.", 401);
        if (codeFlow) {
          const saved = attempt.oauth;
          if (!redirect || !saved || saved.client !== googleClient ||
              saved.redirect !== redirect.redirect || saved.state !== data.state ||
              !saved.state.startsWith(role + "." + action + ".") ||
              typeof data.code !== "string" || !data.code || data.code.length > 4096 ||
              (action === "link-google" && (!user || saved.session !== hash)))
            throw new ClinicError("Google sign-in expired. Start again from your portal.", 401);
        } else if (typeof data.credential !== "string")
          throw new ClinicError("Please reopen Google sign-in.", 401);
        let google;
        try {
          if (codeFlow && redirect)
            exchanged ??= await exchangeGoogle(redirect, token, data.code as string);
          google = await googleProof(exchanged ?? (data.credential as string), googleClient, proof);
        } catch {
          throw new ClinicError(
            "Google could not verify this sign-in. Check the client ID and try again.",
            401,
          );
        }
        dir.challenges = dir.challenges.filter((c) => c.hash !== proof);
        const linked = dir.accounts.find(
          (a) => a.role === role && a.google === google.sub,
        );
        if (action === "link-google") {
          if (
            !user ||
            user.email !== google.email ||
            (linked && linked.id !== user.id) ||
            (user.google && user.google !== google.sub)
          )
            throw new ClinicError(
              "Use the Google account that matches your signed-in email.",
              403,
            );
          user.google = google.sub;
        } else if (linked) login = linked;
        else if (same(google.email))
          throw new ClinicError(
            "Sign in with your password first and link Google in Account settings.",
            409,
          );
        else if (role === "patient") {
          login = makeAccount(role, google.email, google.name);
          login.google = google.sub;
          dir.accounts.push(login);
        } else
          throw new ClinicError(
            "Register first. After approval, sign in by email and link Google in Account settings.",
            403,
          );
      } else if (action === "logout") {
        if (active) active.sessions = active.sessions.filter((s) => s.hash !== hash);
        user = undefined;
        // Patient logout also clears the independent anonymous booking identity.
        setCookie(role === "patient" ? "smartopd_device" : cookieName, "", 0);
      } else if (
        action === "google-client" ||
        action === "add-member" ||
        action === "approve-member" ||
        action === "remove-member"
      ) {
        if (!user?.admin || role !== "admin")
          throw new ClinicError(
            "Only the clinic administrator can do this.",
            403,
          );
        if (action === "google-client") {
          if (managed)
            throw new ClinicError("This OAuth client is managed by the server.", 409);
          const client = String(data.clientId || "").trim();
          if (client && !webClientId.test(client))
            throw new ClinicError(
              "Use a Google Web application client ID, never a client secret.",
            );
          dir.googleClient = client;
          dir.challenges = [];
        } else if (action === "remove-member") {
          const member = dir.accounts.find((u) => u.id === data.member);
          if (!member || member.admin || member.role === "patient")
            throw new ClinicError("Select an existing team member.", 400);
          dir.accounts = dir.accounts.filter((a) => a.id !== data.member);
        } else {
          let member: Account | undefined;
          if (action === "add-member") {
            if (data.kind !== "staff" && data.kind !== "doctor")
              throw new ClinicError("Choose a staff or doctor account.");
            const email = emailOf(data.email);
            if (
              dir.accounts.some(
                (u) => u.email === email && u.role === data.kind,
              )
            )
              throw new ClinicError(
                "This email is already registered. Check pending and approved accounts.",
                409,
              );
            member = makeAccount(data.kind, email, clean(data.name));
            if (!/\p{L}/u.test(member.name))
              throw new ClinicError("Enter a valid name.");
            member.password = await passwordHash(passwordOf(data.password));
            dir.accounts.push(member);
          } else {
            member = dir.accounts.find((u) => u.id === data.member);
            if (
              !member?.pending ||
              member.admin ||
              !["staff", "doctor"].includes(member.role)
            )
              throw new ClinicError("Select a pending registration.", 409);
          }
          if (member.role === "doctor") {
            const id = queueId(data.assigned);
            const row = await store.read(id);
            if (!row) throw new ClinicError("Select an existing queue.");
            const queue = JSON.parse(row.value);
            member.code = id.slice(2);
            member.hospital = queue.hospital || base;
          } else {
            const name = clean(data.hospital, 60);
            if (
              !(await store.list()).some(
                (row) => (JSON.parse(row.value).hospital || base) === name,
              )
            )
              throw new ClinicError("Choose a listed hospital.");
            member.hospital = name;
          }
          delete member.pending;
        }
      } else if (action === "password") {
        if (!user) throw new ClinicError("Sign in first.", 401);
        if (
          user.password &&
          !(await matchesPassword(user, passwordOf(data.current)))
        )
          throw new ClinicError("Check the current password.", 401);
        delete user.salt;
        user.password = await passwordHash(passwordOf(data.password));
        user.sessions = [];
        login = user;
      } else {
        if (action === "setup" && (role !== "admin" || admin))
          throw new ClinicError("Administrator setup is unavailable.", 409);
        if (action === "register" && user)
          throw new ClinicError(
            "Sign out before registering another account.",
            409,
          );
        const email = emailOf(data.email),
          password = passwordOf(data.password);
        if (action === "setup" || action === "register") {
          const existing = same(email);
          // An unverified application must never reserve the clinic owner's address.
          if (action === "setup" && existing?.pending)
            dir.accounts = dir.accounts.filter((u) => u.id !== existing.id);
          else if (existing)
            throw new ClinicError(
              existing.pending
                ? "Registration already submitted. Ask your clinic administrator to review it."
                : "Already registered for this role. Sign in instead.",
              409,
            );
          const applicant = makeAccount(role, email, clean(data.name));
          if (!/\p{L}/u.test(applicant.name))
            throw new ClinicError("Enter your full name.");
          if (action === "setup") applicant.admin = true;
          else if (role !== "patient") {
            if (dir.accounts.filter((a) => a.pending).length >= 100)
              throw new ClinicError(
                "Registration list is full. Contact the clinic.",
                409,
              );
            applicant.pending = true;
          }
          applicant.password = await passwordHash(password);
          dir.accounts.push(applicant);
          // Keep compatibility with legacy patient clients. Team members must sign in separately.
          if (role === "patient") login = applicant;
        } else {
          const oldAdmin =
            role === "admin" && admin && !admin.email ? admin : undefined;
          const account = oldAdmin || same(email);
          if (account && account.lockedUntil > now)
            throw new ClinicError(
              "Too many attempts. Wait five minutes before trying again.",
              429,
            );
          const valid = await matchesPassword(account, password);
          if (!account || !valid) {
            if (account) {
              if (++account.failures >= 5) {
                account.failures = 0;
                account.lockedUntil = now + 300000;
              }
              if (!(await commit())) continue;
            }
            throw new ClinicError(
              "Incorrect email or password for this portal.",
              401,
            );
          }
          if (!account.password.startsWith("$argon2id$")) {
            account.password = await passwordHash(password);
            delete account.salt;
          }
          if (oldAdmin) {
            account.email = email;
          }
          login = account;
        }
      }
      if (
        login &&
        (login.role !== role || !!login.admin !== (role === "admin"))
      )
        throw new ClinicError("Invalid portal.", 403);
      if (login?.pending)
        throw new ClinicError(
          "Registration is awaiting approval by the clinic administrator.",
          403,
        );
      if (login) {
        const raw = secret();
        const lifetime = role === "admin" ? 1800 : SESSION_SECONDS;
        login.failures = 0;
        login.lockedUntil = 0;
        login.sessions = login.sessions
          .filter((s) => s.until > now && s.hash !== hash)
          .slice(-4);
        login.sessions.push({
          hash: await sessionHash(raw),
          adminTab: role === "admin" ? await adminTab(raw) : undefined,
          until: now + lifetime * 1000,
        });
        user = login;
        setCookie(cookieName, raw, lifetime);
      }
      if (dir.accounts.filter((a) => !a.pending && !a.admin).length > 300)
        throw new ClinicError("The demo account limit has been reached.", 409);
      if (!(await commit())) continue;
    }
    // A private browser cookie is independent of the transferable tracking key.
    // An anonymous visit never creates an account or grants a staff session.
    if (
      !user &&
      !blockedBy &&
      role === "patient" &&
      data.portal !== "display" &&
      !operations.has(action)
    ) {
      let token = readCookie("smartopd_device");
      if (action === "book") {
        if (!validKey(token)) token = secret();
        setCookie("smartopd_device", token, 90 * 86400);
      }
      if (validKey(token)) {
        user = {
          ...makeAccount("patient", "", "Booking device"),
          id: "device-" + (await digest(token)),
        };
      }
    }
    return {
      role,
      blockedBy,
      user,
      setup: !dir.accounts.some((a) => a.admin),
      legacy: !!admin && !admin.email,
      googleClient: managed?.client ?? dir.googleClient,
      googleManaged: !!managed,
      googleRedirect: !!redirect && (team || role === "admin"),
      authorizationUrl,
      challenge,
      patients: user?.admin
        ? dir.accounts.filter((a) => a.role === "patient").map(profile)
        : undefined,
      members: user?.admin
        ? dir.accounts
            .filter((a) => !a.admin && a.role !== "patient")
            .map(profile)
        : undefined,
    };
  }
  throw new ClinicError("Please retry your request.", 409);
}
// Keep scheduled visits in their doctor's versioned row, separate from today's live line.
// A fresh queue round must never erase a later reservation or reuse its token number.
function rollover(q: Queue): Queue {
  const fresh = start(doctorInfo(q));
  fresh.recallMinutes = q.recallMinutes ?? 2;
  fresh.audit = q.audit?.slice(-1000);
  fresh.reservations = q.reservations?.filter(
    (v) =>
      !!v.visitDate &&
      v.visitDate >= fresh.date &&
      (v.status === "scheduled" || v.visitDate > q.date),
  );
  advanceQueue(fresh);
  return fresh;
}
function advanceQueue(q: Queue) {
  const now = Date.now();
  let changed = false;
  function expireSlot(v: Visit) {
    v.status = "expired";
    delete v.deadline;
    log(q, "Expired booking for " + v.visitDate + " at " + v.slot, undefined, v, true);
    changed = true;
  }
  for (const v of q.visits) {
    if (slotExpired(v, now)) expireSlot(v);
  }
  const due = (q.reservations || [])
    .filter(
      (v) =>
        v.status === "scheduled" &&
        v.visitDate === q.date &&
        v.slot &&
        startTime(q.date, v.slot) <= now,
    )
    .sort((a, b) => a.slot!.localeCompare(b.slot!) || a.number - b.number);
  if (due.length) {
    const keys = new Set(due.map((v) => v.key));
    q.reservations = q.reservations!.filter((v) => !keys.has(v.key));
    changed = true;
  }
  for (const v of due) {
    // A quiet clinic may receive its first request after the entire window.
    if (slotExpired(v, now)) {
      expireSlot(v);
      q.visits.push(v);
      continue;
    }
    v.status = "waiting";
    v.joinedAt = startTime(q.date, v.slot!);
    position(q.visits, v);
    log(q, "Scheduled visit joined the queue", undefined, v, true);
  }
  return advanceRecall(q, now) || changed;
}
function bookingWindow(q: Queue, input: Input, immediate: boolean) {
  const date = input.visitDate === undefined ? q.date : input.visitDate;
  const slot = input.slot === undefined ? "now" : input.slot;
  if (
    typeof date !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    date < q.date ||
    date > lastDate(q.date) ||
    !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date
  )
    throw new ClinicError(
      "Choose a visit date from today through " + lastDate(q.date) + ".",
      400, "invalid_date",
    );
  if (slot === "now" && date === q.date) return { date, slot: undefined };
  if (immediate)
    throw new ClinicError(
      "Emergency tokens and walk-ins must join today’s queue immediately.",
      400, "immediate_only",
    );
  if (typeof slot !== "string" || !slots.includes(slot))
    throw new ClinicError("Choose an available time slot for this date.", 400, "invalid_slot");
  if (startTime(date, slot) <= Date.now())
    throw new ClinicError(
      "That slot has started. Choose another time or join now.",
      409, "slot_closed",
    );
  // This check runs again against the winning revision on every write retry.
  if (q.reservations?.some(v =>
    v.status === "scheduled" && v.visitDate === date && v.slot === slot))
    throw new ClinicError("That time slot is full. Choose another time.", 409, "slot_taken");
  return { date, slot };
}
function log(
  q: Queue,
  action: string,
  who?: Account,
  visit?: Visit,
  automatic = false,
) {
  const entries = (q.audit ??= []);
  entries.push({
    action,
    by: automatic ? "Queue timer" : !who || who.role === "patient" ? "Ticket holder" : who.name,
    role: automatic ? "system" : who?.role || "guest",
    number: visit?.number,
    at: Date.now(),
  });
  if (entries.length > 2000) entries.splice(0, entries.length - 2000);
}
function advanceRecall(q: Queue, now: number) {
  const current = q.visits.find((v) => v.status === "called");
  if (
    !current ||
    q.paused ||
    !current.deadline ||
    current.responded ||
    now < current.deadline
  )
    return false;
  if ((current.recalls || 0) < 2) {
    current.recalls = (current.recalls || 0) + 1;
    current.deadline = now + (q.recallMinutes || 2) * 60000;
    log(q, "Recall " + current.recalls, undefined, current, true);
  } else {
    current.status = "missed";
    current.missed = now;
    delete current.deadline;
    log(q, "Marked missed", undefined, current, true);
  }
  return true;
}
export async function tick(store: Store) {
  await readQueues(store);
}
async function commitQueue(store: Store, row: Row, before: Queue, q: Queue) {
  // Claim the alert in the same revision as the position change. Only the
  // winning writer may send, even on retries, resume or priority reordering.
  const events = deliveryEvents(before, q);
  for (const event of events) {
    if ("sms" in event) {
      if (event.sms !== "booking") event.visit.smsReminderClaimed = true;
    } else if (event.twoAhead) event.visit.twoAheadSent = true;
  }
  const json = JSON.stringify(q);
  if (new TextEncoder().encode(json).length > 1850000)
    throw new ClinicError(
      "Queue storage limit reached. Please contact reception.",
      409,
    );
  const job = events.length && store.pendingJobs && store.claimJobs && store.readMany
    ? deliveryJob(row.id, row.revision + 1, q, events, store.config?.origin) : undefined;
  if (!(await store.commit(row.id, row.revision, json, job))) return false;
  if (job && store.defer)
    store.defer(drainJobs(store).catch(() => console.error('{"event":"job_error"}')));
  else if (!job && events.length) await deliver(store, q, row.revision + 1, events);
  if (store.files) {
    // A reservation can move to today's line without changing its attachments.
    // Only remove files that disappeared in the committed revision.
    const fileIds = (queue: Queue) =>
      [...queue.visits, ...(queue.reservations || [])].flatMap((v) =>
        (v.files || []).flatMap(file => file.preview ? [file.id, file.preview.id] : [file.id]),
      );
    const retained = new Set(fileIds(q));
    const ids = fileIds(before).filter((id) => !retained.has(id));
    for (let start = 0; start < ids.length; start += 500)
      await store.files
        .clear(ids.slice(start, start + 500))
        .catch(() => console.warn('{"event":"report_cleanup_failed"}'));
  }
  return true;
}
async function history(store: Store, id: string, note?: Note) {
  const key = "history:" + id;
  for (let i = 0; i < 12; i++) {
    const row = await store.read(key),
      docs: Note[] = JSON.parse(row?.value || "[]");
    if (!note) return docs;
    const list = [note, ...docs.filter((d) => d.id !== note.id)].slice(0, 200);
    if (await store.commit(key, row?.revision || 0, JSON.stringify(list)))
      return list;
  }
  throw new ClinicError(
    "Could not update visit history. Please save again.",
    409,
  );
}
function progress(t: Visit): Progress {
  const {
    priority,
    emergencyRequested,
    checked,
    snoozed,
    firstCall,
    recalls,
    deadline,
    responded,
    missed,
    stage,
    serviceAt,
    serviceCalled,
  } = t;
  return {
    visitDate: t.visitDate,
    slot: t.slot,
    joinedAt: t.joinedAt,
    priority,
    emergencyRequested,
    checked,
    snoozed,
    firstCall,
    recalls,
    deadline,
    responded,
    missed,
    stage,
    serviceAt,
    serviceCalled,
  };
}
const validKey = (key: unknown): key is string =>
  typeof key === "string" && /^[a-f0-9]{32}$/.test(key);
type Input = Record<string, unknown>;
function settings(data: Input) {
  return {
    doctor: clean(data.doctor, 55),
    specialty: clean(data.specialty, 42),
    room: clean(data.room, 12),
    minutes: numeric(data.minutes),
    threshold: numeric(data.threshold, 15),
  };
}
function patientDetails(data: Input, required: boolean) {
  const name = clean(data.name);
  if (!/\p{L}/u.test(name))
    throw new ClinicError("Enter a valid patient name.");
  if (data.phone != null && typeof data.phone !== "string")
    throw new ClinicError("Invalid mobile number.");
  const phone = String(data.phone ?? "")
    .trim()
    .replace(/[ -]/g, "")
    .replace(/^\+91/, "");
  if ((required || phone) && !/^[6-9]\d{9}$/.test(phone))
    throw new ClinicError("Enter a valid 10-digit Indian mobile number.");
  const { age, gender } = data;
  if (
    (required || age !== undefined) &&
    (typeof age !== "number" || !Number.isInteger(age) || age < 0 || age > 120)
  )
    throw new ClinicError("Enter age in whole years from 0 to 120.");
  if (
    (required || gender !== undefined) &&
    (typeof gender !== "string" ||
      !["Female", "Male", "Other", "Prefer not to say"].includes(gender))
  )
    throw new ClinicError("Choose a gender option.");
  return {
    name,
    phone,
    age: age as number | undefined,
    gender: gender as string | undefined,
  };
}
// Preserve FIFO within a priority group and never interrupt a consultation.
function position(visits: Visit[], ticket: Visit) {
  const rank = (t: Visit) =>
    t.priority === "Emergency"
      ? t.emergencyRequested
        ? 1
        : 0
      : t.priority
        ? 2
        : 3;
  const at = visits.findIndex(
    (t) => t.status === "waiting" && rank(t) > rank(ticket),
  );
  visits.splice(at < 0 ? visits.length : at, 0, ticket);
}
const publicActions = ["book", "cancel", "forget", "hold", "respond", "alerts"];
const clinicalQueue = ["pause", "next", "finish", "skip", "restore", "priority",
  "delay", "respond", "recall", "timer"];
const deskActions = [...clinicalQueue, "walk-in", "check-in", "payment", "edit-token",
  "desk-next", "desk-finish", "cancel"];
const permissions: Record<Role, Set<string>> = {
  patient: new Set(publicActions),
  doctor: new Set([...clinicalQueue, "summary", "route"]),
  staff: new Set(deskActions),
  admin: new Set([...deskActions, "create", "edit", "reset", "listing"]),
};

async function mutate(
  store: Store,
  data: Input,
  user: Account | undefined,
  role: Role,
  receipt?: Receipt,
) {
  const action = data.action;
  // Check the verified session first. The portal selects a cookie and
  // never grants privileges on its own.
  if (!user && (role !== "patient" || !permissions.patient.has(String(action))))
    throw new ClinicError("Sign in to the correct portal.", 401);
  if (!permissions[user?.role ?? "patient"].has(String(action)) ||
      (role === "admin" && !user?.admin))
    throw new ClinicError("This action is outside your assigned role.", 403);
  const id = queueId(data.code);
  if (role === "doctor" && user?.code !== id.slice(2))
    throw new ClinicError("This action is outside your assigned queue.", 403);
  if (action === "forget" && user?.role !== "patient")
    throw new ClinicError(
      "Open this visit in the browser used to book it.",
      403,
    );
  if (action === "create") {
    const rows = await store.list();
    const previous = rows.find(r => r.id === id);
    if (receipt && previous && repeated(JSON.parse(previous.value), receipt)) return;
    if (rows.length >= 30)
      throw new ClinicError("The doctor limit has been reached.");
    const requested = clean(data.hospital, 60).replace(/\s+/g, " ");
    const names = rows.map(
      (r) => JSON.parse(r.value).hospital || base,
    );
    const hospital =
      names.find((h) => h.toLowerCase() === requested.toLowerCase()) ||
      requested;
    const queue = start({ code: id.slice(2), hospital, ...settings(data) });
    if (receipt) queue.requests = [receipt];
    log(queue, "Created queue", user);
    if (!(await store.commit(id, 0, JSON.stringify(queue))))
      throw new ClinicError("Queue code already in use.", 409);
    return;
  }
  let save: { id: string; note: Note } | undefined;
  await change(store, id, (q, rev) => {
    save = undefined;
    if (
      role === "staff" &&
      (!user || (user.hospital || base) !== (q.hospital || base))
    )
      throw new ClinicError("Outside your assigned hospital.", 403);
    if (q.round !== data.round)
      throw new ClinicError(
        "A new queue has started. Refresh and try again.",
        409,
      );
    const v = q.visits,
      current = v.find((t) => t.status === "called"),
      next = v.find((t) => t.status === "waiting");
    const reserved =
      role !== "doctor"
        ? q.reservations?.find((t) => t.key === data.key)
        : undefined;
    if (
      reserved &&
      !["book", "walk-in", "alerts", "cancel", "forget"].includes(
        String(action),
      )
    )
      throw new ClinicError("This token has not joined today's queue.", 409);
    const ticket =
      reserved ||
      v.find((t) =>
        role === "doctor" ? t.number === data.number : t.key === data.key,
      );
    if (action === "forget") {
      if (
        !user ||
        !ticket ||
        ticket.owner !== user.id ||
        !["completed", "cancelled", "expired"].includes(ticket.status)
      )
        throw new ClinicError("This visit cannot be hidden.", 403);
      delete ticket.owner;
      return;
    }
    if (ticket?.status === "expired")
      throw new ClinicError("This token has expired. Book a new token.", 409, "token_expired");
    if (action === "book" || action === "walk-in") {
      if (ticket) return; // Repeating a request with the same private key is safe.
      if (!validKey(data.key))
        throw new ClinicError("Invalid booking reference.");
      if (q.hidden)
        throw new ClinicError(
          "This doctor is no longer listed. Select a different doctor.",
          409,
        );
      if (data.hospital !== undefined && data.hospital !== (q.hospital || base))
        throw new ClinicError("Choose a doctor at the selected hospital.", 409);
      if (q.paused) throw new ClinicError("Booking is paused.", 409, "queue_paused");
      if (action === "book" && role !== "patient")
        throw new ClinicError("Choose the patient portal to book.", 403);
      const details = patientDetails(data, action === "book");
      const { name, phone } = details;
      if (data.emergency !== undefined && typeof data.emergency !== "boolean")
        throw new ClinicError("Invalid emergency selection.");
      const emergency = action === "book" && data.emergency === true;
      const { date, slot } = bookingWindow(
        q,
        data,
        emergency || action === "walk-in",
      );
      const day = [
        ...(date === q.date ? v : []),
        ...(q.reservations || []).filter((t) => t.visitDate === date),
      ];
      const serial = day.reduce((n, t) => Math.max(n, t.number), 0) + 1;
      if (serial > 500)
        throw new ClinicError(
          "This doctor has reached the daily limit for that date.",
          409,
        );
      if (
        day.some(
          (t) =>
            ["waiting", "called", "skipped", "scheduled"].includes(t.status) &&
            t.name.toLowerCase() === name.toLowerCase() &&
            t.phone === phone,
        )
      )
        throw new ClinicError(
          "These details already have a token. Check My tokens or contact reception.",
          409, "duplicate_patient",
        );
      const visit: Visit = {
        key: data.key,
        ...details,
        ...(emergency
          ? { priority: "Emergency", emergencyRequested: true }
          : {}),
        subscription:
          action === "book" ? subscription(data.subscription) : undefined,
        smsOptInAt:
          action === "book" && data.sms === true && store.config?.sms
            ? Date.now()
            : undefined,
        whatsappOptInAt:
          action === "book" && data.whatsapp === true && store.config?.whatsapp
            ? Date.now()
            : undefined,
        email:
          action === "book" &&
          user?.role === "patient" &&
          user.google &&
          data.mail === true &&
          store.config?.RESEND_API_KEY &&
          store.config.RESEND_FROM
            ? user.email
            : undefined,
        owner:
          action === "book" && user?.role === "patient" ? user.id : undefined,
        number: serial,
        ...(slot ? { visitDate: date, slot } : {}),
        source: action === "book" ? "online" : "walk-in",
        time: Date.now(),
        status: slot ? "scheduled" : "waiting",
      };
      if (slot) (q.reservations ??= []).push(visit);
      else position(v, visit);
      log(
        q,
        slot
          ? "Scheduled for " + date + " at " + slot
          : emergency
            ? "Emergency requested online"
            : action === "book"
              ? "Booked online"
              : "Registered walk-in",
        user,
        visit,
      );
      return;
    }
    if (action === "cancel") {
      if (
        !ticket ||
        !["waiting", "skipped", "scheduled"].includes(ticket.status)
      )
        throw new ClinicError("This token cannot be cancelled.", 409, "not_cancellable");
      ticket.status = "cancelled";
      delete ticket.files;
      log(
        q,
        reserved
          ? "Cancelled booking for " + ticket.visitDate + " at " + ticket.slot
          : ticket.priority === "Emergency" ? "Cancelled emergency token" : "Cancelled",
        user,
        ticket,
      );
      return;
    }
    if (action === "alerts") {
      if (!ticket) throw new ClinicError("Visit unavailable.", 404);
      const sub = subscription(data.subscription);
      if (!sub) throw new ClinicError("Unsupported push provider.");
      ticket.subscription = sub;
      return;
    }
    if (action === "hold") {
      if (
        !ticket ||
        ticket.status !== "waiting" ||
        ticket.snoozed ||
        ticket.priority
      )
        throw new ClinicError("This token cannot be held.", 409);
      const behind = v
        .slice(v.indexOf(ticket) + 1)
        .filter((t) => t.status === "waiting");
      if (behind.length < 2)
        throw new ClinicError(
          "Two waiting patients must be behind you to hold your spot.",
          409,
        );
      v.splice(v.indexOf(ticket), 1);
      v.splice(v.indexOf(behind[1]) + 1, 0, ticket);
      ticket.snoozed = true;
      log(q, "Moved back two places", user, ticket);
      return;
    }
    if (action === "respond") {
      if (!ticket || ticket.status !== "called")
        throw new ClinicError("This token is not currently called.", 409);
      ticket.responded = Date.now();
      ticket.checked ??= Date.now();
      delete ticket.deadline;
      log(q, "Confirmed arrival", user, ticket);
      return;
    }
    if (action === "check-in") {
      if (!ticket || !["waiting", "called"].includes(ticket.status))
        throw new ClinicError("Scan an active token for this queue.", 409);
      if (!ticket.checked) {
        ticket.checked = Date.now();
        log(q, "Checked in", user, ticket);
      }
      if (ticket.status === "called") {
        ticket.responded = Date.now();
        delete ticket.deadline;
      }
      return;
    }
    if (data.revision !== rev)
      throw new ClinicError(
        "The queue changed. Review the latest list and try again.",
        409,
      );
    switch (action) {
      case "priority": {
        const reason = String(data.reason || "");
        if (
          !ticket ||
          ticket.status !== "waiting" ||
          !["Emergency", "Senior citizen", "Pregnancy", ""].includes(reason)
        )
          throw new ClinicError("Select a waiting patient and reason.");
        const requested = ticket.emergencyRequested;
        ticket.priority = reason || undefined;
        v.splice(v.indexOf(ticket), 1);
        delete ticket.emergencyRequested;
        position(v, ticket);
        log(
          q,
          requested
            ? reason === "Emergency" ? "Confirmed emergency priority"
              : "Emergency request reviewed · " + (reason || "Regular queue")
            : reason ? "Priority · " + reason : "Returned to regular queue",
          user,
          ticket,
        );
        break;
      }
      case "delay": {
        const delay = Number(data.delay);
        if (![0, 15, 20].includes(delay))
          throw new ClinicError("Invalid delay.");
        q.delay =
          delay === 15 ? "Stepped out" : delay === 20 ? "Running behind" : "";
        q.delayUntil = delay ? Date.now() + delay * 60000 : 0;
        if (current?.deadline)
          current.deadline =
            (q.delayUntil || Date.now()) + (q.recallMinutes || 2) * 60000;
        log(
          q,
          delay ? q.delay + " · " + delay + " min" : "Delay cleared",
          user,
        );
        break;
      }
      case "timer": {
        const minutes = numeric(data.minutes, 30);
        q.recallMinutes = minutes;
        if (current?.deadline)
          current.deadline =
            Math.max(q.delayUntil || 0, Date.now()) + minutes * 60000;
        log(q, "Recall interval · " + minutes + " min", user);
        break;
      }
      case "recall": {
        if (
          !current ||
          current.responded ||
          q.paused ||
          (current.recalls || 0) >= 2
        )
          throw new ClinicError("Recall unavailable.", 409);
        current.recalls = (current.recalls || 0) + 1;
        current.deadline =
          Math.max(q.delayUntil || 0, Date.now()) +
          (q.recallMinutes || 2) * 60000;
        log(q, "Recall " + current.recalls, user, current);
        break;
      }
      case "payment": {
        if (
          !ticket ||
          !["Cash", "UPI", "Pending"].includes(String(data.method)) ||
          typeof data.amount !== "number" ||
          !Number.isInteger(data.amount) ||
          data.amount < 0 ||
          data.amount > 100000 ||
          (!data.amount && data.method !== "Pending")
        )
          throw new ClinicError("Check the fee and payment method.");
        ticket.fee = {
          amount: data.amount,
          method: data.method as Payment["method"],
          time: Date.now(),
          receipt: ticket.fee?.receipt || secret().slice(0, 12).toUpperCase(),
        };
        log(q, "Fee · " + data.method + " · ₹" + data.amount, user, ticket);
        break;
      }
      case "edit-token": {
        if (!ticket) throw new ClinicError("Select a visit.");
        const details = patientDetails(
          { age: ticket.age, gender: ticket.gender, ...data },
          ticket.source === "online" && ticket.age !== undefined,
        );
        // A patient's permission applies only to the number they entered.
        if (ticket.phone !== details.phone) {
          delete ticket.smsOptInAt;
          delete ticket.whatsappOptInAt;
        }
        Object.assign(ticket, details);
        log(q, "Edited patient details", user, ticket);
        break;
      }
      case "summary": {
        if (
          !ticket ||
          user?.role !== "doctor" ||
          !["called", "completed", "service"].includes(ticket.status)
        )
          throw new ClinicError(
            "Only the assigned doctor may save a visit summary.",
            403,
          );
        const opt = (x: unknown, n: number) =>
          x
            ? clean(
                String(x)
                  .trim()
                  .replace(/[\r\n]+/g, " · "),
                n,
              )
            : "";
        const followUp = opt(data.followUp, 10);
        if (
          followUp &&
          (!/^\d{4}-\d{2}-\d{2}$/.test(followUp) ||
            !Number.isFinite(Date.parse(followUp)) ||
            new Date(followUp).toISOString().slice(0, 10) !== followUp ||
            followUp < today())
        )
          throw new ClinicError("Enter a valid follow-up date.");
        const note: Note = {
          id: ticket.note?.id || secret(),
          date: q.date,
          hospital: q.hospital || base,
          doctor: q.doctor,
          patient: ticket.name,
          number: ticket.number,
          diagnosis: clean(data.diagnosis, 240),
          medicines: opt(data.medicines, 480),
          dosage: opt(data.dosage, 480),
          followUp,
          advice: opt(data.advice, 350),
        };
        ticket.note = note;
        if (ticket.owner) save = { id: ticket.owner, note };
        if (ticket.status === "called") {
          ticket.responded ??= Date.now();
          delete ticket.deadline;
        }
        log(q, "Saved visit summary", user, ticket);
        break;
      }
      case "route": {
        if (
          !current ||
          user?.role !== "doctor" ||
          data.number !== current.number ||
          !["Blood Test", "ECG", "X-Ray", "Pharmacy"].includes(
            String(data.stage),
          )
        )
          throw new ClinicError(
            "Select a destination for the active patient.",
            409,
          );
        current.status = "service";
        current.stage = String(data.stage);
        current.serviceAt = Date.now();
        delete current.deadline;
        log(q, "Routed to " + current.stage, user, current);
        break;
      }
      case "desk-next":
      case "desk-finish": {
        if (!ticket || ticket.status !== "service")
          throw new ClinicError("Select a service visit.");
        const line = v
          .filter((t) => t.status === "service" && t.stage === ticket.stage)
          .sort((a, b) => a.serviceAt! - b.serviceAt!);
        if (
          line[0] !== ticket ||
          !!ticket.serviceCalled !== (action === "desk-finish")
        )
          throw new ClinicError("Check the service queue.", 409);
        if (action === "desk-next") ticket.serviceCalled = Date.now();
        else ticket.status = "completed";
        log(
          q,
          (action === "desk-next" ? "Called at " : "Completed ") + ticket.stage,
          user,
          ticket,
        );
        break;
      }
      case "listing":
        if (typeof data.hidden !== "boolean")
          throw new ClinicError("Choose listing status.");
        q.hidden = data.hidden;
        log(q, q.hidden ? "Unlisted doctor" : "Listed doctor", user);
        break;
      case "edit":
        log(q, "Edited queue settings", user);
        Object.assign(q, settings(data));
        break;
      case "reset":
        Object.assign(q, rollover(q));
        log(q, "Reset daily queue", user);
        break;
      case "pause":
        q.paused = !q.paused;
        if (!q.paused && current?.deadline)
          current.deadline =
            Math.max(q.delayUntil || 0, Date.now()) +
            (q.recallMinutes || 2) * 60000;
        log(q, q.paused ? "Paused" : "Resumed", user);
        break;
      case "next":
        if (q.paused || !next)
          throw new ClinicError("There is no token ready to call.", 409);
        if (current) {
          current.status = "completed";
          delete current.deadline;
          log(q, "Completed", user, current);
        }
        next.status = "called";
        next.firstCall ??= Date.now();
        next.recalls = 0;
        delete next.responded;
        next.deadline =
          Math.max(q.delayUntil || 0, Date.now()) +
          (q.recallMinutes || 2) * 60000;
        log(q, "Called", user, next);
        break;
      case "finish":
        if (!current) throw new ClinicError("No consultation is active.", 409);
        current.status = "completed";
        delete current.deadline;
        log(q, "Completed", user, current);
        break;
      case "skip":
        if (!ticket || !["called", "waiting"].includes(ticket.status))
          throw new ClinicError("This token cannot be skipped.", 409);
        ticket.status = "skipped";
        delete ticket.deadline;
        log(q, "Skipped", user, ticket);
        break;
      case "restore":
        if (!ticket || !["skipped", "missed"].includes(ticket.status))
          throw new ClinicError("Only skipped tokens can rejoin.", 409);
        ticket.status = "waiting";
        delete ticket.priority;
        delete ticket.emergencyRequested;
        delete ticket.recalls;
        delete ticket.responded;
        log(q, "Re-queued", user, ticket);
        v.splice(v.indexOf(ticket), 1);
        v.push(ticket);
        break;
      default:
        throw new ClinicError("Unknown operation.");
    }
  }, receipt);
  const saved = save as { id: string; note: Note } | undefined;
  if (saved) await history(store, saved.id, saved.note);
}
function operatorVisit(t: Visit, clinical: boolean) {
  return {
    key: t.key, number: t.number, name: t.name, age: t.age, gender: t.gender,
    phone: t.phone, status: t.status, source: t.source, time: t.time, sample: t.sample,
    fee: t.fee, ...(clinical ? { files: t.files, note: t.note, email: t.email } : {}),
    ...progress(t),
  };
}
function snapshot(
  rows: Row[],
  keys: Set<string>,
  session: Awaited<ReturnType<typeof access>>,
  compact = false,
): Snapshot {
  const { role, user, setup, legacy, googleClient, members } =
    session;
  const admin = user?.role === "admin" && user.admin === true;
  const staff = user?.role === "staff";
  const operator = staff || admin;
  if (staff)
    rows = rows.filter(
      (r) => (JSON.parse(r.value).hospital || base) === (user.hospital || base),
    );
  const tickets: Ticket[] = [];
  const doctors = rows.map(({ revision, value }) => {
    const q: Queue = JSON.parse(value);
    const reservations = q.reservations || [];
    const planned = reservations.filter((v) => v.status === "scheduled");
    const visits = [...q.visits, ...reservations];
    const bookingHours = operator ? Array<number>(24).fill(0) : undefined;
    if (bookingHours) {
      for (const v of visits) {
        if (!v.sample && today(v.time) === q.date)
          bookingHours[new Date(v.time + 19800000).getUTCHours()]++;
      }
    }
    for (const t of visits)
      if (
        (role === "patient" && keys.has(t.key)) ||
        (user?.role === "patient" && user.id === t.owner)
      ) {
        tickets.push({
          code: q.code,
          owned: !!user && user.id === t.owner,
          ...progress(t),
          priority: undefined,
          emergencyRequested:
            user?.role === "patient" && user.id === t.owner
              ? t.emergencyRequested
              : undefined,
          priorityActive: !!t.priority,
          ...(t.stage
            ? {
                aheadAtDesk: q.visits.filter(
                  (x) =>
                    x.stage === t.stage &&
                    x.status === "service" &&
                    x.serviceAt! < t.serviceAt!,
                ).length,
              }
            : {}),
          ...(user?.role === "patient" && user.id === t.owner
            ? { files: t.files, fee: t.fee, note: t.note }
            : {}),
          number: t.number,
          status: t.status,
          key: t.key,
          name: t.name,
          time: t.time,
        });
      }
    return {
      ...doctorInfo(q),
      clock: Date.now(),
      bookingHours,
      fullSlots: [...new Set(planned.map(v => v.visitDate + " " + v.slot))],
      upcoming:
        operator || (user?.role === "doctor" && user.code === q.code)
          ? planned
              .map((v) => ({
                number: v.number,
                name: v.name,
                visitDate: v.visitDate,
                slot: v.slot,
                ...(operator ? { phone: v.phone, key: v.key } : { files: v.files }),
              }))
              .sort(
                (a, b) =>
                  a.visitDate!.localeCompare(b.visitDate!) ||
                  a.slot!.localeCompare(b.slot!) ||
                  a.number - b.number,
              )
          : undefined,
      revision,
      delay: q.delay,
      delayUntil: q.delayUntil,
      recallMinutes: q.recallMinutes ?? 2,
      audit: operator && !compact ? q.audit : undefined,
      round: q.round,
      date: q.date,
      paused: q.paused,
      served: q.visits.find((t) => t.status === "called")?.number ?? null,
      waiting: q.visits
        .filter((t) => t.status === "waiting")
        .map((t) => t.number),
      samples: q.visits.some((t) => t.sample),
      ...(operator
        ? {
            visits: q.visits.map(t => operatorVisit(t, admin && !compact)),
          }
        : {}),
      ...(user?.role === "doctor" && user.code === q.code
        ? {
            roster: q.visits.map((t) => ({
              status: t.status,
              name: t.name,
              age: t.age,
              gender: t.gender,
              number: t.number,
              source: t.source,
              sample: t.sample,
              files: t.files,
              note: t.note,
              ...progress(t),
            })),
          }
        : {}),
    };
  });
  tickets.sort((a, b) => b.time - a.time);
  return {
    doctors,
    tickets,
    setup,
    staff,
    portal: role,
    blockedBy: session.blockedBy,
    me: user && !user.id.startsWith("device-") ? profile(user) : undefined,
    legacy,
    googleClient,
    googleManaged: session.googleManaged,
    googleRedirect: session.googleRedirect,
    members,
    patients: session.patients,
  };
}
const MAX_UPLOAD = 4 * 1024 * 1024;
async function readBounded(req: Request, limit: number) {
  const reader = req.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      void reader.cancel().catch(() => {});
      throw new ClinicError("Request too large.", 413);
    }
    chunks.push(value);
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}
async function report(
  store: Store,
  user: Account | undefined,
  data: Input,
  file?: Uint8Array,
  receipt?: Receipt,
) {
  const id = queueId(data.code),
    row = await store.read(id);
  if (!row || !store.files)
    throw new ClinicError("Report storage unavailable.", 503);
  const q: Queue = JSON.parse(row.value);
  const isDoctor = user?.role === "doctor" && user.code === q.code;
  const admin = user?.role === "admin" && user.admin === true;
  // Token numbers restart every day. Doctors identify visits by date and
  // number, without receiving the patient's private tracking key.
  const t = [...q.visits, ...(q.reservations || [])].find((v) =>
    isDoctor
      ? v.number === data.number &&
        (v.visitDate ?? q.date) === (data.visitDate ?? q.date)
      : v.key === data.key,
  );
  if (
    !user ||
    q.date !== today() ||
    q.round !== data.round ||
    !t ||
    (!admin && !isDoctor && !(user.role === "patient" && user.id === t.owner))
  )
    throw new ClinicError("Visit access required.", 403);
  if (!file) {
    const item = t.files?.find((x) => x.id === data.file);
    if (!item) throw new ClinicError("Report not found.", 404);
    const preview = data.preview === true && item.preview;
    const bytes = await store.files.get(preview ? preview.id : item.id);
    if (!bytes) throw new ClinicError("File unavailable.", 404);
    const mime = preview ? "image/webp" : item.mime;
    return new Response(bytes, {
      headers: {
        "Content-Type": mime,
        "Content-Disposition":
          'attachment; filename="visit-report.' + mime.split("/")[1] + '"',
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  }
  if (isDoctor || admin)
    throw new ClinicError("Only the patient can upload.", 403);
  if (receipt && repeated(q, receipt)) return;
  if (file.length > MAX_UPLOAD)
    throw new ClinicError("Maximum file size is 4 MB.", 413);
  const previewSize = data.previewSize ?? 0;
  if (typeof previewSize !== "number" || !Number.isInteger(previewSize) ||
      previewSize < 0 || previewSize > 131072 || previewSize >= file.length)
    throw new ClinicError("Invalid image preview.");
  const preview = previewSize ? file.subarray(file.length - previewSize) : undefined;
  if (preview) {
    if (preview.length < 32 ||
        !/^RIFF....WEBPVP8[ LX]$/s.test(String.fromCharCode(...preview.subarray(0, 16))) ||
        new DataView(preview.buffer, preview.byteOffset).getUint32(4, true) !== preview.length - 8)
      throw new ClinicError("Invalid WebP preview.");
    file = file.subarray(0, file.length - previewSize);
  }
  const starts = (arr: number[]) => arr.every((n, i) => file[i] === n);
  const mime = starts([37, 80, 68, 70, 45])
    ? "application/pdf"
    : starts([255, 216, 255])
      ? "image/jpeg"
      : starts([137, 80, 78, 71, 13, 10, 26, 10])
        ? "image/png"
        : "";
  if (!mime || file.length < 32 || (preview && mime === "application/pdf"))
    throw new ClinicError("Choose a PDF, PNG or JPEG report.");
  const item: Report = {
    id: secret(),
    name: clean(data.name, 90).replace(/[/\\]/g, "-"),
    size: file.length,
    mime,
    preview: preview && { id: secret(), size: preview.length },
  };
  await store.files.put(item.id, file);
  const remove = () => store.files!.clear(item.preview ? [item.id, item.preview.id] : [item.id]);
  try {
    if (preview && item.preview) await store.files.put(item.preview.id, preview);
    const inserted = await change(store, id, (queue) => {
      const visit = [...queue.visits, ...(queue.reservations || [])].find(
        (v) => v.key === data.key && v.owner === user.id,
      );
      if (
        !visit ||
        queue.round !== data.round ||
        !["scheduled", "waiting", "called"].includes(visit.status)
      )
        throw new ClinicError(
          "Upload reports before or during your consultation.",
          409,
        );
      if ((visit.files?.length || 0) >= 3)
        throw new ClinicError("Up to three files per visit.", 409);
      (visit.files ??= []).push(item);
      log(queue, "Attached report", user, visit);
    }, receipt);
    if (!inserted) await remove();
  } catch (e) {
    await remove();
    throw e;
  }
}

export async function handleClinic(
  req: Request,
  store: Store,
  local = false,
): Promise<Response> {
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
  const send = (obj: unknown, status = 200) =>
    Response.json(obj, { status, headers });
  try {
    const upload =
      req.headers.get("content-type") === "application/octet-stream";
    if (
      req.method !== "POST" ||
      req.headers.get("x-opd") !== "1" ||
      (!upload &&
        !req.headers.get("content-type")?.startsWith("application/json")) ||
      req.headers.get("sec-fetch-site") === "cross-site"
    )
      throw new ClinicError("Invalid request.", 403);
    if (
      Number(req.headers.get("content-length") || 0) >
      (upload ? MAX_UPLOAD : 16384)
    )
      throw new ClinicError("Request too large.", 413);
    let raw: string;
    if (upload) {
      try { raw = decodeURIComponent(req.headers.get("x-opd-file") || ""); }
      catch { throw new ClinicError("Invalid report metadata."); }
    } else raw = new TextDecoder().decode(await readBounded(req, 16384));
    if (raw.length > 12000) throw new ClinicError("Request too large.", 413);
    let data: Input;
    try {
      data = JSON.parse(raw);
    } catch {
      throw new ClinicError("Invalid JSON.");
    }
    if (!data || typeof data !== "object" || Array.isArray(data))
      throw new ClinicError("Check your request.");
    const { action } = data;
    if (
      typeof action !== "string" ||
      (data.portal !== undefined && (typeof data.portal !== "string" ||
        !["patient", "doctor", "staff", "admin", "display"].includes(data.portal))) ||
      (data.portal === "display" && action !== "read")
    )
      throw new ClinicError("Invalid operation.", 400);
    if (upload !== (action === "upload"))
      throw new ClinicError("Invalid upload.");
    // Only fixed labels reach request logs. Never record request data or error text.
    if (store.activity) {
      if (action === "book") store.activity.flow = data.emergency === true ? "emergency" : "booking";
      if (action === "walk-in") store.activity.flow = "walk_in";
      if (action === "cancel") store.activity.flow = "cancellation";
      if (action === "priority") store.activity.flow = "priority_review";
    }
    if (store.countHit && store.client && action !== "read") {
      const auth = operations.has(action) || action === "captcha";
      const bucket = await digest((auth ? "auth:" : "operation:") + store.client);
      const minute = Math.floor(Date.now() / 60000);
      if (await store.countHit(bucket, minute) > (auth ? 30 : 180)) {
        headers.set("Retry-After", String(60 - Math.floor(Date.now() / 1000) % 60));
        throw new ClinicError("Too many requests. Please wait a minute.", 429);
      }
    }
    const ownerRequired = !!store.config?.ownerOnly && !store.config.isOwner;
    if (ownerRequired && action === "setup")
      throw new ClinicError(
        "A valid site owner setup key is required.",
        403,
      );
    const session = await access(req, headers, store, data, local);
    if (session.blockedBy) return send(snapshot([], new Set(), session));
    if (action === "captcha") {
      if (data.portal !== "admin")
        throw new ClinicError("Administrator challenge only.", 403);
      if (!validKey(data.adminKey))
        throw new ClinicError(
          "Reload the administration page to continue.",
          400,
        );
      return send(await issue(store, data.adminKey, data.replaceChallenge));
    }
    if (session.authorizationUrl) return send({ authorizationUrl: session.authorizationUrl });
    if (action === "challenge")
      return send({ challenge: session.challenge, googleClient: session.googleClient });
    if (data.flow === "redirect" && (action === "google" || action === "link-google"))
      return send({ ok: true });
    if (action === "audit" || action === "records") {
      const user = session.user;
      if (!user || !((action === "audit" && user.role === "staff") ||
          (user.role === "admin" && user.admin)))
        throw new ClinicError("Insufficient access for this page.", 403);
      if (!store.page) throw new ClinicError("Page unavailable.", 503);
      const offset = data.offset ?? 0, limit = data.limit ?? 25;
      if (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0 ||
          typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > 100)
        throw new ClinicError("Invalid page.");
      const query = String(data.query || "").trim().toLowerCase().slice(0, 120);
      const hospital = user.role === "staff" ? user.hospital || base : String(data.hospital || "");
      await tick(store);
      const rows = await store.page(action, hospital, base, query, limit, offset);
      const total = rows[0]?.total || 0;
      if (action === "records") return send({
        records: rows.map(r => ({ code: r.code, v: operatorVisit(JSON.parse(r.item), true) })), total,
      });
      return send({
        events: rows.map(r => ({ ...JSON.parse(r.item), code: r.code })), total,
      });
    }
    if (action === "archive") {
      if (session.user?.role !== "admin" || !session.user.admin)
        throw new ClinicError("Administrator required.", 403);
      if (!store.archives) throw new ClinicError("Archive unavailable.", 503);
      const offset = Number(data.offset || 0);
      if (!Number.isSafeInteger(offset) || offset < 0)
        throw new ClinicError("Invalid page.");
      const archive = await store.archives(offset);
      return send({
        notes: archive.slice(0, 5).flatMap((row) => JSON.parse(row.value)),
        more: archive.length > 5,
      });
    }
    if (action === "download" || upload) {
      if (!session.user) throw new ClinicError("Visit access required.", 401);
      const file = upload ? await readBounded(req, MAX_UPLOAD) : undefined;
      const res = await report(
        store,
        session.user,
        data,
        file,
        upload ? await receiptFor(req, session.user, raw, file) : undefined,
      );
      return res || send({ ok: true });
    }
    if (action !== "read" && !operations.has(String(action)))
      await mutate(store, data, session.user, session.role, await receiptFor(req, session.user, raw));
    const keys = new Set<string>(
      data.portal !== "display" && Array.isArray(data.keys)
        ? data.keys.filter(validKey).slice(0, 50)
        : [],
    );
    if (action === "logout") keys.clear();
    if (action === "book" && validKey(data.key)) keys.add(data.key);
    const cache = action === "read" && session.role === "patient" &&
      !session.user && !keys.size && store.versions ? store.cache : undefined;
    const cacheKey = async (rows: Pick<Row, "id" | "revision">[]) =>
      "opd:directory:v2:" + await digest(JSON.stringify([
        new URL(req.url).origin, today(), rows.map(r => [r.id, r.revision]).sort(),
      ]));
    const cached = cache && await cache.get(await cacheKey(await store.versions!()));
    const queues = cached ? [] : await readQueues(store);
    const result = snapshot(queues, keys, session, data.compact === true);
    if (cached) result.doctors = cached.map(d => ({ ...d, clock: Date.now() }));
    else if (cache) {
      // Never cache past a scheduled release or an automatic recall.
      let expires = Math.min(Date.now() + 5000, (Math.floor(Date.now() / 60000) + 1) * 60000);
      for (const row of queues) {
        const q: Queue = JSON.parse(row.value);
        const deadline = q.visits.find(v => v.status === "called" && !v.responded)?.deadline;
        if (deadline && !q.paused) expires = Math.min(expires, deadline);
      }
      cache.put(await cacheKey(queues), result.doctors, expires);
    }
    const cfg = store.config;
    result.ownerRequired = ownerRequired && session.setup;
    if (result.ownerRequired) result.setupConfigured = cfg?.setupConfigured;
    result.pushKey = cfg?.VAPID_PRIVATE ? cfg.VAPID_PUBLIC : undefined;
    result.mailReady = !!(cfg?.RESEND_API_KEY && cfg.RESEND_FROM);
    result.whatsappReady = !!cfg?.whatsapp;
    result.smsReady = !!cfg?.sms;
    if (session.user?.role === "patient" && data.portal !== "display")
      result.history = await history(store, session.user.id);
    return send(result);
  } catch (error) {
    if (error instanceof ClinicError) {
      if (store.activity) store.activity.reason = error.reason;
      return send({ error: error.message }, error.status);
    }
    console.error('{"event":"clinic_error"}');
    return send(
      { error: "Clinic data is temporarily unavailable. Please try again." },
      503,
    );
  }
}
