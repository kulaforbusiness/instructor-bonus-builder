# @bonus-builder/engine

The deterministic, dependency-free core of Instructor Bonus Builder. It takes
already-fetched class + attendance rows and splits a fixed pool across
instructors. **The math lives here and only here** — every surface (web, the
Claude/phone MCP tool) calls this same engine so the numbers are identical and
trustworthy. No I/O, no randomness, no LLM.

## The model (these definitions are fixed — do not change them)

Two metrics, scored at **studio level** (never class level):

1. **Retention — business-level.** Of the members who *attended ≥1 class with
   instructor X* in the period, the share who attended **any class at the studio**
   in the next period. A member who comes back but switches to a different teacher
   still counts as retained — members switch modalities by choice, and punishing X
   for that is the failure mode this design exists to avoid.

2. **Capacity (fill).** The average of `attended ÷ capacity` across X's classes.
   Classes with 0/null capacity are excluded (never divided), not counted as zero.

Both metrics are **standardised against a per-slot baseline** built from the
studio's own history — *"how many bodies each teacher draws above the average for
that exact day and time."* A 6am instructor is compared to other 6am classes, not
to 6pm prime time. The baseline uses a fallback ladder so thin slots stay stable:

- **Tier 1 — exact slot:** `(class template, weekday, start hour)`.
- **Tier 2 — slot band:** `(weekday/weekend, 2-hour band)`.
- **Tier 3 — studio mean.**

Normalised metric = `raw ÷ expected-for-your-slots`, so `1.0` = exactly as
expected, `>1.0` = beating your slots. The blend is
`score = wRet·retNorm + wCap·capNorm` (default 0.70 / 0.30).

**Allocation.** A fixed-dollar pool is split **pro-rata by excess over baseline**
(`score − 1.0`) across instructors scoring above baseline. Below-baseline
instructors get $0 but stay in the table. The allocation reconciles to the cent:
`Σ bonus == pool` (largest-remainder rounding).

## Levers (everything tunable; the definitions above are not)

`EngineParams` are all runtime values, and each lever can be turned **off**:

| Lever | Off behaviour |
|---|---|
| `retention` / `capacity` | Drops that metric; the blend renormalises (capacity off ⇒ retention-only). |
| `timeslotNormalisation` | Scores against a flat studio baseline instead of per-slot (A/B comparison). |
| `aboveBaselineCut` | Everyone eligible shares pro-rata by score, not just those above baseline. |
| `minClassesGuard` | Thin instructors (`< minClasses`) become eligible again. |

Other params: `pool` (changeable; `poolMode` `fixed_dollar` or `percent_of_payroll`),
`weightRetention/Capacity`, `payPerClass` + `superRate` (display only),
`aboveBaselineMode` (`ratio_gt_1` default, or `blended_gt_studio_mean`),
`minBaselineObs`, `minClasses`, the `timeslot` band config, `payRateOverrides`
(per-staff pay-per-class, until rates live in the source), and `excludeStaffIds`
(drop specific staff entirely — they don't score, earn, or pollute the baselines).

Every run carries a `paramsHash` — same params ⇒ same hash ⇒ same math.

## Usage

```ts
import { computeBonus } from "@bonus-builder/engine";

const result = computeBonus({
  periodLabel: "2026-05",
  classes,            // ClassRow[]    — delivered classes in the scored month
  attendance,         // AttendanceRow[] — { memberId, classSessionId } attended in P
  returnedMemberIds,  // string[]      — members who attended any studio class in P+1
  params: { pool: 5000, weightRetention: 0.7, weightCapacity: 0.3 },
});

// result.rows: instructor · classes · retentionPct · capacityPct · score ·
//              drawAboveSlot · bonusDollars (+ audit fields)
```

## Tests

`npm test`. Includes a fully **hand-computed** scenario (reconcile the engine
against arithmetic on paper) and a **golden-master snapshot** — any number that
moves forces a conscious diff. The Go MCP tool is held to these same fixtures in
CI so the phone and the laptop can never disagree.
