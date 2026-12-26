import React, { useState } from "react";
import {
  BarChart3,
  ClipboardList,
  ScanLine,
  QrCode,
  FlaskConical,
} from "lucide-react";
import { Modal, number, type Run, LoadingRows, useSearch } from "./controls";
import { services } from "./Care";
import { Poster, Scanner } from "./Documents";
import type { Summary, Visit, Log } from "../lib/clinic";
const time = (at: number) =>
  new Date(at).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
function Analytics({ doctors }: { doctors: Summary[] }) {
  const real = (q: Summary) => (q.visits || []).filter((v) => !v.sample);
  const all = doctors.flatMap(real);
  const walk = all.filter((v) => v.source === "walk-in").length;
  const hours = Array.from({ length: 24 }, (_, i) =>
    doctors.reduce((n, q) => n + (q.bookingHours?.[i] ?? 0), 0),
  );
  const peak = Math.max(...hours);
  const missed = (visits: Visit[]) => visits.filter((v) => v.missed).length;
  const label = (h: number) => String(h).padStart(2, "0") + ":00";
  return (
    <div className="insights">
      <p className="muted">
        Today · {doctors[0].date} · India time · Excludes sample visits
      </p>
      <div className="metrics">
        {[
          ["Queue entries", all.length],
          ["Walk-in / online", walk + " / " + (all.length - walk)],
          ["No-shows", missed(all)],
          [
            "Collected",
            "₹" +
              all
                .reduce(
                  (s, v) =>
                    s +
                    (v.fee && v.fee.method !== "Pending" ? v.fee.amount : 0),
                  0,
                )
                .toLocaleString("en-IN"),
          ],
        ].map(([name, value]) => (
          <div key={name}>
            <small>{name}</small>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <h3>Bookings by hour</h3>
      <p className="small muted">
        Includes tokens booked today for future visits.
      </p>
      <div className="hourly">
        {hours.map((n, h) => (
          <div
            key={h}
            title={label(h) + " · " + n}
            aria-label={label(h) + " · " + n}
          >
            {n > 0 && <small>{n}</small>}
            <span
              style={{
                height: n ? Math.max(6, (n / peak) * 92) : 2,
                background: n && n === peak ? "var(--copper)" : undefined,
              }}
            />
            <small>{h % 3 === 0 ? h : ""}</small>
          </div>
        ))}
      </div>
      <p className="muted small">
        {peak
          ? "Peak · " +
            hours
              .map((n, h) => (n === peak ? label(h) : ""))
              .filter(Boolean)
              .join(", ") +
            " · " +
            peak +
            (peak === 1 ? " booking per hour" : " bookings per hour")
          : "Waiting for today’s first booking."}
      </p>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Doctor</th>
              <th>Queue entries</th>
              <th>Avg. wait</th>
              <th>Walk-in / online</th>
              <th>Missed</th>
            </tr>
          </thead>
          <tbody>
            {doctors.map((q) => {
              const list = real(q),
                seen = list.filter((v) => v.firstCall),
                walk = list.filter((v) => v.source === "walk-in").length;
              return (
                <tr key={q.code}>
                  <td>
                    {q.doctor} · {q.hospital}
                  </td>
                  <td>{list.length}</td>
                  <td>
                    {seen.length
                      ? (
                          seen.reduce(
                            (s, v) =>
                              s +
                              Math.max(
                                0,
                                v.firstCall! - (v.joinedAt ?? v.time),
                              ),
                            0,
                          ) /
                          seen.length /
                          60000
                        ).toFixed(1) + " min"
                      : "—"}
                  </td>
                  <td>
                    {walk} / {list.length - walk}
                  </td>
                  <td>{missed(list)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="small muted">
        Wait runs from queue entry to the first call. Scheduled visits count
        from their slot start. No-shows include patients who later rejoined.
        Resetting a queue clears that queue’s daily figures.
      </p>
    </div>
  );
}
function Audit({ doctors, adminKey }: Pick<Props, "doctors" | "adminKey">) {
  const [query, set] = useState(""), term = useSearch(query);
  const [offset, move] = useState(0), limit = 25;
  const [page, show] = useState<{ events: (Log & { code: string })[]; total: number }>();
  const [failed, fail] = useState(false), [attempt, retry] = useState(0);
  const revision = doctors.map(q => q.code + ":" + q.revision).join(",");
  React.useEffect(() => {
    const controller = new AbortController();
    fail(false);
    fetch("/api/clinic", {
      method: "POST", cache: "no-store",
      headers: { "Content-Type": "application/json", "X-OPD": "1" },
      body: JSON.stringify({ action: "audit", portal: adminKey ? "admin" : "staff",
        adminKey, query: term, offset, limit }),
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
    }).then(async res => {
      if (!res.ok) throw Error();
      const result = await res.json();
      if (!controller.signal.aborted) show(result);
    }).catch(() => { if (!controller.signal.aborted) fail(true); });
    return () => controller.abort();
  }, [adminKey, offset, term, attempt, revision]);
  const change = (next: number) => { show(undefined); move(next); };
  return (
    <div className="audit">
      <label>
        Search by token, queue, person or action
        <input
          value={query}
          onChange={(e) => { set(e.target.value); if (offset) change(0); }}
          maxLength={120}
          placeholder="e.g. skipped"
        />
      </label>
      {failed ? <button className="outline" onClick={() => retry(n => n + 1)}>Retry loading events</button>
        : !page ? <LoadingRows label="Loading audit log" /> : <>
      {page.events.map((e, i) => (
        <div key={i} className="row spread stack-sm">
          <div>
            <b>
              {e.number ? number(e.number) + " · " : ""}
              {e.action}
            </b>
            <div className="muted small">
              {e.code} · {e.by} ({e.role})
            </div>
          </div>
          <small>{time(e.at)} IST</small>
        </div>
      ))}
      {!page.events.length && <div role="status" className="results-empty">
        <b>{term ? "No matching events" : "No activity recorded yet"}</b>
        {term && <button className="text" onClick={() => { set(""); move(0); }}>Clear search</button>}
      </div>}
      <div className="row spread audit-pager">
        <button className="outline" disabled={!offset} onClick={() => change(offset - limit)}>Previous</button>
        <span className="small" role="status">Page {1 + offset/limit} · {page.total} events</span>
        <button className="outline" disabled={offset + limit >= page.total} onClick={() => change(offset + limit)}>Next</button>
      </div>
      </>}
    </div>
  );
}
type Props = { q: Summary; doctors: Summary[]; busy: boolean; run: Run; adminKey?: string };
function Services({ q, run, busy }: Props) {
  return (
    <div className="services">
      <p className="muted">
        {q.doctor} · {q.hospital} · Patients keep their original token.
      </p>
      {services.map((stage) => {
        const line = (q.visits || [])
          .filter((t) => t.stage === stage && t.status === "service")
          .sort((a, b) => a.serviceAt! - b.serviceAt!);
        const first = line[0];
        return (
          <section key={stage}>
            <div className="row spread">
              <h3>
                {stage} · {line.length}
              </h3>
              {first && (
                <button
                  disabled={busy}
                  className="outline"
                  onClick={() =>
                    run(
                      first.serviceCalled ? "desk-finish" : "desk-next",
                      { key: first.key },
                      first.serviceCalled
                        ? "Service completed"
                        : "Patient called",
                    )
                  }
                >
                  {first.serviceCalled ? "Finish " : "Call "}
                  {number(first.number)}
                </button>
              )}
            </div>
            {line.map((v) => (
              <div key={v.number} className="row spread">
                <span>
                  {number(v.number)} · {v.name}
                </span>
                <small>{v.serviceCalled ? "Called" : "Waiting"}</small>
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}
export function Operations(props: Props) {
  const [panel, set] = useState("");
  const { q, doctors, run } = props;
  const close = () => set("");
  const menu = [
    ["Scan token", ScanLine],
    ["Entrance QR", QrCode],
    ["Service queues", FlaskConical],
    ["Daily analytics", BarChart3],
    ["Audit log", ClipboardList],
  ] as const;
  const n = q.visits?.filter((v) => v.status === "service").length;
  return (
    <>
      <div className="ops-menu row actions">
        {menu.map(([title, Icon]) => (
          <button className="text" key={title} onClick={() => set(title)}>
            <Icon />
            {title}
            {title === "Service queues" && n ? " · " + n : ""}
          </button>
        ))}
      </div>
      {panel === "Scan token" ? (
        <Scanner doctors={doctors} run={run} close={close} />
      ) : panel === "Entrance QR" ? (
        <Poster q={q} close={close} />
      ) : panel ? (
        <Modal wide title={panel} close={close}>
          {panel === "Daily analytics" ? (
            <Analytics doctors={doctors} />
          ) : panel === "Audit log" ? (
            <Audit doctors={doctors} adminKey={props.adminKey} />
          ) : (
            <Services {...props} />
          )}
        </Modal>
      ) : null}
    </>
  );
}
