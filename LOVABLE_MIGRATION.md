# Taking Instructor Bonus Builder into Lovable

Lovable builds the exact stack this app already uses — **Vite + React + TypeScript +
shadcn/ui + Tailwind + Supabase** — so the port is mostly *restructuring*, not
rewriting. The one rule that matters:

> **Preserve the engine verbatim.** `packages/engine` is the deterministic, tested
> trust core. Bring it across as code — never ask Lovable's AI to "build the bonus
> logic," or you reintroduce the v1 "numbers I can't trust" problem. Use Lovable's
> AI only for the shell, Supabase wiring, and auth.

Lovable is a single-app environment (no workspaces), so the three TS packages get
**flattened into one app** under `src/lib/`. The Go MCP tool stays where it is (it
belongs in kula-intelligence, not Lovable).

---

## 1. Target structure (flattened single app)

```
src/
  lib/
    engine/        ← packages/engine/src/*        (pure TS, zero deps — copy as-is)
    adapters/      ← packages/adapters/src/*       (rewrite engine import → @/lib/engine)
    mcp.ts         ← apps/web/src/lib/mcp.ts        (becomes an edge-function call, see §4)
    data.ts, store.ts, db.ts, demo.ts, format.ts, csvExport.ts
    supabase.ts    ← new: supabase-js client
  components/      ← apps/web/src/components/*       (AllocationTable, CompareView, StaffPanel)
  styles/          ← apps/web/src/styles/*           (kula-theme.css, app.css)
  App.tsx, main.tsx
supabase/
  functions/mcp-query/index.ts   ← new edge function (the MCP proxy, §4)
  migrations/*.sql               ← new tables (§3)
```

**Import rewrites** (the only code change to engine/adapters/components):
- `@bonus-builder/engine` → `@/lib/engine`
- `@bonus-builder/adapters` → `@/lib/adapters`
- adapters' internal `@bonus-builder/engine` → `../engine`

Everything else compiles unchanged. The vitest tests can come along under
`src/lib/engine/__tests__` and still run locally (`npx vitest`) to guard the math.

---

## 2. Getting the code in — two options

**Option A — GitHub sync (recommended; preserves the engine exactly).**
1. Create the flattened app in a new GitHub repo (see "ready-to-run" offer at the bottom).
2. In Lovable: **New project → Connect GitHub → import the repo** (or create the
   project, connect GitHub, then push our code to the repo Lovable creates).
3. Lovable now edits that repo. Drive the remaining steps (Supabase, auth) with
   Lovable prompts; the engine code is already in place and Lovable won't touch it
   unless asked.

**Option B — Paste-in.** Create a blank Lovable project, then paste each
`src/lib/engine/*.ts` file via the code editor and tell Lovable "these are the
fixed bonus engine — do not modify them." More manual; use only if GitHub sync
isn't available.

Recommendation: **A**. It keeps the engine byte-for-byte and lets you keep running
the tests in CI.

---

## 3. Supabase (this is what Lovable makes easy — finally wire the persistence)

Replace the local-first store (`localStorage` + IndexedDB) with Supabase tables.
The store interface barely changes; only the implementation behind it does.

Tables (Lovable can create these from a prompt, or apply the migration):

```sql
-- per-owner app config (one row; add user_id when auth lands)
create table app_settings (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid,                       -- null until magic-link auth (§5)
  pool          numeric not null default 5000,
  pool_mode     text not null default 'fixed_dollar',
  weight_retention_pct int not null default 70,
  levers        jsonb not null default '{}',
  pay_per_class numeric not null default 60,
  super_rate    numeric not null default 0.115,
  compare_months int not null default 4,
  location_id   text, location_name text, month text,
  mcp_endpoint  text,                       -- token is a SECRET, never stored here
  updated_at    timestamptz default now()
);

-- per-staff pay overrides + exclusions (org-shared)
create table staff_overrides (
  staff_id  text primary key,
  pay_rate  numeric,            -- null = use default
  excluded  boolean not null default false
);

-- cached MCP month snapshots (replaces IndexedDB)
create table month_snapshots (
  location_id text not null,
  month       text not null,
  fetched_at  timestamptz default now(),
  data        jsonb not null,
  primary key (location_id, month)
);
```

- `src/lib/store.ts` keeps the same function names (`loadSettings`, `getSnapshot`,
  `saveSnapshot`, rate/exclusion setters) but reads/writes Supabase via supabase-js.
- A snapshot is ~200–500 KB JSON — well within a `jsonb` row.
- RLS: leave permissive (single shared tenant) until auth; tighten in §5.

---

## 4. The MCP call → a Supabase Edge Function (token-safe, CORS-free)

Today the browser fetches the Kula MCP directly with the bearer token in the page —
fine for a local tool, **wrong for a hosted app** (token exposed, CORS-dependent).
In Lovable, move the call into an edge function:

```
supabase/functions/mcp-query/index.ts
```
- Reads `KULA_MCP_ENDPOINT` and `KULA_MCP_TOKEN` from **Supabase secrets**
  (Lovable: project → secrets).
- Accepts `{ sql }` (or higher-level `{ op: 'locations' | 'month', locationId, month }`),
  runs the same `execute_query` JSON-RPC call server-side (arg name **`sql`**,
  guarded views — see the integration notes below), returns rows.
- The browser calls this function; the token never leaves the server.

Then in the web app, swap the `ExecuteQuery` implementation only:
`createMcpExecuteQuery` (direct fetch) → `createEdgeExecuteQuery` (calls the
function). The adapter seam already injects `ExecuteQuery`, so **nothing in the
engine or adapters changes** — just which function is wired in `data.ts`.

**Carry these hard-won MCP facts into the edge function** (they cost us a debugging
session):
- The SQL arg is **`sql`**, not `query`.
- Event tables are read-guarded → query `bookings.class_session_guarded` /
  `bookings.attendance_guarded` (already in `sql.ts`). `people.location` is not guarded.
- Tool failures return HTTP 200 with `result.isError` + a text message — surface it.
- Rows arrive as a text content part `{rows, row_count, columns}`.

---

## 5. Auth — magic link (deferred; Lovable one-liner when ready)

When you want the gate: Lovable + Supabase Auth magic link is a single prompt
("add Supabase email magic-link auth and gate the app"). Then:
- Add `user_id` to `app_settings` and turn on RLS (`auth.uid() = user_id`).
- The MCP secret stays server-side in the edge function regardless.

Per the current direction this stays **off** until you ask for it.

---

## 6. Theming in Lovable

Keep `kula-theme.css` as the **single swappable token file** (it's plain CSS — fully
portable). Lovable's shadcn components read CSS variables in `src/index.css`; map the
Kula tokens onto shadcn's names there so any shadcn components Lovable adds match the
brand:

```css
:root {
  --background: 49 40% 98%;   /* sand-50  */
  --primary:   174 85% 30%;   /* lagoon-500 */
  --radius: 0.9rem;
  /* …rest mapped from kula-theme.css… */
}
```
Existing components use the Kula tokens directly and need no change.

---

## 7. The Lovable prompt (paste after the code is imported)

> This project is **Instructor Bonus Builder**. The bonus math in `src/lib/engine/*`
> is a **fixed, deterministic, tested engine — do not modify or regenerate it**, and
> don't move the bonus calculation anywhere else. Your job is the app shell and the
> Supabase layer.
>
> 1. Connect Supabase. Create tables `app_settings`, `staff_overrides`,
>    `month_snapshots` (schema in `LOVABLE_MIGRATION.md` §3).
> 2. Rewrite `src/lib/store.ts` to read/write those tables via supabase-js, keeping
>    the same exported function names and types.
> 3. Add an edge function `mcp-query` that proxies the Kula MCP `execute_query`
>    using secrets `KULA_MCP_ENDPOINT` and `KULA_MCP_TOKEN` (details in §4). Wire the
>    app's `ExecuteQuery` to call it instead of fetching the MCP directly.
> 4. Map the Kula theme tokens (`src/styles/kula-theme.css`) onto the shadcn CSS
>    variables in `src/index.css`. Don't restyle the existing components.
> 5. Do **not** add auth yet.
>
> Keep `npx vitest` green.

---

## 8. Verification in Lovable

1. App loads in **Demo** mode and shows the allocation (no Supabase needed).
2. Settings, rate overrides, and exclusions round-trip through Supabase (reload → persist).
3. **Live**: set the MCP secret, Load locations, pick Bondi Beach, load a month →
   real allocation; the snapshot lands in `month_snapshots` and the second load is cached.
4. Compare 3–6 months renders always/never + impact.
5. `npx vitest` still green — the engine is unchanged.

---

## Gotchas
- **Don't let Lovable "improve" the engine.** If it offers to refactor the bonus
  logic, decline — golden-master tests exist precisely to catch that.
- **Token never in the browser/table** — only in the edge-function secret.
- **One pool per studio** — keep the per-location model; "All locations" computes
  each separately (don't let a rebuild merge them into one pool).
- Keep the vitest suite in the repo so CI guards determinism after every Lovable edit.
```
