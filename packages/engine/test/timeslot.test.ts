import { describe, it, expect } from "vitest";
import { dayType, hourBand, exactSlotKey, bandSlotKey, DEFAULT_TIMESLOT_CONFIG } from "../src/timeslot.js";
import type { ClassRow } from "../src/types.js";

const cfg = DEFAULT_TIMESLOT_CONFIG;

const cls = (over: Partial<ClassRow>): ClassRow => ({
  classSessionId: "c",
  instructorStaffId: "i",
  instructorName: "I",
  locationId: "loc",
  weekday: 3,
  hour: 6,
  capacity: 10,
  attendedCount: 5,
  ...over,
});

describe("timeslot bucketing", () => {
  it("maps hours into the declared 2-hour bands", () => {
    expect(hourBand(0, cfg)).toBe("00-06");
    expect(hourBand(5, cfg)).toBe("00-06");
    expect(hourBand(6, cfg)).toBe("06-08");
    expect(hourBand(7, cfg)).toBe("06-08");
    expect(hourBand(12, cfg)).toBe("12-16");
    expect(hourBand(19, cfg)).toBe("18-20");
    expect(hourBand(23, cfg)).toBe("20-24");
  });

  it("classifies weekend vs weekday", () => {
    expect(dayType(0, cfg)).toBe("weekend"); // Sunday
    expect(dayType(6, cfg)).toBe("weekend"); // Saturday
    expect(dayType(1, cfg)).toBe("weekday");
    expect(dayType(5, cfg)).toBe("weekday");
  });

  it("builds an exact-slot key from template/day/hour", () => {
    expect(exactSlotKey(cls({ classTemplateId: "spin-a", weekday: 3, hour: 6 }))).toBe("spin-a|3|6");
    // falls back to className when no template id
    expect(exactSlotKey(cls({ classTemplateId: null, className: "Spin", weekday: 1, hour: 18 }))).toBe("Spin|1|18");
  });

  it("builds a band key from day-type and hour-band", () => {
    expect(bandSlotKey(cls({ weekday: 3, hour: 6 }), cfg)).toBe("weekday|06-08");
    expect(bandSlotKey(cls({ weekday: 6, hour: 19 }), cfg)).toBe("weekend|18-20");
  });
});
