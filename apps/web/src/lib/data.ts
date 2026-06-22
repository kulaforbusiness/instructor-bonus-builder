// Cache-first data loading: a month's data comes from the IndexedDB snapshot if
// present, otherwise from the MCP (and is then cached). This is what makes the
// multi-month compare cheap and lets the report reopen without re-fetching.

import { createKulaMcpAdapter, monthRange, type EngineInputData } from "@bonus-builder/adapters";
import { createMcpExecuteQuery } from "./mcp.js";
import { parseMonth, nextMonth } from "./format.js";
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
