// The data contract for the deterministic bonus engine.
//
// The engine is PURE: it takes already-fetched rows and returns an allocation.
// It performs no I/O, has no dependencies, and contains no LLM. Every number it
// produces is reproducible from its inputs + params (captured in `paramsHash`).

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
  /** Vendor recurring-definition id. Display/audit only — the slot key is day+time. */
  classTemplateId?: string | null;
  /** Falls back to this when classTemplateId is absent. */
  className?: string | null;
  /** True per-class room capacity (bookable spots). null/0 → excluded from the
   *  capacity mean (never divided) and counted by the capacity audit. */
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
  /** ON: instructors below `minClasses` are ineligible for the pool. */
  minClassesGuard: boolean;
  /** ON: instructors below `minMembers` distinct members are excluded from the
   *  pool (their retention is noise — one no-show swings it). OFF: flag only. */
  minMembersGuard: boolean;
}

export type PoolMode = "fixed_dollar" | "percent_of_payroll";

/**
 * How the capacity metric is measured.
 * - "absolute_fill" (default): mean attendance ÷ room capacity. The bar is the
 *   physical seats in the room, not the instructor's own past — an instructor
 *   who owns a slot for years scores on how full they keep it, and tenure
 *   helps instead of trapping them.
 * - "vs_slot_history": mean of fill ÷ the slot's trailing-window MEDIAN fill
 *   (pooled across all instructors who taught that day+time). Only fair where
 *   slots genuinely rotate — where one instructor owns a slot they become
 *   their own baseline (the engine diagnoses this, see SlotDiagnostic).
 */
export type CapacityMode = "absolute_fill" | "vs_slot_history";

/** How the allocation bar is set: the cohort's median score, or a fixed value. */
export type ThresholdMode = "cohort_median" | "fixed_value";

/** All tunable inputs. The *definitions* are fixed; everything here is a param. */
export interface EngineParams {
  /** Fixed-dollar pool, OR (in percent_of_payroll mode) a percentage value. */
  pool: number;
  poolMode: PoolMode;
  /** Floor toggle (percent_of_payroll mode only). Default OFF. */
  poolFloorEnabled: boolean;
  /** Minimum pool in dollars when the floor is on. */
  poolFloorDollars: number;
  /** Cap toggle (percent_of_payroll mode only). Default ON — the hard outer
   *  bound: P = min(max(raw, floor_if_on), cap). */
  poolCapEnabled: boolean;
  /** Cap as a percentage of total monthly instructor pay. Default 10. */
  poolCapPercentOfPay: number;
  weightRetention: number;
  weightCapacity: number;
  capacityMode: CapacityMode;
  /** Trailing months of history adapters should fetch for the vs_slot_history
   *  baselines. Declared here (not in the adapters) so it is part of the
   *  params hash: same params ⇒ same math includes the window definition. */
  baselineMonths: number;
  /** Min observations for a slot's own median to be trusted before falling
   *  back to the studio-wide median. */
  minBaselineObs: number;
  thresholdMode: ThresholdMode;
  /** The fixed bar, used only when thresholdMode = "fixed_value". */
  thresholdValue: number;
  /** Flat pay per delivered class (display only — does not affect bonus math). */
  payPerClass: number;
  /** Superannuation rate, e.g. 0.115. Display only. */
  superRate: number;
  /** Instructors below this class count are flagged and (if guard on) ineligible. */
  minClasses: number;
  /** Instructors below this many distinct members are flagged and (if guard on)
   *  excluded from the pool. */
  minMembers: number;
  levers: LeverFlags;
  /** Per-staff pay-per-class overrides (until pay rates live in the source). */
  payRateOverrides: Record<string, number>;
  /** Staff ids to drop entirely — their classes/attendance leave the input, so
   *  they neither score, earn, nor pollute the slot baselines. */
  excludeStaffIds: string[];
}

/** Caller-facing params — every field optional; merged over DEFAULT_PARAMS. */
export type EngineParamsInput = Partial<Omit<EngineParams, "levers">> & {
  levers?: Partial<LeverFlags>;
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
   * Trailing history window (`baselineMonths`) used to build the slot-median
   * fill baselines. Only consulted in vs_slot_history mode. Defaults to period
   * P itself, with the run note `baseline_window_is_period` so the fallback is
   * never silent.
   */
  baselineClasses?: ClassRow[];
  params: EngineParamsInput;
}

/** How specific the slot comparison was for a vs_slot_history score. */
export type BaselineTier = "exact_slot" | "studio_median";

/** Diagnostics for one observed day+time slot in the baseline window. */
export interface SlotDiagnostic {
  /** "weekday|hour", e.g. "1|6" = Mondays 06:00. */
  slotKey: string;
  /** Human label, e.g. "Mon 06:00". */
  slotLabel: string;
  /** Capacity>0 classes observed in the window. */
  observations: number;
  medianFill: number;
  dominantInstructorId: string | null;
  dominantInstructorName: string | null;
  /** Share of the slot's observations taught by the dominant instructor. */
  dominantShare: number;
  /** True when one instructor supplies ≥ SLOT_OWNERSHIP_SHARE of a usable
   *  slot's history — vs_slot_history is unfair there (self-baseline). */
  owned: boolean;
}

/** The pool resolution working — shown to the owner before allocation, every run. */
export interface PoolResolution {
  poolMode: PoolMode;
  /** Σ classes × (payPerClass × (1 + super)), overrides applied. */
  totalBasePayDollars: number;
  /** The pool before floor/cap: the fixed dollars, or pct × total pay. */
  rawPoolDollars: number;
  /** Floor/cap are percent_of_payroll levers; both read false in fixed mode. */
  floorEnabled: boolean;
  floorDollars: number;
  /** The floor rule engaged (raw < floor). The cap may still win above it. */
  floorApplied: boolean;
  capEnabled: boolean;
  capPercentOfPay: number;
  /** The cap in dollars (null when the cap is inactive). */
  capDollars: number | null;
  /** The cap clamped the pool. */
  capApplied: boolean;
  /** P = min( max(raw, floor_if_on), cap_if_on ). Cap is the hard outer bound. */
  finalPoolDollars: number;
  /** Config conflict: the floor is set above the cap — the cap won. */
  floorExceedsCap: boolean;
}

export type CapacityAuditReason = "high_missing_capacity" | "single_capacity_value";

/**
 * Dataset-level capacity sanity check. Fill scores are meaningless unless
 * `capacity` is the true per-class room capacity — a blanket studio number or
 * missing values must stop the run visibly, not silently skew it.
 */
export interface CapacityAudit {
  totalClasses: number;
  /** Classes with null/0 capacity in period P. */
  missingCapacityClasses: number;
  /** 0..100. */
  missingCapacityPct: number;
  /** Sorted distinct positive capacities seen (truncated to 20 for display). */
  distinctCapacities: number[];
  /** Distinct class types (template id, falling back to name). */
  distinctClassTypes: number;
  suspect: boolean;
  reasons: CapacityAuditReason[];
}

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
  /** Real fill %, for display (both modes). null when no capacity>0 classes. */
  capacityPct: number | null;
  /** The capacity metric before ranking: mean fill (absolute_fill) or mean
   *  fill÷slot-median (vs_slot_history, 1.0 = matching the slot's usual). */
  capacityScoreRaw: number | null;
  /** Blended 0–1 score: each metric min-max ranked across the cohort, then
   *  mixed by weight. 1 = this month's best on both, 0 = lowest on both. */
  score: number;
  aboveThreshold: boolean;
  /** max(0, score − threshold): the distance above the bar that sets their
   *  pro-rata share. 0 for guard-excluded instructors. */
  eligibleWeight: number;
  /** Pro-rata share of the pool, in dollars (2dp). 0 at/below the bar. */
  bonusDollars: number;

  // --- drill-down / audit (not in the headline table) ---
  /** Bodies drawn above the slot's median headcount, summed over X's classes.
   *  vs_slot_history mode only; null in absolute_fill. */
  drawAboveSlot: number | null;
  drawAboveSlotPerClass: number | null;
  /** Min-max position of retention across the cohort (0 = lowest, 1 = highest). */
  retNorm: number | null;
  /** Min-max position of the capacity metric across the cohort. */
  capNorm: number | null;
  population: number;
  retained: number;
  excludedZeroCapacity: number;
  /** Coarsest baseline tier used across X's classes (vs_slot_history only). */
  baselineTier: BaselineTier | null;
  basePayDollars: number;
  flags: string[];
}

export interface BonusResult {
  periodLabel: string;
  /** The pool actually distributed — poolResolution.finalPoolDollars. */
  pool: number;
  poolMode: PoolMode;
  capacityMode: CapacityMode;
  weights: { retention: number; capacity: number };
  levers: LeverFlags;
  /** The resolved bar: the cohort median score, or the fixed value. */
  threshold: { mode: ThresholdMode; value: number };
  /** The pool working — display this before the allocation, every run. */
  poolResolution: PoolResolution;
  capacityAudit: CapacityAudit;
  /** Slots one instructor owns (vs_slot_history only; empty otherwise). */
  ownedSlots: SlotDiagnostic[];
  rows: BonusResultRow[];
  /** Σ of bonusDollars — reconciles to `pool` whenever ≥1 instructor clears the bar. */
  poolAllocated: number;
  poolUnallocated: number;
  /** Stable hash of all params + levers — same hash ⇒ same math. */
  paramsHash: string;
  /** Non-fatal notes about the run as a whole (see NOTE_MEANINGS). */
  notes: string[];
}
