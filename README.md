# Instructor Bonus Builder

**A working, open-source way to split a fixed bonus pool fairly across fitness/wellness
instructors — and a reference build showing how to do "AI-assisted operations" without
letting an AI make up the numbers.**

> Live demo: **https://instructor-bonus-builder.vercel.app** — opens on a built-in
> sample studio, no login or data needed. Change the pool, the month, the weighting,
> flip a lever, click **Why** on any instructor.

---

## What problem does this solve?

A studio owner wants to reward the instructors who actually grow the business, instead
of fielding ad-hoc pay-rise requests or paying everyone the same. But "who's a good
instructor?" is slippery, and earlier attempts failed for one reason: an AI was asked
to *judge* it and returned numbers nobody could trust or defend to staff.

This flips that. A **deterministic, auditable engine** does the math the same way every
time, on two simple, defensible metrics. AI is used only for the things AI is good at —
explaining the numbers in plain English and pulling extra context — never for deciding
who gets paid what.

The result is a number an owner can put in front of a teacher and **defend line by
line**.

---

## The model in one minute

*(The teacher-readable version, with a fully worked month: [`docs/HOW-IT-WORKS.md`](docs/HOW-IT-WORKS.md).)*

Each instructor is scored at **studio level** (never per-class — that's where trust
breaks down) on **two metrics**:

1. **Retention** — of the members who came to this instructor's classes this month, how
   many came back to *the studio* (any class) next month. Coming back to a *different*
   teacher still counts: you're rewarding "keeps members engaged", not poaching loyalty.
2. **Capacity** — by default **absolute fill**: how full their classes run against the
   room's own seats (attendance ÷ room capacity), so a teacher who owns a packed slot
   keeps scoring on it and tenure helps. An optional **vs slot history** mode (for
   high-rotation rosters) scores fill against that exact day-and-time's trailing
   6-month median instead — with an ownership warning where one teacher *is* the slot's
   history.

Both metrics are **ranked across the team** each month (this month's lowest = 0,
highest = 1 — a rate and a ratio won't share an axis otherwise) and blended
**60% retention / 40% capacity** by default.

The **pool** is a fixed dollar amount, or a % of instructor pay bounded by an optional
floor and a hard cap (default: on, at 10% of pay) — and its working (raw → floor → cap
→ final $) is shown before every allocation. The pool is then split **pro-rata by
distance above the bar** — the team's **median score** by default. At or below the bar
→ $0 (still shown, never diluting the pool). The split reconciles to the cent.

```
score = 0.60 × retention_rank + 0.40 × capacity_rank     (weights adjustable)
pool  = min( max(raw, floor if on), cap if on )           (working always displayed)
bonus = pool × (score − median) ÷ Σ(score − median)       across everyone above the bar
```

Guardrails are built in: teachers under **15 distinct members** (or under 3 classes)
are flagged and by default sit out the pool — small denominators are noise — and every
run **audits the room-capacity data** (blanket values / missing capacities stop the run
visibly). Every number is explained in the app's **Why** panel, and every run is stamped
with a hash so the same inputs + settings always reproduce the same result.

---

## What's in the app

Open the demo and you'll find:

- **The pot, worked out** — the pool resolution (raw → floor → cap → final $) and the
  bar render above every allocation, so a percentage never silently becomes a bill.
- **Allocation table** — instructor · classes · attendances · fill % · retention % ·
  score · **bonus $** (plus *cap. score* and *draw vs slot* columns in slot-history
  mode). Every column header has a **?** that pops up an explanation.
- **Why panel** — for each instructor, a plain-English justification ("Retention 87%:
  of 23 members, 20 returned… ranked across the team → blended score 0.958… finished
  0.180 above the team median and earns $2,821.23"), the audit numbers behind it, and
  a glossary.
- **Scenario controls** — studio preset, the **pool** ($ or % of pay with floor/cap),
  the **capacity mode** (absolute fill / vs slot history), the **bar** (team median or
  fixed), the **member floor**, any **month**, the **retention/capacity weighting**,
  and **levers** (each metric, the min-classes guard, the member floor) — the
  allocation recomputes live.
- **Data warnings that won't be missed** — a suspect room-capacity audit or an owned
  slot (one teacher *is* their slot's history) shows as a banner, not a footnote.
- **Compare months** — run 3–6 months side by side: who *always* earns, who *never*
  does, and each person's total/average/impact (bonus as a share of their pay).
- **Staff panel** — set a **per-instructor pay rate** (until rates live in your source)
  and **exclude** anyone who isn't a real instructor (rooms, resources, managers) so
  they can't earn a bonus or skew the baselines.
- **Live relationship analysis** *(when connected to real data)* — the Why panel pulls
  each instructor's member relationships (how many call them their main teacher, total
  reach, and a benchmarked relationship-strength band like "Average · stronger than 58%
  of teachers"). This is **context only — it never affects the bonus**.
- **CSV export** of any allocation.

---

## Quick start (demo data, no backend)

Requires Node 20+.

```bash
git clone https://github.com/kulaforbusiness/instructor-bonus-builder
cd instructor-bonus-builder
npm install
npm test                          # 71 tests: the engine's hand-checked + golden-master proofs
npm run dev -w @bonus-builder/web # opens the app on a built-in sample studio
```

The demo studio (five instructors across morning/evening/weekend slots) lets you explore
the whole tool offline. Nothing leaves your machine.

---

## Using your own data (Kula Intelligence MCP)

This build reads live data through the **Kula Intelligence** MCP connector — a control
plane that already normalises GymMaster / Mindbody / Wix etc. into one schema, so you
never call those systems directly. In the app:

1. Switch the data source to **Live (Kula)**.
2. **Get your endpoint + token from the Kula console.** In **kula-org-admin** open
   **Tokens → Mint a token → Connect a technical client** and create a token. Pick a scope
   (`operations` or `admin` is right for this app; both show names and contact details.
   Avoid `full`, which adds raw-record access and compliance export).
   The console shows the **token** and the exact **endpoint URL** to use — e.g.
   `https://mcp.kula.digital/mcp` (or your region's, such as `https://au-mcp.kula.digital/mcp`).
   Treat the token like a database password.
3. Paste both into the app and **Save & connect** (stored only in your browser) — it then
   collapses to a "Connected" chip with a *Configure* button.
4. It auto-loads your **locations**; **All locations** is the default (each studio is
   computed separately with its own pool), or pick one.
5. Pick a month and **Load**.

What the connector needs to provide (via its `execute_query` tool): delivered classes
with instructor + capacity + start time, attendance per member, and member return
history — i.e. the `bookings.class_session` / `bookings.attendance` / `people.*` tables.
The exact SQL is in [`packages/adapters/src/sql.ts`](packages/adapters/src/sql.ts) and
doubles as a data-readiness probe.

Don't have Kula? Use the **CSV adapter** instead (sessions + attendance + returned-members
CSVs) — see [`adapter-csv.ts`](packages/adapters/src/adapter-csv.ts).

---

## How it's built

A small monorepo (npm workspaces). The golden rule: **the engine is the only place the
math lives, and it's pure and deterministic.**

```
packages/engine     @bonus-builder/engine    Pure TypeScript, zero deps — the math + the model spec
packages/adapters   @bonus-builder/adapters  The data seam: Kula-MCP and CSV adapters (add your own)
apps/web            @bonus-builder/web        The web app (Vite + React, themeable)
services/mcp-tool   (Go, scaffold)           The "phone" surface: an MCP tool + skill that CALLS the engine
```

- **The engine never does I/O and never imports an adapter.** Surfaces fetch the data
  (via an adapter) and hand raw rows to the engine. That's why the same numbers appear
  on every surface.
- **Adapters are the seam for other gyms.** Implement one `BonusDataAdapter` (CSV, MBO,
  Wix, your own DB) and the identical engine runs — see [`RUNBOOK.md`](RUNBOOK.md).
- **The theme is one swappable file** ([`apps/web/src/styles/kula-theme.css`](apps/web/src/styles/kula-theme.css))
  mapped onto shadcn-style CSS variables, so you can re-skin without touching components.
- **The "phone" surface** (`services/mcp-tool`) is where an AI assistant answers "how is
  Alison tracking this month?" — by *calling* the deterministic engine and narrating the
  result, never by computing it. It's held to the engine's golden fixtures in CI so it
  can never disagree with the web app.

Full engine/model spec: [`packages/engine/README.md`](packages/engine/README.md).
Adapting it to another gym, backend, brand or use case: [`RUNBOOK.md`](RUNBOOK.md).

---

## Why you can trust the numbers

- The engine ships with a **hand-computed** test (reconcile every figure on paper) and a
  **golden-master snapshot** — any number that moves forces a conscious, reviewable diff.
- **No AI in the math path.** The allocation is pure arithmetic. AI only narrates and
  fetches context, both clearly labelled as such.
- Before going live, reconcile one real month by hand with the owner — that sign-off is
  the trust event.

---

## Deploying

It's a static build. Hosted on Vercel (config in [`vercel.json`](vercel.json):
`npm run build -w @bonus-builder/web` → `apps/web/dist`). Any static host works. The app
holds no secrets — the MCP token is entered by the user and kept in their browser.

---

## License

Apache-2.0. Built by [Kula Digital](https://kula.digital). Take it, learn from it, build
on it.
