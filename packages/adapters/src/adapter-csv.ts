// Reference CSV adapter — lets any gym try the engine without a live backend.
// Three CSVs (the data is already scoped to a period, so fetch opts are ignored):
//
//   sessions.csv:   class_session_id,instructor_staff_id,instructor_name,
//                   location_id,weekday,hour,capacity,class_template_id,class_name
//   attendance.csv: member_id,class_session_id            (attended, period P)
//   returned.csv:   member_id                             (attended anything in P+1)
//
// Optional, for vs_slot_history mode — the trailing baseline window:
//
//   baseline-sessions.csv / baseline-attendance.csv (same shapes as above)

import type { ClassRow, AttendanceRow } from "@bonus-builder/engine";
import type { BonusDataAdapter, EngineInputData } from "./adapter.js";
import { parseCsv } from "./csv.js";

export interface CsvSources {
  sessionsCsv: string;
  attendanceCsv: string;
  returnedCsv: string;
  /** Trailing-window history for the vs_slot_history baselines (optional). */
  baselineSessionsCsv?: string;
  baselineAttendanceCsv?: string;
}

function buildClasses(sessionsCsv: string, attendanceCsv: string): { classes: ClassRow[]; attendance: AttendanceRow[] } {
  const attendance: AttendanceRow[] = parseCsv(attendanceCsv).map((r) => ({
    memberId: r.member_id,
    classSessionId: r.class_session_id,
  }));

  const attendedByClass = new Map<string, number>();
  for (const a of attendance) attendedByClass.set(a.classSessionId, (attendedByClass.get(a.classSessionId) ?? 0) + 1);

  const classes: ClassRow[] = parseCsv(sessionsCsv).map((r) => ({
    classSessionId: r.class_session_id,
    instructorStaffId: r.instructor_staff_id,
    instructorName: r.instructor_name || r.instructor_staff_id,
    locationId: r.location_id,
    weekday: Number(r.weekday),
    hour: Number(r.hour),
    classTemplateId: r.class_template_id || null,
    className: r.class_name || null,
    capacity: r.capacity === "" || r.capacity === undefined ? null : Number(r.capacity),
    attendedCount: attendedByClass.get(r.class_session_id) ?? 0,
  }));

  return { classes, attendance };
}

export function createCsvAdapter(sources: CsvSources): BonusDataAdapter {
  return {
    async fetchInputs(): Promise<EngineInputData> {
      const { classes, attendance } = buildClasses(sources.sessionsCsv, sources.attendanceCsv);
      const returnedMemberIds = parseCsv(sources.returnedCsv)
        .map((r) => r.member_id)
        .filter((m) => m !== "");
      return { classes, attendance, returnedMemberIds };
    },

    async fetchClasses(): Promise<ClassRow[]> {
      // No baseline CSVs → [] so callers omit baselineClasses and the engine's
      // baseline_window_is_period note fires instead of a silent self-baseline.
      if (!sources.baselineSessionsCsv) return [];
      return buildClasses(sources.baselineSessionsCsv, sources.baselineAttendanceCsv ?? "").classes;
    },
  };
}
