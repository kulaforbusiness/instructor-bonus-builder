# @bonus-builder/engine

The deterministic, dependency-free core of Instructor Bonus Builder. It takes
already-fetched class + attendance rows and splits a bonus pool across
instructors. **The math lives here and only here** — every surface (web, the
Claude/phone MCP tool) calls this same engine so the numbers are identical and
trustworthy. No I/O, no randomness, no LLM.

Plain-words version for owners and teachers: [`docs/HOW-IT-WORKS.md`](../../docs/HOW-IT-WORKS.md).

## The model (these definitions are fixed — do not change them)

Two metrics, scored at **studio level** (never class level):

1. **Retention — business-level.** Of the members who *attended ≥1 class with
   instructor X* in the period, the share who attended **any class at the studio**
   in the next period. A member who comes back but switches to a different teacher
   still counts as retained — members switch modalities by choice, and punishing X
   for that is the failure mode this design exists to avoid.

2. **Capacity.** Two modes, chosen by `capacityMode`:
   - **`absolute_fill` (default).** The average of `attended ÷ room capacity`
     across X's classes. The bar is the physical seats in the room, not the
     instructor's own past — an instructor who owns a slot for years scores on
     how full they keep it, and tenure helps instead of trapping them. Classes
     with 0/null capacity are excluded (never divided), not counted as zero.
   - **`vs_slot_history` (optional; high-rotation rosters only).** Per class,
     `fill ÷ Baseline(slot)`, averaged. `Baseline(slot)` is the **median** fill
     for that exact **day + time** (Mon 06:00 is its own slot, distinct from
     Fri 06:00 — days are never pooled) over the trailing `baselineMonths`
     window, pooled across **all** instructors who taught it. Slots below
     `minBaselineObs` observations fall back to the studio median, visibly
     (tier `studio_median`). **Do not use where one instructor owns a slot** —
     they become their own baseline; the engine diagnoses this (a slot where one
     instructor supplies ≥80% of the history is flagged `own_slot_baseline` and
     listed in `ownedSlots`).

**Combine — min-max across the cohort.** A rate and a ratio won't share an
axis, so each metric is ranked across the pool-eligible cohort:
`norm = (raw − min) ÷ (max − min)`, i.e. 0 = this month's lowest, 1 = the
highest. Degenerate cohort (max = min) → everyone 0.5, noted. Then
`score = wRet·retNorm + wCap·capNorm` (default **0.60 / 0.40**; a null metric
drops out and the weights renormalise).

**Pool.** `poolMode` is `fixed_dollar` (taken as entered) or
`percent_of_payroll` (`pool%` × Σ classes × (payPerClass + super)). Percent mode
has a **floor** (toggle, default OFF) and a **cap** (default ON at 10% of pay),
resolved exactly as **`P = min( max(raw, floor_if_on), cap_if_on )`** — the cap
is the hard outer bound; floor > cap → cap wins, flagged `floorExceedsCap`.
The full working is returned as `poolResolution` and must be displayed before
allocation, every run.

**Allocation.** The bar is the **cohort median score** (`thresholdMode:
"cohort_median"`, default) or a fixed value. `Eligible(i) = max(0, score − bar)`;
the pool splits pro-rata by `Eligible` — below-bar instructors get $0 but stay
in the table, and don't dilute. Reconciles to the cent: `Σ bonus == pool`
(largest-remainder rounding). If nobody clears the bar, the pool is deliberately
**unallocated** and noted — never quietly smeared into a raise.

**Capacity audit (hard data gate).** Fill is meaningless unless `capacity` is
the true per-class room capacity. Every run audits the dataset: >10% of classes
missing capacity, or a single capacity value across ≥3 class types (a blanket
studio number), marks the run `suspect` — surface it and stop trusting fill
until the source data is fixed.

## Levers & guardrails (everything tunable; the definitions above are not)

| Lever | Off behaviour |
|---|---|
| `retention` / `capacity` | Drops that metric; the blend renormalises (capacity off ⇒ retention-only). |
| `minClassesGuard` | Instructors under `minClasses` (default 3) become pool-eligible again (still flagged). |
| `minMembersGuard` | Instructors under `minMembers` (default **15** distinct members) compete again — flag-only. On (default): excluded from the pool; an 8-member retention rate is noise. |

Other params: `pool` + `poolMode`, `poolFloorEnabled/Dollars`,
`poolCapEnabled/PercentOfPay`, `weightRetention/Capacity` (0.6/0.4),
`capacityMode`, `baselineMonths` (6), `minBaselineObs` (3), `thresholdMode` +
`thresholdValue`, `payPerClass` (60) + `superRate` (0.115, display only),
`minClasses`, `minMembers`, `payRateOverrides` (per-staff pay-per-class, until
rates live in the source), and `excludeStaffIds` (drop specific staff entirely —
they don't score, earn, or pollute the baselines). All defaults ship populated,
never blank. `STUDIO_PRESETS` carries the per-studio starting points (BML and
Core24 both `absolute_fill`; Core24 may switch to `vs_slot_history`).

Every run carries a `paramsHash` — same params ⇒ same hash ⇒ same math.

## Usage

```ts
import { computeBonus } from "@bonus-builder/engine";

const result = computeBonus({
  periodLabel: "2026-05",
  classes,            // ClassRow[]      — delivered classes in the scored month
  attendance,         // AttendanceRow[] — { memberId, classSessionId } attended in P
  returnedMemberIds,  // string[]        — members who attended any studio class in P+1
  baselineClasses,    // ClassRow[]?     — trailing window, vs_slot_history mode only
  params: { pool: 5000, weightRetention: 0.6, weightCapacity: 0.4 },
});

// result.poolResolution — the pot's working (raw → floor → cap → final $)
// result.threshold      — the bar (cohort median or fixed value, resolved)
// result.capacityAudit  — the data gate (suspect + reasons)
// result.ownedSlots     — slots one instructor dominates (vs mode)
// result.rows: instructor · classes · retentionPct · capacityPct ·
//              capacityScoreRaw · retNorm/capNorm (cohort ranks) · score ·
//              eligibleWeight · bonusDollars (+ audit fields & flags)
```

`explainRow(row, result)` and `explainPool(result)` return the plain-English
narration used by the web Why panel and the phone skill; `FIELD_GLOSSARY`,
`FLAG_MEANINGS` and `NOTE_MEANINGS` are the shared vocabulary.

## Tests

`npm test`. Includes a fully **hand-computed** scenario (reconcile the engine
against arithmetic on paper — it is the same worked example as
`docs/HOW-IT-WORKS.md`, so the doc and the tests cross-check each other) and
**golden-master snapshots for both capacity modes** — any number that moves
forces a conscious diff. The Go MCP tool is held to these same fixtures in CI
so the phone and the laptop can never disagree.
