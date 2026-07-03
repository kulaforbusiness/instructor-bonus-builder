import type { EngineParams, EngineParamsInput } from "./types.js";

// The customer-locked defaults. Every field ships populated, never blank —
// the owner tunes from a working baseline, not an empty form.
export const DEFAULT_PARAMS: EngineParams = {
  pool: 5000,
  poolMode: "fixed_dollar",
  poolFloorEnabled: false,
  poolFloorDollars: 0,
  poolCapEnabled: true,
  poolCapPercentOfPay: 10,
  weightRetention: 0.6,
  weightCapacity: 0.4,
  capacityMode: "absolute_fill",
  baselineMonths: 6,
  minBaselineObs: 3,
  thresholdMode: "cohort_median",
  thresholdValue: 0,
  payPerClass: 60,
  superRate: 0.115,
  minClasses: 3,
  minMembers: 15,
  levers: {
    retention: true,
    capacity: true,
    minClassesGuard: true,
    minMembersGuard: true,
  },
  payRateOverrides: {},
  excludeStaffIds: [],
};

/**
 * Generic starting points, not tied to any one studio. Both default to
 * absolute fill; a high-rotation roster may switch capacityMode to
 * "vs_slot_history".
 */
export const STUDIO_PRESETS: Record<"rotating" | "fixed", EngineParamsInput> = {
  rotating: { capacityMode: "absolute_fill" },
  fixed: { capacityMode: "absolute_fill" },
};

/**
 * Merge caller params over defaults, key by key. Deliberately NOT a spread:
 * stale persisted settings (old lever names, removed params) must be dropped
 * here so they can never leak into the math or the params hash.
 */
export function withDefaults(input: EngineParamsInput | undefined): EngineParams {
  const p = input ?? {};
  const l = p.levers ?? {};
  const d = DEFAULT_PARAMS;
  return {
    pool: p.pool ?? d.pool,
    poolMode: p.poolMode ?? d.poolMode,
    poolFloorEnabled: p.poolFloorEnabled ?? d.poolFloorEnabled,
    poolFloorDollars: p.poolFloorDollars ?? d.poolFloorDollars,
    poolCapEnabled: p.poolCapEnabled ?? d.poolCapEnabled,
    poolCapPercentOfPay: p.poolCapPercentOfPay ?? d.poolCapPercentOfPay,
    weightRetention: p.weightRetention ?? d.weightRetention,
    weightCapacity: p.weightCapacity ?? d.weightCapacity,
    capacityMode: p.capacityMode ?? d.capacityMode,
    baselineMonths: p.baselineMonths ?? d.baselineMonths,
    minBaselineObs: p.minBaselineObs ?? d.minBaselineObs,
    thresholdMode: p.thresholdMode ?? d.thresholdMode,
    thresholdValue: p.thresholdValue ?? d.thresholdValue,
    payPerClass: p.payPerClass ?? d.payPerClass,
    superRate: p.superRate ?? d.superRate,
    minClasses: p.minClasses ?? d.minClasses,
    minMembers: p.minMembers ?? d.minMembers,
    levers: {
      retention: l.retention ?? d.levers.retention,
      capacity: l.capacity ?? d.levers.capacity,
      minClassesGuard: l.minClassesGuard ?? d.levers.minClassesGuard,
      minMembersGuard: l.minMembersGuard ?? d.levers.minMembersGuard,
    },
    payRateOverrides: p.payRateOverrides ?? d.payRateOverrides,
    excludeStaffIds: p.excludeStaffIds ?? d.excludeStaffIds,
  };
}
