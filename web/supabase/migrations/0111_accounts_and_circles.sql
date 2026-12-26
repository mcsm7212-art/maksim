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
                            'expires', inv.expires_at, 'has_pro', exists (select 1 from public.pros where id = uid));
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
-- (last text: 0103)
create or replace function public.pro_verified_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'verified' and not coalesce(new.is_demo, false) and (tg_op = 'INSERT' or old.status is distinct from 'verified') then
    perform public.notify(w.user_id, format('New verified pro on NovaFides: %s.', new.display_name), '/pro/' || new.slug)
    from (select distinct s.user_id from public.saved_searches s
           where (s.trade is null or s.trade = new.trade)
             and (s.city is null or public.pro_comes_to(new, s.city))
             and s.user_id <> new.id
             -- a page that was stopped and opened again is not new for those who were told once
             and not exists (select 1 from public.notifications n where n.user_id = s.user_id and n.link = '/pro/' || new.slug and n.body like 'New verified pro on NovaFides: %')) w;
  end if;
  return new;
end;
$$;
revoke all on function public.pro_verified_notify() from public, anon, authenticated;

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
-- (last text: 0103)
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
  elsif v.status = 'yes' or v.was_yes then -- a promised job is always told about, also when it was moved since
    perform public.notify(v.to_id, public.public_name(v.from_id) || ' called off the job on ' || public.pacific_stamp(v.starts_at) || '.', '/friends/job/' || v.id);
  end if;
  -- the client of a visit was told that a second person comes: now they hear that this one does not
  if (v.status = 'yes' or v.was_yes) and v.booking_id is not null and public.is_verified_pro(v.from_id) then
    perform public.notify(b.client_id, case when b.status = 'requested' -- the pro has not said yes to the new time: nothing is promised
          then format('%s will come without %s if the visit on %s is confirmed.', public.public_name(v.from_id), public.public_name(v.to_id), public.pacific_stamp(b.starts_at))
          else format('%s will come to your visit on %s without %s.', public.public_name(v.from_id), public.pacific_stamp(b.starts_at), public.public_name(v.to_id)) end, '/orders/' || b.id)
      from public.bookings b where b.id = v.booking_id and b.pro_id = v.from_id and b.starts_at > now() and b.status in ('requested', 'confirmed', 'on_the_way', 'in_progress');
  end if;
end;
$$;
revoke all on function public.close_invite(public.job_invites, uuid, text) from public, anon, authenticated;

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
