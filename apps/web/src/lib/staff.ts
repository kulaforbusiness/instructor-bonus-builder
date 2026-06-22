// Live staff-relationship analysis for the "Why" panel, from the Kula MCP
// `get_staff_context` tool. That tool keys on the canonical people.staff.id, so
// we first resolve it from the source_external_id we carry as instructorStaffId.

import { createMcpToolCaller } from "./mcp.js";
import type { Connection } from "./store.js";

export interface StaffAnalysis {
  /** Members whose primary teacher is this instructor — routing value & defection risk. */
  primaryMemberCount: number | null;
  /** Total distinct members connected to this instructor. */
  totalMemberEdges: number | null;
  /** Mean relationship strength across those members (raw graph edge weight). */
  avgEdgeWeight: number | null;
  /** Where this instructor's strength sits vs all staff: percentile 0–100. */
  strengthPercentile: number | null;
  /** Qualitative band derived from the percentile (Low … Very strong). */
  strengthBand: string | null;
  /** The studio-wide median relationship strength, for reference. */
  studioMedianStrength: number | null;
  /** How many staff the benchmark is computed over. */
  studioStaffCount: number | null;
  /** Locations this instructor works, with a relationship weight. */
  locations: { label: string; weight: number }[];
  role: string | null;
  status: string | null;
}

const lit = (v: string) => `'${v.replace(/'/g, "''")}'`;

function bandFor(percentile: number): string {
  if (percentile >= 85) return "Very strong";
  if (percentile >= 65) return "Strong";
  if (percentile >= 40) return "Average";
  if (percentile >= 20) return "Below average";
  return "Low";
}

export async function loadStaffAnalysis(conn: Connection, staffSourceExternalId: string): Promise<StaffAnalysis | null> {
  const call = createMcpToolCaller(conn);

  // 1. Resolve the canonical staff id from the vendor source_external_id.
  const idRes = (await call("execute_query", {
    sql: `SELECT id, role, status FROM people.staff WHERE source_external_id = ${lit(staffSourceExternalId)} LIMIT 1`,
  })) as { rows?: Array<{ id?: string; role?: string | null; status?: string | null }> };
  const staff = idRes?.rows?.[0];
  if (!staff?.id) return null;

  // 2. Pull the relationship analysis for that canonical id.
  const ctx = (await call("get_staff_context", { staff_id: staff.id, purpose: "retention_analysis" })) as {
    concentration?: { primary_member_count?: number; total_member_edges?: number; avg_edge_weight?: string | number } | null;
    locations?: Array<{ location_label?: string; location_id?: string; weight?: string | number }>;
    staff?: { role?: string | null; status?: string | null } | null;
  };

  const c = ctx?.concentration ?? null;
  const avgEdgeWeight = c?.avg_edge_weight != null ? Number(c.avg_edge_weight) : null;

  // 3. Benchmark this instructor's strength against ALL staff so the raw number
  //    becomes meaningful (percentile + band + the studio median for reference).
  let strengthPercentile: number | null = null;
  let strengthBand: string | null = null;
  let studioMedianStrength: number | null = null;
  let studioStaffCount: number | null = null;
  if (avgEdgeWeight != null) {
    const bench = (await call("execute_query", {
      sql: `SELECT COUNT(*) AS n,
              ROUND(PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY avg_edge_weight)::numeric, 2) AS median,
              ROUND(AVG(CASE WHEN avg_edge_weight <= ${avgEdgeWeight} THEN 1.0 ELSE 0.0 END) * 100, 0) AS pctile
            FROM graph.staff_concentration WHERE avg_edge_weight IS NOT NULL`,
    })) as { rows?: Array<{ n?: number | string; median?: number | string; pctile?: number | string }> };
    const b = bench?.rows?.[0];
    if (b && Number(b.n) > 0) {
      studioStaffCount = Number(b.n);
      studioMedianStrength = b.median != null ? Number(b.median) : null;
      strengthPercentile = b.pctile != null ? Number(b.pctile) : null;
      if (strengthPercentile != null) strengthBand = bandFor(strengthPercentile);
    }
  }

  return {
    primaryMemberCount: c?.primary_member_count ?? null,
    totalMemberEdges: c?.total_member_edges ?? null,
    avgEdgeWeight,
    strengthPercentile,
    strengthBand,
    studioMedianStrength,
    studioStaffCount,
    locations: (ctx?.locations ?? []).map((l) => ({ label: l.location_label ?? l.location_id ?? "—", weight: Number(l.weight ?? 0) })),
    role: staff.role ?? ctx?.staff?.role ?? null,
    status: staff.status ?? ctx?.staff?.status ?? null,
  };
}
