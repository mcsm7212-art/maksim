-- Part 7, package 1: "Online now" shows a rougher area. The place a pro goes online with is rounded to a grid of 0.03°
-- (about 3 km, 2 miles) before it is saved, not 0.01° (about 1 km): a 1 km point near home comes close to the "precise
-- location" that California privacy rules guard (a circle of 1,850 feet). The browser rounds it the same way
-- (components/GoOnline.tsx) and now starts from a city; the phone's location is used only when the pro picks it.
-- Everything else in the two functions is as in 0041.

create or replace function public.set_online_spot(hours int, lat numeric default null, lng numeric default null, radius int default null, live boolean default false, area text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if lat is not null and (lat not between 17 and 72 or lng not between -180 and -60) then raise exception 'place out of range'; end if;
  update public.pros set
    online_until = case when hours > 0 then now() + make_interval(hours => least(hours, 12)) else null end,
    online_area = case when hours > 0 then coalesce(nullif(left(set_online_spot.area, 60), ''), pros.online_area, pros.area) else pros.online_area end,
    online_lat = case when hours > 0 then round(lat / 0.03) * 0.03 else null end,
    online_lng = case when hours > 0 then round(lng / 0.03) * 0.03 else null end,
    online_radius_mi = case when hours > 0 and lat is not null then least(greatest(coalesce(radius, 10), 1), 60) else null end,
    online_live = hours > 0 and lat is not null and coalesce(live, false)
  where id = auth.uid();
end;
$$;
grant execute on function public.set_online_spot(int, numeric, numeric, int, boolean, text) to authenticated;

-- While online with "update while I drive": move the approximate area (nothing else changes).
create or replace function public.move_online_spot(lat numeric, lng numeric, area text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if lat not between 17 and 72 or lng not between -180 and -60 then raise exception 'place out of range'; end if;
  update public.pros set online_lat = round(lat / 0.03) * 0.03, online_lng = round(lng / 0.03) * 0.03,
    online_area = coalesce(nullif(left(move_online_spot.area, 60), ''), pros.online_area)
  where id = auth.uid() and online_live and online_until > now();
end;
$$;
grant execute on function public.move_online_spot(numeric, numeric, text) to authenticated;

-- Places saved before this change (pros online right now) get the same rougher grid.
update public.pros set online_lat = round(online_lat / 0.03) * 0.03, online_lng = round(online_lng / 0.03) * 0.03
where online_lat is not null and (online_lat <> round(online_lat / 0.03) * 0.03 or online_lng <> round(online_lng / 0.03) * 0.03);
