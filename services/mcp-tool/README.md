# Phone / Claude surface — `compute_instructor_bonus` (Phase 2)

The phone surface is one MCP tool plus one skill, both living in
`kula-intelligence`:

- **`compute_instructor_bonus`** — a Go MCP tool that runs the three SQL queries
  (in `internal/bonus/sql.go`, identical to the web adapter's), evaluates the
  **same deterministic engine arithmetic in Go**, and returns the allocation (or
  one instructor's row). This is the only place numbers come from on the phone.
- **[`SKILL.md`](SKILL.md)** — the `instructor-bonus` narrating skill. It calls the
  tool and reads the result back. It is forbidden from computing any number — the
  only LLM in the loop, and it only narrates.

So "How is Alison tracking this month?" on the Claude phone app returns the tool's
numbers, **identical to the laptop table**, because both run the same engine.

## The parity contract (non-negotiable)

The Go arithmetic is a re-implementation of `packages/engine`. To guarantee it
can never silently diverge:

1. The TS engine emits golden fixtures (`packages/engine/test/__snapshots__`, plus
   the hand-computed case in `engine-handcalc.test.ts`).
2. CI runs those same fixtures through the Go `Compute` and asserts byte-identical
   output. If the engine changes, the Go test fails until it's re-ported.

The hand-computed reference (also asserted in `internal/bonus/prorata_test.go` for
the allocation core): pool $1,000, two instructors scoring 1.203125 / 0.705 →
**$630.53 / $369.47**, reconciling exactly to the pool.

## Status

- ✅ `internal/bonus/sql.go` — the three read-only queries (shared with the web adapter).
- ✅ `internal/bonus/prorata.go` (+ test) — the cent-exact largest-remainder split.
- ⬜ `internal/bonus/compute.go` — port the rest of `packages/engine/src/engine.ts`
  (capacity, business-retention, per-slot baseline tiers, blend, above-baseline
  cut). The file documents the algorithm and the parity target.
- ⬜ Tool registration in `kula-intelligence` — register `compute_instructor_bonus`
  next to the existing tools (pattern: `internal/tools/postgres_member_plan_status.go`),
  wiring `deps.Router.ForOrg` for the per-org DB and the scope check (aggregates
  `analytics+`; instructor display names `operations+`). Drop `SKILL.md` into
  `internal/skills/kula/instructor-bonus/`.

## Run the Go foundation

```bash
cd services/mcp-tool && go test ./...
```
