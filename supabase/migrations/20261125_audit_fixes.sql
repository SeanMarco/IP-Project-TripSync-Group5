-- TripSync audit fixes (Nov 25, 2026)
-- Run this once in the Supabase SQL Editor AFTER schema.sql.
-- It is safe to run again. It does not delete any trips, plans, expenses or saved places.

-- 1. Trip status is now planning / ongoing / completed and follows the trip dates.
--    The old value (booked, saved, ...) is kept in legacy_status.

alter table public.trips add column if not exists legacy_status text;
update public.trips set legacy_status = status where legacy_status is null;

alter table public.trips drop constraint if exists trips_status_check;
update public.trips set status = case
  when end_date < current_date then 'completed'
  when start_date <= current_date then 'ongoing'
  else 'planning'
end;
alter table public.trips add constraint trips_status_check check (status in ('planning', 'ongoing', 'completed'));

-- 2. Trip rules checked by the database, not only the browser:
--    name and destination required, no new past start dates, no overlapping trips.

create or replace function public.trips_before_write()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.title := btrim(new.title);
  new.destination := btrim(new.destination);
  if new.title = '' or new.destination = '' then
    raise exception 'Trip name and destination are required.' using errcode = '23514';
  end if;

  if new.start_date < current_date - 1 and (tg_op = 'INSERT' or new.start_date <> old.start_date) then
    raise exception 'A trip can''t start in the past.' using errcode = '23514';
  end if;

  if new.deleted_at is null and (
    tg_op = 'INSERT'
    or new.start_date <> old.start_date
    or new.end_date <> old.end_date
    or old.deleted_at is not null
  ) then
    perform pg_advisory_xact_lock(hashtext(new.user_id::text));
    if exists (
      select 1 from public.trips t
      where t.user_id = new.user_id
        and t.id <> new.id
        and t.deleted_at is null
        and daterange(t.start_date, t.end_date, '[]') && daterange(new.start_date, new.end_date, '[]')
    ) then
      raise exception 'These dates overlap another one of your trips.' using errcode = '23P01';
    end if;
  end if;

  new.status := case
    when new.end_date < current_date then 'completed'
    when new.start_date <= current_date then 'ongoing'
    else 'planning'
  end;
  return new;
end;
$$;

drop trigger if exists trips_before_write on public.trips;
create trigger trips_before_write
  before insert or update on public.trips
  for each row execute function public.trips_before_write();

-- 3. Plans, checklist items and expenses can only be attached to your own (not deleted) trips.

create or replace function public.owns_trip(p_trip uuid)
returns boolean
language sql
stable
set search_path = public
as $$
  select exists (
    select 1 from public.trips
    where id = p_trip and user_id = auth.uid() and deleted_at is null
  );
$$;

drop policy if exists "Own itinerary items" on public.itinerary_items;
create policy "Own itinerary items" on public.itinerary_items
  for all using (auth.uid() = user_id)
  with check (auth.uid() = user_id and public.owns_trip(trip_id));

drop policy if exists "Own checklist items" on public.checklist_items;
create policy "Own checklist items" on public.checklist_items
  for all using (auth.uid() = user_id)
  with check (auth.uid() = user_id and public.owns_trip(trip_id));

drop policy if exists "Own expenses" on public.expenses;
create policy "Own expenses" on public.expenses
  for all using (auth.uid() = user_id)
  with check (auth.uid() = user_id and public.owns_trip(trip_id));

-- 4. Extra checks. NOT VALID means old rows are left alone and only new or edited rows are checked.

alter table public.itinerary_items drop constraint if exists itinerary_items_title_check;
alter table public.itinerary_items add constraint itinerary_items_title_check check (btrim(title) <> '') not valid;

alter table public.itinerary_items drop constraint if exists itinerary_items_time_order;
alter table public.itinerary_items add constraint itinerary_items_time_order
  check (end_time is null or (item_time is not null and end_time > item_time)) not valid;

alter table public.checklist_items drop constraint if exists checklist_items_title_check;
alter table public.checklist_items add constraint checklist_items_title_check check (btrim(title) <> '') not valid;

alter table public.expenses drop constraint if exists expenses_category_check;
alter table public.expenses add constraint expenses_category_check
  check (category is null or category in ('Food', 'Transport', 'Stay', 'Activities', 'Shopping', 'Other')) not valid;

alter table public.saved_places drop constraint if exists saved_places_name_check;
alter table public.saved_places add constraint saved_places_name_check check (btrim(name) <> '') not valid;

-- 5. No duplicate saved places. If you already have duplicates you get a notice instead,
--    remove the extra copies on the Saved page, then run this file again.

do $$
begin
  if exists (
    select 1 from public.saved_places
    group by user_id, lower(name), lower(coalesce(destination, ''))
    having count(*) > 1
  ) then
    raise notice 'saved_places has duplicates, so the unique index was not added yet.';
  else
    create unique index if not exists saved_places_unique
      on public.saved_places (user_id, lower(name), lower(coalesce(destination, '')));
  end if;
end;
$$;

-- 6. Indexes for the queries the pages run.

create index if not exists trips_user_start_idx on public.trips (user_id, start_date) where deleted_at is null;
create index if not exists itinerary_items_trip_day_idx on public.itinerary_items (trip_id, item_date, item_time);
create index if not exists expenses_trip_idx on public.expenses (trip_id, spent_on);
create index if not exists checklist_items_trip_idx on public.checklist_items (trip_id, created_at);
create index if not exists saved_places_user_idx on public.saved_places (user_id, created_at desc);
