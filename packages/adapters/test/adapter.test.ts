import { describe, it, expect } from "vitest";
import { computeBonus } from "@bonus-builder/engine";
import { createKulaMcpAdapter, createCsvAdapter, monthRange, classesSql, returnedSql } from "../src/index.js";
import type { ExecuteQuery } from "../src/index.js";

// A stub execute_query that routes by query shape and returns canned rows.
const stub: ExecuteQuery = async (sql) => {
  if (sql.includes("SELECT DISTINCT")) {
    return [{ member_id: "m1" }, { member_id: "m2" }]; // returned in P+1
  }
  if (sql.includes("FROM bookings.class_session_guarded cs")) {
    return [
      // two delivered classes; cB has NO attendance rows ⇒ attendedCount must be 0
      {
        class_session_id: "cA",
        instructor_staff_id: "alison",
        instructor_name: "Alison",
        location_id: "studio",
        class_template_id: "spin-am",
        class_name: "Spin",
        capacity: 10,
        weekday: 1,
        hour: 6,
      },
      {
        class_session_id: "cB",
        instructor_staff_id: "ben",
        instructor_name: "Ben",
        location_id: "studio",
        class_template_id: "spin-am",
        class_name: "Spin",
        capacity: 10,
        weekday: 1,
        hour: 6,
      },
    ];
  }
  // attendance in P
  return [
    { member_id: "m1", class_session_id: "cA" },
    { member_id: "m2", class_session_id: "cA" },
    { member_id: "m3", class_session_id: "cA" },
  ];
};

describe("kula-mcp adapter", () => {
  it("derives attended counts per class (0 when a class has no attendance)", async () => {
    const adapter = createKulaMcpAdapter(stub);
    const p = monthRange(2026, 5);
    const n = monthRange(2026, 6);
    const data = await adapter.fetchInputs({
      locationId: "studio",
      periodStart: p.start,
      periodEndExclusive: p.endExclusive,
      nextPeriodStart: n.start,
      nextPeriodEndExclusive: n.endExclusive,
    });
    const cA = data.classes.find((c) => c.classSessionId === "cA")!;
    const cB = data.classes.find((c) => c.classSessionId === "cB")!;
    expect(cA.attendedCount).toBe(3);
    expect(cB.attendedCount).toBe(0);
    expect(data.returnedMemberIds).toEqual(["m1", "m2"]);

    // feeds straight into the engine
    const result = computeBonus({ periodLabel: "2026-05", ...data, params: { pool: 1000, levers: { minClassesGuard: false } } });
    expect(result.rows).toHaveLength(2);
  });

  it("builds month ranges with an exclusive end and December rollover", () => {
    expect(monthRange(2026, 5)).toEqual({ start: "2026-05-01T00:00:00", endExclusive: "2026-06-01T00:00:00" });
    expect(monthRange(2026, 12)).toEqual({ start: "2026-12-01T00:00:00", endExclusive: "2027-01-01T00:00:00" });
  });

  it("emits source-aware SQL and escapes the location id", () => {
    const sql = classesSql({ locationId: "o'brien", start: "2026-05-01T00:00:00", endExclusive: "2026-06-01T00:00:00" });
    expect(sql).toContain("AND loc.source = cs.source");
    expect(sql).toContain("<> 'cancelled'");
    expect(sql).toContain("'o''brien'"); // escaped
    expect(returnedSql({ locationId: "x", start: "a", endExclusive: "b" })).toContain("SELECT DISTINCT");
  });
});

describe("csv adapter", () => {
  it("parses sessions/attendance/returned and derives counts", async () => {
    const adapter = createCsvAdapter({
      sessionsCsv: [
        "class_session_id,instructor_staff_id,instructor_name,location_id,weekday,hour,capacity,class_template_id,class_name",
        "cA,alison,Alison,studio,1,6,10,spin-am,Spin",
        "cB,ben,Ben,studio,1,6,10,spin-am,Spin",
      ].join("\n"),
      attendanceCsv: ["member_id,class_session_id", "m1,cA", "m2,cA", "m3,cB"].join("\n"),
      returnedCsv: ["member_id", "m1", "m2"].join("\n"),
    });
    const data = await adapter.fetchInputs({
      locationId: "studio",
      periodStart: "",
      periodEndExclusive: "",
      nextPeriodStart: "",
      nextPeriodEndExclusive: "",
    });
    expect(data.classes.find((c) => c.classSessionId === "cA")!.attendedCount).toBe(2);
    expect(data.classes.find((c) => c.classSessionId === "cB")!.attendedCount).toBe(1);
    expect(data.attendance).toHaveLength(3);
    expect(data.returnedMemberIds).toEqual(["m1", "m2"]);
  });
});
