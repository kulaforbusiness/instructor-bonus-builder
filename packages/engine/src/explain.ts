// Deterministic, human-readable justification for a result — so an owner can
// explain to a teacher exactly why they did (or didn't) earn a bonus. The text is
// derived only from the result's numbers; it adds no new judgement. Reused by the
// web "Why" panel and the phone narration.

import type { BonusResult, BonusResultRow } from "./types.js";

const pct = (n: number | null, dp = 1): string => (n === null ? "n/a" : `${n.toFixed(dp)}%`);
const x = (n: number | null): string => (n === null ? "n/a" : `${n.toFixed(2)}×`);
const money = (n: number): string => `$${n.toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** What every column means, in one line — for tooltips / a glossary. */
export const FIELD_GLOSSARY: Record<string, string> = {
  classes: "Number of classes this instructor delivered in the month.",
  retentionPct:
    "Of the members who attended at least one of this instructor's classes, the share who came back to the studio (any class) the next month. Business-level: switching to another teacher still counts as retained.",
  capacityPct: "Average fill — attendance ÷ the room's own capacity — across this instructor's classes.",
  capacityScoreRaw:
    "The capacity result before ranking: average fill (absolute fill mode), or average fill ÷ the slot's trailing median (vs slot history mode, where 1.0 = matching that day-and-time's usual).",
  score:
    "Where this instructor sits between the team's lowest (0) and highest (1) this month — retention and fill each ranked across the team, then mixed by the weights (default 60% retention / 40% capacity).",
  retNorm: "Retention ranked across the team's month: 0 = the lowest result, 1 = the highest.",
  capNorm: "The capacity result ranked across the team's month: 0 = the lowest, 1 = the highest.",
  eligibleWeight:
    "How far above the bar they finished. Their share of the pool is this distance divided by the sum of everyone's distances.",
  drawAboveSlot:
    "Bodies drawn above the slot's usual (its trailing median headcount), summed across their classes. Measured only in vs-slot-history mode.",
  baselineTier:
    "How specific the slot comparison was: exact_slot (that exact day & hour's own history) or studio_median (studio-wide fallback when a slot's history is thin).",
  bonusDollars: "This instructor's pro-rata share of the pool, by how far above the bar they finished.",
  population: "Distinct members who attended this instructor's classes in the month (the retention denominator).",
  retained: "How many of those members returned to the studio the next month (the retention numerator).",
};

/** What each row flag means and why it matters. */
export const FLAG_MEANINGS: Record<string, string> = {
  no_population_data: "No members attended this instructor's classes in the period, so retention can't be measured.",
  no_capacity_data: "None of this instructor's classes had a recorded room capacity, so fill can't be measured.",
  no_capacity_baseline:
    "No slot history with room capacity was available to compare against, so the vs-history capacity result couldn't be computed.",
  capacity_only_fallback: "Retention was unavailable, so the score is based on capacity alone (the weighting was rebalanced).",
  capacity_baseline_fallback:
    "One or more classes had no usable history for their exact slot, so the studio-wide median stood in (see baseline tier).",
  own_slot_baseline:
    "This instructor taught most of a slot's recent history, so in vs-slot-history mode they are being measured against themselves. Use absolute fill for owned slots.",
  tiny_denominator: "Fewer classes than the minimum — flagged as noisy and (with the guard on) not eligible for the pool.",
  below_member_floor:
    "Fewer distinct members than the floor this month — one no-show would swing their retention. With the guard on they are excluded from the pool (still shown, never hidden).",
  unscored: "Neither metric could be computed for this instructor, so they couldn't be scored.",
};

/** What each run-level note means. */
export const NOTE_MEANINGS: Record<string, string> = {
  no_positive_eligibility_pool_unallocated:
    "No instructor finished above the bar this month, so the pool was not paid out. It stays unallocated rather than being smeared into a raise.",
  retention_no_spread:
    "Every eligible instructor had the same retention result, so everyone sits mid-ruler (0.5) for retention this month.",
  capacity_no_spread:
    "Every eligible instructor had the same capacity result, so everyone sits mid-ruler (0.5) for capacity this month.",
  baseline_window_is_period:
    "No trailing history was supplied, so the slot baselines were built from this month itself. Supply the trailing window for a real comparison.",
};

export interface RowExplanation {
  /** One-line headline. */
  summary: string;
  /** The justification, point by point. */
  reasons: string[];
  /** Plain meanings for any flags on the row. */
  flagNotes: string[];
}

/** Build the plain-English justification for one row. */
export function explainRow(row: BonusResultRow, result: BonusResult): RowExplanation {
  const reasons: string[] = [];
  const vsMode = result.capacityMode === "vs_slot_history";

  // Retention
  if (row.retentionPct === null) {
    reasons.push("Retention couldn't be measured — no members attended their classes in the period.");
  } else {
    reasons.push(
      `Retention ${pct(row.retentionPct)}: of ${row.population} members who came to their classes, ${row.retained} returned to the studio the next month (any class, any teacher).`,
    );
  }

  // Capacity
  if (row.capacityPct === null) {
    reasons.push("Capacity couldn't be measured — none of their classes had a recorded room capacity.");
  } else if (!vsMode) {
    reasons.push(`Fill ${pct(row.capacityPct)}: their classes ran ${pct(row.capacityPct)} full of the room's own seats, on average.`);
  } else {
    let s = `Fill ${pct(row.capacityPct)} of the room`;
    if (row.capacityScoreRaw !== null) {
      s += `, ${x(row.capacityScoreRaw)} the usual for their day-and-time slots (trailing median)`;
    }
    reasons.push(s + ".");
  }

  // Draw vs slot (the growth signal, vs-history mode only)
  if (row.drawAboveSlot !== null) {
    const sign = row.drawAboveSlot >= 0 ? "+" : "";
    const tier = row.baselineTier === "studio_median" ? " (thin slot history — studio median stood in)" : "";
    reasons.push(`Draw vs slot: ${sign}${row.drawAboveSlot.toFixed(1)} bodies against the median for those exact day/time slots${tier}.`);
  }

  // Ranking + blend
  const wR = Math.round(result.weights.retention * 100);
  const wC = Math.round(result.weights.capacity * 100);
  const parts: string[] = [];
  if (row.retNorm !== null) parts.push(`retention ${row.retNorm.toFixed(2)}`);
  if (row.capNorm !== null) parts.push(`capacity ${row.capNorm.toFixed(2)}`);
  if (parts.length) {
    reasons.push(
      `Ranked across the team (0 = this month's lowest, 1 = highest): ${parts.join(", ")} → blended score ${row.score.toFixed(3)} at ${wR}% retention / ${wC}% capacity.`,
    );
  }

  // The bar + outcome
  const bar =
    result.threshold.mode === "cohort_median"
      ? `the team median (${result.threshold.value.toFixed(3)})`
      : `the fixed bar (${result.threshold.value.toFixed(3)})`;
  reasons.push(
    row.aboveThreshold
      ? `Finished ${row.eligibleWeight.toFixed(3)} above ${bar} — their share of the pool is ${money(row.bonusDollars)}.`
      : `At or below ${bar}, so no bonus this period.`,
  );

  const summary = row.aboveThreshold
    ? `${row.instructorName} finished above the bar (score ${row.score.toFixed(2)}) and earns ${money(row.bonusDollars)}.`
    : `${row.instructorName} finished at or below the bar (score ${row.score.toFixed(2)}) — no bonus this period.`;

  const flagNotes = row.flags.map((f) => FLAG_MEANINGS[f] ?? f);

  return { summary, reasons, flagNotes };
}

/**
 * The pool working, line by line — the spec-mandated "resolve P to a live
 * dollar figure and show the working" narration. Rendered by the web pool
 * card and the phone surface.
 */
export function explainPool(result: BonusResult): string[] {
  const p = result.poolResolution;
  if (p.poolMode === "fixed_dollar") {
    return [`Fixed pool: ${money(p.finalPoolDollars)}.`];
  }
  const lines: string[] = [
    `Total instructor pay this month: ${money(p.totalBasePayDollars)} (classes × per-class rate + super).`,
    `Raw pool: ${money(p.rawPoolDollars)}.`,
  ];
  if (p.floorEnabled) {
    lines.push(
      p.floorApplied
        ? `Floor ${money(p.floorDollars)}: applied — lifted the pool above the raw figure.`
        : `Floor ${money(p.floorDollars)}: not needed (raw pool is already above it).`,
    );
  } else {
    lines.push("Floor: off.");
  }
  if (p.capEnabled && p.capDollars !== null) {
    lines.push(
      p.capApplied
        ? `Cap ${p.capPercentOfPay}% of pay = ${money(p.capDollars)}: applied — the cap is the hard outer bound.`
        : `Cap ${p.capPercentOfPay}% of pay = ${money(p.capDollars)}: not reached.`,
    );
  } else {
    lines.push("Cap: off.");
  }
  if (p.floorExceedsCap) {
    lines.push("Note: the floor is set above the cap — the cap wins, no ambiguous payout.");
  }
  lines.push(`Final pool: ${money(p.finalPoolDollars)}.`);
  return lines;
}
