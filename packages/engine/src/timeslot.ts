// Deterministic slot identity for the optional "vs slot history" capacity mode.
// A slot is a day-of-week + hour: Mon 06:00 is its own slot, distinct from
// Fri 06:00 — different days are never pooled (locked spec).

import type { ClassRow } from "./types.js";

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Slot identity: day-of-week + hour. e.g. "1|6" = Mondays at 06:00. */
export function slotKey(c: Pick<ClassRow, "weekday" | "hour">): string {
  return `${c.weekday}|${c.hour}`;
}

/** Human label for a slot, e.g. "Mon 06:00". */
export function slotLabel(weekday: number, hour: number): string {
  const day = DAY_NAMES[weekday] ?? `d${weekday}`;
  return `${day} ${String(hour).padStart(2, "0")}:00`;
}
