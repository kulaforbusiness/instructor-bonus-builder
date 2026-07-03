import { describe, it, expect } from "vitest";
import { computeBonus } from "../src/engine.js";
import type { ClassRow, AttendanceRow, EngineInput } from "../src/types.js";

// A fully hand-computed scenario — every number below is derived on paper so a
// human (Joe) can reconcile the engine against arithmetic. Absolute-fill mode
// (the default), guards off to keep the algebra front and centre.
//
// Four teachers, 2 classes each, every room seats 20:
//   Maya  (A): 18 + 18 attended → fill 0.90 | 20 members, 16 returned → retention 0.80
//   Tom   (B): 10 + 10          → fill 0.50 | 15 members,  9 returned → retention 0.60
//   Priya (C): 14 + 14          → fill 0.70 | 20 members,  8 returned → retention 0.40
//   Sam   (D):  6 +  6          → fill 0.30 | 10 members,  2 returned → retention 0.20
//
// Min-max rank each metric across the team (0 = month's lowest, 1 = highest):
//   retention: min .20, max .80, range .60 → Maya 1, Tom 2/3, Priya 1/3, Sam 0
//   fill:      min .30, max .90, range .60 → Maya 1, Tom 1/3, Priya 2/3, Sam 0
//
// Blend at the locked default 60% retention / 40% capacity:
//   Maya  = .6×1   + .4×1   = 1.000000
//   Tom   = .6×2/3 + .4×1/3 = 0.533333  (8/15)
//   Priya = .6×1/3 + .4×2/3 = 0.466667  (7/15)
//   Sam   = 0
//
// The bar = cohort median (even cohort → mean of the two middles):
//   (0.466667 + 0.533333) / 2 = 0.500
//
// Distance above the bar (Eligible = max(0, score − bar)):
//   Maya 1/2, Tom 1/30, Priya 0, Sam 0 → Σ = 8/15
//
// Pool $1,000 split by distance:
//   Maya  = 1000 × (1/2)/(8/15)  = 1000 × 15/16 = $937.50
//   Tom   = 1000 × (1/30)/(8/15) = 1000 × 1/16  = $62.50
//   Priya, Sam: $0 — below-bar teachers don't dilute the pool.

const members = (prefix: string, from: number, to: number, session: string): AttendanceRow[] => {
  const rows: AttendanceRow[] = [];
  for (let n = from; n <= to; n++) rows.push({ memberId: `${prefix}${n}`, classSessionId: session });
  return rows;
};

const returned = (prefix: string, count: number): string[] =>
  Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`);

const cls = (id: string, instructor: string, name: string, attended: number): ClassRow => ({
  classSessionId: id,
  instructorStaffId: instructor,
  instructorName: name,
  locationId: "studio",
  weekday: 1,
  hour: 6,
  capacity: 20,
  attendedCount: attended,
});

const input: EngineInput = {
  periodLabel: "2026-05",
  classes: [
    cls("cA1", "A", "Maya", 18),
    cls("cA2", "A", "Maya", 18),
    cls("cB1", "B", "Tom", 10),
    cls("cB2", "B", "Tom", 10),
    cls("cC1", "C", "Priya", 14),
    cls("cC2", "C", "Priya", 14),
    cls("cD1", "D", "Sam", 6),
    cls("cD2", "D", "Sam", 6),
  ],
  attendance: [
    ...members("a", 1, 18, "cA1"), // Maya: a1..a18 + a3..a20 → 20 distinct
    ...members("a", 3, 20, "cA2"),
    ...members("b", 1, 10, "cB1"), // Tom: b1..b10 + b6..b15 → 15 distinct
    ...members("b", 6, 15, "cB2"),
    ...members("c", 1, 14, "cC1"), // Priya: c1..c14 + c7..c20 → 20 distinct
    ...members("c", 7, 20, "cC2"),
    ...members("d", 1, 6, "cD1"), // Sam: d1..d6 + d5..d10 → 10 distinct
    ...members("d", 5, 10, "cD2"),
  ],
  returnedMemberIds: [...returned("a", 16), ...returned("b", 9), ...returned("c", 8), ...returned("d", 2)],
  params: {
    pool: 1000,
    poolMode: "fixed_dollar",
    weightRetention: 0.6,
    weightCapacity: 0.4,
    capacityMode: "absolute_fill",
    thresholdMode: "cohort_median",
    payPerClass: 60,
    superRate: 0,
    levers: { retention: true, capacity: true, minClassesGuard: false, minMembersGuard: false },
  },
};

describe("engine — hand-computed scenario (absolute fill, median bar)", () => {
  const result = computeBonus(input);
  const row = (id: string) => result.rows.find((r) => r.instructorStaffId === id)!;
  const [maya, tom, priya, sam] = ["A", "B", "C", "D"].map(row);

  it("reports the raw metrics as displayed percentages", () => {
    expect(maya.retentionPct).toBe(80);
    expect(maya.capacityPct).toBe(90);
    expect(tom.retentionPct).toBe(60);
    expect(tom.capacityPct).toBe(50);
    expect(priya.retentionPct).toBe(40);
    expect(priya.capacityPct).toBe(70);
    expect(sam.retentionPct).toBe(20);
    expect(sam.capacityPct).toBe(30);
  });

  it("in absolute mode the capacity metric IS the fill (no slot machinery)", () => {
    expect(result.capacityMode).toBe("absolute_fill");
    expect(maya.capacityScoreRaw).toBe(0.9);
    expect(maya.drawAboveSlot).toBeNull();
    expect(maya.baselineTier).toBeNull();
  });

  it("min-max ranks each metric across the team", () => {
    expect(maya.retNorm).toBe(1);
    expect(maya.capNorm).toBe(1);
    expect(tom.retNorm).toBe(0.6667);
    expect(tom.capNorm).toBe(0.3333);
    expect(priya.retNorm).toBe(0.3333);
    expect(priya.capNorm).toBe(0.6667);
    expect(sam.retNorm).toBe(0);
    expect(sam.capNorm).toBe(0);
  });

  it("blends 60/40 and sets the bar at the cohort median", () => {
    expect(maya.score).toBe(1);
    expect(tom.score).toBe(0.5333);
    expect(priya.score).toBe(0.4667);
    expect(sam.score).toBe(0);
    expect(result.threshold).toEqual({ mode: "cohort_median", value: 0.5 });
  });

  it("pays by distance above the bar; below-bar teachers don't dilute", () => {
    expect(maya.eligibleWeight).toBe(0.5);
    expect(tom.eligibleWeight).toBe(0.0333);
    expect(priya.eligibleWeight).toBe(0);
    expect(sam.eligibleWeight).toBe(0);
    expect(maya.aboveThreshold).toBe(true);
    expect(tom.aboveThreshold).toBe(true);
    expect(priya.aboveThreshold).toBe(false);
    expect(maya.bonusDollars).toBe(937.5);
    expect(tom.bonusDollars).toBe(62.5);
    expect(priya.bonusDollars).toBe(0);
    expect(sam.bonusDollars).toBe(0);
    expect(result.poolAllocated).toBe(1000);
    expect(result.poolUnallocated).toBe(0);
  });

  it("reports normalised weights and a stable params hash", () => {
    expect(result.weights).toEqual({ retention: 0.6, capacity: 0.4 });
    expect(result.paramsHash).toBe(computeBonus(input).paramsHash);
    expect(result.paramsHash).toMatch(/^[0-9a-f]{16}$/);
  });
});

// Pool resolution, hand-checked. One instructor (Erin), 8 classes at a $250
// override, super 0 → total pay $2,000. The spec's resolution order is
// P = min( max(raw, floor_if_on), cap_if_on ) — the cap is the hard outer bound.
describe("engine — pool resolution working (percent of pay, floor & cap)", () => {
  const base = (params: EngineInput["params"]): EngineInput => ({
    periodLabel: "2026-05",
    classes: Array.from({ length: 8 }, (_, i) => cls(`e${i}`, "E", "Erin", 10)),
    attendance: members("e", 1, 15, "e0"), // 15 members — clears the default member floor
    returnedMemberIds: returned("e", 5),
    params: { payRateOverrides: { E: 250 }, superRate: 0, ...params },
  });

  it("20% of $2,000 pay = $400 raw; floor $500 engages but the cap $200 wins", () => {
    const r = computeBonus(
      base({
        pool: 20,
        poolMode: "percent_of_payroll",
        poolFloorEnabled: true,
        poolFloorDollars: 500,
        poolCapEnabled: true,
        poolCapPercentOfPay: 10,
      }),
    );
    expect(r.poolResolution.totalBasePayDollars).toBe(2000);
    expect(r.poolResolution.rawPoolDollars).toBe(400);
    expect(r.poolResolution.floorApplied).toBe(true); // raw 400 < floor 500
    expect(r.poolResolution.capDollars).toBe(200);
    expect(r.poolResolution.capApplied).toBe(true); // min(max(400,500),200) = 200
    expect(r.poolResolution.floorExceedsCap).toBe(true); // config conflict: cap won
    expect(r.poolResolution.finalPoolDollars).toBe(200);
    expect(r.pool).toBe(200);
  });

  it("8% raw ($160) under the cap ($200) passes through untouched", () => {
    const r = computeBonus(base({ pool: 8, poolMode: "percent_of_payroll", poolCapEnabled: true, poolCapPercentOfPay: 10 }));
    expect(r.poolResolution.rawPoolDollars).toBe(160);
    expect(r.poolResolution.capApplied).toBe(false);
    expect(r.poolResolution.floorApplied).toBe(false);
    expect(r.poolResolution.finalPoolDollars).toBe(160);
  });

  it("fixed-dollar pools are taken as entered — floor/cap are percent-mode levers", () => {
    const r = computeBonus(base({ pool: 1000, poolMode: "fixed_dollar", poolFloorEnabled: true, poolFloorDollars: 5000 }));
    expect(r.poolResolution.floorEnabled).toBe(false);
    expect(r.poolResolution.capEnabled).toBe(false);
    expect(r.poolResolution.rawPoolDollars).toBe(1000);
    expect(r.poolResolution.finalPoolDollars).toBe(1000);
  });

  it("a cohort of one can never clear its own median — the pool stays unallocated, loudly", () => {
    const r = computeBonus(base({ pool: 20, poolMode: "percent_of_payroll" }));
    // Solo cohort: no spread on either metric → norms 0.5, score 0.5, bar 0.5.
    expect(r.rows[0].score).toBe(0.5);
    expect(r.threshold.value).toBe(0.5);
    expect(r.rows[0].eligibleWeight).toBe(0);
    expect(r.poolAllocated).toBe(0);
    expect(r.poolUnallocated).toBe(r.pool);
    expect(r.notes).toContain("no_positive_eligibility_pool_unallocated");
    expect(r.notes).toContain("retention_no_spread");
    expect(r.notes).toContain("capacity_no_spread");
  });
});
