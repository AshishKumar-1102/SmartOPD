import { ScheduledVisits } from "./controls";
import { slotLabel } from "../lib/schedule";
import {
  Priority,
  FeeEditor,
  Delay,
  Timing,
  Markers,
  Attendance,
} from "./Care";
import { ShareVisit } from "./Documents";
import { Operations } from "./Operations";
import { useSearch } from "./controls";
import React, { useState } from "react";
import {
  Check,
  CheckCheck,
  CirclePause,
  Monitor,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  SkipForward,
  Ticket,
  UserPlus,
  ChevronLeft,
} from "lucide-react";
import type { Visit, Summary, Status } from "../lib/clinic";
import {
  BookingForm,
  DoctorPicker,
  Modal,
  number,
  Receipt,
  type Run,
  type Tr,
} from "./controls";

const english: Tr = (en) => en;
type StaffProps = {
  adminKey?: string;
  manage?: boolean;
  doctors: Summary[];
  q: Summary;
  busy: boolean;
  run: Run;
  choose: () => void;
  display: () => void;
  goTo: (s: string) => void;
};
export function Staff({
  adminKey,
  manage = false,
  doctors,
  q,
  busy,
  run,
  choose,
  display,
  goTo,
}: StaffProps) {
  const [modal, setModal] = useState(""),
    [selected, setSelected] = useState(""),
    [filter, setFilter] = useState<Status | "all">("waiting"),
    [search, setSearch] = useState("");
  const visits = q.visits || [],
    current = visits.find((t) => t.status === "called"),
    selectedVisit = visits.find((t) => t.key === selected);
  const close = () => setModal("");
  function inspect(v: Visit, which = "ticket") {
    setSelected(v.key);
    setModal(which);
  }
  const term = useSearch(search);
  const found = React.useMemo(() => visits.filter(
    (v) =>
      (filter === "all" || v.status === filter) &&
      [v.name, number(v.number), v.phone]
        .join(" ")
        .toLowerCase()
        .includes(term),
  ), [term, visits, filter]);
  async function submit(
    action: string,
    payload: Record<string, unknown> = {},
    msg?: string,
  ) {
    if (await run(action, payload, msg)) close();
  }
  return (
    <main className="container staff enter">
      <div className="row spread stack-sm">
        <div className="wrap">
          {!manage && <span className="kicker">Staff portal</span>}
          <h1>{q.hospital}</h1>
        </div>
        <div className="row actions">
          <button className="outline" onClick={display}>
            <Monitor />
            Queue display
          </button>
          {manage && (
            <button className="outline" onClick={() => setModal("create")}>
              <Plus />
              Add doctor or hospital
            </button>
          )}
        </div>
      </div>
      <Operations q={q} doctors={doctors} run={run} busy={busy} adminKey={adminKey} />
      <Delay q={q} />
      <ScheduledVisits q={q} run={run} busy={busy} />
      <section className="card operator">
        <div className="row stack-sm spread">
          <DoctorPicker q={q} t={english} choose={choose} />
          <div className="row actions">
            {manage && (
              <>
                <button
                  type="button"
                  className="text"
                  disabled={busy}
                  onClick={() =>
                    run(
                      "listing",
                      { hidden: !q.hidden },
                      q.hidden
                        ? "Doctor listed"
                        : "Doctor unlisted from patient booking",
                    )
                  }
                >
                  {q.hidden ? "List doctor" : "Unlist doctor"}
                </button>
                <button className="outline" onClick={() => setModal("edit")}>
                  <Settings2 />
                  Settings
                </button>
              </>
            )}
            <button
              className="outline"
              disabled={busy}
              onClick={() =>
                submit("pause", {}, q.paused ? "Queue resumed" : "Queue paused")
              }
            >
              {q.paused ? <Play /> : <Pause />}
              {q.paused ? "Resume" : "Pause"}
            </button>
            <button
              className="primary"
              disabled={busy || q.paused || q.hidden}
              onClick={() => setModal("walk")}
            >
              <UserPlus />
              Walk-in
            </button>
          </div>
        </div>
        {doctors.map((d) => {
          const requests = d.visits?.filter(
            (v) => v.status === "waiting" && v.emergencyRequested,
          );
          if (!requests?.length) return null;
          return (
            <div
              role="alert"
              className="emergency-note row spread stack-sm"
              key={d.code}
            >
              <b>
                Emergency review · {d.hospital} · {d.doctor} ·{" "}
                {requests.map((v) => number(v.number)).join(", ")}
              </b>
              {d.code !== q.code ? (
                <button className="outline" onClick={() => goTo(d.code)}>
                  Open queue
                </button>
              ) : (
                <button
                  className="outline"
                  onClick={() => {
                    setSelected(requests[0].key);
                    setModal("ticket");
                  }}
                >
                  Review request
                </button>
              )}
            </div>
          );
        })}
        <Timing q={q} run={run} busy={busy} />
        <div className="ops-now row spread stack-sm">
          <div>
            <div className="row small">
              {q.paused ? (
                <>
                  <CirclePause /> Queue paused
                </>
              ) : (
                "Now serving"
              )}
            </div>
            <h2>
              {number(q.served)} {current?.name}
            </h2>
            <div className="small">
              {q.waiting.length
                ? "Up next · " + number(q.waiting[0])
                : "No one waiting"}
            </div>
          </div>
          <div className="row actions">
            {current && (
              <>
                <button
                  className="outline"
                  disabled={busy}
                  onClick={() => inspect(current, "skip")}
                >
                  <SkipForward />
                  Skip
                </button>
                <button
                  className="outline"
                  disabled={busy}
                  onClick={() => submit("finish", {}, "Consultation completed")}
                >
                  <CheckCheck />
                  Finish
                </button>
              </>
            )}
            <button
              className="primary"
              disabled={busy || !q.waiting.length || q.paused}
              onClick={() =>
                submit("next", {}, "Called " + number(q.waiting[0]))
              }
            >
              <Play />
              {current ? "Finish & call next" : "Call next"}
            </button>
          </div>
        </div>
        {current && <Attendance v={current} run={run} busy={busy} />}
        <div className="row spread stack-sm status-head">
          <div className="tabs row status-tabs">
            {(
              [
                "waiting",
                "called",
                "missed",
                "skipped",
                "completed",
                "cancelled",
                "all",
              ] as const
            ).map((status) => (
              <button
                key={status}
                aria-pressed={filter === status}
                onClick={() => setFilter(status)}
              >
                {status}{" "}
                <b>
                  {
                    visits.filter(
                      (t) => status === "all" || t.status === status,
                    ).length
                  }
                </b>
              </button>
            ))}
          </div>
          <label className="field search">
            <Search />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search patients or tokens"
              aria-label="Search patients"
            />
          </label>
        </div>
        <div className="visit-list">
          {found.map((t) => (
            <div className="visit row" key={t.key}>
              <strong>{number(t.number)}</strong>
              <div className="grow wrap">
                <b>{t.name}</b>
                <Markers v={t} />
                <div className="muted small">
                  {t.phone || "No mobile"} · {t.source} · {t.status}
                  {t.slot && " · " + slotLabel(t.slot) + " IST"}
                </div>
              </div>
              <button
                title="Token details"
                className="icon"
                onClick={() => inspect(t)}
              >
                <Ticket />
              </button>
              {["waiting", "called"].includes(t.status) && (
                <button
                  className="outline"
                  disabled={busy}
                  onClick={() => inspect(t, "skip")}
                >
                  Skip
                </button>
              )}
              {["skipped", "missed"].includes(t.status) && (
                <button
                  className="outline"
                  disabled={busy}
                  onClick={() =>
                    submit("restore", { key: t.key }, "Moved to end of queue")
                  }
                >
                  <RotateCcw />
                  Re-queue
                </button>
              )}
            </div>
          ))}
          {!found.length && <div role="status" className="results-empty">
            <b>{term ? "No matching patients" : visits.length ? "No visits in this view" : "No visits yet"}</b>
            {term || visits.length ? (
              <button className="text" onClick={() => { setSearch(""); setFilter("all"); }}>
                Show all visits
              </button>
            ) : <p>Online bookings and walk-ins will appear here.</p>}
          </div>}
        </div>
        <div className="row spread stack-sm">
          <span className="small muted">
            Queue {q.code} · Resets at midnight IST
          </span>
          {manage && (
            <button className="text danger" onClick={() => setModal("reset")}>
              <RotateCcw />
              Reset queue
            </button>
          )}
        </div>
      </section>
      {modal === "walk" && (
        <Modal title="Add a walk-in" close={close}>
          <p>
            {q.doctor} · Room {q.room}
          </p>
          <BookingForm
            busy={busy}
            disabled={q.paused}
            walk
            t={english}
            submit={async (details) => {
              const { key } = details;
              const ok = await run("walk-in", details, "Walk-in added");
              if (ok) {
                setSelected(key);
                setModal("ticket");
                setFilter("waiting");
                setSearch("");
              }
              return ok;
            }}
          />
        </Modal>
      )}
      {modal === "ticket" && selectedVisit && (
        <Modal title={"Token " + number(selectedVisit.number)} close={close}>
          <p>
            {selectedVisit.name} · {selectedVisit.status}
          </p>
          <Markers v={selectedVisit} />
          <Priority v={selectedVisit} run={run} busy={busy} />
          {["waiting", "called"].includes(selectedVisit.status) &&
            !selectedVisit.checked && (
              <button
                className="outline"
                onClick={() =>
                  run("check-in", { key: selectedVisit.key }, "Checked in")
                }
              >
                Check in
              </button>
            )}
          <Receipt visit={selectedVisit} t={english} q={q} />
          <ShareVisit q={q} v={selectedVisit} />
          <FeeEditor q={q} v={selectedVisit} run={run} busy={busy} />
        </Modal>
      )}
      {manage && (modal === "create" || modal === "edit") && (
        <Modal
          title={modal === "edit" ? "Queue settings" : "Add a doctor"}
          close={close}
        >
          <form
            className="form"
            onSubmit={async (e) => {
              e.preventDefault();
              const data = Object.fromEntries(new FormData(e.currentTarget));
              const code = String(data.code || q.code)
                .trim()
                .toUpperCase();
              if (
                await run(
                  modal,
                  {
                    ...data,
                    code,
                    minutes: Number(data.minutes),
                    threshold: Number(data.threshold),
                  },
                  "Doctor saved",
                )
              ) {
                close();
                goTo(code);
              }
            }}
          >
            {modal === "create" && (
              <label>
                Hospital name
                <input
                  required
                  list="hospitals"
                  name="hospital"
                  maxLength={60}
                  placeholder="Choose a hospital or type a new one"
                />
                <datalist id="hospitals">
                  {[...new Set(doctors.map((q) => q.hospital))].map((h) => (
                    <option value={h} key={h} />
                  ))}
                </datalist>
                <small className="muted">
                  A new name creates a hospital with this first doctor.
                </small>
              </label>
            )}
            {modal === "create" && (
              <label>
                Queue code
                <input
                  name="code"
                  required
                  maxLength={12}
                  pattern="[A-Za-z0-9\-]{2,12}"
                  placeholder="e.g. DOC104"
                />
              </label>
            )}
            <label>
              Doctor name
              <input
                name="doctor"
                required
                maxLength={55}
                defaultValue={modal === "edit" ? q.doctor : ""}
                placeholder="Dr. …"
              />
            </label>
            <label>
              Specialty
              <input
                name="specialty"
                required
                maxLength={42}
                defaultValue={modal === "edit" ? q.specialty : ""}
              />
            </label>
            <label>
              Room number
              <input
                name="room"
                required
                maxLength={12}
                defaultValue={modal === "edit" ? q.room : ""}
              />
            </label>
            <div className="row">
              <label>
                Minutes per visit
                <input
                  type="number"
                  name="minutes"
                  min="1"
                  max="90"
                  required
                  defaultValue={modal === "edit" ? q.minutes : 10}
                />
              </label>
              <label>
                Alert within (turns)
                <input
                  type="number"
                  name="threshold"
                  min="1"
                  max="15"
                  required
                  defaultValue={modal === "edit" ? q.threshold : 3}
                />
              </label>
            </div>
            <button disabled={busy} className="primary">
              <Check />
              Save doctor
            </button>
          </form>
        </Modal>
      )}
      {modal === "reset" && (
        <Modal title="Reset this queue?" close={close}>
          <p>
            This will permanently remove all {visits.length} visits for{" "}
            {q.doctor} today, including active tokens. Scheduled visits will be
            kept.
          </p>
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              submit("reset", {}, "Queue reset");
            }}
          >
            <label>
              Type {q.code} to confirm
              <input required pattern={q.code} autoComplete="off" />
            </label>
            <button className="primary destructive" disabled={busy}>
              Clear this queue
            </button>
          </form>
        </Modal>
      )}
      {modal === "skip" && selectedVisit && (
        <Modal
          title={"Skip " + number(selectedVisit.number) + "?"}
          close={close}
        >
          <p>
            {selectedVisit.name} can rejoin at the end of the queue from the
            Skipped tab.
          </p>
          <button
            className="primary full"
            disabled={busy}
            onClick={() => submit("skip", { key: selected }, "Token skipped")}
          >
            Skip token
          </button>
        </Modal>
      )}
    </main>
  );
}

export function Display({
  q,
  close,
  offline,
}: {
  q: Summary;
  close: () => void;
  offline: boolean;
}) {
  return (
    <main className="display enter">
      <button className="display-back" onClick={close}>
        <ChevronLeft /> Back
      </button>
      <h2>{q.hospital}</h2>
      <p>
        {q.doctor} · {q.specialty} · Room {q.room}
      </p>
      <Delay q={q} />
      <div className="display-label">
        {offline
          ? "Reconnecting…"
          : q.paused
            ? "Queue paused"
            : q.served
              ? "Now serving"
              : "Waiting for next call"}
      </div>
      <div className="xl" key={q.served} aria-live="polite">
        {number(q.served)}
      </div>
      <h2>Up next</h2>
      <div className="row">
        {q.waiting.slice(0, 5).map((n) => (
          <b key={n}>{number(n)}</b>
        ))}
        {!q.waiting.length && "—"}
      </div>
    </main>
  );
}
