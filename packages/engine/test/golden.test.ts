import { describe, it, expect } from "vitest";
import { computeBonus } from "../src/engine.js";
import type { ClassRow, AttendanceRow, EngineInput } from "../src/types.js";

// A richer fixture exercising both capacity modes under DEFAULT params (guards
// on), an instructor with no next-period data, a zero-capacity class, and an
// owned slot. Both runs are snapshotted as golden masters: any number that
// moves forces a conscious diff.
//
// Roster (period 2026-05, capacity 20 unless noted):
//   alison  Mon 06:00 ×3, att 16/17/18 → fill .85 | pop 18, 16 returned → ret .8889
//   ben     Mon 06:00 ×3, att 10/9/11  → fill .50 | pop 11,  5 returned → ret .4545  (below member floor)
//   cara    Mon 18:00 ×3, att 19/18/20 → fill .95 | pop 20, 14 returned → ret .70
//   dan     Mon 18:00 ×3, att  8/7/9   → fill .40 | pop  9,  2 returned → ret .2222  (below member floor)
//   finn    Mon 06:00 ×3 (one cap 0), no attendance rows → retention null (capacity-only)
//   eve     Sat 09:00 ×3, cap 15, att 12/12/12 → fill .80 | pop 16, 8 returned → ret .50
//
// DEFAULT guards: minMembers 15 excludes ben (11), dan (9), finn (0).
// Cohort = alison, cara, eve.
//
// Run 1 (absolute fill) hand-derivation for the top rows:
//   retention ranks (min .5, max .8889): alison 1, cara .5143, eve 0
//   fill ranks      (min .80, max .95):  alison .3333, cara 1, eve 0
//   scores (60/40): alison .7333, cara .7086, eve 0 → median (odd) = .7086
//   cara sits exactly at the bar (0); alison is .0248 above → alison takes the pool.
//
// Run 2 (vs slot history) uses an explicit 3-month window:
//   Mon 06:00 median fill .60 / headcount 12 (alison 3 obs, ben 2, finn 1 — not owned)
//   Mon 18:00 median fill .625 / headcount 12.5 (cara 3, dan 3 — tie, not owned)
//   Sat 09:00 median fill .80 / headcount 12 (eve 3 of 3 → OWNED)
//   capacityScoreRaw: alison mean(.8,.85,.9)/.6 = 1.4167, cara 1.52, eve 1.0
//   ranks (min 1.0, max 1.52): alison .8013, cara 1, eve 0
//   scores: alison .9205, cara .7086, eve 0 → median .7086 → alison takes the pool.

const CAP = 20;

function makeFixture(): EngineInput {
  const classes: ClassRow[] = [];
  const attendance: AttendanceRow[] = [];
  const returned = new Set<string>();

  const defs = [
    { id: "alison", name: "Alison", weekday: 1, hour: 6, template: "spin-am", att: [16, 17, 18], retain: 0.9 },
    { id: "ben", name: "Ben", weekday: 1, hour: 6, template: "spin-am", att: [10, 9, 11], retain: 0.5 },
    { id: "cara", name: "Cara", weekday: 1, hour: 18, template: "spin-pm", att: [19, 18, 20], retain: 0.7 },
    { id: "dan", name: "Dan", weekday: 1, hour: 18, template: "spin-pm", att: [8, 7, 9], retain: 0.3 },
  ];

  for (const d of defs) {
    const maxAtt = Math.max(...d.att);
    const pool = Array.from({ length: maxAtt }, (_, i) => `${d.id}-m${i + 1}`);
    pool.slice(0, Math.floor(maxAtt * d.retain)).forEach((m) => returned.add(m));
    d.att.forEach((n, k) => {
      const id = `${d.id}-c${k + 1}`;
      classes.push({
        classSessionId: id,
        instructorStaffId: d.id,
        instructorName: d.name,
        locationId: "studio",
        weekday: d.weekday,
        hour: d.hour,
        capacity: CAP,
        attendedCount: n,
        classTemplateId: d.template,
        className: "Spin",
      });
      pool.slice(0, n).forEach((m) => attendance.push({ memberId: m, classSessionId: id }));
    });
  }

  // Finn — three classes (eligible by count) but NO attendance rows (population
  // 0 ⇒ retention null ⇒ capacity-only fallback), and one zero-capacity class.
  [0, 1, 2].forEach((k) =>
    classes.push({
      classSessionId: `finn-c${k + 1}`,
      instructorStaffId: "finn",
      instructorName: "Finn",
      locationId: "studio",
      weekday: 1,
      hour: 6,
      capacity: k === 2 ? 0 : CAP,
      attendedCount: k === 2 ? 4 : 5,
      classTemplateId: "spin-am",
      className: "Spin",
    }),
  );

  // Eve — sole owner of Sat 09:00 (cap 15). Population 16 (rolling windows of
  // 12), 8 returned → retention .5.
  const eveMembers = Array.from({ length: 16 }, (_, i) => `eve-m${i + 1}`);
  eveMembers.slice(0, 8).forEach((m) => returned.add(m));
  [0, 1, 2].forEach((k) => {
    const id = `eve-c${k + 1}`;
    classes.push({
      classSessionId: id,
      instructorStaffId: "eve",
      instructorName: "Eve",
      locationId: "studio",
      weekday: 6,
      hour: 9,
      capacity: 15,
      attendedCount: 12,
      classTemplateId: "yoga-sat",
      className: "Yoga",
    });
    eveMembers.slice(k * 2, k * 2 + 12).forEach((m) => attendance.push({ memberId: m, classSessionId: id }));
  });

  return {
    periodLabel: "2026-05",
    classes,
    attendance,
    returnedMemberIds: [...returned],
    params: { pool: 5000 }, // everything else at the locked defaults
  };
}

/** A trailing window with known slot medians (see the derivation above). */
function makeBaselineWindow(): ClassRow[] {
  const mk = (id: string, instructor: string, weekday: number, hour: number, capacity: number, attended: number): ClassRow => ({
    classSessionId: id,
    instructorStaffId: instructor,
    instructorName: instructor[0].toUpperCase() + instructor.slice(1),
    locationId: "studio",
    weekday,
    hour,
    capacity,
    attendedCount: attended,
    classTemplateId: hour === 9 ? "yoga-sat" : hour === 6 ? "spin-am" : "spin-pm",
    className: hour === 9 ? "Yoga" : "Spin",
  });
  return [
    // Mon 06:00 — fills .6/.7/.8 (alison), .5/.6 (ben), .4 (finn) → median .6, heads median 12
    mk("h-al-1", "alison", 1, 6, CAP, 12),
    mk("h-al-2", "alison", 1, 6, CAP, 14),
    mk("h-al-3", "alison", 1, 6, CAP, 16),
    mk("h-be-1", "ben", 1, 6, CAP, 10),
    mk("h-be-2", "ben", 1, 6, CAP, 12),
    mk("h-fi-1", "finn", 1, 6, CAP, 8),
    // Mon 18:00 — fills .9/.8/.85 (cara), .45/.4/.35 (dan) → median .625, heads median 12.5
    mk("h-ca-1", "cara", 1, 18, CAP, 18),
    mk("h-ca-2", "cara", 1, 18, CAP, 16),
    mk("h-ca-3", "cara", 1, 18, CAP, 17),
    mk("h-da-1", "dan", 1, 18, CAP, 9),
    mk("h-da-2", "dan", 1, 18, CAP, 8),
    mk("h-da-3", "dan", 1, 18, CAP, 7),
    // Sat 09:00 — eve only: fills .6667/.8/.9333 → median .8, heads median 12. OWNED.
    mk("h-ev-1", "eve", 6, 9, 15, 10),
    mk("h-ev-2", "eve", 6, 9, 15, 12),
    mk("h-ev-3", "eve", 6, 9, 15, 14),
  ];
}

const slim = (result: ReturnType<typeof computeBonus>) => ({
  pool: result.pool,
  capacityMode: result.capacityMode,
  threshold: result.threshold,
  notes: result.notes,
  audit: { suspect: result.capacityAudit.suspect, reasons: result.capacityAudit.reasons },
  ownedSlots: result.ownedSlots.map((s) => ({ slot: s.slotLabel, owner: s.dominantInstructorId, share: s.dominantShare })),
  paramsHash: result.paramsHash,
  rows: result.rows.map((r) => ({
    id: r.instructorStaffId,
    classes: r.classes,
    retentionPct: r.retentionPct,
    capacityPct: r.capacityPct,
    capacityScoreRaw: r.capacityScoreRaw,
    retNorm: r.retNorm,
    capNorm: r.capNorm,
    score: r.score,
    eligibleWeight: r.eligibleWeight,
    drawAboveSlot: r.drawAboveSlot,
    baselineTier: r.baselineTier,
    aboveThreshold: r.aboveThreshold,
    bonus: r.bonusDollars,
    flags: r.flags,
  })),
});

describe("engine — golden master (absolute fill, default guards)", () => {
  const result = computeBonus(makeFixture());
  const get = (id: string) => result.rows.find((r) => r.instructorStaffId === id)!;

  it("conserves the pool exactly", () => {
    const total = result.rows.reduce((s, r) => s + r.bonusDollars, 0);
    expect(total).toBe(result.poolAllocated);
    expect(result.poolAllocated).toBe(5000); // someone cleared the bar
    expect(result.poolUnallocated).toBe(0);
  });

  it("never pays a negative bonus", () => {
    for (const r of result.rows) expect(r.bonusDollars).toBeGreaterThanOrEqual(0);
  });

  it("enforces the member floor: noisy populations are flagged, excluded, and visible", () => {
    for (const id of ["ben", "dan", "finn"]) {
      const row = get(id);
      expect(row.flags).toContain("below_member_floor");
      expect(row.eligibleWeight).toBe(0);
      expect(row.bonusDollars).toBe(0);
    }
    expect(result.rows).toHaveLength(6); // excluded ≠ hidden
  });

  it("flags the no-population instructor with a capacity-only fallback", () => {
    const finn = get("finn");
    expect(finn.retentionPct).toBeNull();
    expect(finn.flags).toContain("capacity_only_fallback");
    expect(finn.excludedZeroCapacity).toBe(1);
  });

  it("passes the capacity audit (two real room sizes, low missing)", () => {
    expect(result.capacityAudit.suspect).toBe(false);
    expect(result.capacityAudit.distinctCapacities).toEqual([15, 20]);
  });

  it("matches the committed golden snapshot", () => {
    expect(slim(result)).toMatchSnapshot();
  });
});

describe("engine — golden master (vs slot history, explicit window)", () => {
  const input = { ...makeFixture(), baselineClasses: makeBaselineWindow() };
  input.params = { ...input.params, capacityMode: "vs_slot_history" };
  const result = computeBonus(input);
  const get = (id: string) => result.rows.find((r) => r.instructorStaffId === id)!;

  it("scores against each slot's trailing median (hand-derived spot checks)", () => {
    expect(get("alison").capacityScoreRaw).toBe(1.4167); // mean(.8,.85,.9) ÷ .6
    expect(get("cara").capacityScoreRaw).toBe(1.52); // mean(.95,.9,1.0) ÷ .625
    expect(get("eve").capacityScoreRaw).toBe(1); // .8 ÷ own median .8
    expect(get("alison").drawAboveSlot).toBe(15); // (16+17+18) − 3×12
  });

  it("diagnoses the owned slot and warns its owner", () => {
    expect(result.ownedSlots.map((s) => s.slotLabel)).toEqual(["Sat 09:00"]);
    expect(result.ownedSlots[0].dominantInstructorId).toBe("eve");
    expect(get("eve").flags).toContain("own_slot_baseline");
    expect(get("alison").flags).not.toContain("own_slot_baseline");
  });

  it("used the supplied window, not the period", () => {
    expect(result.notes).not.toContain("baseline_window_is_period");
  });

  it("matches the committed golden snapshot", () => {
    expect(slim(result)).toMatchSnapshot();
  });
});
