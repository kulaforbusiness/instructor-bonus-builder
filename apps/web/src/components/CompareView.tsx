import type { BonusResult } from "@bonus-builder/engine";
import { Help } from "./Help.js";
import { money, pct, monthLabel } from "../lib/format.js";

export interface CompareEntry {
  month: string;
  result: BonusResult;
}

interface InstructorAgg {
  id: string;
  name: string;
  byMonth: Record<string, { bonus: number; above: boolean; present: boolean }>;
  monthsPresent: number;
  monthsEarned: number;
  total: number;
  totalBasePay: number;
}

function aggregate(entries: CompareEntry[]): InstructorAgg[] {
  const map = new Map<string, InstructorAgg>();
  for (const { month, result } of entries) {
    for (const r of result.rows) {
      let agg = map.get(r.instructorStaffId);
      if (!agg) {
        agg = { id: r.instructorStaffId, name: r.instructorName, byMonth: {}, monthsPresent: 0, monthsEarned: 0, total: 0, totalBasePay: 0 };
        map.set(r.instructorStaffId, agg);
      }
      agg.byMonth[month] = { bonus: r.bonusDollars, above: r.aboveThreshold, present: true };
      agg.monthsPresent += 1;
      if (r.bonusDollars > 0) agg.monthsEarned += 1;
      agg.total += r.bonusDollars;
      agg.totalBasePay += r.basePayDollars;
    }
  }
  return [...map.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}

function consistency(a: InstructorAgg, n: number): { label: string; cls: string } {
  if (a.monthsEarned === n && a.monthsPresent === n) return { label: "always", cls: "always" };
  if (a.monthsEarned === 0) return { label: "never", cls: "never" };
  return { label: `${a.monthsEarned}/${a.monthsPresent}`, cls: "sometimes" };
}

export function CompareView({ entries }: { entries: CompareEntry[] }) {
  if (entries.length === 0) return <div className="card"><p className="muted">Load months to compare.</p></div>;
  const months = entries.map((e) => e.month);
  const aggs = aggregate(entries);
  const n = months.length;

  const always = aggs.filter((a) => consistency(a, n).cls === "always");
  const never = aggs.filter((a) => a.monthsEarned === 0);

  return (
    <div className="card">
      <div className="result-head">
        <div>
          <span className="eyebrow">Compare</span>
          <h2>
            {monthLabel(months[0])} – {monthLabel(months[n - 1])}
          </h2>
        </div>
        <div className="pool-summary">
          {aggs.length} instructors over {n} months
          <br />
          <span className="badge above">{always.length} always earn</span> &nbsp;
          <span className="badge below">{never.length} never earn</span>
        </div>
      </div>

      <p className="muted" style={{ marginTop: "-4px", marginBottom: "12px" }}>
        Each cell is that month's bonus. <b>Impact</b> = total bonus as a share of base pay over the window.
      </p>

      <div style={{ overflowX: "auto" }}>
        <table className="alloc compare">
          <thead>
            <tr>
              <th>Instructor</th>
              <th className="num">
                Earned <Help text="How many of the loaded months this instructor earned a bonus (e.g. 2/4) — their consistency." />
              </th>
              {months.map((m) => (
                <th key={m} className="num">
                  {monthLabel(m).replace(/ \d+$/, "")}
                </th>
              ))}
              <th className="num">
                Total <Help text="Total bonus across all the months shown." />
              </th>
              <th className="num">
                Avg <Help text="Average bonus per month the instructor was present." />
              </th>
              <th className="num">
                Impact <Help text="Total bonus as a share of the instructor's base pay over the window — how much the bonus moves their take-home." />
              </th>
            </tr>
          </thead>
          <tbody>
            {aggs.map((a) => {
              const c = consistency(a, n);
              const avg = a.monthsPresent ? a.total / a.monthsPresent : 0;
              const impact = a.totalBasePay > 0 ? (a.total / a.totalBasePay) * 100 : null;
              return (
                <tr key={a.id} className={a.monthsEarned === 0 ? "below" : ""}>
                  <td>{a.name}</td>
                  <td className="num">
                    <span className={`badge ${c.cls === "always" ? "above" : c.cls === "never" ? "below" : ""}`}>{c.label}</span>
                  </td>
                  {months.map((m) => {
                    const cell = a.byMonth[m];
                    return (
                      <td key={m} className="num mono">
                        {!cell || !cell.present ? <span className="muted">·</span> : cell.bonus > 0 ? money(cell.bonus) : <span className="muted">$0</span>}
                      </td>
                    );
                  })}
                  <td className="num mono bonus">{money(a.total)}</td>
                  <td className="num mono">{money(avg)}</td>
                  <td className="num mono">{pct(impact)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
