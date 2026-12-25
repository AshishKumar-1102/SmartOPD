import type { Summary, Ticket } from "./clinic";

// Use positions, since priority, cancellations and scheduled arrivals can
// change the order without changing the token numbers.
export function waitingTurn(index: number, serving: boolean) {
  if (index < 0) return null;
  if (index === 0) return "next";
  const ahead = index + Number(serving);
  if (ahead === 2) return "two";
  if (ahead === 3) return "three";
  return null;
}

export function turn(
  q: Pick<Summary, "waiting" | "paused"> & { served?: number | null },
  visit: Pick<Ticket, "number" | "status">,
) {
  if (visit.status === "called") return "called";
  if (q.paused || visit.status !== "waiting") return null;
  return waitingTurn(q.waiting.indexOf(visit.number), q.served != null);
}
