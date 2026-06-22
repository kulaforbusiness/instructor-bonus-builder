export const money = (n: number): string =>
  n.toLocaleString("en-AU", { style: "currency", currency: "AUD", minimumFractionDigits: 2 });

export const pct = (n: number | null): string => (n === null ? "—" : `${n.toFixed(1)}%`);

export const num = (n: number | null, dp = 2): string => (n === null ? "—" : n.toFixed(dp));

export const signed = (n: number | null, dp = 1): string =>
  n === null ? "—" : `${n > 0 ? "+" : ""}${n.toFixed(dp)}`;

/** "2026-05" → "May 2026" */
export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1, 1));
  return d.toLocaleDateString("en-AU", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** "2026-05" → { year, month1to12 } and its next month. */
export function parseMonth(month: string): { year: number; month1to12: number } {
  const [y, m] = month.split("-").map(Number);
  return { year: y, month1to12: m };
}

export function nextMonth(month: string): string {
  const { year, month1to12 } = parseMonth(month);
  const ny = month1to12 === 12 ? year + 1 : year;
  const nm = month1to12 === 12 ? 1 : month1to12 + 1;
  return `${ny}-${String(nm).padStart(2, "0")}`;
}

export function prevMonth(month: string): string {
  const { year, month1to12 } = parseMonth(month);
  const py = month1to12 === 1 ? year - 1 : year;
  const pm = month1to12 === 1 ? 12 : month1to12 - 1;
  return `${py}-${String(pm).padStart(2, "0")}`;
}

/** The `count` consecutive months ending at (and including) `month`, oldest first. */
export function monthsEndingAt(month: string, count: number): string[] {
  const out: string[] = [month];
  for (let i = 1; i < count; i++) out.unshift(prevMonth(out[0]));
  return out;
}
