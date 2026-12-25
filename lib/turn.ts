import type { Summary, Ticket } from "./clinic";
export function turn(
  q: Pick<Summary, "waiting" | "paused"> & { served?: number | null },
  visit: Pick<Ticket, "number" | "status">,
) {
  if (visit.status === "called") return "called";
  if (q.paused || visit.status !== "waiting") return null;
  const index = q.waiting.indexOf(visit.number);
  if (index === 0) return "next";
  if (index > 0 && index + (q.served ? 1 : 0) === 3) return "three";
  return null;
}
