import { describe, it, expect } from "vitest";
import { computeBonus } from "../src/engine.js";
import type { ClassRow, AttendanceRow, EngineInput } from "../src/types.js";

// A fully hand-computed scenario — every number below is derived on paper so a
// human (Joe) can reconcile the engine against arithmetic. Normalisation is OFF
// here (compare to the flat studio mean) to keep the algebra traceable.
//
// Instructor A (Alison): 2 classes, cap 10 each, attended 8 and 6.
//   capacity_raw = mean(0.8, 0.6) = 0.70
//   population = 8 distinct members, 6 returned → retention_raw = 0.75
// Instructor B (Ben): 2 classes, cap 10 each, attended 5 and 5.
//   capacity_raw = mean(0.5, 0.5) = 0.50
//   population = 5 distinct members, 2 returned → retention_raw = 0.40
//
// Studio baselines (flat, normalisation off):
//   studioCapacity  = mean(0.8,0.6,0.5,0.5) = 0.60
//   studioRetention = 8 returned / 13 distinct members = 8/13 = 0.615384…
//
// Norms & blend (weights 0.70 / 0.30):
//   A: retNorm 0.75/(8/13)=1.21875, capNorm 0.70/0.60=1.16667
//      score = 0.7*1.21875 + 0.3*1.16667 = 1.203125
//   B: retNorm 0.40/(8/13)=0.65,    capNorm 0.50/0.60=0.83333
//      score = 0.7*0.65 + 0.3*0.83333 = 0.705
//
// Pool $1000, above-baseline cut OFF → pro-rata by score:
//   total = 1.908125 → A = $630.53, B = $369.47 (sums to $1000)

const members = (ids: number[], session: string): AttendanceRow[] =>
  ids.map((n) => ({ memberId: `m${n}`, classSessionId: session }));

const cls = (id: string, instructor: string, name: string, attended: number): ClassRow => ({
  classSessionId: id,
  instructorStaffId: instructor,
  instructorName: name,
  locationId: "core24",
  weekday: 3,
  hour: 6,
  capacity: 10,
  attendedCount: attended,
});

const input: EngineInput = {
  periodLabel: "2026-05",
  classes: [cls("cA1", "A", "Alison", 8), cls("cA2", "A", "Alison", 6), cls("cB1", "B", "Ben", 5), cls("cB2", "B", "Ben", 5)],
  attendance: [
    ...members([1, 2, 3, 4, 5, 6, 7, 8], "cA1"),
    ...members([1, 2, 3, 4, 5, 6], "cA2"),
    ...members([9, 10, 11, 12, 13], "cB1"),
    ...members([9, 10, 11, 12, 13], "cB2"),
  ],
  returnedMemberIds: ["m1", "m2", "m3", "m4", "m5", "m6", "m9", "m10"],
  params: {
    pool: 1000,
    poolMode: "fixed_dollar",
    weightRetention: 0.7,
    weightCapacity: 0.3,
    payPerClass: 60,
    superRate: 0,
    levers: {
      retention: true,
      capacity: true,
      timeslotNormalisation: false,
      aboveBaselineCut: false,
      minClassesGuard: false,
    },
  },
};

describe("engine — hand-computed scenario", () => {
  const result = computeBonus(input);
  const a = result.rows.find((r) => r.instructorStaffId === "A")!;
  const b = result.rows.find((r) => r.instructorStaffId === "B")!;

  it("reports the raw metrics as displayed percentages", () => {
    expect(a.retentionPct).toBe(75);
    expect(a.capacityPct).toBe(70);
    expect(b.retentionPct).toBe(40);
    expect(b.capacityPct).toBe(50);
  });

  it("blends the normalised metrics into the expected scores", () => {
    expect(a.score).toBe(1.2031);
    expect(b.score).toBe(0.705);
    // audit fields are rounded to 4dp: 1.21875 → 1.2188, 1.16667 → 1.1667
    expect(a.retNorm).toBe(1.2188);
    expect(a.capNorm).toBe(1.1667);
  });

  it("splits the fixed pool pro-rata and reconciles to the cent", () => {
    expect(a.bonusDollars).toBe(630.53);
    expect(b.bonusDollars).toBe(369.47);
    expect(result.poolAllocated).toBe(1000);
    expect(result.poolUnallocated).toBe(0);
  });

  it("reports normalised weights and a stable params hash", () => {
    expect(result.weights).toEqual({ retention: 0.7, capacity: 0.3 });
    expect(result.paramsHash).toBe(computeBonus(input).paramsHash);
    expect(result.paramsHash).toMatch(/^[0-9a-f]{16}$/);
  });
});
