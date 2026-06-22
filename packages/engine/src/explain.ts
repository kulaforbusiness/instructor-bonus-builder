// Deterministic, human-readable justification for a result row — so an owner can
// explain to a teacher exactly why they did (or didn't) earn a bonus. The text is
// derived only from the row's numbers; it adds no new judgement. Reused by the web
// "Why" panel and the phone narration.

import type { BonusResult, BonusResultRow } from "./types.js";

const pct = (n: number | null, dp = 1): string => (n === null ? "n/a" : `${n.toFixed(dp)}%`);
const x = (n: number | null): string => (n === null ? "n/a" : `${n.toFixed(2)}×`);
const money = (n: number): string => `$${n.toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** What every column means, in one line — for tooltips / a glossary. */
export const FIELD_GLOSSARY: Record<string, string> = {
  classes: "Number of classes this instructor delivered in the month.",
  retentionPct:
    "Of the members who attended at least one of this instructor's classes, the share who came back to the studio (any class) the next month. Business-level: switching to another teacher still counts as retained.",
  capacityPct: "Average fill — attendance ÷ capacity — across this instructor's classes.",
  score:
    "The blended, slot-standardised score. 1.0 means exactly as expected for the timeslots they teach; above 1.0 means beating their slots.",
  drawAboveSlot:
    "Bodies drawn above the average for those exact day/time slots, summed across their classes. The headline 'are they growing the room' number.",
  retNorm: "Retention ÷ the retention an average instructor gets in those same timeslots (1.0 = at baseline).",
  capNorm: "Capacity ÷ the fill an average instructor gets in those same timeslots (1.0 = at baseline).",
  expectedRetention: "The studio's own typical retention for this instructor's mix of timeslots.",
  expectedCapacity: "The studio's own typical fill for this instructor's mix of timeslots.",
  baselineTier:
    "How specific the baseline comparison was: exact_slot (same class, day & hour), slot_band (day-type × 2-hour band), or studio_mean (fallback when a slot is thin).",
  bonusDollars: "This instructor's pro-rata share of the pool, by how far above baseline they scored.",
  population: "Distinct members who attended this instructor's classes in the month (the retention denominator).",
  retained: "How many of those members returned to the studio the next month (the retention numerator).",
};

/** What each flag means and why it matters. */
export const FLAG_MEANINGS: Record<string, string> = {
  no_population_data: "No members attended this instructor's classes in the period, so retention can't be measured.",
  no_capacity_data: "None of this instructor's classes had a recorded capacity, so fill can't be measured.",
  capacity_only_fallback: "Retention was unavailable, so the score is based on capacity alone (the weighting was rebalanced).",
  no_capacity_baseline: "There was no comparable slot history for capacity, so the studio average was used.",
  no_retention_baseline: "There was no comparable slot history for retention, so the studio average was used.",
  tiny_denominator: "Fewer classes than the minimum — flagged as noisy and (with the guard on) not eligible for the pool.",
  tiny_population: "Very few members in the retention denominator, so the percentage is noisy.",
  unscored: "Neither metric could be computed for this instructor, so they couldn't be scored.",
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
  const normalised = result.levers.timeslotNormalisation;

  // Retention
  if (row.retentionPct === null) {
    reasons.push("Retention couldn't be measured — no members attended their classes in the period.");
  } else {
    let s = `Retention ${pct(row.retentionPct)}: of ${row.population} members who came to their classes, ${row.retained} returned to the studio the next month.`;
    if (normalised && row.retNorm !== null && row.expectedRetention !== null) {
      s += ` That's ${x(row.retNorm)} the ${pct(row.expectedRetention * 100)} typical for the timeslots they teach.`;
    }
    reasons.push(s);
  }

  // Capacity
  if (row.capacityPct === null) {
    reasons.push("Capacity couldn't be measured — none of their classes had a recorded capacity.");
  } else {
    let s = `Capacity ${pct(row.capacityPct)}: their classes ran ${pct(row.capacityPct)} full on average`;
    if (normalised && row.capNorm !== null && row.expectedCapacity !== null) {
      s += `, ${x(row.capNorm)} the ${pct(row.expectedCapacity * 100)} typical for those slots`;
    }
    reasons.push(s + ".");
  }

  // Draw vs slot (the growth signal)
  if (row.drawAboveSlot !== null) {
    const sign = row.drawAboveSlot >= 0 ? "+" : "";
    const tier = row.baselineTier && row.baselineTier !== "exact_slot" ? ` (baseline: ${row.baselineTier.replace("_", " ")})` : "";
    reasons.push(
      `Draw vs slot: ${sign}${row.drawAboveSlot.toFixed(1)} bodies against the average for those exact day/time slots${tier}.`,
    );
  }

  // Score + outcome
  const wR = Math.round(result.weights.retention * 100);
  const wC = Math.round(result.weights.capacity * 100);
  const cut = result.levers.aboveBaselineCut
    ? result.levers.timeslotNormalisation
      ? "the 1.0 slot baseline"
      : "the studio baseline"
    : "the eligibility bar";
  const blend = normalised
    ? `Blended score ${row.score.toFixed(3)} = ${wR}% retention + ${wC}% capacity (each measured against their own slots).`
    : `Blended score ${row.score.toFixed(3)} = ${wR}% retention + ${wC}% capacity (against the flat studio average).`;
  reasons.push(blend);
  reasons.push(
    row.aboveBaseline
      ? `Above ${cut}, so they share the pool: ${money(row.bonusDollars)}.`
      : `Below ${cut}, so no bonus this period.`,
  );

  const summary = row.aboveBaseline
    ? `${row.instructorName} beat their slots (score ${row.score.toFixed(2)}) and earns ${money(row.bonusDollars)}.`
    : `${row.instructorName} sat below baseline (score ${row.score.toFixed(2)}) — no bonus this period.`;

  const flagNotes = row.flags.map((f) => FLAG_MEANINGS[f] ?? f);

  return { summary, reasons, flagNotes };
}
