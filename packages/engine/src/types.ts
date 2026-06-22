// The data contract for the deterministic bonus engine.
//
// The engine is PURE: it takes already-fetched rows and returns an allocation.
// It performs no I/O, has no dependencies, and contains no LLM. Every number it
// produces is reproducible from its inputs + params (captured in `paramsHash`).

import type { TimeslotConfig } from "./timeslot.js";

/** One delivered (non-cancelled) class instance in the scored period P. */
export interface ClassRow {
  classSessionId: string;
  instructorStaffId: string;
  /** Display only — never used as a join key. */
  instructorName: string;
  locationId: string;
  /** 0=Sun .. 6=Sat, computed in the studio timezone. */
  weekday: number;
  /** 0..23, computed in the studio timezone. */
  hour: number;
  /** Vendor recurring-definition id; drives the Tier-1 "exact slot" baseline. */
  classTemplateId?: string | null;
  /** Falls back to this when classTemplateId is absent. */
  className?: string | null;
  /** Bookable spots. null/0 → excluded from the capacity mean (never divided). */
  capacity: number | null;
  /** COUNT of attendance rows with booking_status='attended' for this class. */
  attendedCount: number;
}

/**
 * One member↔class "attended" pairing in period P. Slot + instructor are looked
 * up from the matching ClassRow, so this stays minimal and cannot disagree with
 * the class data.
 */
export interface AttendanceRow {
  memberId: string;
  classSessionId: string;
}

/** Which levers are active. Turning one off changes the model deterministically. */
export interface LeverFlags {
  /** Include the retention metric in the blend. */
  retention: boolean;
  /** Include the capacity metric in the blend. */
  capacity: boolean;
  /** ON: normalise each metric against its per-slot baseline (the fairness
   *  control). OFF: normalise against a flat studio-wide baseline instead. */
  timeslotNormalisation: boolean;
  /** ON: only instructors scoring above baseline share the pool. OFF: everyone
   *  eligible shares pro-rata by score. */
  aboveBaselineCut: boolean;
  /** ON: instructors below `minClasses` are ineligible for the pool. */
  minClassesGuard: boolean;
}

export type PoolMode = "fixed_dollar" | "percent_of_payroll";
export type AboveBaselineMode = "ratio_gt_1" | "blended_gt_studio_mean";

/** All tunable inputs. The *definitions* are fixed; everything here is a param. */
export interface EngineParams {
  /** Fixed-dollar pool, OR (in percent_of_payroll mode) a percentage value. */
  pool: number;
  poolMode: PoolMode;
  weightRetention: number;
  weightCapacity: number;
  /** Flat pay per delivered class (display only — does not affect bonus math). */
  payPerClass: number;
  /** Superannuation rate, e.g. 0.115. Display only. */
  superRate: number;
  levers: LeverFlags;
  timeslot: TimeslotConfig;
  /** Min observations for a baseline tier to be trusted before falling back. */
  minBaselineObs: number;
  /** Instructors below this class count are flagged and (if guard on) ineligible. */
  minClasses: number;
  aboveBaselineMode: AboveBaselineMode;
  /** Per-staff pay-per-class overrides (until pay rates live in the source). */
  payRateOverrides: Record<string, number>;
  /** Staff ids to drop entirely — their classes/attendance leave the input, so
   *  they neither score, earn, nor pollute the per-slot baselines. */
  excludeStaffIds: string[];
}

/** Caller-facing params — every field optional; merged over DEFAULT_PARAMS. */
export type EngineParamsInput = Partial<Omit<EngineParams, "levers" | "timeslot">> & {
  levers?: Partial<LeverFlags>;
  timeslot?: Partial<TimeslotConfig>;
};

/** Everything the engine needs for one allocation. */
export interface EngineInput {
  /** e.g. "2026-05" — the scored period P. Display/audit only. */
  periodLabel: string;
  /** All delivered classes in P. */
  classes: ClassRow[];
  /** Per-member "attended" rows in P. */
  attendance: AttendanceRow[];
  /** Distinct members who attended ANY studio class in P+1 (business-level). */
  returnedMemberIds: string[];
  /**
   * Optional baseline window (the studio's own history used to standardise
   * slots). Defaults to period P itself (self-contained, queryable any month).
   */
  baselineClasses?: ClassRow[];
  baselineAttendance?: AttendanceRow[];
  baselineReturnedMemberIds?: string[];
  params: EngineParamsInput;
}

export type BaselineTier = "exact_slot" | "slot_band" | "studio_mean";

/** One instructor's row in the allocation. */
export interface BonusResultRow {
  instructorStaffId: string;
  instructorName: string;
  /** # delivered classes in P. */
  classes: number;
  /** Total bums-on-seats — sum of attended across X's classes. */
  totalAttendances: number;
  /** Average attendance per class. null when no classes. */
  avgAttendancePerClass: number | null;
  /** Average capacity across X's capacity>0 classes. null when none. */
  avgCapacity: number | null;
  /** Real retention %, for display. null when population = 0. */
  retentionPct: number | null;
  /** Real capacity (fill) %, for display. null when no capacity>0 classes. */
  capacityPct: number | null;
  /** Blended normalised score. 1.0 = at baseline (when normalisation on). */
  score: number;
  aboveBaseline: boolean;
  /** Pro-rata share of the pool, in dollars (2dp). 0 if below baseline. */
  bonusDollars: number;

  // --- drill-down / audit (not in the headline table) ---
  /** Bodies drawn above the slot average, summed over X's classes (the blog's
   *  signature number). null when normalisation off / no baseline. */
  drawAboveSlot: number | null;
  drawAboveSlotPerClass: number | null;
  retNorm: number | null;
  capNorm: number | null;
  expectedRetention: number | null;
  expectedCapacity: number | null;
  population: number;
  retained: number;
  excludedZeroCapacity: number;
  /** Coarsest baseline tier used across X's capacity classes. */
  baselineTier: BaselineTier | null;
  basePayDollars: number;
  flags: string[];
}

export interface BonusResult {
  periodLabel: string;
  /** The effective pool actually distributed (after percent_of_payroll resolution). */
  pool: number;
  poolMode: PoolMode;
  weights: { retention: number; capacity: number };
  levers: LeverFlags;
  rows: BonusResultRow[];
  /** Σ of bonusDollars — reconciles to `pool` whenever ≥1 instructor qualifies. */
  poolAllocated: number;
  poolUnallocated: number;
  /** Stable hash of all params + levers — same hash ⇒ same math. */
  paramsHash: string;
  /** Non-fatal notes about the run as a whole (e.g. no qualifiers). */
  notes: string[];
}
