// @bonus-builder/engine — public API.
//
// The engine is the fixed, deterministic core. The *definitions* (business-level
// retention; absolute-fill capacity with an optional vs-slot-history mode;
// min-max cohort ranking; median-bar fixed-pool pro-rata) do not change;
// everything tunable lives in EngineParams. See README.md for the model spec.

export { computeBonus, AUDIT_MAX_MISSING_CAPACITY_PCT, AUDIT_MIN_CLASS_TYPES_FOR_BLANKET } from "./engine.js";
export { DEFAULT_PARAMS, STUDIO_PRESETS, withDefaults } from "./params.js";
export { slotKey, slotLabel } from "./timeslot.js";
export { allocatePoolCents, dollarsToCents, centsToDollars } from "./prorata.js";
export { buildFillBaselines, median, SLOT_OWNERSHIP_SHARE } from "./baseline.js";
export { stableHash, stableStringify } from "./hash.js";
export { explainRow, explainPool, FIELD_GLOSSARY, FLAG_MEANINGS, NOTE_MEANINGS } from "./explain.js";
export type { RowExplanation } from "./explain.js";

export type {
  ClassRow,
  AttendanceRow,
  LeverFlags,
  PoolMode,
  CapacityMode,
  ThresholdMode,
  EngineParams,
  EngineParamsInput,
  EngineInput,
  BaselineTier,
  SlotDiagnostic,
  PoolResolution,
  CapacityAudit,
  CapacityAuditReason,
  BonusResultRow,
  BonusResult,
} from "./types.js";
export type { FillBaselines, ResolvedFillBaseline } from "./baseline.js";
