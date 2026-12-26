import { visitLabel } from "../lib/schedule";
import { History, PatientCare } from "./Care";
import { Documents, feePage } from "./Documents";
import type { Note } from "../lib/clinic";
import type { Run } from "./controls";
import React, { useState } from "react";
import {
  BellRing,
  Check,
  Clock3,
  Info,
  ListOrdered,
  Ticket as TicketIcon,
  UsersRound,
} from "lucide-react";
import { ClinicDrawing } from "./Artwork";
import { turn } from "../lib/turn";
import {
  BookingForm,
  type Booking,
  DoctorPicker,
  minutes,
  number,
  Receipt,
  type Tr,
} from "./controls";
import type { Summary, Ticket } from "../lib/clinic";

export function Banner({
  q,
  t,
  jump,
  track,
  children,
}: {
  q: Summary;
  t: Tr;
  jump: () => void;
  track: boolean;
  children: React.ReactNode;
}) {
  const date = new Date(q.date + "T12:00:00+05:30").toLocaleDateString(
    t("en-GB", "hi-IN"),
    {
      timeZone: "Asia/Kolkata",
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    },
  );
  return (
    <section className="banner">
      <div className="hero-copy">
        <div className="row date">
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
          >
            <rect x="3" y="5" width="18" height="16" rx="3" />
            <path d="M7 3v4m10-4v4M3 10h18M8 14h.5m3.5 0h.5m3.5 0h.5M8 17h.5m3.5 0h.5" />
          </svg>
          {t("Today", "आज")} · {date}
        </div>
        <h1>{q.hospital}</h1>
      </div>
      <div className="row banner-actions">
        {children}
        <button className="jump primary" onClick={jump}>
          <TicketIcon />
          {track
            ? t("Your token", "आपका टोकन")
            : t("Get your token", "अपना टोकन लें")}
        </button>
      </div>
    </section>
  );
}
export function QueueCard({
  q,
  t,
  mine,
  choose,
  all,
  offline,
  explain,
}: {
  q: Summary;
  t: Tr;
  mine?: Ticket;
  choose: () => void;
  all: () => void;
  offline: boolean;
  explain: () => void;
}) {
  return (
    <section className="card queue-card">
      <DoctorPicker q={q} choose={choose} t={t} />
      <div className="board">
        <ClinicDrawing />
        <div className="now">
          <div className="row live-line">
            {t("Now serving", "अभी चल रहा है")}
            <span className={"live " + (q.paused || offline ? "paused" : "")}>
              <i />
              {offline
                ? t("Offline", "ऑफ़लाइन")
                : q.paused
                  ? t("Paused", "रुकी है")
                  : t("Live", "लाइव")}
            </span>
          </div>
          <div className="big-number" key={q.served} aria-live="polite">
            {q.served ? (
              <>
                <span>#</span>
                {number(q.served).slice(1)}
              </>
            ) : (
              "—"
            )}
          </div>
        </div>
        <div className="stats">
          <div className="row">
            <UsersRound />
            <div>
              <div className="stat-title">
                {t("Patients waiting", "प्रतीक्षारत मरीज़")}
              </div>
              <strong key={q.waiting.length}>{q.waiting.length}</strong>
            </div>
          </div>
          <div className="row">
            <Clock3 />
            <div>
              <div className="stat-title">
                {mine
                  ? t("New booking", "नई बुकिंग")
                  : t("Est. wait time", "अनुमानित समय")}
                <button
                  className="info"
                  aria-label={t(
                    "How wait time is calculated",
                    "समय का अनुमान कैसे लगा",
                  )}
                  onClick={explain}
                >
                  <Info />
                </button>
              </div>
              <strong>
                {q.paused ? (
                  "—"
                ) : (
                  <>
                    {minutes(q)} <span>{t("min", "मिनट")}</span>
                  </>
                )}
              </strong>
            </div>
          </div>
        </div>
      </div>
      <div className="upcoming">
        <div className="row spread">
          <h3>{t("Upcoming tokens", "अगले टोकन")}</h3>
          {q.waiting.length > 4 && (
            <button className="text" onClick={all}>
              {t("View all", "सभी देखें")} ({q.waiting.length})
            </button>
          )}
        </div>
        <div className="row chips">
          {q.waiting.slice(0, 4).map((n) => (
            <span
              className={
                mine?.status === "waiting" && mine.number === n ? "yours" : ""
              }
              key={n}
            >
              {number(n)}
            </span>
          ))}
          {!q.waiting.length && (
            <p className="muted">
              {t("No patients waiting.", "कोई मरीज़ प्रतीक्षा में नहीं है।")}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
export function BookCard({
  children,
  smsReady,
  whatsappReady,
  q,
  t,
  busy,
  submit,
  offline,
}: {
  q: Summary;
  t: Tr;
  busy: boolean;
  submit: (details: Booking) => Promise<boolean>;
  offline: boolean;
  children?: React.ReactNode;
  smsReady?: boolean;
  whatsappReady?: boolean;
}) {
  return (
    <section id="ticket" className="card book-card">
      <div className="row get-title">
        <span className="soft-icon">
          <TicketIcon size={25} />
        </span>
        <h2>{t("Get your token", "अपना टोकन लें")}</h2>
      </div>
      <p className="muted">
        {q.hidden
          ? t(
              "This doctor is no longer accepting new bookings.",
              "इस डॉक्टर की नई बुकिंग बंद है।",
            )
          : q.paused
            ? t(
                "Booking is paused. Check back when the clinic resumes.",
                "बुकिंग रुकी हुई है। कुछ समय बाद फिर देखें।",
              )
            : t(
                "Join now or choose a date and time. Use sample details.",
                "अभी जुड़ें या तारीख और समय चुनें। काल्पनिक जानकारी भरें।",
              )}
      </p>
      {children}
      <BookingForm
        queue={q}
        smsReady={smsReady}
        whatsappReady={whatsappReady}
        key={q.code}
        busy={busy}
        t={t}
        submit={submit}
        disabled={offline || q.paused || !!q.hidden}
      />
    </section>
  );
}
export function stateLabel(q: Summary, visit: Ticket, t: Tr) {
  if (visit.status === "scheduled") return t("Scheduled", "समय तय है");
  if (visit.status === "service")
    return (visit.serviceCalled ? "Proceed to " : "Waiting · ") + visit.stage;
  if (visit.status === "missed") return t("Missed call", "बारी छूट गई");
  const moment = turn(q, visit);
  if (moment === "two") return t("2 patients ahead", "2 मरीज़ आगे हैं");
  if (moment === "three")
    return t("3 patients ahead", "3 मरीज़ आगे हैं");
  if (visit.status === "called")
    return visit.responded
      ? t("Arrival confirmed", "उपस्थिति दर्ज हुई")
      : visit.recalls
        ? "Recall " + visit.recalls + " of 2"
        : t("Your turn now", "अब आपकी बारी है");
  if (visit.status === "completed")
    return t("Visit completed", "परामर्श पूरा हुआ");
  if (visit.status === "cancelled")
    return t("Token cancelled", "टोकन रद्द हुआ");
  if (visit.status === "skipped") return t("Token skipped", "टोकन छूट गया");
  if (moment === "next") return t("You’re next", "अगली बारी आपकी है");
  if (q.paused) return t("Queue paused", "कतार रुकी हुई है");
  return q.waiting.indexOf(visit.number) < q.threshold
    ? t("Get ready", "तैयार रहें")
    : t("In queue", "कतार में हैं");
}
export function MyTicket({
  run,
  busy,
  refresh,
  visit,
  q,
  t,
  cancel,
  other,
  soundControl,
}: {
  visit: Ticket;
  run: Run;
  busy: boolean;
  refresh: () => void;
  q: Summary;
  t: Tr;
  cancel: () => void;
  other: () => void;
  soundControl: React.ReactNode;
}) {
  const called = visit.status === "called",
    skipped = visit.status === "skipped" || visit.status === "missed";
  const ahead = q.waiting.indexOf(visit.number) + (q.served ? 1 : 0);
  return (
    <section id="ticket" className="card track enter">
      <div className="row spread">
        <h2>{t("Your token", "आपका टोकन")}</h2>
        <button className="text" onClick={other}>
          {t("Book another", "एक और बुक करें")}
        </button>
      </div>
      <div className="row spread token-head">
        <h1>{number(visit.number)}</h1>
        <b className="row status" role="status">
          {called ? <BellRing size={17} /> : <Check size={17} />}
          {stateLabel(q, visit, t)}
        </b>
      </div>
      <b className="wrap">{visit.name}</b>
      {visit.visitDate && (
        <div className="slot-confirm">
          <strong>
            {visitLabel(visit.visitDate, visit.slot, t("en", "hi") === "hi")}
          </strong>
          {visit.status === "scheduled" && (
            <p>
              {t(
                "Your token will join the queue at the start of this slot. This is your preferred window. The exact consultation time can change.",
                "इस समय आपका टोकन कतार में जुड़ेगा। डॉक्टर से मिलने का समय बदल सकता है।",
              )}
            </p>
          )}
        </div>
      )}
      {visit.status !== "scheduled" &&
        !(visit.emergencyRequested && visit.status === "waiting") && (
          <p className="muted" aria-live="polite">
            {visit.status === "service"
              ? visit.serviceCalled
                ? "Your service desk has called your token."
                : String(visit.aheadAtDesk || 0) +
                  " ahead · Keep your current token."
              : called && visit.responded
                ? "Your arrival has been confirmed."
                : called
                  ? t("Please go to room ", "कृपया कक्ष ") +
                    q.room +
                    t(" now.", " में जाएँ।")
                  : skipped
                    ? t(
                        "Ask reception to put you back in the queue.",
                        "कतार में दोबारा जुड़ने के लिए रिसेप्शन से संपर्क करें।",
                      )
                    : q.paused
                      ? t(
                          "Updates will resume when the queue reopens.",
                          "कतार शुरू होने पर अपडेट फिर मिलेंगे।",
                        )
                      : ahead +
                        t(" ahead · About ", " लोग आगे · लगभग ") +
                        minutes(q, visit.number) +
                        t(" min left", " मिनट बाकी")}
          </p>
        )}
      {soundControl}
      <PatientCare
        key={visit.key}
        v={visit}
        q={q}
        t={t}
        run={run}
        busy={busy}
        refresh={refresh}
      />
      <Receipt visit={visit} q={q} t={t} />
      <div className="row spread actions">
        {["waiting", "skipped", "scheduled"].includes(visit.status) && (
          <button className="text danger" onClick={cancel}>
            {t("Cancel token", "टोकन रद्द करें")}
          </button>
        )}
      </div>
    </section>
  );
}
export function AllTokens({
  notes,
  alerts,
  soundControl,
  visits,
  doctors,
  t,
  open,
  restore,
  clear,
  home,
  remove,
}: {
  visits: Ticket[];
  notes: Note[];
  alerts: React.ReactNode;
  soundControl: React.ReactNode;
  doctors: Summary[];
  t: Tr;
  open: (v: Ticket, reports?: boolean) => void;
  restore: () => void;
  clear: () => void;
  home: () => void;
  remove: (key: string) => void;
}) {
  return (
    <main className="container tokens enter">
      <div className="row spread stack-sm">
        <h1>{t("My tokens", "मेरे टोकन")}</h1>
        <div className="row actions">
          {alerts}
          <button className="outline" onClick={restore}>
            <TicketIcon />
            {t("Use tracking code", "ट्रैकिंग कोड डालें")}
          </button>
        </div>
      </div>
      <p className="muted">
        {t(
          "Current and scheduled visits on this browser. Save your private tracking code to follow the queue elsewhere.",
          "इस ब्राउज़र पर मौजूदा और आगामी टोकन। दूसरे डिवाइस पर देखने के लिए निजी कोड सेव करें।",
        )}
      </p>
      {soundControl}
      {!visits.length && (
        <div className="card blank">
          <ListOrdered size={38} />
          <h2>{t("No saved tokens", "कोई टोकन नहीं है")}</h2>
          <button className="primary" onClick={home}>
            {t("Choose a hospital", "लाइव कतार देखें")}
          </button>
        </div>
      )}
      {visits.map((v) => {
        const q = doctors.find((q) => q.code === v.code)!;
        return (
          <article className="card row history" key={v.key}>
            <b className="token-id">{number(v.number)}</b>
            <div className="grow wrap">
              <h3>{v.name}</h3>
              <p className="muted">
                {q.hospital} · {q.doctor} · {t("Room", "कक्ष")} {q.room}
              </p>
              <div className="visit-when">
                {visitLabel(
                  v.visitDate || q.date,
                  v.slot,
                  t("en", "hi") === "hi",
                )}
              </div>
              <b className="small">{stateLabel(q, v, t)}</b>
              {v.owned && ["scheduled", "waiting", "called"].includes(v.status) && (
                <div>
                  <button className="text" onClick={() => open(v, true)}>
                    {t("Medical reports", "मेडिकल रिपोर्ट")} · {v.files?.length || 0}/3
                  </button>
                </div>
              )}
              {v.fee && <Documents doc={feePage(v.fee, q, v.name, v.number)} />}
            </div>
            {v.status === "completed" || v.status === "cancelled" ? (
              <button className="text" onClick={() => remove(v.key)}>
                {t("Forget", "हटाएँ")}
              </button>
            ) : (
              <button className="outline" onClick={() => open(v)}>
                {t("Track", "ट्रैक करें")}
              </button>
            )}
          </article>
        );
      })}
      <History notes={notes} />
      {(visits.length > 0 || notes.length > 0) && (
        <button className="outline clear-browser" onClick={clear}>
          {t("Clear visits from this browser", "इस ब्राउज़र से विज़िट हटाएँ")}
        </button>
      )}
    </main>
  );
}
export function Help({ q, t }: { q: Summary; t: Tr }) {
  const [open, setOpen] = useState(0);
  const tips = [
    [
      t("How do I join the queue?", "कतार में कैसे जुड़ें?"),
      t(
        "Choose a doctor and enter a name, mobile number, age and gender. Join now or select a date and time slot. Your token enters the queue when that slot starts, in India time. Use sample details in this demo.",
        "डॉक्टर चुनें और नाम, मोबाइल नंबर, आयु और लिंग दर्ज करें। अभी जुड़ें या तारीख और समय चुनें। तय समय पर टोकन कतार में जुड़ेगा। डेमो में काल्पनिक जानकारी भरें।",
      ),
    ],
    [
      t("How is the wait estimated?", "समय का अनुमान कैसे लगाते हैं?"),
      t(
        "The board estimates the wait for a new booking. Each person waiting and the current consultation count as one full visit. Your token counts only the people ahead of you. For this doctor we allow ",
        "बोर्ड पर नए टोकन का अनुमान है। आपकी पर्ची में आपसे आगे के मरीज़ और मौजूदा परामर्श गिने जाते हैं। इस डॉक्टर के लिए प्रति मरीज़ ",
      ) +
        q.minutes +
        t(
          " minutes per visit. Actual times can vary.",
          " मिनट का अनुमान है। समय बदल सकता है।",
        ),
    ],
    [
      t("How will I know it’s my turn?", "बारी आने पर कैसे पता चलेगा?"),
      t(
        "We alert you with 3 and 2 patients ahead, when you’re next and when called. The count includes the current visit. The “Get ready” label applies to the next ",
        "3 और 2 मरीज़ आगे होने पर, अगली बारी आने पर और बुलाए जाने पर अलर्ट मिलेंगे। अभी चल रहा परामर्श भी गिना जाता है। जब आप अगले ",
      ) +
        q.threshold +
        t(
          " patients. Turn on Queue sound for a high tone at 2 ahead. Allow notifications and check for “Lock screen alerts on”. Your phone chooses the sound when locked. On iPhone, first add SmartOPD to your Home Screen and open it there.",
          " मरीज़ों में होंगे तो “तैयार रहें” दिखेगा। 2 मरीज़ आगे होने पर बीप के लिए कतार की ध्वनि चालू करें। सूचनाओं की अनुमति दें और “लॉक स्क्रीन अलर्ट चालू” देखें। फ़ोन लॉक होने पर उसकी सूचना ध्वनि बजेगी। iPhone पर पहले ऐप को होम स्क्रीन में जोड़कर वहाँ से खोलें।",
        ),
    ],
    [
      t("How do I send my reports?", "रिपोर्ट कैसे भेजें?"),
      t(
        "After booking, choose Medical reports on the token and tap Upload report. You can also find it in My tokens on the booking device. Your doctor can review the files before the visit. This demo accepts up to 3 sample PDFs or images, 4 MB each. Never use real medical records here.",
        "बुकिंग के बाद टोकन पर मेडिकल रिपोर्ट में रिपोर्ट भेजें चुनें। बुकिंग वाले डिवाइस पर मेरे टोकन से भी रिपोर्ट भेज सकते हैं। डॉक्टर आने से पहले रिपोर्ट देख सकते हैं। केवल 3 नमूना PDF या तस्वीरें भेजें, हर फ़ाइल 4 MB तक। असली मेडिकल रिकॉर्ड न भेजें।",
      ),
    ],
    [
      t(
        "Can I track a walk-in or switch devices?",
        "दूसरे डिवाइस पर कैसे देखें?",
      ),
      t(
        "Copy the private code from your ticket or get it from reception. In My tokens, choose Use tracking code. Anyone with the code can see the visit and cancel a waiting token.",
        "टोकन का निजी कोड कॉपी करें या रिसेप्शन से लें। मेरे टोकन में ट्रैकिंग कोड डालें। कोड रखने वाला व्यक्ति टोकन देख या रद्द कर सकता है।",
      ),
    ],
    [
      t("What if I miss my turn?", "अगर मेरी बारी छूट जाए?"),
      t(
        "Contact reception to rejoin at the end of the line. If you no longer need your visit, cancel your waiting token from My tokens. Live queues restart at midnight, India time. Scheduled visits remain booked for their selected date.",
        "फिर जुड़ने के लिए रिसेप्शन से संपर्क करें। ज़रूरत न होने पर टोकन रद्द करें। कतार हर दिन भारतीय समयानुसार आधी रात को फिर शुरू होती है।",
      ),
    ],
  ];
  return (
    <div className="faq">
      {tips.map(([title, copy], i) => (
        <div key={title}>
          <button
            aria-expanded={open === i}
            className="spread"
            onClick={() => setOpen(open === i ? -1 : i)}
          >
            {title}
            <span>{open === i ? "−" : "+"}</span>
          </button>
          {open === i && <p className="muted enter">{copy}</p>}
        </div>
      ))}
    </div>
  );
}
