-- Inventory-ledger verification model (NOT the production ledger).
--
-- A minimal model of the approved design, used only by the database tests in tests/db.
-- It is created in a fresh pair of schemas per test file (__S__ and __P__ are replaced by
-- the runner with names like loop_dbtest_<run>_s / _p) and dropped afterwards.
--
-- Covers: C1 (stored xid8 binding), C2 (actor guard), C4 (deferred re-read), P1 (snapshot
-- from the previous event), O1/O3 (canonical fingerprint), O2/O7 and the LP error codes.
--
-- Error codes (custom SQLSTATE class LP; see docs/inventory-ledger-architecture.md):
--   LP001 immutable record change rejected     LP002 idempotency key reused, different payload
--   LP003 request repeated in same transaction LP004 insufficient stock
--   LP005 stale expected version               LP006 event not reversible
--   LP007 event not bound to this transaction  LP008 timestamp without explicit offset

create function __S__.immutable() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception using errcode = 'LP001', message = format('immutable record: %s on %s rejected', tg_op, tg_table_name);
end $$;

-- ------------------------------------------------------------------ requests (C1, C2)
-- Stands in for auth.users so tests never create real accounts.
create table __S__.actors (id uuid primary key);

create table __P__.mutation_requests (
  request_id   uuid primary key,
  household_id uuid,
  operation    text not null,
  fingerprint  jsonb not null,
  actor_id     uuid references __S__.actors (id) on delete set null,
  txid         xid8 not null default pg_current_xact_id(),
  created_at   timestamptz not null default now()
);

create function __P__.requests_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.actor_id is not null and new.actor_id is null
     and (to_jsonb(new) - 'actor_id') = (to_jsonb(old) - 'actor_id') then
    begin
      if not exists (select 1 from __S__.actors a where a.id = old.actor_id) then return new; end if;
    exception when insufficient_privilege then null;   -- O7: never leak 42501; fall through to LP001
    end;
  end if;
  raise exception using errcode = 'LP001', message = format('immutable record: %s on %s rejected', tg_op, tg_table_name);
end $$;
revoke execute on function __P__.requests_guard() from public;

create trigger requests_immutable before update or delete on __P__.mutation_requests
  for each row execute function __P__.requests_guard();
create trigger requests_no_truncate before truncate on __P__.mutation_requests
  for each statement execute function __S__.immutable();

-- ------------------------------------------------------------------ items + ledger (P1, C4)
create table __S__.items (
  id      uuid primary key,
  label   text not null,
  qty     numeric(12, 3) not null default 0,
  version int not null default 0
);

create table __S__.events (
  id                bigint generated always as identity primary key,
  item_id           uuid not null references __S__.items (id),
  request_id        uuid not null unique references __P__.mutation_requests (request_id),
  seq               int not null,
  kind              text not null,
  delta             numeric(12, 3) not null,
  qty_after         numeric(12, 3) not null,
  reverses_event_id bigint unique references __S__.events (id),
  unique (item_id, seq)
);
create trigger events_immutable before update or delete on __S__.events
  for each row execute function __S__.immutable();
create trigger events_no_truncate before truncate on __S__.events
  for each statement execute function __S__.immutable();

create function __S__.events_apply() returns trigger language plpgsql as $$
declare prev __S__.events;
begin
  if not exists (select 1 from __P__.mutation_requests
                 where request_id = new.request_id and txid = pg_current_xact_id()) then
    raise exception using errcode = 'LP007', message = 'event not bound to a request of this transaction';
  end if;
  -- P1: the snapshot comes from the previous event, never from the mutable item row
  select * into prev from __S__.events where item_id = new.item_id order by seq desc limit 1;
  new.seq := coalesce(prev.seq, 0) + 1;
  new.qty_after := coalesce(prev.qty_after, 0) + new.delta;
  if new.qty_after < 0 then
    raise exception using errcode = 'LP004', message = format('insufficient stock: %s available', coalesce(prev.qty_after, 0));
  end if;
  return new;
end $$;

create function __S__.events_project() returns trigger language plpgsql as $$
begin
  update __S__.items set qty = new.qty_after, version = new.seq where id = new.item_id;
  return null;
end $$;

create function __S__.items_match_ledger() returns trigger language plpgsql as $$
declare cur __S__.items; last __S__.events;
begin
  select * into cur from __S__.items where id = new.id;                 -- C4: re-read, never NEW
  if not found then return null; end if;
  select * into last from __S__.events where item_id = cur.id order by seq desc limit 1;
  if (last.id is null and (cur.qty <> 0 or cur.version <> 0))
     or (last.id is not null and (cur.qty <> last.qty_after or cur.version <> last.seq)) then
    raise exception using errcode = '23514', message = format('item %s does not match its ledger', cur.id);
  end if;
  return null;
end $$;

create trigger events_apply before insert on __S__.events
  for each row execute function __S__.events_apply();
create trigger events_project after insert on __S__.events
  for each row execute function __S__.events_project();
create constraint trigger items_match_ledger after insert or update on __S__.items
  deferrable initially deferred for each row execute function __S__.items_match_ledger();

-- ------------------------------------------------------------------ canonical fingerprint (O1, O3)
-- O3: a timestamp must carry an explicit offset; it is normalised to a UTC epoch (trim_scale).
create function __S__.canonical_ts(p text) returns numeric language plpgsql immutable as $$
begin
  if p is null then return null; end if;
  if p !~ '(Z|z|[+-]\d{2}(:?\d{2})?)$' then
    raise exception using errcode = 'LP008', message = format('timestamp %s has no explicit offset', p);
  end if;
  return trim_scale(extract(epoch from p::timestamptz));
end $$;

-- O1: an absent optional field and a null one are the same (dropped) UNLESS the field is
-- clearable, where an explicit null means "remove the value". Numbers use trim_scale.
create function __S__.canonical(p jsonb, clearable text[] default '{}') returns jsonb
language sql immutable as $$
  select coalesce(jsonb_object_agg(k, case when jsonb_typeof(v) = 'number'
                                           then to_jsonb(trim_scale(v::text::numeric)) else v end), '{}'::jsonb)
  from jsonb_each(p) as e(k, v)
  where jsonb_typeof(v) <> 'null' or k = any (clearable)
$$;

-- ------------------------------------------------------------------ claim + operations
create function __S__.claim(p_id uuid, p_op text, p_fp jsonb) returns text language plpgsql as $$
declare v_new boolean; r __P__.mutation_requests;
begin
  perform pg_advisory_xact_lock(hashtextextended('mutation_request:' || p_id::text, 0));
  insert into __P__.mutation_requests (request_id, operation, fingerprint)
    values (p_id, p_op, p_fp) on conflict (request_id) do nothing returning true into v_new;
  if v_new then return 'fresh'; end if;
  select * into r from __P__.mutation_requests where request_id = p_id;
  if r.txid = pg_current_xact_id() then
    raise exception using errcode = 'LP003', message = format('request %s already used in this transaction', p_id);
  end if;
  if r.operation <> p_op or r.fingerprint <> p_fp then
    raise exception using errcode = 'LP002', message = format('request %s was used with a different payload', p_id);
  end if;
  return 'replay';
end $$;

create function __S__.add_item(p_request uuid, p_item uuid, p_label text, p_qty numeric) returns text
language plpgsql as $$
declare ev __S__.events;
begin
  if __S__.claim(p_request, 'add_item',
       __S__.canonical(jsonb_build_object('item', p_item, 'label', p_label, 'qty', p_qty))) = 'replay' then
    select * into ev from __S__.events where request_id = p_request;
    return 'replay:event=' || ev.id;
  end if;
  insert into __S__.items (id, label) values (p_item, p_label);
  insert into __S__.events (item_id, request_id, kind, delta) values (p_item, p_request, 'added', p_qty)
    returning * into ev;
  return 'applied:event=' || ev.id;
end $$;

create function __S__.consume(p_request uuid, p_item uuid, p_qty numeric, p_expected_version int default null)
returns text language plpgsql as $$
declare ev __S__.events; cur __S__.items;
begin
  if __S__.claim(p_request, 'consume',
       __S__.canonical(jsonb_build_object('item', p_item, 'qty', p_qty, 'expected_version', p_expected_version))) = 'replay' then
    select * into ev from __S__.events where request_id = p_request;
    return 'replay:event=' || ev.id;
  end if;
  select * into cur from __S__.items where id = p_item for update;     -- serialise per item
  if p_expected_version is not null and cur.version <> p_expected_version then
    raise exception using errcode = 'LP005', message = format('expected version %s, found %s', p_expected_version, cur.version);
  end if;
  insert into __S__.events (item_id, request_id, kind, delta) values (p_item, p_request, 'consumed', -p_qty)
    returning * into ev;
  return 'applied:event=' || ev.id;
end $$;

-- LIFO undo: only the latest effective (non-reversal, not yet reversed) event can be reversed.
create function __S__.reverse(p_request uuid, p_event bigint) returns text language plpgsql as $$
declare ev __S__.events; target __S__.events; latest __S__.events;
begin
  if __S__.claim(p_request, 'reverse', jsonb_build_object('event', p_event)) = 'replay' then
    select * into ev from __S__.events where request_id = p_request;
    return 'replay:event=' || ev.id;
  end if;
  select * into target from __S__.events where id = p_event;
  perform 1 from __S__.items where id = target.item_id for update;      -- serialise per item
  select * into latest from __S__.events e
   where e.item_id = target.item_id and e.kind <> 'reversal'
     and not exists (select 1 from __S__.events r where r.reverses_event_id = e.id)
   order by e.seq desc limit 1;
  if latest.id is distinct from p_event then
    raise exception using errcode = 'LP006', message = format('event %s is not the latest effective event', p_event);
  end if;
  insert into __S__.events (item_id, request_id, kind, delta, reverses_event_id)
    values (target.item_id, p_request, 'reversal', -target.delta, p_event) returning * into ev;
  return 'applied:event=' || ev.id;
end $$;
