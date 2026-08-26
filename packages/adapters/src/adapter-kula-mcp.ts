// Kula Intelligence adapter — fetches engine inputs by running the SQL queries
// through the MCP `execute_query` tool. Transport-agnostic: you inject an
// `executeQuery` function, so the same adapter works from the browser (POST
// to /mcp), from a server, or from a test stub.

import type { ClassRow, AttendanceRow } from "@bonus-builder/engine";
import type { BonusDataAdapter, FetchInputsOptions, FetchClassesOptions, EngineInputData } from "./adapter.js";
import { classesSql, attendanceSql, returnedSql, locationsSql } from "./sql.js";
import type { SqlRange } from "./sql.js";

/** Runs a read-only SELECT/WITH and returns rows as plain objects. maxRows,
 *  when given, lifts execute_query's default 500-row cap (server max 10000). */
export type ExecuteQuery = (sql: string, maxRows?: number) => Promise<Record<string, unknown>[]>;

export interface LocationRow {
  source: string;
  sourceExternalId: string;
  name: string;
}

/** List studio locations for the picker. */
export async function fetchKulaLocations(executeQuery: ExecuteQuery): Promise<LocationRow[]> {
  const rows = await executeQuery(locationsSql());
  return rows.map((r) => ({
    source: String(r.source ?? ""),
    sourceExternalId: String(r.source_external_id ?? ""),
    name: String(r.name ?? r.source_external_id ?? ""),
  }));
}

interface RawClass {
  class_session_id: string;
  instructor_staff_id: string;
  instructor_name: string;
  location_id: string;
  class_template_id: string | null;
  class_name: string | null;
  capacity: number | null;
  weekday: number;
  hour: number;
}

// Kula's execute_query caps a call at 500 rows by default; the `max_rows`
// argument lifts that up to 10000, so page in bigger bites to keep the call
// count (and rate-limit pressure) down. A short page is the only end-of-data
// signal, so max_rows passed per call must equal PAGE_SIZE, and orderBy must
// be a stable, unique key so pages neither overlap nor skip.
const PAGE_SIZE = 2000;

async function fetchAllPaged(
  executeQuery: ExecuteQuery,
  baseSql: string,
  orderBy: string,
): Promise<Record<string, unknown>[]> {
  const all: Record<string, unknown>[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const page = await executeQuery(`${baseSql}\nORDER BY ${orderBy}\nLIMIT ${PAGE_SIZE} OFFSET ${offset}`, PAGE_SIZE);
    all.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return all;
}

/** Classes + attendance for a window, with attended counts derived from the
 *  attendance rows (single source of truth; no-attendance classes land at 0). */
async function fetchClassesWithAttendance(
  executeQuery: ExecuteQuery,
  range: SqlRange,
): Promise<{ classes: ClassRow[]; attendance: AttendanceRow[] }> {
  // Each query is paged (500-row cap). Order by a unique key per query. Run
  // serially (not Promise.all) to keep the request burst low — the MCP
  // rate-limits a token under heavy paging.
  const rawClasses = await fetchAllPaged(executeQuery, classesSql(range), "cs.source_external_id");
  const rawAtt = await fetchAllPaged(executeQuery, attendanceSql(range), "a.source_external_id");

  const attendance: AttendanceRow[] = rawAtt.map((r) => ({
    memberId: String(r.member_id),
    classSessionId: String(r.class_session_id),
  }));

  const attendedByClass = new Map<string, number>();
  for (const a of attendance) attendedByClass.set(a.classSessionId, (attendedByClass.get(a.classSessionId) ?? 0) + 1);

  const classes: ClassRow[] = (rawClasses as unknown as RawClass[]).map((c) => ({
    classSessionId: String(c.class_session_id),
    instructorStaffId: String(c.instructor_staff_id),
    instructorName: c.instructor_name ?? String(c.instructor_staff_id),
    locationId: String(c.location_id),
    weekday: Number(c.weekday),
    hour: Number(c.hour),
    classTemplateId: c.class_template_id ?? null,
    className: c.class_name ?? null,
    capacity: c.capacity === null || c.capacity === undefined ? null : Number(c.capacity),
    attendedCount: attendedByClass.get(String(c.class_session_id)) ?? 0,
  }));

  return { classes, attendance };
}

export function createKulaMcpAdapter(executeQuery: ExecuteQuery): BonusDataAdapter {
  return {
    async fetchInputs(opts: FetchInputsOptions): Promise<EngineInputData> {
      const pRange = { locationId: opts.locationId, start: opts.periodStart, endExclusive: opts.periodEndExclusive };
      const nRange = {
        locationId: opts.locationId,
        start: opts.nextPeriodStart,
        endExclusive: opts.nextPeriodEndExclusive,
      };

      const { classes, attendance } = await fetchClassesWithAttendance(executeQuery, pRange);
      const rawReturned = await fetchAllPaged(executeQuery, returnedSql(nRange), "a.member_id");
      const returnedMemberIds = rawReturned.map((r) => String(r.member_id));

      return { classes, attendance, returnedMemberIds };
    },

    async fetchClasses(opts: FetchClassesOptions): Promise<ClassRow[]> {
      // Baseline windows need classes + fills only — deliberately no
      // returned-members query (retention plays no part in fill baselines).
      const { classes } = await fetchClassesWithAttendance(executeQuery, {
        locationId: opts.locationId,
        start: opts.start,
        endExclusive: opts.endExclusive,
      });
      return classes;
    },
  };
}
