-- LOOP initial schema
-- Single-user MVP, but every row is owned by a household so sharing can be
-- added later without a data migration. All access is enforced with RLS.

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.storage_location as enum ('fridge', 'freezer', 'pantry');

-- The three label types are kept distinct on purpose: they mean different
-- things on a package and must never be presented as interchangeable.
create type public.date_type as enum ('use_by', 'best_before', 'expiry');

create type public.item_status as enum ('active', 'used', 'discarded');

create type public.household_role as enum ('owner', 'member');

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.households (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 80),
  currency    char(3) not null default 'KWD',
  created_at  timestamptz not null default now()
);

create table public.household_members (
  household_id uuid not null references public.households (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  role         public.household_role not null default 'member',
  created_at   timestamptz not null default now(),
  primary key (household_id, user_id)
);
create index household_members_user_idx on public.household_members (user_id);

create table public.profiles (
  id                    uuid primary key references auth.users (id) on delete cascade,
  display_name          text check (char_length(display_name) <= 80),
  default_household_id  uuid references public.households (id) on delete set null,
  created_at            timestamptz not null default now()
);

-- household_id null = predefined (system) category, visible to everyone.
-- household_id set  = custom category for that household (future feature).
create table public.categories (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid references public.households (id) on delete cascade,
  slug          text not null check (slug ~ '^[a-z0-9_]+$'),
  name          text not null check (char_length(name) between 1 and 40),
  icon          text not null default 'package',
  sort_order    int  not null default 100,
  created_at    timestamptz not null default now(),
  unique nulls not distinct (household_id, slug)
);

create table public.items (
  id                 uuid primary key default gen_random_uuid(),
  household_id       uuid not null references public.households (id) on delete cascade,
  category_id        uuid references public.categories (id) on delete set null,
  name               text not null check (char_length(btrim(name)) between 1 and 120),
  quantity           numeric(10, 2) not null default 1 check (quantity > 0),
  unit               text not null default 'piece' check (char_length(unit) between 1 and 20),
  storage            public.storage_location not null,
  date_type          public.date_type,
  date               date,
  purchase_price     numeric(10, 3) check (purchase_price >= 0),
  notes              text check (char_length(notes) <= 500),
  status             public.item_status not null default 'active',
  status_changed_at  timestamptz,
  added_at           timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  created_by         uuid references auth.users (id) on delete set null default auth.uid(),
  -- A date is only meaningful together with its label type.
  constraint items_date_pair check ((date_type is null) = (date is null))
);
create index items_household_status_date_idx on public.items (household_id, status, date);

create table public.shopping_list_items (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households (id) on delete cascade,
  category_id   uuid references public.categories (id) on delete set null,
  name          text not null check (char_length(btrim(name)) between 1 and 120),
  quantity      numeric(10, 2) check (quantity > 0),
  unit          text check (char_length(unit) between 1 and 20),
  is_checked    boolean not null default false,
  created_at    timestamptz not null default now(),
  created_by    uuid references auth.users (id) on delete set null default auth.uid()
);
create index shopping_list_items_household_idx on public.shopping_list_items (household_id);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
-- SECURITY DEFINER so RLS policies can call it without recursing into the
-- household_members policy.
create function public.is_household_member(target_household uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.household_members m
    where m.household_id = target_household
      and m.user_id = (select auth.uid())
  );
$$;

create function public.touch_item()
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

create trigger items_touch
before update on public.items
for each row execute function public.touch_item();

-- Every new auth user gets a profile and a personal household they own.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := nullif(btrim(new.raw_user_meta_data ->> 'display_name'), '');
  v_household uuid;
begin
  insert into public.households (name)
  values (coalesce(v_name || '''s home', 'My home'))
  returning id into v_household;

  insert into public.household_members (household_id, user_id, role)
  values (v_household, new.id, 'owner');

  insert into public.profiles (id, display_name, default_household_id)
  values (new.id, v_name, v_household);

  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.households          enable row level security;
alter table public.household_members   enable row level security;
alter table public.profiles            enable row level security;
alter table public.categories          enable row level security;
alter table public.items               enable row level security;
alter table public.shopping_list_items enable row level security;

-- Nothing is readable anonymously.
revoke all on public.households, public.household_members, public.profiles,
  public.categories, public.items, public.shopping_list_items from anon;
grant select, insert, update, delete on public.items, public.shopping_list_items,
  public.categories to authenticated;
grant select, update on public.households, public.profiles to authenticated;
grant select on public.household_members to authenticated;
revoke execute on function public.is_household_member(uuid) from anon, public;
grant execute on function public.is_household_member(uuid) to authenticated;

-- households
create policy "members read their households" on public.households
  for select to authenticated using (public.is_household_member(id));
create policy "owners rename their households" on public.households
  for update to authenticated
  using (exists (select 1 from public.household_members m
                 where m.household_id = households.id and m.user_id = (select auth.uid()) and m.role = 'owner'))
  with check (true);

-- household_members (writes happen via security-definer functions only)
create policy "members see fellow members" on public.household_members
  for select to authenticated using (public.is_household_member(household_id));

-- profiles
create policy "users read own profile" on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy "users update own profile" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid())
              and (default_household_id is null or public.is_household_member(default_household_id)));

-- categories
create policy "read system and own categories" on public.categories
  for select to authenticated
  using (household_id is null or public.is_household_member(household_id));
create policy "manage own custom categories" on public.categories
  for all to authenticated
  using (household_id is not null and public.is_household_member(household_id))
  with check (household_id is not null and public.is_household_member(household_id));

-- items
create policy "members read items" on public.items
  for select to authenticated using (public.is_household_member(household_id));
create policy "members delete items" on public.items
  for delete to authenticated using (public.is_household_member(household_id));
create policy "members insert items" on public.items
  for insert to authenticated
  with check (
    public.is_household_member(household_id)
    and (category_id is null or exists (
      select 1 from public.categories c
      where c.id = category_id and (c.household_id is null or c.household_id = items.household_id)))
  );
create policy "members update items" on public.items
  for update to authenticated
  using (public.is_household_member(household_id))
  with check (
    public.is_household_member(household_id)
    and (category_id is null or exists (
      select 1 from public.categories c
      where c.id = category_id and (c.household_id is null or c.household_id = items.household_id)))
  );

-- shopping list
create policy "members manage shopping list" on public.shopping_list_items
  for all to authenticated
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));

-- ---------------------------------------------------------------------------
-- Reference data: predefined categories (names match the Figma copy)
-- ---------------------------------------------------------------------------
insert into public.categories (household_id, slug, name, icon, sort_order) values
  (null, 'vegetables', 'Vegetables', 'leaf',    10),
  (null, 'fruit',      'Fruit',      'leaf',    20),
  (null, 'dairy',      'Dairy',      'milk',    30),
  (null, 'meat',       'Meat',       'chicken', 40),
  (null, 'seafood',    'Seafood',    'package', 50),
  (null, 'bakery',     'Bakery',     'package', 60),
  (null, 'grains',     'Grains',     'rice',    70),
  (null, 'canned',     'Canned',     'package', 80),
  (null, 'frozen',     'Frozen',     'freezer', 90),
  (null, 'snacks',     'Snacks',     'package', 100),
  (null, 'drinks',     'Drinks',     'package', 110),
  (null, 'condiments', 'Condiments', 'package', 120),
  (null, 'other',      'Other',      'package', 999);
