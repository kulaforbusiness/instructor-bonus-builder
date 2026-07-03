// Per-slot fill baselines for the OPTIONAL "vs slot history" capacity mode.
//
// Baseline(slot) = MEDIAN fill for that exact day+time over the trailing
// window, pooled across every instructor who taught it. A slot thinner than
// `minObs` observations falls back to the studio-wide median — visibly, via
// the "studio_median" tier (excluding thin-slot classes instead would silently
// reshape an instructor's class mix toward their long-running slots).
//
// vs-history is only fair where slots genuinely rotate between instructors.
// Where one instructor owns a slot they become their own baseline and score
// ~1.0 regardless of performance — so each slot carries an ownership
// diagnostic the engine and UI surface as a warning.

import type { ClassRow, BaselineTier, SlotDiagnostic } from "./types.js";
import { slotKey, slotLabel } from "./timeslot.js";

/** One instructor supplying at least this share of a usable slot's history
 *  makes the slot "owned" — deliberately a constant, not a param, so the
 *  diagnostic cannot be tuned into silence. */
export const SLOT_OWNERSHIP_SHARE = 0.8;

/** Median of xs (ascending sort; even count → mean of the two middles). NaN when empty. */
export function median(xs: number[]): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export interface ResolvedFillBaseline {
  /** Median fill for the resolved tier. */
  fill: number;
  /** Median attended headcount for the resolved tier (drives "draw above slot"). */
  headcount: number;
  tier: BaselineTier;
}

export interface FillBaselines {
  /** null only when the window has no capacity>0 classes at all. */
  resolve(c: ClassRow): ResolvedFillBaseline | null;
  studioMedianFill: number;
  studioMedianHeadcount: number;
  /** One diagnostic per observed slot, sorted by key for stable output. */
  slots: SlotDiagnostic[];
}

interface Bucket {
  weekday: number;
  hour: number;
  fills: number[];
  headcounts: number[];
  /** instructorStaffId → observation count (for the ownership diagnostic). */
  byInstructor: Map<string, number>;
  names: Map<string, string>;
}

/** Build the slot-median lookup from the baseline-window classes. */
export function buildFillBaselines(baselineClasses: ClassRow[], minObs: number): FillBaselines {
  const buckets = new Map<string, Bucket>();
  const studioFills: number[] = [];
  const studioHeads: number[] = [];

  for (const c of baselineClasses) {
    if (!c.capacity || c.capacity <= 0) continue; // no capacity → no fill observation
    const key = slotKey(c);
    let b = buckets.get(key);
    if (!b) {
      b = { weekday: c.weekday, hour: c.hour, fills: [], headcounts: [], byInstructor: new Map(), names: new Map() };
      buckets.set(key, b);
    }
    b.fills.push(c.attendedCount / c.capacity);
    b.headcounts.push(c.attendedCount);
    b.byInstructor.set(c.instructorStaffId, (b.byInstructor.get(c.instructorStaffId) ?? 0) + 1);
    b.names.set(c.instructorStaffId, c.instructorName);
    studioFills.push(c.attendedCount / c.capacity);
    studioHeads.push(c.attendedCount);
  }

  const studioMedianFill = median(studioFills);
  const studioMedianHeadcount = median(studioHeads);

  const resolvedByKey = new Map<string, ResolvedFillBaseline>();
  const slots: SlotDiagnostic[] = [...buckets.entries()]
    .map(([key, b]) => {
      // Dominant instructor: most observations; ties break by id for determinism.
      const ranked = [...b.byInstructor.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]));
      const [domId, domCount] = ranked[0] ?? [null, 0];
      const usable = b.fills.length >= minObs;
      if (usable) {
        resolvedByKey.set(key, { fill: median(b.fills), headcount: median(b.headcounts), tier: "exact_slot" });
      }
      return {
        slotKey: key,
        slotLabel: slotLabel(b.weekday, b.hour),
        observations: b.fills.length,
        medianFill: median(b.fills),
        dominantInstructorId: domId,
        dominantInstructorName: domId === null ? null : (b.names.get(domId) ?? null),
        dominantShare: b.fills.length ? domCount / b.fills.length : 0,
        // Only a slot that will actually self-baseline (≥ minObs) can be "owned".
        owned: usable && b.fills.length > 0 && domCount / b.fills.length >= SLOT_OWNERSHIP_SHARE,
      };
    })
    .sort((a, b) => a.slotKey.localeCompare(b.slotKey));

  const resolve = (c: ClassRow): ResolvedFillBaseline | null => {
    const exact = resolvedByKey.get(slotKey(c));
    if (exact) return exact;
    if (Number.isNaN(studioMedianFill)) return null;
    return { fill: studioMedianFill, headcount: studioMedianHeadcount, tier: "studio_median" };
  };

  return { resolve, studioMedianFill, studioMedianHeadcount, slots };
}
