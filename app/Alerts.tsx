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
      headers: { "x-opd": "1", "content-type": "application/json" },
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
      body, tag, icon: "/opd-192.png",
      ...(twoAhead ? { renotify: true, vibrate: [300, 140, 300, 140, 500] } : {}),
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
  t,
}: { enabled: boolean; toggle: () => void; t: Tr }) {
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
          {t(
            "Hear a high tone with 2 patients ahead. Keep this page open.",
            "2 मरीज़ आगे होने पर तेज़ बीप सुनें। यह पेज खुला रखें।",
          )}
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
export function Alerts({
  t,
  toast,
  data,
  visits,
}: {
  t: Tr;
  toast: (s: string) => void;
  data: Snapshot;
  visits: Ticket[];
}) {
  const [enabled, setEnabled] = useState(false),
    [busy, setBusy] = useState(false);
  const ids = visits
    .map((v) => v.key)
    .sort()
    .join();
  useEffect(() => {
    const update = () => setEnabled(subscribed());
    update();
    window.addEventListener("storage", update);
    return () => window.removeEventListener("storage", update);
  }, []);
  useEffect(() => {
    if (!enabled || !data.pushKey || !ids) return;
    let alive = true;
    void currentSubscription()
      .then(async (sub) => {
        if (sub && alive) await attach(data, visits, sub);
      })
      .catch(() => {
        if (alive)
          toast(
            "Could not link this token to push alerts. Turn alerts off and on to retry.",
          );
      });
    return () => {
      alive = false;
    };
  }, [ids, enabled, data.pushKey]);
  async function toggle() {
    setBusy(true);
    try {
      if (enabled) {
        const sw = await navigator.serviceWorker?.getRegistration();
        const sub = await sw?.pushManager?.getSubscription();
        if (sub && !(await sub.unsubscribe())) throw Error();
        localStorage.removeItem("smartOPD:notify");
        setEnabled(false);
        toast(
          t(
            "Browser alerts off. In-page alerts are still on.",
            "ब्राउज़र अलर्ट बंद हैं।",
          ),
        );
        return;
      }
      if (!("Notification" in window) || !isSecureContext) throw Error();
      if ((await Notification.requestPermission()) !== "granted") {
        toast(
          t(
            "Permission not granted. You’ll still see alerts here.",
            "अनुमति नहीं मिली। पेज पर अलर्ट फिर भी दिखेगा।",
          ),
        );
        return;
      }
      let push = false;
      try {
        const sw = await registration();
        if (sw?.pushManager && data.pushKey) {
          const sub =
            (await sw.pushManager.getSubscription()) ||
            (await sw.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: data.pushKey,
            }));
          push = !!sub;
        }
      } catch {}
      localStorage.setItem("smartOPD:notify", "yes");
      setEnabled(true);
      toast(
        push
          ? t(
              "Push alerts enabled on this device.",
              "इस डिवाइस पर पुश अलर्ट चालू हैं।",
            )
          : t(
              "Background push unavailable. Keep this tab open for alerts.",
              "अलर्ट के लिए यह पेज खुला रखें।",
            ),
      );
    } catch {
      toast(
        enabled
          ? "Could not disable alerts. Check browser settings."
          : t(
              "This browser supports in-page alerts only.",
              "इस ब्राउज़र में केवल पेज पर अलर्ट दिखेंगे।",
            ),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <button
      disabled={busy}
      className="outline alert-toggle"
      aria-pressed={enabled}
      onClick={toggle}
    >
      {enabled ? <BellRing /> : <Bell />}
      {enabled
        ? t("Alerts on", "अलर्ट चालू")
        : t("Enable alerts", "अलर्ट चालू करें")}
    </button>
  );
}
