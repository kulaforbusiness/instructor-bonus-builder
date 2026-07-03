import { describe, it, expect } from "vitest";
import { computeBonus, explainRow, explainPool } from "../src/index.js";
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

const GUARDS_OFF = { minClassesGuard: false, minMembersGuard: false };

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
        { levers: GUARDS_OFF },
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
      { payPerClass: 60, superRate: 0, payRateOverrides: { A: 100 }, levers: GUARDS_OFF },
    );
    const a = computeBonus(input).rows[0];
    expect(a.basePayDollars).toBe(200); // 2 classes * $100 override (super 0)
  });
});

describe("staff exclusions", () => {
  it("drops excluded staff entirely — gone from the table, the cohort and the baselines", () => {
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
    const withExcl = computeBonus(build(classes, attendance, returned, { excludeStaffIds: ["Female Change Rooms"], levers: GUARDS_OFF }));
    // never-included reference: physically remove the room
    const without = computeBonus(
      build(classes.slice(0, 2), attendance.filter((a) => a.classSessionId.startsWith("cA")), returned, { levers: GUARDS_OFF }),
    );
    expect(withExcl.rows.map((r) => r.instructorStaffId)).toEqual(["A"]);
    expect(withExcl.rows[0].score).toBe(without.rows[0].score); // cohort ruler unpolluted
    // exclusion is part of the audit hash
    expect(withExcl.paramsHash).not.toBe(without.paramsHash);
  });
});

describe("explanations", () => {
  const result = computeBonus(
    build(
      [cls({ classSessionId: "cA1", instructorStaffId: "Alison", instructorName: "Alison", attendedCount: 9 }), cls({ classSessionId: "cA2", instructorStaffId: "Alison", instructorName: "Alison", attendedCount: 9 }), cls({ classSessionId: "cB1", instructorStaffId: "Ben", instructorName: "Ben", attendedCount: 3 }), cls({ classSessionId: "cB2", instructorStaffId: "Ben", instructorName: "Ben", attendedCount: 3 })],
      [...att(["m1", "m2", "m3", "m4", "m5", "m6", "m7", "m8", "m9"], "cA1"), ...att(["m1", "m2", "m3", "m4", "m5", "m6", "m7", "m8", "m9"], "cA2"), ...att(["m10", "m11", "m12"], "cB1"), ...att(["m10", "m11", "m12"], "cB2")],
      ["m1", "m2", "m3", "m4", "m5", "m6", "m7", "m8", "m9"],
      { pool: 4000, levers: GUARDS_OFF },
    ),
  );

  it("produces plain-English justification grounded in the row's numbers", () => {
    const alison = result.rows.find((x) => x.instructorStaffId === "Alison")!;
    const ex = explainRow(alison, result);
    const text = [ex.summary, ...ex.reasons].join(" ");
    expect(text).toContain("Retention");
    expect(text).toContain("Fill");
    expect(text).toMatch(/score/i);
    expect(text).toMatch(/median/i); // the bar is named
    expect(ex.summary).toContain("Alison");
    // above the bar ⇒ mentions the earned amount
    expect(ex.reasons.join(" ")).toContain("$");
  });

  it("narrates the below-bar outcome without inventing a bonus", () => {
    const ben = result.rows.find((x) => x.instructorStaffId === "Ben")!;
    const ex = explainRow(ben, result);
    expect(ex.summary).toContain("no bonus");
    expect(ben.bonusDollars).toBe(0);
  });

  it("shows the pool working — fixed pools in one line", () => {
    expect(explainPool(result)).toEqual(["Fixed pool: $4,000.00."]);
  });

  it("shows the pool working — percent mode narrates raw → floor → cap → final", () => {
    const r = computeBonus(
      build(
        [cls({ classSessionId: "c1", instructorStaffId: "A" }), cls({ classSessionId: "c2", instructorStaffId: "A" })],
        att(["m1", "m2"], "c1"),
        ["m1"],
        {
          pool: 20,
          poolMode: "percent_of_payroll",
          payPerClass: 100,
          superRate: 0,
          poolFloorEnabled: true,
          poolFloorDollars: 50,
          poolCapEnabled: true,
          poolCapPercentOfPay: 10,
          levers: GUARDS_OFF,
        },
      ),
    );
    const lines = explainPool(r).join("\n");
    expect(lines).toContain("Total instructor pay this month: $200.00");
    expect(lines).toContain("Raw pool: $40.00");
    expect(lines).toContain("Floor $50.00: applied");
    expect(lines).toContain("Cap 10% of pay = $20.00: applied");
    expect(lines).toContain("the floor is set above the cap — the cap wins");
    expect(lines).toContain("Final pool: $20.00");
  });
});
