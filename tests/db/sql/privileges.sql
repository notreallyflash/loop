-- C3 privilege model, applied on top of ledger-model.sql for privileges.test.ts only.
-- Mirrors the approved matrix: authenticated gets USAGE, SELECT and a column-scoped INSERT;
-- RLS is enabled and forced; anon and service_role get nothing. Dropped with the run schemas.

create table __S__.members (
  household_id uuid not null,
  user_id      uuid not null,
  primary key (household_id, user_id)
);

-- Stands in for public.is_household_member().
create function __S__.is_member(h uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from __S__.members m where m.household_id = h and m.user_id = (select auth.uid()))
$$;
revoke execute on function __S__.is_member(uuid) from public;
grant usage on schema __S__ to authenticated;
grant execute on function __S__.is_member(uuid) to authenticated;

alter table __P__.mutation_requests alter column actor_id set default auth.uid();
alter table __P__.mutation_requests enable row level security;
alter table __P__.mutation_requests force row level security;

create policy requests_insert on __P__.mutation_requests for insert to authenticated
  with check (actor_id = (select auth.uid()) and __S__.is_member(household_id));
create policy requests_select on __P__.mutation_requests for select to authenticated
  using (actor_id = (select auth.uid()));

grant usage on schema __P__ to authenticated;
grant select on __P__.mutation_requests to authenticated;
grant insert (request_id, household_id, operation, fingerprint) on __P__.mutation_requests to authenticated;
