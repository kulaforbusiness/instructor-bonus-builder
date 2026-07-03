// Persistence: small settings in localStorage, large month snapshots in IndexedDB.
// Everything the owner sets (pool, weights, levers, rate overrides, exclusions,
// MCP connection, last location/month) survives a reload.

import type { LeverFlags, PoolMode, CapacityMode, ThresholdMode } from "@bonus-builder/engine";
import type { EngineInputData } from "@bonus-builder/adapters";
import { kvGet, kvSet, kvKeys, kvDel } from "./db.js";

export interface Connection {
  endpoint: string;
  token: string;
}

export type DataSource = "demo" | "live";
export type StudioPreset = "rotating" | "fixed" | "custom";

/** Sentinel locationId meaning "every location, each computed separately". */
export const ALL_LOCATIONS = "__all__";

export interface Settings {
  dataSource: DataSource;
  preset: StudioPreset;
  pool: number;
  poolMode: PoolMode;
  floorEnabled: boolean;
  floorDollars: number;
  capEnabled: boolean;
  capPercentOfPay: number;
  weightRetentionPct: number;
  capacityMode: CapacityMode;
  baselineMonths: number;
  thresholdMode: ThresholdMode;
  thresholdValue: number;
  minMembers: number;
  levers: LeverFlags;
  payPerClass: number;
  superRate: number;
  /** staffId → pay-per-class override. */
  rateOverrides: Record<string, number>;
  excludeStaffIds: string[];
  connection: Connection;
  locationId: string;
  locationName: string;
  month: string;
  compareMonths: number;
}

// v2 = the updated model (absolute-fill capacity, min-max ranking, median bar,
// pool floor/cap). v1 settings carry over their connection/data choices only —
// weights and levers reset to the locked defaults rather than silently fighting
// the new model with stale values.
const SETTINGS_KEY = "ibb:settings:v2";
const SETTINGS_KEY_V1 = "ibb:settings:v1";

export const DEFAULT_SETTINGS: Settings = {
  dataSource: "demo",
  preset: "rotating",
  pool: 5000,
  poolMode: "fixed_dollar",
  floorEnabled: false,
  floorDollars: 0,
  capEnabled: true,
  capPercentOfPay: 10,
  weightRetentionPct: 60,
  capacityMode: "absolute_fill",
  baselineMonths: 6,
  thresholdMode: "cohort_median",
  thresholdValue: 0,
  minMembers: 15,
  levers: {
    retention: true,
    capacity: true,
    minClassesGuard: true,
    minMembersGuard: true,
  },
  payPerClass: 60,
  superRate: 0.115,
  rateOverrides: {},
  excludeStaffIds: [],
  connection: { endpoint: "", token: "" },
  locationId: ALL_LOCATIONS,
  locationName: "All locations",
  month: "2026-05",
  compareMonths: 4,
};

/** The v1 fields that are safe to carry into v2 (model-independent). */
interface V1Settings {
  dataSource?: DataSource;
  pool?: number;
  poolMode?: PoolMode;
  payPerClass?: number;
  superRate?: number;
  rateOverrides?: Record<string, number>;
  excludeStaffIds?: string[];
  connection?: Partial<Connection>;
  locationId?: string;
  locationName?: string;
  month?: string;
  compareMonths?: number;
}

function migrateV1(): Partial<Settings> | null {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY_V1);
    if (!raw) return null;
    const v1 = JSON.parse(raw) as V1Settings;
    return {
      dataSource: v1.dataSource,
      pool: v1.pool,
      poolMode: v1.poolMode,
      payPerClass: v1.payPerClass,
      superRate: v1.superRate,
      rateOverrides: v1.rateOverrides,
      excludeStaffIds: v1.excludeStaffIds,
      connection: v1.connection ? { ...DEFAULT_SETTINGS.connection, ...v1.connection } : undefined,
      locationId: v1.locationId,
      locationName: v1.locationName,
      month: v1.month,
      compareMonths: v1.compareMonths,
      // Deliberately NOT carried: weightRetentionPct (was 70), levers (old
      // shape), and anything model-shaped — the v2 defaults are customer-locked.
    };
  } catch {
    return null;
  }
}

function merge(parsed: Partial<Settings>): Settings {
  const cleaned = Object.fromEntries(Object.entries(parsed).filter(([, v]) => v !== undefined));
  return {
    ...DEFAULT_SETTINGS,
    ...cleaned,
    levers: { ...DEFAULT_SETTINGS.levers, ...(parsed.levers ?? {}) },
    connection: { ...DEFAULT_SETTINGS.connection, ...(parsed.connection ?? {}) },
    rateOverrides: parsed.rateOverrides ?? {},
    excludeStaffIds: parsed.excludeStaffIds ?? [],
  };
}

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) return merge(JSON.parse(raw) as Partial<Settings>);
    const v1 = migrateV1();
    if (v1) return merge(v1);
    return DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* quota / private mode — settings simply won't persist */
  }
}

// --- month snapshots (IndexedDB) ---

// Bump when the fetch logic changes in a way that makes older snapshots wrong.
// v2 = paginated fetch (pre-v2 snapshots were silently truncated to 500 rows).
// The model upgrade did NOT change the fetched data shape, so snapshots stay v2.
export const SNAPSHOT_VERSION = 2;

const snapKey = (locationId: string, month: string): string => `snap:${locationId}:${month}`;

export interface Snapshot {
  version: number;
  locationId: string;
  month: string;
  fetchedAt: string;
  data: EngineInputData;
}

/** Returns the snapshot only if it was written by the current fetch version —
 *  stale (truncated) snapshots are treated as a cache miss and re-fetched. */
export async function getSnapshot(locationId: string, month: string): Promise<Snapshot | undefined> {
  const s = await kvGet<Snapshot>(snapKey(locationId, month));
  return s && s.version === SNAPSHOT_VERSION ? s : undefined;
}

export const saveSnapshot = (snap: Omit<Snapshot, "version">): Promise<unknown> =>
  kvSet(snapKey(snap.locationId, snap.month), { ...snap, version: SNAPSHOT_VERSION });

export const deleteSnapshot = (locationId: string, month: string): Promise<unknown> => kvDel(snapKey(locationId, month));

export async function listSnapshots(): Promise<{ locationId: string; month: string }[]> {
  const keys = await kvKeys();
  return keys
    .filter((k) => k.startsWith("snap:"))
    .map((k) => {
      const [, locationId, month] = k.split(":");
      return { locationId, month };
    });
}
