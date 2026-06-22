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
      retention %, capacity %, draw above slot, score, and the bonus she'd earn at
      the current pool — with one line on what's driving it. Numbers are the
      tool's, never computed in the reply.
    tags: [happy_path]
  - prompt: "If I set the pool to $5k for May, who gets what?"
    expected_outcome: >-
      The full allocation table for May at a $5,000 pool, sorted by bonus, noting
      who's above baseline and flagging anyone with thin data.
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

3. **Narrate the tool's output.** For one instructor: classes, retention %,
   capacity %, **draw above slot** (bodies above the average for their exact
   day/time), score, whether they're above baseline, and the bonus dollars. For
   the table: who's above baseline and their share, sorted by bonus.

4. **Be honest about data.** Surface any `flags` (thin denominator, no
   next-period data, capacity-only fallback) — never smooth them over. If the
   pool is unallocated (no one above baseline), say so plainly.

## Output

A short, plain-English read grounded entirely in the tool's numbers. State the
definitions when useful ("retention here means they came back to the studio, not
necessarily to this teacher"). No emoji; money and percentages as the tool gives
them. Never present a number you derived yourself.
