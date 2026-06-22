import { useMemo, useState } from "react";
import { money } from "../lib/format.js";

export interface RosterMember {
  id: string;
  name: string;
  classes: number;
}

export function StaffPanel(props: {
  roster: RosterMember[];
  defaultRate: number;
  superRate: number;
  rateOverrides: Record<string, number>;
  excluded: string[];
  onRate: (id: string, value: number | null) => void;
  onExclude: (id: string, exclude: boolean) => void;
}) {
  const { roster, defaultRate, superRate, rateOverrides, excluded, onRate, onExclude } = props;
  const [q, setQ] = useState("");
  const excludedSet = useMemo(() => new Set(excluded), [excluded]);

  const filtered = useMemo(
    () => roster.filter((r) => r.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name)),
    [roster, q],
  );

  return (
    <div className="card">
      <div className="result-head">
        <div>
          <span className="eyebrow">Staff</span>
          <h2>Pay rates & exclusions</h2>
        </div>
        <div className="pool-summary">
          Default rate <b>{money(defaultRate)}</b>/class + {(superRate * 100).toFixed(1)}% super
          <br />
          {excluded.length} excluded
        </div>
      </div>

      <p className="muted" style={{ marginTop: "-4px", marginBottom: "12px" }}>
        Override a teacher's per-class rate until pay lands in Kula Intelligence, or exclude non-teachers (e.g. rooms,
        resources, managers) so they can't earn a bonus or skew the baselines.
      </p>

      <input className="input" placeholder="Search staff…" value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 12 }} />

      <table className="alloc">
        <thead>
          <tr>
            <th>Instructor</th>
            <th className="num">Classes</th>
            <th className="num">Rate / class</th>
            <th className="num">Exclude</th>
          </tr>
        </thead>
        <tbody>
          {filtered.map((m) => {
            const isExcluded = excludedSet.has(m.id);
            const override = rateOverrides[m.id];
            return (
              <tr key={m.id} className={isExcluded ? "below" : ""}>
                <td>{m.name}</td>
                <td className="num mono">{m.classes}</td>
                <td className="num">
                  <input
                    className="input rate-input"
                    type="number"
                    min={0}
                    placeholder={String(defaultRate)}
                    value={override ?? ""}
                    onChange={(e) => onRate(m.id, e.target.value === "" ? null : Number(e.target.value))}
                  />
                </td>
                <td className="num">
                  <button
                    className="switch"
                    data-on={isExcluded}
                    aria-pressed={isExcluded}
                    aria-label={`Exclude ${m.name}`}
                    onClick={() => onExclude(m.id, !isExcluded)}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
