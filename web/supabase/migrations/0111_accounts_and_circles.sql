-- After the second reader's part on accounts and the social side (25 December 2026).
-- Goes in after 0110 and before the new site; the site that runs now keeps working on it.

-- 1. A project the pro did not confirm ----------------------------------------------------------------------------------------------------
-- "Only you see this", says the client's page about it. The pro who was named by mistake kept reading the photos of that home.
drop policy if exists client_projects_read on public.client_projects;
create policy client_projects_read on public.client_projects for select using (hidden_at is null and (client_id = auth.uid()
  or (pro_id = auth.uid() and status <> 'declined') or public.is_admin()
  or (status = 'confirmed' and not public.i_blocked(client_id) and exists (select 1 from public.pros p where p.id = client_projects.pro_id and p.status in ('verified', 'pending')))));

-- The notes about a project lead to that project, so opening the list does not clear the news about one that is not on it yet.
-- (last text: 0023)
create or replace function public.client_project_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.notify(new.pro_id, format('%s shared a project with your work. Confirm it was your job.', new.author_name), '/account/projects#p-' || new.id);
  return new;
end;
$$;
revoke all on function public.client_project_notify() from public, anon, authenticated;

-- (last text: 0094)
create or replace function public.decide_project(pid uuid, ok boolean) returns void
language plpgsql security definer set search_path = public as $$
declare r public.client_projects;
begin
  select * into r from public.client_projects where id = pid and hidden_at is null for update; -- two windows give one answer
  if r.id is null or r.pro_id is distinct from auth.uid() then raise exception 'not your project'; end if;
  if r.status <> 'pending' then raise exception 'already decided'; end if;
  update public.client_projects set status = case when ok then 'confirmed' else 'declined' end, decided_at = now() where id = pid;
  -- what was asked is answered: its note does not wait any more
  update public.notifications set read_at = now() where user_id = r.pro_id and link = '/account/projects#p-' || r.id and read_at is null;
  perform public.notify(r.client_id, case when ok then format('%s confirmed your project. It is now public.', (select display_name from public.pros where id = r.pro_id))
    else format('%s did not confirm your project.', (select display_name from public.pros where id = r.pro_id)) end, '/client/' || r.client_id || '#p-' || r.id);
end;
$$;
revoke all on function public.decide_project(uuid, boolean) from public, anon;
grant execute on function public.decide_project(uuid, boolean) to authenticated;

-- (last text: 0109)
create or replace function public.note_emailable(link text, body text) returns boolean
language sql immutable set search_path = public as $$
  select coalesce(link like '/messages/%' or link like '/orders/%' or link like '/invoice/%' or link like '/friends/job/%' or link like '/client/%'
    or link in ('/admin', '/business', '/business#reviews', '/business#jobs', '/business#team', '/business/board', '/business/team', '/pro', '/account/reviews', '/account/projects', '/my-home#reminders',
                '/account/profile#license', '/account/work#links', '/rules#limits')
    or link like '/admin#%' or link like '/account/projects#p-%'
    or (link = '/account' and public.note_kind(link, body) is null)
    or link like '/friends?tab=friends%' or public.note_kind(link, body) = 'newpros' or body = 'New booking request.', false);
$$;
revoke all on function public.note_emailable(text, text) from public, anon, authenticated;

-- 2. Names --------------------------------------------------------------------------------------------------------------------------------
-- A pro who takes part in Neighbors stands there as "Ken T.". The list of blocked people, the download of one's data and the answer to a
-- report about a neighbor's chat wrote the full name of the page instead.

/* the name under which `me` knows a person: a pro by the name of the page, unless the two only met as neighbors */
create or replace function public.known_name(me uuid, uid uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when exists (select 1 from public.pros p where p.id = uid) and exists (select 1 from public.neighbor_settings s where s.user_id = uid)
                   and not exists (select 1 from public.conversations c where c.peer_id is null and ((c.client_id = me and c.pro_id = uid) or (c.client_id = uid and c.pro_id = me)))
                   and not exists (select 1 from public.bookings b where (b.client_id = me and b.pro_id = uid) or (b.client_id = uid and b.pro_id = me))
                   and not exists (select 1 from public.pro_contacts f where (f.pro_id = me and f.colleague_id = uid) or (f.pro_id = uid and f.colleague_id = me))
              then public.neighbor_name(uid) else public.public_name(uid) end;
$$;
revoke all on function public.known_name(uuid, uuid) from public, anon, authenticated;

/* whom I blocked, the newest first, by the name I know them under */
create or replace function public.blocked_people() returns table (id uuid, name text, since timestamptz)
language sql stable security definer set search_path = public as $$
  select b.blocked_id, public.known_name(b.user_id, b.blocked_id), b.created_at from public.user_blocks b where b.user_id = auth.uid() order by b.created_at desc, b.blocked_id;
$$;
revoke all on function public.blocked_people() from public, anon, authenticated;
grant execute on function public.blocked_people() to authenticated;

-- (last text: 0108)
create or replace function public.close_chat_report(r_id bigint, words text) returns void
language plpgsql security definer set search_path = public as $$
declare t text := left(btrim(coalesce(words, '')), 500); r public.user_reports; c public.conversations; office text;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if char_length(t) < 5 then raise exception 'report: say what you decided'; end if;
  perform public.hold_accounts(array(select x.reporter_id from public.user_reports x where x.id = r_id)); -- (closing the account at this very moment, 0109)
  update public.user_reports set status = 'closed', resolution = t where id = r_id and what = 'chat' and status = 'open' returning * into r;
  if r.id is null then raise exception 'report: closed already'; end if;
  select * into c from public.conversations x where x.id = r.conversation_id;
  -- a client's chat with an office has the company's name; the office itself reads the client's; a neighbor stays "Ken T."
  if c.pro_id is null and c.client_id = r.reporter_id then select co.name into office from public.companies co where co.id = c.company_id; end if;
  if not public.account_closed(r.reporter_id) then
    perform public.notify(r.reporter_id, format('The NovaFides team answered your report about the chat with %s.',
        coalesce(office, case when c.peer_id is not null then public.neighbor_name(r.target_id) else public.public_name(r.target_id) end)),
      case when r.conversation_id is null then '/account/notifications' else '/messages/' || r.conversation_id end);
  end if;
  -- (closed their account while it was open, 0109: what they wrote was kept for this decision only)
  update public.user_reports set body = '' where id = r_id and public.account_closed(reporter_id);
  insert into public.admin_log (admin_id, action, target, note) values (auth.uid(), 'Chat report closed', 'report ' || r_id, t);
end;
$$;
revoke all on function public.close_chat_report(bigint, text) from public, anon, authenticated;
grant execute on function public.close_chat_report(bigint, text) to authenticated;

-- The page of an invitation says which team the technician leaves for it. They opened two invitations, joined the first team and got visits
-- there, and then pressed the button of the second page, which spoke of no team: the visits went back to the office, and clients were told.
-- `leaving`: the team that page named, its id ('' = none; null: a page that says nothing of a team named none either). (last texts: 0078, 0107)
drop function if exists public.accept_invite(text);
create or replace function public.accept_invite(invite_code text, leaving text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare inv public.company_invites; uid uuid := auth.uid(); st text; cname text; who text; old uuid; team uuid;
begin
  if uid is null then raise exception 'not signed in'; end if;
  select * into inv from public.company_invites where code = invite_code for update;
  st := public.invite_status(invite_code)->>'state';
  if st is distinct from 'valid' then raise exception 'invite %', coalesce(st, 'missing'); end if;
  select name into cname from public.companies where id = inv.company_id;
  select coalesce(p.display_name, nullif(pr.full_name, ''), 'Someone') into who
    from public.profiles pr left join public.pros p on p.id = pr.id where pr.id = uid;

  if inv.role = 'manager' then
    update public.company_invites set used_by = uid, waiting = true where code = invite_code;
    perform public.notify(m.profile_id, format('%s accepted your manager invite to %s. Approve or decline it in the office, under Team.', who, cname), '/business#team')
      from public.company_members m where m.company_id = inv.company_id and m.role = 'owner';
    return inv.company_id;
  end if;

  -- Lock the profile first: two links accepted at the same moment are handled one after the other.
  perform 1 from public.pros where id = uid for no key update;
  if not found then raise exception 'invite needs a pro profile'; end if;
  -- Read again with the profile held: an owner who made them a manager of another company at this very moment (the
  -- check above read the moment before; answer_manager holds the same row) keeps them in that office, and this link
  -- is refused as for anyone in another company office (Codex Part 6 review 9).
  if exists (select 1 from public.company_members where profile_id = uid and role in ('owner', 'manager') and company_id <> inv.company_id) then
    raise exception 'invite other_office';
  end if;
  -- The team they are on now is not the one the page spoke of: they joined it in another window, after this page was opened. Nothing is changed,
  -- the page says it anew. (On no team any more: nothing is left behind, so the yes counts.)
  select nullif(p.company_id, inv.company_id) into team from public.pros p where p.id = uid;
  if team is not null and team::text <> coalesce(leaving, '') then raise exception 'invite another_team'; end if;
  -- One team at a time for a technician: leave the old one the usual way (open jobs back to its office, office told).
  for old in select company_id from public.company_members where profile_id = uid and role = 'technician' and company_id <> inv.company_id loop
    perform public.company_remove_member(old, uid);
  end loop;
  insert into public.company_members (company_id, profile_id, role) values (inv.company_id, uid, 'technician');
  update public.company_invites set used_by = uid where code = invite_code;
  update public.pros set company_id = inv.company_id where id = uid;
  -- Joining a verified company with a license: jobs that waited for a license are switched on now.
  if public.pro_license_no(uid) is not null then
    update public.pro_services set active = true, needs_approval = false where pro_id = uid and needs_approval;
    update public.pro_custom_services set needs_approval = false where pro_id = uid and needs_approval;
  end if;
  perform public.notify(m.profile_id, format('%s joined the %s team as a technician.', who, cname), '/business#team')
    from public.company_members m where m.company_id = inv.company_id and m.role in ('owner', 'manager');
  return inv.company_id;
end;
$$;
revoke all on function public.accept_invite(text, text) from public, anon, authenticated;
grant execute on function public.accept_invite(text, text) to authenticated;
create or replace function public.invite_status(invite_code text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare inv public.company_invites; uid uuid := auth.uid(); cname text; mine text; other text; other_id uuid; myemail text; st text; office boolean;
begin
  select * into inv from public.company_invites where code = invite_code;
  if inv.code is null then return jsonb_build_object('state', 'missing'); end if;
  select name into cname from public.companies where id = inv.company_id;
  select role into mine from public.company_members where company_id = inv.company_id and profile_id = uid;
  select c.name, c.id into other, other_id from public.pros p join public.companies c on c.id = p.company_id
   where p.id = uid and p.company_id <> inv.company_id;
  select email into myemail from auth.users where id = uid;
  -- One account works in one company office: the owner or a manager of another company cannot join this one.
  select exists (select 1 from public.company_members where profile_id = uid and role in ('owner', 'manager') and company_id <> inv.company_id) into office;
  st := case
    when inv.waiting and inv.used_by = uid then 'waiting'
    when mine is not null and not (mine = 'technician' and inv.role = 'manager') then 'member'
    when inv.declined_at is not null and inv.used_by = uid then 'declined'
    when inv.used_by is not null then 'used'
    when inv.expires_at < now() then 'expired'
    when office then 'other_office'
    when inv.role = 'manager' and lower(coalesce(inv.email, '')) <> lower(coalesce(myemail, '')) then 'other_email'
    when inv.role = 'technician' and not public.company_license_ok(inv.company_id) then 'unchecked'
    else 'valid' end;
  return jsonb_build_object('state', st, 'company', cname, 'role', inv.role, 'my_role', mine, 'other_company', other, 'other_id', other_id,
                            'expires', inv.expires_at, 'has_pro', exists (select 1 from public.pros where id = uid),
                            'used', inv.used_by is not null); -- (0111: for the office that looks at its own link)
end;
$$;
revoke all on function public.invite_status(text) from public, anon;
grant execute on function public.invite_status(text) to authenticated;

-- A question to the neighbors goes to the circle that stood on the page: opened for one street, sent after "the whole city" was chosen in
-- another window, it went to everybody there. The settings are held until the question is in. (No `circle`: the page did not say.)
create or replace function public.ask_neighbors(t text, words text, circle text default null) returns uuid
language plpgsql security invoker set search_path = public as $$
declare s public.neighbor_settings; k uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into s from public.neighbor_settings where user_id = auth.uid() for update;
  if circle is not null and circle is distinct from concat_ws('|', s.scope, s.city, case when s.scope = 'street' then s.street end) then raise exception 'neighbors: another circle'; end if;
  insert into public.neighbor_asks (user_id, trade, body) values (auth.uid(), t, words) returning id into k;
  return k;
end;
$$;
revoke all on function public.ask_neighbors(text, text, text) from public, anon, authenticated;
grant execute on function public.ask_neighbors(text, text, text) to authenticated;

-- 3. Phone and calls, in one step ----------------------------------------------------------------------------------------------------------
-- The page wrote the settings and the number that only clients see one after the other: when the second did not arrive, the page still
-- said "Saved" and the clients kept the old number.
create or replace function public.save_calls(tel text, only_clients boolean, days jsonb, pause boolean, hide boolean) returns void
language plpgsql security invoker set search_path = public as $$
declare me uuid := auth.uid(); n text := nullif(btrim(coalesce(tel, '')), '');
begin
  if me is null then raise exception 'not signed in'; end if;
  update public.pros set public_phone = case when only_clients then null else n end, call_hours = null, call_from = case when only_clients then 'clients' else 'all' end,
         call_days = days, call_pause = coalesce(pause, false), hide_paused = coalesce(hide, false) where id = me;
  if not found then raise exception 'not a pro'; end if;
  if only_clients and n is not null then
    insert into public.pro_client_phone (pro_id, phone) values (me, n) on conflict (pro_id) do update set phone = excluded.phone;
  else
    delete from public.pro_client_phone where pro_id = me;
  end if;
end;
$$;
revoke all on function public.save_calls(text, boolean, jsonb, boolean, boolean) from public, anon, authenticated;
grant execute on function public.save_calls(text, boolean, jsonb, boolean, boolean) to authenticated;

-- 4. Working hours: only the days that were changed ------------------------------------------------------------------------------------------
-- Monday changed on the phone and Friday on the computer at the same moment: each sent a whole week as it had read it, and the later one
-- put the older hours of the other day back. `only_days`: the weekdays that were changed; the others stay as they are now.
-- (last text: 0109)
drop function if exists public.replace_week(jsonb);
create or replace function public.replace_week(days jsonb, only_days int[] default null) returns void
language plpgsql security invoker set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if jsonb_typeof(days) is distinct from 'array' or jsonb_array_length(days) > 14 then raise exception 'hours: at most 14 rows'; end if;
  perform pg_advisory_xact_lock(hashtextextended('nf_week:' || auth.uid()::text, 0));
  delete from public.availability_rules where pro_id = auth.uid() and (only_days is null or weekday = any (only_days));
  insert into public.availability_rules (pro_id, weekday, start_time, end_time)
    select auth.uid(), (d->>'weekday')::int, (d->>'start_time')::time, (d->>'end_time')::time from jsonb_array_elements(days) d
     where only_days is null or (d->>'weekday')::int = any (only_days);
  -- each page left the other's day on, and together nothing is left
  if only_days is not null and not exists (select 1 from public.availability_rules where pro_id = auth.uid()) then raise exception 'hours: no working day left'; end if;
end;
$$;
revoke all on function public.replace_week(jsonb, int[]) from public, anon, authenticated;
grant execute on function public.replace_week(jsonb, int[]) to authenticated;

-- 5. Notes ---------------------------------------------------------------------------------------------------------------------------------
-- A friend who is not one any more commented once under a post for friends: the author's next answer is not for them.
-- (last text: 0103)
create or replace function public.post_comment_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.notify_again(p.pro_id, '/feed/' || p.id, format('%s commented on your post.', new.author_name), '%s new comments on your post.')
    from public.posts p where p.id = new.post_id and p.pro_id <> new.user_id;
  perform public.notify_again(c.user_id, '/feed/' || new.post_id, format('%s answered the comments on their post.', new.author_name), '%s new comments on a post you commented on.')
    from (select distinct x.user_id from public.post_comments x join public.posts p on p.id = x.post_id and p.pro_id = new.user_id
           where x.post_id = new.post_id and x.user_id <> new.user_id and x.hidden_at is null and not public.blocked_between(x.user_id, new.user_id)
             -- (the same question as the policy posts_read asks, about the person who would get the note)
             and (p.audience = 'public' or (public.is_verified_pro(x.user_id) and public.is_verified_pro(p.pro_id)
                  and exists (select 1 from public.pro_contacts a where a.pro_id = p.pro_id and a.colleague_id = x.user_id)
                  and exists (select 1 from public.pro_contacts a where a.pro_id = x.user_id and a.colleague_id = p.pro_id)))) c;
  return new;
end;
$$;
revoke all on function public.post_comment_notify() from public, anon, authenticated;

-- Two alerts of one person that fit the same new pro are one piece of news.
-- And a checked pro who adds a town is news for those who wait for one there: the bell rang only at the approval, so "tell me when a pro shows up in
-- Fremont" stayed silent for good when a pro of San Jose began to work there. Only the towns they did not come to until now, and each person
-- once about each pro. (A company rings nothing itself: in the search it stands through its checked technicians, and they ring.)
-- (last text: 0103)
create or replace function public.pro_verified_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare was boolean := tg_op = 'UPDATE' and coalesce(old.status = 'verified', false);
begin
  if new.status <> 'verified' or coalesce(new.is_demo, false) then return new; end if;
  if was and (new.area, new.base_lat, new.base_lng, new.service_radius_mi, new.service_polygon) is not distinct from (old.area, old.base_lat, old.base_lng, old.service_radius_mi, old.service_polygon) then return new; end if;
  perform public.notify(w.user_id, case when was then format('A verified pro now works in %s: %s.', w.city, new.display_name) else format('New verified pro on NovaFides: %s.', new.display_name) end, '/pro/' || new.slug)
    from (select s.user_id, min(btrim(s.city)) as city from public.saved_searches s
           where (s.trade is null or s.trade = new.trade)
             and case when was then btrim(coalesce(s.city, '')) <> '' and public.pro_comes_to(new, s.city) and not public.pro_comes_to(old, s.city)
                      else s.city is null or public.pro_comes_to(new, s.city) end
             and s.user_id <> new.id
             -- a page that was stopped and opened again is not new for those who were told once
             and not exists (select 1 from public.notifications n where n.user_id = s.user_id and n.link = '/pro/' || new.slug
                               and (n.body like 'New verified pro on NovaFides: %' or n.body like 'A verified pro now works in %'))
           group by s.user_id) w;
  return new;
end;
$$;
revoke all on function public.pro_verified_notify() from public, anon, authenticated;
drop trigger if exists pros_verified_notify on public.pros;
create trigger pros_verified_notify after insert or update of status, area, base_lat, base_lng, service_radius_mi, service_polygon on public.pros
  for each row execute function public.pro_verified_notify();

-- A note that counts ("3 new comments") keeps its row and grows: a page marks it only when nothing was added since the page read it.
-- `counts`: the numbers (notifications.times) as they were read, in the order of `ids`.
-- (last text: 0109)
drop function if exists public.mark_notes_read(text, bigint[]);
create or replace function public.mark_notes_read(p_link text default null, ids bigint[] default null, counts int[] default null) returns int
language sql security invoker set search_path = public as $$
  select pg_advisory_xact_lock(hashtextextended('nf_notes:' || auth.uid()::text, 0));
  with r as (update public.notifications n set read_at = now()
              where n.user_id = auth.uid() and n.read_at is null
                and (p_link is null or n.link = p_link or left(n.link, length(p_link) + 1) = p_link || '#')
                and (ids is null or n.id = any (ids))
                and (counts is null or exists (select 1 from unnest(ids, counts) as s(id, c) where s.id = n.id and s.c = n.times)) returning 1)
  select count(*)::int from r;
$$;
revoke all on function public.mark_notes_read(text, bigint[], int[]) from public, anon, authenticated;
grant execute on function public.mark_notes_read(text, bigint[], int[]) to authenticated;

-- 6. The client hears that a promised helper does not come ----------------------------------------------------------------------------------
-- also while the visit they moved still waits for the pro's "Confirm"
-- `why` = 'license': the one who invited has no confirmed contractor license any more, and without one nobody may work for them (invites_need_license).
-- 'company': they had invited under the license of their company, and NovaFides has stopped the page of that company (its license may be as good as before).
-- 'stopped': NovaFides stopped the page of the one who invited (invites_end below). 'done': the visit is over, before the hour the helper was to come.
alter table public.job_invites add column if not exists closed_why text;
-- The visit ended while its helper was there (or on the way): the invite stays a "yes", but nothing is left to call off, and the hours are free again.
alter table public.job_invites add column if not exists over_at timestamptz;
-- (last text: 0097) The address and the phone for the day: the helper keeps them until three days after the job, as the page says; after one that ended early they
-- stood open until three days after the hours that were planned.
create or replace function public.invite_place(i uuid) returns table (address text, phone text)
language sql stable security definer set search_path = public as $$
  select coalesce(case when b.pro_id = v.from_id and b.status <> 'cancelled' then b.address end, p.address), p.phone
    from public.job_invites v join public.job_invite_place p on p.invite_id = v.id left join public.bookings b on b.id = v.booking_id
   where v.id = i and (v.from_id = auth.uid()
      or (v.to_id = auth.uid() and v.status = 'yes' and coalesce(v.over_at, v.starts_at + make_interval(hours => v.hours)) > now() - interval '3 days'));
$$;
-- (last text: 0105) The calendar an app reads by its secret address: not the visits of a team the pro has left, and what ended early takes its hours no longer. The site
-- called them free, and the phone of the helper went on showing them taken.
create or replace function public.calendar_feed(token text)
returns table (id uuid, starts_at timestamptz, status text, service_id text, address text, notes text, client_name text, updated timestamptz, hours int, kind text, job text)
language sql stable security definer set search_path = public as $$
  -- a visit takes its own length (two hours when nobody said it); with a helper, at least as long as the two agreed; one that is done, no longer than it took
  select b.id, b.starts_at, b.status, b.service_id, b.address, b.notes, case when b.status = 'requested' then public.public_name(b.client_id) else p.full_name end, b.created_at,
         least(greatest(coalesce(b.hours, 2), (select ceil(extract(epoch from max(v.starts_at + make_interval(hours => v.hours)) - b.starts_at) / 3600)::int
                        from public.job_invites v where v.booking_id = b.id and v.from_id = b.pro_id and v.status = 'yes' and v.over_at is null)),
               case when b.status = 'done' and b.done_at is not null then greatest(1, ceil(extract(epoch from b.done_at - b.starts_at) / 3600)::int) end), 'visit',
         -- the name of the job where it is not one of the site's list: the accepted quote's title, the pro's photo, the pro's own job
         coalesce(nullif(btrim(q.title), ''), nullif(btrim(ph.title), ''), b.own_job)
  from public.pro_private pp
  join public.bookings b on b.pro_id = pp.pro_id and public.open_to_tech(b.company_id, b.status, pp.pro_id) -- (not the visits of a team they left)
  left join public.profiles p on p.id = b.client_id
  left join public.quotes q on q.id = b.quote_id
  left join public.pro_photos ph on ph.id = b.ref_photo_id
  where pp.calendar_token = token and char_length(token) >= 24
    and b.starts_at is not null and b.starts_at > now() - interval '30 days'
    and b.status in ('requested', 'confirmed', 'on_the_way', 'in_progress', 'done')
  union all
  select v.id, v.starts_at, 'confirmed', null,
         case when v.from_id = pp.pro_id or coalesce(v.over_at, v.starts_at + make_interval(hours => v.hours)) > now() - interval '3 days'
              then coalesce(case when b.pro_id = v.from_id and b.status <> 'cancelled' then b.address end, l.address) end,
         v.task || E'\n' || v.pay, public.public_name(case when v.to_id = pp.pro_id then v.from_id else v.to_id end), v.created_at,
         case when v.over_at is null then v.hours::int else least(v.hours::int, greatest(1, ceil(extract(epoch from v.over_at - v.starts_at) / 3600)::int)) end, case when v.to_id = pp.pro_id then 'help' else 'host' end, null
  from public.pro_private pp
  join public.job_invites v on pp.pro_id = v.to_id or (pp.pro_id = v.from_id and v.booking_id is null)
  join public.job_invite_place l on l.invite_id = v.id
  left join public.bookings b on b.id = v.booking_id
  where pp.calendar_token = token and char_length(token) >= 24 and v.status = 'yes' and v.starts_at > now() - interval '30 days';
$$;
-- (last text: 0097) Nor does it stand in the way of another job with the same colleague in those hours.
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
  if exists (select 1 from public.job_invites v where v.from_id = me and v.to_id = who and v.status in ('asked', 'yes') and v.over_at is null -- (the work was done early: those hours are free)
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
drop function if exists public.close_invite(public.job_invites, uuid, text);
-- (last text: 0103)
-- What the client of a visit reads when a colleague of their pro who had promised to help does not come. (The visit may have begun already, and the
-- helper was to come in its afternoon: the client waited for a second person, and heard nothing.)
create or replace function public.helper_not_coming(b public.bookings, pro uuid, helper uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when b.status = 'requested' -- the pro has not said yes to the new time: nothing is promised
      then format('%s will come without %s if the visit on %s is confirmed.', public.public_name(pro), public.public_name(helper), public.pacific_stamp(b.starts_at))
    when b.starts_at <= now() or b.status = 'in_progress'
      then format('%s will not come to help %s with your visit of %s.', public.public_name(helper), public.public_name(pro), public.pacific_stamp(b.starts_at))
    else format('%s will come to your visit on %s without %s.', public.public_name(pro), public.pacific_stamp(b.starts_at), public.public_name(helper)) end;
$$;
revoke all on function public.helper_not_coming(public.bookings, uuid, uuid) from public, anon, authenticated;
create or replace function public.close_invite(v public.job_invites, who uuid, words text, why text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.job_invites set status = case when v.status = 'yes' then 'cancelled' when who = v.to_id then 'no' else 'withdrawn' end,
         closed_at = now(), closed_by = who, closed_why = why, close_note = left(btrim(coalesce(words, '')), 300) where id = v.id;
  -- the note that still waits (after the quiet hours it would go out by email) speaks of a job that is not there any more
  delete from public.notifications where user_id in (v.to_id, v.from_id) and link = '/friends/job/' || v.id and read_at is null;
  if who is not distinct from v.to_id then
    perform public.notify(v.from_id, public.public_name(v.to_id) || ' cannot come to the job on ' || public.pacific_stamp(v.starts_at)
      || case when v.status = 'yes' then ' after all.' else '.' end, '/friends/job/' || v.id);
  elsif v.status = 'yes' or v.was_yes then -- a promised job is always told about, also when it was moved since
    -- (nobody of the two closed it: the client cancelled the visit, say. The colleague who invited did not call anything off.)
    perform public.notify(v.to_id, case
      when why = 'license' then format('You do not need to come to the job with %s on %s: this pro has no confirmed contractor license now, and without one nobody may work for them.', public.public_name(v.from_id), public.pacific_stamp(v.starts_at))
      when why = 'stopped' then format('You do not need to come to the job with %s on %s: NovaFides stopped their page.', public.public_name(v.from_id), public.pacific_stamp(v.starts_at))
      when why = 'company' then format('You do not need to come to the job with %s on %s: NovaFides stopped the page of their company.', public.public_name(v.from_id), public.pacific_stamp(v.starts_at))
      when why = 'done' then format('You do not need to come to the job with %s on %s: the work is done already.', public.public_name(v.from_id), public.pacific_stamp(v.starts_at))
      when who is null then format('You do not need to come to the job with %s on %s: the visit was cancelled or changed.', public.public_name(v.from_id), public.pacific_stamp(v.starts_at))
      else public.public_name(v.from_id) || ' called off the job on ' || public.pacific_stamp(v.starts_at) || '.' end, '/friends/job/' || v.id);
  end if;
  -- the client of a visit was told that a second person comes: now they hear that this one does not
  if (v.status = 'yes' or v.was_yes) and v.booking_id is not null and (public.is_verified_pro(v.from_id) or why = 'stopped') then
    perform public.notify(b.client_id, public.helper_not_coming(b, v.from_id, v.to_id), '/orders/' || b.id)
      from public.bookings b where b.id = v.booking_id and b.pro_id = v.from_id and v.starts_at > now() and b.status in ('requested', 'confirmed', 'on_the_way', 'in_progress')
        -- (the job itself needs the license that ended, or the page is stopped: its client reads that the pro cannot come at all, license_visits_told in
        -- 0112 and stop_visits in 0109. Not one whose work is under way: that goes on, without the helper)
        and (b.status = 'in_progress' or coalesce(why, '') not in ('stopped', 'license') or (why = 'license' and not public.booking_job_needs_license(v.from_id, b)));
  end if;
end;
$$;
revoke all on function public.close_invite(public.job_invites, uuid, text, text) from public, anon, authenticated;

-- The invites of a page that NovaFides stopped: the colleague read "called off the job", which the pro had not done, and the client of the visit read
-- first that the pro comes without a helper, and then that the pro does not come. (last text: 0097)
create or replace function public.invites_end() returns trigger
language plpgsql security definer set search_path = public as $$
declare v public.job_invites; a uuid; z uuid; stopped boolean := false;
begin
  if tg_table_name = 'user_blocks' then
    a := new.user_id; z := new.blocked_id;
    for v in select i.* from public.job_invites i join public.bookings b on b.id = i.booking_id
               where i.status in ('asked', 'yes') and i.over_at is null and i.starts_at + make_interval(hours => i.hours) > now()
                 and ((b.client_id = a and i.to_id = z) or (b.client_id = z and i.to_id = a)) order by i.id for update of i loop
      perform public.close_invite(v, case when v.to_id = a then a end, '');
      if v.to_id <> a then
        perform public.notify(v.from_id, public.public_name(v.to_id) || ' cannot come to the job on ' || public.pacific_stamp(v.starts_at)
          || case when v.status = 'yes' then ' after all.' else '.' end, '/friends/job/' || v.id);
      end if;
    end loop;
  else a := new.id; stopped := new.status = 'suspended';
  end if;
  for v in select * from public.job_invites where status in ('asked', 'yes') and over_at is null and starts_at + make_interval(hours => hours) > now()
             and ((from_id = a and (z is null or to_id = z)) or (to_id = a and (z is null or from_id = z))) order by id for update loop
    if stopped and v.from_id = a then perform public.close_invite(v, null, '', 'stopped'); else perform public.close_invite(v, a, ''); end if;
  end loop;
  return null;
end;
$$;
revoke all on function public.invites_end() from public, anon, authenticated;

-- May somebody still come to work for the one who invited: to a visit of their own under their own license, else also under the one of a company they
-- run. Also "yes" while NovaFides is checking a new number: nobody has said that there is no license. (Whether a colleague can say yes now: may_hire.)
-- `less`: without the license of this pro or this company, for the administrator's question before it is taken away (license_needs, page_invites in 0112).
drop function if exists public.invite_licensed(public.job_invites);
create or replace function public.invite_licensed(v public.job_invites, less uuid default null) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.pros p where p.id = v.from_id and p.id is distinct from less and p.license_status in ('verified', 'pending') and regexp_replace(coalesce(p.license_no, ''), '\s', '', 'g') ~ '^[0-9]{5,8}$')
      or (v.booking_id is null and exists (select 1 from public.company_members m join public.companies c on c.id = m.company_id
            where m.profile_id = v.from_id and m.role in ('owner', 'manager') and c.id is distinct from less and c.status in ('verified', 'pending') and regexp_replace(coalesce(c.license_no, ''), '\s', '', 'g') ~ '^[0-9]{5,8}$'));
$$;
revoke all on function public.invite_licensed(public.job_invites, uuid) from public, anon, authenticated;

-- The license ended: whoever was invited does not come any more. They kept the job, the street and the time in their calendar, and the client went on
-- reading that a helper comes. Work that is going on now stays as it is. Returns how many invites were closed. (`why`: 'license', or 'company' as above.)
drop function if exists public.invites_need_license(uuid);
create or replace function public.invites_need_license(who uuid, why text default 'license') returns int
language plpgsql security definer set search_path = public as $$
declare v public.job_invites; n int := 0;
begin
  -- the visits first, then their invites: a visit that is being moved takes them in this order too
  perform 1 from public.bookings b where b.id in (select i.booking_id from public.job_invites i where i.from_id = who and i.status in ('asked', 'yes') and i.starts_at > now()) order by b.id for share;
  for v in select * from public.job_invites i where i.from_id = who and i.status in ('asked', 'yes') and i.starts_at > now() order by i.id for update loop
    if public.invite_licensed(v) then continue; end if;
    perform public.close_invite(v, null, '', why);
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function public.invites_need_license(uuid, text) from public, anon, authenticated;

-- Since when an invite waits for its answer: a visit that moved asks anew, and "waiting 2 days" stood beside a question of a minute ago (null: since it
-- was sent). And the word "has not answered yet" to the one who invited leaves the colleague half an hour from that moment.
alter table public.job_invites add column if not exists asked_at timestamptz;
-- (last text: 0103) "Lena moved the job", the colleague read, though it was her client who had asked for another time. And a visit that ends before its helper
-- was to come: the "yes" stayed as it was, and they drove there for nothing; one that ends while the helper is there: the page went on offering them to call off.
create or replace function public.invites_follow_visit() returns trigger
language plpgsql security definer set search_path = public as $$
declare v public.job_invites; t timestamptz;
begin
  for v in select * from public.job_invites where booking_id = new.id and status in ('asked', 'yes')
             and (starts_at + make_interval(hours => hours) > now() or new.starts_at is distinct from old.starts_at) order by id for update loop
    if new.status = 'cancelled' or new.pro_id is distinct from v.from_id or new.starts_at is null then
      perform public.close_invite(v, null, '');
    elsif new.status = 'done' then
      if v.status = 'asked' or v.starts_at > now() then perform public.close_invite(v, null, '', 'done');
      elsif v.over_at is null then
        update public.job_invites set over_at = now() where id = v.id;
        delete from public.pro_busy where invite_id = v.id;
      end if;
    elsif new.starts_at is distinct from old.starts_at and old.starts_at is not null then
      t := v.starts_at + (new.starts_at - old.starts_at);
      update public.job_invites set starts_at = t, status = 'asked', moved = true, was_yes = v.was_yes or v.status = 'yes', silent_told = null, answered_at = null, answer_note = '', asked_at = now() where id = v.id;
      perform public.notify(v.to_id, case when auth.uid() = new.client_id then format('The client moved the job with %s to %s. Can you still come?', public.public_name(v.from_id), public.pacific_stamp(t))
        else public.public_name(v.from_id) || ' moved the job to ' || public.pacific_stamp(t) || '. Can you still come?' end, '/friends/job/' || v.id);
    end if;
  end loop;
  return null;
end;
$$;
revoke all on function public.invites_follow_visit() from public, anon, authenticated;
-- (last text: 0103)
-- And whoever lost the license on another way than by a decision about it (a manager who left the office of a licensed company, say): their invites are
-- closed here, and they read why.
create or replace function public.invites_silent() returns int
language plpgsql security definer set search_path = public as $$
declare v public.job_invites; n int := 0; who uuid; shut int;
begin
  for who in select distinct i.from_id from public.job_invites i where i.status in ('asked', 'yes') and i.starts_at > now() and not public.invite_licensed(i) order by 1 loop
    shut := public.invites_need_license(who);
    if shut > 0 then perform public.notify(who, format('Invites to colleagues closed: %s. Without an active contractor license nobody may work for you.', shut), '/friends?tab=friends#jobs'); end if;
  end loop;
  for v in select * from public.job_invites where status = 'asked' and silent_told is null and starts_at > now() and starts_at <= now() + interval '2 hours'
             and coalesce(asked_at, created_at) < now() - interval '30 minutes' order by id for update skip locked loop
    update public.job_invites set silent_told = now() where id = v.id;
    perform public.notify(v.from_id, format('%s has not answered about the job on %s yet. Call them or invite somebody else.', public.public_name(v.to_id), public.pacific_stamp(v.starts_at)), '/friends/job/' || v.id);
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function public.invites_silent() from public, anon, authenticated;

-- "I can't come after all" and "Call off the job" are about the time that stood on the page (`seen`). The visit moved meanwhile: the site said that the
-- invite was closed already, while it waited for a new answer, and the colleague heard nothing.
-- And about the answer that stood there (`was`): "Take the invite back" says that nobody gets a note; answered with a yes meanwhile, it is a promise
-- that is called off, and the colleague and the client hear it. (last text: 0097)
drop function if exists public.close_job_invite(uuid, text);
drop function if exists public.close_job_invite(uuid, text, timestamptz);
create or replace function public.close_job_invite(i uuid, words text default '', seen timestamptz default null, was text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v public.job_invites; me uuid := auth.uid();
begin
  select * into v from public.job_invites where id = i and me in (from_id, to_id) for update;
  if v.id is null then raise exception 'invite: not found'; end if;
  if v.status not in ('asked', 'yes') then raise exception 'invite: already closed'; end if;
  if (v.status = 'asked' and v.to_id = me and v.moved) or (seen is not null and seen <> v.starts_at) then raise exception 'invite: changed'; end if;
  if v.status = 'asked' and v.to_id = me then raise exception 'invite: not found'; end if; -- (never answered: a "no" is the answer)
  if was is not null and was <> v.status then raise exception '%', case when v.status = 'yes' then 'invite: answered meanwhile' else 'invite: changed' end; end if;
  if v.over_at is not null or v.starts_at + make_interval(hours => v.hours) <= now() then raise exception 'invite: too late'; end if;
  perform public.close_invite(v, me, words);
end;
$$;
revoke all on function public.close_job_invite(uuid, text, timestamptz, text) from public, anon;
grant execute on function public.close_job_invite(uuid, text, timestamptz, text) to authenticated;

-- The client hears of a helper at the colleague's yes. While the visit itself still waits for the pro's "Confirm" (the client moved it), nothing is
-- promised: the note says so, as the one about a helper who does not come has done since 0103. And while the number of the one who invited is being
-- checked, a yes is not possible yet: the site said "no longer open", and it opens again with the confirmed number.
-- (last text: 0103)
create or replace function public.answer_job_invite(i uuid, yes boolean, words text default '', seen timestamptz default null) returns void
language plpgsql security definer set search_path = public as $$
declare v public.job_invites; b public.bookings; me uuid := auth.uid(); licensed boolean;
begin
  -- the visit is held first, then the invite: a visit that is being moved takes them in this order too
  select * into b from public.bookings where id = (select x.booking_id from public.job_invites x where x.id = i and x.to_id = me) for share;
  select * into v from public.job_invites where id = i and to_id = me for update;
  if v.id is null then raise exception 'invite: not found'; end if;
  if v.status <> 'asked' then raise exception 'invite: already %', case when v.status in ('withdrawn', 'cancelled') then 'closed' else 'answered' end; end if;
  if seen is not null and seen <> v.starts_at then raise exception 'invite: changed'; end if;
  if v.starts_at <= now() then raise exception 'invite: too late'; end if;
  if yes and (not public.is_verified_pro(me) or not public.is_verified_pro(v.from_id)) then raise exception 'invite: only checked pros'; end if;
  -- the visit is over (one that just moved may still wait for its pro's "Confirm"), or the inviter's license ended meanwhile
  if yes and v.booking_id is not null and (b.id is null or b.status in ('cancelled', 'done') or public.blocked_between(b.client_id, me)) then raise exception 'invite: no longer open'; end if;
  licensed := public.may_hire(v.from_id) and (v.booking_id is null or public.job_license_no(v.from_id, b) is not null);
  if yes and not licensed then raise exception '%', case when public.invite_licensed(v) then 'invite: their license is being checked' else 'invite: no longer open' end; end if;
  update public.job_invites set status = case when yes then 'yes' else 'no' end, answer_note = left(btrim(coalesce(words, '')), 300), answered_at = now(), was_yes = false where id = i;
  perform public.notify(v.from_id, public.public_name(me) || case when yes then ' will come to the job on ' else ' cannot come to the job on ' end
    || public.pacific_stamp(v.starts_at) || '.', '/friends/job/' || i);
  -- a second person comes to the client's home: the client hears who, before the day
  if yes and b.starts_at is not null then
    perform public.notify(b.client_id, case when b.status = 'requested'
      then format('%s will bring a helper if the visit on %s is confirmed: %s.', public.public_name(v.from_id), public.pacific_stamp(b.starts_at), public.public_name(me))
      else format('%s will bring a helper to your visit on %s: %s.', public.public_name(v.from_id), public.pacific_stamp(b.starts_at), public.public_name(me)) end, '/orders/' || b.id);
  -- the visit moved, and the helper the client was told about cannot come any more
  elsif not yes and v.was_yes and b.pro_id = v.from_id and b.status in ('requested', 'confirmed', 'on_the_way', 'in_progress') then
    perform public.notify(b.client_id, public.helper_not_coming(b, v.from_id, me), '/orders/' || b.id);
  end if;
end;
$$;
revoke all on function public.answer_job_invite(uuid, boolean, text, timestamptz) from public, anon;
grant execute on function public.answer_job_invite(uuid, boolean, text, timestamptz) to authenticated;

-- One step at a time between two pros. "Take back" and "Accept" of the same moment each read the list as it was before the other: the friendship nobody
-- wanted to end was over, or one of the two stood on the other's list alone.
create or replace function public.friend_pair(a uuid, b uuid) returns void
language sql security definer set search_path = public as $$
  select pg_advisory_xact_lock(hashtextextended('nf_friend_pair:' || least(a, b)::text || ':' || greatest(a, b)::text, 0));
$$;
revoke all on function public.friend_pair(uuid, uuid) from public, anon, authenticated;

-- (last text: 0098) The personal link takes this lock as well, before it writes the two sides: "Add as a friend" of the same moment held it with one side
-- written, each of the two waited for the other, and the database stopped one of them.
create or replace function public.link_friends(p uuid) returns void
language plpgsql security definer set search_path = public as $$
declare y record; a uuid; b uuid; new_pro boolean;
begin
  for y in select l.by_id, l.said_at from public.pro_link_yes l where l.pro_id = p and l.done_at is null and public.is_verified_pro(l.by_id) order by l.said_at loop
    perform pg_advisory_xact_lock(hashtextextended('nf_link:' || least(p, y.by_id)::text || greatest(p, y.by_id)::text, 0)); -- two who open each other's link at once
    perform public.friend_pair(p, y.by_id);
    if public.blocked_between(p, y.by_id) then delete from public.pro_link_yes where pro_id = p and by_id = y.by_id; continue; end if;
    if not public.are_friends(p, y.by_id) then
      -- first the side that does not act right now: for the other one this is then an answer, not a new request
      a := case when auth.uid() = y.by_id then p else y.by_id end; b := case when a = p then y.by_id else p end;
      insert into public.pro_contacts (pro_id, colleague_id) values (a, b) on conflict do nothing;
      insert into public.pro_contacts (pro_id, colleague_id) values (b, a) on conflict do nothing;
      new_pro := auth.uid() is distinct from p;
      perform public.notify(y.by_id, format(case when new_pro then '%s joined NovaFides by your link. You are friends now.' else '%s opened your link. You are friends now.' end, public.public_name(p)), '/friends?tab=friends');
      if new_pro then perform public.notify(p, format('You and %s are friends now.', public.public_name(y.by_id)), '/friends?tab=friends'); end if;
    end if;
    update public.pro_link_yes set done_at = now() where pro_id = p and by_id = y.by_id;
  end loop;
end;
$$;

-- "Take back" is about a request. Accepted meanwhile, the same press ended a friendship nobody wanted to end, and the other one heard nothing of it.
-- `asked`: the button spoke of a request. (last text: 0093)
drop function if exists public.remove_friend(uuid);
create or replace function public.remove_friend(other uuid, asked boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare friends boolean;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  perform public.friend_pair(auth.uid(), other);
  friends := exists (select 1 from public.pro_contacts where pro_id = other and colleague_id = auth.uid());
  if not exists (select 1 from public.pro_contacts where pro_id = auth.uid() and colleague_id = other) then return; end if;
  if asked and friends then raise exception 'friends: accepted meanwhile'; end if;
  delete from public.pro_contacts where (pro_id = auth.uid() and colleague_id = other) or (pro_id = other and colleague_id = auth.uid());
  -- a request taken back leaves no note behind that opens an empty list (and a new one is told about again)
  delete from public.notifications where user_id = other and read_at is null and link = '/friends?tab=friends#r-' || auth.uid();
  if found then update public.friend_asks set told_at = null where from_id = auth.uid() and to_id = other; end if;
  -- I ended a friendship: my personal link, if they still have it, does not bring it back by itself (0098)
  if friends then
    insert into public.friend_asks (from_id, to_id, asked_at, ended_at) values (other, auth.uid(), now() - interval '1 day', now())
      on conflict (from_id, to_id) do update set ended_at = now();
  end if;
end;
$$;
revoke all on function public.remove_friend(uuid, boolean) from public, anon;
grant execute on function public.remove_friend(uuid, boolean) to authenticated;

-- (last text: 0093)
create or replace function public.pro_contacts_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- what the site itself brings (no person, or the other side of an answered invitation) is not a request
  if auth.uid() is distinct from new.pro_id then return new; end if;
  if not public.is_verified_pro(new.pro_id) then raise exception 'friends: only checked pros'; end if;
  if not public.is_verified_pro(new.colleague_id) then raise exception 'friends: pick a checked pro'; end if;
  if exists (select 1 from public.user_blocks where user_id = new.pro_id and blocked_id = new.colleague_id) then raise exception 'friends: you blocked this person'; end if;
  if public.blocked_between(new.pro_id, new.colleague_id) then raise exception 'friends: not taking requests'; end if;
  perform public.friend_pair(new.pro_id, new.colleague_id);
  -- an answer to their request
  if exists (select 1 from public.pro_contacts where pro_id = new.colleague_id and colleague_id = new.pro_id) then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('nf_friends:' || new.pro_id::text, 0));
  if (select count(*) from public.friend_asks a where a.from_id = new.pro_id and a.to_id <> new.colleague_id and a.asked_at > now() - interval '1 day') >= 20 then
    raise exception 'friend limit: 20 per day';
  end if;
  insert into public.friend_asks (from_id, to_id) values (new.pro_id, new.colleague_id)
    on conflict (from_id, to_id) do update set asked_at = now();
  return new;
end;
$$;
revoke all on function public.pro_contacts_before() from public, anon, authenticated;

-- (last text: 0093)
create or replace function public.decline_friend(other uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  perform public.friend_pair(auth.uid(), other);
  if not exists (select 1 from public.pro_contacts where pro_id = other and colleague_id = auth.uid())
     or exists (select 1 from public.pro_contacts where pro_id = auth.uid() and colleague_id = other) then return; end if;
  insert into public.friend_asks (from_id, to_id, asked_at, told_at, declined_at) values (other, auth.uid(), now() - interval '1 day', now(), now())
    on conflict (from_id, to_id) do update set declined_at = now();
  update public.notifications set read_at = now() where user_id = auth.uid() and read_at is null and link = '/friends?tab=friends#r-' || other;
end;
$$;
revoke all on function public.decline_friend(uuid) from public, anon;
grant execute on function public.decline_friend(uuid) to authenticated;

-- 7. Example profiles are nobody's colleagues -------------------------------------------------------------------------------------------------
-- "Pros I need" took an example profile, showed it there without its mark and offered to invite it to a job.
create or replace function public.pro_helper_real() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.pros p where p.id = new.helper_id and p.is_demo) then raise exception 'helper: an example profile'; end if;
  return new;
end;
$$;
revoke all on function public.pro_helper_real() from public, anon, authenticated;
drop trigger if exists pro_helpers_real on public.pro_helpers;
create trigger pro_helpers_real before insert on public.pro_helpers for each row execute function public.pro_helper_real();

-- The shared list says itself which profiles are examples: the page asked for it separately, and when that answer did not come, an example
-- stood there as a pro the client trusts.
-- (last text: 0103)
create or replace function public.shared_pros(t text)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select jsonb_build_object(
    'owner', split_part(public.public_name(l.user_id), ' ', 1),
    'pros', coalesce((
      select jsonb_agg(jsonb_build_object(
        'slug', p.slug, 'name', p.display_name, 'trade', p.trade, 'custom_trade', p.custom_trade, 'demo', p.is_demo,
        -- as on the pro's card: the number that covers their work, else the state of their own; and whether the page was checked
        'license', public.pro_license_no(p.id), 'license_status', p.license_status, 'checked', p.status = 'verified',
        'area', case when public.pro_license_no(p.id) is not null or not public.license_claim_text(p.area) then p.area end,
        'photo', p.photo_url, 'accent', p.accent,
        'hired', exists (select 1 from public.bookings b where b.client_id = l.user_id and b.pro_id = p.id and b.status = 'done')
      ) order by p.trade, p.display_name)
      from public.pro_saves s join public.pros p on p.id = s.pro_id
      where s.user_id = l.user_id and s.status = 'saved' and p.status in ('verified', 'pending')), '[]'::jsonb))
  from public.pro_lists l where l.token = t and char_length(t) >= 12;
$function$;
revoke all on function public.shared_pros(text) from public;
grant execute on function public.shared_pros(text) to anon, authenticated;

-- 8. What the eight checkers found (26 December 2026) --------------------------------------------------------------------------------------
-- Two spellings of one street are one street: "N Main St" and "North Main Street", "3rd Ave" and "Third Avenue", "St Francis Way" and "Saint
-- Francis Way", "Elm St, Half Moon Bay" (the town stands beside it anyway). "Elm" alone may be a street, an avenue or a court: it stays apart.
-- (last text: 0103)
create or replace function public.street_plain(s text) returns text
language plpgsql immutable set search_path = public as $$
declare w text[]; n int; i int; k int; res text := '';
  kinds constant jsonb := '{"st":"street","str":"street","ave":"avenue","av":"avenue","rd":"road","dr":"drive","blvd":"boulevard","ln":"lane","ct":"court","pl":"place","ter":"terrace","terr":"terrace","cir":"circle","wy":"way","hwy":"highway","pkwy":"parkway","sq":"square"}';
  whole constant text[] := array['street', 'avenue', 'road', 'drive', 'boulevard', 'lane', 'court', 'place', 'terrace', 'circle', 'way', 'highway', 'parkway', 'square', 'alley', 'loop', 'trail', 'path', 'plaza', 'expressway'];
  sides constant jsonb := '{"n":"north","s":"south","e":"east","w":"west","ne":"northeast","nw":"northwest","se":"southeast","sw":"southwest"}';
  numbers constant jsonb := '{"first":"1st","second":"2nd","third":"3rd","fourth":"4th","fifth":"5th","sixth":"6th","seventh":"7th","eighth":"8th","ninth":"9th","tenth":"10th","eleventh":"11th","twelfth":"12th","thirteenth":"13th","fourteenth":"14th","fifteenth":"15th","sixteenth":"16th","seventeenth":"17th","eighteenth":"18th","nineteenth":"19th","twentieth":"20th"}';
begin
  -- the part before the first comma, without dots and apostrophes
  w := regexp_split_to_array(btrim(regexp_replace(regexp_replace(lower(split_part(regexp_replace(coalesce(s, ''), '^[\s,]+', ''), ',', 1)), '[''’`]', '', 'g'), '[.\s]+', ' ', 'g')), ' ');
  n := cardinality(w);
  if n = 1 then return coalesce(kinds ->> w[1], numbers ->> w[1], w[1]); end if;
  -- the word that says what kind of street it is: the last one, or the one before a side at the end ("Main St NW")
  k := n;
  if n > 2 and (sides ? w[n] or w[n] = any (array['north', 'south', 'east', 'west', 'northeast', 'northwest', 'southeast', 'southwest'])) and (kinds ? w[n - 1] or w[n - 1] = any (whole)) then k := n - 1; end if;
  for i in 1 .. n loop
    res := res || ' ' || case
      when i = k then coalesce(kinds ->> w[i], numbers ->> w[i], w[i])
      when i > k then coalesce(sides ->> w[i], w[i])
      -- "N Main St", "S B St": a side before the name; "E St" is the street called E
      when i = 1 and sides ? w[1] and (k > 2 or not (kinds ? w[k] or w[k] = any (whole))) then sides ->> w[1]
      -- "Hwy 1", "Rte 84", "Ave 64"
      when i = 1 and w[2] ~ '^[0-9]' and (kinds ? w[1] or w[1] = 'rte') then coalesce(kinds ->> w[1], 'route')
      when w[i] = 'saint' then 'st' when w[i] = 'mount' then 'mt'
      else coalesce(numbers ->> w[i], w[i]) end;
  end loop;
  return ltrim(res);
end;
$$;
revoke all on function public.street_plain(text) from public, anon;
grant execute on function public.street_plain(text) to authenticated;

-- The owner or a manager writes to a technician of the team: only the technician could open that chat. It is the same one.
create or replace function public.open_team_chat(tech uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare co uuid; boss uuid; cid uuid;
begin
  if auth.uid() is null or tech is null then raise exception 'not allowed'; end if;
  select m.company_id into co from public.company_members m where m.profile_id = auth.uid() and m.role in ('owner', 'manager');
  if co is null then raise exception 'not allowed'; end if;
  if not exists (select 1 from public.company_members m where m.company_id = co and m.profile_id = tech and m.role = 'technician') then raise exception 'not on your team'; end if;
  select c.id into cid from public.conversations c where c.client_id = tech and c.company_id = co and c.pro_id is null and c.peer_id is null;
  if cid is not null then return cid; end if;
  select owner_id into boss from public.companies where id = co;
  -- who has blocked the owner, or the one who writes, hears nobody of the office (messages_block_guard, 0053)
  if exists (select 1 from public.user_blocks u where u.user_id = tech and u.blocked_id in (boss, auth.uid())) then raise exception 'not accepting messages'; end if;
  insert into public.conversations (client_id, company_id) values (tech, co) on conflict do nothing returning id into cid;
  if cid is null then
    select c.id into cid from public.conversations c where c.client_id = tech and c.company_id = co and c.pro_id is null and c.peer_id is null;
  end if;
  return cid;
end;
$$;
revoke all on function public.open_team_chat(uuid) from public, anon;
grant execute on function public.open_team_chat(uuid) to authenticated;

-- One manager blocked a client, and the client could write to nobody in the office any more; the others saw a chat without an answer and did not
-- know why. The office reads who it was, and the owner or a manager can take it back; who had blocked the client is told.
create or replace function public.chat_blocked(conv uuid) returns table (who uuid, name text)
language sql stable security definer set search_path = public as $$
  select u.user_id, coalesce(nullif(btrim(p.full_name), ''), public.public_name(u.user_id))
    from public.conversations c
    join public.company_members m on m.company_id = c.company_id and m.role in ('owner', 'manager')
    join public.user_blocks u on u.user_id = m.profile_id and u.blocked_id = c.client_id
    join public.profiles p on p.id = u.user_id
   where c.id = conv and c.pro_id is null and c.peer_id is null and public.is_company_staff(c.company_id)
   order by u.created_at, u.user_id;
$$;
revoke all on function public.chat_blocked(uuid) from public, anon;
grant execute on function public.chat_blocked(uuid) to authenticated;

create or replace function public.office_unblock(conv uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c public.conversations; r record;
begin
  select * into c from public.conversations where id = conv;
  if auth.uid() is null or c.id is null or c.company_id is null or c.pro_id is not null or c.peer_id is not null or not public.is_company_staff(c.company_id) then raise exception 'not allowed'; end if;
  for r in delete from public.user_blocks u using public.company_members m
            where m.company_id = c.company_id and m.role in ('owner', 'manager') and u.user_id = m.profile_id and u.blocked_id = c.client_id returning u.user_id loop
    if r.user_id <> auth.uid() then
      perform public.notify(r.user_id, format('%s took back your block of %s: they can write to the office and to you again.', public.public_name(auth.uid()), public.public_name(c.client_id)), '/messages/' || conv);
    end if;
  end loop;
end;
$$;
revoke all on function public.office_unblock(uuid) from public, anon;
grant execute on function public.office_unblock(uuid) to authenticated;

-- A pro who is still being checked said yes on a colleague's friend link: the yes waits for the check (link_friends, 0098), and only the browser that
-- pressed it knew that. Their own list says it everywhere.
create or replace function public.my_waiting_links() returns table (id uuid, slug text, name text, said_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.id, p.slug, p.display_name, l.said_at from public.pro_link_yes l join public.pros p on p.id = l.by_id
   where l.pro_id = auth.uid() and l.done_at is null and p.status in ('verified', 'pending') and not public.blocked_between(l.pro_id, l.by_id)
   order by l.said_at, p.id;
$$;
revoke all on function public.my_waiting_links() from public, anon;
grant execute on function public.my_waiting_links() to authenticated;

-- 9. The name of the site, and a chat an office has closed (the second reader of all this, 26 December 2026) ------------------------------------
-- A pro could call themselves "NovaFides writes to you: pay this bill": a note begins with the name of who did something, so it read like one of
-- the administrator's, on the site and in the email. Nobody but the site carries its name, however it is written: "N0va Fides", "N.o.v.a.Fides",
-- in Cyrillic, or with letters of another alphabet that look the same.
create or replace function public.site_name(t text) returns boolean
language sql immutable set search_path = public as $$
  -- (every other letter stays where it is: "Nova Fix Desk" is somebody else; a sign may stand for a letter, "F!des", or between two, "Nova | Fides")
  select bool_or(regexp_replace(lower(normalize(coalesce(t, ''), NFKD)), '[^a-zа-я0-9іӏєѕѵԁοαιεηυνƒı' || signs || ']', '', 'g') ~ '[nнпиην][oоο0][vвѵνυ][aаα4@][fфƒ][iиіιӏlı1!|][dдԁ][eеєε3][sсѕ5$]') from unnest(array['$@!|', '']) signs;
$$;
revoke all on function public.site_name(text) from public, anon, authenticated;

-- (last text: 0071)
create or replace function public.pros_clean_words() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.is_admin() then return new; end if;
  if (tg_op = 'INSERT' or (new.display_name, new.business_name, new.custom_trade) is distinct from (old.display_name, old.business_name, old.custom_trade))
     and (public.site_name(new.display_name) or public.site_name(new.business_name) or public.site_name(new.custom_trade)) then
    raise exception 'site name: this name belongs to the site';
  end if;
  if public.bad_text(concat_ws(' ', new.display_name, new.custom_trade, new.bio, new.experience, array_to_string(new.skills, ' '), new.business_name)) then
    raise exception 'inappropriate words';
  end if;
  if public.non_latin(concat_ws(' ', new.display_name, new.custom_trade, new.bio, new.experience, array_to_string(new.skills, ' '), new.area, array_to_string(new.languages, ' '), new.business_name)) then
    raise exception 'english only: profile';
  end if;
  return new;
end;
$$;
revoke all on function public.pros_clean_words() from public, anon, authenticated;

-- (last text: 0034)
create or replace function public.companies_clean_words() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.is_admin() then return new; end if;
  if (tg_op = 'INSERT' or new.name is distinct from old.name) and public.site_name(new.name) then raise exception 'site name: this name belongs to the site'; end if;
  if public.bad_text(concat_ws(' ', new.name, new.about, new.city)) then raise exception 'inappropriate words'; end if;
  if public.non_latin(concat_ws(' ', new.name, new.about, new.city)) then raise exception 'english only: company'; end if;
  return new;
end;
$$;
revoke all on function public.companies_clean_words() from public, anon, authenticated;

-- The name of a client: at the sign-up it is left out, so that the account comes to be (the first request asks for a name then); later it is refused.
create or replace function public.profile_site_name() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.site_name(new.full_name) or public.is_admin() then return new; end if;
  if tg_op = 'INSERT' then new.full_name := '';
  elsif new.full_name is distinct from old.full_name and auth.uid() is not null then raise exception 'site name: this name belongs to the site'; end if;
  return new;
end;
$$;
revoke all on function public.profile_site_name() from public, anon, authenticated;
drop trigger if exists profiles_site_name on public.profiles;
create trigger profiles_site_name before insert or update of full_name on public.profiles for each row execute function public.profile_site_name();

-- A client whom the owner or a manager blocked hears nobody of the office either: the page said so to the colleague who wrote, the database let the
-- message through at the moment of the block and past the page.
-- (last text: 0053)
create or replace function public.messages_block_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare other uuid := public.chat_other(new.conversation_id, new.sender_id); c public.conversations;
begin
  if other is not null and exists (select 1 from public.user_blocks b where b.user_id = other and b.blocked_id = new.sender_id) then
    raise exception 'not accepting messages';
  end if;
  select * into c from public.conversations where id = new.conversation_id;
  if c.company_id is not null and c.pro_id is null then
    -- anyone in the office blocked this client: the chat is closed both ways
    if exists (select 1 from public.user_blocks b join public.company_members m on m.profile_id = b.user_id and m.company_id = c.company_id and m.role in ('owner', 'manager') where b.blocked_id = c.client_id) then
      if new.sender_id = c.client_id then raise exception 'not accepting messages'; end if;
      raise exception 'office blocked: somebody in your office blocked this person';
    end if;
    -- the client blocked the office: nobody from it writes
    if new.sender_id is distinct from c.client_id and exists (select 1 from public.user_blocks b where b.user_id = c.client_id and b.blocked_id = (select owner_id from public.companies where id = c.company_id)) then
      raise exception 'not accepting messages';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.messages_block_guard() from public, anon, authenticated;
