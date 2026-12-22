-- Part 7, package 5: the calendar and the pause.

-- 1) Busy times from the pro's own calendar are replaced in one step: a failed read or a failed save keeps the old ones
--    (before, they were deleted first, so an error left the pro with no busy times at all). busy_synced_at is now the
--    last good read and busy_tried_at the last try, so the page can say "updated 12 min ago" or what went wrong. Up to
--    1,000 busy times (the next 30 days, touching ones joined by the site and long ones cut into pieces of 14 days at
--    most): a calendar with many short events is read whole, and a longer list is refused with the old busy times kept,
--    never cut short (the last days would look free; Codex Part 7 review 2). Not more: the API gives at most 1,000 rows,
--    so the pro's own week could not show them all (Codex Part 7 review 3).
alter table public.pro_private add column if not exists busy_tried_at timestamptz;

create or replace function public.replace_pro_busy(blocks jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); n int;
begin
  if me is null or not exists (select 1 from public.pros where id = me) then raise exception 'not allowed'; end if;
  if blocks is null or jsonb_typeof(blocks) <> 'array' or jsonb_array_length(blocks) > 1000 then raise exception 'bad busy times'; end if;
  -- every block is checked before anything changes: a bad one stops the whole save and the old blocks stay
  if exists (select 1 from jsonb_array_elements(blocks) b
             where (b->>'s') is null or (b->>'e') is null or (b->>'e')::timestamptz <= (b->>'s')::timestamptz
                or (b->>'e')::timestamptz - (b->>'s')::timestamptz > interval '14 days') then
    raise exception 'bad busy times';
  end if;
  delete from public.pro_busy where pro_id = me;
  insert into public.pro_busy (pro_id, starts_at, ends_at)
    select me, (b->>'s')::timestamptz, (b->>'e')::timestamptz from jsonb_array_elements(blocks) b;
  get diagnostics n = row_count;
  insert into public.pro_private (pro_id, busy_synced_at, busy_tried_at, busy_sync_error) values (me, now(), now(), null)
    on conflict (pro_id) do update set busy_synced_at = now(), busy_tried_at = now(), busy_sync_error = null;
  return n;
end;
$$;
revoke execute on function public.replace_pro_busy(jsonb) from public, anon;
grant execute on function public.replace_pro_busy(jsonb) to authenticated;

-- 2) A pause ends on a day after today: the pro takes jobs again on that day (a pause "until today" did nothing at all).
--    At most a year ahead; no date means until the pro turns jobs back on.
create or replace function public.set_accepting(take boolean, until date default null) returns void
language plpgsql security definer set search_path = public as $$
declare today date := (now() at time zone 'America/Los_Angeles')::date;
begin
  if auth.uid() is null then raise exception 'not allowed'; end if;
  if not coalesce(take, true) and until is not null and (until <= today or until > today + 366) then
    raise exception 'pause end date: pick a day after today and within a year';
  end if;
  update public.pros set accepting = coalesce(take, true),
    paused_until = case when coalesce(take, true) then null else until end
  where id = auth.uid();
end;
$$;
revoke all on function public.set_accepting(boolean, date) from public, anon;
grant execute on function public.set_accepting(boolean, date) to authenticated;
