-- Inventory ledger, part 1 of 3: foundation.
-- Schema, historical backfill, immutability guards, item versioning, RLS and grants.
--
-- DRAFT. Not in supabase/migrations/ until the whole rollout is ready. NEVER deploy this part
-- on its own to the LOOP database: without part 2 (state-machine triggers) new items get no
-- genesis event and direct quantity/status writes drift from the ledger. Parts 1-3 and the
-- application switch ship together. See supabase/ledger-drafts/README.md and
-- docs/inventory-ledger-architecture.md.
--
-- This part grants no INSERT on the ledger tables. Only the backfill below writes ledger rows.
-- Error codes: LP001 (immutability) and LP024 (request link, checked at commit). The rest of
-- the catalogue is used from part 2 on.

-- ===================================================================== 0. preconditions
do $$
begin
  if not exists (select 1 from pg_enum
                  where enumtypid = 'public.item_status'::regtype and enumlabel = 'written_off') then
    raise exception 'apply 20261207120000_item_status_written_off first';
  end if;
  if exists (select 1 from pg_namespace where nspname = 'private') then
    raise exception 'schema "private" already exists; this migration creates it';
  end if;
  if exists (select 1 from public.items where status <> 'active' and status_changed_at is null) then
    raise exception 'closed items without status_changed_at cannot be backfilled honestly';
  end if;
  if exists (select 1 from public.items
              where added_at > now() or status_changed_at < added_at or status_changed_at > now()) then
    raise exception 'items with inconsistent added_at / status_changed_at';
  end if;
end $$;

-- ===================================================================== 1. private schema (C3)
-- Never added to the API schemas. USAGE for authenticated only: not anon, not service_role.
create schema private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- ===================================================================== 2. types
create type public.unit_dimension as enum ('count', 'mass', 'volume');
create type public.inventory_event_type as enum
  ('added', 'consumed', 'discarded', 'stock_adjusted', 'purchase_corrected', 'reversal');
create type public.inventory_event_reason as enum
  ('stock_count', 'entry_error', 'unit_changed', 'price_changed', 'other');

-- ===================================================================== 3. units
-- The 13 units the app offers. to_base converts within a dimension (g/kg, ml/L);
-- null = a container that converts only to itself.
create table public.units (
  code       text primary key check (code ~ '^[A-Za-z]{1,10}$'),
  dimension  public.unit_dimension not null,
  to_base    numeric(12, 6) check (to_base > 0),
  label_one  text not null check (char_length(label_one) between 1 and 20),
  label_many text not null check (char_length(label_many) between 1 and 20),
  sort_order int  not null,
  constraint units_measured_convert check (dimension = 'count' or to_base is not null)
);
insert into public.units (code, dimension, to_base, label_one, label_many, sort_order) values
  ('piece',  'count',  1,    'piece',  'pieces',  10),
  ('pack',   'count',  null, 'pack',   'packs',   20),
  ('bag',    'count',  null, 'bag',    'bags',    30),
  ('box',    'count',  null, 'box',    'boxes',   40),
  ('bottle', 'count',  null, 'bottle', 'bottles', 50),
  ('can',    'count',  null, 'can',    'cans',    60),
  ('jar',    'count',  null, 'jar',    'jars',    70),
  ('tub',    'count',  null, 'tub',    'tubs',    80),
  ('cup',    'count',  null, 'cup',    'cups',    90),
  ('g',      'mass',   1,    'g',      'g',      100),
  ('kg',     'mass',   1000, 'kg',     'kg',     110),
  ('ml',     'volume', 1,    'ml',     'ml',     120),
  ('L',      'volume', 1000, 'L',      'L',      130);

do $$
begin
  if exists (select 1 from public.items i
              where not exists (select 1 from public.units u where u.code = i.unit)) then
    raise exception 'items.unit values missing from units: %',
      (select string_agg(distinct i.unit, ', ') from public.items i
        where not exists (select 1 from public.units u where u.code = i.unit));
  end if;
end $$;

-- ===================================================================== 4. items: ledger-owned fields
alter table public.items drop constraint items_quantity_check;           -- closed batches hold 0
alter table public.items alter column quantity type numeric(12, 3);
alter table public.items
  add column initial_quantity numeric(12, 3),
  -- Optimistic-concurrency token (LP005). Set to 1 on INSERT and raised at most once per
  -- transaction (section 9), so a mutation's version_before is item_version_after - 1 (B5).
  add column version int not null default 1 check (version >= 1),
  add column version_txid xid8,                                           -- transaction of the last bump
  add constraint items_id_household_key unique (id, household_id),
  add constraint items_unit_fkey foreign key (unit) references public.units (code);
alter table public.items drop constraint items_household_id_fkey;
alter table public.items add constraint items_household_id_fkey foreign key (household_id)
  references public.households (id) on delete restrict;                  -- history is never cascaded away

-- ===================================================================== 5. request records (C1, C3, B5, B6)
create table private.mutation_requests (
  request_id         uuid primary key,                                    -- client idempotency key
  household_id       uuid not null references public.households (id) on delete restrict,
  operation          text not null check (operation in
                     ('add_item', 'edit_item', 'consume_item', 'discard_item', 'adjust_stock', 'undo_last_event')),
  fingerprint        jsonb not null check (jsonb_typeof(fingerprint) = 'object'),   -- O1 canonical form
  item_id            uuid not null,                                       -- add_item: client-supplied (B6)
  item_version_after int  not null check (item_version_after >= 1),       -- B5
  actor_id           uuid default auth.uid() references auth.users (id) on delete set null,   -- F5
  txid               xid8 not null default pg_current_xact_id(),          -- C1
  created_at         timestamptz not null default now(),
  constraint mutation_requests_household_key unique (request_id, household_id),
  -- B5: one request per item per transaction, so item_version_after - 1 is that request's
  -- version_before. Its index also serves lookups by item_id.
  constraint mutation_requests_item_txid_key unique (item_id, txid),
  -- Deferred: add_item claims its request before the item row exists (B6).
  constraint mutation_requests_item_fkey foreign key (item_id, household_id)
    references public.items (id, household_id) on delete restrict deferrable initially deferred
);
create index mutation_requests_household_idx on private.mutation_requests (household_id);
create index mutation_requests_actor_idx on private.mutation_requests (actor_id) where actor_id is not null;

-- ===================================================================== 6. inventory events
create table public.inventory_events (
  id                uuid primary key default gen_random_uuid(),
  household_id      uuid not null references public.households (id) on delete restrict,
  item_id           uuid not null,
  seq               int  not null check (seq >= 1),
  type              public.inventory_event_type not null,
  reason            public.inventory_event_reason,
  note              text check (char_length(note) <= 200),
  quantity_delta    numeric(12, 3) not null,
  initial_delta     numeric(12, 3) not null,
  value_kwd         numeric(10, 3),
  reverses_event_id uuid unique,                                          -- a target is reversed once
  request_id        uuid unique,                                          -- B1: nullable; at most one event per request
  occurred_at       timestamptz not null default now(),
  recorded_at       timestamptz not null default now(),
  actor_id          uuid references auth.users (id) on delete set null,
  reconstructed     boolean not null default false,
  -- State after this event: computed by the part-2 trigger; set by the backfill here (P1).
  remaining_after   numeric(12, 3) not null,
  initial_after     numeric(12, 3) not null check (initial_after > 0),
  unit_after        text not null references public.units (code),
  price_after       numeric(10, 3) check (price_after >= 0),
  status_after      public.item_status not null,
  allocated_after   numeric(10, 3),

  constraint inventory_events_item_fkey foreign key (item_id, household_id)
    references public.items (id, household_id) on delete restrict,
  constraint inventory_events_request_fkey foreign key (request_id, household_id)
    references private.mutation_requests (request_id, household_id) on delete restrict,
  constraint inventory_events_item_seq_key unique (item_id, seq),
  constraint inventory_events_id_item_key unique (id, item_id),

  constraint inventory_events_bounds check (remaining_after between 0 and initial_after),
  constraint inventory_events_status check ((status_after = 'active') = (remaining_after > 0)),
  constraint inventory_events_priced check ((price_after is null) = (allocated_after is null)),
  constraint inventory_events_time check (occurred_at <= recorded_at),
  constraint inventory_events_genesis check ((seq = 1) = (type = 'added')),
  constraint inventory_events_reversal check ((type = 'reversal') = (reverses_event_id is not null)),
  constraint inventory_events_backfill check (not (reconstructed and request_id is not null)),
  constraint inventory_events_type_rules check (case type
    when 'added'              then quantity_delta > 0 and initial_delta = quantity_delta
                                   and value_kwd is null and reason is null
    when 'consumed'           then quantity_delta < 0 and initial_delta = 0
                                   and coalesce(value_kwd, 0) >= 0 and reason is null
    when 'discarded'          then quantity_delta < 0 and initial_delta = 0
                                   and coalesce(value_kwd, 0) >= 0 and reason is null
    when 'stock_adjusted'     then quantity_delta <> 0 and initial_delta = 0
                                   and reason in ('stock_count', 'other')
    when 'purchase_corrected' then initial_delta = quantity_delta
                                   and reason in ('entry_error', 'unit_changed', 'price_changed', 'other')
    when 'reversal'           then reason is null
  end)
);
-- A reversal must target an event of the same item.
alter table public.inventory_events add constraint inventory_events_reversal_fkey
  foreign key (reverses_event_id, item_id) references public.inventory_events (id, item_id) on delete restrict;
create index inventory_events_household_time_idx on public.inventory_events (household_id, occurred_at);
create index inventory_events_actor_idx on public.inventory_events (actor_id) where actor_id is not null;

-- security_invoker: without it the view would bypass the events RLS.
create view public.effective_events with (security_invoker = true) as
  select e.* from public.inventory_events e
   where e.type not in ('added', 'reversal')
     and not exists (select 1 from public.inventory_events r where r.reverses_event_id = e.id);

-- ===================================================================== 7. historical backfill
-- Runs before any ledger trigger exists. Known facts: added_at, status_changed_at, quantity,
-- unit, price. Not invented: partial use, earlier toggles, edits, who closed an item.
-- Re-running adds 0 rows (NOT EXISTS guards; unique (item_id, seq) is the backstop).
-- @backfill-begin
insert into public.inventory_events
  (household_id, item_id, seq, type, quantity_delta, initial_delta, value_kwd, occurred_at, recorded_at,
   actor_id, reconstructed, remaining_after, initial_after, unit_after, price_after, status_after, allocated_after)
select i.household_id, i.id, 1, 'added', i.quantity, i.quantity, null, i.added_at, now(),
       i.created_by, true, i.quantity, i.quantity, i.unit, i.purchase_price, 'active',
       case when i.purchase_price is null then null else 0 end
  from public.items i
 where not exists (select 1 from public.inventory_events e where e.item_id = i.id);

insert into public.inventory_events
  (household_id, item_id, seq, type, quantity_delta, initial_delta, value_kwd, occurred_at, recorded_at,
   actor_id, reconstructed, remaining_after, initial_after, unit_after, price_after, status_after, allocated_after)
select i.household_id, i.id, 2,
       (case i.status when 'used' then 'consumed' else 'discarded' end)::public.inventory_event_type,
       -i.quantity, 0,
       i.purchase_price,                              -- value = P - 0 - round(P * 0 / I, 3) = P
       i.status_changed_at, now(), null, true,
       0, i.quantity, i.unit, i.purchase_price, i.status, i.purchase_price
  from public.items i
 where i.status in ('used', 'discarded')
   and not exists (select 1 from public.inventory_events e where e.item_id = i.id and e.seq = 2);
-- @backfill-end

-- updated_at and status_changed_at keep their recorded values: items_touch is paused.
alter table public.items disable trigger items_touch;
update public.items
   set initial_quantity = quantity,
       quantity = case when status = 'active' then quantity else 0 end,
       version  = case when status = 'active' then 1 else 2 end         -- one write per recorded event
 where initial_quantity is null;
alter table public.items enable trigger items_touch;

alter table public.items alter column initial_quantity set not null;
alter table public.items
  add constraint items_quantity_bounds
    check (initial_quantity > 0 and quantity >= 0 and quantity <= initial_quantity),     -- Q3
  add constraint items_status_quantity check ((status = 'active') = (quantity > 0));     -- S1

do $$                                                                     -- Q1, Q2, Q4, V1', V2, V3
declare v_bad int;
begin
  if (select count(*) from public.items) <> (select count(*) from public.inventory_events where seq = 1) then
    raise exception 'ledger backfill: not every item has exactly one genesis event';
  end if;
  select count(*) into v_bad
    from public.items i
    join lateral (select * from public.inventory_events e
                   where e.item_id = i.id order by e.seq desc limit 1) l on true
    join lateral (select sum(e.quantity_delta) as q, sum(e.initial_delta) as iq,
                         sum(e.value_kwd) filter (where e.type <> 'added') as v
                    from public.inventory_events e where e.item_id = i.id) s on true
   where s.q <> i.quantity
      or s.iq <> i.initial_quantity
      or (l.remaining_after, l.initial_after, l.unit_after, l.price_after, l.status_after)
         is distinct from (i.quantity, i.initial_quantity, i.unit, i.purchase_price, i.status)
      or coalesce(l.allocated_after, 0) <> coalesce(s.v, 0)
      or (i.purchase_price is not null
          and i.purchase_price - l.allocated_after
              <> round(i.purchase_price * i.quantity / i.initial_quantity, 3));
  if v_bad > 0 then
    raise exception 'ledger backfill: % items fail the ledger invariants', v_bad;
  end if;
end $$;

-- ===================================================================== 8. immutability (C2, O7: LP001)
create function private.ledger_reject() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception using errcode = 'LP001',
    message = format('%s on %I.%I rejected: ledger records are immutable', tg_op, tg_table_schema, tg_table_name);
end $$;

-- The one permitted UPDATE: actor_id non-null -> null with every other column unchanged, after
-- the referenced auth user is gone (F5: the FK's ON DELETE SET NULL, run as the table owner).
create function private.ledger_actor_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.actor_id is not null and new.actor_id is null
     and (to_jsonb(new) - 'actor_id') = (to_jsonb(old) - 'actor_id') then
    begin
      if not exists (select 1 from auth.users u where u.id = old.actor_id) then
        return new;
      end if;
    exception when insufficient_privilege then
      null;                                       -- O7: never surface 42501; fall through to LP001
    end;
  end if;
  raise exception using errcode = 'LP001',
    message = format('%s on %I.%I rejected: ledger records are immutable', tg_op, tg_table_schema, tg_table_name);
end $$;
revoke all on function private.ledger_reject(), private.ledger_actor_guard()
  from public, anon, authenticated, service_role;

create trigger inventory_events_immutable before update or delete on public.inventory_events
  for each row execute function private.ledger_actor_guard();
create trigger inventory_events_no_truncate before truncate on public.inventory_events
  for each statement execute function private.ledger_reject();
create trigger mutation_requests_immutable before update or delete on private.mutation_requests
  for each row execute function private.ledger_actor_guard();
create trigger mutation_requests_no_truncate before truncate on private.mutation_requests
  for each statement execute function private.ledger_reject();
create trigger items_no_truncate before truncate on public.items
  for each statement execute function private.ledger_reject();

-- ===================================================================== 9. item versioning (B5)
-- INSERT: version 1, stamped with this transaction, whatever the client sent. A later UPDATE in
-- the same transaction (add_item's genesis projection) therefore does not bump it.
-- UPDATE: +1 the first time a transaction writes the row, never again in that transaction
-- (a metadata edit plus a purchase-correction projection is one step). Compared with the
-- stored top-level transaction ID, not xmin, which holds a subtransaction ID inside savepoints
-- and EXCEPTION blocks (the C1 lesson). Clients cannot set either column.
-- INSERT keeps its original behaviour otherwise: updated_at and status_changed_at are not touched.
create or replace function public.touch_item()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.version := 1;
    new.version_txid := pg_current_xact_id();
    return new;
  end if;
  new.updated_at := now();
  new.version_txid := pg_current_xact_id();
  new.version := case when old.version_txid is distinct from new.version_txid
                      then old.version + 1 else old.version end;
  if new.status is distinct from old.status then
    new.status_changed_at := case when new.status = 'active' then null else now() end;
  end if;
  return new;
end;
$$;
drop trigger items_touch on public.items;
create trigger items_touch
before insert or update on public.items
for each row execute function public.touch_item();

-- LP024 at commit: the request's transaction must have written its item, and the item must end
-- at the version the request recorded. With the one-bump rule this makes
-- item_version_after - 1 the version the mutation started from (B5).
create function private.mutation_requests_check_link() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.items i
                  where i.id = new.item_id and i.household_id = new.household_id
                    and i.version = new.item_version_after
                    and i.version_txid = new.txid) then
    raise exception using errcode = 'LP024',
      message = 'request does not match the item version its transaction produced',
      detail = format('request %s, item %s, item_version_after %s', new.request_id, new.item_id,
                      new.item_version_after);
  end if;
  return null;
end $$;
revoke all on function private.mutation_requests_check_link()
  from public, anon, authenticated, service_role;
create constraint trigger mutation_requests_link
after insert on private.mutation_requests
deferrable initially deferred
for each row execute function private.mutation_requests_check_link();

-- ===================================================================== 10. RLS and grants
-- Supabase default privileges give anon, authenticated and service_role every privilege on new
-- public tables and views: revoke all first, then grant exactly.
alter table public.units enable row level security;
create policy "signed-in users read units" on public.units for select to authenticated using (true);
revoke all on public.units from anon, authenticated, service_role;
grant select on public.units to authenticated, service_role;

drop policy "members delete items" on public.items;                       -- history is never deleted
revoke all on public.items from anon, authenticated, service_role;        -- drops DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
grant select, insert, update on public.items to authenticated, service_role;

alter table public.inventory_events enable row level security;
create policy "members read the ledger" on public.inventory_events
  for select to authenticated using (public.is_household_member(household_id));
create policy "members append to the ledger" on public.inventory_events
  for insert to authenticated with check (public.is_household_member(household_id));
revoke all on public.inventory_events from anon, authenticated, service_role;
grant select on public.inventory_events to authenticated, service_role;   -- INSERT: part 2

revoke all on public.effective_events from anon, authenticated, service_role;
grant select on public.effective_events to authenticated, service_role;

alter table private.mutation_requests enable row level security;
alter table private.mutation_requests force row level security;
create policy "own requests: read" on private.mutation_requests
  for select to authenticated using (actor_id = (select auth.uid()));
create policy "own requests: record" on private.mutation_requests
  for insert to authenticated
  with check (actor_id = (select auth.uid()) and public.is_household_member(household_id));
revoke all on private.mutation_requests from public, anon, authenticated, service_role;
grant select on private.mutation_requests to authenticated;
-- Part 3: grant insert (request_id, household_id, operation, fingerprint, item_id, item_version_after)
--         on private.mutation_requests to authenticated;

comment on table public.inventory_events is
  'Append-only inventory ledger. See docs/inventory-ledger-architecture.md.';
comment on table private.mutation_requests is
  'Idempotency records: pointer-only, bound to their transaction (C1). Kept indefinitely (O4).';
comment on column public.items.version is
  'Optimistic-concurrency token: +1 per writing transaction (LP005).';
