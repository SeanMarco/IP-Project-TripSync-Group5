-- "Popular on TripSync": the places most travelers are planning trips to.
-- Returns only place names and how many people chose them, never who.
-- A place shows only once at least 2 different travelers have planned it.

create or replace function public.popular_destinations(max_rows int default 6)
returns table (destination text, country text, travelers bigint)
language sql
stable
security definer
set search_path = public
as $$
  select min(t.destination), min(t.country), count(distinct t.user_id)
  from public.trips t
  where t.deleted_at is null
  group by lower(trim(t.destination)), lower(trim(coalesce(t.country, '')))
  having count(distinct t.user_id) >= 2
  order by count(distinct t.user_id) desc, count(*) desc
  limit least(greatest(max_rows, 1), 20);
$$;

revoke all on function public.popular_destinations(int) from public, anon;
grant execute on function public.popular_destinations(int) to authenticated;