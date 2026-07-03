// Cache-first data loading: a month's data comes from the IndexedDB snapshot if
// present, otherwise from the MCP (and is then cached). This is what makes the
// multi-month compare cheap and lets the report reopen without re-fetching.

import { createKulaMcpAdapter, monthRange, type EngineInputData } from "@bonus-builder/adapters";
import type { ClassRow } from "@bonus-builder/engine";
import { createMcpExecuteQuery } from "./mcp.js";
import { parseMonth, nextMonth, prevMonth, monthsEndingAt } from "./format.js";
import { getSnapshot, saveSnapshot, type Connection } from "./store.js";

export function ranges(month: string) {
  const { year, month1to12 } = parseMonth(month);
  const n = parseMonth(nextMonth(month));
  const p = monthRange(year, month1to12);
  const np = monthRange(n.year, n.month1to12);
  return {
    periodStart: p.start,
    periodEndExclusive: p.endExclusive,
    nextPeriodStart: np.start,
    nextPeriodEndExclusive: np.endExclusive,
  };
}

export async function loadMonth(
  conn: Connection,
  locationId: string,
  month: string,
  opts: { forceRefresh?: boolean } = {},
): Promise<{ data: EngineInputData; fromCache: boolean }> {
  if (!opts.forceRefresh) {
    const snap = await getSnapshot(locationId, month);
    if (snap) return { data: snap.data, fromCache: true };
  }
  const adapter = createKulaMcpAdapter(createMcpExecuteQuery(conn));
  const data = await adapter.fetchInputs({ locationId, ...ranges(month) });
  await saveSnapshot({ locationId, month, fetchedAt: new Date().toISOString(), data });
  return { data, fromCache: false };
}

/**
 * The trailing `months`-month class window before `month` — the input for the
 * vs-slot-history baselines. Reuses the cache-first month loader, so windows
 * shared across runs (and with the compare view) are fetched once.
 */
export async function loadBaselineWindow(
  conn: Connection,
  locationId: string,
  month: string,
  months: number,
  opts: { forceRefresh?: boolean } = {},
): Promise<ClassRow[]> {
  const window = monthsEndingAt(prevMonth(month), months);
  const map = await loadMonths(conn, locationId, window, opts);
  return window.flatMap((m) => map.get(m)?.classes ?? []);
}

/** Load several months (cache-first). Returns a map keyed by month. */
export async function loadMonths(
  conn: Connection,
  locationId: string,
  months: string[],
  opts: { forceRefresh?: boolean } = {},
): Promise<Map<string, EngineInputData>> {
  const out = new Map<string, EngineInputData>();
  for (const m of months) {
    const { data } = await loadMonth(conn, locationId, m, opts);
    out.set(m, data);
  }
  return out;
}
