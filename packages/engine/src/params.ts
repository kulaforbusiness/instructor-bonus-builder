import type { EngineParams, EngineParamsInput } from "./types.js";
import { DEFAULT_TIMESLOT_CONFIG } from "./timeslot.js";

export const DEFAULT_PARAMS: EngineParams = {
  pool: 5000,
  poolMode: "fixed_dollar",
  weightRetention: 0.7,
  weightCapacity: 0.3,
  payPerClass: 60,
  superRate: 0.115,
  levers: {
    retention: true,
    capacity: true,
    timeslotNormalisation: true,
    aboveBaselineCut: true,
    minClassesGuard: true,
  },
  timeslot: DEFAULT_TIMESLOT_CONFIG,
  minBaselineObs: 3,
  minClasses: 3,
  aboveBaselineMode: "ratio_gt_1",
  payRateOverrides: {},
  excludeStaffIds: [],
};

/** Merge caller params over defaults (deep for `levers` and `timeslot`). */
export function withDefaults(input: EngineParamsInput | undefined): EngineParams {
  const p = input ?? {};
  return {
    ...DEFAULT_PARAMS,
    ...p,
    levers: { ...DEFAULT_PARAMS.levers, ...(p.levers ?? {}) },
    timeslot: { ...DEFAULT_PARAMS.timeslot, ...(p.timeslot ?? {}) },
  };
}
