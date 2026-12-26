import {
  buildPushPayload,
  type PushSubscription,
} from "@block65/webcrypto-web-push";
import type { Queue, Visit, Store } from "./clinic";
import type { googleConfig } from "./google.ts";
import { waitingTurn } from "./turn.ts";
import { providerFetch } from "../backend/services.mjs";
export type Subscription = PushSubscription;
export type Settings = {
  google?: ReturnType<typeof googleConfig>;
  VAPID_PUBLIC?: string;
  VAPID_PRIVATE?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
  whatsapp?: ReturnType<typeof whatsappConfig>;
  origin: string;
  ownerOnly?: boolean;
  isOwner?: boolean;
  setupConfigured?: boolean;
};
// Only the server reads these settings. A separate budget explicitly enables
// paid sends. Browser alerts work independently, including on delivery failure.
export function whatsappConfig(env: Record<string, string | undefined>) {
  const {
    TWILIO_ACCOUNT_SID: account,
    TWILIO_AUTH_TOKEN: token,
    TWILIO_WHATSAPP_FROM: from,
    TWILIO_WHATSAPP_CONTENT_SID: template,
  } = env;
  const limit = Number(env.TWILIO_WHATSAPP_DAILY_LIMIT);
  if (
    !account || !/^AC[0-9a-f]{32}$/i.test(account) || !token ||
    !from || !/^\+[1-9]\d{6,14}$/.test(from) ||
    !template || !/^HX[0-9a-f]{32}$/i.test(template) ||
    !Number.isSafeInteger(limit) || limit < 1
  ) return;
  return { account, token, from, template, limit };
}
export function subscription(value: unknown): Subscription | undefined {
  try {
    const s = value as Subscription,
      u = new URL(s.endpoint);
    const accepted = [
      "fcm.googleapis.com",
      "updates.push.services.mozilla.com",
      "push.services.mozilla.com",
      "web.push.apple.com",
      "notify.windows.com",
    ];
    if (
      u.protocol !== "https:" ||
      u.username ||
      u.password ||
      u.port ||
      u.hash ||
      u.href.length > 1100 ||
      !accepted.some((h) => u.hostname === h || u.hostname.endsWith("." + h))
    )
      return;
    const { auth, p256dh } = s.keys;
    if (
      !/^[a-zA-Z0-9_-]{22}$/.test(auth) ||
      !/^B[a-zA-Z0-9_-]{86}$/.test(p256dh)
    )
      return;
    return { endpoint: u.href, expirationTime: null, keys: { auth, p256dh } };
  } catch {
    return;
  }
}
function positions(q: Queue) {
  const map = new Map<string, string>();
  const serving = q.visits.some((t) => t.status === "called");
  let i = 0;
  for (const t of q.visits) {
    if (t.status === "waiting" && !q.paused) {
      const moment = waitingTurn(i++, serving);
      if (moment) map.set(t.key, moment);
    }
    if (t.status === "called")
      map.set(t.key, t.recalls ? "recall" + t.recalls : "called");
    if (t.status === "missed") map.set(t.key, "missed");
    if (t.status === "service")
      map.set(t.key, t.serviceCalled ? "desk" : "routed");
  }
  return map;
}
export function deliveryEvents(before: Queue, after: Queue) {
  const a = positions(before),
    b = positions(after),
    prior = new Set(
      [...before.visits, ...(before.reservations || [])].map((v) => v.key),
    );
  const result: {
    visit: Visit;
    kind: string;
    message: string;
    twoAhead: boolean;
  }[] = [];
  for (const v of [...after.visits, ...(after.reservations || [])]) {
    if (v.sample || (!v.subscription && !v.email && !v.whatsappOptInAt)) continue;
    const k = b.get(v.key),
      book = !prior.has(v.key);
    if (!book && (!k || k === a.get(v.key))) continue;
    if (k === "two" && v.twoAheadSent) continue;
    const text =
      v.status === "scheduled"
        ? "Scheduled for " + v.visitDate + " at " + v.slot + " IST."
        : k === "next"
          ? "You are next in line."
          : k === "two" || k === "three"
            ? (k === "two" ? "2" : "3") + " patients ahead. Please get ready."
            : k === "called"
              ? "It is your turn."
              : k === "missed"
                ? "Missed call. Please contact reception."
                : k === "desk"
                  ? "Your service desk is ready."
                  : k === "routed"
                    ? "Your next stop is ready to track."
                    : k?.startsWith("recall")
                      ? "Please come to the room. Recall " +
                        v.recalls +
                        " of 2."
                      : "";
    result.push({
      visit: v,
      twoAhead: k === "two",
      kind: book ? "booked" : k!,
      message: (
        "Token #" +
        String(v.number).padStart(3, "0") +
        (book ? " booked. " : " · ") +
        text +
        (v.status === "service" ? "" : " Room " + after.room)
      ).trim(),
    });
  }
  return result;
}
async function reserve(store: Store, id: string, limit: number) {
  for (let i = 0; i < 5; i++) {
    const row = await store.read(id),
      count = Number(row?.value || 0);
    if (count >= limit) return false;
    if (await store.commit(id, row?.revision || 0, String(count + 1))) return true;
  }
  return false;
}
async function reserveEmail(store: Store) {
  const day = new Date().toISOString().slice(0, 10);
  return (
    (await reserve(store, "mail:" + day, 90)) &&
    (await reserve(store, "mail:" + day.slice(0, 7), 2600))
  );
}
async function sendWhatsApp(
  store: Store,
  cfg: NonNullable<Settings["whatsapp"]>,
  visit: Visit,
) {
  if (!/^[6-9]\d{9}$/.test(visit.phone)) return;
  const day = new Date().toISOString().slice(0, 10);
  if (!(await reserve(store, "whatsapp:" + day, cfg.limit))) return;
  const response = await providerFetch("whatsapp",
    "https://api.twilio.com/2010-04-01/Accounts/" + cfg.account + "/Messages.json",
    {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(4500),
      headers: { Authorization: "Basic " + btoa(cfg.account + ":" + cfg.token) },
      body: new URLSearchParams({
        From: "whatsapp:" + cfg.from,
        To: "whatsapp:+91" + visit.phone,
        ContentSid: cfg.template,
        ContentVariables: JSON.stringify({
          "1": String(visit.number).padStart(3, "0"),
        }),
        ValidityPeriod: "60",
      }),
    },
  );
  if (!response.ok) throw Error("WhatsApp request declined");
}
export async function deliver(
  store: Store,
  after: Queue,
  rev: number,
  events: ReturnType<typeof deliveryEvents>,
) {
  const cfg = store.config;
  if (!cfg) return;
  const work: Promise<void>[] = [];
  for (const { visit: v, kind, message, twoAhead } of events) {
    if (twoAhead && v.whatsappOptInAt && cfg.whatsapp)
      work.push(sendWhatsApp(store, cfg.whatsapp, v));
    const sub = subscription(v.subscription);
    if (sub && cfg.VAPID_PUBLIC && cfg.VAPID_PRIVATE) {
      const vapid = {
        subject: cfg.origin,
        publicKey: cfg.VAPID_PUBLIC,
        privateKey: cfg.VAPID_PRIVATE,
      };
      work.push(
        (async () => {
          const data = JSON.stringify({
            title: "SmartOPD",
            body: message,
            twoAhead,
            tag:
              "opd-" +
              after.code +
              "-" +
              (v.visitDate || after.date) +
              "-" +
              v.number,
          });
          const urgent = twoAhead || kind === "next" || kind === "called" ||
            kind === "desk" || kind.startsWith("recall");
          const payload = await buildPushPayload(
            {
              data,
              options: urgent ? { ttl: 60, urgency: "high" } : { ttl: 180 },
            },
            sub,
            vapid,
          );
          const response = await providerFetch("push", sub.endpoint, {
            ...payload,
            // Reject 3xx through response.ok without forwarding credentials.
            redirect: "manual",
            signal: AbortSignal.timeout(4500),
          });
          if (!response.ok) throw Error("Push service declined notification");
        })(),
      );
    }
    if (
      cfg.RESEND_API_KEY &&
      cfg.RESEND_FROM &&
      v.email &&
      ["booked", "three", "called", "desk"].includes(kind)
    ) {
      work.push(
        (async () => {
          if (!(await reserveEmail(store))) throw Error("Email cap reached");
          const res = await providerFetch("email", "https://api.resend.com/emails", {
            method: "POST",
            redirect: "manual",
            signal: AbortSignal.timeout(4500),
            headers: {
              Authorization: "Bearer " + cfg.RESEND_API_KEY,
              "Content-Type": "application/json",
              "Idempotency-Key":
                "smartopd-" +
                after.round +
                "-" +
                v.number +
                "-" +
                rev +
                "-" +
                kind,
            },
            body: JSON.stringify({
              from: cfg.RESEND_FROM,
              to: [v.email],
              subject: "SmartOPD · " + message,
              text:
                message +
                "\nTrack your visit in the booking browser at " +
                cfg.origin +
                "/#tokens",
            }),
          });
          if (!res.ok) throw Error("Email service declined notification");
        })(),
      );
    }
  }
  const results = await Promise.allSettled(work);
  if (results.some((r) => r.status === "rejected"))
    console.warn('{"event":"delivery_failed"}');
}

export function deliveryJob(id: string, rev: number, queue: Queue, events: ReturnType<typeof deliveryEvents>, origin?: string) {
  return JSON.stringify({
    id, rev, origin, round: queue.round,
    events: events.map(({ visit, ...event }) => ({ ...event, key: visit.key })),
  });
}

export async function drainJobs(store: Store) {
  if (!store.pendingJobs || !store.claimJobs || !store.readMany) return;
  const pending = await store.pendingJobs();
  if (!pending.length) return;
  const jobs = pending
    .filter(job => Date.now() - job.created < 60000)
    .map(job => ({ ...JSON.parse(job.payload), jobId: job.id }));
  const rows = jobs.length ? await store.readMany([...new Set<string>(jobs.map(job => job.id))]) : [];
  const queues = new Map(rows.map(row => [row.id, JSON.parse(row.value) as Queue]));
  const claimed = new Set(await store.claimJobs(pending.map(job => job.id)));
  await Promise.all(jobs.map(async job => {
    if (!claimed.has(job.jobId)) return;
    const q = queues.get(job.id);
    if (!q || q.round !== job.round) return;
    const current = positions(q);
    const visits = new Map([...q.visits, ...(q.reservations || [])].map(v => [v.key, v]));
    const events: ReturnType<typeof deliveryEvents> = [];
    for (const event of job.events) {
      const visit = visits.get(event.key);
      if (!visit || ["cancelled", "completed", "skipped"].includes(visit.status)) continue;
      if (event.kind !== "booked" && current.get(event.key) !== event.kind) continue;
      if (event.twoAhead && current.get(event.key) !== "two") continue;
      events.push({ ...event, visit });
    }
    const config = store.config && { ...store.config, origin: job.origin || store.config.origin };
    await deliver({ ...store, config }, q, job.rev, events);
  }));
}
