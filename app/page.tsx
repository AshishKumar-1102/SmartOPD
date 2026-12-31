"use client";
import { Directory } from "./Directory";
import { Administration, AdminAuth } from "./Administration";
import { Delay } from "./Care";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  Check,
  CircleHelp,
  Clock3,
  Languages,
  RefreshCw,
  ShieldCheck,
  Ticket,
  WifiOff,
} from "lucide-react";
import { Auth, DoctorDesk, Portals, Account, titles } from "./Access";
import {
  Alerts,
  QueueSound,
  useQueueAlerts,
  notify,
  subscribed,
  Install,
  currentSubscription,
} from "./Alerts";
import { turn } from "../lib/turn";
import {
  ChevronLeft,
  CircleUserRound,
  BellRing,
  LogOut,
  Settings2,
} from "lucide-react";
import type { Role, Snapshot, Ticket as Visit } from "../lib/clinic";
import { Portrait } from "./Artwork";
import {
  AllTokens,
  Banner,
  BookCard,
  Help,
  MyTicket,
  QueueCard,
  stateLabel,
} from "./Patient";
import { Display, Staff } from "./Staff";
import {
  BackStep,
  Message,
  LoadingRows,
  UrgentHelp,
  getKey,
  Modal,
  minutes,
  number,
  type Tr,
  type Run,
} from "./controls";

type Page =
  | "home"
  | "hospitals"
  | "doctors"
  | "admin"
  | "queue"
  | "tokens"
  | "doctor"
  | "staff"
  | "display";
const roleOf = (page: Page): Role =>
  page === "staff" || page === "admin" || page === "doctor" ? page : "patient";
type Input = Record<string, unknown>;
function load(key: string) {
  try {
    return localStorage.getItem("smartOPD:" + key) || "";
  } catch {
    return "";
  }
}
function save(key: string, value: string) {
  try {
    localStorage.setItem("smartOPD:" + key, value);
    return true;
  } catch {
    return false;
  }
}
function stored() {
  try {
    const keys = JSON.parse(load("keys"));
    return Array.isArray(keys)
      ? keys.filter((k) => typeof k === "string").slice(0, 50)
      : [];
  } catch {
    return [];
  }
}
class ClinicUnavailable extends Error {}
const queueChanges = new Set([
  "create", "edit", "listing", "reset", "pause", "next", "finish", "skip",
  "restore", "priority", "delay", "timer", "recall", "respond", "check-in",
  "walk-in", "edit-token", "payment", "summary", "route", "desk-next",
  "desk-finish", "book", "cancel", "hold", "forget",
]);
async function request({ setupKey, ...data }: Input): Promise<Snapshot> {
  const headers = new Headers({ "Content-Type": "application/json", "X-OPD": "1" });
  const keyed = queueChanges.has(String(data.action));
  if (keyed) headers.set("Idempotency-Key", getKey());
  if (data.action === "setup" && typeof setupKey === "string")
    headers.set("X-OPD-Setup-Key", setupKey);
  const send = () => fetch("/api/clinic", {
    method: "POST",
    headers,
    body: JSON.stringify({ ...data, compact: true }),
    signal: AbortSignal.timeout(12000),
    cache: "no-store",
  });
  const response = await send().catch(error => {
    // Retry a broken connection once with the same key. First bookings can
    // establish a device cookie and require explicit reconciliation.
    if (!keyed || data.action === "book" || !(error instanceof TypeError)) throw error;
    return send();
  });
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw new ClinicUnavailable("Clinic service unavailable. Please retry.");
  const json = (await response.json()) as Snapshot & { error?: string };
  if (response.status >= 500) throw new ClinicUnavailable(json.error);
  if (!response.ok) throw new Error(json.error || "Please retry.");
  return json;
}
function play(context: AudioContext, twoAhead = false) {
  if (context.state === "closed") return;
  if (context.state === "suspended") void context.resume().catch(() => {});
  const tones = twoAhead ? [1320, 1320, 1320] : [587, 784];
  tones.forEach((hz, i) => {
    const oscillator = context.createOscillator(),
      volume = context.createGain();
    oscillator.connect(volume);
    volume.connect(context.destination);
    oscillator.frequency.value = hz;
    const start = context.currentTime + i * (twoAhead ? 0.38 : 0.16);
    const end = start + (twoAhead ? 0.26 : 0.55);
    volume.gain.setValueAtTime(0.001, start);
    volume.gain.exponentialRampToValueAtTime(0.16, start + 0.03);
    if (twoAhead) volume.gain.setValueAtTime(0.16, start + 0.16);
    volume.gain.exponentialRampToValueAtTime(0.001, end);
    oscillator.start(start);
    oscillator.stop(end + 0.01);
  });
}
function goToSection(section: Page) {
  window.location.hash = section;
}
export default function App() {
  const [data, setData] = useState<Snapshot>(),
    [code, setCode] = useState("DOC101"),
    [screen, setScreen] = useState<Page>("home");
  const [hourStart, setHourStart] = useState(0);
  const [mail, setMail] = useState(false);
  const [modal, setModal] = useState(""),
    [notice, setNotice] = useState(""),
    [failure, setFailure] = useState<"service" | "network" | null>(null),
    [busy, setBusy] = useState(false);
  const offline = failure !== null;
  const [hi, setHi] = useState(false),
    [picked, setPicked] = useState(""),
    [sound, setSound] = useState(false),
    [refreshing, setRefreshing] = useState(false);
  const adminKey = useRef("");
  const backStep = useRef<(() => void) | null>(null);
  // The trail contains only views opened in this tab. A direct link always has
  // an in-app fallback, and private tracking codes never enter the URL history.
  const trail = useRef<
    { from: Page; to: Page; code: string; picked: string }[]
  >([]);
  const keys = useRef<string[]>([]),
    page = useRef<Page>("home"),
    generation = useRef(0),
    lock = useRef(false);
  const pendingRead = useRef(false),
    refreshAfterWrite = useRef(false),
    [cancelKey, setCancelKey] = useState("");
  const channel = useRef<BroadcastChannel | null>(null),
    audio = useRef<AudioContext | null>(null),
    warned = useRef(new Set<string>()),
    previous = useRef(new Map<string, string>());
  const timer = useRef<number>(0);
  const t: Tr = (en, hindi) =>
    hi && screen !== "staff" && screen !== "admin" ? hindi : en;
  const role = roleOf(screen);
  const me = role !== "patient" && data?.portal === role && data.me?.role === role
    ? data.me : undefined;
  const q =
    data?.doctors.find(
      (r) => r.code === (role === "doctor" ? me?.code : code),
    ) || data?.doctors[0];
  const visits =
      screen !== "display" && role === "patient" && data?.portal === "patient"
        ? data?.tickets || []
        : [],
    active = visits.filter(
      (v) => !["completed", "cancelled", "expired"].includes(v.status),
    );
  const alertVisits = active.filter(
    (v) =>
      (v.status === "waiting" && v.emergencyRequested) ||
      turn(data!.doctors.find((q) => q.code === v.code)!, v),
  );
  const chosen = active.filter((v) => v.code === q?.code);
  const expired = visits.find(v => v.code === q?.code && v.key === picked && v.status === "expired");
  const mine =
    picked === "new"
      ? undefined
      : chosen.find((v) => v.key === picked) || chosen[0];
  const toast = useCallback((msg: string) => {
    setNotice(msg);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setNotice(""), 4300);
  }, []);
  const alerts = useQueueAlerts(
    role === "patient" && data?.portal === "patient" ? data : undefined,
    active,
    toast,
    t,
  );
  const remember = useCallback((list: string[]) => {
    keys.current = Array.from(new Set(list)).slice(0, 50);
    return save("keys", JSON.stringify(keys.current));
  }, []);
  const accept = useCallback(
    (next: Snapshot) => {
      let message = "";
      let twoAhead = false;
      if (next.portal === "patient" && next.me && page.current !== "display") {
        const owned = new Set(
          next.tickets
            .filter((ticket) => ticket.owned)
            .map((ticket) => ticket.key),
        );
        if (keys.current.some((key) => owned.has(key)))
          remember(keys.current.filter((key) => !owned.has(key)));
      }
      const nextLabels = new Map<string, string>();
      for (const v of next.tickets) {
        const queue = next.doctors.find((q) => q.code === v.code)!;
        const label = stateLabel(queue, v, (s) => s);
        const moment = turn(queue, v);
        const alreadyWarned = moment === "two" && warned.current.has(v.key);
        if (
          moment &&
          !alreadyWarned &&
          previous.current.get(v.key) !== label &&
          roleOf(page.current) === "patient" &&
          page.current !== "display"
        ) {
          if (moment === "two") {
            twoAhead = true;
            warned.current.add(v.key);
          }
          const hindi = load("lang") === "hi";
          const headline =
            moment === "three" || moment === "two"
              ? stateLabel(queue, v, (en, hi) => hindi ? hi : en)
              : moment === "called"
                ? hindi
                  ? "अब आपकी बारी है"
                  : "It’s your turn"
                : hindi
                  ? "अगली बारी आपकी है"
                  : "You’re next in line";
          const body =
            number(v.number) +
            " · " +
            (hindi ? "कक्ष " : "Room ") +
            queue.room +
            (moment === "called"
              ? hindi
                ? " में जाएँ।"
                : " — please proceed now."
              : hindi
                ? " के पास तैयार रहें।"
                : " — please be ready.");
          void notify(
            "opd-" + v.code + "-" + v.number,
            headline,
            body,
            moment === "two",
          );
        }
        nextLabels.set(v.key, label);
        if (
          !alreadyWarned &&
          previous.current.has(v.key) &&
          previous.current.get(v.key) !== label &&
          [
            "Your turn now",
            "You’re next",
            "3 patients ahead",
            "2 patients ahead",
            "Recall 1 of 2",
            "Recall 2 of 2",
            "Get ready",
            "Token skipped",
            "Token expired",
            "Visit completed",
          ].includes(label)
        ) {
          const text = stateLabel(queue, v, (en, hindi) =>
            load("lang") === "hi" ? hindi : en,
          );
          message = number(v.number) + " · " + text;
        }
      }
      previous.current = nextLabels;
      if ((message || twoAhead) && page.current !== "display") {
        if (message) toast(message);
        if (audio.current) {
          play(audio.current, twoAhead);
          if (twoAhead && !subscribed())
            navigator.vibrate?.([300, 140, 300, 140, 500]);
        }
      }
      setData(next);
      setFailure(null);
    },
    [toast, remember],
  );
  const sync = useCallback(
    async (manual = false, automatic = false) => {
      if (lock.current) {
        refreshAfterWrite.current = true;
        return;
      }
      if (
        page.current === "home" ||
        (automatic && pendingRead.current)
      )
        return;
      pendingRead.current = true;
      const n = ++generation.current;
      if (manual) setRefreshing(true);
      try {
        const next = await request({
          action: "read",
          adminKey: page.current === "admin" ? adminKey.current : undefined,
          portal: page.current === "display" ? "display" : roleOf(page.current),
          keys:
            page.current === "display" || roleOf(page.current) !== "patient"
              ? []
              : keys.current,
        });
        if (n !== generation.current) return;
        accept(next);
        if (manual)
          toast(load("lang") === "hi" ? "कतार अपडेट हुई" : "Queue up to date");
      } catch (error) {
        if (n === generation.current)
          setFailure(error instanceof ClinicUnavailable ? "service" : "network");
      } finally {
        if (n === generation.current) pendingRead.current = false;
        if (manual) window.setTimeout(() => setRefreshing(false), 450);
      }
    },
    [accept, toast],
  );
  // All slot boundaries (and midnight) fall on an IST hour. Close the
  // booking form at the boundary even while the next poll is in flight.
  const serverClock = data?.doctors[0]?.clock;
  useEffect(() => {
    if (!serverClock) return;
    const delay = 3600000 - ((serverClock + 19800000) % 3600000);
    const id = window.setTimeout(() => {
      setHourStart(serverClock + delay);
      void sync();
    }, delay);
    return () => window.clearTimeout(id);
  }, [serverClock, sync]);
  function selectDoctor(next: string) {
    setCode(next);
    save("doctor", next);
    setPicked("");
    setModal("");
  }
  const navigate = (next: Page, doctorCode?: string) => {
    if (
      next !== screen &&
      role === "patient" &&
      screen !== "home" &&
      roleOf(next) === "patient" &&
      next !== "home"
    ) {
      trail.current.push({ from: screen, to: next, code, picked });
      if (trail.current.length > 32) trail.current.shift();
    }
    if (next === "doctors" && doctorCode)
      window.location.hash = "doctors/" + doctorCode;
    else goToSection(next);
    setModal("");
    setNotice("");
    if (page.current === next) window.scrollTo({ top: 0, behavior: "smooth" });
  };
  useEffect(() => {
    keys.current = stored();
    let mounted = true;
    const invalidate = () => {
      generation.current += 1;
    };
    let first = true;
    function route() {
      const [dest, doctor, tracking] = location.hash.slice(1).split("/");
      const direct =
        (dest === "track" || dest === "join") &&
        /^[A-Z0-9-]{2,12}$/.test(doctor || "");
      if (direct) {
        setCode(doctor);
        save("doctor", doctor);
        if (dest === "track" && /^[a-f0-9]{32}$/.test(tracking || "")) {
          remember([tracking, ...keys.current]);
          setPicked(tracking);
        } else setPicked("new");
        history.replaceState(null, "", "/#queue");
      }
      const next: Page =
        dest === "patient"
          ? "hospitals"
          : dest === "hospitals" ||
              dest === "doctors" ||
              dest === "admin" ||
              dest === "staff" ||
              dest === "tokens" ||
              dest === "doctor" ||
              dest === "display"
            ? dest
            : direct || (dest === "queue" && !first)
              ? "queue"
              : "home";
      if (first && dest === "queue") history.replaceState(null, "", "/");
      first = false;
      if (
        roleOf(next) !== roleOf(page.current) ||
        next === "home" ||
        page.current === "display" ||
        next === "display"
      ) {
        invalidate();
        pendingRead.current = false;
        setData(undefined);
        setFailure(null);
        setPicked(direct && dest === "track" ? tracking : direct ? "new" : "");
        setMail(false);
      }
      if (next === "home" || roleOf(next) !== "patient" || direct)
        trail.current = [];
      const last = trail.current.at(-1);
      if (last && last.from === next && last.to === page.current) {
        trail.current.pop();
        setCode(last.code);
        setPicked(last.picked);
      }
      if (next === "admin" && page.current !== "admin")
        adminKey.current = getKey();
      if (next !== "admin") adminKey.current = "";
      if (next === "doctors" && doctor) setCode(doctor);
      page.current = next;
      if (page.current === "display" && doctor) setCode(doctor);
      setScreen(page.current);
      setModal("");
      setNotice("");
      window.scrollTo(0, 0);
      void sync();
    }
    // Read device preferences after hydration. The site also renders on the server.
    queueMicrotask(() => {
      if (!mounted) return;
      setHi(load("lang") === "hi");
      setCode(load("doctor") || "DOC101");
      route();
    });
    const message = (e: MessageEvent) => {
      if (e.data?.action === "tokens") goToSection("tokens");
    };
    navigator.serviceWorker?.addEventListener("message", message);
    const visible = () => {
      if (!document.hidden) void sync();
    };
    const id = window.setInterval(() => {
      if (
        !document.hidden ||
        audio.current ||
        subscribed() ||
        ["staff", "doctor", "display"].includes(page.current)
      )
        void sync(false, true);
    }, 5000);
    const changed = (event: StorageEvent) => {
      if (event.key === "smartOPD:keys") {
        keys.current = stored();
        void sync();
      }
    };
    if ("BroadcastChannel" in window) {
      channel.current = new BroadcastChannel("opd-queue");
      channel.current.onmessage = () => sync();
    }
    window.addEventListener("hashchange", route);
    window.addEventListener("storage", changed);
    window.addEventListener("online", visible);
    window.addEventListener("opd-change", visible);
    document.addEventListener("visibilitychange", visible);
    return () => {
      mounted = false;
      invalidate();
      window.clearInterval(id);
      navigator.serviceWorker?.removeEventListener("message", message);
      channel.current?.close();
      window.clearTimeout(timer.current);
      window.removeEventListener("hashchange", route);
      window.removeEventListener("storage", changed);
      window.removeEventListener("online", visible);
      window.removeEventListener("opd-change", visible);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [sync, remember]);
  useEffect(() => {
    document.documentElement.lang =
      hi && screen !== "staff" && screen !== "admin" ? "hi" : "en";
  }, [hi, screen]);
  const run: Run = async (action, params = {}, message = "") => {
    if (lock.current || (!q && action !== "logout")) return false;
    lock.current = true;
    pendingRead.current = false;
    ++generation.current;
    setBusy(true);
    setNotice("");
    const target = page.current;
    const tabKey = target === "admin" ? adminKey.current : undefined;
    let refresh = false;
    try {
      const next = await request({
        action,
        portal: action === "logout" && data?.blockedBy ? data.blockedBy : roleOf(target),
        adminKey: tabKey,
        code: q?.code,
        round: q?.round,
        revision: q?.revision,
        keys: roleOf(target) === "patient" && !data?.blockedBy ? keys.current : [],
        ...(action === "book"
          ? {
              subscription: await currentSubscription(),
              mail,
              hospital: q?.hospital,
            }
          : {}),
        ...params,
      });
      if (action === "book") {
        const key = String(params.key);
        if (!next.tickets.some((v) => v.key === key))
          throw new Error("The queue restarted. Please try again.");
        const saved =
          remember([key, ...keys.current]) ||
          next.tickets.find((v) => v.key === key)?.owned;
        if (!saved)
          message = "Copy your code now. This browser cannot save tokens.";
        setPicked(key);
        setMail(false);
      }
      if (action === "logout") {
        setModal("");
        setPicked("");
        if (role === "patient" && !data?.blockedBy) {
          remember([]);
          save("notify", "no");
          alerts.refresh();
          previous.current.clear();
          try {
            const sw = await navigator.serviceWorker?.getRegistration();
            const push = await sw?.pushManager?.getSubscription();
            if (push) await push.unsubscribe();
          } catch {
            toast(
              t(
                "Check browser settings to disable alerts.",
                "अलर्ट बंद करने के लिए ब्राउज़र सेटिंग देखें।",
              ),
            );
          }
        }
        if (role === "patient" && !data?.blockedBy && audio.current) {
          void audio.current.close();
          audio.current = null;
          setSound(false);
        }
      }
      if (
        page.current === target &&
        next.portal === roleOf(target) &&
        (target !== "admin" || tabKey === adminKey.current)
      )
        accept(next);
      else refresh = true;
      if (message) toast(message);
      channel.current?.postMessage("changed");
      return true;
    } catch (error) {
      toast(
        error instanceof Error ? error.message : "Could not update the queue.",
      );
      refresh = true;
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
      if (refresh || refreshAfterWrite.current) void sync();
      refreshAfterWrite.current = false;
    }
  };
  const reportTarget = useRef("");
  useEffect(() => {
    if (screen !== "queue" || mine?.key !== reportTarget.current) return;
    reportTarget.current = "";
    const panel = document.getElementById("medical-reports");
    panel?.scrollIntoView({ block: "center" });
    panel?.focus({ preventScroll: true });
  }, [screen, mine?.key]);
  const open = (v: Visit, reports = false) => {
    reportTarget.current = reports ? v.key : "";
    selectDoctor(v.code);
    setPicked(v.key);
    navigate("queue");
  };
  function toggleSound() {
    // Only a user gesture may request push permission and unlock Web Audio.
    if (!audio.current && alerts.status !== "linked") void alerts.enable();
    try {
      if (audio.current) {
        void audio.current.close();
        audio.current = null;
        setSound(false);
        return;
      }
      audio.current = new AudioContext();
      play(audio.current, true);
      setSound(true);
    } catch {
      toast(
        t(
          "Sound is unavailable in this browser.",
          "इस ब्राउज़र पर ध्वनि उपलब्ध नहीं है।",
        ),
      );
    }
  }
  const soundControl = (
    <QueueSound enabled={sound} toggle={toggleSound} status={alerts.status} t={t} />
  );
  const close = () => {
    setModal("");
    setNotice("");
  };
  const pick = () => {
    setModal("doctor");
    setNotice("");
  };
  const go = (r: Role) => navigate(r === "patient" ? "hospitals" : r);
  const toHospitals = () => navigate("hospitals");
  const toDoctors = (doctor: { code: string }) => {
    navigate("doctors", doctor.code);
  };
  const directory = screen === "hospitals" || screen === "doctors";
  const leavePortal = async () => {
    if (!me || (await run("logout"))) navigate("home");
  };
  const back = () => {
    if (modal) {
      close();
      return;
    }
    if (backStep.current) {
      backStep.current();
      return;
    }
    if (role !== "patient") {
      void leavePortal();
      return;
    }
    if (screen === "queue" && picked === "new" && chosen.length) {
      setPicked(chosen[0].key);
      return;
    }
    const last = trail.current.at(-1);
    if (last && last.to === screen) {
      window.history.back();
      return;
    }
    if (screen === "queue" && q) window.location.hash = "doctors/" + q.code;
    else if (screen === "doctors" || screen === "tokens")
      goToSection("hospitals");
    else navigate("home");
  };
  const backButton = (
    <button
      className="outline staff-button portal-back"
      disabled={busy}
      onClick={back}
      title={
        me
          ? "Back within the portal or sign out when leaving"
          : t("Back", "वापस")
      }
    >
      <ChevronLeft aria-hidden="true" />
      {t("Back", "वापस")}
    </button>
  );
  const focusBooking = () => {
    const ticket = document.getElementById("ticket");
    if (!ticket) return;
    ticket.scrollIntoView({
      block: "center",
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
    (
      ticket.querySelector("input:not([readonly])") as HTMLInputElement | null
    )?.focus({ preventScroll: true });
  };
  const refresh = (
    <button
      className="text refresh"
      onClick={() => sync(true)}
      disabled={busy || refreshing}
    >
      <RefreshCw className={refreshing ? "spin" : ""} />
      {t("Refresh", "अपडेट करें")}
    </button>
  );
  if (screen === "display" && q)
    return (
      <Display
        q={q}
        offline={offline}
        close={() => {
          if (window.history.length === 1 || window.opener) window.close();
          navigate("home");
        }}
      />
    );
  return (
    <BackStep.Provider value={backStep}>
      <Message.Provider value={notice}>
        <header className={screen === "home" ? "portal-header" : undefined}>
          <div className="container header-inner">
            <button
              className="brand"
              onClick={leavePortal}
              aria-label="SmartOPD home"
            >
              <span className="brand-icon" aria-hidden="true" />
              <span>
                Smart<b>OPD</b>
              </span>
            </button>
            {(screen === "tokens" || screen === "queue" || directory) && (
              <nav>
                <button
                  onClick={
                    screen === "queue" ? () => navigate("queue") : toHospitals
                  }
                  aria-current={
                    screen === "queue" || directory ? "page" : undefined
                  }
                >
                  <Activity />
                  {screen === "queue"
                    ? t("Live queue", "लाइव कतार")
                    : t("Book token", "टोकन बुक करें")}
                </button>
                <button
                  onClick={() => navigate("tokens")}
                  aria-current={screen === "tokens" ? "page" : undefined}
                >
                  <Ticket />
                  {t("My tokens", "मेरे टोकन")}
                  {active.length > 0 && (
                    <b className="count">{active.length}</b>
                  )}
                </button>
                <button
                  onClick={() => {
                    setNotice("");
                    setModal("help");
                  }}
                >
                  <CircleHelp />
                  {t("How it works", "कैसे काम करता है")}
                </button>
              </nav>
            )}
            <div className="row head-actions">
              {screen !== "staff" && screen !== "admin" && (
                <button
                  className="language"
                  onClick={() => {
                    save("lang", hi ? "en" : "hi");
                    setHi(!hi);
                  }}
                >
                  <Languages />
                  {hi ? "English" : "हिन्दी"}
                </button>
              )}
              {screen !== "home" && backButton}
            </div>
          </div>
        </header>
        {offline && (
          <div className="offline row" role="status">
            <WifiOff />
            {failure === "service"
              ? t(
                  "Clinic service unavailable. Retrying…",
                  "क्लिनिक सेवा उपलब्ध नहीं है। दोबारा कोशिश कर रहे हैं…",
                )
              : t(
                  "Connection lost. Retrying…",
                  "कनेक्शन टूट गया। दोबारा कनेक्ट कर रहे हैं…",
                )}
            {refresh}
          </div>
        )}
        {screen === "home" ? (
          <>
            <Portals go={go} t={t} />
            <footer className="container row spread welcome-footer">
              <span className="row">
                <ShieldCheck />
                {t(
                  "Demo clinic · Use sample details only",
                  "डेमो क्लिनिक · केवल काल्पनिक जानकारी भरें",
                )}
              </span>
              <Install />
            </footer>
          </>
        ) : data?.blockedBy && data.portal === role ? (
          <main className="container tokens">
            <section className="card blank">
              <h2>{titles[data.blockedBy]} is signed in</h2>
              <p>Sign out before opening the {titles[role]} portal in this browser.</p>
              <button className="primary" disabled={busy || offline}
                onClick={() => run("logout")}>
                Sign out of {titles[data.blockedBy]}
              </button>
            </section>
          </main>
        ) : q && data && data.portal === role ? (
          <React.Fragment>
            {modal === "account" && me && (
              <Account
                data={data}
                role={role}
                run={run}
                busy={busy}
                close={close}
              />
            )}
            {me && (
              <div className="container account-bar row spread">
                <span className="row wrap">
                  <CircleUserRound size={19} />
                  {me.name} · {titles[role]}
                </span>
                <div className="row actions">
                  <button
                    className="text"
                    onClick={() => {
                      setNotice("");
                      setModal("account");
                    }}
                  >
                    <Settings2 />
                    Account settings
                  </button>
                  <button
                    className="text"
                    onClick={() => run("logout", {}, "Signed out")}
                  >
                    <LogOut />
                    Sign out
                  </button>
                </div>
              </div>
            )}
            {alertVisits.map((v) => {
              const doctor = data.doctors.find((d) => d.code === v.code)!;
              if (v.status === "waiting" && v.emergencyRequested)
                return (
                  <aside
                    className="container emergency-note row spread stack-sm"
                    role="alert"
                    key={v.key}
                  >
                    <div>
                      <b>
                        {number(v.number)} ·{" "}
                        {t(
                          "Emergency requested. Tell reception now.",
                          "आपातकालीन अनुरोध भेजा गया। तुरंत रिसेप्शन को बताएँ।",
                        )}
                      </b>
                      <UrgentHelp t={t} />
                    </div>
                    <button className="outline" onClick={() => open(v)}>
                      {t("View token", "टोकन देखें")}
                    </button>
                  </aside>
                );
              const called = v.status === "called";
              return (
                <aside
                  className={
                    "container next-alert row " + (called ? "called" : "")
                  }
                  role="alert"
                  key={v.key}
                >
                  <BellRing />
                  <div className="grow">
                    <b>
                      {number(v.number)} ·{" "}
                      {called
                        ? v.responded
                          ? "Arrival confirmed"
                          : v.recalls
                            ? "Recall " + v.recalls + " of 2"
                            : t("It’s your turn", "अब आपकी बारी है")
                        : stateLabel(doctor, v, t)}
                    </b>
                    <div>
                      {called
                        ? t("Please go to room ", "कृपया कक्ष ")
                        : t("Please be ready near room ", "कक्ष ")}
                      {doctor.room}
                      {called
                        ? t("", " में जाएँ।")
                        : t("", " के पास तैयार रहें।")}{" "}
                      · {doctor.doctor} · {doctor.hospital}
                    </div>
                  </div>
                  <button className="outline" onClick={() => open(v)}>
                    {t("View token", "टोकन देखें")}
                  </button>
                </aside>
              );
            })}
            {directory && (
              <Directory
                key={screen + code}
                doctors={data.doctors}
                t={t}
                hospital={screen === "doctors" ? q.hospital : undefined}
                chooseHospital={toDoctors}
                chooseDoctor={(d) => {
                  selectDoctor(d.code);
                  navigate("queue");
                }}
                back={toHospitals}
              />
            )}
            {screen === "admin" && !me && (
              <AdminAuth
                data={data}
                adminKey={adminKey.current}
                run={run}
                busy={busy || offline}
              />
            )}
            {screen === "admin" && me?.admin && (
              <Administration
                data={data}
                run={run}
                adminKey={adminKey.current}
                busy={busy || offline}
              >
                <Staff
                  manage
                  adminKey={adminKey.current}
                  doctors={data.doctors}
                  key={q.code}
                  q={q}
                  busy={busy || offline}
                  run={run}
                  choose={pick}
                  goTo={selectDoctor}
                  display={() =>
                    window.open("/#display/" + q.code, "_blank", "noopener")
                  }
                />
              </Administration>
            )}
            {screen === "queue" && (
              <main className="container patient enter">
                <div className="row spread queue-path">
                  <span className="kicker">
                    {t(
                      "Patient portal · Step 3 of 3",
                      "मरीज़ पोर्टल · चरण 3 / 3",
                    )}
                  </span>
                  <button className="text" onClick={toHospitals}>
                    {t("Change hospital", "अस्पताल बदलें")}
                  </button>
                </div>
                <Banner q={q} t={t} track={!!mine} jump={focusBooking}>
                  <Alerts t={t} alerts={alerts} />
                </Banner>
                <Delay q={q} />
                <div className="pair" key={q.code}>
                  <QueueCard
                    q={q}
                    t={t}
                    mine={mine}
                    choose={pick}
                    all={() => setModal("all")}
                    offline={offline}
                    explain={() => setModal("eta")}
                  />
                  {mine ? (
                    <MyTicket
                      run={run}
                      busy={busy}
                      refresh={() => sync()}
                      visit={mine}
                      q={q}
                      t={t}
                      cancel={() => {
                        setCancelKey(mine.key);
                        setNotice("");
                        setModal("cancel");
                      }}
                      other={() => setPicked("new")}
                      soundControl={soundControl}
                    />
                  ) : (
                    <BookCard
                      smsReady={data.smsReady}
                      whatsappReady={data.whatsappReady}
                      q={{ ...q, clock: Math.max(q.clock, hourStart) }}
                      t={t}
                      busy={busy}
                      offline={offline}
                      submit={(details) =>
                        run(
                          "book",
                          details,
                          details.emergency
                            ? t(
                                "Emergency token booked · Tell reception now",
                                "आपातकालीन टोकन बुक हुआ · तुरंत रिसेप्शन को बताएँ",
                              )
                            : details.slot && details.slot !== "now"
                              ? t("Visit scheduled", "विज़िट का समय तय हुआ")
                              : t("Token booked", "टोकन बुक हो गया"),
                        )
                      }
                    >
                      {expired && <p role="status" className="danger">
                        {number(expired.number)} · {t("Token expired. Choose a new time to book again.",
                          "टोकन की समय सीमा समाप्त हो गई। फिर से बुक करने के लिए नया समय चुनें।")}
                      </p>}
                      {soundControl}
                      {data.me?.linked && data.mailReady && (
                        <label className="email-opt row">
                          <input
                            type="checkbox"
                            checked={mail}
                            onChange={(e) => setMail(e.target.checked)}
                          />
                          Email me when booked, 3 away and called
                        </label>
                      )}
                    </BookCard>
                  )}
                </div>
              </main>
            )}
            {screen === "tokens" && (
              <AllTokens
                notes={data.history || []}
                soundControl={active.length > 0 && soundControl}
                alerts={<Alerts t={t} alerts={alerts} />}
                visits={visits}
                doctors={data.doctors}
                t={t}
                open={open}
                home={toHospitals}
                clear={() => {
                  setNotice("");
                  setModal("clear-browser");
                }}
                restore={() => {
                  setModal("restore");
                  setNotice("");
                }}
                remove={async (key) => {
                  const v = visits.find((v) => v.key === key);
                  if (v?.owned) {
                    const doc = data.doctors.find((d) => d.code === v.code)!;
                    if (
                      !(await run("forget", {
                        key,
                        code: doc.code,
                        round: doc.round,
                      }))
                    )
                      return;
                  }
                  remember(keys.current.filter((k) => k !== key));
                  void sync();
                }}
              />
            )}
            {(screen === "staff" || screen === "doctor") &&
              !me &&
              data.portal === role && (
                <Auth
                  key={role}
                  data={data}
                  role={screen}
                  run={run}
                  busy={busy || offline}
                />
              )}
            {screen === "doctor" && me && q.roster && (
              <DoctorDesk key={q.code} q={q} run={run} busy={busy || offline} />
            )}
            {screen === "staff" && me && data.staff && (
              <Staff
                doctors={data.doctors}
                key={q.code}
                q={q}
                busy={busy || offline}
                run={run}
                choose={pick}
                goTo={selectDoctor}
                display={() =>
                  window.open("/#display/" + q.code, "_blank", "noopener")
                }
              />
            )}
            <footer className="container row spread">
              <span className="row">
                <ShieldCheck />
                {t(
                  "Demo clinic · Use sample details only",
                  "डेमो क्लिनिक · केवल काल्पनिक जानकारी भरें",
                )}
              </span>
              <Install />
              {refresh}
            </footer>
            {modal === "help" && (
              <Modal
                title={t("How it works", "कैसे काम करता है")}
                close={close}
              >
                <Help q={q} t={t} />
              </Modal>
            )}
            {modal === "eta" && (
              <Modal title={t("Estimated wait", "अनुमानित समय")} close={close}>
                <div className="estimate row">
                  <Clock3 />
                  {q.waiting.length + (q.served ? 1 : 0)} × {q.minutes}{" "}
                  {t("min", "मिनट")} = {minutes(q)} {t("min", "मिनट")}
                </div>
                <p>
                  {t(
                    "For a new booking we count all patients waiting and the current visit. Your personal estimate counts only those ahead of you. Actual times may vary.",
                    "नए टोकन में सभी प्रतीक्षारत मरीज़ और मौजूदा परामर्श गिने जाते हैं। आपके टोकन का समय आपसे आगे के मरीज़ों से तय होता है। वास्तविक समय बदल सकता है।",
                  )}
                </p>
              </Modal>
            )}
            {modal === "all" && (
              <Modal title={t("Upcoming tokens", "अगले टोकन")} close={close}>
                <div className="chips all">
                  {q.waiting.map((n) => (
                    <span
                      key={n}
                      className={
                        mine?.status === "waiting" && mine.number === n
                          ? "yours"
                          : ""
                      }
                    >
                      {number(n)}
                    </span>
                  ))}
                </div>
              </Modal>
            )}
            {modal === "doctor" && (
              <Modal
                title={t("Choose a doctor", "डॉक्टर चुनें")}
                close={close}
                wide
              >
                <div className="doctors">
                  {data.doctors
                    .filter(
                      (d) =>
                        role !== "patient" ||
                        (d.hospital === q.hospital && !d.hidden),
                    )
                    .map((d) => (
                      <button
                        key={d.code}
                        aria-pressed={d.code === q.code}
                        onClick={() => selectDoctor(d.code)}
                      >
                        <Portrait id={d.portrait} name={d.doctor} />
                        <span className="grow wrap">
                          <b>{d.doctor}</b>
                          <span className="muted small">
                            {role === "admin" ? d.hospital + " · " : ""}
                            {d.hidden ? "Unlisted · " : ""}
                            {d.specialty} · {t("Room", "कक्ष")} {d.room}
                          </span>
                        </span>
                        <span className="small">
                          {d.paused
                            ? t("Paused", "रुकी है")
                            : d.waiting.length +
                              t(" waiting", " प्रतीक्षा में")}
                        </span>
                        {d.code === q.code && <Check />}
                      </button>
                    ))}
                </div>
                {role === "patient" && (
                  <button className="text" onClick={toHospitals}>
                    {t("Change hospital", "अस्पताल बदलें")}
                  </button>
                )}
              </Modal>
            )}
            {modal === "clear-browser" && screen === "tokens" && (
              <Modal
                title={t("Clear this browser?", "इस ब्राउज़र से हटाएँ?")}
                close={close}
              >
                <p>
                  {t(
                    "Download any summaries and save your private tracking codes first. This browser will lose access to reports and history. Your bookings will stay in the queue.",
                    "पहले सारांश डाउनलोड करें और ट्रैकिंग कोड सेव करें। इस ब्राउज़र पर रिपोर्ट और इतिहास नहीं दिखेंगे। आपकी बुकिंग कतार में रहेगी।",
                  )}
                </p>
                <button
                  type="button"
                  className="primary full destructive"
                  disabled={busy}
                  onClick={async () => {
                    if (await run("logout")) navigate("home");
                  }}
                >
                  {t("Clear visits", "विज़िट हटाएँ")}
                </button>
              </Modal>
            )}
            {modal === "restore" && (
              <Modal
                title={t("Track a token", "टोकन ट्रैक करें")}
                close={close}
              >
                <form
                  className="form"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const key = String(new FormData(e.currentTarget).get("key"))
                      .replace(/[ -]/g, "")
                      .toLowerCase();
                    try {
                      const found = await request({
                        action: "read",
                        keys: [key, ...keys.current],
                      });
                      if (page.current !== "tokens") return;
                      const ticket = found.tickets.find((v) => v.key === key);
                      if (!ticket)
                        return toast(
                          t(
                            "No active or scheduled visit found for this code.",
                            "आज की कतार में कोड नहीं मिला।",
                          ),
                        );
                      ++generation.current;
                      pendingRead.current = false;
                      if (!ticket.owned) remember([key, ...keys.current]);
                      accept(found);
                      if (["completed", "cancelled", "expired"].includes(ticket.status))
                        close();
                      else open(ticket);
                    } catch {
                      toast("Try again when connected.");
                    }
                  }}
                >
                  <label>
                    {t("Private tracking code", "निजी ट्रैकिंग कोड")}
                    <input
                      required
                      name="key"
                      autoComplete="off"
                      placeholder={t("Paste your code", "कोड डालें")}
                    />
                  </label>
                  <button className="primary">
                    {t("Find token", "टोकन खोजें")}
                  </button>
                </form>
              </Modal>
            )}
            {modal === "cancel" &&
              mine &&
              mine.key === cancelKey &&
              ["scheduled", "waiting", "skipped"].includes(mine.status) && (
                <Modal
                  title={
                    t("Cancel token ", "टोकन रद्द करें ") +
                    number(mine.number) +
                    "?"
                  }
                  close={close}
                >
                  <p>
                    {mine.status === "scheduled"
                      ? t(
                          "This will release your preferred time slot.",
                          "आपकी बुकिंग रद्द हो जाएगी।",
                        )
                      : t(
                          "This releases your place in the queue. A new booking would put you at the end.",
                          "आपकी जगह खाली हो जाएगी। दोबारा बुक करने पर आपको सबसे अंत में जगह मिलेगी।",
                        )}
                  </p>
                  <button
                    className="primary destructive full"
                    disabled={busy}
                    onClick={async () => {
                      if (
                        await run(
                          "cancel",
                          { key: mine.key },
                          t("Token cancelled", "टोकन रद्द हुआ"),
                        )
                      )
                        setModal("");
                    }}
                  >
                    {t("Yes, cancel token", "हाँ, टोकन रद्द करें")}
                  </button>
                </Modal>
              )}
          </React.Fragment>
        ) : (
          <main className="container clinic-loading" role="status" aria-busy="true"
            aria-label={t("Loading clinic", "क्लिनिक लोड हो रहा है")}>
            <div className="loading-title" />
            {directory ? <div className="directory-grid" aria-hidden="true">
              {[1,2,3].map(i => <div className="loading-choice" key={i} />)}
            </div> : <LoadingRows label={t("Loading records", "रिकॉर्ड लोड हो रहे हैं")} />}
          </main>
        )}
        {notice && (
          <div className="toast" key={notice} role="status">
            {notice}
          </div>
        )}
      </Message.Provider>
    </BackStep.Provider>
  );
}
