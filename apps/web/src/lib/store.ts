// Persistence: small settings in localStorage, large month snapshots in IndexedDB.
// Everything the owner sets (pool, weights, levers, rate overrides, exclusions,
// MCP connection, last location/month) survives a reload.

import type { LeverFlags, PoolMode } from "@bonus-builder/engine";
import type { EngineInputData } from "@bonus-builder/adapters";
import { kvGet, kvSet, kvKeys, kvDel } from "./db.js";

export interface Connection {
  endpoint: string;
  token: string;
}

export type DataSource = "demo" | "live";

/** Sentinel locationId meaning "every location, each computed separately". */
export const ALL_LOCATIONS = "__all__";

export interface Settings {
  dataSource: DataSource;
  pool: number;
  poolMode: PoolMode;
  weightRetentionPct: number;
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

const SETTINGS_KEY = "ibb:settings:v1";

export const DEFAULT_SETTINGS: Settings = {
  dataSource: "demo",
  pool: 5000,
  poolMode: "fixed_dollar",
  weightRetentionPct: 70,
  levers: {
    retention: true,
    capacity: true,
    timeslotNormalisation: true,
    aboveBaselineCut: true,
    minClassesGuard: true,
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

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      levers: { ...DEFAULT_SETTINGS.levers, ...(parsed.levers ?? {}) },
      connection: { ...DEFAULT_SETTINGS.connection, ...(parsed.connection ?? {}) },
      rateOverrides: parsed.rateOverrides ?? {},
      excludeStaffIds: parsed.excludeStaffIds ?? [],
    };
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
