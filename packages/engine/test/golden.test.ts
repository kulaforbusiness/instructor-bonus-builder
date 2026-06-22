import { describe, it, expect } from "vitest";
import { computeBonus } from "../src/engine.js";
import type { ClassRow, AttendanceRow, EngineInput } from "../src/types.js";

// A richer, normalisation-ON fixture exercising multiple slots, an instructor
// with no next-period data, and a zero-capacity class. The full result is
// snapshotted as a golden master: any number that moves forces a conscious diff.

const CAP = 20;

function makeFixture(): EngineInput {
  const classes: ClassRow[] = [];
  const attendance: AttendanceRow[] = [];
  const returned = new Set<string>();

  const defs = [
    { id: "alison", name: "Alison", slot: "am" as const, att: [16, 17, 18], retain: 0.9 },
    { id: "ben", name: "Ben", slot: "am" as const, att: [10, 9, 11], retain: 0.5 },
    { id: "cara", name: "Cara", slot: "pm" as const, att: [19, 18, 20], retain: 0.7 },
    { id: "dan", name: "Dan", slot: "pm" as const, att: [8, 7, 9], retain: 0.3 },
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
        weekday: 1,
        hour: d.slot === "am" ? 6 : 18,
        capacity: CAP,
        attendedCount: n,
        classTemplateId: d.slot === "am" ? "spin-am" : "spin-pm",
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

  return {
    periodLabel: "2026-05",
    classes,
    attendance,
    returnedMemberIds: [...returned],
    params: { pool: 5000 }, // all other params default (normalisation on, cut on, guard on)
  };
}

describe("engine — golden master (normalisation on)", () => {
  const result = computeBonus(makeFixture());

  it("conserves the pool exactly", () => {
    const total = result.rows.reduce((s, r) => s + r.bonusDollars, 0);
    expect(total).toBe(result.poolAllocated);
    expect(result.poolAllocated).toBe(5000); // there are qualifiers
    expect(result.poolUnallocated).toBe(0);
  });

  it("never pays a negative bonus", () => {
    for (const r of result.rows) expect(r.bonusDollars).toBeGreaterThanOrEqual(0);
  });

  it("rewards the strong off-peak/peak performers over the weak ones", () => {
    const get = (id: string) => result.rows.find((r) => r.instructorStaffId === id)!;
    expect(get("alison").bonusDollars).toBeGreaterThan(get("ben").bonusDollars);
    expect(get("cara").bonusDollars).toBeGreaterThan(get("dan").bonusDollars);
  });

  it("flags the no-population instructor with a capacity-only fallback", () => {
    const finn = result.rows.find((r) => r.instructorStaffId === "finn")!;
    expect(finn.retentionPct).toBeNull();
    expect(finn.flags).toContain("capacity_only_fallback");
    expect(finn.excludedZeroCapacity).toBe(1);
  });

  it("matches the committed golden snapshot", () => {
    const slim = result.rows.map((r) => ({
      id: r.instructorStaffId,
      classes: r.classes,
      retentionPct: r.retentionPct,
      capacityPct: r.capacityPct,
      score: r.score,
      drawAboveSlot: r.drawAboveSlot,
      baselineTier: r.baselineTier,
      aboveBaseline: r.aboveBaseline,
      bonus: r.bonusDollars,
      flags: r.flags,
    }));
    expect({ pool: result.pool, paramsHash: result.paramsHash, rows: slim }).toMatchSnapshot();
  });
});
