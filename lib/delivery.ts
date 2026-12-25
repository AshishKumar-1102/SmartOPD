import {
  buildPushPayload,
  type PushSubscription,
} from "@block65/webcrypto-web-push";
import type { Queue, Visit, Store } from "./clinic";
export type Subscription = PushSubscription;
export type Settings = {
  VAPID_PUBLIC?: string;
  VAPID_PRIVATE?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
  origin: string;
  ownerOnly?: boolean;
  isOwner?: boolean;
  setupConfigured?: boolean;
};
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
  let ahead = q.visits.some((t) => t.status === "called") ? 1 : 0,
    i = 0;
  for (const t of q.visits) {
    if (t.status === "waiting" && !q.paused) {
      if (i === 0) map.set(t.key, "next");
      else if (ahead === 3) map.set(t.key, "three");
      i++;
      ahead++;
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
  const result: { visit: Visit; kind: string; message: string }[] = [];
  for (const v of [...after.visits, ...(after.reservations || [])]) {
    if (v.sample || (!v.subscription && !v.email)) continue;
    const k = b.get(v.key),
      book = !prior.has(v.key);
    if (!book && (!k || k === a.get(v.key))) continue;
    const text =
      v.status === "scheduled"
        ? "Scheduled for " + v.visitDate + " at " + v.slot + " IST."
        : k === "next"
          ? "You are next in line."
          : k === "three"
            ? "3 patients ahead. Please get ready."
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
async function reserveEmail(store: Store) {
  const day = new Date().toISOString().slice(0, 10);
  // Leave headroom on a dedicated free sender. Also cap each calendar month.
  for (const [id, limit] of [
    ["mail:" + day, 90],
    ["mail:" + day.slice(0, 7), 2600],
  ] as const) {
    let reserved = false;
    for (let i = 0; i < 5; i++) {
      const row = await store.read(id),
        count = Number(row?.value || 0);
      if (count >= limit) return false;
      if (await store.commit(id, row?.revision || 0, String(count + 1))) {
        reserved = true;
        break;
      }
    }
    if (!reserved) return false;
  }
  return true;
}
export async function deliver(
  store: Store,
  before: Queue,
  after: Queue,
  rev: number,
) {
  const cfg = store.config;
  if (!cfg) return;
  const work: Promise<void>[] = [];
  for (const { visit: v, kind, message } of deliveryEvents(before, after)) {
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
            tag:
              "opd-" +
              after.code +
              "-" +
              (v.visitDate || after.date) +
              "-" +
              v.number,
          });
          const payload = await buildPushPayload(
            { data, options: { ttl: 180 } },
            sub,
            vapid,
          );
          const response = await fetch(sub.endpoint, {
            ...payload,
            redirect: "error",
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
          const res = await fetch("https://api.resend.com/emails", {
            method: "POST",
            redirect: "error",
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
    console.warn("A clinic notification could not be delivered.");
}
