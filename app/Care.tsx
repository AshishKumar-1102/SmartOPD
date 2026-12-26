import React, { useState } from "react";
import {
  FileText,
  FileUp,
  Clock3,
  Flag,
  Check,
  Stethoscope,
  ReceiptText,
  ArrowDownToLine,
} from "lucide-react";
import type {
  Note,
  Visit,
  Ticket,
  Summary,
  Roster,
  Report,
  PendingVisit,
} from "../lib/clinic";
import { visitLabel } from "../lib/schedule";
import { Demographics, Modal, number, type Run, type Tr } from "./controls";
import { Documents, feePage, summaryPage } from "./Documents";

export const services = ["Blood Test", "ECG", "X-Ray", "Pharmacy"];
type Desk = { q: Summary; run: Run; busy: boolean };
export function Delay({ q }: { q: Summary }) {
  const left = Math.ceil(((q.delayUntil || 0) - Date.now()) / 60000);
  return left > 0 ? (
    <div className="delay row" role="status">
      <Clock3 />
      {q.delay} · {left} min remaining
    </div>
  ) : null;
}
export function Timing({ q, run, busy }: Desk) {
  const [open, set] = useState(false);
  const on = (q.delayUntil || 0) > Date.now();
  return (
    <div className="timing row actions">
      {([15, 20] as const).map((n) => {
        const active =
          on && q.delay === (n === 15 ? "Stepped out" : "Running behind");
        return (
          <button
            key={n}
            className="outline"
            disabled={busy}
            aria-pressed={active}
            onClick={() =>
              run(
                "delay",
                { delay: active ? 0 : n },
                active ? "Delay cleared" : "Waiting times updated",
              )
            }
          >
            {n === 15 ? "Stepped out · 15 min" : "Running behind · 20 min"}
          </button>
        );
      })}
      <button className="text" onClick={() => set(true)}>
        <Clock3 />
        Recall every {q.recallMinutes || 2} min
      </button>
      {open && (
        <Modal title="No-show timer" close={() => set(false)}>
          <form
            className="form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                await run("timer", {
                  minutes: Number(new FormData(e.currentTarget).get("minutes")),
                })
              )
                set(false);
            }}
          >
            <p>
              Unanswered calls get two reminders, then move to Missed after one
              more interval. Confirm arrival to stop the timer. Pausing the
              queue suspends recalls.
            </p>
            <label>
              Minutes between calls
              <input
                type="number"
                required
                min="1"
                max="30"
                name="minutes"
                defaultValue={q.recallMinutes || 2}
              />
            </label>
            <button className="primary" disabled={busy}>
              Save interval
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}
export function Attendance({
  v,
  run,
  busy,
}: {
  v: Visit | Roster;
  run: Run;
  busy: boolean;
}) {
  return (
    <div className="attendance">
      {v.responded ? (
        <span className="row">
          <Check />
          Arrival confirmed
        </span>
      ) : (
        <>
          <div className="row actions">
            <button
              className="outline"
              disabled={busy}
              onClick={() =>
                run("respond", {
                  number: v.number,
                  key: "key" in v ? v.key : undefined,
                })
              }
            >
              Confirm arrival
            </button>
            <button
              className="outline"
              disabled={busy || (v.recalls || 0) >= 2}
              onClick={() => run("recall")}
            >
              Recall · {v.recalls || 0}/2
            </button>
          </div>
          {v.deadline && (
            <small>
              {v.recalls === 2 ? "Mark missed" : "Next recall"} at{" "}
              {new Date(v.deadline).toLocaleTimeString("en-IN", {
                timeZone: "Asia/Kolkata",
                hour: "2-digit",
                minute: "2-digit",
              })}{" "}
              IST unless confirmed
            </small>
          )}
        </>
      )}
    </div>
  );
}
export function Markers({ v }: { v: Visit | Roster }) {
  return (
    <div className="markers">
      {v.priority && (
        <b className={v.priority === "Emergency" ? "urgent" : ""}>
          {v.emergencyRequested ? "Emergency requested" : v.priority}
        </b>
      )}
      {v.age !== undefined && <b>{v.age} yr</b>}
      {v.gender && <b>{v.gender}</b>}
      {v.checked && <b>Checked in</b>}
      {v.snoozed && <b>Held once</b>}
      {v.stage && <b>{v.stage}</b>}
      {"fee" in v && v.fee && (
        <b>
          {v.fee.method} · ₹{v.fee.amount}
        </b>
      )}
    </div>
  );
}
export function Priority({
  v,
  run,
  busy,
}: {
  v: Visit | Roster;
  run: Run;
  busy: boolean;
}) {
  if (v.status !== "waiting") return null;
  return (
    <label className="field-line">
      <span className="row">
        <Flag />
        Priority
      </span>
      <select
        disabled={busy}
        value={v.emergencyRequested ? "requested" : v.priority || ""}
        onChange={(e) =>
          run(
            "priority",
            {
              key: "key" in v ? v.key : undefined,
              number: v.number,
              reason: e.target.value,
            },
            "Queue order updated",
          )
        }
      >
        {v.emergencyRequested && (
          <option value="requested" disabled>
            Emergency requested
          </option>
        )}
        <option value="">Regular</option>
        <option>Emergency</option>
        <option>Senior citizen</option>
        <option>Pregnancy</option>
      </select>
    </label>
  );
}
export function FeeEditor({ q, v, run, busy }: Desk & { v: Visit }) {
  return (
    <section className="care-detail">
      <h3 className="row">
        <ReceiptText />
        Consultation fee
      </h3>
      <form
        key={v.fee?.time || 0}
        className="form"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          await run(
            "payment",
            {
              key: v.key,
              amount: Number(f.get("amount")),
              method: f.get("method"),
            },
            "Fee record saved",
          );
        }}
      >
        <div className="twins">
          <label>
            Amount (₹)
            <input
              type="number"
              min="0"
              max="100000"
              name="amount"
              required
              defaultValue={v.fee?.amount}
              placeholder="0"
            />
          </label>
          <label>
            Payment
            <select name="method" defaultValue={v.fee?.method || "Pending"}>
              <option>Pending</option>
              <option>Cash</option>
              <option>UPI</option>
            </select>
          </label>
        </div>
        <button className="outline" disabled={busy}>
          Save payment status
        </button>
      </form>
      {v.fee && (
        <div className="row spread stack-sm">
          <span>
            ₹{v.fee.amount} ·{" "}
            {v.fee.method === "Pending" ? "Pending" : "Paid by " + v.fee.method}
          </span>
          <Documents doc={feePage(v.fee, q, v.name, v.number)} />
        </div>
      )}
      <details>
        <summary>Edit patient details</summary>
        <form
          className="form"
          onSubmit={async (e) => {
            e.preventDefault();
            const payload = Object.fromEntries(new FormData(e.currentTarget));
            await run(
              "edit-token",
              {
                ...payload,
                age: payload.age ? Number(payload.age) : undefined,
                gender: payload.gender || undefined,
                key: v.key,
              },
              "Details updated",
            );
          }}
        >
          <label>
            Name
            <input required name="name" defaultValue={v.name} maxLength={60} />
          </label>
          <label>
            Mobile number
            <input
              inputMode="tel"
              name="phone"
              required={v.source === "online" && v.age !== undefined}
              defaultValue={v.phone}
              maxLength={10}
            />
          </label>
          <Demographics
            t={(en) => en}
            required={v.source === "online" && v.age !== undefined}
            visit={v}
          />
          <button className="outline" disabled={busy}>
            Save details
          </button>
        </form>
      </details>
    </section>
  );
}
export function PrevisitReports({ q }: { q: Summary }) {
  const visits = [
    ...(q.roster || []).filter((v) => v.status === "waiting"),
    ...(q.upcoming || []),
  ].filter((v) => v.files?.length);
  if (!visits.length) return null;
  return (
    <details className="card charts previsit">
      <summary>
        Review reports before arrival · {visits.length}{" "}
        {visits.length === 1 ? "visit" : "visits"}
      </summary>
      {visits.map((v) => (
        <section key={[q.code, q.round, v.visitDate, v.number].join("/")}>
          <b className="wrap">{number(v.number)} · {v.name}</b>
          <div className="small muted">
            {"status" in v ? "Waiting now" : "Scheduled"} ·{" "}
            {visitLabel(v.visitDate || q.date, v.slot)}
          </div>
          <Files v={v} q={q} />
        </section>
      ))}
    </details>
  );
}

// The original is always retained byte-for-byte. A separate, small WebP
// lets a doctor browse large photos without downloading every original.
async function photoPreview(file: File) {
  if (!["image/jpeg", "image/png"].includes(file.type) || file.size < 65536) return;
  try {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    try {
      const scale = Math.min(1, 960 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) return;
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    } finally { bitmap.close(); }
    const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, "image/webp", 0.82));
    if (blob?.type === "image/webp" && blob.size < file.size && blob.size <= 131072 &&
        blob.size + file.size <= 4194304) return blob;
  } catch { /* Older devices can still upload the original. */ }
}

function ReportPreview({ file, blob, t, original }: {
  file: Report; blob: Blob; t: Tr; original: () => void;
}) {
  const [url, setUrl] = useState("");
  React.useEffect(() => {
    const src = URL.createObjectURL(blob);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [blob]);
  if (!url) return null;
  const pdf = file.mime === "application/pdf";
  return (
    <div className="report-preview">
      {!pdf && <img loading="lazy" decoding="async" src={url} alt={file.name} />}
      {blob.type === "image/webp" ? (
        <button type="button" className="text" onClick={original}>
          {t("Preview only · Load original for details", "पूर्वावलोकन · मूल फ़ाइल देखें")}
        </button>
      ) : <div className="row actions">
        <a href={url} target="_blank" rel="noopener noreferrer">
          {pdf ? t("Open PDF", "PDF खोलें") : t("Full size", "पूरा आकार")}
        </a>
        <a
          href={url}
          download={"report-" + file.id.slice(0, 8) + "." + file.mime.split("/")[1]}
        >
          <ArrowDownToLine /> {t("Download", "डाउनलोड करें")}
        </a>
      </div>}
    </div>
  );
}

export function Files({
  q,
  v,
  adminKey,
  t = (en) => en,
}: {
  q: Summary;
  v: Ticket | Roster | PendingVisit;
  adminKey?: string;
  t?: Tr;
}) {
  const [error, setError] = useState("");
  const [loading, setLoading] = useState("");
  const [preview, setPreview] = useState<{ id: string; blob: Blob }>();
  async function view(file: Report, original = false) {
    setError("");
    setPreview(undefined);
    if (!original && preview?.id === file.id) return;
    const small = !original && file.preview;
    setLoading(file.id);
    try {
      const info =
        adminKey && "key" in v
          ? { portal: "admin", adminKey, key: v.key }
          : "key" in v
            ? { portal: "patient", key: v.key }
            : { portal: "doctor", number: v.number, visitDate: v.visitDate };
      const r = await fetch("/api/clinic", {
        method: "POST",
        signal: AbortSignal.timeout(30000),
        headers: { "content-type": "application/json", "x-opd": "1" },
        body: JSON.stringify({
          ...info,
          code: q.code,
          round: q.round,
          action: "download",
          file: file.id,
          preview: !!small,
        }),
      });
      if (!r.ok) throw Error();
      const blob = await r.blob();
      if (blob.type !== (small ? "image/webp" : file.mime) ||
          blob.size !== (small ? small.size : file.size)) throw Error();
      setPreview({ id: file.id, blob });
    } catch {
      setError(t("Report unavailable. Refresh your session.", "रिपोर्ट उपलब्ध नहीं है। पेज रीफ़्रेश करें।"));
    } finally {
      setLoading("");
    }
  }
  return (
    <div>
      {v.files?.map((f) => (
        <div key={f.id}>
          <button
            type="button"
            className="text wrap file"
            disabled={!!loading}
            aria-expanded={preview?.id === f.id}
            onClick={() => view(f)}
          >
            <FileText />
            {loading === f.id
              ? t("Loading…", "लोड हो रहा है…")
              : preview?.id === f.id
                ? t("Close", "बंद करें")
                : t("View", "देखें")}{" "}
            {f.name} · {Math.ceil(f.size / 1024)} KB
          </button>
          {loading === f.id && f.mime !== "application/pdf" &&
            <div className="image-skeleton" role="status" aria-label={t("Loading photo", "फ़ोटो लोड हो रही है")} />}
          {preview?.id === f.id && (
            <ReportPreview file={f} blob={preview.blob} t={t} original={() => void view(f, true)} />
          )}
        </div>
      ))}
      {error && <small role="alert">{error}</small>}
    </div>
  );
}
export function PatientCare({
  q,
  v,
  run,
  busy,
  t,
  refresh,
}: Desk & { v: Ticket; t: Tr; refresh: () => void }) {
  const [msg, setMsg] = useState(""),
    [pending, setPending] = useState(false);
  const canHold = q.waiting.length - q.waiting.indexOf(v.number) > 2;
  async function upload(file: File) {
    if (file.size > 4194304) return setMsg(t("Choose a file of 4 MB or less.", "4 MB या उससे छोटी फ़ाइल चुनें।"));
    setPending(true);
    setMsg("");
    try {
      const preview = await photoPreview(file);
      const meta = {
        action: "upload",
        portal: "patient",
        key: v.key,
        code: q.code,
        round: q.round,
        name: file.name,
        previewSize: preview?.size,
      };
      const response = await fetch("/api/clinic", {
        method: "POST",
        signal: AbortSignal.timeout(30000),
        headers: {
          "x-opd": "1",
          "Idempotency-Key": crypto.randomUUID(),
          "content-type": "application/octet-stream",
          "x-opd-file": encodeURIComponent(JSON.stringify(meta)),
        },
        body: preview ? new Blob([file, preview]) : file,
      });
      if (!response.ok) {
        const json = (await response.json()) as { error?: string };
        throw Error(json.error || "Upload failed.");
      }
      setMsg(t("Report shared with your doctor.", "रिपोर्ट आपके डॉक्टर को भेज दी गई है।"));
      refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Could not upload report.");
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="patient-tools">
      {v.status === "called" && !v.responded && (
        <button
          className="primary full"
          disabled={busy}
          onClick={() => run("respond", { key: v.key }, "Arrival confirmed")}
        >
          <Check />
          {t("I’m here", "मैं पहुँच गया हूँ")}
        </button>
      )}
      {v.checked && (
        <div className="small muted">{t("Checked in", "चेक-इन हो गया")}</div>
      )}
      {v.status === "waiting" &&
        !v.priorityActive &&
        (v.snoozed ? (
          <small>Moved back two places. Hold already used.</small>
        ) : (
          <div>
            <button
              className="text"
              disabled={busy || !canHold}
              onClick={() =>
                run("hold", { key: v.key }, "Moved back two places")
              }
            >
              <Clock3 />
              {t("Hold my spot · move back 2", "मुझे दो स्थान पीछे करें")}
            </button>
            <small className="muted">
              {canHold ? "Once per visit" : "Needs two patients behind you"}
            </small>
          </div>
        ))}
      {["scheduled", "waiting", "called"].includes(v.status) &&
        (v.owned ? (
          <section className="report-panel" id="medical-reports" tabIndex={-1}>
            <h3>
              {t("Medical reports", "मेडिकल रिपोर्ट")} · {v.files?.length || 0}/3
            </h3>
            <p className="small">
              <b>{q.doctor}</b>
              {t(" can review these files before your visit.", " आपकी विज़िट से पहले रिपोर्ट देख सकते हैं।")}
            </p>
            <p className="small muted">
              {t("PDF, PNG or JPEG · 4 MB each. The administrator can also view reports. Use sample files only.", "PDF, PNG या JPEG · हर फ़ाइल 4 MB तक। एडमिन भी रिपोर्ट देख सकते हैं। केवल नमूना फ़ाइलें भेजें।")}
            </p>
            <Files q={q} v={v} t={t} />
            {(v.files?.length || 0) < 3 && (
              <label className="file-label">
                <FileUp />
                {pending ? t("Uploading…", "भेज रहे हैं…") : t("Upload report", "रिपोर्ट भेजें")}
                <input
                  aria-label={t("Upload report", "रिपोर्ट भेजें")}
                  type="file"
                  accept="image/png,image/jpeg,application/pdf,.png,.jpg,.jpeg,.pdf"
                  disabled={pending}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void upload(file);
                    e.target.value = "";
                  }}
                />
              </label>
            )}
            {msg && (
              <p className="small" role="status">
                {msg}
              </p>
            )}
          </section>
        ) : (
          <p className="small muted">
            To see your reports and history, open the browser used for
            booking. A tracking code alone cannot open them.
          </p>
        ))}
      {v.fee && (
        <div className="row spread stack-sm">
          <span>
            ₹{v.fee.amount} · {v.fee.method}
          </span>
          <Documents doc={feePage(v.fee, q, v.name, v.number)} />
        </div>
      )}
    </div>
  );
}
export function History({ notes }: { notes: Note[] }) {
  return (
    <section className="clinical-history">
      <h2>Visit history</h2>
      {!notes.length && (
        <p className="muted">Your doctor’s saved summaries will appear here.</p>
      )}
      {notes.map((n) => (
        <details className="card" key={n.id}>
          <summary>
            {n.patient} · {n.hospital || "City Care Polyclinic"} · {n.doctor} ·{" "}
            {n.date}
          </summary>
          {summaryPage(n).fields.map(([k, v]) =>
            v ? (
              <p key={k}>
                <b>{k}</b>
                <br />
                {v}
              </p>
            ) : null,
          )}
          <Documents doc={summaryPage(n)} />
        </details>
      ))}
    </section>
  );
}
export function Chart({
  q,
  v,
  run,
  busy,
  close,
}: Desk & { v: Roster; close: () => void }) {
  const [stage, setStage] = useState("Blood Test");
  const editable = ["called", "completed", "service"].includes(v.status);
  return (
    <Modal wide title={number(v.number) + " · " + v.name} close={close}>
      <Markers v={v} />
      <Priority v={v} run={run} busy={busy} />
      <div className="care-detail">
        <h3 className="row">
          <FileText />
          Patient reports
        </h3>
        {v.files?.length ? (
          <Files q={q} v={v} />
        ) : (
          <p className="small muted">No reports attached.</p>
        )}
      </div>
      {editable && (
        <>
          <section className="care-detail">
            <h3 className="row">
              <Stethoscope />
              Prescription & visit summary
            </h3>
            <form
              className="form chart"
              onSubmit={async (e) => {
                e.preventDefault();
                await run(
                  "summary",
                  {
                    ...Object.fromEntries(new FormData(e.currentTarget)),
                    number: v.number,
                  },
                  "Visit summary saved",
                );
              }}
            >
              <label>
                Diagnosis
                <input
                  required
                  name="diagnosis"
                  maxLength={240}
                  defaultValue={v.note?.diagnosis}
                />
              </label>
              <div className="twins">
                <label>
                  Medicines
                  <textarea
                    name="medicines"
                    maxLength={480}
                    defaultValue={v.note?.medicines}
                  />
                </label>
                <label>
                  Dosage & duration
                  <textarea
                    name="dosage"
                    maxLength={480}
                    defaultValue={v.note?.dosage}
                  />
                </label>
              </div>
              <label>
                Notes
                <textarea
                  name="advice"
                  maxLength={350}
                  defaultValue={v.note?.advice}
                />
              </label>
              <label>
                Follow-up date
                <input
                  type="date"
                  min={q.date}
                  name="followUp"
                  defaultValue={v.note?.followUp}
                />
              </label>
              <button className="primary" disabled={busy}>
                Save summary
              </button>
            </form>
            {v.note && (
              <div className="row spread stack-sm">
                <small>Last saved version</small>
                <Documents doc={summaryPage(v.note)} />
              </div>
            )}
          </section>
          {v.status === "called" && (
            <section className="care-detail">
              <h3>Finish & route</h3>
              <p className="muted small">
                Save any edits above first. Reception will manage the next step
                using this token.
              </p>
              <div className="row spread actions">
                <select
                  aria-label="Service destination"
                  value={stage}
                  onChange={(e) => setStage(e.target.value)}
                >
                  {services.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
                <button
                  disabled={busy}
                  className="outline"
                  onClick={async () => {
                    if (
                      await run(
                        "route",
                        { number: v.number, stage },
                        "Sent to " + stage,
                      )
                    )
                      close();
                  }}
                >
                  Finish & route
                </button>
              </div>
            </section>
          )}
        </>
      )}
      {!editable && (
        <small>
          Start the consultation to record a diagnosis and prescription.
        </small>
      )}
    </Modal>
  );
}
