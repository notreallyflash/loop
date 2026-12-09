# Inventory ledger — architecture decision record

**Status:** design approved; verified in isolated PostgreSQL only. **The inventory ledger is not
implemented.** No ledger migration exists; the live schema is still
`supabase/migrations/20261206000000_init.sql`.

This is the single authoritative record. Every decision carries exactly one of these labels:

| Category     | Meaning                                                           |
| ------------ | ----------------------------------------------------------------- |
| **Approved** | agreed in the design reviews                                      |
| **Accepted** | corrections and decisions made after PostgreSQL verification      |
| **Applied**  | actually changed in a repository or environment (F1–F4, F8)       |
| **Open**     | unresolved; must be settled at the implementation checkpoint (§9) |

"Verified" below always means **isolated PostgreSQL verification** (a model of the design in
throw-away schemas of `verify_loop`), not an implementation and not an end-to-end test through
PostgREST and Auth.

## 1. Environment

| Stack         | Workdir                   | API   | DB    | Use                                       |
| ------------- | ------------------------- | ----- | ----- | ----------------------------------------- |
| LOOP          | `C:\Users\HP\LOOP`        | 55321 | 55322 | the app; never used for verification      |
| `verify_loop` | `C:\Users\HP\loop-verify` | 55325 | 55326 | isolated verification; baseline migration |

`verify_loop` holds no accounts and no LOOP data; LOOP backups are never restored into it. It
contains one empty household left by a deleted test account (see O6); it is kept on purpose.

## 2. Approved design

- **Model B.** `items` are stock batches; an append-only `inventory_events` ledger records every
  change. Used/discarded items stay as history and are never deleted.
- **Event types:** `added`, `consumed`, `discarded`, `stock_adjusted`, `purchase_corrected`,
  `reversal`. **Reasons:** `stock_count`, `entry_error`, `unit_changed`, `price_changed`, `other`.
  Purchase corrections and stock adjustments are separate event types.
- **Units:** a `units` lookup with dimension and `to_base`; containers have no conversion.
  Compatible units are converted in the RPC; incompatible units are rejected; no silent rounding.
- **Statuses:** adds `written_off`. **Undo** is LIFO only.
- **State machine in the database:** `events_apply` (BEFORE INSERT: seq, snapshot, value, status),
  `events_project` (AFTER INSERT: snapshot onto `items`), deferred constraint trigger
  `items_match_ledger`, immutability and no-truncate triggers, `items_normalise_insert`,
  `items_genesis`. Data-based triggers, no `loop.lifecycle` GUC.
- **RPCs (SECURITY INVOKER, thin):** `add_item`, `edit_item`, `consume_item`, `discard_item`,
  `adjust_stock`, `undo_last_event`.
- **Idempotency:** `private.mutation_requests` is pointer-only (no stored response); responses are
  rebuilt from the event snapshot by `private.request_response`; advisory lock on the request id.
  Metadata-only edits return
  `{request_id, operation, outcome, item_id, version_before, version_after, replayed}`.
- **Value:** `value = (P − A_before) − round(P × R / I, 3)`; removing a price is `−A_before`;
  invariants V1′–V4 and Q1–Q4 as reviewed.
- **Foreign keys:** RESTRICT, except `mutation_requests.actor_id` → `auth.users`
  `ON DELETE SET NULL` (F5).
- **Product follow-ups:** F6 separate "Price added later" line in Insights; F7 price-only
  corrections allowed on closed batches.

## 3. Accepted corrections

### C1 — Transaction binding uses a stored `xid8`, not `xmin`

`mutation_requests.txid xid8 NOT NULL DEFAULT pg_current_xact_id()`, compared with
`pg_current_xact_id()`. `xmin` holds the _subtransaction_ id when a row is inserted inside a
SAVEPOINT or a PL/pgSQL `EXCEPTION` block; `pg_current_xact_id()` is always the top-level id.

Claim, after `pg_advisory_xact_lock` on the request id and
`INSERT … ON CONFLICT (request_id) DO NOTHING RETURNING`:

| Situation                                                     | Outcome                     |
| ------------------------------------------------------------- | --------------------------- |
| Row inserted now                                              | `fresh` → perform mutation  |
| Row exists with `txid = pg_current_xact_id()`                 | error `LP003` (O2)          |
| Row exists from an earlier transaction, same fingerprint      | `replay` → rebuild response |
| Row exists from an earlier transaction, different fingerprint | error `LP002`               |

A request created in a subtransaction that is later rolled back is gone; a retry is `fresh`.
`events_apply` only accepts an event whose request has `txid = pg_current_xact_id()` (else
`LP007`).

### C2 — Actor nullification guard

The immutability trigger on `mutation_requests` allows exactly one UPDATE: `actor_id` changes
from non-NULL to NULL, every other column is unchanged, and the referenced `auth.users` row no
longer exists. Every other UPDATE, DELETE and TRUNCATE is rejected with `LP001`.
`pg_trigger_depth()` is not used: it would let any nested trigger clear the actor.

No SECURITY DEFINER helper is needed: PostgreSQL runs `ON DELETE SET NULL` as the owner of the
referencing table, and the trigger it fires inherits that identity. The guard is SECURITY INVOKER
with `SET search_path = ''`; EXECUTE is revoked from `public`, `anon`, `authenticated` and
`service_role`; the table owner keeps SELECT on `auth.users` (Supabase grants it to `postgres`).

### C3 — Private schema privileges (SECURITY INVOKER RPCs retained)

| Role               | `private` USAGE | `mutation_requests`                                                                | RLS                |
| ------------------ | --------------- | ---------------------------------------------------------------------------------- | ------------------ |
| `anon`             | no              | none                                                                               | n/a                |
| `authenticated`    | yes             | SELECT; INSERT only on `request_id, household_id, operation, fingerprint, item_id` | enabled and forced |
| `service_role`     | no              | none (its BYPASSRLS has nothing to act on)                                         | n/a                |
| owner (`postgres`) | owner           | all; immutability triggers still apply                                             | bypass (BYPASSRLS) |

- **Policies:** INSERT
  `WITH CHECK (actor_id = (select auth.uid()) AND public.is_household_member(household_id))`;
  SELECT `USING (actor_id = (select auth.uid()))`. No UPDATE, DELETE or TRUNCATE privileges.
- **Actor attribution:** `actor_id DEFAULT auth.uid()`; `actor_id`, `txid` and `created_at` are
  outside the INSERT column grant, so a client cannot supply them, not even its own id.
- **After the actor is deleted:** the row stays with `actor_id` NULL, visible only to the owner.
- **Exposure:** `private` is never added to `api.schemas`; PostgREST answers `PGRST106`.
- New functions get EXECUTE for `PUBLIC` by default: revoke it explicitly where not intended.

### C4 — Deferred consistency check re-reads current state

`items_match_ledger` (DEFERRABLE INITIALLY DEFERRED) re-reads the item and its latest event and
compares quantity and version; it never trusts `NEW`, because a trigger queued by the INSERT
carries the insert-time row. Items with no events must be in the genesis state.

## 4. Accepted decisions

- **P1 — Snapshot from the ledger.** `events_apply` builds the new snapshot from the previous
  effective event, never from the mutable item row; a direct write to an item is overwritten by
  the next event instead of being absorbed into the ledger.
- **P2 — Verification as repeatable database tests.** The SQL-level spike checks now live in
  `tests/db` (§8). The two spike checks that needed real services (Auth API deletion, PostgREST
  exposure) are not in the suite; they belong to the future integration tests (§9).
- **O1 — Fingerprint canonicalisation.** The fingerprint is a JSON object of the RPC's semantic
  inputs:
  - numbers via `trim_scale` (`1.50` → `1.5`, `2.000` → `2`);
  - `occurred_at` as in O3;
  - an absent optional field and a `null` one are the same and are omitted;
  - **clearable** fields (where `null` means "remove the value", e.g. a date in `edit_item`) keep
    an explicit `null`, distinct from absent ("unchanged"); each RPC declares its clearable fields;
  - key order is irrelevant (`jsonb` normalises it).
- **O2 — Same request twice in one transaction** raises `LP003`; the mutation is never executed
  twice.
- **O3 — `occurred_at`** must carry an explicit offset (`Z`, `+03:00`, `-0400`), otherwise `LP008`;
  it is normalised to a UTC epoch with `trim_scale` before fingerprinting.
- **O4 — Retention.** `mutation_requests` rows are kept indefinitely. No automatic pruning or
  deletion: they are part of the audit trail and events reference them. Retention is revisited
  only if an operational requirement justifies it; any future pruning would be a manual,
  reviewed job. Actor-less rows (after account deletion) follow the same rule.
- **O5 — Concurrency** verification is mandatory before a production migration is approved.
  Isolated verification is done (§7); authenticated PostgREST concurrency remains open (§9).
- **O6 — Account deletion (deferred).** Today, deleting an auth user cascades to `profiles` and
  `household_members` but leaves the household and its items behind. Account deletion will be
  implemented later as **one controlled server-side workflow** that decides what happens to a
  household whose last member leaves; never ad-hoc SQL. Nothing is implemented now, and the
  existing empty test household in `verify_loop` stays.
- **O7 — Stable error codes** (custom SQLSTATE class `LP`):

| Code    | Meaning                                                                    |
| ------- | -------------------------------------------------------------------------- |
| `LP001` | change to an immutable record rejected (requests, events)                  |
| `LP002` | idempotency key reused with a different payload                            |
| `LP003` | request repeated in the same transaction                                   |
| `LP004` | insufficient stock (event would take quantity below zero)                  |
| `LP005` | stale expected version                                                     |
| `LP006` | event not reversible (not the latest effective event, or already reversed) |
| `LP007` | event not bound to a request created in this transaction                   |
| `LP008` | timestamp without an explicit offset                                       |

The actor guard maps a privilege error from its own lookup to `LP001`, so a rejected change never
surfaces as `42501`.

## 5. F-items

| Item | Decision                                             | State                                         |
| ---- | ---------------------------------------------------- | --------------------------------------------- |
| F1   | verify the design in PostgreSQL before implementing  | **applied** — isolated verification only (§7) |
| F2   | remove `graphql_public` from the exposed API schemas | **applied** to LOOP and `verify_loop` (§6)    |
| F3   | `pg` and `@types/pg` as development dependencies     | **applied** (dev only; §8)                    |
| F4   | isolated verification database                       | **applied** (`verify_loop`)                   |
| F5   | `actor_id` `ON DELETE SET NULL`                      | approved; part of the future ledger migration |
| F6   | separate "Price added later" line in Insights        | approved; not implemented                     |
| F7   | price-only corrections allowed on closed batches     | approved; not implemented                     |
| F8   | separate checkpoint commit for the item lifecycle    | **applied** (`dce46a6`)                       |

## 6. F2 — `graphql_public` removed (applied)

`"schemas": ["public"]` in `supabase/config.jsonc` and in `verify_loop`'s config; both stacks
restarted with their own workdirs. LOOP data, migration history and Auth/REST health were
unchanged; `/graphql/v1` now answers `406 PGRST106`. The app does not use GraphQL. The next
`npm run db:types` may drop the empty `graphql_public` block from `src/types/database.ts`.

## 7. Verification evidence (isolated PostgreSQL 17.12, READ COMMITTED)

Apart from the baseline migration and the two rows marked "spike only", everything here ran
against a **verification model** of the design (`tests/db/sql`, or the earlier psql spikes) in
throw-away schemas of `verify_loop`, as the table owner or with `SET ROLE` plus JWT claims. None
of it exercises the production ledger, which does not exist yet.

| Area                                   | Evidence                                                                               |
| -------------------------------------- | -------------------------------------------------------------------------------------- |
| Baseline migration                     | applied to `verify_loop`; schema identical to LOOP                                     |
| Exploratory spikes (psql)              | 59 checks → C1 found; refinement 59 checks pass; rules 14 pass; concurrency 32 pass ×3 |
| Real Auth API deletion (spike only)    | request kept, `actor_id` NULL; guard ran as `postgres` while connected as auth admin   |
| PostgREST exposure (spike only)        | private schema → `PGRST106`                                                            |
| Repeatable suite `tests/db` (77 tests) | 69 model tests + 8 guard tests; all pass in every run; nothing left behind             |

Concurrency used genuinely separate sessions (one backend each). In pairs, session B was observed
blocked by session A (`pg_blocking_pids`) before A ended; in stress runs, all sessions were
released together from an advisory-lock gate.

| Scenario                                          | Winner     | Losers                           | Final state            |
| ------------------------------------------------- | ---------- | -------------------------------- | ---------------------- |
| Same key, same payload (2 and 6 sessions)         | 1 applied  | `replay` with the winner's event | one event              |
| Same key, different payload (2 and 6 sessions)    | 1 applied  | `LP002`                          | one event              |
| Two consumes that both fit                        | both apply | —                                | serialised, 5−2−2 = 1  |
| Consumes exceeding stock (2 sessions; 8 × 1 of 5) | 1 / 5      | `LP004`                          | never negative; 0 left |
| Reversal of one event (2 and 4 sessions)          | 1 applied  | `LP006`                          | exactly one reversal   |
| Same expected version (2 and 5 sessions)          | 1 applied  | `LP005`                          | one consume            |
| Holder rolls back while a same-key retry waits    | retry      | — (a later call → `replay`)      | one event              |

Afterwards: item quantity and version equal the latest event; no negative quantity; `seq`
contiguous; every snapshot equals previous + delta; at most one event per request; no event
reversed twice; every outcome in the documented set; deadlock counter unchanged.

## 8. Repeatable database tests (`tests/db`)

Two commands, two kinds of test:

- **`npm run test:guard`** (`vitest.guard.config.ts`) runs `target.test.ts` (36 offline tests of
  the target guard in `tests/db/target.ts`) and, from `tests/cleanup`, the offline tests of the
  run-scoped test cleanup, its Supabase adapter, run IDs and the sign-out guards, and from
  `tests/seed` the demo seed's safety rules and its Supabase adapter (429 in all). No global
  setup, no `.env` files loaded, no database and no credentials. CI runs it on pushes to `main` and on pull
  requests.
- **`npm run test:db`** (`vitest.db.config.ts`) is the live suite: all 105 tests in `tests/db`,
  the 36 guard tests included, against `verify_loop` only. It needs `VERIFY_LOOP_DB_URL` (in
  `.env.local`, or the environment; the config loads only `VERIFY_LOOP_*` variables from `.env`
  files) and is run locally on purpose, never in CI.

**All 69 tests outside `target.test.ts` test the isolated verification model in
`tests/db/sql`, not the production ledger.**

| File                  | Covers                                                                      |
| --------------------- | --------------------------------------------------------------------------- |
| `target.test.ts`      | the target guard (36 tests, offline): every refusal listed under Safety     |
| `rules.test.ts`       | O1, O2, O3, O7/C2, LP code table matches the model                          |
| `binding.test.ts`     | C1: normal, savepoint, EXCEPTION block, replay/LP002, LP007, retries        |
| `ledger.test.ts`      | C4, P1, LP004, event immutability, LIFO undo                                |
| `privileges.test.ts`  | C3 matrix with real roles and JWT claims; C2 under non-owner roles          |
| `concurrency.test.ts` | O5 scenarios S1–S12 with separate connections; invariants; deadlock counter |

Safety:

- **Target.** Every connection (global setup, and `connect()` in `harness.ts`) goes through
  `targetUrl()` in `tests/db/target.ts`, which refuses before anything connects:
  - an unset `VERIFY_LOOP_DB_URL`, or one that is not a `postgresql://` / `postgres://` URL;
  - any `?`, `#`, whitespace or control character in the raw text. pg would let query
    parameters such as `?host=` or `?port=` override the URL's own host and port, and the URL
    parser silently drops some of these characters, so even an empty `?` or `#` is refused;
  - a host other than `127.0.0.1`, `localhost` or `[::1]`; port 55322 (by name) or any port
    but 55326; a database other than `postgres`;
  - a missing user name or password (pg would otherwise take them from `PGUSER`/`PGPASSWORD`,
    the OS user name or a pgpass file), or a malformed percent-escape in either (the message
    names the field, never its value);
  - any environment variable whose name starts with `PG` or `NODE_PG_`, in any letter case. pg
    reads `PGOPTIONS`, `PGSSLMODE`, `PGPASSFILE` and others into the connection; the message
    names the variables, never their values. `NODE_PG_FORCE_NATIVE` is read when pg is first
    imported, so refusing it stops a client being created, not the driver switch itself.

  pg never receives the URL string. `connectionConfig()` hands it only host, port, database,
  user and password, copied when `targetUrl()` accepted the URL: a URL object that did not come
  from `targetUrl()` is refused, and later changes to an accepted one have no effect. It repeats
  the `PG`/`NODE_PG_` check, which holds only because every caller passes its result straight
  into `new pg.Client({ ...connectionConfig(url), … })` in the same expression; that is a
  documented caller contract, not enforced by the code. The URL and credentials are never
  printed (only `host:port/postgres`). Before the first query, Docker must report
  `supabase_db_verify_loop` as the only container publishing port 55326, and the database must
  have no auth users and at most one household.

- **Isolation.** Each test file creates its own `loop_dbtest_<random>_s/_p` schemas, marked with a
  comment, and drops them in `afterAll`; the drop refuses any schema without that pattern and
  marker. Marked schemas older than ten minutes (from an interrupted run) are removed at start.
- **Application schemas are only read.** The tests never call the Supabase CLI and never reset,
  seed or migrate. Global setup fingerprints everything outside the test schemas (schemas,
  relations, public columns, policies, functions, triggers, migration history, public row
  contents, auth user count) before the run; teardown fails the run if it changed or if any test
  schema is left.
- **Determinism.** Fixed UUIDs; ordering waits on PostgreSQL lock state, never on sleeps.

The model in `tests/db/sql` is deliberately minimal and differs from the design: `actors` stands
in for `auth.users`, `members`/`is_member` for `household_members`/`is_household_member`;
items carry only quantity and version (no units, value or status); the request table has no
`item_id`. When the ledger migration is written, these tests must be pointed at the real objects.

## 9. Open items (next implementation checkpoint)

- **Authenticated PostgREST concurrency** — repeat O5 through PostgREST as `authenticated` under
  RLS once the RPCs exist, including real Auth API account deletion.
- **HTTP mapping of `LP001`–`LP008`** through PostgREST, and the client-side messages.
- **Multi-item lock ordering** — any operation touching several items must lock them in a fixed
  order (e.g. by id); only single-item operations have been verified.
- **Lock and statement timeouts** — no `lock_timeout` / `statement_timeout` policy yet for the
  API roles; a stuck transaction would make waiting requests wait indefinitely.
- **Higher concurrency** — verified up to 8 concurrent sessions on one host only.
- Advisory-lock keys are 64-bit hashes of the request id; a collision only adds waiting, never a
  wrong result (noted, no action needed).
