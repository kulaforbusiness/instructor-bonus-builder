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
    "capacity_score_raw",
    "ret_norm",
    "cap_norm",
    "score",
    "threshold",
    "eligible_weight",
    "above_threshold",
    "draw_above_slot",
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
        r.capacityScoreRaw,
        r.retNorm,
        r.capNorm,
        r.score,
        result.threshold.value,
        r.eligibleWeight,
        r.aboveThreshold,
        r.drawAboveSlot,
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
