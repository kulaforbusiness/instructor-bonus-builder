import { describe, it, expect } from "vitest";
import { allocatePoolCents, dollarsToCents, centsToDollars } from "../src/prorata.js";

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe("pro-rata allocation", () => {
  it("reconciles exactly to the pool (the trust invariant)", () => {
    const out = allocatePoolCents(100000, [1.4, 0.716667]);
    expect(sum(out)).toBe(100000);
  });

  it("distributes the rounding remainder by largest fractional part", () => {
    // $100.00 split three equal ways → 3334 / 3333 / 3333, sums to 10000.
    const out = allocatePoolCents(10000, [1, 1, 1]);
    expect(sum(out)).toBe(10000);
    expect(out).toEqual([3334, 3333, 3333]);
  });

  it("returns zeros when there are no positive weights or no pool", () => {
    expect(allocatePoolCents(10000, [0, 0])).toEqual([0, 0]);
    expect(allocatePoolCents(0, [1, 2])).toEqual([0, 0]);
    expect(allocatePoolCents(10000, [])).toEqual([]);
  });

  it("ignores negative weights", () => {
    const out = allocatePoolCents(10000, [-5, 1, 1]);
    expect(out[0]).toBe(0);
    expect(sum(out)).toBe(10000);
  });

  it("gives more to higher weights (monotonic)", () => {
    const out = allocatePoolCents(100000, [3, 1]);
    expect(out[0]).toBeGreaterThan(out[1]);
    expect(sum(out)).toBe(100000);
  });

  it("converts dollars and cents", () => {
    expect(dollarsToCents(50)).toBe(5000);
    expect(dollarsToCents(630.53)).toBe(63053);
    expect(centsToDollars(63053)).toBe(630.53);
  });
});
