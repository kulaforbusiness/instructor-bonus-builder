import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { BonusResult, BonusResultRow } from "@bonus-builder/engine";
import { explainRow, explainPool, FIELD_GLOSSARY, NOTE_MEANINGS } from "@bonus-builder/engine";
import type { StaffAnalysis } from "../lib/staff.js";
import { Help } from "./Help.js";
import { money, pct, num, signed, monthLabel } from "../lib/format.js";
import { downloadCsv } from "../lib/csvExport.js";

type StaffLoader = (staffId: string) => Promise<StaffAnalysis | null>;

type SortKey = "instructor" | "classes" | "attend" | "fill" | "retention" | "capscore" | "draw" | "score" | "bonus";

type Column = { key: SortKey; label: string; help: string; num: boolean; get: (r: BonusResultRow) => number | string | null };

// Column definitions drive both the sortable headers and their sort accessors.
// (Body cells keep their bespoke formatting in <Row>.) The slot columns only
// exist in vs-slot-history mode — absolute fill has no slot machinery.
function columnsFor(vsMode: boolean): Column[] {
  const base: Column[] = [
    { key: "instructor", label: "Instructor", help: "The teacher being scored — studio-level, across all their classes this month.", num: false, get: (r) => r.instructorName },
    { key: "classes", label: "Classes", help: FIELD_GLOSSARY.classes, num: true, get: (r) => r.classes },
    { key: "attend", label: "Attend.", help: "Total attendances across their classes this month. Hover a cell for the per-class average.", num: true, get: (r) => r.totalAttendances },
    { key: "fill", label: "Fill", help: FIELD_GLOSSARY.capacityPct, num: true, get: (r) => r.capacityPct },
    { key: "retention", label: "Retention", help: FIELD_GLOSSARY.retentionPct, num: true, get: (r) => r.retentionPct },
  ];
  if (vsMode) {
    base.push(
      { key: "capscore", label: "Cap. score", help: FIELD_GLOSSARY.capacityScoreRaw, num: true, get: (r) => r.capacityScoreRaw },
      { key: "draw", label: "Draw vs slot", help: FIELD_GLOSSARY.drawAboveSlot, num: true, get: (r) => r.drawAboveSlot },
    );
  }
  base.push(
    { key: "score", label: "Score", help: FIELD_GLOSSARY.score, num: true, get: (r) => r.score },
    { key: "bonus", label: "Bonus", help: FIELD_GLOSSARY.bonusDollars, num: true, get: (r) => r.bonusDollars },
  );
  return base;
}

export function AllocationTable({
  result,
  title,
  loadStaffAnalysis,
}: {
  result: BonusResult;
  title?: string;
  loadStaffAnalysis?: StaffLoader;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" } | null>(null);

  const vsMode = result.capacityMode === "vs_slot_history";
  const columns = useMemo(() => columnsFor(vsMode), [vsMode]);

  const toggleSort = (key: SortKey) =>
    setSort((s) => (s?.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "instructor" ? "asc" : "desc" }));

  const sortedRows = useMemo(() => {
    if (!sort) return result.rows; // default = engine order (bonus desc)
    const col = columns.find((c) => c.key === sort.key);
    if (!col) return result.rows;
    const dir = sort.dir === "asc" ? 1 : -1;
    return [...result.rows].sort((a, b) => {
      const av = col.get(a);
      const bv = col.get(b);
      if (av === null && bv === null) return 0;
      if (av === null) return 1; // nulls always last
      if (bv === null) return -1;
      if (typeof av === "string" || typeof bv === "string") return String(av).localeCompare(String(bv)) * dir;
      return ((av as number) - (bv as number)) * dir;
    });
  }, [result.rows, sort, columns]);

  const bar =
    result.threshold.mode === "cohort_median"
      ? `team median ${num(result.threshold.value, 3)}`
      : `fixed ${num(result.threshold.value, 3)}`;

  return (
    <div className="card">
      <div className="result-head">
        <div>
          <span className="eyebrow">Allocation{title ? ` · ${title}` : ""}</span>
          <h2>{monthLabel(result.periodLabel)}</h2>
        </div>
        <div className="pool-summary">
          Pool <b>{money(result.pool)}</b> &nbsp;·&nbsp; allocated <b>{money(result.poolAllocated)}</b>
          {result.poolUnallocated > 0 && <> &nbsp;·&nbsp; unspent <b>{money(result.poolUnallocated)}</b></>}
          <br />
          weighting {Math.round(result.weights.retention * 100)}/{Math.round(result.weights.capacity * 100)}{" "}
          (retention/capacity) &nbsp;·&nbsp; bar {bar} &nbsp;·&nbsp; <span className="mono">{result.paramsHash}</span>
        </div>
        <button className="btn ghost" onClick={() => downloadCsv(result)}>
          Export CSV
        </button>
      </div>

      {/* The pool working — the resolved live dollar figure, shown every run. */}
      <div className="notice pool-working">
        <b>The pot, worked out:</b>{" "}
        {explainPool(result).map((line, i) => (
          <span key={i}>
            {i > 0 && " "}
            {line}
          </span>
        ))}{" "}
        Sharing: score above the {result.threshold.mode === "cohort_median" ? "team median" : "fixed bar"} of{" "}
        <b>{num(result.threshold.value, 3)}</b> earns a slice, in proportion to the distance above it.
      </div>

      {result.capacityAudit.suspect && (
        <div className="notice warn">
          <b>Stop — the room-capacity data looks wrong, so fill scores can't be trusted.</b>{" "}
          {result.capacityAudit.reasons.includes("single_capacity_value") &&
            `Every class shares one capacity value (${result.capacityAudit.distinctCapacities[0]}) across ${result.capacityAudit.distinctClassTypes} class types — that looks like a blanket studio number, not per-room capacity. `}
          {result.capacityAudit.reasons.includes("high_missing_capacity") &&
            `${result.capacityAudit.missingCapacityPct}% of classes (${result.capacityAudit.missingCapacityClasses} of ${result.capacityAudit.totalClasses}) have no room capacity recorded. `}
          Fix the capacity data in the booking system before paying on these numbers.
        </div>
      )}

      {result.ownedSlots.length > 0 && (
        <div className="notice warn">
          <b>Owned slots:</b>{" "}
          {result.ownedSlots
            .map((s) => `${s.slotLabel} (${s.dominantInstructorName ?? s.dominantInstructorId} taught ${Math.round(s.dominantShare * 100)}% of its history)`)
            .join(", ")}
          . In vs-slot-history mode these teachers are measured against themselves — use absolute fill for a fair read.
        </div>
      )}

      {result.notes.includes("no_positive_eligibility_pool_unallocated") && (
        <div className="notice warn">{NOTE_MEANINGS.no_positive_eligibility_pool_unallocated}</div>
      )}
      {result.notes
        .filter((n) => n !== "no_positive_eligibility_pool_unallocated")
        .map((n) => (
          <div className="notice" key={n}>
            {NOTE_MEANINGS[n] ?? n}
          </div>
        ))}

      <table className="alloc">
        <thead>
          <tr>
            {columns.map((c) => (
              <th
                key={c.key}
                className={c.num ? "num" : undefined}
                aria-sort={sort?.key === c.key ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
              >
                <button
                  type="button"
                  className={`th-sort${sort?.key === c.key ? " active" : ""}`}
                  onClick={() => toggleSort(c.key)}
                  title={`Sort by ${c.label}`}
                >
                  {c.label}
                  {sort?.key === c.key ? (sort.dir === "asc" ? " ▲" : " ▼") : ""}
                </button>{" "}
                <Help text={c.help} />
              </th>
            ))}
            <th />
          </tr>
        </thead>
        <tbody>
          {sortedRows.map((r) => (
            <Row
              key={r.instructorStaffId}
              r={r}
              result={result}
              vsMode={vsMode}
              colSpan={columns.length + 1}
              loadStaffAnalysis={loadStaffAnalysis}
              open={open === r.instructorStaffId}
              onToggle={() => setOpen(open === r.instructorStaffId ? null : r.instructorStaffId)}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Row({
  r,
  result,
  vsMode,
  colSpan,
  loadStaffAnalysis,
  open,
  onToggle,
}: {
  r: BonusResultRow;
  result: BonusResult;
  vsMode: boolean;
  colSpan: number;
  loadStaffAnalysis?: StaffLoader;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <>
      <tr className={r.aboveThreshold ? "" : "below"}>
        <td>
          {r.instructorName}
          {r.flags.length > 0 && <span className="flag" title={r.flags.join(", ")}>⚑</span>}
        </td>
        <td className="num mono">{r.classes}</td>
        <td className="num mono" title={r.avgAttendancePerClass !== null ? `avg ${num(r.avgAttendancePerClass, 1)}/class` : ""}>
          {r.totalAttendances}
        </td>
        <td className="num mono" title={r.avgCapacity !== null ? `avg ${num(r.avgAttendancePerClass, 1)} of ${num(r.avgCapacity, 0)}` : ""}>
          {pct(r.capacityPct)}
        </td>
        <td className="num mono">{pct(r.retentionPct)}</td>
        {vsMode && <td className="num mono">{r.capacityScoreRaw === null ? "—" : `${num(r.capacityScoreRaw, 2)}×`}</td>}
        {vsMode && (
          <td className="num mono">
            {r.drawAboveSlot === null ? (
              "—"
            ) : (
              <span className={r.drawAboveSlot >= 0 ? "draw-pos" : "draw-neg"}>{signed(r.drawAboveSlot)}</span>
            )}
          </td>
        )}
        <td className="num mono">{num(r.score, 3)}</td>
        <td className="num mono bonus">{money(r.bonusDollars)}</td>
        <td className="num">
          <button className="expand-btn" onClick={onToggle} aria-expanded={open}>
            {open ? "Hide" : "Why"}
          </button>
        </td>
      </tr>
      {open && (
        <tr className="drill">
          <td colSpan={colSpan}>
            <Why r={r} result={result} vsMode={vsMode} loadStaffAnalysis={loadStaffAnalysis} />
          </td>
        </tr>
      )}
    </>
  );
}

function Why({
  r,
  result,
  vsMode,
  loadStaffAnalysis,
}: {
  r: BonusResultRow;
  result: BonusResult;
  vsMode: boolean;
  loadStaffAnalysis?: StaffLoader;
}) {
  const [glossary, setGlossary] = useState(false);
  const ex = explainRow(r, result);

  // Lazy-load the live staff-relationship analysis when this panel opens.
  const [staff, setStaff] = useState<{ loading: boolean; data?: StaffAnalysis | null; error?: string }>({ loading: false });
  useEffect(() => {
    if (!loadStaffAnalysis) return;
    let cancelled = false;
    setStaff({ loading: true });
    loadStaffAnalysis(r.instructorStaffId)
      .then((data) => !cancelled && setStaff({ loading: false, data }))
      .catch((e) => !cancelled && setStaff({ loading: false, error: e instanceof Error ? e.message : String(e) }));
    return () => {
      cancelled = true;
    };
  }, [loadStaffAnalysis, r.instructorStaffId]);

  return (
    <div className="why">
      <p className="why-summary">{ex.summary}</p>
      <ul className="why-reasons">
        {ex.reasons.map((reason, i) => (
          <li key={i}>{reason}</li>
        ))}
      </ul>
      {ex.flagNotes.length > 0 && (
        <ul className="why-flags">
          {ex.flagNotes.map((f, i) => (
            <li key={i}>⚑ {f}</li>
          ))}
        </ul>
      )}

      {loadStaffAnalysis && <StaffAnalysisBlock state={staff} />}

      <div className="why-numbers mono">
        <span>classes {r.classes}</span>
        <span>attend. {r.totalAttendances} (avg {num(r.avgAttendancePerClass, 1)}/class)</span>
        <span>avg cap {num(r.avgCapacity, 0)}</span>
        <span>pop {r.population} → {r.retained} returned</span>
        {vsMode && <span>cap score {num(r.capacityScoreRaw, 3)}</span>}
        <span>retention rank {num(r.retNorm, 3)}</span>
        <span>capacity rank {num(r.capNorm, 3)}</span>
        <span>above bar {num(r.eligibleWeight, 3)}</span>
        {vsMode && <span>baseline {r.baselineTier ?? "—"}</span>}
        <span>base pay {money(r.basePayDollars)}</span>
      </div>
      <button className="expand-btn" onClick={() => setGlossary(!glossary)}>
        {glossary ? "Hide glossary" : "What do these mean?"}
      </button>
      {glossary && (
        <dl className="glossary">
          {Object.entries(FIELD_GLOSSARY).map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

function StaffAnalysisBlock({ state }: { state: { loading: boolean; data?: StaffAnalysis | null; error?: string } }) {
  return (
    <div className="staff-analysis">
      <span className="eyebrow">Relationship analysis · live</span>
      {state.loading && <p className="muted">Loading from Kula…</p>}
      {state.error && <p className="why-flags">⚑ {state.error}</p>}
      {!state.loading && !state.error && !state.data && <p className="muted">No relationship graph data for this instructor yet.</p>}
      {state.data && (
        <>
          <div className="staff-stats">
            <Stat
              label="Primary members"
              value={state.data.primaryMemberCount ?? "—"}
              hint="Members whose strongest bond is with this instructor — i.e. this is their 'main' teacher. The value you most want to keep, and the number most at risk if the instructor leaves."
            />
            <Stat
              label="Members connected"
              value={state.data.totalMemberEdges ?? "—"}
              hint="Every distinct member who has trained with this instructor — not just the ones for whom they're the main teacher."
            />
            <Stat
              label="Relationship strength"
              value={state.data.avgEdgeWeight !== null ? state.data.avgEdgeWeight.toFixed(2) : "—"}
              hint={`Average strength of the bond between this instructor and their members — built from how often and how recently they train together.${
                state.data.studioMedianStrength != null
                  ? ` Benchmarked across all ${state.data.studioStaffCount} teachers (studio median ${state.data.studioMedianStrength}).`
                  : ""
              } Higher = stickier, more loyal.`}
              sub={
                state.data.strengthBand && state.data.strengthPercentile != null ? (
                  <span className="staff-stat-sub">
                    <span className={bandClass(state.data.strengthBand)}>{state.data.strengthBand}</span> · stronger than{" "}
                    {state.data.strengthPercentile}% of teachers
                  </span>
                ) : undefined
              }
            />
          </div>
          {state.data.locations.length > 0 && (
            <p className="muted">
              Works at{" "}
              {(() => {
                const total = state.data!.locations.reduce((s, l) => s + l.weight, 0) || 1;
                return state.data!.locations.map((l, i) => (
                  <span key={l.label}>
                    {i > 0 ? ", " : ""}
                    {l.label} <span className="mono">({Math.round((l.weight / total) * 100)}%)</span>
                  </span>
                ));
              })()}
            </p>
          )}
        </>
      )}
    </div>
  );
}

function Stat({ label, value, hint, sub }: { label: string; value: string | number; hint: string; sub?: ReactNode }) {
  return (
    <div className="staff-stat">
      <div className="staff-stat-value mono">{value}</div>
      <div className="staff-stat-label">
        {label} <Help text={hint} />
      </div>
      {sub}
    </div>
  );
}

function bandClass(band: string): string {
  if (band === "Very strong" || band === "Strong") return "band-strong";
  if (band === "Below average" || band === "Low") return "band-low";
  return "band-mid";
}
