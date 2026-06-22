// Deterministic timeslot bucketing for the per-slot baseline (the fairness
// control). Bands are declared constants, not learned — so the bucketing is
// reproducible and auditable. A 6am instructor is never scored against a 6pm one.

import type { ClassRow } from "./types.js";

export interface TimeslotConfig {
  /**
   * Hour-band boundaries (ascending, first must be 0, last must be 24). Default
   * mirrors the gym day: early / prime-AM / mid-AM / midday / afternoon /
   * prime-PM / evening / late.
   */
  hourBands: number[];
  /** Weekday indices treated as weekend (0=Sun, 6=Sat). */
  weekendDays: number[];
}

export const DEFAULT_TIMESLOT_CONFIG: TimeslotConfig = {
  hourBands: [0, 6, 8, 10, 12, 16, 18, 20, 24],
  weekendDays: [0, 6],
};

export function dayType(weekday: number, config: TimeslotConfig): "weekday" | "weekend" {
  return config.weekendDays.includes(weekday) ? "weekend" : "weekday";
}

/** Returns the band label for an hour, e.g. 6 → "06-08". */
export function hourBand(hour: number, config: TimeslotConfig): string {
  const bands = config.hourBands;
  for (let i = 0; i < bands.length - 1; i++) {
    if (hour >= bands[i] && hour < bands[i + 1]) {
      return `${pad(bands[i])}-${pad(bands[i + 1])}`;
    }
  }
  // hour === 24 or out of range — clamp into the last band.
  return `${pad(bands[bands.length - 2])}-${pad(bands[bands.length - 1])}`;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** Tier-1 key: the same recurring class at the same day+time ("exact slot"). */
export function exactSlotKey(c: ClassRow): string {
  const cls = c.classTemplateId ?? c.className ?? "_";
  return `${cls}|${c.weekday}|${c.hour}`;
}

/** Tier-2 key: a coarser day-type × hour-band bucket. */
export function bandSlotKey(c: ClassRow, config: TimeslotConfig): string {
  return `${dayType(c.weekday, config)}|${hourBand(c.hour, config)}`;
}
