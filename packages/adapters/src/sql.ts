// The exact read-only SQL the Kula Intelligence adapter runs via execute_query,
// against the unified schema (bookings.class_session / bookings.attendance /
// people.location / people.staff). These three queries are also the Step-0
// data-readiness probe: run them against a real studio + month to confirm rows
// exist, member_id is stable across P/P+1, capacity is populated, and
// weekday/hour come back non-null (the timezone resolved).
//
// Values are escaped into the SQL because execute_query takes raw SELECT/WITH
// text. All joins match on BOTH source_external_id AND source (keys are unique
// only with source).

/** Escape a string for safe inclusion as a SQL single-quoted literal. */
export function sqlLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

export interface SqlRange {
  locationId: string;
  start: string; // ISO, inclusive
  endExclusive: string; // ISO, exclusive
}

/**
 * Studio locations — for the location picker. people.location isn't
 * read-guarded, but it isn't studio-only either: booking systems commonly
 * register door/turnstile access points, retail, and treatment rooms as their
 * own "location" alongside the actual class studios. Rather than guess from
 * the name, only list locations with at least one delivered, instructor-led
 * class ever recorded against them — the same non-cancelled/has-instructor
 * filter classesSql() already applies, so a door or therapy room (which never
 * hosts a class) is excluded on its own, and any real studio or room is
 * included regardless of how it's named.
 */
export function locationsSql(): string {
  return `
SELECT DISTINCT loc.source, loc.source_external_id, loc.name
FROM people.location loc
JOIN bookings.class_session_guarded cs
  ON cs.location_id = loc.source_external_id AND cs.source = loc.source
WHERE cs.instructor_staff_id IS NOT NULL
  AND COALESCE(cs.status, '') <> 'cancelled'
ORDER BY loc.name;`.trim();
}

/**
 * Query A — delivered (non-cancelled) classes in the period, with the instructor
 * and the local weekday/hour (studio timezone). attendedCount is derived in the
 * adapter from the attendance rows (Query B), NOT from spots_booked (which is
 * denormalised/async and not trustworthy).
 *
 * Timezone: people.location.timezone is only filled by some sources (Mindbody
 * leaves it NULL), and `AT TIME ZONE NULL` nulls the whole expression — every
 * class would silently land in the Sunday-midnight slot. Kula's provisioner
 * sets each org database's session TimeZone to the studio's IANA zone, so
 * current_setting('TimeZone') is the correct fallback when the column is NULL.
 */
export function classesSql(r: SqlRange): string {
  const loc = sqlLiteral(r.locationId);
  return `
SELECT cs.source_external_id                                        AS class_session_id,
       cs.instructor_staff_id                                       AS instructor_staff_id,
       COALESCE(st.display_name, cs.instructor_staff_id)            AS instructor_name,
       cs.location_id                                              AS location_id,
       cs.class_template_id                                        AS class_template_id,
       cs.class_name                                              AS class_name,
       cs.capacity                                                AS capacity,
       EXTRACT(DOW  FROM (cs.starts_at AT TIME ZONE COALESCE(loc.timezone, current_setting('TimeZone'))))::int AS weekday,
       EXTRACT(HOUR FROM (cs.starts_at AT TIME ZONE COALESCE(loc.timezone, current_setting('TimeZone'))))::int AS hour
FROM bookings.class_session_guarded cs
JOIN people.location loc
  ON loc.source_external_id = cs.location_id AND loc.source = cs.source
LEFT JOIN people.staff st
  ON st.source_external_id = cs.instructor_staff_id AND st.source = cs.source
WHERE cs.location_id = ${loc}
  AND cs.starts_at >= ${sqlLiteral(r.start)}
  AND cs.starts_at <  ${sqlLiteral(r.endExclusive)}
  AND COALESCE(cs.status, '') <> 'cancelled'
  AND cs.instructor_staff_id IS NOT NULL`.trim();
}

/**
 * Query B — per-member "attended" rows in the period. Drives both the per-class
 * attended count (capacity) and the retention population (business-level).
 */
export function attendanceSql(r: SqlRange): string {
  const loc = sqlLiteral(r.locationId);
  return `
SELECT a.member_id        AS member_id,
       a.class_session_id  AS class_session_id
FROM bookings.attendance_guarded a
JOIN bookings.class_session_guarded cs
  ON cs.source_external_id = a.class_session_id AND cs.source = a.source
WHERE cs.location_id = ${loc}
  AND a.booking_status = 'attended'
  AND a.occurred_at >= ${sqlLiteral(r.start)}
  AND a.occurred_at <  ${sqlLiteral(r.endExclusive)}`.trim();
}

/**
 * Query C — distinct members who attended ANY class at the studio in the NEXT
 * period (the business-level "did they come back" numerator).
 */
export function returnedSql(r: SqlRange): string {
  const loc = sqlLiteral(r.locationId);
  return `
SELECT DISTINCT a.member_id AS member_id
FROM bookings.attendance_guarded a
JOIN bookings.class_session_guarded cs
  ON cs.source_external_id = a.class_session_id AND cs.source = a.source
WHERE cs.location_id = ${loc}
  AND a.booking_status = 'attended'
  AND a.occurred_at >= ${sqlLiteral(r.start)}
  AND a.occurred_at <  ${sqlLiteral(r.endExclusive)}`.trim();
}
