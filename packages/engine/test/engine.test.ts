import { describe, it, expect } from "vitest";
import { computeBonus, AUDIT_MAX_MISSING_CAPACITY_PCT, AUDIT_MIN_CLASS_TYPES_FOR_BLANKET } from "../src/engine.js";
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

const att = (members: string[], session: string): AttendanceRow[] =>
  members.map((m) => ({ memberId: m, classSessionId: session }));

const ids = (prefix: string, n: number): string[] => Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`);

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

const GUARDS_OFF = { minClassesGuard: false, minMembersGuard: false };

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
      [cls({ classSessionId: "cA", instructorStaffId: "A", attendedCount: 8 }), cls({ classSessionId: "cB", instructorStaffId: "B", attendedCount: 4 })],
      [...att(["m1", "m2", "m3", "m4"], "cA"), ...att(["m5", "m6", "m7", "m8"], "cB")],
      ["m1", "m2", "m3"], // A retains 3/4, B retains 0/4
      { levers: { capacity: false, ...GUARDS_OFF } },
    );
    const r = computeBonus(input);
    expect(r.weights).toEqual({ retention: 1, capacity: 0 });
    const a = r.rows.find((x) => x.instructorStaffId === "A")!;
    expect(a.score).toBe(a.retNorm); // score is purely the retention rank
    expect(a.retNorm).toBe(1);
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
      { levers: GUARDS_OFF },
    );
    const a = computeBonus(input).rows[0];
    expect(a.capacityPct).toBe(50); // only the capacity>0 class counts
    expect(a.excludedZeroCapacity).toBe(1);
  });

  // Three instructors with clean rank ordering, used by the threshold tests:
  // fills .9/.6/.3 and retention 1.0/.5/0 → norms 1/.5/0 on both metrics
  // → scores 1 / .5 / 0.
  const trio = (params: EngineParamsInput): EngineInput =>
    build(
      [
        cls({ classSessionId: "cA", instructorStaffId: "A", attendedCount: 9 }),
        cls({ classSessionId: "cB", instructorStaffId: "B", attendedCount: 6 }),
        cls({ classSessionId: "cC", instructorStaffId: "C", attendedCount: 3 }),
      ],
      [...att(ids("a", 4), "cA"), ...att(ids("b", 4), "cB"), ...att(ids("c", 4), "cC")],
      [...ids("a", 4), "b1", "b2"], // A 4/4, B 2/4, C 0/4
      params,
    );

  it("cohort-median bar: the median instructor sits exactly at the bar and earns 0", () => {
    const r = computeBonus(trio({ pool: 1000, levers: GUARDS_OFF }));
    expect(r.threshold.mode).toBe("cohort_median");
    expect(r.threshold.value).toBe(0.5);
    const [a, b, c] = ["A", "B", "C"].map((id) => r.rows.find((x) => x.instructorStaffId === id)!);
    expect(a.score).toBe(1);
    expect(b.score).toBe(0.5);
    expect(c.score).toBe(0);
    expect(b.aboveThreshold).toBe(false); // at the bar, not above it
    expect(a.bonusDollars).toBe(1000); // sole clearer takes the pool
    expect(c.bonusDollars).toBe(0);
    expect(r.poolAllocated).toBe(1000);
  });

  it("fixed-value bar 0: everyone with a positive score shares pro-rata by score", () => {
    const r = computeBonus(trio({ pool: 300, thresholdMode: "fixed_value", thresholdValue: 0, levers: GUARDS_OFF }));
    const [a, b, c] = ["A", "B", "C"].map((id) => r.rows.find((x) => x.instructorStaffId === id)!);
    expect(a.bonusDollars).toBe(200); // weights 1 / .5 / 0
    expect(b.bonusDollars).toBe(100);
    expect(c.bonusDollars).toBe(0);
    expect(r.threshold).toEqual({ mode: "fixed_value", value: 0 });
  });

  it("identical cohort ⇒ mid-ruler norms, no-spread notes, nothing above the bar", () => {
    const r = computeBonus(
      build(
        [cls({ classSessionId: "cA", instructorStaffId: "A", attendedCount: 5 }), cls({ classSessionId: "cB", instructorStaffId: "B", attendedCount: 5 })],
        [...att(["m1", "m2"], "cA"), ...att(["m3", "m4"], "cB")],
        ["m1", "m3"], // both retain 1/2
        { pool: 5000, levers: GUARDS_OFF },
      ),
    );
    for (const row of r.rows) {
      expect(row.retNorm).toBe(0.5);
      expect(row.capNorm).toBe(0.5);
      expect(row.score).toBe(0.5);
      expect(row.aboveThreshold).toBe(false);
      expect(row.bonusDollars).toBe(0);
    }
    expect(r.notes).toContain("retention_no_spread");
    expect(r.notes).toContain("capacity_no_spread");
    expect(r.notes).toContain("no_positive_eligibility_pool_unallocated");
    expect(r.poolUnallocated).toBe(5000);
  });

  it("member floor (guard on): tiny populations are flagged and excluded from the pool", () => {
    // A has 20 members; B has 5 — spectacular numbers, but too noisy to pay on.
    const classes = [
      cls({ classSessionId: "cA", instructorStaffId: "A", attendedCount: 5 }),
      cls({ classSessionId: "cB", instructorStaffId: "B", attendedCount: 10 }),
    ];
    const attendance = [...att(ids("a", 20), "cA"), ...att(ids("b", 5), "cB")];
    const returned = [...ids("a", 10), ...ids("b", 5)]; // A .5, B a perfect 1.0
    const r = computeBonus(
      build(classes, attendance, returned, {
        pool: 1000,
        minMembers: 15,
        thresholdMode: "fixed_value",
        thresholdValue: 0,
        levers: { minClassesGuard: false, minMembersGuard: true },
      }),
    );
    const a = r.rows.find((x) => x.instructorStaffId === "A")!;
    const b = r.rows.find((x) => x.instructorStaffId === "B")!;
    expect(b.flags).toContain("below_member_floor");
    expect(b.eligibleWeight).toBe(0);
    expect(b.bonusDollars).toBe(0);
    expect(a.bonusDollars).toBe(1000);
  });

  it("member floor (guard off): flag-only — the tiny population still competes", () => {
    const classes = [
      cls({ classSessionId: "cA", instructorStaffId: "A", attendedCount: 5 }),
      cls({ classSessionId: "cB", instructorStaffId: "B", attendedCount: 10 }),
    ];
    const attendance = [...att(ids("a", 20), "cA"), ...att(ids("b", 5), "cB")];
    const returned = [...ids("a", 10), ...ids("b", 5)];
    const r = computeBonus(
      build(classes, attendance, returned, {
        pool: 1000,
        thresholdMode: "fixed_value",
        thresholdValue: 0,
        levers: { minClassesGuard: false, minMembersGuard: false },
      }),
    );
    const b = r.rows.find((x) => x.instructorStaffId === "B")!;
    expect(b.flags).toContain("below_member_floor"); // never hidden
    expect(b.bonusDollars).toBeGreaterThan(0); // but competes when the guard is off
  });

  it("min-classes guard makes thin instructors ineligible and flags them", () => {
    const classes = [
      cls({ classSessionId: "cA1", instructorStaffId: "A", attendedCount: 9 }),
      cls({ classSessionId: "cA2", instructorStaffId: "A", attendedCount: 9 }),
      cls({ classSessionId: "cA3", instructorStaffId: "A", attendedCount: 9 }),
      cls({ classSessionId: "cC1", instructorStaffId: "C", attendedCount: 10 }),
    ];
    const attendance = [...att(["m1", "m2", "m3"], "cA1"), ...att(["m4", "m5"], "cC1")];
    const r = computeBonus(
      build(classes, attendance, ["m1", "m2", "m3"], {
        pool: 1000,
        minClasses: 3,
        thresholdMode: "fixed_value",
        thresholdValue: 0,
        levers: { minClassesGuard: true, minMembersGuard: false },
      }),
    );
    const c = r.rows.find((x) => x.instructorStaffId === "C")!;
    expect(c.flags).toContain("tiny_denominator");
    expect(c.bonusDollars).toBe(0);
    expect(r.poolAllocated).toBe(1000); // all to eligible A
  });

  it("percent_of_payroll resolves the pool from total base pay", () => {
    // 2 classes, $60/class, super 0 → pay $120. 10% → $12, exactly at the default 10% cap.
    const input = build(
      [cls({ classSessionId: "c1", instructorStaffId: "A", attendedCount: 9 }), cls({ classSessionId: "c2", instructorStaffId: "B", attendedCount: 3 })],
      [...att(["m1", "m2", "m3"], "c1"), ...att(["m4"], "c2")],
      ["m1", "m2", "m3"],
      {
        pool: 10, // percent
        poolMode: "percent_of_payroll",
        payPerClass: 60,
        superRate: 0,
        thresholdMode: "fixed_value",
        thresholdValue: 0,
        levers: GUARDS_OFF,
      },
    );
    const r = computeBonus(input);
    expect(r.poolResolution.totalBasePayDollars).toBe(120);
    expect(r.pool).toBe(12);
    expect(r.poolResolution.capDollars).toBe(12);
    expect(r.poolResolution.capApplied).toBe(false); // at the cap, not over it
    expect(r.poolAllocated).toBe(12);
  });
});

describe("engine — capacity audit (the hard data gate)", () => {
  const empty = { attendance: [], returned: [] };

  it("one capacity value across many class types looks like a blanket number → suspect", () => {
    expect(AUDIT_MIN_CLASS_TYPES_FOR_BLANKET).toBe(3);
    const r = computeBonus(
      build(
        [
          cls({ classSessionId: "c1", instructorStaffId: "A", classTemplateId: "spin", capacity: 25 }),
          cls({ classSessionId: "c2", instructorStaffId: "A", classTemplateId: "yoga", capacity: 25 }),
          cls({ classSessionId: "c3", instructorStaffId: "A", classTemplateId: "hiit", capacity: 25 }),
        ],
        empty.attendance,
        empty.returned,
        { levers: GUARDS_OFF },
      ),
    );
    expect(r.capacityAudit.suspect).toBe(true);
    expect(r.capacityAudit.reasons).toContain("single_capacity_value");
    expect(r.capacityAudit.distinctCapacities).toEqual([25]);
    expect(r.capacityAudit.distinctClassTypes).toBe(3);
  });

  it("a single-format studio (one class type, one capacity) is legitimately uniform → clean", () => {
    const r = computeBonus(
      build(
        [cls({ classSessionId: "c1", instructorStaffId: "A" }), cls({ classSessionId: "c2", instructorStaffId: "A" })],
        empty.attendance,
        empty.returned,
        { levers: GUARDS_OFF },
      ),
    );
    expect(r.capacityAudit.suspect).toBe(false);
    expect(r.capacityAudit.reasons).toEqual([]);
  });

  it("missing capacity above the trip wire → suspect; at it → clean", () => {
    expect(AUDIT_MAX_MISSING_CAPACITY_PCT).toBe(10);
    const make = (missing: number, total: number) =>
      computeBonus(
        build(
          Array.from({ length: total }, (_, i) =>
            cls({ classSessionId: `c${i}`, instructorStaffId: "A", capacity: i < missing ? null : 8 + (i % 3) }),
          ),
          empty.attendance,
          empty.returned,
          { levers: GUARDS_OFF },
        ),
      );
    const bad = make(2, 10); // 20% missing
    expect(bad.capacityAudit.missingCapacityPct).toBe(20);
    expect(bad.capacityAudit.suspect).toBe(true);
    expect(bad.capacityAudit.reasons).toContain("high_missing_capacity");
    const edge = make(1, 10); // exactly 10% — the wire is strictly greater-than
    expect(edge.capacityAudit.suspect).toBe(false);
  });
});

describe("engine — vs slot history mode", () => {
  // Shared Mon 06:00 slot: A's history fills .4/.6/.8, B's .2/.4/.6 (cap 10)
  // → slot fills [.2,.4,.4,.6,.6,.8], median .5; median headcount 5.
  // Ownership split 50/50 → not owned.
  const history: ClassRow[] = [
    ...[4, 6, 8].map((n, i) => cls({ classSessionId: `hA${i}`, instructorStaffId: "A", weekday: 1, attendedCount: n })),
    ...[2, 4, 6].map((n, i) => cls({ classSessionId: `hB${i}`, instructorStaffId: "B", weekday: 1, attendedCount: n })),
  ];

  it("scores fill against the slot's trailing MEDIAN, pooled across instructors", () => {
    const input: EngineInput = {
      periodLabel: "2026-06",
      classes: [
        cls({ classSessionId: "pA", instructorStaffId: "A", weekday: 1, attendedCount: 7 }),
        cls({ classSessionId: "pB", instructorStaffId: "B", weekday: 1, attendedCount: 3 }),
      ],
      attendance: [],
      returnedMemberIds: [],
      baselineClasses: history,
      params: { pool: 1000, capacityMode: "vs_slot_history", levers: GUARDS_OFF },
    };
    const r = computeBonus(input);
    const a = r.rows.find((x) => x.instructorStaffId === "A")!;
    const b = r.rows.find((x) => x.instructorStaffId === "B")!;
    expect(r.capacityMode).toBe("vs_slot_history");
    expect(a.capacityScoreRaw).toBe(1.4); // .7 ÷ .5
    expect(b.capacityScoreRaw).toBe(0.6); // .3 ÷ .5
    expect(a.baselineTier).toBe("exact_slot");
    expect(a.drawAboveSlot).toBe(2); // 7 − median headcount 5
    expect(b.drawAboveSlot).toBe(-2);
    expect(a.flags).not.toContain("own_slot_baseline");
    expect(r.ownedSlots).toEqual([]);
    expect(r.notes).not.toContain("baseline_window_is_period");
  });

  it("thin slots fall back to the studio median, visibly", () => {
    const input: EngineInput = {
      periodLabel: "2026-06",
      // Friday class — its slot has no history at all.
      classes: [cls({ classSessionId: "pA", instructorStaffId: "A", weekday: 5, attendedCount: 5 })],
      attendance: [],
      returnedMemberIds: [],
      baselineClasses: history,
      params: { capacityMode: "vs_slot_history", levers: GUARDS_OFF },
    };
    const a = computeBonus(input).rows[0];
    expect(a.baselineTier).toBe("studio_median");
    expect(a.flags).toContain("capacity_baseline_fallback");
    expect(a.capacityScoreRaw).toBe(1); // .5 ÷ studio median .5
  });

  it("warns when an instructor is their own baseline (owned slot)", () => {
    const owned: ClassRow[] = [4, 5, 6].map((n, i) =>
      cls({ classSessionId: `hS${i}`, instructorStaffId: "A", weekday: 6, hour: 9, attendedCount: n }),
    );
    const input: EngineInput = {
      periodLabel: "2026-06",
      classes: [
        cls({ classSessionId: "pA", instructorStaffId: "A", weekday: 6, hour: 9, attendedCount: 5 }),
        cls({ classSessionId: "pB", instructorStaffId: "B", weekday: 1, attendedCount: 5 }),
      ],
      attendance: [],
      returnedMemberIds: [],
      baselineClasses: [...history, ...owned],
      params: { capacityMode: "vs_slot_history", levers: GUARDS_OFF },
    };
    const r = computeBonus(input);
    const a = r.rows.find((x) => x.instructorStaffId === "A")!;
    const b = r.rows.find((x) => x.instructorStaffId === "B")!;
    expect(a.flags).toContain("own_slot_baseline");
    expect(b.flags).not.toContain("own_slot_baseline");
    expect(r.ownedSlots.map((s) => s.slotLabel)).toEqual(["Sat 09:00"]);
    expect(r.ownedSlots[0].dominantInstructorId).toBe("A");
  });

  it("notes when no trailing window was supplied (self-baseline on the period)", () => {
    const r = computeBonus(
      build([cls({ classSessionId: "c1", instructorStaffId: "A" })], [], [], {
        capacityMode: "vs_slot_history",
        levers: GUARDS_OFF,
      }),
    );
    expect(r.notes).toContain("baseline_window_is_period");
  });

  it("flags when the window has no capacity history to compare against", () => {
    const r = computeBonus({
      periodLabel: "2026-06",
      classes: [cls({ classSessionId: "p1", instructorStaffId: "A", attendedCount: 8 })],
      attendance: att(ids("m", 4), "p1"),
      returnedMemberIds: ids("m", 2),
      baselineClasses: [cls({ classSessionId: "h1", instructorStaffId: "A", capacity: null })],
      params: { capacityMode: "vs_slot_history", levers: GUARDS_OFF },
    });
    const a = r.rows[0];
    expect(a.flags).toContain("no_capacity_baseline");
    expect(a.capacityScoreRaw).toBeNull();
    expect(a.score).toBe(a.retNorm); // scored on retention alone
  });

  it("absolute mode ignores the baseline window entirely", () => {
    const r = computeBonus({
      periodLabel: "2026-06",
      classes: [cls({ classSessionId: "p1", instructorStaffId: "A", attendedCount: 7 })],
      attendance: [],
      returnedMemberIds: [],
      baselineClasses: history,
      params: { capacityMode: "absolute_fill", levers: GUARDS_OFF },
    });
    const a = r.rows[0];
    expect(a.capacityScoreRaw).toBe(0.7); // just the fill
    expect(a.drawAboveSlot).toBeNull();
    expect(a.baselineTier).toBeNull();
    expect(sum(r.rows.map((x) => x.bonusDollars))).toBe(r.poolAllocated);
  });
});
