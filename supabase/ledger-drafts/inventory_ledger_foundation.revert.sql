-- Reverts parts 0 and 1 of the inventory ledger (written_off + foundation). NOT a migration.
--
-- Restores the pre-ledger schema semantics: the same tables, columns and types, constraints,
-- indexes, policies, grants, function bodies, trigger definitions, enum labels and migration
-- history, as compared by the catalog fingerprint in scripts/verify-ledger.ts.
-- It cannot restore the physical state, and nothing should rely on it:
--   * public.item_status (and its array type) are rebuilt, so their OIDs change; reload the
--     PostgREST schema cache afterwards;
--   * public.items keeps the dropped-column slots and is rewritten by the type changes;
--   * the items_touch trigger and the restored constraints are new catalog rows (same
--     definitions, new OIDs); planner statistics are discarded.
--
-- Refuses to run once live ledger history exists: that history has no pre-ledger equivalent.
-- Row and TRUNCATE triggers do not fire on DROP, so the immutability guards do not block this.

-- 1. Preconditions. Every check reads values, not declared scales.
do $$
begin
  if exists (select 1 from public.items where status::text = 'written_off') then
    raise exception 'written_off items exist: no honest pre-ledger equivalent';
  end if;
  if exists (select 1 from public.inventory_events where not reconstructed)
     or exists (select 1 from private.mutation_requests) then
    raise exception 'live ledger history exists; reverting would discard it';
  end if;
  -- quantity returns to numeric(10, 2): at most 2 decimals and below 10^8.
  if exists (select 1 from public.items
              where initial_quantity <> round(initial_quantity, 2) or quantity <> round(quantity, 2)
                 or initial_quantity >= 100000000) then
    raise exception 'quantities that numeric(10, 2) cannot hold exactly';
  end if;
end $$;

-- 2. Objects that depend on the ledger tables.
drop view public.effective_events;

-- 3. Closed items get their quantity back. The ledger constraints (closed means 0) go first;
--    updated_at keeps its recorded value because items_touch is paused.
alter table public.items
  drop constraint items_status_quantity,
  drop constraint items_quantity_bounds;
alter table public.items disable trigger items_touch;
update public.items set quantity = initial_quantity where status <> 'active';
alter table public.items enable trigger items_touch;

-- 4. Ledger tables, guards and the private schema (RESTRICT: fails if anything else is in it).
drop table public.inventory_events;
drop table private.mutation_requests;
drop trigger items_no_truncate on public.items;
drop function private.ledger_reject(), private.ledger_actor_guard(),
  private.mutation_requests_check_link();
drop schema private;

-- 5. items columns and constraints as in 20261206000000_init.sql.
alter table public.items
  drop constraint items_unit_fkey,
  drop constraint items_id_household_key,
  drop column version_txid,
  drop column version,
  drop column initial_quantity;
alter table public.items alter column quantity type numeric(10, 2);
alter table public.items add constraint items_quantity_check check (quantity > 0);
alter table public.items drop constraint items_household_id_fkey;
alter table public.items add constraint items_household_id_fkey foreign key (household_id)
  references public.households (id) on delete cascade;

-- 6. Lookup table and types.
drop table public.units;
drop type public.inventory_event_reason, public.inventory_event_type, public.unit_dimension;

-- 7. item_status without 'written_off' (part 0 cannot be undone with ALTER TYPE).
alter table public.items alter column status drop default;
alter type public.item_status rename to item_status_ledger;
create type public.item_status as enum ('active', 'used', 'discarded');
alter table public.items alter column status type public.item_status using status::text::public.item_status;
alter table public.items alter column status set default 'active';
drop type public.item_status_ledger;

-- 8. touch_item and its trigger, byte-identical to 20261206000000_init.sql (UPDATE only).
create or replace function public.touch_item()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    new.status_changed_at := case when new.status = 'active' then null else now() end;
  end if;
  return new;
end;
$$;
drop trigger items_touch on public.items;
create trigger items_touch
before update on public.items
for each row execute function public.touch_item();

-- 9. Delete policy and the original privileges (arwdDxtm for authenticated and service_role).
create policy "members delete items" on public.items
  for delete to authenticated using (public.is_household_member(household_id));
grant all on public.items to authenticated, service_role;

-- 10. Migration history.
delete from supabase_migrations.schema_migrations
 where version in ('20261207120000', '20261207120100');
