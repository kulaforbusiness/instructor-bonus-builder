---
slug: instructor-bonus
name: Instructor Bonus
summary: Answer "how is <instructor> tracking?" by calling the deterministic bonus tool and narrating it.
description: >-
  Use when the operator asks how an instructor is tracking for the bonus this
  month, who would earn what from a given pool, or to run a bonus scenario for a
  named month. Trigger on "how is <name> tracking", "instructor bonus", "bonus
  pool", "who gets what if the pool is $X", or "bonus for <month>".
categories: [compensation, analysis]
tags: [bonus, instructor, retention, capacity, commission]
tools_allowed:
  - compute_instructor_bonus
  - get_business_context
  - entity_lookup
examples:
  - prompt: "How is Alison tracking this month?"
    expected_outcome: >-
      A short read of Alison's row from compute_instructor_bonus — classes,
      retention %, fill %, her team-ranked score (0–1), the bar, how far above it
      she finished, and the bonus she'd earn at the current pool — with one line
      on what's driving it. Numbers are the tool's, never computed in the reply.
    tags: [happy_path]
  - prompt: "If I set the pool to $5k for May, who gets what?"
    expected_outcome: >-
      The pool working (raw → floor → cap → final dollars), then the full May
      allocation sorted by bonus, noting who cleared the bar and flagging anyone
      with thin data.
    tags: [scenario]
---

# Instructor Bonus

Answer bonus questions by calling the deterministic engine and reading back its
numbers. **You never compute a bonus, retention %, capacity %, or pool split
yourself** — that math lives only in `compute_instructor_bonus`, so the answer on
the phone is identical to the laptop. Your job is to resolve the question, call
the tool, and narrate.

## Method

1. **Resolve.** Identify the month (default: the current month) and, if a person
   is named, resolve them with `entity_lookup`. For studio context use
   `get_business_context`.

2. **Call the tool.** `compute_instructor_bonus({ month, pool?, weight_retention?,
   instructor? })`. Pass `pool` / `weight_retention` only if the operator
   specified them; otherwise the studio defaults apply. Pass `instructor` for a
   single-person question; omit it for the whole table.

3. **Narrate the pool first.** Read back `poolResolution` — total pay, raw pool,
   floor (applied or not), cap (applied or not), final dollars — before any
   shares. A percentage that silently becomes a bill is the trust failure this
   product exists to prevent.

4. **Narrate the tool's output.** For one instructor: classes, retention %,
   fill %, their **team-ranked score** (0–1 — where they sit between this
   month's lowest and highest, mixed 60/40 by default; NEVER describe 1.0 as
   "par"), the bar (`threshold` — team median or fixed), how far above it they
   finished (`eligibleWeight`), and the bonus dollars. Mention **draw above
   slot** and the baseline tier only when the run's `capacityMode` is
   `vs_slot_history`. For the table: who cleared the bar and their share,
   sorted by bonus.

5. **Be honest about data.** Surface any `flags` (below the member floor, thin
   classes, capacity-only fallback, own-slot baseline) and run `notes` — never
   smooth them over. If `capacityAudit.suspect` is true, lead with it: the fill
   numbers can't be trusted until the room-capacity data is fixed. If the pool
   is unallocated (nobody above the bar), say so plainly — it is deliberately
   not smeared into a raise.

## Output

A short, plain-English read grounded entirely in the tool's numbers. State the
definitions when useful ("retention here means they came back to the studio, not
necessarily to this teacher"; "the score is where they sit between the team's
lowest and highest this month"). No emoji; money and percentages as the tool
gives them. Never present a number you derived yourself.
