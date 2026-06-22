// @bonus-builder/engine — public API.
//
// The engine is the fixed, deterministic core. The *definitions* (business-level
// retention, slot-standardised capacity, fixed-pool pro-rata) do not change;
// everything tunable lives in EngineParams. See README.md for the model spec.

export { computeBonus } from "./engine.js";
export { DEFAULT_PARAMS, withDefaults } from "./params.js";
export { DEFAULT_TIMESLOT_CONFIG, dayType, hourBand, exactSlotKey, bandSlotKey } from "./timeslot.js";
export { allocatePoolCents, dollarsToCents, centsToDollars } from "./prorata.js";
export { buildBaselines } from "./baseline.js";
export { stableHash, stableStringify } from "./hash.js";
export { explainRow, FIELD_GLOSSARY, FLAG_MEANINGS } from "./explain.js";
export type { RowExplanation } from "./explain.js";

export type {
  ClassRow,
  AttendanceRow,
  LeverFlags,
  PoolMode,
  AboveBaselineMode,
  EngineParams,
  EngineParamsInput,
  EngineInput,
  BaselineTier,
  BonusResultRow,
  BonusResult,
} from "./types.js";
export type { TimeslotConfig } from "./timeslot.js";
export type { Baselines, ResolvedBaseline } from "./baseline.js";
