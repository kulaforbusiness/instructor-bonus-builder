package bonus

import "testing"

func sum(xs []int) int {
	t := 0
	for _, x := range xs {
		t += x
	}
	return t
}

func TestAllocateReconcilesToPool(t *testing.T) {
	// Hand-calc parity target: scores 1.203125 / 0.705, pool $1000 → $630.53 / $369.47.
	out := AllocatePoolCents(100000, []float64{1.203125, 0.705})
	if out[0] != 63053 || out[1] != 36947 {
		t.Fatalf("got %v, want [63053 36947]", out)
	}
	if sum(out) != 100000 {
		t.Fatalf("sum %d, want 100000", sum(out))
	}
}

func TestAllocateLargestRemainder(t *testing.T) {
	out := AllocatePoolCents(10000, []float64{1, 1, 1})
	want := []int{3334, 3333, 3333}
	for i := range want {
		if out[i] != want[i] {
			t.Fatalf("got %v, want %v", out, want)
		}
	}
}

func TestAllocateEdgeCases(t *testing.T) {
	if sum(AllocatePoolCents(10000, []float64{0, 0})) != 0 {
		t.Fatal("zero weights should allocate nothing")
	}
	if sum(AllocatePoolCents(0, []float64{1, 2})) != 0 {
		t.Fatal("zero pool should allocate nothing")
	}
	out := AllocatePoolCents(10000, []float64{-5, 1, 1})
	if out[0] != 0 || sum(out) != 10000 {
		t.Fatalf("negative weight mishandled: %v", out)
	}
}

func TestDollarsToCents(t *testing.T) {
	if DollarsToCents(630.53) != 63053 {
		t.Fatalf("got %d", DollarsToCents(630.53))
	}
}
