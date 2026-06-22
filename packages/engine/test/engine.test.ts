import { describe, it, expect } from "vitest";
import { computeBonus } from "../src/engine.js";
import type { ClassRow, AttendanceRow, EngineInput, EngineParamsInput } from "../src/types.js";

const cls = (over: Partial<ClassRow> & { classSessionId: string; instructorStaffId: string }): ClassRow => ({
  instructorName: over.instructorStaffId,
  locationId: "core24",
  weekday: 3,
  hour: 6,
  capacity: 10,
  attendedCount: 5,
  className: "Spin",
  classTemplateId: "spin",
  ...over,
});

const att = (members: string[], session: string): AttendanceRow[] =>
  members.map((m) => ({ memberId: m, classSessionId: session }));

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

function build(classes: ClassRow[], attendance: AttendanceRow[], returned: string[], params: EngineParamsInput): EngineInput {
  return { periodLabel: "2026-05", classes, attendance, returnedMemberIds: returned, params };
}

describe("engine — levers and edge cases", () => {
  it("throws if both metric levers are off", () => {
    expect(() =>
      computeBonus(build([cls({ classSessionId: "c", instructorStaffId: "A" })], [], [], {
        levers: { retention: false, capacity: false },
      })),
    ).toThrow();
  });

  it("capacity lever off ⇒ retention-only blend", () => {
    const input = build(
      [cls({ classSessionId: "cA", instructorStaffId: "A", attendedCount: 8 })],
      att(["m1", "m2", "m3", "m4"], "cA"),
      ["m1", "m2", "m3"],
      {
        levers: { capacity: false, timeslotNormalisation: false, minClassesGuard: false, aboveBaselineCut: false },
      },
    );
    const r = computeBonus(input);
    expect(r.weights).toEqual({ retention: 1, capacity: 0 });
    const a = r.rows[0];
    // score is purely retNorm when capacity is off
    expect(a.score).toBeCloseTo(a.retNorm as number, 4);
    expect(a.capacityPct).not.toBeNull(); // still displayed, just not scored
  });

  it("excludes zero/null-capacity classes from the capacity mean (no silent divide)", () => {
    const input = build(
      [
        cls({ classSessionId: "c1", instructorStaffId: "A", capacity: 10, attendedCount: 5 }),
        cls({ classSessionId: "c2", instructorStaffId: "A", capacity: 0, attendedCount: 4 }),
      ],
      [],
      [],
      { levers: { minClassesGuard: false } },
    );
    const a = computeBonus(input).rows[0];
    expect(a.capacityPct).toBe(50); // only the capacity>0 class counts
    expect(a.excludedZeroCapacity).toBe(1);
  });

  it("no instructor above baseline ⇒ pool stays unallocated and is flagged", () => {
    // A single instructor IS its own baseline, so every norm = 1.0, score = 1.0,
    // which is not > 1.0 under the default ratio cut.
    const input = build(
      [
        cls({ classSessionId: "c1", instructorStaffId: "A", attendedCount: 5 }),
        cls({ classSessionId: "c2", instructorStaffId: "A", attendedCount: 5 }),
        cls({ classSessionId: "c3", instructorStaffId: "A", attendedCount: 5 }),
      ],
      att(["m1", "m2", "m3"], "c1"),
      ["m1"],
      { pool: 5000 },
    );
    const r = computeBonus(input);
    expect(r.rows[0].aboveBaseline).toBe(false);
    expect(r.poolAllocated).toBe(0);
    expect(r.poolUnallocated).toBe(5000);
    expect(r.notes).toContain("no_qualifiers_pool_unallocated");
  });

  it("below-baseline instructors get $0 and stay in the table; Σ bonus == pool", () => {
    // Same slot; A draws 0.9 fill + perfect retention, B draws 0.3 fill + zero.
    const classes = [
      cls({ classSessionId: "cA1", instructorStaffId: "A", attendedCount: 9 }),
      cls({ classSessionId: "cA2", instructorStaffId: "A", attendedCount: 9 }),
      cls({ classSessionId: "cB1", instructorStaffId: "B", attendedCount: 3 }),
      cls({ classSessionId: "cB2", instructorStaffId: "B", attendedCount: 3 }),
    ];
    const attendance = [
      ...att(["m1", "m2", "m3", "m4", "m5", "m6", "m7", "m8", "m9"], "cA1"),
      ...att(["m1", "m2", "m3", "m4", "m5", "m6", "m7", "m8", "m9"], "cA2"),
      ...att(["m10", "m11", "m12"], "cB1"),
      ...att(["m10", "m11", "m12"], "cB2"),
    ];
    const returned = ["m1", "m2", "m3", "m4", "m5", "m6", "m7", "m8", "m9"]; // all of A's, none of B's
    const r = computeBonus(build(classes, attendance, returned, { pool: 4000, levers: { minClassesGuard: false } }));
    const a = r.rows.find((x) => x.instructorStaffId === "A")!;
    const b = r.rows.find((x) => x.instructorStaffId === "B")!;
    expect(a.aboveBaseline).toBe(true);
    expect(b.aboveBaseline).toBe(false);
    expect(b.bonusDollars).toBe(0);
    expect(a.bonusDollars).toBe(4000); // sole qualifier takes the pool
    expect(r.poolAllocated).toBe(4000);
    expect(sum(r.rows.map((x) => x.bonusDollars))).toBe(4000);
  });

  it("min-classes guard makes thin instructors ineligible and flags them", () => {
    const classes = [
      cls({ classSessionId: "cA1", instructorStaffId: "A", attendedCount: 9 }),
      cls({ classSessionId: "cA2", instructorStaffId: "A", attendedCount: 9 }),
      cls({ classSessionId: "cA3", instructorStaffId: "A", attendedCount: 9 }),
      cls({ classSessionId: "cC1", instructorStaffId: "C", attendedCount: 10 }),
    ];
    const attendance = [
      ...att(["m1", "m2", "m3"], "cA1"),
      ...att(["m1", "m2", "m3"], "cA2"),
      ...att(["m1", "m2", "m3"], "cA3"),
      ...att(["m4", "m5"], "cC1"),
    ];
    const r = computeBonus(
      build(classes, attendance, ["m1", "m2", "m3"], {
        pool: 1000,
        minClasses: 3,
        levers: { timeslotNormalisation: false, aboveBaselineCut: false, minClassesGuard: true },
      }),
    );
    const c = r.rows.find((x) => x.instructorStaffId === "C")!;
    expect(c.flags).toContain("tiny_denominator");
    expect(c.bonusDollars).toBe(0);
    expect(r.poolAllocated).toBe(1000); // all to eligible A
  });

  it("percent_of_payroll resolves the pool from total base pay", () => {
    // 1 instructor, 2 classes, $60/class, super 0 → base pay $120. 10% → $12 pool.
    const input = build(
      [
        cls({ classSessionId: "c1", instructorStaffId: "A", attendedCount: 9 }),
        cls({ classSessionId: "c2", instructorStaffId: "B", attendedCount: 3 }),
      ],
      [...att(["m1", "m2", "m3"], "c1"), ...att(["m4"], "c2")],
      ["m1", "m2", "m3"],
      {
        pool: 10, // 10 percent
        poolMode: "percent_of_payroll",
        payPerClass: 60,
        superRate: 0,
        levers: { timeslotNormalisation: false, minClassesGuard: false, aboveBaselineCut: false },
      },
    );
    const r = computeBonus(input);
    expect(r.pool).toBe(12); // 10% of (2 classes * $60)
    expect(r.poolAllocated).toBe(12);
  });
});
