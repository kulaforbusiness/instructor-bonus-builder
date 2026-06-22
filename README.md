# Instructor Bonus Builder

Reward the instructors who grow a studio. A fixed bonus pool is split fairly
across teachers on two metrics — **retention** and **slot-standardised
capacity** — with a deterministic, auditable engine that produces numbers an
owner can trust and defend to staff.

Open source (Apache-2.0). Built for GymMaster studios via the Kula Intelligence
connector, but backend-agnostic: implement one adapter and any gym can use it.

---

## The model (fixed) vs the levers (tunable)

**Two metrics, studio-level, never class-level:**

1. **Retention — business-level.** Of the members who attended ≥1 class with
   instructor X this month, the share who came back to **the studio** (any class)
   next month. Switching to another teacher still counts as retained.
2. **Capacity (fill).** Average `attended ÷ capacity` across X's classes.

Both are **standardised against a per-slot baseline** from the studio's own
history — *"how many bodies each teacher draws above the average for that exact
day and time"* ([the method](https://kula.digital/blog/gen-2-business-ep-01-teacher-resigned)).
A 6am instructor is judged against other 6am classes, not 6pm prime time.

A fixed pool is split **pro-rata by excess over baseline** and reconciles to the
cent (`Σ bonus == pool`). Default blend: retention 70 / capacity 30.

**Everything else is a runtime lever** — pool (changeable; fixed-$ or %-of-payroll),
weighting, and on/off switches for each metric, the per-slot standardisation, and
the above-baseline cut. The definitions above don't change; the knobs do. See
[`packages/engine/README.md`](packages/engine/README.md) for the full spec.

---

## Architecture

```
packages/engine     @core24/bonus-engine    PURE TS, zero deps — the math, the single source of truth
packages/adapters   @core24/bonus-adapters  the data seam: kula-mcp, csv (implement one for a new backend)
apps/web            @core24/bonus-web        the laptop surface: pool, month, weighting, levers, table, CSV
services/mcp-tool   (Phase 2)               the phone surface: a Kula MCP tool + skill that calls the engine
```

The engine never imports an adapter; surfaces wire a concrete adapter in. The web
app imports the TS engine directly (the math runs locally, no network hop). The
phone/Claude tool re-implements the same arithmetic and is held to the engine's
golden fixtures in CI, so the phone and the laptop can never disagree.

---

## Quick start

```bash
npm install
npm test                       # engine + adapters test suites
npm run dev --workspace @core24/bonus-web   # open the laptop app (built-in demo data)
```

The web app opens on a built-in demo studio — change the pool, month, weighting,
or flip any lever and the allocation recomputes live. Switch the data source to
**CSV** (upload sessions/attendance/returned) or **Live (Kula)** (MCP endpoint +
token + location id) for real data.

---

## Live data (Kula Intelligence)

The `kula-mcp` adapter runs three read-only queries through the MCP
`execute_query` tool against the unified schema (`bookings.class_session`,
`bookings.attendance`, `people.location/staff`). The queries are in
[`packages/adapters/src/sql.ts`](packages/adapters/src/sql.ts) and double as the
**Step-0 data-readiness probe**: run them for a real studio + month to confirm
rows exist, `member_id` is stable across consecutive months, `capacity` is
populated, and `location.timezone` is set, before trusting the output.

---

## Trust

The engine ships with a **hand-computed** test (reconcile the numbers on paper)
and a **golden-master snapshot** — any number that moves forces a conscious diff.
Validate against a real month by hand-reconciling 2–3 instructors with the owner
before going live; that sign-off is the trust event.

## Adapting it

See [`RUNBOOK.md`](RUNBOOK.md) — a copy-paste prompt and the three swap seams
(data adapter / theme / model params) to retarget this to another gym, another
backend, another brand, or another commission use case.
