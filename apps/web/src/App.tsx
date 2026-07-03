import { useEffect, useMemo, useRef, useState } from "react";
import { computeBonus, STUDIO_PRESETS } from "@bonus-builder/engine";
import type { EngineParamsInput, LeverFlags, ClassRow, CapacityMode, ThresholdMode } from "@bonus-builder/engine";
import { fetchKulaLocations, type EngineInputData, type LocationRow } from "@bonus-builder/adapters";
import { createMcpExecuteQuery } from "./lib/mcp.js";
import { loadStaffAnalysis, type StaffAnalysis } from "./lib/staff.js";
import { demoInput, demoBaseline, DEMO_MONTHS } from "./lib/demo.js";
import { loadMonth, loadMonths, loadBaselineWindow } from "./lib/data.js";
import { loadSettings, saveSettings, ALL_LOCATIONS, type Settings, type StudioPreset } from "./lib/store.js";
import { monthLabel, nextMonth, monthsEndingAt } from "./lib/format.js";
import { AllocationTable } from "./components/AllocationTable.js";
import { CompareView, type CompareEntry } from "./components/CompareView.js";
import { StaffPanel, type RosterMember } from "./components/StaffPanel.js";
import { Help } from "./components/Help.js";

const ALL = ALL_LOCATIONS;
const DEMO_LOC = "demo";
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

type Tab = "allocation" | "compare" | "staff";
type LocInput = { locationId: string; locationName: string; data: EngineInputData; baselineClasses?: ClassRow[] };

const LEVER_LABELS: { key: keyof LeverFlags; label: string; hint: string }[] = [
  {
    key: "retention",
    label: "Retention metric",
    hint: "Include retention in the blended score. Off → the score is capacity (fill) only.",
  },
  {
    key: "capacity",
    label: "Capacity metric",
    hint: "Include class fill in the blended score. Off → the score is retention only.",
  },
  {
    key: "minClassesGuard",
    label: "Min-classes guard",
    hint: "Exclude instructors with very few classes this month — too little data to score reliably. Off → include them anyway (still flagged).",
  },
  {
    key: "minMembersGuard",
    label: "Member floor",
    hint: "Exclude instructors who taught fewer than the member floor (default 15 distinct members) — with so few members, one no-show swings their retention. Off → flag only; they still compete for the pool.",
  },
];

function rosterFrom(inputs: LocInput[]): RosterMember[] {
  const m = new Map<string, { name: string; classes: number }>();
  for (const { data } of inputs)
    for (const c of data.classes) {
      const e = m.get(c.instructorStaffId) ?? { name: c.instructorName, classes: 0 };
      e.name = c.instructorName || e.name;
      e.classes += 1;
      m.set(c.instructorStaffId, e);
    }
  return [...m.entries()].map(([id, v]) => ({ id, name: v.name, classes: v.classes }));
}

export default function App() {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [tab, setTab] = useState<Tab>("allocation");
  const [locations, setLocations] = useState<LocationRow[]>([]);
  const [allocInputs, setAllocInputs] = useState<LocInput[]>([]);
  const [compareInputs, setCompareInputs] = useState<{ month: string; data: EngineInputData; baselineClasses?: ClassRow[] }[]>([]);
  const [status, setStatus] = useState<{ loading: boolean; error: string | null; note: string | null }>({
    loading: false,
    error: null,
    note: null,
  });

  const update = (patch: Partial<Settings>) => setSettings((s) => ({ ...s, ...patch }));
  useEffect(() => saveSettings(settings), [settings]);

  const params: EngineParamsInput = useMemo(
    () => ({
      pool: settings.pool,
      poolMode: settings.poolMode,
      poolFloorEnabled: settings.floorEnabled,
      poolFloorDollars: settings.floorDollars,
      poolCapEnabled: settings.capEnabled,
      poolCapPercentOfPay: settings.capPercentOfPay,
      weightRetention: settings.weightRetentionPct / 100,
      weightCapacity: (100 - settings.weightRetentionPct) / 100,
      capacityMode: settings.capacityMode,
      baselineMonths: settings.baselineMonths,
      thresholdMode: settings.thresholdMode,
      thresholdValue: settings.thresholdValue,
      minMembers: settings.minMembers,
      payPerClass: settings.payPerClass,
      superRate: settings.superRate,
      levers: settings.levers,
      payRateOverrides: settings.rateOverrides,
      excludeStaffIds: settings.excludeStaffIds,
    }),
    [settings],
  );

  const vsMode = settings.capacityMode === "vs_slot_history";
  /** [] → undefined, so the engine's `baseline_window_is_period` note fires. */
  const orUndef = (win: ClassRow[]): ClassRow[] | undefined => (win.length ? win : undefined);

  // Demo data loads synchronously; live data loads on explicit button press.
  useEffect(() => {
    if (settings.dataSource === "demo") {
      setAllocInputs([
        {
          locationId: DEMO_LOC,
          locationName: "Demo studio",
          data: demoInput(settings.month),
          baselineClasses: vsMode ? orUndef(demoBaseline(settings.month, settings.baselineMonths)) : undefined,
        },
      ]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.dataSource, settings.month, settings.capacityMode, settings.baselineMonths]);

  // Lazy, cached live staff-relationship analysis for the "Why" panel.
  const configured = Boolean(settings.connection.endpoint && settings.connection.token);
  const staffCache = useRef(new Map<string, StaffAnalysis | null>());
  const loadStaff = useMemo(() => {
    if (settings.dataSource !== "live" || !configured) return undefined;
    return async (staffId: string): Promise<StaffAnalysis | null> => {
      const cache = staffCache.current;
      if (cache.has(staffId)) return cache.get(staffId) ?? null;
      const res = await loadStaffAnalysis(settings.connection, staffId);
      cache.set(staffId, res);
      return res;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.dataSource, configured, settings.connection.endpoint, settings.connection.token]);

  const allocResults = useMemo(
    () =>
      allocInputs.map((x) => ({
        ...x,
        result: computeBonus({ periodLabel: settings.month, ...x.data, baselineClasses: x.baselineClasses, params }),
      })),
    [allocInputs, params, settings.month],
  );
  const roster = useMemo(() => rosterFrom(allocInputs), [allocInputs]);
  const compareEntries: CompareEntry[] = useMemo(
    () =>
      compareInputs.map((x) => ({
        month: x.month,
        result: computeBonus({ periodLabel: x.month, ...x.data, baselineClasses: x.baselineClasses, params }),
      })),
    [compareInputs, params],
  );

  async function loadLocations() {
    setStatus({ loading: true, error: null, note: null });
    try {
      const locs = await fetchKulaLocations(createMcpExecuteQuery(settings.connection));
      setLocations(locs);
      if (!settings.locationId && locs[0]) update({ locationId: locs[0].sourceExternalId, locationName: locs[0].name });
      setStatus({ loading: false, error: null, note: `${locs.length} locations loaded` });
    } catch (e) {
      setStatus({ loading: false, error: errMsg(e), note: null });
    }
  }

  async function loadAllocation(force = false) {
    setStatus({ loading: true, error: null, note: null });
    try {
      if (settings.dataSource === "demo") {
        setAllocInputs([
          {
            locationId: DEMO_LOC,
            locationName: "Demo studio",
            data: demoInput(settings.month),
            baselineClasses: vsMode ? orUndef(demoBaseline(settings.month, settings.baselineMonths)) : undefined,
          },
        ]);
        setStatus({ loading: false, error: null, note: null });
        return;
      }

      // "All locations" is the default: fetch the list automatically (so a reload
      // doesn't force a manual "Load locations"), then run each one separately.
      let locs = locations;
      if (settings.locationId === ALL && locs.length === 0) {
        locs = await fetchKulaLocations(createMcpExecuteQuery(settings.connection));
        setLocations(locs);
      }

      let targets: { sourceExternalId: string; name: string }[];
      if (settings.locationId === ALL) {
        if (locs.length === 0) throw new Error("No locations found for this connection.");
        targets = locs;
      } else if (settings.locationId) {
        const known = locs.find((l) => l.sourceExternalId === settings.locationId);
        targets = [{ sourceExternalId: settings.locationId, name: known?.name || settings.locationName || settings.locationId }];
      } else {
        throw new Error("Pick a location first.");
      }

      const out: LocInput[] = [];
      for (const loc of targets) {
        const { data } = await loadMonth(settings.connection, loc.sourceExternalId, settings.month, { forceRefresh: force });
        // In "all" mode, skip locations with no classes this month (no empty cards).
        if (data.classes.length > 0 || targets.length === 1) {
          // vs-slot-history needs the trailing class window (cache-first, so
          // re-runs and the compare view share the fetch).
          const baselineClasses = vsMode
            ? orUndef(
                await loadBaselineWindow(settings.connection, loc.sourceExternalId, settings.month, settings.baselineMonths, {
                  forceRefresh: force,
                }),
              )
            : undefined;
          out.push({ locationId: loc.sourceExternalId, locationName: loc.name, data, baselineClasses });
        }
      }
      setAllocInputs(out);
      setStatus({
        loading: false,
        error: null,
        note: out.length === 0 ? `No classes found at any location for ${monthLabel(settings.month)}.` : null,
      });
    } catch (e) {
      setStatus({ loading: false, error: errMsg(e), note: null });
    }
  }

  async function loadCompare(force = false) {
    setStatus({ loading: true, error: null, note: null });
    try {
      const months = monthsEndingAt(settings.month, settings.compareMonths);
      if (settings.dataSource === "demo") {
        setCompareInputs(
          months.map((m) => ({
            month: m,
            data: demoInput(m),
            baselineClasses: vsMode ? orUndef(demoBaseline(m, settings.baselineMonths)) : undefined,
          })),
        );
      } else {
        if (settings.locationId === ALL || !settings.locationId) throw new Error("Pick a single location to compare months.");
        const map = await loadMonths(settings.connection, settings.locationId, months, { forceRefresh: force });
        const out: { month: string; data: EngineInputData; baselineClasses?: ClassRow[] }[] = [];
        for (const m of months.filter((x) => map.has(x))) {
          const baselineClasses = vsMode
            ? orUndef(await loadBaselineWindow(settings.connection, settings.locationId, m, settings.baselineMonths, { forceRefresh: force }))
            : undefined;
          out.push({ month: m, data: map.get(m)!, baselineClasses });
        }
        setCompareInputs(out);
      }
      setStatus({ loading: false, error: null, note: null });
    } catch (e) {
      setStatus({ loading: false, error: errMsg(e), note: null });
    }
  }

  return (
    <div className="app">
      <header className="app-header">
        <div>
          <span className="eyebrow">Instructor Bonus Builder</span>
          <h1>Reward the teachers who grow the studio</h1>
          <p>
            A pool split on the two things a teacher can actually move: whether members keep coming back, and how full
            they keep the room. Both are ranked across the team, the pot is worked out in the open, and every number is
            deterministic, explained, and exportable.{" "}
            <a
              href="https://github.com/kulaforbusiness/instructor-bonus-builder/blob/main/docs/HOW-IT-WORKS.md"
              target="_blank"
              rel="noreferrer"
            >
              How it works, in plain words ↗
            </a>
          </p>
        </div>
      </header>

      <div className="layout">
        <div>
          <SourceCard settings={settings} update={update} locations={locations} loadLocations={loadLocations} status={status} />
          <ScenarioCard settings={settings} update={update} />
          <LeversCard settings={settings} update={update} />
        </div>

        <div>
          <div className="tabs">
            {(["allocation", "compare", "staff"] as Tab[]).map((t) => (
              <button key={t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>
                {t === "allocation" ? "Allocation" : t === "compare" ? "Compare months" : "Staff"}
              </button>
            ))}
          </div>

          {status.error && <div className="notice warn">{status.error}</div>}
          {status.note && <div className="notice">{status.note}</div>}

          {tab === "allocation" && (
            <>
              {settings.dataSource === "live" && (
                <div className="loadbar">
                  <button className="btn" onClick={() => loadAllocation(false)} disabled={status.loading}>
                    {status.loading ? "Loading…" : "Load / refresh"}
                  </button>
                  <button className="btn ghost" onClick={() => loadAllocation(true)} disabled={status.loading}>
                    Force re-fetch
                  </button>
                </div>
              )}
              {allocResults.length === 0 ? (
                <div className="card"><p className="muted">Load data to see the allocation.</p></div>
              ) : (
                allocResults.map((x) => (
                  <AllocationTable
                    key={x.locationId}
                    result={x.result}
                    title={settings.locationId === ALL || allocResults.length > 1 ? x.locationName : undefined}
                    loadStaffAnalysis={loadStaff}
                  />
                ))
              )}
            </>
          )}

          {tab === "compare" && (
            <>
              <div className="loadbar">
                <button className="btn" onClick={() => loadCompare(false)} disabled={status.loading}>
                  {status.loading ? "Loading…" : `Load ${settings.compareMonths} months`}
                </button>
                <button className="btn ghost" onClick={() => loadCompare(true)} disabled={status.loading}>
                  Force re-fetch
                </button>
              </div>
              <CompareView entries={compareEntries} />
            </>
          )}

          {tab === "staff" && (
            <StaffPanel
              roster={roster}
              defaultRate={settings.payPerClass}
              superRate={settings.superRate}
              rateOverrides={settings.rateOverrides}
              excluded={settings.excludeStaffIds}
              onRate={(id, value) => {
                const next = { ...settings.rateOverrides };
                if (value === null || Number.isNaN(value)) delete next[id];
                else next[id] = value;
                update({ rateOverrides: next });
              }}
              onExclude={(id, exclude) => {
                const set = new Set(settings.excludeStaffIds);
                if (exclude) set.add(id);
                else set.delete(id);
                update({ excludeStaffIds: [...set] });
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function SourceCard(props: {
  settings: Settings;
  update: (p: Partial<Settings>) => void;
  locations: LocationRow[];
  loadLocations: () => void;
  status: { loading: boolean };
}) {
  const { settings, update, locations, loadLocations, status } = props;
  const configured = Boolean(settings.connection.endpoint && settings.connection.token);
  const [editing, setEditing] = useState(!configured);

  const host = (() => {
    try {
      return new URL(settings.connection.endpoint).host;
    } catch {
      return settings.connection.endpoint || "—";
    }
  })();

  const locationPicker = locations.length > 0 && (
    <div className="field">
      <label>Location</label>
      <select
        className="select"
        value={settings.locationId}
        onChange={(e) => {
          const loc = locations.find((l) => l.sourceExternalId === e.target.value);
          update({ locationId: e.target.value, locationName: loc?.name ?? (e.target.value === ALL ? "All locations" : "") });
        }}
      >
        <option value={ALL}>All locations</option>
        {locations.map((l) => (
          <option key={l.sourceExternalId} value={l.sourceExternalId}>
            {l.name}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <div className="card">
      <h2>Data source</h2>
      <div className="seg" style={{ marginBottom: 16 }}>
        <button className={settings.dataSource === "demo" ? "active" : ""} onClick={() => update({ dataSource: "demo" })}>
          Demo
        </button>
        <button className={settings.dataSource === "live" ? "active" : ""} onClick={() => update({ dataSource: "live" })}>
          Live (Kula)
        </button>
      </div>

      {settings.dataSource === "demo" && (
        <p className="muted">Built-in sample studio — five instructors across morning, evening and weekend slots.</p>
      )}

      {settings.dataSource === "live" && configured && !editing && (
        <>
          <div className="conn">
            <span className="conn-dot" />
            <div className="conn-meta">
              <div className="conn-host mono">{host}</div>
              <div className="muted">MCP connected · saved in this browser</div>
            </div>
            <button className="btn ghost" onClick={() => setEditing(true)}>
              Configure
            </button>
          </div>
          <button className="btn ghost" onClick={loadLocations} disabled={status.loading} style={{ marginTop: 12, marginBottom: 4 }}>
            {status.loading ? "…" : locations.length > 0 ? "Reload locations" : "Load locations"}
          </button>
          {locationPicker}
        </>
      )}

      {settings.dataSource === "live" && (!configured || editing) && (
        <>
          <div className="conn-help">
            <strong>Where do I get these?</strong> In your Kula console (<b>kula-org-admin</b>), open{" "}
            <b>Settings → Integrations → MCP&nbsp;Tokens</b> and create a token — pick scope <code>operations</code> or{" "}
            <code>admin</code>. The console shows the token and its <b>endpoint URL</b>; paste both below.{" "}
            <a href="https://docs.kula.digital" target="_blank" rel="noreferrer">
              Developer guide ↗
            </a>
          </div>
          <div className="field">
            <label>MCP endpoint</label>
            <input
              className="input"
              placeholder="https://mcp.kula.digital/mcp"
              value={settings.connection.endpoint}
              onChange={(e) => update({ connection: { ...settings.connection, endpoint: e.target.value } })}
            />
          </div>
          <div className="field">
            <label>Bearer token</label>
            <input
              className="input"
              type="password"
              placeholder="paste token"
              value={settings.connection.token}
              onChange={(e) => update({ connection: { ...settings.connection, token: e.target.value } })}
            />
          </div>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn" disabled={!configured} onClick={() => { setEditing(false); loadLocations(); }}>
              Save &amp; connect
            </button>
            {configured && (
              <button className="btn ghost" style={{ flex: "0 0 auto" }} onClick={() => setEditing(false)}>
                Cancel
              </button>
            )}
          </div>
          <p className="muted" style={{ marginTop: 8 }}>
            Saved locally on this device — only ever sent to the MCP endpoint above.
          </p>
        </>
      )}
    </div>
  );
}

function ScenarioCard({ settings, update }: { settings: Settings; update: (p: Partial<Settings>) => void }) {
  const applyPreset = (p: StudioPreset) => {
    if (p === "custom") {
      update({ preset: p });
      return;
    }
    update({ preset: p, capacityMode: STUDIO_PRESETS[p].capacityMode ?? "absolute_fill" });
  };

  return (
    <div className="card">
      <h2>Scenario</h2>

      {settings.dataSource === "demo" && (
        <div className="field">
          <label>
            Starting point <Help text="A starting point, not a lock — both start on absolute fill. A high-rotation roster can also try 'vs slot history'. Selecting one re-applies its defaults. Only shown for the demo — live studios configure these directly below." />
          </label>
          <div className="seg">
            <button className={settings.preset === "rotating" ? "active" : ""} onClick={() => applyPreset("rotating")}>
              Rotating roster
            </button>
            <button className={settings.preset === "fixed" ? "active" : ""} onClick={() => applyPreset("fixed")}>
              Fixed roster
            </button>
            <button className={settings.preset === "custom" ? "active" : ""} onClick={() => applyPreset("custom")}>
              Custom
            </button>
          </div>
        </div>
      )}

      <div className="field">
        <label>Bonus pool</label>
        <div className="row">
          <input className="input pool-input" type="number" min={0} value={settings.pool} onChange={(e) => update({ pool: Number(e.target.value) })} />
          <div className="seg" style={{ flex: "0 0 auto" }}>
            <button className={settings.poolMode === "fixed_dollar" ? "active" : ""} onClick={() => update({ poolMode: "fixed_dollar" })}>
              $
            </button>
            <button className={settings.poolMode === "percent_of_payroll" ? "active" : ""} onClick={() => update({ poolMode: "percent_of_payroll" })}>
              % of pay
            </button>
          </div>
        </div>
        {settings.poolMode === "percent_of_payroll" && (
          <>
            <div className="toggle" style={{ marginTop: 8 }}>
              <span className="label">
                Floor <Help text="Guarantee a minimum pool in dollars, even when the percentage lands lower. Off by default. The cap always wins if the two conflict." />
              </span>
              <span className="row" style={{ gap: 8 }}>
                {settings.floorEnabled && (
                  <input
                    className="input pool-input"
                    type="number"
                    min={0}
                    value={settings.floorDollars}
                    onChange={(e) => update({ floorDollars: Number(e.target.value) })}
                    aria-label="Floor dollars"
                  />
                )}
                <button
                  className="switch"
                  data-on={settings.floorEnabled}
                  aria-pressed={settings.floorEnabled}
                  aria-label="Floor"
                  onClick={() => update({ floorEnabled: !settings.floorEnabled })}
                />
              </span>
            </div>
            <div className="toggle">
              <span className="label">
                Cap <Help text="The hard outer bound: the pool never exceeds this share of total instructor pay, whatever the percentage or floor says. On by default at 10%." />
              </span>
              <span className="row" style={{ gap: 8 }}>
                {settings.capEnabled && (
                  <input
                    className="input pool-input"
                    type="number"
                    min={0}
                    max={100}
                    value={settings.capPercentOfPay}
                    onChange={(e) => update({ capPercentOfPay: Number(e.target.value) })}
                    aria-label="Cap percent of pay"
                  />
                )}
                <button
                  className="switch"
                  data-on={settings.capEnabled}
                  aria-pressed={settings.capEnabled}
                  aria-label="Cap"
                  onClick={() => update({ capEnabled: !settings.capEnabled })}
                />
              </span>
            </div>
            <div className="muted" style={{ marginTop: 4 }}>
              Resolved as min( max(raw, floor), cap ) — the live dollar figure shows above the allocation.
            </div>
          </>
        )}
      </div>

      <div className="field">
        <label>
          Capacity measured as{" "}
          <Help text="Absolute fill (default): attendance ÷ the room's own capacity — fair wherever teachers keep their slots, and tenure helps. Vs slot history: fill against that exact day-and-time's 6-month median, pooled across teachers — only fair where slots genuinely rotate. Where one teacher owns a slot they'd be their own yardstick; the app warns when that happens." />
        </label>
        <select
          className="select"
          value={settings.capacityMode}
          onChange={(e) => update({ capacityMode: e.target.value as CapacityMode, preset: "custom" })}
        >
          <option value="absolute_fill">Absolute fill — how full is the room</option>
          <option value="vs_slot_history">Vs slot history — fill against the slot's usual</option>
        </select>
        {settings.capacityMode === "vs_slot_history" && (
          <div className="row" style={{ marginTop: 8, alignItems: "center", gap: 8 }}>
            <span className="label">History window (months)</span>
            <input
              className="input pool-input"
              type="number"
              min={1}
              max={12}
              value={settings.baselineMonths}
              onChange={(e) => update({ baselineMonths: Number(e.target.value) })}
              aria-label="Baseline months"
            />
          </div>
        )}
      </div>

      <div className="field">
        <label>
          The bar{" "}
          <Help text="Who shares the pool. Team median: only teachers above the middle of this month's scores earn, by how far they clear it. Fixed: a bar you set (0 pays everyone with any positive score, pro-rata)." />
        </label>
        <div className="row">
          <div className="seg">
            <button
              className={settings.thresholdMode === "cohort_median" ? "active" : ""}
              onClick={() => update({ thresholdMode: "cohort_median" })}
            >
              Team median
            </button>
            <button
              className={settings.thresholdMode === "fixed_value" ? "active" : ""}
              onClick={() => update({ thresholdMode: "fixed_value" })}
            >
              Fixed
            </button>
          </div>
          {settings.thresholdMode === "fixed_value" && (
            <input
              className="input pool-input"
              type="number"
              min={0}
              max={1}
              step={0.05}
              value={settings.thresholdValue}
              onChange={(e) => update({ thresholdValue: Number(e.target.value) })}
              aria-label="Fixed bar"
            />
          )}
        </div>
      </div>

      <div className="field">
        <label>
          Member floor — {settings.minMembers} members{" "}
          <Help text="Below this many distinct members in the month, a teacher's retention is noise (one no-show swings it). The Member floor lever decides whether they're excluded from the pool or just flagged." />
        </label>
        <input
          type="range"
          min={5}
          max={30}
          step={1}
          value={settings.minMembers}
          onChange={(e) => update({ minMembers: Number(e.target.value) })}
        />
      </div>

      <div className="field">
        <label>Month</label>
        {settings.dataSource === "demo" ? (
          <select className="select" value={settings.month} onChange={(e) => update({ month: e.target.value })}>
            {DEMO_MONTHS.map((m) => (
              <option key={m} value={m}>{monthLabel(m)}</option>
            ))}
          </select>
        ) : (
          <input className="input" type="month" value={settings.month} onChange={(e) => update({ month: e.target.value })} />
        )}
        <div className="muted" style={{ marginTop: 4 }}>Retention measured into {monthLabel(nextMonth(settings.month))}</div>
      </div>

      <div className="field">
        <label>Weighting — retention {settings.weightRetentionPct}% / capacity {100 - settings.weightRetentionPct}%</label>
        <input type="range" min={0} max={100} step={5} value={settings.weightRetentionPct} onChange={(e) => update({ weightRetentionPct: Number(e.target.value) })} />
        <div className="weight-readout">
          <span>Retention</span>
          <span>Capacity</span>
        </div>
      </div>

      <div className="field">
        <label>Compare window — {settings.compareMonths} months</label>
        <input type="range" min={3} max={6} step={1} value={settings.compareMonths} onChange={(e) => update({ compareMonths: Number(e.target.value) })} />
      </div>
    </div>
  );
}

function LeversCard({ settings, update }: { settings: Settings; update: (p: Partial<Settings>) => void }) {
  return (
    <div className="card">
      <h2>Levers</h2>
      <p className="muted" style={{ marginTop: "-8px", marginBottom: "12px" }}>Turn any lever off to compare. Disabling a metric renormalises the blend.</p>
      {LEVER_LABELS.map(({ key, label, hint }) => (
        <div className="toggle" key={key}>
          <span className="label">
            {label} <Help text={hint} />
          </span>
          <button
            className="switch"
            data-on={settings.levers[key]}
            aria-pressed={settings.levers[key]}
            aria-label={label}
            onClick={() => update({ levers: { ...settings.levers, [key]: !settings.levers[key] } })}
          />
        </div>
      ))}
    </div>
  );
}
