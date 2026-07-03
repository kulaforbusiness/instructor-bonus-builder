// A built-in, deterministic demo dataset so the app runs and the scenario runner
// works with zero backend. Five instructors across morning / evening / weekend
// slots, over several months, with varied fill and retention. No randomness —
// the same month always produces the same data.
//
// Eight months of history so the recent months have a full 6-month trailing
// window for vs-slot-history mode. Alison + Ben share Mon 06:00 and Cara + Dan
// share Wed 18:00 (healthy shared-slot baselines); Eve solely owns Sat 09:00,
// so the ownership warning demonstrably fires in vs mode.

import type { EngineInputData } from "@bonus-builder/adapters";
import type { ClassRow, AttendanceRow } from "@bonus-builder/engine";
import { monthsEndingAt, prevMonth } from "./format.js";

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

export const DEMO_MONTHS = ["2025-11", "2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06"];

const SLOT: Record<InstructorDef["slot"], { weekday: number; hour: number; template: string }> = {
  am: { weekday: 1, hour: 6, template: "spin-am" },
  pm: { weekday: 3, hour: 18, template: "spin-pm" },
  we: { weekday: 6, hour: 9, template: "spin-we" },
};

// A small, deterministic per-month wobble so months look different.
function monthFactor(month: string): number {
  const idx = DEMO_MONTHS.indexOf(month);
  const wobble = [0.95, 0.92, 0.97, 1.01, 0.94, 1.0, 1.06, 0.98];
  return wobble[idx >= 0 ? idx : 5];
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
    // A rolling member window per class so the distinct population is a little
    // larger than a single class (real studios aren't the same faces 3×).
    const pool = Array.from({ length: maxAtt + 4 }, (_, i) => `${inst.id}-m${i + 1}`);
    pool.slice(0, Math.floor(pool.length * inst.retain)).forEach((m) => returned.add(m));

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
      pool.slice(k * 2, k * 2 + att).forEach((m) => attendance.push({ memberId: m, classSessionId: id }));
    });
  }

  return { classes, attendance, returnedMemberIds: [...returned] };
}

/**
 * The trailing `months`-month class window before `month`, for vs-slot-history
 * baselines. Clamped to the demo's own history; [] when there is none (the
 * engine then notes `baseline_window_is_period`).
 */
export function demoBaseline(month: string, months: number): ClassRow[] {
  return monthsEndingAt(prevMonth(month), months)
    .filter((m) => DEMO_MONTHS.includes(m))
    .flatMap((m) => demoInput(m).classes);
}
