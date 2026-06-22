package bonus

import "sort"

// AllocatePoolCents splits poolCents across weights (non-negative) so the
// allocated cents sum EXACTLY to poolCents (when total weight > 0), distributing
// the rounding remainder by the largest-remainder method. Mirrors the TS
// engine's prorata.ts exactly — this is the reconciliation invariant.
func AllocatePoolCents(poolCents int, weights []float64) []int {
	n := len(weights)
	out := make([]int, n)
	if n == 0 {
		return out
	}
	total := 0.0
	for _, w := range weights {
		if w > 0 {
			total += w
		}
	}
	if total <= 0 || poolCents <= 0 {
		return out
	}

	raw := make([]float64, n)
	floors := make([]int, n)
	allocated := 0
	for i, w := range weights {
		ww := w
		if ww < 0 {
			ww = 0
		}
		raw[i] = float64(poolCents) * ww / total
		floors[i] = int(raw[i]) // truncate toward zero; raw is non-negative
		out[i] = floors[i]
		allocated += floors[i]
	}
	remaining := poolCents - allocated

	type frac struct {
		i int
		f float64
	}
	order := make([]frac, n)
	for i := range raw {
		order[i] = frac{i: i, f: raw[i] - float64(floors[i])}
	}
	sort.SliceStable(order, func(a, b int) bool {
		if order[a].f != order[b].f {
			return order[a].f > order[b].f
		}
		return order[a].i < order[b].i
	})
	for k := 0; k < len(order) && remaining > 0; k++ {
		out[order[k].i]++
		remaining--
	}
	return out
}

// DollarsToCents rounds dollars to integer cents (half away from zero).
func DollarsToCents(d float64) int {
	if d < 0 {
		return -int(-d*100 + 0.5)
	}
	return int(d*100 + 0.5)
}
