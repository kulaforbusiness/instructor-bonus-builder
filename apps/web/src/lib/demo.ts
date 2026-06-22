// A built-in, deterministic demo dataset so the app runs and the scenario runner
// works with zero backend. Five instructors across morning / evening / weekend
// slots, over several months, with varied fill and retention. No randomness —
// the same month always produces the same data.

import type { EngineInputData } from "@bonus-builder/adapters";
import type { ClassRow, AttendanceRow } from "@bonus-builder/engine";

interface InstructorDef {
  id: string;
  name: string;
  slot: "am" | "pm" | "we";
  capacity: number;
  baseAttendance: number;
  retain: number; // 0..1 share of members who come back next month
}

const INSTRUCTORS: InstructorDef[] = [
  { id: "alison", name: "Alison Reed", slot: "am", capacity: 20, baseAttendance: 17, retain: 0.9 },
  { id: "ben", name: "Ben Carter", slot: "am", capacity: 20, baseAttendance: 11, retain: 0.55 },
  { id: "cara", name: "Cara Nguyen", slot: "pm", capacity: 24, baseAttendance: 21, retain: 0.72 },
  { id: "dan", name: "Dan Okafor", slot: "pm", capacity: 24, baseAttendance: 13, retain: 0.4 },
  { id: "eve", name: "Eve Larsson", slot: "we", capacity: 16, baseAttendance: 14, retain: 0.8 },
];

export const DEMO_MONTHS = ["2026-03", "2026-04", "2026-05", "2026-06"];

const SLOT: Record<InstructorDef["slot"], { weekday: number; hour: number; template: string }> = {
  am: { weekday: 1, hour: 6, template: "spin-am" },
  pm: { weekday: 3, hour: 18, template: "spin-pm" },
  we: { weekday: 6, hour: 9, template: "spin-we" },
};

// A small, deterministic per-month wobble so months look different.
function monthFactor(month: string): number {
  const idx = DEMO_MONTHS.indexOf(month);
  const wobble = [0.94, 1.0, 1.06, 0.98][idx >= 0 ? idx : 1];
  return wobble;
}

export function demoInput(month: string): EngineInputData {
  const factor = monthFactor(month);
  const classes: ClassRow[] = [];
  const attendance: AttendanceRow[] = [];
  const returned = new Set<string>();

  for (const inst of INSTRUCTORS) {
    const slot = SLOT[inst.slot];
    // three classes around the (wobbled) base attendance, clamped to capacity
    const base = Math.round(inst.baseAttendance * factor);
    const atts = [base - 1, base, base + 1].map((a) => Math.max(0, Math.min(inst.capacity, a)));
    const maxAtt = Math.max(...atts);
    const pool = Array.from({ length: maxAtt }, (_, i) => `${inst.id}-m${i + 1}`);
    pool.slice(0, Math.floor(maxAtt * inst.retain)).forEach((m) => returned.add(m));

    atts.forEach((att, k) => {
      const id = `${month}-${inst.id}-c${k + 1}`;
      classes.push({
        classSessionId: id,
        instructorStaffId: inst.id,
        instructorName: inst.name,
        locationId: "studio",
        weekday: slot.weekday,
        hour: slot.hour,
        classTemplateId: slot.template,
        className: "Spin",
        capacity: inst.capacity,
        attendedCount: att,
      });
      pool.slice(0, att).forEach((m) => attendance.push({ memberId: m, classSessionId: id }));
    });
  }

  return { classes, attendance, returnedMemberIds: [...returned] };
}
