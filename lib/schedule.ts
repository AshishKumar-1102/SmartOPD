// SmartOPD's demo clinics share one calendar. India observes UTC+05:30 all year.
export const daysAhead = 14;
export const slots = [
  "09:00",
  "10:00",
  "11:00",
  "12:00",
  "13:00",
  "14:00",
  "15:00",
  "16:00",
];
export function lastDate(day: string) {
  return new Date(Date.parse(day + "T00:00:00Z") + daysAhead * 86400000)
    .toISOString()
    .slice(0, 10);
}
export function startTime(day: string, slot: string) {
  return Date.parse(day + "T" + slot + ":00+05:30");
}
export function slotLabel(slot: string) {
  const hour = Number(slot.slice(0, 2));
  const label = (n: number) => String(n % 12 || 12) + (n < 12 ? " AM" : " PM");
  return label(hour) + " – " + label(hour + 1);
}
export function visitLabel(day: string, slot?: string, hi = false) {
  const date = new Date(day + "T12:00:00+05:30").toLocaleDateString(
    hi ? "hi-IN" : "en-IN",
    {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "short",
      year: "numeric",
    },
  );
  return date + (slot ? " · " + slotLabel(slot) + " IST" : "");
}
// Slots are half-open one-hour windows. Once a consultation is confirmed
// it can finish normally, even if the next slot has started.
export function slotExpired(
  visit: { visitDate?: string; slot?: string; status: string; responded?: number },
  now: number,
) {
  return !!visit.visitDate && !!visit.slot &&
    (["scheduled", "waiting", "skipped", "missed"].includes(visit.status) ||
      (visit.status === "called" && !visit.responded)) &&
    now >= startTime(visit.visitDate, visit.slot) + 3600000;
}
