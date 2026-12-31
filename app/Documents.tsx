import { visitLabel, slotLabel } from "../lib/schedule";
import React, { useEffect, useRef, useState } from "react";
import {
  Download,
  Printer,
  ScanLine,
  Share2,
  Camera,
  Copy,
} from "lucide-react";
import QR from "qrcode";
import type { Note, Payment, Summary, Visit } from "../lib/clinic";
import { number, Modal, type Run } from "./controls";
export const track = (code: string, key: string) =>
  location.origin + "/#track/" + code + "/" + key;
export const join = (code: string) => location.origin + "/#join/" + code;
export function Square({ url, size = 128 }: { url: string; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current)
      void QR.toCanvas(ref.current, url, {
        width: size * 2,
        margin: 3,
        errorCorrectionLevel: "M",
        color: { dark: "#10253d" },
      });
  }, [url, size]);
  return (
    <canvas
      ref={ref}
      role="img"
      aria-label="QR code"
      style={{ width: size, height: size, maxWidth: "100%" }}
    />
  );
}
type DocumentData = {
  hospital?: string;
  title: string;
  subtitle: string;
  reference: string;
  fields: [string, string][];
  qr?: string;
  poster?: boolean;
};
const formatDate = (at: number) =>
  new Date(at).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  });
export function summaryPage(note: Note): DocumentData {
  return {
    hospital: note.hospital,
    title: "Visit summary & prescription",
    subtitle: note.doctor + "   /   " + note.date,
    reference: number(note.number) + "   ·   " + note.patient,
    fields: [
      ["Diagnosis", note.diagnosis],
      ["Medicines", note.medicines],
      ["Dosage & duration", note.dosage],
      ["Notes", note.advice],
      ["Follow-up", note.followUp],
    ],
  };
}
export function feePage(
  fee: Payment,
  q: Summary,
  name: string,
  n: number,
): DocumentData {
  return {
    hospital: q.hospital,
    title: fee.method === "Pending" ? "Fee statement" : "OPD payment receipt",
    subtitle: q.doctor + "   /   " + formatDate(fee.time),
    reference: number(n) + "   ·   " + name,
    fields: [
      ["Reference", fee.receipt],
      ["Consultation fee", "₹" + fee.amount.toLocaleString("en-IN")],
      [
        "Payment status",
        fee.method === "Pending"
          ? "Pending · No payment confirmed"
          : "Paid by " + fee.method,
      ],
    ],
  };
}
async function pages(doc: DocumentData) {
  await document.fonts.ready;
  const images: string[] = [];
  let canvas = document.createElement("canvas"),
    c = canvas.getContext("2d")!,
    y = 0;
  function text(
    value: string,
    x: number,
    top: number,
    size: number,
    color = "#152c47",
    font = "Inter",
  ) {
    c.font = size + "px " + font + ", sans-serif";
    c.fillStyle = color;
    c.fillText(value, x, top, 1030);
  }
  function start() {
    canvas = document.createElement("canvas");
    canvas.width = 1240;
    canvas.height = 1754;
    c = canvas.getContext("2d")!;
    c.fillStyle = "white";
    c.fillRect(0, 0, 1240, 1754);
    c.fillStyle = "#12263e";
    c.fillRect(0, 0, 1240, 162);
    text("SmartOPD", 92, 103, 52, "white", "Lora");
    c.font = "28px Inter, sans-serif";
    c.fillStyle = "#f3c692";
    c.textAlign = "right";
    c.fillText(
      (doc.hospital || "City Care Polyclinic").toUpperCase(),
      1148,
      96,
      703,
    );
    c.textAlign = "left";
    text(doc.title, 92, 306, 66, "#14283e", "Lora");
    text(doc.subtitle, 94, 382, 32);
    text(doc.reference, 94, 462, 38, "#94572f");
    c.fillStyle = "#dedbd6";
    c.fillRect(94, 510, 1052, 2);
    y = 582;
  }
  function end() {
    text(
      doc.poster
        ? "Ask reception if you need help."
        : "Demonstration only   ·   Not valid for medical or financial use",
      94,
      1654,
      24,
      "#657385",
    );
    text(String(images.length + 1), 1115, 1654, 24);
    images.push(canvas.toDataURL("image/png"));
  }
  start();
  if (doc.qr) {
    const qr = document.createElement("canvas"),
      size = doc.poster ? 760 : 470;
    await QR.toCanvas(qr, doc.qr, { width: size, margin: 3 });
    c.drawImage(qr, (1240 - size) / 2, 536, size, size);
    y += size;
  }
  for (const [label, value] of doc.fields) {
    if (!value) continue;
    if (y > 1440) {
      end();
      start();
    }
    text(label.toUpperCase(), 94, y, 25, "#93542b");
    y += 54;
    let line = "";
    c.font = "34px Inter, sans-serif";
    function flush() {
      if (y > 1560) {
        end();
        start();
      }
      text(line, 94, y, 34);
      line = "";
      y += 51;
    }
    for (const word of value.split(/\s+/)) {
      if (line && c.measureText(line + " " + word).width > 1028) flush();
      for (const ch of (line ? " " : "") + word) {
        if (c.measureText(line + ch).width > 1032) flush();
        line += ch;
      }
    }
    if (line) flush();
    y += 35;
  }
  end();
  return images;
}
export function Documents({ doc }: { doc: DocumentData }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function make(print: boolean) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const images = await pages(doc);
      if (print) {
        const frame = document.createElement("iframe");
        frame.title = "Print " + doc.title;
        frame.style.cssText =
          "position:fixed;width:1px;height:1px;bottom:0;left:0;border:0;opacity:0";
        document.body.appendChild(frame);
        const d = frame.contentDocument!,
          css = d.createElement("style");
        css.textContent =
          "@page{size:A4;margin:0}body{margin:0}img{display:block;width:100%;page-break-after:always}img:last-child{page-break-after:auto}";
        d.head.appendChild(css);
        for (const src of images) {
          const img = d.createElement("img");
          img.src = src;
          d.body.appendChild(img);
          await img.decode();
        }
        frame.contentWindow!.focus();
        frame.contentWindow!.print();
        setTimeout(() => frame.remove(), 60000);
      } else {
        const { PDFDocument } = await import("pdf-lib");
        const pdf = await PDFDocument.create();
        pdf.setTitle(doc.title);
        for (const src of images) {
          const image = await pdf.embedPng(src);
          pdf
            .addPage([595, 842])
            .drawImage(image, { x: 0, y: 0, width: 595, height: 842 });
        }
        const url = URL.createObjectURL(
            new Blob([new Uint8Array(await pdf.save())], {
              type: "application/pdf",
            }),
          ),
          a = document.createElement("a");
        a.href = url;
        a.download =
          "SmartOPD-" + doc.title.replace(/[^A-Za-z]+/g, "-") + ".pdf";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      }
    } catch {
      setError("Could not open this document. Please retry.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="doc-actions row">
      <button
        type="button"
        className="outline"
        disabled={busy}
        onClick={() => make(false)}
      >
        <Download />
        PDF
      </button>
      <button
        type="button"
        className="outline"
        disabled={busy}
        onClick={() => make(true)}
      >
        <Printer />
        Print
      </button>
      {error && <small role="alert">{error}</small>}
    </div>
  );
}
export function TicketQR({
  q,
  v,
}: {
  q: Summary;
  v: Pick<Visit, "number" | "key" | "name" | "visitDate" | "slot">;
}) {
  const url = track(q.code, v.key);
  return (
    <div className="qr-item row">
      <Square url={url} size={106} />
      <div className="grow">
        <b>Check-in QR</b>
        <div className="muted small">Show at reception. Keep private.</div>
        <Documents
          doc={{
            hospital: q.hospital,
            title: "Clinic token",
            reference: number(v.number) + "   ·   " + v.name,
            subtitle:
              q.doctor +
              "    /    Room " +
              q.room +
              "    /    " +
              (v.visitDate || q.date),
            qr: url,
            fields: [
              ...(v.slot
                ? [
                    [
                      "Preferred time (IST)",
                      slotLabel(v.slot).replace("–", "-"),
                    ] as [string, string],
                  ]
                : []),
              ["Private tracking code", v.key],
              ["Check in", "Show this QR code at reception."],
            ],
          }}
        />
      </div>
    </div>
  );
}
export function ShareVisit({ q, v }: { q: Summary; v: Visit }) {
  const [copied, set] = useState(false);
  const url = track(q.code, v.key),
    msg = encodeURIComponent(
      "Your " +
        q.hospital +
        " token " +
        number(v.number) +
        " · Room " +
        q.room +
        ". Track your visit privately at " +
        url,
    );
  return (
    <div className="sharing">
      <div className="row actions">
        <a
          className="outline"
          href={
            "https://wa.me/" + (v.phone ? "91" + v.phone : "") + "?text=" + msg
          }
          rel="noreferrer"
          target="_blank"
        >
          <Share2 />
          WhatsApp
        </a>
        <a
          className="outline"
          href={"sms:" + (v.phone ? "+91" + v.phone : "") + "?body=" + msg}
        >
          SMS
        </a>
        <a
          className="outline"
          href={"mailto:?subject=Clinic%20token&body=" + msg}
        >
          Email
        </a>
        <button
          className="text"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(url);
              set(true);
            } catch {
              window.prompt("Copy private link", url);
            }
          }}
        >
          <Copy />
          {copied ? "Copied" : "Copy link"}
        </button>
      </div>
      <small>
        Confirm the recipient before sending. The link allows tracking, holding
        and cancellation. SMS carrier rates may apply.
      </small>
    </div>
  );
}
export function Poster({ q, close }: { q: Summary; close: () => void }) {
  const url = join(q.code);
  return (
    <Modal title="Entrance poster" close={close}>
      <section className="poster">
        <div className="kicker">{q.hospital}</div>
        <h2>Scan to join the queue</h2>
        <Square url={url} size={226} />
        <p>
          {q.doctor} · Room {q.room}
        </p>
        <small className="wrap">{url}</small>
      </section>
      <Documents
        doc={{
          hospital: q.hospital,
          title: "Scan to join the queue",
          subtitle: q.doctor,
          reference: q.specialty + "     /     Room " + q.room,
          fields: [["SmartOPD", url]],
          qr: url,
          poster: true,
        }}
      />
      {["localhost", "127.0.0.1"].includes(location.hostname) && (
        <p className="small">
          This address works on this computer only. Print from the hosted site
          for phone check-in.
        </p>
      )}
    </Modal>
  );
}
export function Scanner({
  doctors,
  run,
  close,
}: {
  doctors: Summary[];
  run: Run;
  close: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [feedback, set] = useState(
      "Point your camera at the patient’s QR code.",
    ),
    [attempt, retry] = useState(0),
    [done, finish] = useState(false);
  const scan = useRef<(raw: string) => Promise<boolean>>(async () => false),
    busy = useRef(false);
  useEffect(() => {
    scan.current = async (raw) => {
      if (busy.current) return false;
      const match = raw.trim().match(/(?:^|\/)([a-f0-9]{32})$/i);
      const key = match?.[1]?.toLowerCase();
      const doc = doctors.find((q) => q.visits?.some((t) => t.key === key)),
        visit = doc?.visits?.find((v) => v.key === key);
      if (!doc || !visit) {
        const planned =
          key &&
          doctors.flatMap((d) => d.upcoming || []).find((v) => v.key === key);
        set(
          planned
            ? "Scheduled for " +
                visitLabel(planned.visitDate!, planned.slot) +
                ". Check in when the slot starts."
            : "Token not found in today’s queues.",
        );
        return false;
      }
      if (visit.status === "expired") {
        set("Token expired. A new booking is required.");
        return false;
      }
      busy.current = true;
      const ok = await run("check-in", {
        code: doc.code,
        round: doc.round,
        key,
      });
      if (ok) {
        set(
          number(visit.number) +
            " · " +
            visit.name +
            " checked in for room " +
            doc.room,
        );
        finish(true);
      } else {
        set("Check the token status and retry.");
        busy.current = false;
      }
      return true;
    };
  }, [run, doctors]);
  useEffect(() => {
    if (done) return;
    let stream: MediaStream | undefined,
      stopped = false,
      id = 0;
    function stop() {
      stopped = true;
      clearTimeout(id);
      stream?.getTracks().forEach((t) => t.stop());
    }
    async function open() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (stopped || !video.current) {
          stop();
          return;
        }
        const el = video.current;
        el.srcObject = stream;
        await el.play();
        const { default: decode } = await import("jsqr");
        const canvas = document.createElement("canvas"),
          ctx = canvas.getContext("2d", { willReadFrequently: true })!;
        async function read() {
          if (stopped) return;
          if (el.videoWidth > 0 && el.videoHeight > 0) {
            canvas.width = Math.min(el.videoWidth, 740);
            canvas.height = Math.floor(
              (canvas.width * el.videoHeight) / el.videoWidth,
            );
            ctx.drawImage(el, 0, 0, canvas.width, canvas.height);
            const qr = decode(
              ctx.getImageData(0, 0, canvas.width, canvas.height).data,
              canvas.width,
              canvas.height,
            );
            if (qr && (await scan.current(qr.data))) {
              stop();
              return;
            }
          }
          if (!stopped) id = window.setTimeout(read, 330);
        }
        await read();
      } catch {
        if (!stopped) set("No camera available. Paste the code or link below.");
        stop();
      }
    }
    void open();
    return stop;
  }, [attempt, done]);
  return (
    <Modal title="Check in a patient" close={close}>
      {!done && (
        <video muted autoPlay playsInline ref={video} className="scanner" />
      )}
      <p role="status">{feedback}</p>
      {done ? (
        <button
          className="primary"
          onClick={() => {
            busy.current = false;
            finish(false);
            set("Scan the next token.");
            retry((v) => v + 1);
          }}
        >
          <ScanLine />
          Scan next
        </button>
      ) : (
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            void scan.current(
              String(new FormData(e.currentTarget).get("token")),
            );
          }}
        >
          <label>
            Tracking code or link
            <input name="token" required autoComplete="off" />
          </label>
          <button className="primary">
            <Camera />
            Check in
          </button>
        </form>
      )}
    </Modal>
  );
}
