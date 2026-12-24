-- "Invite a colleague to a job" (Part 12, package 3). A pro asks another pro to help: day and time, how long, town, what to
-- do and the pay, in the inviter's own words. The colleague answers "Yes" or "Can't make it"; after a "Yes" the job stands
-- in both calendars and its time is taken for both. The address (and the inviter's phone for the day) opens only then.
-- The law it follows (California Business and Professions Code): a person working without a contractor license may not
-- employ anyone to do or help with the job (7048 c 2), so only a pro with a license, or one who runs a licensed company,
-- can invite. Whom a contractor may bring for work that needs a license is said on the page (7053, 7118, 7157 d).

create table if not exists public.job_invites (
  id uuid primary key default gen_random_uuid(),
  from_id uuid not null references public.pros(id) on delete cascade,
  to_id uuid not null references public.pros(id) on delete cascade,
  starts_at timestamptz not null,
  hours smallint not null default 2 check (hours between 1 and 12),
  city text not null check (char_length(city) between 2 and 60),
  task text not null check (char_length(task) between 5 and 600),
  pay text not null check (char_length(pay) between 2 and 160),
  -- the inviter's own visit the help is for: the invite follows it (moved, cancelled), and its client sees who comes
  booking_id uuid references public.bookings(id) on delete set null,
  -- asked; yes; no; withdrawn (taken back before an answer); cancelled (called off after a "Yes", or its visit was cancelled)
  status text not null default 'asked' check (status in ('asked', 'yes', 'no', 'withdrawn', 'cancelled')),
  -- the visit moved after the invite was sent: an answer given before no longer counts
  moved boolean not null default false,
  answer_note text not null default '',
  answered_at timestamptz,
  closed_at timestamptz,
  -- who called it off; null: the visit was cancelled, or a profile was closed
  closed_by uuid,
  close_note text not null default '',
  created_at timestamptz not null default now(),
  check (from_id <> to_id)
);
create index if not exists job_invites_to_idx on public.job_invites (to_id, starts_at);
create index if not exists job_invites_from_idx on public.job_invites (from_id, starts_at);
create index if not exists job_invites_booking_idx on public.job_invites (booking_id) where booking_id is not null;
drop trigger if exists a_created_at on public.job_invites;
create trigger a_created_at before insert or update on public.job_invites for each row execute function public.keep_created_at();
alter table public.job_invites enable row level security;
-- The two of them read it; it is written only by the functions below.
create policy job_invites_read on public.job_invites for select using (auth.uid() in (from_id, to_id));
revoke all on public.job_invites from public, anon, authenticated;
grant select on public.job_invites to authenticated;
grant all on public.job_invites to service_role;

-- The address and the phone lie apart, and no one reads this table: invite_place() below says who sees them and when.
create table if not exists public.job_invite_place (
  invite_id uuid primary key references public.job_invites(id) on delete cascade,
  address text not null default '' check (char_length(address) <= 200),
  phone text not null default '' check (char_length(phone) <= 30)
);
alter table public.job_invite_place enable row level security;
revoke all on public.job_invite_place from public, anon, authenticated;
grant all on public.job_invite_place to service_role;

-- The inviter sees them always; the colleague after a "Yes", until 3 days after the job. For a visit booked on the site the
-- address is the visit's own (it may change), while the visit is still the inviter's.
create or replace function public.invite_place(i uuid) returns table (address text, phone text)
language sql stable security definer set search_path = public as $$
  select coalesce(case when b.pro_id = v.from_id and b.status <> 'cancelled' then b.address end, p.address), p.phone
    from public.job_invites v join public.job_invite_place p on p.invite_id = v.id left join public.bookings b on b.id = v.booking_id
   where v.id = i and (v.from_id = auth.uid()
      or (v.to_id = auth.uid() and v.status = 'yes' and v.starts_at + make_interval(hours => v.hours) > now() - interval '3 days'));
$$;
revoke all on function public.invite_place(uuid) from public, anon;
grant execute on function public.invite_place(uuid) to authenticated;

-- May this pro bring a helper: their own checked contractor license, or they run (owner, manager) a company with one. A
-- technician of a company does not: its office decides who comes to its jobs.
create or replace function public.may_hire(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.pros x where x.id = p and x.license_status = 'verified'
                   and regexp_replace(coalesce(x.license_no, ''), '\s', '', 'g') ~ '^[0-9]{5,8}$')
      or exists (select 1 from public.company_members m where m.profile_id = p and m.role in ('owner', 'manager') and public.company_license_ok(m.company_id));
$$;
revoke all on function public.may_hire(uuid) from public, anon;
grant execute on function public.may_hire(uuid) to authenticated;

-- 1. Invite, answer, call off ------------------------------------------------------------------------------------------

create or replace function public.invite_to_job(who uuid, starts timestamptz, hrs int, town text, task text, pay text,
                                                addr text default '', tel text default '', visit uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); b public.bookings; new_id uuid; bad text; w text;
begin
  if me is null or not public.is_verified_pro(me) then raise exception 'invite: only checked pros'; end if;
  if who is null or who = me or not exists (select 1 from public.pros where id = who and status = 'verified' and not is_demo) then
    raise exception 'invite: pick a checked pro';
  end if;
  if public.i_blocked(who) then raise exception 'blocked: you blocked this person'; end if;
  if public.blocked_between(me, who) or not public.pro_chat_allowed(me, who) then raise exception 'invite: not taking invites'; end if;
  if not public.may_hire(me) then
    raise exception '%', case when public.pro_license_no(me) is null then 'invite: license' else 'invite: ask the office' end;
  end if;
  town := btrim(regexp_replace(coalesce(town, ''), '\s+', ' ', 'g')); task := btrim(coalesce(task, '')); pay := btrim(regexp_replace(coalesce(pay, ''), '\s+', ' ', 'g'));
  addr := btrim(regexp_replace(coalesce(addr, ''), '\s+', ' ', 'g')); tel := btrim(coalesce(tel, ''));
  if char_length(town) not between 2 and 60 or char_length(task) not between 5 and 600 or char_length(pay) not between 2 and 160 then raise exception 'invite: fill in'; end if;
  if starts is null or hrs is null or hrs not between 1 and 12 then raise exception 'invite: pick a time'; end if;
  if starts <= now() then raise exception 'invite: pick a time ahead'; end if;
  if starts > now() + interval '180 days' then raise exception 'invite: too far ahead'; end if;
  if tel <> '' and (char_length(tel) > 30 or char_length(regexp_replace(tel, '\D', '', 'g')) not between 10 and 15) then raise exception 'invite: phone'; end if;
  -- the colleague reads these words before the answer: the client's address and phone have a field of their own
  foreach w in array array[town, task, pay] loop
    bad := public.open_text(w); if bad is not null then raise exception 'open text: %', bad; end if;
  end loop;
  if visit is not null then
    -- my own visit, already confirmed; the visits of a company are its office's to staff
    select * into b from public.bookings where id = visit and pro_id = me and company_id is null for share;
    if b.id is null or b.status not in ('confirmed', 'on_the_way', 'in_progress') or b.starts_at is null then raise exception 'invite: pick a confirmed visit'; end if;
    -- my personal visit goes under my own license: the one of a company I run does not cover it
    if public.job_license_no(me, b) is null then raise exception 'invite: license'; end if;
    -- the client blocked this colleague, or the other way round: they do not come to that home (why is not said)
    if public.blocked_between(b.client_id, who) then raise exception 'invite: not for this visit'; end if;
    -- the client hears who comes on the day of the visit: help for it is for that day
    if (starts at time zone 'America/Los_Angeles')::date <> (b.starts_at at time zone 'America/Los_Angeles')::date then raise exception 'invite: the day of the visit'; end if;
    addr := '';
  elsif char_length(addr) not between 5 and 200 then raise exception 'invite: address';
  end if;
  -- one at a time per inviter, so the limits hold
  perform pg_advisory_xact_lock(hashtextextended('nf_invite:' || me::text, 0));
  if exists (select 1 from public.job_invites v where v.from_id = me and v.to_id = who and v.status in ('asked', 'yes')
               and tstzrange(v.starts_at, v.starts_at + make_interval(hours => v.hours)) && tstzrange(starts, starts + make_interval(hours => hrs))) then
    raise exception 'invite: already asked';
  end if;
  if (select count(*) from public.job_invites v where v.from_id = me and v.created_at > now() - interval '1 day') >= 15 then raise exception 'invite limit: 15 per day'; end if;
  -- a working week for one colleague (one taken back or answered with "no" does not count: its day can be asked again)
  if (select count(*) from public.job_invites v where v.from_id = me and v.to_id = who and v.status in ('asked', 'yes') and v.created_at > now() - interval '1 day') >= 5 then raise exception 'invite limit: 5 per pro'; end if;
  insert into public.job_invites (from_id, to_id, starts_at, hours, city, task, pay, booking_id)
    values (me, who, starts, hrs, town, invite_to_job.task, invite_to_job.pay, b.id) returning id into new_id;
  insert into public.job_invite_place (invite_id, address, phone) values (new_id, addr, tel);
  perform public.notify(who, public.public_name(me) || ' invites you to a job on ' || public.pacific_stamp(starts) || '.', '/friends/job/' || new_id);
  return new_id;
end;
$$;

-- The colleague's answer. "seen" is the time they read on the page: a visit moved meanwhile is asked about again.
create or replace function public.answer_job_invite(i uuid, yes boolean, words text default '', seen timestamptz default null) returns void
language plpgsql security definer set search_path = public as $$
declare v public.job_invites; b public.bookings; me uuid := auth.uid();
begin
  -- the visit is held first, then the invite: a visit that is being moved takes them in this order too
  select * into b from public.bookings where id = (select x.booking_id from public.job_invites x where x.id = i and x.to_id = me) for share;
  select * into v from public.job_invites where id = i and to_id = me for update;
  if v.id is null then raise exception 'invite: not found'; end if;
  if v.status <> 'asked' then raise exception 'invite: already %', case when v.status in ('withdrawn', 'cancelled') then 'closed' else 'answered' end; end if;
  if seen is not null and seen <> v.starts_at then raise exception 'invite: changed'; end if;
  if v.starts_at <= now() then raise exception 'invite: too late'; end if;
  if yes and (not public.is_verified_pro(me) or not public.is_verified_pro(v.from_id)) then raise exception 'invite: only checked pros'; end if;
  -- the inviter's license ended meanwhile, or the visit is over (one that just moved may still wait for its pro's "Confirm")
  if yes and (not public.may_hire(v.from_id) or (v.booking_id is not null and (b.id is null or b.status in ('cancelled', 'done') or public.job_license_no(v.from_id, b) is null
      or public.blocked_between(b.client_id, me)))) then
    raise exception 'invite: no longer open';
  end if;
  update public.job_invites set status = case when yes then 'yes' else 'no' end, answer_note = left(btrim(coalesce(words, '')), 300), answered_at = now() where id = i;
  perform public.notify(v.from_id, public.public_name(me) || case when yes then ' will come to the job on ' else ' cannot come to the job on ' end
    || public.pacific_stamp(v.starts_at) || '.', '/friends/job/' || i);
  -- a second person comes to the client's home: the client hears who, before the day
  if yes and b.starts_at is not null then
    perform public.notify(b.client_id, public.public_name(v.from_id) || ' will bring a helper to your visit on ' || public.pacific_stamp(b.starts_at)
      || ': ' || public.public_name(me) || '.', '/orders/' || b.id);
  end if;
end;
$$;

-- Closes one open invite. An invite nobody said "Yes" to is taken back without a word; a promised job is always told about.
create or replace function public.close_invite(v public.job_invites, who uuid, words text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.job_invites set status = case when v.status = 'yes' then 'cancelled' when who = v.to_id then 'no' else 'withdrawn' end,
         closed_at = now(), closed_by = who, close_note = left(btrim(coalesce(words, '')), 300) where id = v.id;
  -- the note that still waits (after the quiet hours it would go out by email) speaks of a job that is not there any more
  delete from public.notifications where user_id in (v.to_id, v.from_id) and link = '/friends/job/' || v.id and read_at is null;
  if who is not distinct from v.to_id then
    perform public.notify(v.from_id, public.public_name(v.to_id) || ' cannot come to the job on ' || public.pacific_stamp(v.starts_at)
      || case when v.status = 'yes' then ' after all.' else '.' end, '/friends/job/' || v.id);
  elsif v.status = 'yes' then
    perform public.notify(v.to_id, public.public_name(v.from_id) || ' called off the job on ' || public.pacific_stamp(v.starts_at) || '.', '/friends/job/' || v.id);
  end if;
  -- the client of a visit was told that a second person comes: now they hear that this one does not
  if v.status = 'yes' and v.booking_id is not null and public.is_verified_pro(v.from_id) then
    perform public.notify(b.client_id, public.public_name(v.from_id) || ' will come to your visit on ' || public.pacific_stamp(b.starts_at) || ' without '
        || public.public_name(v.to_id) || '.', '/orders/' || b.id)
      from public.bookings b where b.id = v.booking_id and b.pro_id = v.from_id and b.starts_at > now() and b.status in ('confirmed', 'on_the_way', 'in_progress');
  end if;
end;
$$;

-- Take it back (the inviter, before an answer), call the job off (the inviter, after a "Yes"), "can't come after all" (the colleague).
create or replace function public.close_job_invite(i uuid, words text default '') returns void
language plpgsql security definer set search_path = public as $$
declare v public.job_invites; me uuid := auth.uid();
begin
  select * into v from public.job_invites where id = i and me in (from_id, to_id) for update;
  if v.id is null or (v.status = 'asked' and v.to_id = me) then raise exception 'invite: not found'; end if;
  if v.status not in ('asked', 'yes') then raise exception 'invite: already closed'; end if;
  if v.starts_at + make_interval(hours => v.hours) <= now() then raise exception 'invite: too late'; end if;
  perform public.close_invite(v, me, words);
end;
$$;
revoke all on function public.close_invite(public.job_invites, uuid, text) from public, anon, authenticated;
revoke all on function public.invite_to_job(uuid, timestamptz, int, text, text, text, text, text, uuid), public.answer_job_invite(uuid, boolean, text, timestamptz),
  public.close_job_invite(uuid, text) from public, anon;
grant execute on function public.invite_to_job(uuid, timestamptz, int, text, text, text, text, text, uuid), public.answer_job_invite(uuid, boolean, text, timestamptz),
  public.close_job_invite(uuid, text) to authenticated;

-- 2. The invite follows the visit, a block and a stopped profile -------------------------------------------------------

-- The visit moved: the help moves by as much and is asked about again, also when its own hours were over by then (the
-- visit did not take place). Cancelled, or given to another pro: the help is off. Done: an invite without an answer is
-- taken back, and the rest of the time is free again for both.
create or replace function public.invites_follow_visit() returns trigger
language plpgsql security definer set search_path = public as $$
declare v public.job_invites; t timestamptz;
begin
  for v in select * from public.job_invites where booking_id = new.id and status in ('asked', 'yes')
             and (starts_at + make_interval(hours => hours) > now() or new.starts_at is distinct from old.starts_at) order by id for update loop
    if new.status = 'cancelled' or new.pro_id is distinct from v.from_id or new.starts_at is null then
      perform public.close_invite(v, null, '');
    elsif new.status = 'done' then
      if v.status = 'asked' then perform public.close_invite(v, null, ''); else delete from public.pro_busy where invite_id = v.id; end if;
    elsif new.starts_at is distinct from old.starts_at and old.starts_at is not null then
      t := v.starts_at + (new.starts_at - old.starts_at);
      update public.job_invites set starts_at = t, status = 'asked', moved = true, answered_at = null, answer_note = '' where id = v.id;
      perform public.notify(v.to_id, public.public_name(v.from_id) || ' moved the job to ' || public.pacific_stamp(t) || '. Can you still come?', '/friends/job/' || v.id);
    end if;
  end loop;
  return null;
end;
$$;
revoke all on function public.invites_follow_visit() from public, anon, authenticated;
drop trigger if exists bookings_invites on public.bookings;
create trigger bookings_invites after update of status, starts_at, pro_id on public.bookings for each row
  when (old.status is distinct from new.status or old.starts_at is distinct from new.starts_at or old.pro_id is distinct from new.pro_id)
  execute function public.invites_follow_visit();

-- A block, or a profile that is no longer checked, ends the open invites. A job somebody counted on is told about in the
-- same words as always; that there is a block is not said. The client of a visit and the helper who was to come along
-- count too: the address closes at once, both pros and the client hear that this helper does not come.
create or replace function public.invites_end() returns trigger
language plpgsql security definer set search_path = public as $$
declare v public.job_invites; a uuid; z uuid;
begin
  if tg_table_name = 'user_blocks' then
    a := new.user_id; z := new.blocked_id;
    for v in select i.* from public.job_invites i join public.bookings b on b.id = i.booking_id
               where i.status in ('asked', 'yes') and i.starts_at + make_interval(hours => i.hours) > now()
                 and ((b.client_id = a and i.to_id = z) or (b.client_id = z and i.to_id = a)) order by i.id for update of i loop
      perform public.close_invite(v, case when v.to_id = a then a end, '');
      if v.to_id <> a then
        perform public.notify(v.from_id, public.public_name(v.to_id) || ' cannot come to the job on ' || public.pacific_stamp(v.starts_at)
          || case when v.status = 'yes' then ' after all.' else '.' end, '/friends/job/' || v.id);
      end if;
    end loop;
  else a := new.id;
  end if;
  for v in select * from public.job_invites where status in ('asked', 'yes') and starts_at + make_interval(hours => hours) > now()
             and ((from_id = a and (z is null or to_id = z)) or (to_id = a and (z is null or from_id = z))) order by id for update loop
    perform public.close_invite(v, a, '');
  end loop;
  return null;
end;
$$;
revoke all on function public.invites_end() from public, anon, authenticated;
drop trigger if exists user_blocks_invites on public.user_blocks;
create trigger user_blocks_invites after insert on public.user_blocks for each row execute function public.invites_end();
drop trigger if exists pros_invites_end on public.pros;
create trigger pros_invites_end after update of status on public.pros for each row
  when (old.status = 'verified' and new.status is distinct from 'verified') execute function public.invites_end();

-- Who comes along to a visit (after their "Yes"): for its client, its pro and the owner of the site.
create or replace function public.visit_helpers(visit uuid) returns table (pro_id uuid, starts_at timestamptz)
language sql stable security definer set search_path = public as $$
  select v.to_id, v.starts_at from public.job_invites v join public.bookings b on b.id = v.booking_id
   where b.id = visit and v.status = 'yes' and (auth.uid() in (b.client_id, b.pro_id) or public.is_admin()) order by v.starts_at, v.id;
$$;
revoke all on function public.visit_helpers(uuid) from public, anon;
grant execute on function public.visit_helpers(uuid) to authenticated;

-- 3. Both calendars ----------------------------------------------------------------------------------------------------

-- The taken time of a promised job lies with the busy times of the pro's own calendar, so every place that asks "is this
-- pro free" knows it: the booking calendar, the lists, the office's board. The pro's calendar sync and "remove the link"
-- leave these rows alone. Which invite a row belongs to is nobody's business: two pros with the same one work together.
alter table public.pro_busy add column if not exists invite_id uuid references public.job_invites(id) on delete cascade;
alter table public.pro_busy add column if not exists from_invite boolean generated always as (invite_id is not null) stored;
create index if not exists pro_busy_invite_idx on public.pro_busy (invite_id) where invite_id is not null;
revoke select on public.pro_busy from anon, authenticated;
grant select (id, pro_id, starts_at, ends_at, from_invite) on public.pro_busy to authenticated;
-- The rows themselves are for the pro and for the office of their company: anyone else would see from the equal hours who
-- works with whom. The public calendars ask pro_busy_ranges(), which gives one pro's taken times and nothing more.
drop policy if exists pro_busy_read on public.pro_busy;
create policy pro_busy_read on public.pro_busy for select using (pro_id = auth.uid()
  or exists (select 1 from public.company_members m where m.profile_id = pro_busy.pro_id and public.is_company_staff(m.company_id)));
drop policy if exists pro_busy_write on public.pro_busy;
create policy pro_busy_write on public.pro_busy for all using (pro_id = auth.uid() and invite_id is null) with check (pro_id = auth.uid() and invite_id is null);

create or replace function public.invite_takes_time() returns trigger
language plpgsql security definer set search_path = public as $$
declare whole tstzrange := tstzrange(new.starts_at, new.starts_at + make_interval(hours => new.hours)); visit timestamptz;
begin
  delete from public.pro_busy where invite_id = new.id;
  if new.status = 'yes' then
    insert into public.pro_busy (pro_id, starts_at, ends_at, invite_id) values (new.to_id, lower(whole), upper(whole), new.id);
    -- the inviter's own visit on the site takes its two hours already: the rest of the agreed time is added
    if new.booking_id is not null then select b.starts_at into visit from public.bookings b where b.id = new.booking_id; end if;
    insert into public.pro_busy (pro_id, starts_at, ends_at, invite_id)
      select new.from_id, lower(r), upper(r), new.id
        from unnest(tstzmultirange(whole) - case when visit is null then '{}'::tstzmultirange else tstzmultirange(public.visit_range(visit)) end) r;
  end if;
  return null;
end;
$$;
revoke all on function public.invite_takes_time() from public, anon, authenticated;
drop trigger if exists job_invites_time on public.job_invites;
create trigger job_invites_time after insert or update of status, starts_at, hours on public.job_invites for each row execute function public.invite_takes_time();

create or replace function public.replace_pro_busy(blocks jsonb) returns integer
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
  -- the times of jobs promised to colleagues stay (0097)
  delete from public.pro_busy where pro_id = me and invite_id is null;
  insert into public.pro_busy (pro_id, starts_at, ends_at)
    select me, (b->>'s')::timestamptz, (b->>'e')::timestamptz from jsonb_array_elements(blocks) b;
  get diagnostics n = row_count;
  insert into public.pro_private (pro_id, busy_synced_at, busy_tried_at, busy_sync_error) values (me, now(), now(), null)
    on conflict (pro_id) do update set busy_synced_at = now(), busy_tried_at = now(), busy_sync_error = null;
  return n;
end;
$$;

-- The calendar on the pro's phone: the visits as before, and the jobs promised to a colleague (kind "help") or that a
-- colleague promised to come to (kind "host"; a visit booked on the site is in the list already).
drop function if exists public.calendar_feed(text);
create function public.calendar_feed(token text)
returns table (id uuid, starts_at timestamptz, status text, service_id text, address text, notes text, client_name text, updated timestamptz, hours int, kind text)
language sql stable security definer set search_path = public as $$
  -- a visit is two hours long; with a helper, as long as the two agreed
  select b.id, b.starts_at, b.status, b.service_id, b.address, b.notes, p.full_name, b.created_at,
         greatest(2, (select ceil(extract(epoch from max(v.starts_at + make_interval(hours => v.hours)) - b.starts_at) / 3600)::int
                        from public.job_invites v where v.booking_id = b.id and v.from_id = b.pro_id and v.status = 'yes')), 'visit'
  from public.pro_private pp
  join public.bookings b on b.pro_id = pp.pro_id
  left join public.profiles p on p.id = b.client_id
  where pp.calendar_token = token and char_length(token) >= 24
    and b.starts_at is not null and b.starts_at > now() - interval '30 days'
    and b.status in ('requested', 'confirmed', 'on_the_way', 'in_progress', 'done')
  union all
  select v.id, v.starts_at, 'confirmed', null,
         case when v.from_id = pp.pro_id or v.starts_at + make_interval(hours => v.hours) > now() - interval '3 days'
              then coalesce(case when b.pro_id = v.from_id and b.status <> 'cancelled' then b.address end, l.address) end,
         v.task || E'\n' || v.pay, public.public_name(case when v.to_id = pp.pro_id then v.from_id else v.to_id end), v.created_at,
         v.hours::int, case when v.to_id = pp.pro_id then 'help' else 'host' end
  from public.pro_private pp
  join public.job_invites v on pp.pro_id = v.to_id or (pp.pro_id = v.from_id and v.booking_id is null)
  join public.job_invite_place l on l.invite_id = v.id
  left join public.bookings b on b.id = v.booking_id
  where pp.calendar_token = token and char_length(token) >= 24 and v.status = 'yes' and v.starts_at > now() - interval '30 days';
$$;
revoke all on function public.calendar_feed(text) from public;
grant execute on function public.calendar_feed(text) to anon, authenticated, service_role;

-- 4. Notes ---------------------------------------------------------------------------------------------------------------

-- An invite is about one thing (its page), and it goes by email too: it waits for an answer, and a job may be called off.
create or replace function public.note_one_page(link text) returns boolean
language sql immutable as $$
  select coalesce(link like '/messages/%' or link like '/orders/%' or link like '/invoice/%' or link like '/friends/job/%', false);
$$;
create or replace function public.note_emailable(link text, body text) returns boolean
language sql immutable as $$
  select coalesce(link like '/messages/%' or link like '/orders/%' or link like '/invoice/%' or link like '/friends/job/%'
    or link in ('/admin', '/business', '/business#reviews', '/pro', '/account/reviews') or body = 'New booking request.', false);
$$;

-- 5. The Lounge: "Need a hand" has a day, and its writer can say it is settled --------------------------------------------

alter table public.lounge_posts add column if not exists need_on date;
alter table public.lounge_posts add column if not exists found_at timestamptz;
create or replace function public.lounge_day() returns trigger
language plpgsql set search_path = public as $$
declare d date := (now() at time zone 'America/Los_Angeles')::date;
begin
  new.found_at := null;
  if new.kind <> 'help' then new.need_on := null;
  elsif new.need_on not between d and d + 180 then raise exception 'lounge: pick a day ahead'; end if;
  return new;
end;
$$;
drop trigger if exists b_lounge_day on public.lounge_posts;
create trigger b_lounge_day before insert on public.lounge_posts for each row execute function public.lounge_day();
create or replace function public.lounge_found(p uuid, found boolean) returns void
language sql security definer set search_path = public as $$
  update public.lounge_posts set found_at = case when found then coalesce(found_at, now()) end where id = p and pro_id = auth.uid() and kind in ('help', 'handoff');
$$;
revoke all on function public.lounge_found(uuid, boolean) from public, anon;
grant execute on function public.lounge_found(uuid, boolean) to authenticated;
