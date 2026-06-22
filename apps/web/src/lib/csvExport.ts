import type { BonusResult } from "@bonus-builder/engine";
import { monthLabel } from "./format.js";

const cell = (v: unknown): string => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function resultToCsv(result: BonusResult): string {
  const header = [
    "instructor",
    "classes",
    "total_attendances",
    "avg_attendance_per_class",
    "avg_capacity",
    "fill_pct",
    "retention_pct",
    "score",
    "draw_above_slot",
    "above_baseline",
    "bonus_dollars",
    "base_pay_dollars",
    "population",
    "retained",
    "baseline_tier",
    "flags",
  ];
  const lines = [header.join(",")];
  for (const r of result.rows) {
    lines.push(
      [
        r.instructorName,
        r.classes,
        r.totalAttendances,
        r.avgAttendancePerClass,
        r.avgCapacity,
        r.capacityPct,
        r.retentionPct,
        r.score,
        r.drawAboveSlot,
        r.aboveBaseline,
        r.bonusDollars,
        r.basePayDollars,
        r.population,
        r.retained,
        r.baselineTier ?? "",
        r.flags.join("|"),
      ]
        .map(cell)
        .join(","),
    );
  }
  return lines.join("\n");
}

export function downloadCsv(result: BonusResult): void {
  const csv = resultToCsv(result);
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `bonus-${result.periodLabel}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
