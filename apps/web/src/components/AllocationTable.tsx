import { useEffect, useState, type ReactNode } from "react";
import type { BonusResult, BonusResultRow } from "@bonus-builder/engine";
import { explainRow, FIELD_GLOSSARY } from "@bonus-builder/engine";
import type { StaffAnalysis } from "../lib/staff.js";
import { Help } from "./Help.js";
import { money, pct, num, signed, monthLabel } from "../lib/format.js";
import { downloadCsv } from "../lib/csvExport.js";

type StaffLoader = (staffId: string) => Promise<StaffAnalysis | null>;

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
          (retention/capacity) &nbsp;·&nbsp; <span className="mono">{result.paramsHash}</span>
        </div>
        <button className="btn ghost" onClick={() => downloadCsv(result)}>
          Export CSV
        </button>
      </div>

      {result.notes.includes("no_qualifiers_pool_unallocated") && (
        <div className="notice warn">
          No instructor scored above baseline this month, so the pool is unspent. Lower the bar (turn off the
          above-baseline cut) or adjust the weighting to distribute it.
        </div>
      )}

      <table className="alloc">
        <thead>
          <tr>
            <th>
              Instructor <Help text="The teacher being scored — studio-level, across all their classes this month." />
            </th>
            <th className="num">
              Classes <Help text={FIELD_GLOSSARY.classes} />
            </th>
            <th className="num">
              Attend. <Help text="Total attendances (bums-on-seats) across their classes this month. Hover a cell for the per-class average." />
            </th>
            <th className="num">
              Fill <Help text={FIELD_GLOSSARY.capacityPct} />
            </th>
            <th className="num">
              Retention <Help text={FIELD_GLOSSARY.retentionPct} />
            </th>
            <th className="num">
              Draw vs slot <Help text={FIELD_GLOSSARY.drawAboveSlot} />
            </th>
            <th className="num">
              Score <Help text={FIELD_GLOSSARY.score} />
            </th>
            <th className="num">
              Bonus <Help text={FIELD_GLOSSARY.bonusDollars} />
            </th>
            <th />
          </tr>
        </thead>
        <tbody>
          {result.rows.map((r) => (
            <Row
              key={r.instructorStaffId}
              r={r}
              result={result}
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
  loadStaffAnalysis,
  open,
  onToggle,
}: {
  r: BonusResultRow;
  result: BonusResult;
  loadStaffAnalysis?: StaffLoader;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <>
      <tr className={r.aboveBaseline ? "" : "below"}>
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
        <td className="num mono">
          {r.drawAboveSlot === null ? (
            "—"
          ) : (
            <span className={r.drawAboveSlot >= 0 ? "draw-pos" : "draw-neg"}>{signed(r.drawAboveSlot)}</span>
          )}
        </td>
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
          <td colSpan={9}>
            <Why r={r} result={result} loadStaffAnalysis={loadStaffAnalysis} />
          </td>
        </tr>
      )}
    </>
  );
}

function Why({ r, result, loadStaffAnalysis }: { r: BonusResultRow; result: BonusResult; loadStaffAnalysis?: StaffLoader }) {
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
        <span>retNorm {num(r.retNorm, 3)}</span>
        <span>capNorm {num(r.capNorm, 3)}</span>
        <span>baseline {r.baselineTier ?? "—"}</span>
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
