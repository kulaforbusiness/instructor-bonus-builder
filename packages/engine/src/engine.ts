// The deterministic bonus engine — the single source of truth for the math.
//
// computeBonus(input) is pure: same inputs + params ⇒ identical output, captured
// in `paramsHash`. No I/O, no randomness, no LLM. This is the artifact trust
// rests on; the phone Go tool re-implements the same arithmetic and is held to
// these fixtures in CI.

import type {
  EngineInput,
  BonusResult,
  BonusResultRow,
  EngineParams,
  BaselineTier,
} from "./types.js";
import { withDefaults } from "./params.js";
import { buildBaselines } from "./baseline.js";
import { allocatePoolCents, dollarsToCents, centsToDollars } from "./prorata.js";
import { stableHash } from "./hash.js";

const mean = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const TIER_RANK: Record<BaselineTier, number> = { exact_slot: 1, slot_band: 2, studio_mean: 3 };

interface Working {
  id: string;
  name: string;
  classCount: number;
  totalAttendances: number;
  avgCapacity: number | null;
  capacityRaw: number | null;
  retentionRaw: number | null;
  population: number;
  retained: number;
  excludedZeroCapacity: number;
  capNorm: number | null;
  retNorm: number | null;
  expectedCapacity: number | null;
  expectedRetention: number | null;
  drawAboveSlot: number | null;
  baselineTier: BaselineTier | null;
  score: number | null;
  basePay: number;
  flags: string[];
}

export function computeBonus(input: EngineInput): BonusResult {
  const params = withDefaults(input.params);
  if (!params.levers.retention && !params.levers.capacity) {
    throw new Error("At least one of the retention/capacity levers must be on.");
  }

  // Excluded staff leave the input entirely — they don't score, earn, or
  // pollute the per-slot baselines.
  const excluded = new Set(params.excludeStaffIds);
  const classes = input.classes.filter((c) => !excluded.has(c.instructorStaffId));
  const keptIds = new Set(classes.map((c) => c.classSessionId));
  const attendance = input.attendance.filter((a) => keptIds.has(a.classSessionId));

  const baselineClasses = (input.baselineClasses ?? input.classes).filter((c) => !excluded.has(c.instructorStaffId));
  const baseKeptIds = new Set(baselineClasses.map((c) => c.classSessionId));
  const baselineAttendance = (input.baselineAttendance ?? input.attendance).filter((a) => baseKeptIds.has(a.classSessionId));
  const returnedP = new Set(input.returnedMemberIds);
  const baselineReturned = input.baselineReturnedMemberIds
    ? new Set(input.baselineReturnedMemberIds)
    : returnedP;

  const baselines = buildBaselines(baselineClasses, baselineAttendance, baselineReturned, params);
  const normalise = params.levers.timeslotNormalisation;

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

    // --- Attendance numbers + class makeup ---
    const totalAttendances = xClasses.reduce((s, c) => s + c.attendedCount, 0);

    // --- Capacity (raw) ---
    const capClasses = xClasses.filter((c) => c.capacity && c.capacity > 0);
    const excludedZeroCapacity = classCount - capClasses.length;
    const avgCapacity = capClasses.length ? mean(capClasses.map((c) => c.capacity as number)) : null;
    const capacityRaw = capClasses.length ? mean(capClasses.map((c) => c.attendedCount / (c.capacity as number))) : null;
    if (capacityRaw === null) flags.push("no_capacity_data");

    // --- Retention (raw, business-level) ---
    const population = pop.get(id)?.size ?? 0;
    const retained = ret.get(id)?.size ?? 0;
    const retentionRaw = population > 0 ? retained / population : null;
    if (retentionRaw === null) flags.push("no_population_data");

    // --- Expected (per-slot baseline, or flat studio baseline) ---
    let expectedCapacity: number | null;
    let expectedRetention: number | null;
    let drawAboveSlot: number | null;
    let baselineTier: BaselineTier | null = null;

    if (normalise) {
      const resolved = xClasses.map((c) => ({ c, b: baselines.resolve(c) }));
      const capRes = resolved.filter(({ c }) => c.capacity && c.capacity > 0);
      expectedCapacity = capRes.length ? mean(capRes.map((r) => r.b.capacity)) : null;
      expectedRetention = resolved.length ? mean(resolved.map((r) => r.b.retention)) : null;
      drawAboveSlot = resolved.reduce((s, r) => s + (r.c.attendedCount - r.b.attended), 0);
      // Coarsest capacity tier used across X's capacity classes.
      const tiers = capRes.map((r) => r.b.capacityTier);
      baselineTier = tiers.length
        ? tiers.reduce((coarsest, t) => (TIER_RANK[t] > TIER_RANK[coarsest] ? t : coarsest), tiers[0])
        : null;
    } else {
      expectedCapacity = Number.isNaN(baselines.studioCapacity) ? null : baselines.studioCapacity;
      expectedRetention = Number.isNaN(baselines.studioRetention) ? null : baselines.studioRetention;
      drawAboveSlot = Number.isNaN(baselines.studioAttended)
        ? null
        : xClasses.reduce((s, c) => s + (c.attendedCount - baselines.studioAttended), 0);
    }

    // --- Normalise ---
    const capNorm =
      capacityRaw !== null && expectedCapacity !== null && expectedCapacity > 0 ? capacityRaw / expectedCapacity : null;
    const retNorm =
      retentionRaw !== null && expectedRetention !== null && expectedRetention > 0
        ? retentionRaw / expectedRetention
        : null;
    if (capacityRaw !== null && capNorm === null) flags.push("no_capacity_baseline");
    if (retentionRaw !== null && retNorm === null) flags.push("no_retention_baseline");

    // --- Blend (per-instructor effective weights; a null metric drops out) ---
    const wR = params.levers.retention ? params.weightRetention : 0;
    const wC = params.levers.capacity ? params.weightCapacity : 0;
    const useR = wR > 0 && retNorm !== null;
    const useC = wC > 0 && capNorm !== null;
    const sumW = (useR ? wR : 0) + (useC ? wC : 0);
    let score: number | null = null;
    if (sumW > 0) {
      score = ((useR ? wR * (retNorm as number) : 0) + (useC ? wC * (capNorm as number) : 0)) / sumW;
    } else {
      flags.push("unscored");
    }
    if (params.levers.retention && retNorm === null && useC) flags.push("capacity_only_fallback");

    const drawNullable = classCount > 0 ? drawAboveSlot : null;
    const payPerClass = params.payRateOverrides[id] ?? params.payPerClass;
    const basePay = classCount * payPerClass * (1 + params.superRate);

    if (params.levers.minClassesGuard && classCount < params.minClasses) flags.push("tiny_denominator");
    else if (population > 0 && population < 5) flags.push("tiny_population");

    return {
      id,
      name: names.get(id) ?? id,
      classCount,
      totalAttendances,
      avgCapacity,
      capacityRaw,
      retentionRaw,
      population,
      retained,
      excludedZeroCapacity,
      capNorm,
      retNorm,
      expectedCapacity,
      expectedRetention,
      drawAboveSlot: drawNullable,
      baselineTier,
      score,
      basePay,
      flags,
    };
  });

  // --- Eligibility + above-baseline qualification ---
  const eligible = (w: Working): boolean => {
    if (w.score === null) return false;
    if (params.levers.minClassesGuard && w.classCount < params.minClasses) return false;
    return true;
  };

  const scored = working.filter((w) => w.score !== null);
  const meanScore = scored.length ? mean(scored.map((w) => w.score as number)) : 0;

  const qualifies = (w: Working): boolean => {
    if (!eligible(w)) return false;
    const s = w.score as number;
    if (!params.levers.aboveBaselineCut) return true;
    return params.aboveBaselineMode === "blended_gt_studio_mean" ? s > meanScore : s > 1.0;
  };

  const weightFor = (w: Working): number => {
    const s = w.score as number;
    if (!params.levers.aboveBaselineCut) return s;
    return params.aboveBaselineMode === "blended_gt_studio_mean" ? s - meanScore : s - 1.0;
  };

  // --- Pool resolution (fixed dollar, or percent of payroll) ---
  const totalBasePay = working.reduce((s, w) => s + w.basePay, 0);
  const effectivePool =
    params.poolMode === "percent_of_payroll" ? (params.pool / 100) * totalBasePay : params.pool;

  // --- Allocate ---
  const qualifiers = working.filter(qualifies);
  const weights = qualifiers.map(weightFor);
  const cents = allocatePoolCents(dollarsToCents(effectivePool), weights);
  const bonusById = new Map<string, number>();
  qualifiers.forEach((w, i) => bonusById.set(w.id, cents[i]));

  const notes: string[] = [];
  if (qualifiers.length === 0) notes.push("no_qualifiers_pool_unallocated");

  const rows: BonusResultRow[] = working.map((w) => {
    const bonusCents = bonusById.get(w.id) ?? 0;
    return {
      instructorStaffId: w.id,
      instructorName: w.name,
      classes: w.classCount,
      totalAttendances: w.totalAttendances,
      avgAttendancePerClass: w.classCount > 0 ? round2(w.totalAttendances / w.classCount) : null,
      avgCapacity: w.avgCapacity === null ? null : round2(w.avgCapacity),
      retentionPct: w.retentionRaw === null ? null : round2(w.retentionRaw * 100),
      capacityPct: w.capacityRaw === null ? null : round2(w.capacityRaw * 100),
      score: w.score === null ? 0 : round4(w.score),
      aboveBaseline: qualifies(w),
      bonusDollars: centsToDollars(bonusCents),
      drawAboveSlot: w.drawAboveSlot === null ? null : round2(w.drawAboveSlot),
      drawAboveSlotPerClass: w.drawAboveSlot === null || w.classCount === 0 ? null : round2(w.drawAboveSlot / w.classCount),
      retNorm: w.retNorm === null ? null : round4(w.retNorm),
      capNorm: w.capNorm === null ? null : round4(w.capNorm),
      expectedRetention: w.expectedRetention === null ? null : round4(w.expectedRetention),
      expectedCapacity: w.expectedCapacity === null ? null : round4(w.expectedCapacity),
      population: w.population,
      retained: w.retained,
      excludedZeroCapacity: w.excludedZeroCapacity,
      baselineTier: w.baselineTier,
      basePayDollars: round2(w.basePay),
      flags: w.flags,
    };
  });

  // Stable display order: bonus desc, then score desc, then id asc.
  rows.sort(
    (a, b) => b.bonusDollars - a.bonusDollars || b.score - a.score || a.instructorStaffId.localeCompare(b.instructorStaffId),
  );

  const poolAllocated = centsToDollars(cents.reduce((a, b) => a + b, 0));
  const weightsOut = normaliseWeights(params);

  return {
    periodLabel: input.periodLabel,
    pool: round2(effectivePool),
    poolMode: params.poolMode,
    weights: weightsOut,
    levers: params.levers,
    rows,
    poolAllocated,
    poolUnallocated: round2(round2(effectivePool) - poolAllocated),
    paramsHash: stableHash(paramsForHash(params)),
    notes,
  };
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
    weightRetention: p.weightRetention,
    weightCapacity: p.weightCapacity,
    payPerClass: p.payPerClass,
    superRate: p.superRate,
    levers: p.levers,
    timeslot: p.timeslot,
    minBaselineObs: p.minBaselineObs,
    minClasses: p.minClasses,
    aboveBaselineMode: p.aboveBaselineMode,
    payRateOverrides: p.payRateOverrides,
    excludeStaffIds: [...p.excludeStaffIds].sort(),
  };
}

const round2 = (n: number): number => Math.round(n * 100) / 100;
const round4 = (n: number): number => Math.round(n * 10000) / 10000;
