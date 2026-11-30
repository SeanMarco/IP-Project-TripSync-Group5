-- TripSync trip-planning workflow (Nov 25, 2026)
-- Run this AFTER 20261125_audit_fixes.sql. Safe to run again. Nothing is dropped or deleted.
-- Adds: trip notes, accommodations, transport segments, activity costs and order,
-- payments linked to planned costs, and saved-item categories.

-- 0. Shared helper: keep updated_at current.

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- 1. Trips: notes and updated_at.

alter table public.trips add column if not exists notes text;
alter table public.trips add column if not exists updated_at timestamptz not null default now();
drop trigger if exists trips_updated_at on public.trips;
create trigger trips_updated_at before update on public.trips
  for each row execute function public.set_updated_at();

-- 2. Accommodations. Check-in is inclusive, check-out is exclusive:
--    June 10 -> June 12 covers the nights of June 10 and June 11.

create table if not exists public.accommodations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  trip_id uuid not null references public.trips(id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  kind text not null default 'hotel' check (kind in ('hotel', 'hostel', 'resort', 'apartment', 'airbnb', 'other')),
  address text,
  check_in date not null,
  check_out date not null,
  nights int generated always as (check_out - check_in) stored,
  price numeric(12,2) not null default 0 check (price >= 0),
  contact text,
  booking_ref text,
  notes text,
  latitude double precision,
  longitude double precision,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint accommodations_dates_check check (check_out > check_in)
);

create or replace function public.accommodations_before_write()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  t public.trips;
begin
  select * into t from public.trips where id = new.trip_id;
  if new.check_in < t.start_date or new.check_out > t.end_date + 1 then
    raise exception 'The stay has to fit inside the trip dates.' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.accommodations a
    where a.trip_id = new.trip_id and a.id <> new.id
      and daterange(a.check_in, a.check_out, '[)') && daterange(new.check_in, new.check_out, '[)')
  ) then
    raise exception 'This stay overlaps another stay on the same nights.' using errcode = '23P01';
  end if;
  return new;
end;
$$;

drop trigger if exists accommodations_before_write on public.accommodations;
create trigger accommodations_before_write before insert or update on public.accommodations
  for each row execute function public.accommodations_before_write();
drop trigger if exists accommodations_updated_at on public.accommodations;
create trigger accommodations_updated_at before update on public.accommodations
  for each row execute function public.set_updated_at();

create or replace function public.trips_keep_stays_inside()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if (new.start_date <> old.start_date or new.end_date <> old.end_date) and exists (
    select 1 from public.accommodations
    where trip_id = new.id and (check_in < new.start_date or check_out > new.end_date + 1)
  ) then
    raise exception 'Some stays would fall outside the new trip dates. Change those stays first.' using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists trips_keep_stays_inside on public.trips;
create trigger trips_keep_stays_inside before update on public.trips
  for each row execute function public.trips_keep_stays_inside();

-- 3. Itinerary activities: cost, order, address, notes, map point.

alter table public.itinerary_items add column if not exists position int not null default 0;
alter table public.itinerary_items add column if not exists estimated_cost numeric(12,2) not null default 0;
alter table public.itinerary_items add column if not exists address text;
alter table public.itinerary_items add column if not exists notes text;
alter table public.itinerary_items add column if not exists latitude double precision;
alter table public.itinerary_items add column if not exists longitude double precision;
alter table public.itinerary_items add column if not exists updated_at timestamptz not null default now();
alter table public.itinerary_items drop constraint if exists itinerary_items_cost_check;
alter table public.itinerary_items add constraint itinerary_items_cost_check check (estimated_cost >= 0) not valid;
drop trigger if exists itinerary_items_updated_at on public.itinerary_items;
create trigger itinerary_items_updated_at before update on public.itinerary_items
  for each row execute function public.set_updated_at();

-- 4. Transport segments: getting there, getting back and getting around.

create table if not exists public.transport_segments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  trip_id uuid not null references public.trips(id) on delete cascade,
  itinerary_item_id uuid references public.itinerary_items(id) on delete set null,
  scope text not null default 'local' check (scope in ('arrival', 'return', 'local')),
  mode text not null check (btrim(mode) <> ''),
  category text not null default 'Other transportation' check (category in (
    'Flights', 'Airport transfers', 'Public transportation', 'Taxi and ride-hailing', 'Car rental',
    'Fuel and tolls', 'Train and bus tickets', 'Ferry tickets', 'Other transportation')),
  origin text not null check (btrim(origin) <> ''),
  destination text not null check (btrim(destination) <> ''),
  origin_lat double precision,
  origin_lng double precision,
  dest_lat double precision,
  dest_lng double precision,
  provider text,
  line text,
  station text,
  route_number text,
  transfer_stations text,
  stops int check (stops >= 0),
  fare_info text,
  departs_at timestamp,
  arrives_at timestamp,
  duration_minutes int check (duration_minutes > 0),
  distance_km numeric(9,2) check (distance_km >= 0),
  estimated_cost numeric(12,2) not null default 0 check (estimated_cost >= 0),
  booking_ref text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint transport_segments_times_check check (arrives_at is null or departs_at is null or arrives_at >= departs_at)
);

create or replace function public.transport_before_write()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.itinerary_item_id is not null and not exists (
    select 1 from public.itinerary_items where id = new.itinerary_item_id and trip_id = new.trip_id
  ) then
    raise exception 'That activity belongs to a different trip.' using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists transport_before_write on public.transport_segments;
create trigger transport_before_write before insert or update on public.transport_segments
  for each row execute function public.transport_before_write();
drop trigger if exists transport_updated_at on public.transport_segments;
create trigger transport_updated_at before update on public.transport_segments
  for each row execute function public.set_updated_at();

-- 5. Expenses can be the actual payment for one planned cost (stay, activity or transport).
--    One payment per planned item, so editing a price never creates a second charge.

alter table public.expenses add column if not exists accommodation_id uuid references public.accommodations(id) on delete set null;
alter table public.expenses add column if not exists transport_id uuid references public.transport_segments(id) on delete set null;
alter table public.expenses add column if not exists itinerary_item_id uuid references public.itinerary_items(id) on delete set null;
alter table public.expenses add column if not exists updated_at timestamptz not null default now();

create unique index if not exists expenses_one_per_stay on public.expenses (accommodation_id) where accommodation_id is not null;
create unique index if not exists expenses_one_per_transport on public.expenses (transport_id) where transport_id is not null;
create unique index if not exists expenses_one_per_activity on public.expenses (itinerary_item_id) where itinerary_item_id is not null;

create or replace function public.expenses_before_write()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if num_nonnulls(new.accommodation_id, new.transport_id, new.itinerary_item_id) > 1 then
    raise exception 'A payment can only be for one planned cost.' using errcode = '23514';
  end if;
  if (new.accommodation_id is not null and not exists (select 1 from public.accommodations where id = new.accommodation_id and trip_id = new.trip_id))
    or (new.transport_id is not null and not exists (select 1 from public.transport_segments where id = new.transport_id and trip_id = new.trip_id))
    or (new.itinerary_item_id is not null and not exists (select 1 from public.itinerary_items where id = new.itinerary_item_id and trip_id = new.trip_id)) then
    raise exception 'That planned cost belongs to a different trip.' using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists expenses_before_write on public.expenses;
create trigger expenses_before_write before insert or update on public.expenses
  for each row execute function public.expenses_before_write();
drop trigger if exists expenses_updated_at on public.expenses;
create trigger expenses_updated_at before update on public.expenses
  for each row execute function public.set_updated_at();

-- 6. Saved items: category, address, notes, link. Travel ideas are saved items without a map point.

alter table public.saved_places add column if not exists category text;
alter table public.saved_places add column if not exists address text;
alter table public.saved_places add column if not exists notes text;
alter table public.saved_places add column if not exists source_url text;
alter table public.saved_places add column if not exists updated_at timestamptz not null default now();
update public.saved_places
set category = case when destination_id is not null or latitude is null then 'destination' else 'place' end
where category is null;
alter table public.saved_places alter column category set default 'place';
alter table public.saved_places alter column category set not null;
alter table public.saved_places drop constraint if exists saved_places_category_check;
alter table public.saved_places add constraint saved_places_category_check
  check (category in ('place', 'restaurant', 'attraction', 'hotel', 'destination', 'idea'));
drop trigger if exists saved_places_updated_at on public.saved_places;
create trigger saved_places_updated_at before update on public.saved_places
  for each row execute function public.set_updated_at();

-- 7. Row level security for the new tables. You only see your own rows,
--    and you can only attach them to your own (not deleted) trips.

alter table public.accommodations enable row level security;
alter table public.transport_segments enable row level security;

drop policy if exists "Own accommodations" on public.accommodations;
create policy "Own accommodations" on public.accommodations
  for all using (auth.uid() = user_id)
  with check (auth.uid() = user_id and public.owns_trip(trip_id));

drop policy if exists "Own transport" on public.transport_segments;
create policy "Own transport" on public.transport_segments
  for all using (auth.uid() = user_id)
  with check (auth.uid() = user_id and public.owns_trip(trip_id));

grant select, insert, update, delete on public.accommodations, public.transport_segments to authenticated;

-- 8. Indexes.

create index if not exists accommodations_trip_idx on public.accommodations (trip_id, check_in);
create index if not exists transport_trip_idx on public.transport_segments (trip_id, departs_at);
create index if not exists itinerary_items_trip_order_idx on public.itinerary_items (trip_id, item_date, position);
create index if not exists saved_places_category_idx on public.saved_places (user_id, category);
