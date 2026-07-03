import { describe, it, expect } from "vitest";
import { buildFillBaselines, median, SLOT_OWNERSHIP_SHARE } from "../src/baseline.js";
import type { ClassRow } from "../src/types.js";

const cls = (over: Partial<ClassRow> & { classSessionId: string }): ClassRow => ({
  instructorStaffId: "A",
  instructorName: "A",
  locationId: "studio",
  weekday: 1,
  hour: 6,
  capacity: 10,
  attendedCount: 5,
  ...over,
});

describe("median", () => {
  it("returns the middle value for odd counts", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([7])).toBe(7);
  });
  it("returns the mean of the two middles for even counts", () => {
    expect(median([1, 2, 3, 10])).toBe(2.5);
    expect(median([4, 2])).toBe(3);
  });
  it("is NaN when empty and does not mutate its input", () => {
    expect(Number.isNaN(median([]))).toBe(true);
    const xs = [3, 1, 2];
    median(xs);
    expect(xs).toEqual([3, 1, 2]);
  });
});

describe("buildFillBaselines — slot medians with a visible studio fallback", () => {
  it("uses the slot's own MEDIAN fill when it has enough observations", () => {
    // Mon 06:00, five observations: fills 0.2, 0.4, 0.6, 0.8, 1.0 → median 0.6.
    const window = [2, 4, 6, 8, 10].map((n, i) => cls({ classSessionId: `c${i}`, attendedCount: n }));
    const b = buildFillBaselines(window, 3);
    const r = b.resolve(cls({ classSessionId: "p" }))!;
    expect(r.fill).toBe(0.6);
    expect(r.headcount).toBe(6);
    expect(r.tier).toBe("exact_slot");
  });

  it("falls back to the studio median (flagged tier) for thin slots", () => {
    const window = [
      // Mon 06:00 is deep (3 obs, fills .2/.4/.6 → median .4)
      cls({ classSessionId: "c1", attendedCount: 2 }),
      cls({ classSessionId: "c2", attendedCount: 4 }),
      cls({ classSessionId: "c3", attendedCount: 6 }),
      // Fri 06:00 has a single observation — below minObs 3
      cls({ classSessionId: "c4", weekday: 5, attendedCount: 10 }),
    ];
    const b = buildFillBaselines(window, 3);
    const friday = b.resolve(cls({ classSessionId: "p", weekday: 5 }))!;
    expect(friday.tier).toBe("studio_median");
    // Studio median over all four fills: .2 .4 .6 1.0 → (.4+.6)/2 = .5
    expect(friday.fill).toBe(0.5);
    expect(b.studioMedianFill).toBe(0.5);
  });

  it("never pools different days: Fri history does not feed Mon's slot", () => {
    const window = [
      ...[2, 4, 6].map((n, i) => cls({ classSessionId: `mon${i}`, weekday: 1, attendedCount: n })),
      ...[10, 10, 10].map((n, i) => cls({ classSessionId: `fri${i}`, weekday: 5, attendedCount: n })),
    ];
    const b = buildFillBaselines(window, 3);
    expect(b.resolve(cls({ classSessionId: "p", weekday: 1 }))!.fill).toBe(0.4);
    expect(b.resolve(cls({ classSessionId: "p", weekday: 5 }))!.fill).toBe(1.0);
  });

  it("skips capacity-less classes and returns null when no capacity data exists at all", () => {
    const none = buildFillBaselines([cls({ classSessionId: "c1", capacity: null }), cls({ classSessionId: "c2", capacity: 0 })], 3);
    expect(none.resolve(cls({ classSessionId: "p" }))).toBeNull();
    expect(Number.isNaN(none.studioMedianFill)).toBe(true);
  });

  it("diagnoses slot ownership at the declared share", () => {
    expect(SLOT_OWNERSHIP_SHARE).toBe(0.8);
    const window = [
      // Eve teaches 4 of 5 Mon 06:00 observations (share 0.8 → owned)…
      ...[1, 2, 3, 4].map((n, i) => cls({ classSessionId: `e${i}`, instructorStaffId: "eve", instructorName: "Eve", attendedCount: n })),
      cls({ classSessionId: "o1", instructorStaffId: "omar", instructorName: "Omar", attendedCount: 5 }),
      // …while Fri 06:00 splits 50/50 (not owned).
      ...[1, 2].map((n, i) => cls({ classSessionId: `f${i}`, weekday: 5, instructorStaffId: "eve", instructorName: "Eve", attendedCount: n })),
      ...[3, 4].map((n, i) => cls({ classSessionId: `g${i}`, weekday: 5, instructorStaffId: "omar", instructorName: "Omar", attendedCount: n })),
    ];
    const b = buildFillBaselines(window, 3);
    const mon = b.slots.find((s) => s.slotKey === "1|6")!;
    const fri = b.slots.find((s) => s.slotKey === "5|6")!;
    expect(mon.owned).toBe(true);
    expect(mon.dominantInstructorId).toBe("eve");
    expect(mon.dominantInstructorName).toBe("Eve");
    expect(mon.dominantShare).toBe(0.8);
    expect(mon.slotLabel).toBe("Mon 06:00");
    expect(fri.owned).toBe(false);
    expect(fri.dominantShare).toBe(0.5);
  });

  it("does not mark thin slots as owned — they never self-baseline", () => {
    // Two observations, both Eve's, but below minObs 3 → studio fallback, not owned.
    const window = [1, 2].map((n, i) => cls({ classSessionId: `e${i}`, instructorStaffId: "eve", attendedCount: n }));
    const b = buildFillBaselines(window, 3);
    expect(b.slots[0].owned).toBe(false);
  });
});
