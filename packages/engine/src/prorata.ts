// Fixed-pool pro-rata allocation with exact reconciliation.
//
// Works entirely in integer cents and distributes the rounding remainder by the
// largest-remainder method, so the allocated cents sum EXACTLY to the pool.
// This is the invariant Joe's trust rests on: Σ bonus == pool.

/**
 * Split `poolCents` across `weights` (non-negative). Returns integer cents that
 * sum exactly to `poolCents` (when total weight > 0), else all zeros.
 */
export function allocatePoolCents(poolCents: number, weights: number[]): number[] {
  const n = weights.length;
  if (n === 0) return [];
  const total = weights.reduce((a, b) => a + Math.max(0, b), 0);
  if (total <= 0 || poolCents <= 0) return weights.map(() => 0);

  const raw = weights.map((w) => (poolCents * Math.max(0, w)) / total);
  const floors = raw.map((r) => Math.floor(r));
  const allocated = floors.reduce((a, b) => a + b, 0);
  let remaining = poolCents - allocated;

  // Distribute leftover cents to the largest fractional remainders first.
  const order = raw
    .map((r, i) => ({ i, frac: r - Math.floor(r) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);

  const out = floors.slice();
  for (let k = 0; k < order.length && remaining > 0; k++) {
    out[order[k].i] += 1;
    remaining -= 1;
  }
  return out;
}

export function dollarsToCents(dollars: number): number {
  return Math.round(dollars * 100);
}

export function centsToDollars(cents: number): number {
  return Math.round(cents) / 100;
}
