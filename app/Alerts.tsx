import React, { useState, useEffect } from "react";
import { Bell, BellRing, Download, Volume2, VolumeX } from "lucide-react";
import type { Tr } from "./controls";
import type { Snapshot, Ticket } from "../lib/clinic";
export function subscribed() {
  try {
    return (
      localStorage.getItem("smartOPD:notify") === "yes" &&
      "Notification" in window &&
      Notification.permission === "granted"
    );
  } catch {
    return false;
  }
}
async function registration() {
  if (!("serviceWorker" in navigator) || !isSecureContext) return;
  const sw = await navigator.serviceWorker.register("/alerts.js", {
    scope: "/",
  });
  return sw.active
    ? sw
    : await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<undefined>((r) => setTimeout(() => r(undefined), 6000)),
      ]);
}
export async function currentSubscription() {
  try {
    if (!subscribed() || !navigator.serviceWorker) return;
    const sw = await navigator.serviceWorker.getRegistration();
    return (await sw?.pushManager?.getSubscription())?.toJSON();
  } catch {
    return;
  }
}
async function attach(
  data: Snapshot,
  tickets: Ticket[],
  sub: PushSubscriptionJSON,
) {
  for (const v of tickets) {
    if (
      ![
        "scheduled",
        "waiting",
        "called",
        "service",
        "skipped",
        "missed",
      ].includes(v.status)
    )
      continue;
    const doc = data.doctors.find((q) => q.code === v.code);
    if (!doc) continue;
    const res = await fetch("/api/clinic", {
      method: "POST",
      signal: AbortSignal.timeout(12000),
      headers: { "x-opd": "1", "content-type": "application/json", "Idempotency-Key": crypto.randomUUID() },
      body: JSON.stringify({
        action: "alerts",
        portal: "patient",
        code: doc.code,
        round: doc.round,
        key: v.key,
        subscription: sub,
      }),
    });
    if (!res.ok) throw Error();
  }
}
export async function notify(
  tag: string,
  title: string,
  body: string,
  twoAhead: boolean,
) {
  if (!subscribed()) return;
  try {
    const sw = await registration();
    if (sw?.pushManager && (await sw.pushManager.getSubscription())) return;
    const options = {
      body, tag, icon: "/opd-192.png", silent: false, renotify: true,
      ...(twoAhead ? { vibrate: [300, 140, 300, 140, 500] } : {}),
    };
    if (sw) {
      await sw.showNotification(title, options);
      return;
    }
    const note = new Notification(title, options);
    note.onclick = () => {
      window.focus();
      window.location.hash = "tokens";
      note.close();
    };
  } catch {}
}
export function QueueSound({
  enabled,
  toggle,
  status,
  t,
}: { enabled: boolean; toggle: () => void; status: AlertStatus; t: Tr }) {
  return (
    <button
      type="button"
      className="queue-sound"
      role="switch"
      aria-checked={enabled}
      onClick={toggle}
    >
      {enabled ? <Volume2 /> : <VolumeX />}
      <span>
        <b>{t("Queue sound", "कतार की ध्वनि")}</b>
        <small>
          {t("High tone with 2 patients ahead. ", "2 मरीज़ आगे होने पर तेज़ बीप। ")}
          {status === "linked"
            ? t("Lock screen alerts use your phone’s notification sound.", "लॉक स्क्रीन पर फ़ोन की सूचना ध्वनि बजेगी।")
            : status === "local" || status === "failed"
              ? t("Keep the page open. Lock screen alerts unavailable.", "पेज खुला रखें। लॉक स्क्रीन अलर्ट उपलब्ध नहीं हैं।")
              : t("Allow notifications for sound when locked.", "लॉक स्क्रीन पर ध्वनि के लिए सूचनाओं की अनुमति दें।")}
        </small>
      </span>
      <span className="sound-switch" aria-hidden="true" />
    </button>
  );
}
type Prompt = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: string }>;
};
export function Install() {
  const [offer, setOffer] = useState<Prompt>(),
    [help, setHelp] = useState(false),
    [standing, setStanding] = useState(false);
  useEffect(() => {
    void registration().catch(() => {});
    const handle = (e: Event) => {
      e.preventDefault();
      setOffer(e as Prompt);
    };
    const installed = () => setStanding(true);
    setStanding(matchMedia("(display-mode: standalone)").matches);
    window.addEventListener("beforeinstallprompt", handle);
    window.addEventListener("appinstalled", installed);
    return () => {
      window.removeEventListener("beforeinstallprompt", handle);
      window.removeEventListener("appinstalled", installed);
    };
  }, []);
  if (standing) return null;
  return (
    <div className="install">
      <button
        className="text"
        onClick={async () => {
          if (!offer) {
            setHelp(!help);
            return;
          }
          await offer.prompt();
          const result = await offer.userChoice;
          if (result.outcome === "accepted") setStanding(true);
          setOffer(undefined);
        }}
      >
        <Download />
        Install app
      </button>
      {help && (
        <p>
          Use the browser menu to install SmartOPD or choose Share → Add to Home
          Screen on iPhone. Open the app and enable alerts.
        </p>
      )}
    </div>
  );
}
type AlertStatus = "off" | "checking" | "linked" | "local" | "failed";
export function useQueueAlerts(
  data: Snapshot | undefined,
  visits: Ticket[],
  toast: (message: string) => void,
  t: Tr,
) {
  const [status, setStatus] = useState<AlertStatus>("off");
  const [busy, setBusy] = useState(false);
  const [revision, refresh] = React.useReducer((n) => n + 1, 0);
  const ids = visits.map((v) => v.key).sort().join();
  const pushKey = data?.pushKey;
  const active = !!data;

  useEffect(() => {
    // Register before the permission gesture, even on a direct booking link.
    if (pushKey) void registration().catch(() => {});
    const changed = (e: StorageEvent) => {
      if (e.key === "smartOPD:notify") refresh();
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, [pushKey]);

  useEffect(() => {
    if (!data || !subscribed()) {
      setStatus("off");
      return;
    }
    let alive = true;
    setStatus("checking");
    void currentSubscription().then(async (sub) => {
      if (!alive) return;
      if (!sub || !pushKey) {
        setStatus("local");
        return;
      }
      await attach(data, visits, sub);
      if (alive) setStatus("linked");
    }).catch(() => {
      if (alive) {
        setStatus("failed");
        toast(t("Could not link your tokens. Retry lock screen alerts.", "लॉक स्क्रीन अलर्ट फिर से चालू करें।"));
      }
    });
    return () => { alive = false; };
  }, [ids, pushKey, revision, active]);

  async function enable() {
    if (busy) return;
    setBusy(true);
    try {
      if (!("Notification" in window) || !isSecureContext) {
        toast(t(
          "Phone alerts unavailable here. On iPhone, use Share → Add to Home Screen and open the installed app.",
          "फ़ोन अलर्ट उपलब्ध नहीं हैं। iPhone पर होम स्क्रीन में जोड़कर ऐप खोलें।",
        ));
        return;
      }
      if (Notification.permission !== "granted" &&
          (await Notification.requestPermission()) !== "granted") {
        setStatus("off");
        toast(t("Allow notifications and sound in your phone settings for lock screen alerts.", "फ़ोन सेटिंग में सूचनाएँ और ध्वनि चालू करें।"));
        return;
      }
      localStorage.setItem("smartOPD:notify", "yes");
      const sw = await registration();
      if (!sw?.pushManager || !pushKey) throw Error();
      if (!(await sw.pushManager.getSubscription())) {
        const raw = atob(pushKey.replace(/-/g, "+").replace(/_/g, "/"));
        await sw.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: Uint8Array.from(raw, (c) => c.charCodeAt(0)),
        });
      }
    } catch {
      toast(t(
        "Lock screen alerts unavailable. Keep the page open and check notification settings.",
        "लॉक स्क्रीन अलर्ट उपलब्ध नहीं हैं। पेज खुला रखें और सेटिंग देखें।",
      ));
    } finally {
      setBusy(false);
      refresh();
    }
  }
  async function disable() {
    setBusy(true);
    try {
      const sw = await navigator.serviceWorker?.getRegistration();
      const sub = await sw?.pushManager?.getSubscription();
      if (sub && !(await sub.unsubscribe())) throw Error();
      localStorage.removeItem("smartOPD:notify");
      setStatus("off");
      toast(t("Phone notifications off.", "फ़ोन सूचनाएँ बंद हैं।"));
    } catch {
      toast(t("Check browser settings to disable alerts.", "अलर्ट बंद करने के लिए ब्राउज़र सेटिंग देखें।"));
    } finally {
      setBusy(false);
    }
  }
  return { status, busy: busy || status === "checking", enable, disable, refresh };
}

export function Alerts({ t, alerts }: { t: Tr; alerts: ReturnType<typeof useQueueAlerts> }) {
  const on = alerts.status === "linked" || alerts.status === "local";
  return (
    <button
      type="button"
      disabled={alerts.busy}
      className="outline alert-toggle"
      aria-pressed={on}
      onClick={on ? alerts.disable : alerts.enable}
    >
      {on ? <BellRing /> : <Bell />}
      {alerts.busy
        ? t("Checking alerts…", "जाँच जारी है…")
        : alerts.status === "linked"
          ? t("Lock screen alerts on", "लॉक स्क्रीन अलर्ट चालू")
          : alerts.status === "local"
            ? t("Page alerts only", "सिर्फ़ पेज अलर्ट")
            : alerts.status === "failed"
              ? t("Retry alerts", "फिर से कोशिश करें")
              : t("Enable alerts", "अलर्ट चालू करें")}
    </button>
  );
}
