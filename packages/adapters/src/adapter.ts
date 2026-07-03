// The backend seam. Implement BonusDataAdapter for a new gym system (GymMaster
// via Kula Intelligence, MBO, Wix, a CSV, your own DB) and the engine math is
// unchanged. The adapter's only job is to return the engine's raw inputs for a
// studio + period.

import type { ClassRow, AttendanceRow } from "@bonus-builder/engine";

export interface FetchInputsOptions {
  /** Studio / location identifier (source_external_id for the Kula adapter). */
  locationId: string;
  /** Scored period P (ISO timestamps; end exclusive). */
  periodStart: string;
  periodEndExclusive: string;
  /** Next period P+1, used for business-level retention (ISO; end exclusive). */
  nextPeriodStart: string;
  nextPeriodEndExclusive: string;
}

/** An arbitrary class window — used for the vs_slot_history baseline fetch. */
export interface FetchClassesOptions {
  locationId: string;
  start: string;
  endExclusive: string;
}

/** Exactly the raw inputs computeBonus() needs (baseline defaults to P). */
export interface EngineInputData {
  classes: ClassRow[];
  attendance: AttendanceRow[];
  returnedMemberIds: string[];
}

export interface BonusDataAdapter {
  fetchInputs(opts: FetchInputsOptions): Promise<EngineInputData>;
  /**
   * Classes (with derived attended counts) for an arbitrary window — the
   * trailing `baselineMonths` history that feeds the vs_slot_history fill
   * baselines. Never queries returned members (retention plays no part in the
   * fill baselines). Only called when that mode is on; absolute_fill needs no
   * history. May return [] when the source has no history for the window —
   * callers should then omit `baselineClasses` so the engine's
   * `baseline_window_is_period` note fires.
   */
  fetchClasses(opts: FetchClassesOptions): Promise<ClassRow[]>;
}

/** First-of-month helpers for "give me month YYYY-MM" → P and P+1 ranges. */
export function monthRange(year: number, month1to12: number): { start: string; endExclusive: string } {
  const start = `${year}-${pad(month1to12)}-01T00:00:00`;
  const ny = month1to12 === 12 ? year + 1 : year;
  const nm = month1to12 === 12 ? 1 : month1to12 + 1;
  const endExclusive = `${ny}-${pad(nm)}-01T00:00:00`;
  return { start, endExclusive };
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}
