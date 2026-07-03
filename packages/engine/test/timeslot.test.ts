import { describe, it, expect } from "vitest";
import { slotKey, slotLabel } from "../src/timeslot.js";

describe("slot identity (day + time, never pooled across days)", () => {
  it("keys a slot by weekday and hour only", () => {
    expect(slotKey({ weekday: 1, hour: 6 })).toBe("1|6");
    expect(slotKey({ weekday: 5, hour: 6 })).toBe("5|6");
  });

  it("Mon 06:00 is distinct from Fri 06:00 and from Mon 18:00", () => {
    expect(slotKey({ weekday: 1, hour: 6 })).not.toBe(slotKey({ weekday: 5, hour: 6 }));
    expect(slotKey({ weekday: 1, hour: 6 })).not.toBe(slotKey({ weekday: 1, hour: 18 }));
  });

  it("ignores the class template — the slot is the day and time, not the class", () => {
    // Two different class types in the same slot share a key.
    const spin = { weekday: 3, hour: 6, classTemplateId: "spin" };
    const yoga = { weekday: 3, hour: 6, classTemplateId: "yoga" };
    expect(slotKey(spin)).toBe(slotKey(yoga));
  });

  it("labels slots for humans", () => {
    expect(slotLabel(1, 6)).toBe("Mon 06:00");
    expect(slotLabel(5, 6)).toBe("Fri 06:00");
    expect(slotLabel(0, 9)).toBe("Sun 09:00");
    expect(slotLabel(6, 18)).toBe("Sat 18:00");
  });
});
