// The deterministic bonus engine — the single source of truth for the math.
//
// computeBonus(input) is pure: same inputs + params ⇒ identical output, captured
// in `paramsHash`. No I/O, no randomness, no LLM. This is the artifact trust
// rests on; the phone Go tool re-implements the same arithmetic and is held to
// these fixtures in CI.
//
// Pipeline: exclusions → capacity audit → raw metrics (retention rate; fill or
// fill-vs-slot-median) → min-max rank across the eligible cohort → weighted
// blend → bar (cohort median or fixed) → pool resolution (raw → floor → cap)
// → pro-rata by distance above the bar, reconciled to the cent.

import type {
  EngineInput,
  BonusResult,
  BonusResultRow,
  EngineParams,
  BaselineTier,
  CapacityAudit,
  CapacityAuditReason,
  PoolResolution,
  SlotDiagnostic,
} from "./types.js";
import { withDefaults } from "./params.js";
import { buildFillBaselines, median } from "./baseline.js";
import { slotKey } from "./timeslot.js";
import { allocatePoolCents, dollarsToCents, centsToDollars } from "./prorata.js";
import { stableHash } from "./hash.js";

const mean = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const TIER_RANK: Record<BaselineTier, number> = { exact_slot: 1, studio_median: 2 };

/** Capacity-audit trip wires (named so tests and docs can cite them). */
export const AUDIT_MAX_MISSING_CAPACITY_PCT = 10;
/** A single capacity value across at least this many class types suggests a
 *  blanket studio number, not per-room capacity. */
export const AUDIT_MIN_CLASS_TYPES_FOR_BLANKET = 3;

interface Working {
  id: string;
  name: string;
  classCount: number;
  totalAttendances: number;
  avgCapacity: number | null;
  /** Plain mean fill (display in both modes). */
  capacityRaw: number | null;
  /** The capacity metric that gets ranked: fill, or fill÷slot-median. */
  capacityScoreRaw: number | null;
  retentionRaw: number | null;
  population: number;
  retained: number;
  excludedZeroCapacity: number;
  drawAboveSlot: number | null;
  baselineTier: BaselineTier | null;
  retNorm: number | null;
  capNorm: number | null;
  score: number | null;
  eligibleWeight: number;
  basePay: number;
  flags: string[];
}

export function computeBonus(input: EngineInput): BonusResult {
  const params = withDefaults(input.params);
  if (!params.levers.retention && !params.levers.capacity) {
    throw new Error("At least one of the retention/capacity levers must be on.");
  }
  const notes: string[] = [];

  // Excluded staff leave the input entirely — they don't score, earn, or
  // pollute the slot baselines.
  const excluded = new Set(params.excludeStaffIds);
  const classes = input.classes.filter((c) => !excluded.has(c.instructorStaffId));
  const keptIds = new Set(classes.map((c) => c.classSessionId));
  const attendance = input.attendance.filter((a) => keptIds.has(a.classSessionId));
  const returnedP = new Set(input.returnedMemberIds);

  // --- Capacity audit (dataset-level, before any per-instructor math) ---
  const capacityAudit = auditCapacity(classes);

  // --- Slot baselines (vs_slot_history mode only) ---
  const vsMode = params.capacityMode === "vs_slot_history";
  const baselineClasses = (input.baselineClasses ?? input.classes).filter((c) => !excluded.has(c.instructorStaffId));
  const baselines = vsMode ? buildFillBaselines(baselineClasses, params.minBaselineObs) : null;
  const ownedSlots: SlotDiagnostic[] = baselines ? baselines.slots.filter((s) => s.owned) : [];
  if (vsMode && !input.baselineClasses) notes.push("baseline_window_is_period");

  // Group P classes by instructor (preserve first-seen order for stable output).
  const classById = new Map<string, (typeof classes)[number]>();
  const order: string[] = [];
  const byInstructor = new Map<string, typeof classes>();
  const names = new Map<string, string>();
  for (const c of classes) {
    classById.set(c.classSessionId, c);
    if (!byInstructor.has(c.instructorStaffId)) {
      byInstructor.set(c.instructorStaffId, []);
      order.push(c.instructorStaffId);
      names.set(c.instructorStaffId, c.instructorName);
    }
    byInstructor.get(c.instructorStaffId)!.push(c);
  }

  // Retention population/retained per instructor (member-based, business-level).
  const pop = new Map<string, Set<string>>();
  const ret = new Map<string, Set<string>>();
  for (const a of attendance) {
    const c = classById.get(a.classSessionId);
    if (!c) continue;
    const iid = c.instructorStaffId;
    if (!pop.has(iid)) {
      pop.set(iid, new Set());
      ret.set(iid, new Set());
    }
    pop.get(iid)!.add(a.memberId);
    if (returnedP.has(a.memberId)) ret.get(iid)!.add(a.memberId);
  }

  const working: Working[] = order.map((id) => {
    const xClasses = byInstructor.get(id)!;
    const flags: string[] = [];
    const classCount = xClasses.length;
    const totalAttendances = xClasses.reduce((s, c) => s + c.attendedCount, 0);

    // --- Capacity (raw fill, display in both modes) ---
    const capClasses = xClasses.filter((c) => c.capacity && c.capacity > 0);
    const excludedZeroCapacity = classCount - capClasses.length;
    const avgCapacity = capClasses.length ? mean(capClasses.map((c) => c.capacity as number)) : null;
    const capacityRaw = capClasses.length ? mean(capClasses.map((c) => c.attendedCount / (c.capacity as number))) : null;
    if (capacityRaw === null) flags.push("no_capacity_data");

    // --- The capacity metric per mode ---
    let capacityScoreRaw: number | null;
    let drawAboveSlot: number | null = null;
    let baselineTier: BaselineTier | null = null;
    if (!vsMode) {
      // Absolute fill: the bar is the physical seats in the room.
      capacityScoreRaw = capacityRaw;
    } else {
      const ratios: number[] = [];
      const tiers: BaselineTier[] = [];
      let draw = 0;
      let drawObs = 0;
      for (const c of capClasses) {
        const b = baselines!.resolve(c);
        if (!b || b.fill <= 0) continue;
        ratios.push(c.attendedCount / (c.capacity as number) / b.fill);
        tiers.push(b.tier);
        draw += c.attendedCount - b.headcount;
        drawObs++;
      }
      capacityScoreRaw = ratios.length ? mean(ratios) : null;
      drawAboveSlot = drawObs ? draw : null;
      baselineTier = tiers.length
        ? tiers.reduce((coarsest, t) => (TIER_RANK[t] > TIER_RANK[coarsest] ? t : coarsest), tiers[0])
        : null;
      if (tiers.includes("studio_median")) flags.push("capacity_baseline_fallback");
      if (capacityRaw !== null && capacityScoreRaw === null) flags.push("no_capacity_baseline");
      // Self-baseline warning: they taught a slot whose history is mostly theirs.
      const taught = new Set(xClasses.map((c) => slotKey(c)));
      if (ownedSlots.some((s) => s.dominantInstructorId === id && taught.has(s.slotKey))) {
        flags.push("own_slot_baseline");
      }
    }

    // --- Retention (raw, business-level) ---
    const population = pop.get(id)?.size ?? 0;
    const retained = ret.get(id)?.size ?? 0;
    const retentionRaw = population > 0 ? retained / population : null;
    if (retentionRaw === null) flags.push("no_population_data");

    // --- Guardrails ---
    if (params.levers.minClassesGuard && classCount < params.minClasses) flags.push("tiny_denominator");
    if (population < params.minMembers) flags.push("below_member_floor");

    const payPerClass = params.payRateOverrides[id] ?? params.payPerClass;
    const basePay = classCount * payPerClass * (1 + params.superRate);

    return {
      id,
      name: names.get(id) ?? id,
      classCount,
      totalAttendances,
      avgCapacity,
      capacityRaw,
      capacityScoreRaw,
      retentionRaw,
      population,
      retained,
      excludedZeroCapacity,
      drawAboveSlot,
      baselineTier,
      retNorm: null,
      capNorm: null,
      score: null,
      eligibleWeight: 0,
      basePay,
      flags,
    };
  });

  // --- Pool eligibility (the cohort that sets the ruler and the bar) ---
  const guardEligible = (w: Working): boolean => {
    if (params.levers.minClassesGuard && w.classCount < params.minClasses) return false;
    if (params.levers.minMembersGuard && w.population < params.minMembers) return false;
    return true;
  };
  const cohort = working.filter(guardEligible);

  // --- Min-max rank each metric across the cohort ---
  // Guard-excluded rows still get display norms against the cohort's ruler,
  // clamped to [0,1] — noisy rows must not stretch it (that noise is exactly
  // what the member floor exists to remove).
  const retRange = rangeOf(cohort.map((w) => w.retentionRaw));
  const capRange = rangeOf(cohort.map((w) => w.capacityScoreRaw));
  if (retRange && retRange.max === retRange.min) notes.push("retention_no_spread");
  if (capRange && capRange.max === capRange.min) notes.push("capacity_no_spread");
  for (const w of working) {
    w.retNorm = minMaxNorm(w.retentionRaw, retRange);
    w.capNorm = minMaxNorm(w.capacityScoreRaw, capRange);
  }

  // --- Blend (per-instructor effective weights; a null metric drops out) ---
  const wR = params.levers.retention ? params.weightRetention : 0;
  const wC = params.levers.capacity ? params.weightCapacity : 0;
  for (const w of working) {
    const useR = wR > 0 && w.retNorm !== null;
    const useC = wC > 0 && w.capNorm !== null;
    const sumW = (useR ? wR : 0) + (useC ? wC : 0);
    if (sumW > 0) {
      w.score = ((useR ? wR * (w.retNorm as number) : 0) + (useC ? wC * (w.capNorm as number) : 0)) / sumW;
    } else {
      w.flags.push("unscored");
    }
    if (params.levers.retention && w.retNorm === null && useC) w.flags.push("capacity_only_fallback");
  }

  // --- The bar: cohort median score, or the owner's fixed value ---
  const cohortScores = cohort.filter((w) => w.score !== null).map((w) => w.score as number);
  const thresholdValue =
    params.thresholdMode === "cohort_median" ? (cohortScores.length ? median(cohortScores) : 0) : params.thresholdValue;

  // Eligible(i) = max(0, score − threshold). Below-bar instructors don't dilute.
  for (const w of working) {
    w.eligibleWeight = w.score !== null && guardEligible(w) ? Math.max(0, w.score - thresholdValue) : 0;
  }

  // --- Pool resolution: P = min( max(raw, floor_if_on), cap_if_on ) ---
  const totalBasePay = working.reduce((s, w) => s + w.basePay, 0);
  const poolResolution = resolvePool(params, totalBasePay);
  const effectivePool = poolResolution.finalPoolDollars;

  // --- Allocate (largest-remainder; Σ bonus == pool whenever anyone clears the bar) ---
  const weights = working.map((w) => w.eligibleWeight);
  const cents = allocatePoolCents(dollarsToCents(effectivePool), weights);
  if (weights.every((x) => x <= 0)) notes.push("no_positive_eligibility_pool_unallocated");

  const rows: BonusResultRow[] = working.map((w, i) => ({
    instructorStaffId: w.id,
    instructorName: w.name,
    classes: w.classCount,
    totalAttendances: w.totalAttendances,
    avgAttendancePerClass: w.classCount > 0 ? round2(w.totalAttendances / w.classCount) : null,
    avgCapacity: w.avgCapacity === null ? null : round2(w.avgCapacity),
    retentionPct: w.retentionRaw === null ? null : round2(w.retentionRaw * 100),
    capacityPct: w.capacityRaw === null ? null : round2(w.capacityRaw * 100),
    capacityScoreRaw: w.capacityScoreRaw === null ? null : round4(w.capacityScoreRaw),
    score: w.score === null ? 0 : round4(w.score),
    aboveThreshold: w.eligibleWeight > 0,
    eligibleWeight: round4(w.eligibleWeight),
    bonusDollars: centsToDollars(cents[i]),
    drawAboveSlot: w.drawAboveSlot === null ? null : round2(w.drawAboveSlot),
    drawAboveSlotPerClass:
      w.drawAboveSlot === null || w.classCount === 0 ? null : round2(w.drawAboveSlot / w.classCount),
    retNorm: w.retNorm === null ? null : round4(w.retNorm),
    capNorm: w.capNorm === null ? null : round4(w.capNorm),
    population: w.population,
    retained: w.retained,
    excludedZeroCapacity: w.excludedZeroCapacity,
    baselineTier: w.baselineTier,
    basePayDollars: round2(w.basePay),
    flags: w.flags,
  }));

  // Stable display order: bonus desc, then score desc, then id asc.
  rows.sort(
    (a, b) => b.bonusDollars - a.bonusDollars || b.score - a.score || a.instructorStaffId.localeCompare(b.instructorStaffId),
  );

  const poolAllocated = centsToDollars(cents.reduce((a, b) => a + b, 0));

  return {
    periodLabel: input.periodLabel,
    pool: poolResolution.finalPoolDollars,
    poolMode: params.poolMode,
    capacityMode: params.capacityMode,
    weights: normaliseWeights(params),
    levers: params.levers,
    threshold: { mode: params.thresholdMode, value: round4(thresholdValue) },
    poolResolution,
    capacityAudit,
    ownedSlots,
    rows,
    poolAllocated,
    poolUnallocated: round2(poolResolution.finalPoolDollars - poolAllocated),
    paramsHash: stableHash(paramsForHash(params)),
    notes,
  };
}

function auditCapacity(classes: EngineInput["classes"]): CapacityAudit {
  const totalClasses = classes.length;
  const missing = classes.filter((c) => !c.capacity || c.capacity <= 0).length;
  const missingPct = totalClasses ? round2((missing / totalClasses) * 100) : 0;
  const distinct = [...new Set(classes.filter((c) => c.capacity && c.capacity > 0).map((c) => c.capacity as number))].sort(
    (a, b) => a - b,
  );
  const classTypes = new Set(classes.map((c) => c.classTemplateId ?? c.className ?? "_")).size;
  const reasons: CapacityAuditReason[] = [];
  if (missingPct > AUDIT_MAX_MISSING_CAPACITY_PCT) reasons.push("high_missing_capacity");
  if (distinct.length === 1 && classTypes >= AUDIT_MIN_CLASS_TYPES_FOR_BLANKET) reasons.push("single_capacity_value");
  return {
    totalClasses,
    missingCapacityClasses: missing,
    missingCapacityPct: missingPct,
    distinctCapacities: distinct.slice(0, 20),
    distinctClassTypes: classTypes,
    suspect: reasons.length > 0,
    reasons,
  };
}

/** The exact resolution order from the spec: P = min( max(raw, floor), cap ).
 *  Floor and cap are percent_of_payroll levers; a fixed-dollar pool is taken
 *  as entered. The cap is the hard outer bound — a floor set above the cap
 *  loses, flagged as `floorExceedsCap`. */
function resolvePool(params: EngineParams, totalBasePay: number): PoolResolution {
  const percentMode = params.poolMode === "percent_of_payroll";
  const rawPool = percentMode ? (params.pool / 100) * totalBasePay : params.pool;
  const floorEnabled = percentMode && params.poolFloorEnabled;
  const capEnabled = percentMode && params.poolCapEnabled;
  const capDollars = capEnabled ? (params.poolCapPercentOfPay / 100) * totalBasePay : null;
  const afterFloor = floorEnabled ? Math.max(rawPool, params.poolFloorDollars) : rawPool;
  const finalPool = capEnabled && capDollars !== null ? Math.min(afterFloor, capDollars) : afterFloor;
  return {
    poolMode: params.poolMode,
    totalBasePayDollars: round2(totalBasePay),
    rawPoolDollars: round2(rawPool),
    floorEnabled,
    floorDollars: round2(params.poolFloorDollars),
    floorApplied: floorEnabled && rawPool < params.poolFloorDollars,
    capEnabled,
    capPercentOfPay: params.poolCapPercentOfPay,
    capDollars: capDollars === null ? null : round2(capDollars),
    capApplied: capEnabled && capDollars !== null && afterFloor > capDollars,
    finalPoolDollars: round2(finalPool),
    floorExceedsCap: floorEnabled && capEnabled && capDollars !== null && params.poolFloorDollars > capDollars,
  };
}

function rangeOf(values: (number | null)[]): { min: number; max: number } | null {
  const xs = values.filter((v): v is number => v !== null);
  if (!xs.length) return null;
  return { min: Math.min(...xs), max: Math.max(...xs) };
}

/** Min-max position on the cohort's ruler. Degenerate ruler (max == min) →
 *  0.5 for everyone: a constant cancels out of `score − median`, and
 *  mid-ruler reads honestly ("no spread") where 1.0 would imply everyone
 *  maxed out. Out-of-cohort values clamp to [0,1]. */
function minMaxNorm(raw: number | null, range: { min: number; max: number } | null): number | null {
  if (raw === null || range === null) return null;
  if (range.max === range.min) return 0.5;
  return Math.min(1, Math.max(0, (raw - range.min) / (range.max - range.min)));
}

function normaliseWeights(p: EngineParams): { retention: number; capacity: number } {
  const wR = p.levers.retention ? p.weightRetention : 0;
  const wC = p.levers.capacity ? p.weightCapacity : 0;
  const sum = wR + wC;
  return sum > 0 ? { retention: round4(wR / sum), capacity: round4(wC / sum) } : { retention: 0, capacity: 0 };
}

/** The exact params that determine the math — hashed as the trust anchor. */
function paramsForHash(p: EngineParams) {
  return {
    pool: p.pool,
    poolMode: p.poolMode,
    poolFloorEnabled: p.poolFloorEnabled,
    poolFloorDollars: p.poolFloorDollars,
    poolCapEnabled: p.poolCapEnabled,
    poolCapPercentOfPay: p.poolCapPercentOfPay,
    weightRetention: p.weightRetention,
    weightCapacity: p.weightCapacity,
    capacityMode: p.capacityMode,
    baselineMonths: p.baselineMonths,
    minBaselineObs: p.minBaselineObs,
    thresholdMode: p.thresholdMode,
    thresholdValue: p.thresholdValue,
    payPerClass: p.payPerClass,
    superRate: p.superRate,
    minClasses: p.minClasses,
    minMembers: p.minMembers,
    levers: p.levers,
    payRateOverrides: p.payRateOverrides,
    excludeStaffIds: [...p.excludeStaffIds].sort(),
  };
}

const round2 = (n: number): number => Math.round(n * 100) / 100;
const round4 = (n: number): number => Math.round(n * 10000) / 10000;
