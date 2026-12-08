# Inventory ledger — draft migrations

**Status: drafts. The inventory ledger is not implemented.** Nothing here has been applied to any
database. The authoritative design is `docs/inventory-ledger-architecture.md`.

## Files

| File                                             | Role                                                     |
| ------------------------------------------------ | -------------------------------------------------------- |
| `20261207120000_item_status_written_off.sql`     | Part 0: adds `written_off` to `item_status`              |
| `20261207120100_inventory_ledger_foundation.sql` | Part 1: schema, backfill, guards, versioning, LP024, RLS |
| `inventory_ledger_foundation.revert.sql`         | Manual rollback of parts 0 and 1. Not a migration        |
| `scripts/verify-ledger.ts` (repository root)     | Guarded runner: `status`, `dry-run`, `apply`, `revert`   |
| `tests/db/target.ts` (repository root)           | Target guard shared by the runner and `npm run test:db`  |

## Rollout

1. The ledger ships in four parts, released together with the application switch:
   - **Part 0:** the `written_off` enum value, committed in its own transaction. An added enum
     value cannot be used until it commits.
   - **Part 1:** the foundation.
   - **Part 2:** the state machine: `events_apply`, `events_project`, `items_genesis`,
     `items_match_ledger` (LP022) and the request binding (LP007). Not drafted yet.
   - **Part 3:** the RPCs and the application switch. Not drafted yet.
2. Part 1 must never reach the LOOP database without parts 2 and 3. Without part 2, new items
   get no genesis event, and direct quantity or status writes drift from the ledger.
3. These files stay **outside `supabase/migrations/`** until every part is ready, so
   `db:reset` and `migration up` can never apply them.
4. Verification runs only on `verify_loop` (port 55326) through `scripts/verify-ledger.ts`,
   with explicit authorisation for each mode that touches the database. The order is
   `dry-run`, review, `apply`, `revert` rehearsal, `apply`, `npm run test:db`.
5. Each target check runs before any connection opens. The URL must use loopback, port 55326
   and database `postgres`, with no query parameters or fragment; 55322 is refused by name.
   pg receives only the validated host, port, database, user and password, never the URL
   string. Docker must report `supabase_db_verify_loop` as the only container publishing 55326. Inside the connection: no auth users and exactly one household.

## Decisions B1–B7

| ID  | Decision                                                                                                                                                      | Where                                                                                   |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| B1  | `inventory_events.request_id` is nullable. Backfilled and genesis events may have none. An event that names a request must satisfy the C1 binding (LP007)     | Part 1: nullable unique column, `inventory_events_backfill` check. Part 2: the binding  |
| B2  | The `LP` catalogue is extended (below). LP001–LP008 are unchanged                                                                                             | Part 1 raises LP001 and LP024. Parts 2 and 3 raise the rest                             |
| B3  | RPC timestamps arrive as `text` and are checked for an explicit offset (LP008) before conversion                                                              | Part 3 signatures                                                                       |
| B4  | Undoing an event that is already reversed raises LP006. There is no `already_applied` outcome                                                                 | Parts 2 and 3                                                                           |
| B5  | `mutation_requests.item_version_after` is kept. `version_before = item_version_after − 1`, because `items.version` rises exactly once per writing transaction | Part 1: `touch_item`, `items_touch`, `unique (item_id, txid)`, `mutation_requests_link` |
| B6  | `add_item` takes a client-supplied item UUID, and the fingerprint includes it                                                                                 | Part 1: `item_id not null`, deferrable item FK. Part 3: the fingerprint                 |
| B7  | The deferred check compares the latest event snapshot with the item (quantity, initial quantity, unit, price, status). It never compares version with seq     | Part 2: `items_match_ledger`                                                            |

## B5 conditions

All of these are in part 1. Each is checked by the dry run.

1. **INSERT:** `items_touch` fires `before insert or update`. On INSERT, `touch_item` sets
   `version = 1` and `version_txid = pg_current_xact_id()`, whatever the client sent, and
   leaves the other columns as the original trigger did.
2. **UPDATE:** the version rises by one the first time a transaction writes the row, and never
   again in that transaction. The trigger compares the stored top-level transaction ID, not
   `xmin`, which holds a subtransaction ID inside savepoints and EXCEPTION blocks. The client
   cannot set `version` or `version_txid`.
3. **add_item:** INSERT stamps the transaction, so the genesis projection (an UPDATE in the
   same transaction) does not bump. A new item commits at version 1, with
   `item_version_after = 1`.
4. **One request per item per transaction:** `unique (item_id, txid)` on
   `private.mutation_requests`.
5. **LP024 at commit:** the deferred constraint trigger `mutation_requests_link` requires
   `items.version = item_version_after` and `items.version_txid = txid`. So the request's
   own transaction wrote the item, and with condition 2 the version before was
   `item_version_after − 1`.

The guarantee does not hold when `items_touch` is skipped:

- the owner disables it (only the backfill and the revert do);
- `session_replication_role = replica` (pg_dump restores);
- a restore into another cluster: transaction IDs restart there, so `version_txid` must be set
  to NULL afterwards. `mutation_requests.txid` has the same property.

## Error catalogue (custom SQLSTATE class `LP`)

Codes are stable once released: never renumbered or reused.

| Code  | Name                       | Raised when                                                                              | Part |
| ----- | -------------------------- | ---------------------------------------------------------------------------------------- | ---- |
| LP001 | `immutable_record`         | UPDATE, DELETE or TRUNCATE on events or requests, or TRUNCATE on items                   | 1    |
| LP002 | `idempotency_key_reused`   | A request ID is reused with a different operation or fingerprint                         | 3    |
| LP003 | `request_repeated`         | The same request ID is used twice in one transaction                                     | 3    |
| LP004 | `insufficient_quantity`    | An event would take the remaining quantity below zero                                    | 2    |
| LP005 | `version_conflict`         | `expected_version` differs from the item's current version                               | 3    |
| LP006 | `event_not_reversible`     | The target is not the latest effective event, is a reversal, or is already reversed (B4) | 2    |
| LP007 | `request_not_bound`        | An event names a request that was not created in this transaction (B1)                   | 2    |
| LP008 | `timestamp_without_offset` | A timestamp input has no explicit offset (B3)                                            | 3    |
| LP009 | `item_not_found`           | The item does not exist or is not visible to the caller                                  | 2, 3 |
| LP010 | `event_not_found`          | The undo target does not exist, is not visible, or belongs to another item               | 3    |
| LP011 | `item_not_active`          | A quantity or unit change on a closed batch (price-only corrections are allowed, F7)     | 2    |
| LP012 | `invalid_quantity`         | A quantity is ≤ 0, has the wrong sign for the event type, or is out of range             | 2, 3 |
| LP013 | `incompatible_units`       | Units of different dimensions, or a container unit converted to another unit             | 3    |
| LP014 | `precision_exceeded`       | A converted quantity needs more than 3 decimals (no silent rounding)                     | 3    |
| LP015 | `exceeds_initial_quantity` | A stock count is above the purchased quantity (fix it with a purchase correction)        | 2    |
| LP016 | `no_change`                | A stock count equals the current amount, or an edit changes nothing                      | 2, 3 |
| LP017 | `unit_locked`              | A unit change after any effective outflow or stock adjustment                            | 2    |
| LP018 | `invalid_occurred_at`      | `occurred_at` is in the future or before the genesis event                               | 2    |
| LP019 | `invalid_added_at`         | `added_at` is in the future or before 2000-01-01                                         | 2    |
| LP020 | `genesis_violation`        | A non-`added` event before genesis, or a second `added` event                            | 2    |
| LP021 | `nothing_to_undo`          | Undo when only the genesis event exists                                                  | 2    |
| LP022 | `ledger_mismatch`          | At commit, the item differs from its latest event snapshot (B7)                          | 2    |
| LP023 | `request_id_conflict`      | The request ID belongs to another user, so RLS hides it                                  | 3    |
| LP024 | `request_link_invalid`     | At commit, the request's item version or transaction does not match the item (B5)        | 1    |

## Privilege matrix after part 1

| Object                              | anon | authenticated                                          | service_role              |
| ----------------------------------- | ---- | ------------------------------------------------------ | ------------------------- |
| `public.items`                      | —    | SELECT, INSERT, UPDATE (RLS)                           | SELECT, INSERT, UPDATE    |
| `public.units`                      | —    | SELECT (RLS: every signed-in user)                     | SELECT                    |
| `public.inventory_events`           | —    | SELECT (RLS: members). INSERT comes in part 2          | SELECT                    |
| `public.effective_events`           | —    | SELECT (security_invoker)                              | SELECT                    |
| `private.mutation_requests`         | —    | SELECT (forced RLS: own rows). Column INSERT in part 3 | — (no USAGE on `private`) |
| schema `private`                    | —    | USAGE                                                  | —                         |
| `private` guard and check functions | —    | —                                                      | —                         |

The guard and check functions are `ledger_reject`, `ledger_actor_guard` and
`mutation_requests_check_link`. EXECUTE on them is revoked from PUBLIC, anon, authenticated
and service_role.

The owner (`postgres`, BYPASSRLS) keeps every privilege, but the LP001 triggers still stop it
from changing or truncating ledger records.

## Known limitations

- **Revert restores semantics, not physical state.** The enum and its array type get new
  OIDs (reload the PostgREST schema cache). Dropped-column slots stay in `items`, and the
  table is rewritten. The restored trigger and constraints are new catalog rows with the same
  definitions, and planner statistics are discarded. The runner's fingerprint compares
  definitions, privileges, owners and row contents, not OIDs or storage.
- **The revert refuses** when any `written_off` item, live event, request, or quantity that
  `numeric(10, 2)` cannot hold exactly exists.
- **Not fingerprinted:** side effects of Supabase event triggers in other schemas (such as
  `graphql`).
- **Not testable on `verify_loop`:** the actor guard's allow path (a deleted auth user) needs
  a real auth user. The model tests and the earlier deletion spike cover it.
- **Other public tables** still carry Supabase's default `arwdDxtm` grants. A separate
  hardening migration is recommended.
- **Environment:** `verify_loop` and LOOP both run `supabase/postgres:17.12.0.006`, which is
  PostgreSQL 17. These drafts rely on:
  - `ALTER TYPE … ADD VALUE` in a transaction block (PG ≥ 12);
  - `xid8` and `pg_current_xact_id()` (PG ≥ 13);
  - `security_invoker` views (PG ≥ 15);
  - the `MAINTAIN` privilege (PG ≥ 17).
- **Supabase CLI transaction behaviour (installed CLI 3.5.0; read from the bundled source,
  not from a run).** Each migration file is applied on its own:
  - the CLI sends `RESET ALL`, then every statement in the file plus the history insert as
    one extended-protocol batch closed by a single Sync;
  - PostgreSQL runs that batch as one implicit transaction, so each file commits or rolls
    back as a whole, and part 0's enum value is committed before part 1 starts.
  - **Exceptions:**
    - a file whose first line is `-- pg-delta: transaction=false` runs without a
      transaction;
    - a file that contains BEGIN, COMMIT, END, ABORT or a non-savepoint ROLLBACK runs one
      statement at a time;
    - `CREATE`/`DROP INDEX CONCURRENTLY`, `REINDEX … CONCURRENTLY`, `VACUUM`,
      `ALTER SYSTEM` and `CLUSTER` split the batch.
  - These drafts contain none of these.
  - Not verified: whether `db push` against a hosted project follows the same code path.
