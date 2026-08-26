// Package bonus is the Go re-implementation of @bonus-builder/engine for the
// compute_instructor_bonus MCP tool. The arithmetic is held to the TS engine's
// golden fixtures in CI (see README — the parity contract).
package bonus

import (
	"fmt"
	"strings"
)

// SQLLiteral escapes a value for inclusion as a SQL single-quoted literal.
func SQLLiteral(v string) string {
	return "'" + strings.ReplaceAll(v, "'", "''") + "'"
}

// Range is a studio + half-open time window.
type Range struct {
	LocationID    string
	Start         string // ISO, inclusive
	EndExclusive  string // ISO, exclusive
}

// ClassesSQL — delivered (non-cancelled) classes in the period, with instructor
// and the local weekday/hour. attendedCount is derived from AttendanceSQL, not
// from spots_booked.
//
// Timezone: people.location.timezone is only filled by some sources (Mindbody
// leaves it NULL), and `AT TIME ZONE NULL` nulls weekday/hour. Kula's
// provisioner sets each org database's session TimeZone to the studio's IANA
// zone, so current_setting('TimeZone') is the fallback when the column is NULL.
func ClassesSQL(r Range) string {
	return fmt.Sprintf(`SELECT cs.source_external_id AS class_session_id,
       cs.instructor_staff_id,
       COALESCE(st.display_name, cs.instructor_staff_id) AS instructor_name,
       cs.location_id,
       cs.class_template_id,
       cs.class_name,
       cs.capacity,
       EXTRACT(DOW  FROM (cs.starts_at AT TIME ZONE COALESCE(loc.timezone, current_setting('TimeZone'))))::int AS weekday,
       EXTRACT(HOUR FROM (cs.starts_at AT TIME ZONE COALESCE(loc.timezone, current_setting('TimeZone'))))::int AS hour
FROM bookings.class_session_guarded cs
JOIN people.location loc ON loc.source_external_id = cs.location_id AND loc.source = cs.source
LEFT JOIN people.staff st ON st.source_external_id = cs.instructor_staff_id AND st.source = cs.source
WHERE cs.location_id = %s
  AND cs.starts_at >= %s AND cs.starts_at < %s
  AND COALESCE(cs.status, '') <> 'cancelled'
  AND cs.instructor_staff_id IS NOT NULL`, SQLLiteral(r.LocationID), SQLLiteral(r.Start), SQLLiteral(r.EndExclusive))
}

// NOTE: execute_query returns at most 500 rows by default; its max_rows
// argument lifts that up to 10000. The Compute port must page these queries
// with `ORDER BY <unique key> LIMIT n OFFSET k` (n matching the max_rows it
// passes) until a short page (see the TS adapter's fetchAllPaged) — a single
// call silently truncates busy studios.

// AttendanceSQL — per-member "attended" rows in the period.
func AttendanceSQL(r Range) string {
	return fmt.Sprintf(`SELECT a.member_id, a.class_session_id
FROM bookings.attendance_guarded a
JOIN bookings.class_session_guarded cs ON cs.source_external_id = a.class_session_id AND cs.source = a.source
WHERE cs.location_id = %s
  AND a.booking_status = 'attended'
  AND a.occurred_at >= %s AND a.occurred_at < %s`, SQLLiteral(r.LocationID), SQLLiteral(r.Start), SQLLiteral(r.EndExclusive))
}

// ReturnedSQL — distinct members who attended ANY studio class in the NEXT period.
func ReturnedSQL(r Range) string {
	return fmt.Sprintf(`SELECT DISTINCT a.member_id
FROM bookings.attendance_guarded a
JOIN bookings.class_session_guarded cs ON cs.source_external_id = a.class_session_id AND cs.source = a.source
WHERE cs.location_id = %s
  AND a.booking_status = 'attended'
  AND a.occurred_at >= %s AND a.occurred_at < %s`, SQLLiteral(r.LocationID), SQLLiteral(r.Start), SQLLiteral(r.EndExclusive))
}
