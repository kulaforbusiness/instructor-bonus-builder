# Adopter runbook — rebuild for your gym, backend, brand, or use case

This product is built around **three swap seams**. Change one without touching the
others. The deterministic engine math (the trust core) stays fixed.

| Seam | File(s) | What you change |
|---|---|---|
| **Data** | `packages/adapters/src/adapter-*.ts` | Implement one `BonusDataAdapter` for your backend (MBO, Wix, Hapana, your DB, CSV). |
| **Theme** | `apps/web/src/styles/kula-theme.css` | Replace one token file (palette + two font families) to re-skin everything. |
| **Model** | `EngineParams` (runtime) | Pool, weighting, pay rate, super, timeslot bands, baseline window, levers. No code change. |

---

## The copy-paste prompt

Paste this into Claude Code inside a clone of the repo to retarget it:

> I'm adapting Instructor Bonus Builder for **\<my gym / use case\>**. My
> performance data lives in **\<MBO / Wix / GymMaster / CSV / my Postgres\>**.
>
> 1. Read `packages/engine/README.md` for the fixed model — **do not change the
>    deterministic math**, it's the trust core — and `packages/adapters/src/adapter.ts`
>    for the data interface.
> 2. Write `packages/adapters/src/adapter-<source>.ts` implementing
>    `BonusDataAdapter`, mapping my rows to `ClassRow` + `AttendanceRow` +
>    `returnedMemberIds`. Confirm member identity is a **stable id across
>    consecutive periods** (retention depends on it).
> 3. Set my defaults in `EngineParams`: pool **$\<amount\>/period**, weighting
>    **\<ret\>/\<cap\>**, pay **$\<rate\> + super \<rate\>** per unit.
> 4. Re-skin: replace `apps/web/src/styles/kula-theme.css` with my brand (start
>    from `_theme.example.css`). Don't edit components.
> 5. Run `npm test` (golden master must stay green), then `npm run dev`, and
>    hand-reconcile one real period against the table.
> 6. (Optional) Expose the phone surface: register a `compute_<x>_bonus` MCP tool
>    and a narrating `SKILL.md` so "How is \<person\> tracking?" works in Claude.

---

## Re-skinning (theme seam)

1. Copy `apps/web/src/styles/_theme.example.css` over `kula-theme.css`.
2. Set your palette in the **semantic aliases** (`--brand`, `--surface-*`,
   `--text-*`, `--success/--warning/--danger`).
3. Swap the `@import` fonts and `--font-display/--font-sans/--font-mono`.
4. Done — components only read tokens, so nothing else changes.

---

## Changing the use case

The engine travels; only the adapter, params, and theme move. Example — from
class instructors to **personal trainers**:

- **Population** becomes "members who trained with PT X this period."
- **Retention** stays business-level: is the member still active next period.
- **Capacity** becomes that modality's fill proxy (booked PT slots ÷ available
  slots), standardised against the **same per-slot baseline**.
- The fixed-pool pro-rata split is unchanged.

Other natural fits: **sales-rep commissions** (population = leads worked, "capacity"
= conversion vs slot baseline), **front-desk bonuses**, **studio-manager pools**.
In every case you write one adapter and set params — the math and its guarantees
(deterministic, slot-fair, reconciles to the pool) come for free.

---

## Guardrails (why v1 the first attempt failed, and how this avoids it)

- **Never reintroduce class-level scoring.** Scoring individual classes on many
  variables is exactly what produced numbers the owner couldn't trust. Studio
  level, two metrics.
- **Never let an LLM do the math.** The Claude/phone surface *calls* the engine
  and narrates the result — it never computes a bonus. Keep it that way.
- **Surface, don't hide, thin data.** Tiny denominators, missing next-period
  data, and zero-capacity classes are flagged, not silently averaged.
