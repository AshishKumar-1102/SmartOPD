import {
  lastDate,
  slots,
  startTime,
  slotLabel,
  visitLabel,
  daysAhead,
} from "../lib/schedule";
import { TicketQR } from "./Documents";
import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Copy,
  Eye,
  EyeOff,
  LockKeyhole,
  Siren,
  Ticket,
  UserRound,
  ChevronLeft,
} from "lucide-react";
import type { Summary, Visit } from "../lib/clinic";
import { Portrait } from "./Artwork";

export function useSearch(value: string) {
  const [term, setTerm] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setTerm(value.trim().toLowerCase()), 250);
    return () => window.clearTimeout(timer);
  }, [value]);
  return value.trim() ? term : "";
}

export function LoadingRows({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} aria-busy="true" className="loading-rows">
      <span /><span /><span />
    </div>
  );
}

export function PasswordField({
  label,
  ...input
}: React.InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  const id = React.useId();
  const [visible, setVisible] = useState(false);
  const action = (visible ? "Hide " : "Show ") + label.toLowerCase();
  return (
    <div className="password-field">
      <label htmlFor={id}>
        {label}
        <input
          {...input}
          id={id}
          type={visible ? "text" : "password"}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
        />
      </label>
      <button
        type="button"
        aria-label={action}
        aria-controls={id}
        title={action}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setVisible((value) => !value)}
      >
        {visible ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
      </button>
    </div>
  );
}

// A portal can give the shared Back button a more specific destination.
export const BackStep = React.createContext<React.RefObject<
  (() => void) | null
> | null>(null);
export function useBackStep(step: (() => void) | null) {
  const ref = React.useContext(BackStep);
  useEffect(() => {
    if (!step || !ref) return;
    ref.current = step;
    return () => {
      if (ref.current === step) ref.current = null;
    };
  }, [ref, step]);
}
export const Message = React.createContext("");
export type Tr = (en: string, hi: string) => string;
export function queueStatus(q: Summary, t: Tr = en => en) {
  if (q.paused) return t("Queue paused", "कतार रुकी है");
  if (q.served !== null) return t("Now serving", "अभी चल रहा है");
  return q.waiting.length
    ? t("Awaiting call", "बुलावे का इंतज़ार")
    : t("Queue empty", "कतार खाली है");
}
export type Run = (
  action: string,
  params?: Record<string, unknown>,
  message?: string,
) => Promise<boolean>;
export const number = (n: number | null) =>
  n === null ? "—" : "#" + String(n).padStart(3, "0");
export const getKey = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
export const minutes = (q: Summary, n?: number) =>
  ((q.served === null ? 0 : 1) +
    (n === undefined ? q.waiting.length : Math.max(q.waiting.indexOf(n), 0))) *
    q.minutes +
  Math.max(0, Math.ceil(((q.delayUntil || 0) - q.clock) / 60000));
export function Modal({
  title,
  close,
  children,
  wide = false,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const feedback = React.useContext(Message);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    document.body.classList.add("no-scroll");
    return () => {
      el.close();
      document.body.classList.remove("no-scroll");
    };
  }, []);
  return (
    <dialog
      aria-label={title}
      className={wide ? "wide" : ""}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="modal-body">
        <div className="row spread">
          <h2>{title}</h2>
          <button className="text modal-back" type="button" onClick={close}>
            <ChevronLeft />
            {typeof document !== "undefined" &&
            document.documentElement.lang === "hi"
              ? "वापस"
              : "Back"}
          </button>
        </div>
        {feedback && (
          <p className="feedback" role="status">
            {feedback}
          </p>
        )}
        {children}
      </div>
    </dialog>
  );
}
export function DoctorPicker({
  q,
  choose,
  t,
}: {
  q: Summary;
  choose: () => void;
  t: Tr;
}) {
  return (
    <div className="doctorrow row">
      <Portrait id={q.portrait} name={q.doctor} />
      <div className="grow wrap">
        <h2>{q.doctor}</h2>
        <div className="muted specialty">
          {q.specialty}
          <span>·</span>
          {t("Room", "कक्ष")} {q.room}
        </div>
      </div>
      <button
        className="outline switch"
        type="button"
        onClick={choose}
        aria-label={t("Change doctor", "डॉक्टर बदलें")}
      >
        <span>{t("Change doctor", "डॉक्टर बदलें")}</span>
        <ChevronDown size={16} />
      </button>
    </div>
  );
}
export type Booking = {
  name: string;
  phone: string;
  sms?: boolean;
  whatsapp?: boolean;
  age?: number;
  gender?: string;
  key: string;
  emergency: boolean;
  visitDate?: string;
  slot?: string;
};
export function Demographics({
  t,
  required,
  visit,
}: {
  t: Tr;
  required: boolean;
  visit?: Visit;
}) {
  return (
    <div className="demographics">
      <label>
        {t("Age (years)", "आयु (वर्ष)")}{" "}
        {required && <span className="required">*</span>}
        <input
          type="number"
          min={0}
          max={120}
          step={1}
          inputMode="numeric"
          name="age"
          required={required}
          placeholder={t("Age", "आयु")}
          defaultValue={visit?.age}
        />
      </label>
      <label>
        {t("Gender", "लिंग")} {required && <span className="required">*</span>}
        <select
          required={required}
          name="gender"
          defaultValue={visit?.gender || ""}
        >
          <option value="" disabled={required}>
            {t("Select gender", "लिंग चुनें")}
          </option>
          <option value="Female">{t("Female", "महिला")}</option>
          <option value="Male">{t("Male", "पुरुष")}</option>
          <option value="Other">{t("Other", "अन्य")}</option>
          <option value="Prefer not to say">
            {t("Prefer not to say", "बताना नहीं चाहते")}
          </option>
        </select>
      </label>
    </div>
  );
}
export function UrgentHelp({ t }: { t: Tr }) {
  return (
    <span className="urgent-help">
      {t("In immediate danger? ", "तुरंत सहायता चाहिए? ")}
      <a href="tel:112">{t("Call 112", "112 पर कॉल करें")}</a>
      {t(" in India. Don’t wait for a token.", "। टोकन का इंतज़ार न करें।")}
    </span>
  );
}
export function BookingForm({
  walk = false,
  smsReady = false,
  whatsappReady = false,
  queue,
  busy,
  disabled,
  t,
  submit,
}: {
  walk?: boolean;
  smsReady?: boolean;
  whatsappReady?: boolean;
  queue?: Summary;
  busy: boolean;
  disabled: boolean;
  t: Tr;
  submit: (details: Booking) => Promise<boolean>;
}) {
  const [name, setName] = useState(""),
    [phone, setPhone] = useState(""),
    [error, setError] = useState("");
  const [selectedDay, setDay] = useState<string>();
  const day = selectedDay ?? queue?.date ?? "";
  const [slot, setSlot] = useState("now");
  const validDay = !!queue && day >= queue.date && day <= lastDate(queue.date);
  const available = queue && validDay
    ? slots.filter(
        (s) =>
          startTime(day, s) > queue.clock &&
          !queue.fullSlots.includes(day + " " + s),
      )
    : [];
  const validSlot = validDay &&
    (slot === "now" ? day === queue?.date : available.includes(slot));
  const [urgent, setUrgent] = useState<Booking>();
  const id = useRef("");
  const fingerprint = useRef("");
  const send = async (details: Booking) => {
    if (await submit(details)) {
      setName("");
      setPhone("");
      id.current = "";
      fingerprint.current = "";
      setUrgent(undefined);
    }
  };
  return (
    <>
      <form
        className="form booking-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          if (!/\p{L}/u.test(name) || /[<>]/.test(name))
            return setError(
              t("Enter a patient name.", "मरीज़ का नाम दर्ज करें।"),
            );
          const digits = phone.trim().replace(/[ -]/g, "").replace(/^\+91/, "");
          if ((!walk || digits) && !/^[6-9]\d{9}$/.test(digits))
            return setError(
              t(
                "Enter a valid 10-digit Indian mobile number.",
                "सही 10 अंकों का मोबाइल नंबर दर्ज करें।",
              ),
            );
          const form = new FormData(e.currentTarget);
          const age = form.get("age");
          const emergency =
            !walk &&
            (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") ===
              "emergency";
          if (emergency) {
            // An incomplete date must never block an immediate request.
            for (const key of ["name", "phone", "age", "gender"]) {
              const field = e.currentTarget.elements.namedItem(key);
              if (
                (field instanceof HTMLInputElement ||
                  field instanceof HTMLSelectElement) &&
                !field.reportValidity()
              )
                return;
            }
          }
          if (!emergency && queue && (!day || !validSlot))
            return setError(
              t(
                "Choose an available date and time slot.",
                "उपलब्ध तारीख और समय चुनें।",
              ),
            );
          const info = {
            ...(queue && !emergency ? { visitDate: day, slot } : {}),
            ...(!walk && smsReady && { sms: form.has("sms") }),
            ...(!walk && whatsappReady && { whatsapp: form.has("whatsapp") }),
            name: name.trim(),
            phone: digits,
            age: age ? Number(age) : undefined,
            gender: String(form.get("gender") || "") || undefined,
            emergency,
          };
          const input = JSON.stringify(info);
          if (fingerprint.current !== input) {
            id.current = getKey();
            fingerprint.current = input;
          }
          const details = { ...info, key: id.current };
          if (emergency) setUrgent(details);
          else await send(details);
        }}
      >
        <label>
          {t("Patient name", "मरीज़ का नाम")}{" "}
          <span className="required">*</span>
          <span className="field">
            <UserRound size={19} />
            <input
              name="name"
              autoComplete={walk ? "off" : "name"}
              maxLength={60}
              required
              placeholder={t("Enter full name", "पूरा नाम लिखें")}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </span>
        </label>
        <label>
          {t("Mobile number", "मोबाइल नंबर")}{" "}
          {walk ? (
            <span className="muted optional">(optional)</span>
          ) : (
            <span className="required">*</span>
          )}
          <span className="field">
            <span className="prefix">
              <i className="flag" />
              +91
            </span>
            <input
              type="tel"
              name="phone"
              required={!walk}
              maxLength={16}
              inputMode="tel"
              value={phone}
              autoComplete={walk ? "off" : "tel-national"}
              onChange={(e) => setPhone(e.target.value)}
              placeholder={t("10-digit number", "10 अंकों का मोबाइल नंबर")}
            />
          </span>
        </label>
        {!walk && smsReady && (
          <label className="phone-opt">
            <input type="checkbox" name="sms" key={phone} />
            {t(
              "Send SMS to my number above when I book and when 2 or 3 patients are ahead. Up to 2 messages.",
              "बुकिंग होने पर और मुझसे आगे 2 या 3 मरीज़ रह जाने पर मेरे इस नंबर पर SMS भेजें। अधिकतम 2 संदेश।",
            )}
          </label>
        )}
        {!walk && whatsappReady && (
          <label className="phone-opt">
            <input type="checkbox" name="whatsapp" key={phone} />
            {t(
              "This is my WhatsApp number. Send me one SmartOPD message when 2 patients are ahead.",
              "यह मेरा WhatsApp नंबर है। 2 मरीज़ आगे होने पर मुझे SmartOPD से एक संदेश भेजें।",
            )}
          </label>
        )}
        <Demographics t={t} required={!walk} />
        {queue && (
          <div className="booking-schedule">
            <div className="window-fields">
              <label>
                {t("Visit date", "विज़िट की तारीख")}
                <input
                  type="date"
                  name="visitDate"
                  required
                  min={queue.date}
                  max={lastDate(queue.date)}
                  value={day}
                  onChange={(e) => {
                    const next = e.target.value;
                    setDay(next === queue.date ? undefined : next);
                    setSlot(next === queue.date ? "now" : "");
                    setError("");
                  }}
                />
              </label>
              <label>
                {t("Preferred time slot", "पसंदीदा समय")}
                <select
                  name="slot"
                  required
                  value={validSlot ? slot : ""}
                  onChange={(e) => {
                    // Keep an explicitly chosen slot on its original date across midnight.
                    setDay(e.target.value === "now" ? undefined : day);
                    setSlot(e.target.value);
                    setError("");
                  }}
                >
                  <option value="" disabled>
                    {t("Select time", "समय चुनें")}
                  </option>
                  {day === queue.date && (
                    <option value="now">{t("Join now", "अभी जुड़ें")}</option>
                  )}
                  {slots.map((s) => (
                    <option key={s} value={s} disabled={!available.includes(s)}>
                      {slotLabel(s)}
                      {startTime(day, s) <= queue.clock
                        ? t(" · Closed", " · बंद")
                        : queue.fullSlots.includes(day + " " + s)
                          ? t(" · Full", " · भरा है")
                          : ""}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <small className="slot-note" aria-live="polite">
              {slot && !validSlot
                ? t(
                    "This time is no longer available. Choose another slot.",
                    "यह समय अब उपलब्ध नहीं है। दूसरा समय चुनें।",
                  )
                : validDay && day !== queue.date && !available.length
                ? t(
                    "No slots left for this date. Choose another day.",
                    "इस दिन के लिए समय उपलब्ध नहीं है। दूसरी तारीख चुनें।",
                  )
                : slot === "now" && day === queue.date
                  ? t(
                      "Join now or plan a visit up to " +
                        daysAhead +
                        " days ahead. All times are IST.",
                      "अभी जुड़ें या अगले " +
                        daysAhead +
                        " दिनों के लिए समय चुनें। सभी समय भारतीय मानक समय में हैं।",
                    )
                  : t(
                      "Your token joins the queue at the start of the slot and expires at the end if unused. All times are IST.",
                      "टोकन चुने हुए समय की शुरुआत में कतार में जुड़ेगा और उपयोग न होने पर अंत में समाप्त हो जाएगा। सभी समय IST में हैं।",
                    )}
            </small>
          </div>
        )}
        {error && (
          <small className="error" role="alert">
            {error}
          </small>
        )}
        <button
          type="submit"
          value="regular"
          className="primary full"
          disabled={disabled || busy || (!!queue && !validSlot)}
        >
          <Ticket size={21} />
          {busy
            ? t("Please wait…", "कृपया प्रतीक्षा करें…")
            : walk
              ? "Add walk-in"
              : t("Book token", "टोकन बुक करें")}
        </button>
        {!walk && (
          <>
            <div className="emergency-block">
              <button
                className="emergency-button full"
                type="submit"
                value="emergency"
                formNoValidate
                disabled={busy || disabled}
              >
                <Siren size={20} />
                {t("Book emergency token", "आपातकालीन टोकन बुक करें")}
              </button>
              <UrgentHelp t={t} />
            </div>
            <div className="privacy row">
              <LockKeyhole size={15} />
              {t(
                "Use a private browser. Visits are saved here.",
                "निजी ब्राउज़र इस्तेमाल करें। आपके टोकन यहाँ सेव होंगे।",
              )}
            </div>
          </>
        )}
      </form>
      {urgent && (
        <Modal
          title={t("Book emergency token?", "आपातकालीन टोकन बुक करें?")}
          close={() => {
            if (!busy) setUrgent(undefined);
          }}
        >
          <p className="wrap">
            <b>{urgent.name}</b>
          </p>
          {(slot !== "now" || day !== queue?.date) && (
            <p className="danger">
              {t(
                "Emergency tokens join today’s queue immediately, regardless of your selected date and time.",
                "आपातकालीन टोकन चुनी तारीख और समय की जगह आज की कतार में तुरंत जुड़ेगा।",
              )}
            </p>
          )}
          <p>
            {t(
              "This requests priority in the clinic queue. Tell reception immediately. This demo cannot dispatch an ambulance.",
              "क्लिनिक में प्राथमिकता का अनुरोध जाएगा। तुरंत रिसेप्शन को बताएँ। यह डेमो एम्बुलेंस नहीं भेज सकता।",
            )}
          </p>
          <UrgentHelp t={t} />
          <div className="confirm-urgent">
            <button
              type="button"
              className="primary destructive full"
              disabled={busy || disabled}
              onClick={() => send(urgent)}
            >
              {t("Confirm emergency", "आपातकाल की पुष्टि करें")}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
export function Receipt({
  visit,
  q,
  t,
}: {
  visit: Pick<Visit, "key" | "name" | "number" | "visitDate" | "slot">;
  q: Summary;
  t: Tr;
}) {
  const [copied, setCopied] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="receipt">
      <TicketQR v={visit} q={q} />
      <div className="print-only">
        <h2>{q.hospital}</h2>
        {q.doctor} · {t("Room", "कक्ष")} {q.room} ·{" "}
        {visitLabel(visit.visitDate || q.date, visit.slot)}
        <h1>
          {number(visit.number)} · {visit.name}
        </h1>
      </div>
      <div className="small">
        {t("Private tracking code", "निजी ट्रैकिंग कोड")}
      </div>
      <div className="row">
        <input
          ref={input}
          aria-label="Tracking code"
          readOnly
          value={visit.key}
          onFocus={(e) => e.target.select()}
        />
        <button
          className="icon"
          title={t("Copy code", "कोड कॉपी करें")}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(visit.key);
              setCopied(true);
              setTimeout(() => setCopied(false), 2200);
            } catch {
              input.current?.select();
              if (document.execCommand("copy")) setCopied(true);
            }
          }}
        >
          {copied ? <Check /> : <Copy />}
        </button>
      </div>
    </div>
  );
}

export function ScheduledVisits({
  q,
  run,
  busy,
}: {
  q: Summary;
  run?: Run;
  busy: boolean;
}) {
  const [selected, setSelected] = useState("");
  const visits = q.upcoming || [];
  const target = visits.find((v) => v.key === selected);
  if (!visits.length) return null;
  return (
    <details className="card planned-list">
      <summary>Scheduled visits ({visits.length})</summary>
      <p className="muted small">
        Tokens join the live queue at the start of their slot and expire at the end if unused.
      </p>
      {visits.map((v) => (
        <div key={v.visitDate + "-" + v.number} className="row visit">
          <b>{number(v.number)}</b>
          <div className="grow wrap">
            <strong>{v.name}</strong>
            <div>{visitLabel(v.visitDate!, v.slot)}</div>
            {v.phone && <small className="muted">{v.phone}</small>}
          </div>
          {run && v.key && (
            <button
              type="button"
              className="text danger"
              disabled={busy}
              onClick={() => setSelected(v.key!)}
            >
              Cancel
            </button>
          )}
        </div>
      ))}
      {target && run && (
        <Modal title="Cancel scheduled visit?" close={() => setSelected("")}>
          <p>
            {target.name} · {visitLabel(target.visitDate!, target.slot)}
          </p>
          <button
            type="button"
            className="primary destructive full"
            disabled={busy}
            onClick={async () => {
              if (
                await run(
                  "cancel",
                  { key: target.key },
                  "Scheduled visit cancelled",
                )
              )
                setSelected("");
            }}
          >
            Confirm cancellation
          </button>
        </Modal>
      )}
    </details>
  );
}
