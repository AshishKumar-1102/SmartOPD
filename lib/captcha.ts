import type { Store } from "./clinic.ts";
import { spoken } from "./spoken.ts";

type Proof = {
  challenge: string;
  tab: string;
  answer: string;
  expires: number;
};
const ttl = 180000;
const random = (max: number) =>
  crypto.getRandomValues(new Uint16Array(1))[0] % max;
const hash = async (text: string) => {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
};

// Render paths on the server. Do not put the solution in text, filenames or markup attributes.
const glyphs = [
  "M10 0C-3 0-3 31 10 31S23 0 10 0Z",
  "M3 7L11 0V31M3 31H19",
  "M1 7C4-4 21-2 19 9Q18 13 1 30H20",
  "M1 4Q9-3 16 2Q25 10 8 15Q24 15 18 26Q12 35 1 28",
  "M15 31V0L0 21H21",
  "M18 0H3L2 14C22 5 27 31 10 31Q4 31 1 28",
  "M16 0C4 3-6 29 9 31C24 33 24 8 4 15",
  "M0 0H20Q10 15 6 31",
  "M10 15C-4 10 1 0 10 0S24 10 10 15C-7 21 1 31 10 31S26 21 10 15Z",
  "M5 31Q20 23 19 9C17-6 0-1 1 9Q2 23 18 15",
];
function image(code: string) {
  let svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="238" height="64" viewBox="0 0 238 64"><rect width="238" height="64" fill="#edf2f6"/>';
  for (let i = 0; i < 80; i++)
    svg +=
      '<circle cx="' +
      random(238) +
      '" cy="' +
      random(64) +
      '" r="1" fill="#aebccc"/>';
  for (let i = 0; i < 6; i++)
    svg +=
      '<path transform="translate(' +
      (14 + i * 38 + random(6)) +
      " " +
      (10 + random(11)) +
      ") rotate(" +
      (random(31) - 15) +
      " 10 15) scale(" +
      (0.9 + random(24) / 100) +
      ' 1.1)" d="' +
      glyphs[Number(code[i])] +
      '" stroke="' +
      ["#183657", "#275553", "#683d29"][random(3)] +
      '" stroke-width="3.7" stroke-linecap="round" stroke-linejoin="round" fill="none"/>';
  for (let i = 0; i < 3; i++)
    svg +=
      '<path d="M0 ' +
      random(64) +
      " Q120 " +
      random(76) +
      " 238 " +
      random(64) +
      '" opacity=".5" stroke="#5e7993" stroke-width="1.2" fill="none"/>';
  return "data:image/svg+xml;base64," + btoa(svg + "</svg>");
}
function audio(code: string) {
  const samples = [...code].map((d) => atob(spoken[Number(d)]));
  const length = samples.reduce((n, s) => n + s.length + 1200, 0);
  const wav = new Uint8Array(length + 44),
    view = new DataView(wav.buffer);
  const label = (at: number, text: string) =>
    wav.set(new TextEncoder().encode(text), at);
  label(0, "RIFF");
  view.setUint32(4, length + 36, true);
  label(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true);
  view.setUint32(28, 8000, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  label(36, "data");
  view.setUint32(40, length, true);
  wav.fill(128, 44);
  let at = 44;
  for (const sample of samples) {
    at += 1200;
    for (let i = 0; i < sample.length; i++) wav[at++] = sample.charCodeAt(i);
  }
  return "data:audio/wav;base64," + btoa(String.fromCharCode(...wav));
}
// Use one bounded row with compare-and-swap. Even an incorrect answer spends the challenge.
async function change<T>(store: Store, fn: (rows: Proof[]) => T) {
  for (let n = 0; n < 10; n++) {
    const row = await store.read("admin-captcha");
    const active: Proof[] = JSON.parse(row?.value || "[]").filter(
      (v: Proof) => v.expires > Date.now(),
    );
    const result = fn(active);
    if (
      await store.commit(
        "admin-captcha",
        row?.revision || 0,
        JSON.stringify(active.slice(-128)),
      )
    )
      return result;
  }
  throw Error("Busy");
}
// The form and the session use the same in-memory tab key. Never rotate a
// shared browser cookie when sending a CAPTCHA, even on overlapping requests.
export async function issue(store: Store, adminKey: string, replace?: unknown) {
  const challenge = crypto.randomUUID();
  const tab = await hash("captcha-tab:" + adminKey);
  const code = Array.from(crypto.getRandomValues(new Uint8Array(6)), (n) =>
    String(n % 10),
  ).join("");
  const proof: Proof = {
    challenge,
    tab,
    answer: await hash("captcha:" + challenge + ":" + adminKey + ":" + code),
    expires: Date.now() + ttl,
  };
  await change(store, (rows) => {
    // Explicit refresh retires only the displayed challenge from this tab.
    const previous = rows.findIndex(
      (r) => r.tab === tab && r.challenge === replace,
    );
    if (previous !== -1) rows.splice(previous, 1);
    rows.push(proof);
  });
  return {
    challenge,
    image: image(code),
    audio: audio(code),
    expiresIn: Math.max(0, proof.expires - Date.now()),
  };
}
export async function verify(
  store: Store,
  adminKey: string,
  challenge: unknown,
  answer: unknown,
): Promise<"stale" | "incorrect" | "ok"> {
  if (typeof challenge !== "string" || !challenge) return "stale";
  const tab = await hash("captcha-tab:" + adminKey);
  // Keep the digits as a string so zeroes at the start survive submission.
  const digits = typeof answer === "string" ? answer.trim() : "";
  const proof = await hash(
    "captcha:" + challenge + ":" + adminKey + ":" + digits,
  );
  return change(store, (rows) => {
    const index = rows.findIndex(
      (c) => c.challenge === challenge && c.tab === tab,
    );
    if (index < 0) return "stale";
    const [item] = rows.splice(index, 1);
    if (item.expires <= Date.now()) return "stale";
    return /^[0-9]{6}$/.test(digits) && item.answer === proof
      ? "ok"
      : "incorrect";
  });
}
