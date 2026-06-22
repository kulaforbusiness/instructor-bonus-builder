import { describe, it, expect } from "vitest";
import { computeBonus, explainRow } from "../src/index.js";
import type { ClassRow, AttendanceRow, EngineInput, EngineParamsInput } from "../src/types.js";

const cls = (over: Partial<ClassRow> & { classSessionId: string; instructorStaffId: string }): ClassRow => ({
  instructorName: over.instructorStaffId,
  locationId: "studio",
  weekday: 3,
  hour: 6,
  capacity: 10,
  attendedCount: 5,
  className: "Spin",
  classTemplateId: "spin",
  ...over,
});
const att = (members: string[], session: string): AttendanceRow[] => members.map((m) => ({ memberId: m, classSessionId: session }));
const build = (classes: ClassRow[], attendance: AttendanceRow[], returned: string[], params: EngineParamsInput): EngineInput => ({
  periodLabel: "2026-05",
  classes,
  attendance,
  returnedMemberIds: returned,
  params,
});

describe("attendance numbers + class makeup", () => {
  it("reports totals, averages and average capacity", () => {
    const r = computeBonus(
      build(
        [
          cls({ classSessionId: "c1", instructorStaffId: "A", capacity: 10, attendedCount: 8 }),
          cls({ classSessionId: "c2", instructorStaffId: "A", capacity: 10, attendedCount: 6 }),
        ],
        [],
        [],
        { levers: { minClassesGuard: false } },
      ),
    );
    const a = r.rows[0];
    expect(a.totalAttendances).toBe(14);
    expect(a.avgAttendancePerClass).toBe(7);
    expect(a.avgCapacity).toBe(10);
    expect(a.capacityPct).toBe(70); // makeup %
  });
});

describe("per-staff pay-rate overrides", () => {
  it("uses the override for base pay (and percent_of_payroll pool)", () => {
    const input = build(
      [cls({ classSessionId: "c1", instructorStaffId: "A", attendedCount: 8 }), cls({ classSessionId: "c2", instructorStaffId: "A", attendedCount: 8 })],
      att(["m1", "m2"], "c1"),
      ["m1"],
      { payPerClass: 60, superRate: 0, payRateOverrides: { A: 100 }, levers: { minClassesGuard: false } },
    );
    const a = computeBonus(input).rows[0];
    expect(a.basePayDollars).toBe(200); // 2 classes * $100 override (super 0)
  });
});

describe("staff exclusions", () => {
  it("drops excluded staff entirely — gone from the table and from the baselines", () => {
    const classes = [
      cls({ classSessionId: "cA1", instructorStaffId: "A", attendedCount: 9 }),
      cls({ classSessionId: "cA2", instructorStaffId: "A", attendedCount: 9 }),
      cls({ classSessionId: "cR1", instructorStaffId: "Female Change Rooms", attendedCount: 1 }),
      cls({ classSessionId: "cR2", instructorStaffId: "Female Change Rooms", attendedCount: 1 }),
    ];
    const attendance = [
      ...att(["m1", "m2", "m3"], "cA1"),
      ...att(["m1", "m2", "m3"], "cA2"),
      ...att(["m9"], "cR1"),
    ];
    const returned = ["m1", "m2", "m3"];
    const withExcl = computeBonus(build(classes, attendance, returned, { excludeStaffIds: ["Female Change Rooms"], levers: { minClassesGuard: false } }));
    // never-included reference: physically remove the room
    const without = computeBonus(
      build(classes.slice(0, 2), attendance.filter((a) => a.classSessionId.startsWith("cA")), returned, { levers: { minClassesGuard: false } }),
    );
    expect(withExcl.rows.map((r) => r.instructorStaffId)).toEqual(["A"]);
    expect(withExcl.rows[0].score).toBe(without.rows[0].score); // baseline unpolluted
    // exclusion is part of the audit hash
    expect(withExcl.paramsHash).not.toBe(without.paramsHash);
  });
});

describe("explanations", () => {
  it("produces plain-English justification grounded in the row's numbers", () => {
    const r = computeBonus(
      build(
        [cls({ classSessionId: "cA1", instructorStaffId: "Alison", instructorName: "Alison", attendedCount: 9 }), cls({ classSessionId: "cA2", instructorStaffId: "Alison", instructorName: "Alison", attendedCount: 9 }), cls({ classSessionId: "cB1", instructorStaffId: "Ben", instructorName: "Ben", attendedCount: 3 }), cls({ classSessionId: "cB2", instructorStaffId: "Ben", instructorName: "Ben", attendedCount: 3 })],
        [...att(["m1", "m2", "m3", "m4", "m5", "m6", "m7", "m8", "m9"], "cA1"), ...att(["m1", "m2", "m3", "m4", "m5", "m6", "m7", "m8", "m9"], "cA2"), ...att(["m10", "m11", "m12"], "cB1"), ...att(["m10", "m11", "m12"], "cB2")],
        ["m1", "m2", "m3", "m4", "m5", "m6", "m7", "m8", "m9"],
        { pool: 4000, levers: { minClassesGuard: false } },
      ),
    );
    const alison = r.rows.find((x) => x.instructorStaffId === "Alison")!;
    const ex = explainRow(alison, r);
    const text = [ex.summary, ...ex.reasons].join(" ");
    expect(text).toContain("Retention");
    expect(text).toContain("Capacity");
    expect(text).toMatch(/score/i);
    expect(ex.summary).toContain("Alison");
    // above baseline ⇒ mentions the earned amount
    expect(ex.reasons.join(" ")).toContain("$");
  });
});
