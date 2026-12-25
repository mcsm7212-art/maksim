-- 0103: checks, answers and limits (the big check of the whole site, December 2026; goes with 0102).
--
--  1. A refusal says why and what to do next. The open visits of a pro or a company that was stopped are closed (or go back to the
--     office) and every client hears it. A corrected profile can ask for another check.
--  2. A license that the CSLB list calls ended comes back to the administrator, and "ended" is a state of its own.
--  3. The administrator hears about everything that waits: a license number, a reported review, links to other sites.
--  4. Reports are answered. A reported chat is read where it was reported; the reporter of a chat or a review hears what was
--     decided, the writer of a hidden review hears that it is hidden and why.
--  5. The technician of a company's visit can send the quote; the office may send only checked technicians; an owner who also does
--     the work stands on the own team; the company page is the owner's.
--  6. Notes name the person, the company and the day.
--  7. Photos of a client's home are public only after the client's yes.
--  8. Money: a bill above the agreed price says why; a cancelled bill that the client had paid says so; the office hears "I've paid";
--     nothing to pay is never a debt; one broken line of an old bill does not stop the reminders of all others.
--  9. People: a closed account is said, a chat without a word is no chat, streets meet under any spelling, neighbors are named by first name.
-- 10. Alerts about a new pro follow the area the pro drew, not the words typed.
-- 11. The number of finished jobs is one number everywhere.

-- 1. A refusal and what comes after it --------------------------------------------------------------------------------------

-- Notes to the administrators. The same words about the same place are not sent twice within an hour while they wait to be read.
create or replace function public.note_admins(msg text, url text) returns void
language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, body, link)
    select p.id, msg, url from public.profiles p
     where p.role = 'admin' and not exists (select 1 from public.notifications n
       where n.user_id = p.id and n.body = msg and n.link = url and n.read_at is null and n.created_at > now() - interval '1 hour');
$$;
revoke all on function public.note_admins(text, text) from public, anon, authenticated;

-- Why a profile or a company was not approved (or was stopped), and the person's "I corrected it, please look again".
create table if not exists public.refusals (
  id bigint generated always as identity primary key,
  pro_id uuid unique references public.pros(id) on delete cascade,
  company_id uuid unique references public.companies(id) on delete cascade,
  reason text not null check (char_length(reason) between 3 and 500),
  at timestamptz not null default now(),
  again_at timestamptz,
  again_words text check (char_length(again_words) <= 500),
  check ((pro_id is null) <> (company_id is null))
);
alter table public.refusals enable row level security;
revoke all on public.refusals from public, anon, authenticated;
grant select on public.refusals to authenticated;
drop policy if exists refusals_read on public.refusals;
create policy refusals_read on public.refusals for select using (pro_id = auth.uid() or (company_id is not null and public.is_company_staff(company_id)) or public.is_admin());

-- The ones there are: the reason stands in the note that was sent then.
insert into public.refusals (pro_id, reason)
  select p.id, coalesce((select case when char_length(x.t) >= 3 then x.t end from (select n.id, left(rtrim(btrim(substr(n.body, char_length('Your profile was not approved: ') + 1)), '. '), 500) as t from public.notifications n
                          where n.user_id = p.id and n.body like 'Your profile was not approved: %') x order by x.id desc limit 1), 'please contact support')
    from public.pros p where p.status = 'suspended' on conflict do nothing;
insert into public.refusals (company_id, reason)
  select c.id, coalesce((select case when char_length(x.t) >= 3 then x.t end from (select n.id, left(rtrim(btrim(substr(n.body, char_length('Your company was not approved: ') + 1)), '. '), 500) as t from public.notifications n
                          where n.user_id = c.owner_id and n.body like 'Your company was not approved: %') x order by x.id desc limit 1), 'please contact support')
    from public.companies c where c.status = 'suspended' on conflict do nothing;

-- Approved after all: the refusal is over.
create or replace function public.refusal_over() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'pros' then delete from public.refusals where pro_id = new.id; else delete from public.refusals where company_id = new.id; end if;
  return null;
end;
$$;
revoke all on function public.refusal_over() from public, anon, authenticated;
drop trigger if exists pros_refusal_over on public.pros;
create trigger pros_refusal_over after update of status on public.pros for each row when (new.status = 'verified' and old.status is distinct from new.status) execute function public.refusal_over();
drop trigger if exists companies_refusal_over on public.companies;
create trigger companies_refusal_over after update of status on public.companies for each row when (new.status = 'verified' and old.status is distinct from new.status) execute function public.refusal_over();

-- The open visits of a pro (p) or a company (c) that was stopped: nobody comes to a home in a name the site does not vouch for any
-- more. A technician's visit goes back to the office for another one; the others are closed, and each client hears it with a way
-- to another pro. Work already under way, and a visit whose day has passed (it may have been done), are left as they are.
create or replace function public.stop_visits(p uuid, c uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b public.bookings; nm text; co text; n int := 0; under int := 0; url text;
begin
  nm := case when p is not null then (select display_name from public.pros where id = p) else (select name from public.companies where id = c) end;
  perform 1 from public.bookings x where (x.pro_id = p or x.company_id = c or x.swap_proposed_pro = p) and x.status not in ('done', 'cancelled') order by x.id for update;
  update public.bookings set swap_proposed_pro = null where swap_proposed_pro = p and status not in ('done', 'cancelled');
  for b in select * from public.bookings x where (x.pro_id = p or x.company_id = c) and x.status not in ('done', 'cancelled') order by x.id loop
    if b.status = 'in_progress' then under := under + 1; continue; end if;
    if public.visit_day_passed(b.starts_at) then continue; end if;
    url := '/orders/' || b.id;
    co := case when p is not null then (select k.name from public.companies k where k.id = b.company_id and k.status = 'verified') end;
    if co is not null then
      update public.bookings set pro_id = null, status = 'assigning', chosen_by = 'office', eta_at = null, swap_proposed_pro = null where id = b.id;
      insert into public.booking_events (booking_id, actor_id, type, payload) values (b.id, null, 'tech_left', jsonb_build_object('from', p));
      perform public.notify(b.client_id, format('Your technician cannot come. %s will choose another one and confirm the time with you. You can also cancel the visit.', co), url);
      perform public.notify(m.profile_id, format('%s cannot take visits now: NovaFides stopped their page. Choose another technician for %s.', nm, public.public_name(b.client_id)), url)
        from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager');
    else
      update public.bookings set status = 'cancelled', eta_at = null, swap_proposed_pro = null where id = b.id;
      insert into public.booking_events (booking_id, actor_id, type, payload) values (b.id, null, 'status', '{"status": "cancelled", "stopped": true}');
      perform public.notify(b.client_id, case when b.starts_at is null then format('%s cannot take your job: NovaFides stopped their page. The request is closed. You can pick another pro.', nm)
        else format('%s cannot come on %s: NovaFides stopped their page. The visit is closed. You can pick another pro.', nm, public.pacific_stamp(b.starts_at)) end, url);
      if c is not null and b.pro_id is not null then
        perform public.notify(b.pro_id, case when b.starts_at is null then format('One of your jobs is closed: NovaFides stopped the page of %s.', nm)
          else format('The visit for %s is closed: NovaFides stopped the page of %s.', public.pacific_stamp(b.starts_at), nm) end, url);
      end if;
    end if;
    n := n + 1;
  end loop;
  -- a quote nobody has answered yet cannot become a visit any more
  update public.quotes set status = 'closed', decided_at = now() where pro_id = p and status = 'sent';
  return jsonb_build_object('closed', n, 'under_way', under);
end;
$$;
revoke all on function public.stop_visits(uuid, uuid) from public, anon, authenticated;

-- The administrator's "no", with a reason: to a profile or a company that waits for its check, or to one that works already.
create or replace function public.refuse_check(p_kind text, who uuid, why text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t text := rtrim(btrim(coalesce(why, '')), '. '); was text; nm text; boss uuid; r jsonb; tail text;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if char_length(t) < 3 then raise exception 'refusal: say why'; end if;
  t := left(t, 500);
  if p_kind = 'pro' then
    select status, display_name into was, nm from public.pros where id = who for no key update;
    if was is null then raise exception 'refusal: not found'; end if;
    update public.pros set status = 'suspended', online_until = null where id = who;
    insert into public.refusals (pro_id, reason) values (who, t) on conflict (pro_id) do update set reason = excluded.reason, at = now(), again_at = null, again_words = null;
    r := public.stop_visits(who, null);
  elsif p_kind = 'company' then
    select status, name, owner_id into was, nm, boss from public.companies where id = who for no key update;
    if was is null then raise exception 'refusal: not found'; end if;
    update public.companies set status = 'suspended' where id = who;
    insert into public.refusals (company_id, reason) values (who, t) on conflict (company_id) do update set reason = excluded.reason, at = now(), again_at = null, again_words = null;
    r := public.stop_visits(null, who);
  else raise exception 'refusal: not found';
  end if;
  tail := case when (r ->> 'closed')::int > 0 then ' Your open visits are closed and their clients know.' else '' end;
  perform public.notify(case when p_kind = 'pro' then who else boss end,
    case when p_kind = 'pro' and was = 'verified' then format('NovaFides stopped your page: %s.', t)
         when p_kind = 'pro' then format('Your profile was not approved: %s.', t)
         when was = 'verified' then format('NovaFides stopped the page of your company: %s.', t)
         else format('Your company was not approved: %s.', t) end || tail,
    case when p_kind = 'pro' then '/pro' else '/business' end);
  insert into public.admin_log (admin_id, action, target, note) values (auth.uid(),
    case when p_kind = 'pro' then case when was = 'verified' then 'Pro stopped' else 'Pro not approved' end
         else case when was = 'verified' then 'Company stopped' else 'Company not approved' end end, left(nm, 200), t);
  return r;
end;
$$;
revoke all on function public.refuse_check(text, uuid, text) from public, anon;
grant execute on function public.refuse_check(text, uuid, text) to authenticated;

-- "I corrected it, check again", once a day. A company goes back to the ones that wait (its page is not public meanwhile). A pro
-- stays off the site until the check (a new profile is shown to clients before it, this one was refused).
create or replace function public.ask_check(p_kind text, who uuid, words text, number text default null) returns void
language plpgsql security definer set search_path = public as $$
declare t text := left(btrim(coalesce(words, '')), 500); x public.refusals; num text := regexp_replace(coalesce(number, ''), '\D', '', 'g');
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if p_kind = 'pro' then
    select r.* into x from public.refusals r join public.pros p on p.id = r.pro_id where r.pro_id = who and who = auth.uid() and p.status = 'suspended' for update of r;
  else
    select r.* into x from public.refusals r join public.companies c on c.id = r.company_id where r.company_id = who and c.owner_id = auth.uid() and c.status = 'suspended' for update of r;
  end if;
  if x.id is null then raise exception 'check: nothing to ask'; end if;
  if x.again_at > now() - interval '1 day' then raise exception 'check: asked already'; end if;
  if char_length(t) < 5 then raise exception 'check: say what you corrected'; end if;
  if num <> '' and num !~ '^[0-9]{5,8}$' then raise exception 'license format: 5 to 8 digits'; end if;
  if p_kind = 'pro' then
    if num <> '' and num is distinct from (select p.license_no from public.pros p where p.id = who) then perform public.submit_license(num); end if;
  else
    update public.companies set license_no = case when num <> '' then num else license_no end, status = 'pending' where id = who;
  end if;
  update public.refusals set again_at = now(), again_words = t where id = x.id;
  perform public.note_admins(case when p_kind = 'pro' then 'A pro who was not approved asks for another check.' else 'A company that was not approved asks for another check.' end,
    case when p_kind = 'pro' then '/admin#refused' else '/admin#companies' end);
end;
$$;
revoke all on function public.ask_check(text, uuid, text, text) from public, anon;
grant execute on function public.ask_check(text, uuid, text, text) to authenticated;

-- A warning (/rules#limits): written to the person, kept in the journal.
create or replace function public.admin_warn(uid uuid, why text) returns void
language plpgsql security definer set search_path = public as $$
declare t text := left(rtrim(btrim(coalesce(why, '')), '. '), 500);
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if char_length(t) < 5 then raise exception 'warning: say why'; end if;
  if not exists (select 1 from public.profiles where id = uid) then raise exception 'warning: not found'; end if;
  perform public.notify(uid, format('A warning from NovaFides: %s.', t), '/rules#limits');
  insert into public.admin_log (admin_id, action, target, note) values (auth.uid(), 'Warning sent', left(public.public_name(uid), 200), t);
end;
$$;
revoke all on function public.admin_warn(uuid, text) from public, anon;
grant execute on function public.admin_warn(uuid, text) to authenticated;

-- The row of a stopped pro or company is closed to everybody else, but the client's own visits, chats and bills go on naming them.
-- Read as a column of the row (`select=*,pro_name,company_name`), so only by who may read that row.
create or replace function public.pro_name(public.bookings) returns text
language sql stable security definer set search_path = public as $$ select display_name from public.pros where id = $1.pro_id $$;
create or replace function public.pro_name(public.conversations) returns text
language sql stable security definer set search_path = public as $$ select display_name from public.pros where id = $1.pro_id $$;
create or replace function public.company_name(public.bookings) returns text
language sql stable security definer set search_path = public as $$ select name from public.companies where id = $1.company_id $$;
create or replace function public.company_name(public.conversations) returns text
language sql stable security definer set search_path = public as $$ select name from public.companies where id = $1.company_id $$;
revoke all on function public.pro_name(public.bookings), public.pro_name(public.conversations), public.company_name(public.bookings), public.company_name(public.conversations) from public, anon;
grant execute on function public.pro_name(public.bookings), public.pro_name(public.conversations), public.company_name(public.bookings), public.company_name(public.conversations) to authenticated;

-- 2. Licenses that ended ----------------------------------------------------------------------------------------------------

-- When the administrator last looked at a company's license on the CSLB site (a pro's date is pros.license_checked_at).
alter table public.companies add column if not exists license_checked_at timestamptz;

-- Checked licenses that the list of the CSLB calls ended now. A number that is not in the list says something only when the whole
-- list is there (a short one was typed in for a test). One the administrator looked at since the list came is left out, until the
-- day it runs out by the list.
create or replace function public.lapsed_licenses()
returns table (kind text, id uuid, slug text, name text, license_no text, result text, found jsonb)
language sql stable security definer set search_path = public as $$
  select x.kind, x.id, x.slug, x.name, x.license_no, x.c ->> 'result', x.c
    from (select 'pro' as kind, p.id, p.slug, p.display_name as name, p.license_no, p.license_checked_at as seen, public.cslb_check(p.license_no, p.trade) as c
            from public.pros p where p.license_status = 'verified' and coalesce(p.license_no, '') <> '' and p.status = 'verified' and not coalesce(p.is_demo, false)
          union all
          select 'company', c.id, c.slug, c.name, c.license_no, c.license_checked_at, public.cslb_check(c.license_no, c.trade)
            from public.companies c where c.status = 'verified' and coalesce(c.license_no, '') <> '') x
    cross join (select (select count(*) from (select 1 from public.cslb_licenses limit 10001) q) > 10000 as whole, (select max(updated) from public.cslb_licenses) as last) l
   where (x.c ->> 'result' = 'inactive' or (x.c ->> 'result' = 'not_found' and l.whole))
     and (x.seen is null or (x.seen at time zone 'America/Los_Angeles')::date < coalesce((x.c ->> 'list_date')::date, l.last)
          or ((x.c ->> 'expires')::date < current_date and (x.c ->> 'expires')::date >= (x.seen at time zone 'America/Los_Angeles')::date))
   order by x.name, x.id;
$$;
revoke all on function public.lapsed_licenses() from public, anon, authenticated;
create or replace function public.licenses_lapsed()
returns table (kind text, id uuid, slug text, name text, license_no text, result text, found jsonb)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  return query select * from public.lapsed_licenses();
end;
$$;
revoke all on function public.licenses_lapsed() from public, anon;
grant execute on function public.licenses_lapsed() to authenticated;

-- What the administrator saw on the CSLB site for the number the page showed: still active, or ended. An ended license closes the
-- pro's jobs that need one (they open again with the next checked number); a company whose license ended is stopped, because it
-- cannot send technicians without one.
create or replace function public.license_decide(p_kind text, who uuid, num text, gone boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare nm text; r jsonb := '{}';
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if p_kind = 'pro' then
    select display_name into nm from public.pros where id = who and license_no = num and license_status = 'verified' for no key update;
  else
    select name into nm from public.companies where id = who and license_no = num and status = 'verified' for no key update;
  end if;
  if nm is null then raise exception 'license changed: look at it again'; end if;
  if not gone then
    if p_kind = 'pro' then update public.pros set license_checked_at = now() where id = who; else update public.companies set license_checked_at = now() where id = who; end if;
    insert into public.admin_log (admin_id, action, target, note) values (auth.uid(), 'License still active', left(nm, 200), num);
    return r;
  end if;
  if p_kind = 'company' then return public.refuse_check('company', who, format('the CSLB license #%s is not active in the official list', num)); end if;
  update public.pros set license_status = 'expired', license_checked_at = now() where id = who;
  -- a checked company's license may still cover this pro
  if public.pro_license_no(who) is null then
    update public.pro_services ps set active = false, needs_approval = true from public.services s
     where ps.pro_id = who and s.id = ps.service_id and ps.active and (s.needs_permit or coalesce(nullif(ps.price, 0), (s.price_low + s.price_high) / 2) >= 1000);
    update public.pro_custom_services set needs_approval = true where pro_id = who and price >= 1000;
  end if;
  perform public.notify(who, format('Your CSLB license #%s is not active in the official list. Jobs of $1,000 or more and jobs with a permit are closed until you send an active number.', num), '/account/profile#license');
  insert into public.admin_log (admin_id, action, target, note) values (auth.uid(), 'License ended', left(nm, 200), num);
  return r;
end;
$$;
revoke all on function public.license_decide(text, uuid, text, boolean) from public, anon;
grant execute on function public.license_decide(text, uuid, text, boolean) to authenticated;

-- With the daily notes: the administrator hears about ended licenses at most once in 30 days (they stand on the page meanwhile).
create or replace function public.license_upkeep() returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.lapsed_licenses())
     and not exists (select 1 from public.notifications n join public.profiles p on p.id = n.user_id and p.role = 'admin'
                      where n.link = '/admin#lapsed' and n.created_at > now() - interval '30 days') then
    perform public.note_admins('A CSLB license on the site may have ended. Look at it.', '/admin#lapsed');
  end if;
end;
$$;
revoke all on function public.license_upkeep() from public, anon, authenticated;

-- (last text: 0101)
create or replace function public.send_waiting_notes() returns int
language plpgsql security definer set search_path = public as $$
declare w record; n int; newest timestamptz; sent int := 0;
begin
  perform public.license_upkeep();
  -- pros at work now (not on a pause, not stopped)
  for w in select p.id from public.pros p where p.status = 'verified' and not coalesce(p.is_demo, false) and public.pro_accepting(p.id)
             and not public.note_off(p.id, '/questions?show=trade', '1 question waits for an answer in your trade.') order by p.id loop
    select count(*), max(q.created_at) into n, newest from public.waiting_for(w.id) q;
    sent := sent + public.note_waiting(w.id, '/questions?show=trade', case when n = 1 then '1 question waits for an answer in your trade.' else n || ' questions wait for an answer in your trade.' end, newest);
  end loop;
  -- neighbors, about the questions of the last two weeks they have not answered
  for w in select s.user_id as id, s.city from public.neighbor_settings s where s.open and public.open_neighbor(s.user_id)
             and (exists (select 1 from public.neighbor_asks k where lower(k.city) = lower(s.city) and k.hidden_at is null and k.found_at is null and k.created_at > now() - interval '14 days')
               or exists (select 1 from public.notifications t where t.user_id = s.user_id and t.link = '/neighbors' and t.read_at is null))
             and not public.note_off(s.user_id, '/neighbors', '1 neighbor asks whom you recommend.') order by s.user_id loop
    select count(*), max(a.newest) into n, newest from (select k.user_id, max(k.created_at) as newest from public.neighbor_asks k
      where lower(k.city) = lower(w.city) and k.hidden_at is null and k.found_at is null and k.created_at > now() - interval '14 days' and k.user_id <> w.id
        and not exists (select 1 from public.neighbor_recs r where r.ask_id = k.id and r.user_id = w.id) group by k.user_id) a
     where public.city_neighbors(w.id, a.user_id);
    sent := sent + public.note_waiting(w.id, '/neighbors', case when n = 1 then '1 neighbor asks whom you recommend.' else n || ' neighbors ask whom you recommend.' end, newest);
  end loop;
  return sent;
end;
$$;

-- 3. What waits for the administrator --------------------------------------------------------------------------------------------

-- A license number or links to other sites sent by a pro who works already (a new pro's are looked at with the profile).
create or replace function public.pro_checks_note() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status <> 'verified' or coalesce(new.is_demo, false) or public.is_admin() then return null; end if;
  if new.license_status = 'pending' and (old.license_status is distinct from 'pending' or new.license_no is distinct from old.license_no) then
    perform public.note_admins('A pro sent a license number to check.', '/admin#licenses');
  end if;
  if new.ext_links is distinct from old.ext_links and new.ext_links <> '{}'::jsonb then
    perform public.note_admins('A pro added profiles on other sites to check.', '/admin#links');
  end if;
  return null;
end;
$$;
revoke all on function public.pro_checks_note() from public, anon, authenticated;
drop trigger if exists pros_checks_note on public.pros;
create trigger pros_checks_note after update of license_no, license_status, ext_links on public.pros for each row execute function public.pro_checks_note();

create or replace function public.review_report_note() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.note_admins('New report: a review.', '/admin#review-reports');
  return null;
end;
$$;
revoke all on function public.review_report_note() from public, anon, authenticated;
drop trigger if exists review_reports_note on public.review_reports;
create trigger review_reports_note after insert on public.review_reports for each row execute function public.review_report_note();

-- The administrator's word to a person opens the place it speaks about (last text: 0004, always /account).
drop function if exists public.admin_notify(uuid, text);
create or replace function public.admin_notify(uid uuid, msg text, link text default '/account') returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  perform public.notify(uid, msg, case when admin_notify.link ~ '^/(?!/)[A-Za-z0-9/_#?=&.-]*$' then admin_notify.link else '/account' end);
end;
$$;
revoke all on function public.admin_notify(uuid, text, text) from public, anon;
grant execute on function public.admin_notify(uuid, text, text) to authenticated;

-- 4. Reports are answered -----------------------------------------------------------------------------------------------------

-- The chat a report came from, for the administrators only: the last hundred messages, the newest first. "reporter" is the side
-- that reported (a company's office is one side, whoever of it wrote).
create or replace function public.admin_report_chat(r_id bigint)
returns table (at timestamptz, who text, body text, photo_url text)
language plpgsql stable security definer set search_path = public as $$
declare r public.user_reports; c public.conversations;
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  select * into r from public.user_reports where id = r_id and what = 'chat';
  select * into c from public.conversations where id = r.conversation_id;
  if c.id is null then return; end if;
  return query
    select m.created_at, case when m.auto then 'auto' when (m.sender_id = c.client_id) = (r.reporter_id = c.client_id) then 'reporter' else 'other' end, m.body, m.photo_url
      from public.messages m where m.conversation_id = c.id order by m.created_at desc, m.id desc limit 100;
end;
$$;
revoke all on function public.admin_report_chat(bigint) from public, anon;
grant execute on function public.admin_report_chat(bigint) to authenticated;

create or replace function public.close_chat_report(r_id bigint, words text) returns void
language plpgsql security definer set search_path = public as $$
declare t text := left(btrim(coalesce(words, '')), 500); r public.user_reports;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if char_length(t) < 5 then raise exception 'report: say what you decided'; end if;
  update public.user_reports set status = 'closed', resolution = t where id = r_id and what = 'chat' and status = 'open' returning * into r;
  if r.id is null then raise exception 'report: closed already'; end if;
  perform public.notify(r.reporter_id, format('The NovaFides team answered your report about the chat with %s.', public.public_name(r.target_id)),
    case when r.conversation_id is null then '/account/notifications' else '/messages/' || r.conversation_id end);
  insert into public.admin_log (admin_id, action, target, note) values (auth.uid(), 'Chat report closed', 'report ' || r_id, t);
end;
$$;
revoke all on function public.close_chat_report(bigint, text) from public, anon;
grant execute on function public.close_chat_report(bigint, text) to authenticated;

-- The person's own last report about this chat, with the answer: shown in the chat.
create or replace function public.my_chat_report(conv uuid) returns table (status text, resolution text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select r.status, r.resolution, r.created_at from public.user_reports r
   where r.conversation_id = conv and r.reporter_id = auth.uid() and r.what = 'chat' order by r.id desc limit 1;
$$;
revoke all on function public.my_chat_report(uuid) from public, anon;
grant execute on function public.my_chat_report(uuid) to authenticated;

-- Reported reviews: the answer goes back to the one who reported, the reason to the one who wrote.
alter table public.review_reports add column if not exists answer text check (char_length(answer) <= 500), add column if not exists decided_at timestamptz;
alter table public.reviews add column if not exists hidden_reason text
  check (hidden_reason in ('not_a_customer', 'extortion', 'abuse', 'personal_data', 'competitor', 'other'));
drop policy if exists reports_mine on public.review_reports;
create policy reports_mine on public.review_reports for select using (reporter_id = auth.uid());

-- Where the one who reported a review reads it: the pro among their reviews, the office on its page, anybody else on their order.
create or replace function public.review_place(rv public.reviews, uid uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when rv.pro_id = uid then '/account/reviews'
              when exists (select 1 from public.company_members m where m.company_id = rv.company_id and m.profile_id = uid and m.role in ('owner', 'manager')) then '/business#reviews'
              when rv.client_id = uid then '/orders/' || rv.booking_id else '/account/notifications' end;
$$;
revoke all on function public.review_place(public.reviews, uuid) from public, anon, authenticated;

-- (last text: 0077) With the reason: the report's own, or the one the administrator picks.
drop function if exists public.admin_review_hide(uuid, bigint);
create or replace function public.admin_review_hide(rid uuid, report bigint default null, why text default null, words text default null) returns void
language plpgsql security definer set search_path = public as $$
declare rv public.reviews; x record; t text := nullif(left(btrim(coalesce(words, '')), 500), ''); reason text; nm text;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  reason := coalesce(why, (select q.reason from public.review_reports q where q.id = report and q.review_id = rid));
  if reason is null or reason not in ('not_a_customer', 'extortion', 'abuse', 'personal_data', 'competitor', 'other') then raise exception 'review: pick a reason'; end if;
  select * into rv from public.reviews where id = rid for update;
  if rv.id is null then raise exception 'no such review'; end if;
  update public.reviews set hidden = true, hidden_reason = reason, weight_by_admin = weight_by_admin or needs_review, needs_review = false where id = rid;
  for x in update public.review_reports set status = 'upheld', answer = t, decided_at = now() where review_id = rid and (status = 'open' or id = report) returning reporter_id loop
    perform public.notify(x.reporter_id, format('The review from %s that you reported is hidden now.', rv.author_name), public.review_place(rv, x.reporter_id));
  end loop;
  if rv.hidden then return; end if; -- hidden before: its writer knows
  nm := coalesce(public.public_name(rv.pro_id), 'the pro');
  perform public.notify(rv.client_id, format(case reason
      when 'not_a_customer' then 'Your review of %s is hidden: it does not come from a customer of this pro.'
      when 'extortion' then 'Your review of %s is hidden: it was used to ask for money or a discount.'
      when 'abuse' then 'Your review of %s is hidden: it has insults or threats.'
      when 'personal_data' then 'Your review of %s is hidden: it shows private data.'
      when 'competitor' then 'Your review of %s is hidden: it comes from a competitor of this pro.'
      else 'Your review of %s is hidden: it breaks the rules of the site.' end, nm), '/orders/' || rv.booking_id);
end;
$$;
revoke all on function public.admin_review_hide(uuid, bigint, text, text) from public, anon;
grant execute on function public.admin_review_hide(uuid, bigint, text, text) to authenticated;

create or replace function public.admin_review_keep(report bigint, words text default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare q public.review_reports; rv public.reviews;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  update public.review_reports set status = 'rejected', answer = nullif(left(btrim(coalesce(words, '')), 500), ''), decided_at = now()
   where id = report and status = 'open' returning * into q;
  if q.id is null then return false; end if; -- decided already in another tab
  select * into rv from public.reviews where id = q.review_id;
  perform public.notify(q.reporter_id, format('We looked at the review from %s that you reported: it stays.', rv.author_name), public.review_place(rv, q.reporter_id));
  return true;
end;
$$;
revoke all on function public.admin_review_keep(bigint, text) from public, anon;
grant execute on function public.admin_review_keep(bigint, text) to authenticated;

-- 5. The company ------------------------------------------------------------------------------------------------------------------

-- (last text: 0088)
create or replace function public.office_assign(b_id uuid, new_pro uuid, new_start timestamptz, seen_start timestamptz default null,
  seen_pro text default null) returns text
language plpgsql security definer set search_path = public as $$
declare b public.bookings; tech_name text; old_name text; co text; waits boolean; same boolean; t timestamptz; asked boolean;
begin
  -- The technician's row is held first (for share), then the visit's, in the order company_remove_member takes them
  -- (the technician's row, then their visits): taking them off the team at this moment waits for this and then gives
  -- the job back to the office, or this waits for the removal and is refused. In the other order each could hold what
  -- the other needs, and the database cancelled one of the two as a deadlock.
  perform 1 from public.pros where id = new_pro for share;
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or b.company_id is null or not public.is_company_staff(b.company_id) then
    raise exception 'not allowed';
  end if;
  if b.status in ('done', 'cancelled') then raise exception 'this job is closed'; end if;
  -- The technician on the way or at work stays: a change then put the job back to "confirmed" in the middle of the visit.
  if b.status in ('on_the_way', 'in_progress') then raise exception 'too late to change the technician: the visit is under way'; end if;
  -- The technician the page showed (seen_pro: '' for none; a page from before this rule sends nothing): another office
  -- user, or the client's yes to a proposal, may have changed it since, and a save from the old page would undo that
  -- unseen (two managers assigning the same waiting visit: the second one replaced the first one's technician).
  if seen_pro is not null and coalesce(b.pro_id::text, '') <> seen_pro then
    raise exception '%', case when b.pro_id is null then 'technician changed: no technician is on this visit now'
      else 'technician changed: another technician is on this visit now' end;
  end if;
  -- (Their row is held since the start, so they stay on the team until the job is given.)
  if not exists (select 1 from public.pros p where p.id = new_pro and p.company_id = b.company_id) then
    raise exception 'technician is not on this company team';
  end if;
  select display_name into tech_name from public.pros where id = new_pro;
  if exists (select 1 from public.pros p where p.id = new_pro and p.status = 'suspended') then
    raise exception 'technician unavailable: % cannot take jobs now', tech_name;
  end if;
  -- The office sends only a person whom NovaFides has checked (0103; until now only the list on the page left the others out).
  -- One who is on the visit already keeps it: the client chose them, and the office may set another time.
  if new_pro is distinct from b.pro_id and exists (select 1 from public.pros p where p.id = new_pro and p.status <> 'verified') then
    raise exception 'technician not checked: NovaFides has not checked % yet', tech_name;
  end if;
  select display_name into old_name from public.pros where id = b.pro_id;
  select coalesce(name, 'The office') into co from public.companies where id = b.company_id;
  same := b.pro_id is not null and new_pro = b.pro_id;
  -- The client asked the office for another technician (ask_other_tech): the office's pick applies at once, with no
  -- second approval from the client.
  asked := exists (select 1 from public.office_requests r where r.booking_id = b_id and r.kind = 'other_tech' and r.closed_at is null);

  if b.pro_id is not null and b.chosen_by = 'client' and not asked then
    if same then raise exception 'same technician: pick another technician'; end if;
    -- The proposal keeps the client's time, so only the time the office saw (the client may have moved the visit, or
    -- picked one while the page showed none: a job from a quote waits for its time).
    if b.starts_at is distinct from seen_start then
      raise exception '%', case when seen_start is null or b.starts_at is null then 'time changed: the visit time changed meanwhile'
        else 'time changed: the client moved this visit' end;
    end if;
    -- The proposal keeps the client's time: a request nobody confirmed an hour before it is closing.
    if b.status = 'requested' and b.starts_at is not null and b.starts_at <= now() + interval '1 hour' then
      raise exception 'request closed: nobody confirmed this request an hour before the visit';
    end if;
    -- The client keeps their time, so the proposed technician must be free then (else the client's yes would fail).
    if public.pro_busy_at(new_pro, b.starts_at) then raise exception 'technician busy: % has that time blocked in their calendar', tech_name; end if;
    if b.starts_at is not null and exists (select 1 from public.bookings o where o.pro_id = new_pro and o.id <> b_id
         and o.status not in ('cancelled', 'done') and o.starts_at is not null and public.visit_range(o.starts_at) && public.visit_range(b.starts_at)) then
      raise exception 'bookings_no_overlap: % already has a visit at that time', tech_name;
    end if;
    update public.bookings set swap_proposed_pro = new_pro where id = b_id;
    insert into public.booking_events (booking_id, actor_id, type, payload)
      values (b_id, auth.uid(), 'swap_proposed', jsonb_build_object('from', b.pro_id, 'to', new_pro));
    -- The note opens the order, where the client answers (and so it also goes by email: notes that open /account do not).
    perform public.notify(b.client_id, format('%s asks to change your technician to %s. Your approval is needed.', co, tech_name), '/orders/' || b_id);
    return 'proposed';
  end if;

  -- A job from an accepted quote whose client has not given the time and address yet (the technician left before
  -- that) waits for them again, so the client can still pick them (and the time stays empty until then);
  -- otherwise the visit is confirmed, and a confirmed visit needs its arrival time, in the future.
  waits := b.quote_id is not null and coalesce(trim(b.address), '') = '';
  if same and (waits or new_start is null or new_start = b.starts_at) then
    raise exception 'same technician: pick another technician or a new arrival time';
  end if;
  if not waits then
    -- A new time from a page that showed another time (another office user or the client changed it meanwhile) would
    -- replace that change unseen.
    if new_start is not null and new_start is distinct from b.starts_at and seen_pro is not null and seen_start is distinct from b.starts_at then
      raise exception 'time changed: the visit time changed meanwhile';
    end if;
    if coalesce(new_start, b.starts_at) is null then raise exception 'arrival time: pick the arrival time'; end if;
    if coalesce(new_start, b.starts_at) < now() then raise exception 'visit time: pick a time in the future'; end if;
    -- Keeping the time the client asked for confirms their request (an office-chosen visit the client moved waits as
    -- "requested", like any other; a visit waits for a technician as "assigning", also after its technician left the
    -- company): only the time the office saw, and a request only before it closed.
    if b.status in ('requested', 'assigning') and b.starts_at is not null and (new_start is null or new_start = b.starts_at) then
      if seen_start is distinct from b.starts_at then raise exception 'time changed: the client moved this visit'; end if;
      if b.status = 'requested' and b.starts_at <= now() + interval '1 hour' then
        raise exception 'too late to confirm: the request closed an hour before the visit';
      end if;
    end if;
    -- Any other visit keeps its time too only as the page showed it (another office user may have set a new one, or
    -- the client picked one while the page showed none).
    if b.starts_at is not null and (new_start is null or new_start = b.starts_at) and seen_start is distinct from b.starts_at then
      raise exception 'time changed: the visit time changed meanwhile';
    end if;
    if public.pro_busy_at(new_pro, coalesce(new_start, b.starts_at)) then
      raise exception 'technician busy: % has that time blocked in their calendar', tech_name;
    end if;
  end if;
  t := case when waits then null else coalesce(new_start, b.starts_at) end;
  update public.bookings
     set pro_id = new_pro, starts_at = t,
         status = case when waits then 'needs_time' else 'confirmed' end,
         chosen_by = 'office', swap_proposed_pro = null
   where id = b_id;
  if same then
    insert into public.booking_events (booking_id, actor_id, type, payload)
      values (b_id, auth.uid(), 'office_time', jsonb_build_object('from', b.starts_at, 'to', t));
    perform public.notify(b.client_id, format('%s set a new arrival time for your visit: %s.', co, public.pacific_stamp(t)), '/orders/' || b_id);
    perform public.notify(new_pro, format('%s set a new arrival time for your visit: %s.', co, public.pacific_stamp(t)), '/orders/' || b_id);
    return 'time_set';
  end if;
  insert into public.booking_events (booking_id, actor_id, type, payload)
    values (b_id, auth.uid(), case when b.pro_id is null then 'assigned' else 'reassigned' end,
            jsonb_build_object('from', b.pro_id, 'to', new_pro));
  perform public.notify(b.client_id,
    case when b.pro_id is null and t is null then format('%s assigned %s to your visit.', co, tech_name)
         when b.pro_id is null then format('%s assigned %s to your visit for %s.', co, tech_name, public.pacific_stamp(t))
         when t is null then format('%s changed your technician: %s → %s.', co, old_name, tech_name)
         else format('%s changed your technician: %s → %s. The visit: %s.', co, old_name, tech_name, public.pacific_stamp(t)) end,
    '/orders/' || b_id);
  perform public.notify(new_pro, case when t is null then format('%s assigned you a job with %s.', co, public.public_name(b.client_id))
    else format('%s assigned you a visit with %s for %s.', co, public.public_name(b.client_id), public.pacific_stamp(t)) end, '/orders/' || b_id);
  -- The technician taken off the visit hears it too (the job only left their list).
  if b.pro_id is not null then
    perform public.notify(b.pro_id, case when b.starts_at is null then format('%s gave one of your jobs to another technician.', co)
      else format('%s gave your visit for %s to another technician.', co, public.pacific_stamp(b.starts_at)) end, '/pro');
  end if;
  return case when b.pro_id is null then 'assigned' else 'reassigned' end;
end;
$$;

-- (last text: 0074)
create or replace function public.answer_swap(b_id uuid, accept boolean, shown_pro uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; co text; me text := public.public_name(auth.uid());
begin
  -- A yes holds the row of the technician it names first (for share) and then the visit's, in the order
  -- company_remove_member takes them (the technician's row, then their visits and the proposals of them): a yes at the
  -- moment that technician leaves waits for the removal and hears that the proposal ended, and neither waits for what
  -- the other holds (in the other order the database cancelled one of the two as a deadlock).
  if accept and shown_pro is not null then perform 1 from public.pros where id = shown_pro for share; end if;
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or b.client_id is distinct from auth.uid() then raise exception 'not allowed'; end if;
  if b.status in ('done', 'cancelled') then raise exception 'this job is closed'; end if;
  if b.status in ('on_the_way', 'in_progress') then raise exception 'too late to change the technician: the visit is under way'; end if;
  -- A request nobody confirmed an hour before its time is closing (booking_upkeep cancels it): no yes to a new
  -- technician then (a no only clears the proposal).
  if accept and b.status = 'requested' and b.starts_at is not null and b.starts_at <= now() + interval '1 hour' then
    raise exception 'request closed: nobody confirmed this request an hour before the visit';
  end if;
  if b.swap_proposed_pro is null then raise exception 'no proposal: the office withdrew it or chose another way'; end if;
  if shown_pro is distinct from b.swap_proposed_pro then
    raise exception 'the proposal changed: the office proposed another technician';
  end if;
  -- Only a technician of the company that runs the job can be proposed (office_assign checks the same), and not one
  -- suspended since the proposal (the row is held since the start: it is the one the answer named).
  if accept and (b.company_id is null or not exists (select 1 from public.pros p where p.id = b.swap_proposed_pro and p.company_id = b.company_id)) then
    raise exception 'not allowed';
  end if;
  if accept and exists (select 1 from public.pros p where p.id = b.swap_proposed_pro and p.status <> 'verified') then
    raise exception 'technician unavailable: the proposed technician cannot take jobs now';
  end if;
  if accept and public.pro_busy_at(b.swap_proposed_pro, b.starts_at) then
    raise exception 'technician busy: the proposed technician has that time blocked in their calendar';
  end if;
  if accept then
    update public.bookings set pro_id = b.swap_proposed_pro, swap_proposed_pro = null where id = b_id;
    perform public.notify(b.swap_proposed_pro, case when b.starts_at is null then format('%s accepted you for a job.', me)
      when b.status = 'requested' then format('%s accepted you for the visit on %s. Please confirm it.', me, public.pacific_stamp(b.starts_at))
      else format('%s accepted you for the visit on %s.', me, public.pacific_stamp(b.starts_at)) end, '/orders/' || b_id);
    -- The technician taken off the visit hears it too, as when the office changes the technician itself (the job only
    -- left their list, and they might still drive there).
    if b.pro_id is not null then
      select coalesce(name, 'The office') into co from public.companies where id = b.company_id;
      perform public.notify(b.pro_id, case when b.starts_at is null then format('%s gave one of your jobs to another technician.', co)
        else format('%s gave your visit for %s to another technician.', co, public.pacific_stamp(b.starts_at)) end, '/pro');
    end if;
  else
    update public.bookings set swap_proposed_pro = null where id = b_id;
  end if;
  insert into public.booking_events (booking_id, actor_id, type, payload)
    values (b_id, auth.uid(), case when accept then 'swap_accepted' else 'swap_declined' end, '{}');
  if b.company_id is not null then
    perform public.notify(m.profile_id, case
        when accept and b.starts_at is null then format('%s agreed: %s takes the job.', me, public.public_name(b.swap_proposed_pro))
        when accept then format('%s agreed: %s comes to the visit on %s.', me, public.public_name(b.swap_proposed_pro), public.pacific_stamp(b.starts_at))
        when b.starts_at is null then format('%s kept %s for the job.', me, public.public_name(b.pro_id))
        else format('%s kept %s for the visit on %s.', me, public.public_name(b.pro_id), public.pacific_stamp(b.starts_at)) end, '/orders/' || b_id)
      from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager');
  end if;
end;
$$;

-- (last text: 0073)
create or replace function public.booking_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare co text;
begin
  insert into public.booking_events (booking_id, actor_id, type) values (new.id, new.client_id, 'created');
  if new.pro_id is not null and new.status = 'requested' then
    perform public.notify(new.pro_id, case when new.starts_at is null then 'New booking request.'
      else format('New booking request from %s for %s.', public.public_name(new.client_id), public.pacific_stamp(new.starts_at)) end,
      '/orders/' || new.id);
  end if;
  if new.company_id is not null then
    perform public.notify(m.profile_id, case
        when new.pro_id is null then format('New visit request from %s: choose a technician.', public.public_name(new.client_id))
        when new.starts_at is null then format('New job from %s for %s.', public.public_name(new.client_id), public.public_name(new.pro_id))
        else format('New booking from %s for %s on %s.', public.public_name(new.client_id), public.public_name(new.pro_id), public.pacific_stamp(new.starts_at)) end, '/orders/' || new.id)
      from public.company_members m where m.company_id = new.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from new.pro_id;
  end if;
  -- The client's receipt: what went where. For a guest it is also the way back to the order.
  if new.status = 'requested' and new.pro_id is not null and new.starts_at is not null then
    perform public.notify(new.client_id, format('Request sent to %s for %s. It is not confirmed yet: you will get a notification when they confirm.',
      public.public_name(new.pro_id), public.pacific_stamp(new.starts_at)), '/orders/' || new.id);
  elsif new.status = 'assigning' and new.company_id is not null then
    select name into co from public.companies where id = new.company_id;
    perform public.notify(new.client_id, format('Request sent to %s. The office will choose your technician.', coalesce(co, 'the company')), '/orders/' || new.id);
  end if;
  return new;
end;
$$;

-- (last text: 0088)
create or replace function public.set_booking_time(b_id uuid, starts timestamptz, addr text) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; why text;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or b.client_id is distinct from auth.uid() then raise exception 'not your job'; end if;
  if b.status <> 'needs_time' then raise exception 'time already set'; end if;
  if char_length(coalesce(trim(addr), '')) < 5 then raise exception 'enter the job address'; end if;
  if b.pro_id is not null then
    why := public.visit_time_problem(b.pro_id, starts);
    if why is not null then raise exception 'visit time: %', why; end if;
  elsif starts is null or starts < now() + interval '1 hour' then
    raise exception 'visit time: pick a time in the future';
  end if;
  -- The license may have lapsed since the quote was accepted (or the technician left the company).
  if b.pro_id is not null and not public.pro_works_licensed(b.pro_id) and public.booking_job_needs_license(b.pro_id, b) then
    raise exception 'license needed: this pro has no valid CSLB license for this job now';
  end if;
  update public.bookings set starts_at = starts, address = trim(addr), status = 'requested' where id = b_id;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'time_set', jsonb_build_object('starts_at', starts));
  perform public.notify(b.pro_id, format('%s picked a time: %s. Please confirm the visit.', public.public_name(b.client_id), public.pacific_stamp(starts)), '/orders/' || b_id);
  if b.company_id is not null then
    perform public.notify(m.profile_id, format('%s picked a time for the job: %s. The visit needs a confirmation.',
        public.public_name(b.client_id), public.pacific_stamp(starts)), '/business#jobs')
      from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from b.pro_id;
  end if;
end;
$$;

-- (last text: 0091)
create or replace function public.open_job_chat(b_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare b public.bookings; cid uuid;
begin
  select * into b from public.bookings where id = b_id;
  if auth.uid() is null or b.id is null or b.pro_id is distinct from auth.uid() or b.client_id = b.pro_id then raise exception 'not your job'; end if;
  if b.status in ('done', 'cancelled') then raise exception 'this job is closed'; end if;
  -- The client of a company's visit talks with its office (0088). Once the visit is confirmed, the technician who does the work opens
  -- the job's chat to agree on the price: a quote goes out in a chat, and the site promises one before the work starts (0103).
  if b.company_id is not null and b.status not in ('confirmed', 'on_the_way', 'in_progress') then raise exception 'company job: its client writes to the office'; end if;
  select c.id into cid from public.conversations c where c.client_id = b.client_id and c.pro_id = b.pro_id and c.company_id is null and c.peer_id is null;
  if cid is not null then return cid; end if;
  if public.account_closed(b.client_id) then raise exception 'account closed: this client closed the account'; end if;
  -- A profile that was not approved takes no new visit (0088), so a request it cannot confirm opens no chat. A visit
  -- agreed before that goes on, with its chat.
  if b.status = 'requested' and exists (select 1 from public.pros p where p.id = b.pro_id and p.status = 'suspended') then
    raise exception 'page not approved: this profile takes no new visits now';
  end if;
  -- Blocked, either way. The table's own guard asks only whether the pro blocked the client, because until now only the
  -- client opened a chat. The pro hears the same words as when a message is refused, never "the client blocked you".
  if exists (select 1 from public.user_blocks u where u.user_id = b.client_id and u.blocked_id = b.pro_id) then raise exception 'not accepting messages'; end if;
  if exists (select 1 from public.user_blocks u where u.user_id = b.pro_id and u.blocked_id = b.client_id) then raise exception 'you blocked this client'; end if;
  insert into public.conversations (client_id, pro_id) values (b.client_id, b.pro_id) on conflict do nothing returning id into cid;
  -- A second tap, or the client writing at the same moment, made it first: the same chat for both.
  if cid is null then
    select c.id into cid from public.conversations c where c.client_id = b.client_id and c.pro_id = b.pro_id and c.company_id is null and c.peer_id is null;
  end if;
  return cid;
end;
$$;

-- (last text: 0078)
CREATE OR REPLACE FUNCTION public.accept_quote(q_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare q public.quotes; b public.bookings; b_id uuid; bk uuid; who uuid; lic boolean; qp uuid;
begin
  select booking_id, client_id, pro_id into bk, who, qp from public.quotes where id = q_id;
  if auth.uid() is null or who is distinct from auth.uid() then raise exception 'not your quote'; end if;
  if bk is not null then
    select * into b from public.bookings where id = bk for update;
  else
    -- A new job takes the pro's team as it is when the job is made (booking_before_insert). The pro's row is held
    -- (for share) until then, before the quote's, so a move to another team (accept_invite takes the pro's row first)
    -- waits for this step, or this step waits for the move and then checks the new team's license.
    perform 1 from public.pros where id = qp for share;
  end if;
  select * into q from public.quotes where id = q_id for update;
  if q.id is null or q.client_id is distinct from auth.uid() then raise exception 'not your quote'; end if;
  -- accepted meanwhile (a new job was made for it): no longer open
  if q.status <> 'sent' or q.booking_id is distinct from bk then raise exception 'quote is no longer open'; end if;
  if q.valid_until is not null and q.valid_until < (now() at time zone 'America/Los_Angeles')::date then raise exception 'quote expired'; end if;
  if q.booking_id is not null then
    if b.id is null or b.client_id is distinct from q.client_id or b.pro_id is distinct from q.pro_id
       or b.status in ('done', 'cancelled') then
      raise exception 'quote is no longer open';
    end if;
  end if;
  -- The license that covers the job: a booked job's (job_licensed, 0076), else the pro's (the new job becomes their
  -- company's job when NovaFides checked the company).
  lic := case when b.id is not null then public.job_licensed(q.pro_id, b) else public.pro_works_licensed(q.pro_id) end;
  if not lic
     and (q.total >= 1000 or coalesce(q.permit, false)
          or coalesce((select s.needs_permit from public.services s where s.id = q.service_id), false)
          or (b.id is not null and public.booking_permit_job(b))) then
    raise exception 'license needed: this pro has no valid CSLB license for this job now';
  end if;
  -- The client saw the license the quote names. When another one covers the job now (the pro moved to another
  -- company before the client accepted, or the company's license lapsed and the pro's own covers the job), the pro
  -- sends a new quote first.
  if q.pro_license is not null and lic
     and q.pro_license is distinct from (case when b.id is not null then public.job_license_no(q.pro_id, b)
                                              else public.new_job_license_no(q.pro_id) end) then
    raise exception 'license lapsed: the CSLB license this quote was sent under does not cover this job now';
  end if;
  if q.pro_license is not null and not lic
     and q.service_id is null and q.permit is distinct from false then
    raise exception 'license lapsed: this quote was sent under a CSLB license that is not valid now';
  end if;
  if q.booking_id is null then
    -- The booking takes the quote's total as its price (booking_before_insert trusts a quote only from here).
    perform set_config('nf.accepting_quote', q.id::text, true);
    insert into public.bookings (client_id, pro_id, service_id, status, chosen_by, price_estimate, quote_id)
      values (q.client_id, q.pro_id, q.service_id, 'needs_time', 'client', q.total, q.id) returning id into b_id;
    perform set_config('nf.accepting_quote', '', true);
  else
    b_id := q.booking_id;
    update public.quotes set status = 'replaced', decided_at = now() where booking_id = b_id and status = 'accepted';
    update public.bookings set price_estimate = q.total, quote_id = q.id where id = b_id;
  end if;
  update public.quotes set status = 'accepted', decided_at = now(), booking_id = b_id where id = q_id;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'quote_accepted', jsonb_build_object('quote', q_id, 'total', q.total, 'version', q.version));
  perform public.notify(q.pro_id, format('%s accepted your quote ($%s).', public.public_name(auth.uid()), to_char(q.total, 'FM999G999G990D00')), '/orders/' || b_id);
  -- the office of a company's job hears the price its technician agreed on
  perform public.notify(m.profile_id, format('%s accepted the quote of %s ($%s).', public.public_name(auth.uid()), public.public_name(q.pro_id), to_char(q.total, 'FM999G999G990D00')), '/orders/' || b_id)
    from public.bookings x join public.company_members m on m.company_id = x.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from q.pro_id
   where x.id = b_id;
  return b_id;
end;
$function$;

-- An owner or a manager who also does the work: the own pro page joins the own team ("I also take visits"), so the office can give
-- it visits and the company page names it. Leaving waits until its visits of the company are over.
create or replace function public.join_own_team(c_id uuid, join_it boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); p public.pros;
begin
  if me is null or not public.is_company_staff(c_id) then raise exception 'not allowed'; end if;
  select * into p from public.pros where id = me for no key update;
  if p.id is null then raise exception 'own team: no pro page'; end if;
  if join_it then
    if p.company_id = c_id then return; end if;
    if p.company_id is not null then raise exception 'own team: on another team'; end if;
    if p.status <> 'verified' then raise exception 'own team: your page is not checked yet'; end if;
    if not public.company_license_ok(c_id) then raise exception 'own team: the company is not checked yet'; end if;
    update public.pros set company_id = c_id where id = me;
    -- as for a technician who joins: jobs that waited for a license are covered now
    if public.pro_license_no(me) is not null then
      update public.pro_services set active = true, needs_approval = false where pro_id = me and needs_approval;
      update public.pro_custom_services set needs_approval = false where pro_id = me and needs_approval;
    end if;
  elsif p.company_id = c_id then
    if exists (select 1 from public.bookings b where b.company_id = c_id and b.pro_id = me and b.status not in ('done', 'cancelled')) then raise exception 'own team: open visits'; end if;
    update public.bookings set swap_proposed_pro = null where company_id = c_id and swap_proposed_pro = me;
    update public.pros set company_id = null where id = me;
  end if;
end;
$$;
revoke all on function public.join_own_team(uuid, boolean) from public, anon;
grant execute on function public.join_own_team(uuid, boolean) to authenticated;

-- The company page belongs to its owner (Team says so); the limits of its form stand in the database too.
drop policy if exists companies_update on public.companies;
create policy companies_update on public.companies for update using (owner_id = auth.uid() or public.is_admin())
  with check (public.is_admin() or (owner_id = auth.uid() and status = (select c.status from public.companies c where c.id = companies.id)));
create or replace function public.company_limits() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') or public.is_admin() then
    if tg_op = 'UPDATE' and new.status = 'verified' and old.status <> 'verified' and public.is_admin() then new.license_checked_at := now(); end if;
    return new;
  end if;
  new.license_checked_at := case when tg_op = 'UPDATE' then old.license_checked_at end;
  if tg_op = 'UPDATE' and (new.slug is distinct from old.slug or new.trade is distinct from old.trade) then
    raise exception 'company: the address and the trade are changed by NovaFides';
  end if;
  if (tg_op = 'INSERT' or new.since_year is distinct from old.since_year)
     and new.since_year not between 1850 and extract(year from now() at time zone 'America/Los_Angeles')::int then raise exception 'company: check the year'; end if;
  if (tg_op = 'INSERT' or new.warranty_months is distinct from old.warranty_months) and new.warranty_months not between 0 and 120 then raise exception 'company: check the warranty'; end if;
  if (tg_op = 'INSERT' or new.name is distinct from old.name) and char_length(btrim(new.name)) not between 2 and 80 then raise exception 'company: check the name'; end if;
  return new;
end;
$$;
revoke all on function public.company_limits() from public, anon, authenticated;
drop trigger if exists companies_limits on public.companies;
create trigger companies_limits before insert or update on public.companies for each row execute function public.company_limits();

-- A reply that the office wrote to a review of its technician is signed by the company, not by the technician.
create or replace function public.office_name(public.review_replies) returns text
language sql stable security definer set search_path = public as $$
  select c.name from public.reviews r join public.companies c on c.id = r.company_id where r.id = $1.review_id and r.pro_id is distinct from $1.author_id;
$$;
revoke all on function public.office_name(public.review_replies) from public;
grant execute on function public.office_name(public.review_replies) to anon, authenticated;

-- (last text: 0077)
create or replace function public.review_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare r public.reviews;
begin
  if tg_table_name = 'reviews' then
    if new.publish_at > now() then
      perform public.notify(new.pro_id, format('%s left a review for the job. You will see it when you rate the client too, or on %s.',
        new.author_name, to_char(new.publish_at at time zone 'America/Los_Angeles', 'YYYY-MM-DD')), '/orders/' || new.booking_id);
    end if;
  else
    select * into r from public.reviews where id = new.review_id;
    perform public.notify(r.client_id, format('%s replied to your review.', coalesce(public.office_name(new), public.public_name(new.author_id), 'The pro')),
      '/orders/' || r.booking_id);
  end if;
  return new;
end;
$$;

-- 7. Photos of a client's home ----------------------------------------------------------------------------------------------------

-- The pro asks, the client answers on the order; the photos are public only after a yes, and only the ones that were there then.
alter table public.bookings add column if not exists photos_asked_at timestamptz, add column if not exists photos_ok boolean, add column if not exists photos_answered_at timestamptz;
create or replace function public.booking_photos_own() returns trigger
language plpgsql set search_path = public as $$
begin
  new.photos_asked_at := null; new.photos_ok := null; new.photos_answered_at := null;
  return new;
end;
$$;
revoke all on function public.booking_photos_own() from public, anon, authenticated;
drop trigger if exists bookings_photos_own on public.bookings;
create trigger bookings_photos_own before insert on public.bookings for each row execute function public.booking_photos_own();

-- (last text: 0016)
create or replace function public.pro_photo_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare yes boolean := false;
begin
  -- A photo of a client's job is public only after the client's yes, and only if it was there when the client looked (0103).
  if new.booking_id is not null then
    select b.photos_ok and new.created_at <= b.photos_answered_at into yes from public.bookings b where b.id = new.booking_id;
    if new.kind = 'portfolio' then raise exception 'photos: a photo of a client''s job is not a photo of your own page'; end if;
    if not coalesce(yes, false) then new.public := false; end if;
  end if;
  if new.booking_id is not null and new.service_id is null then
    select service_id into new.service_id from public.bookings where id = new.booking_id;
  end if;
  if new.client_hidden then new.public := false; end if;
  return new;
end;
$$;

-- The ones there are were shown without asking: they wait for the client's yes (demo profiles show drawn pictures, not homes).
update public.bookings b set photos_ok = true, photos_asked_at = now(), photos_answered_at = now()
 where exists (select 1 from public.pros p where p.id = b.pro_id and p.is_demo) and exists (select 1 from public.pro_photos ph where ph.booking_id = b.id and ph.public);
update public.pro_photos ph set public = false where ph.booking_id is not null and ph.public
   and not exists (select 1 from public.bookings b where b.id = ph.booking_id and b.photos_ok);

create or replace function public.ask_job_photos(b_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; newest timestamptz;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or b.pro_id is distinct from auth.uid() then raise exception 'not your job'; end if;
  if b.status not in ('in_progress', 'done') then raise exception 'photos: after the work'; end if;
  if public.account_closed(b.client_id) then raise exception 'account closed: this client closed the account'; end if;
  select max(ph.created_at) into newest from public.pro_photos ph where ph.booking_id = b_id and ph.kind in ('before', 'after');
  if newest is null then raise exception 'photos: none yet'; end if;
  if b.photos_ok is false then raise exception 'photos: the client said no'; end if;
  if b.photos_asked_at is not null and (b.photos_answered_at is null or b.photos_answered_at < b.photos_asked_at) then raise exception 'photos: asked already'; end if;
  if b.photos_ok and newest <= b.photos_answered_at then raise exception 'photos: nothing new'; end if;
  update public.bookings set photos_asked_at = now() where id = b_id;
  perform public.notify(b.client_id, format('%s asks to show the photos of your job on their page. You decide on the order.', public.public_name(b.pro_id)), '/orders/' || b_id || '#photos');
end;
$$;
revoke all on function public.ask_job_photos(uuid) from public, anon;
grant execute on function public.ask_job_photos(uuid) to authenticated;

-- The client may change the answer at any time.
create or replace function public.answer_job_photos(b_id uuid, ok boolean) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; same boolean;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or b.client_id is distinct from auth.uid() then raise exception 'not your job'; end if;
  if ok is null then raise exception 'photos: yes or no'; end if;
  if ok and b.photos_asked_at is null and b.photos_ok is null then raise exception 'photos: nobody asked'; end if;
  same := b.photos_ok is not distinct from ok and b.photos_answered_at >= coalesce(b.photos_asked_at, b.photos_answered_at);
  update public.bookings set photos_ok = ok, photos_answered_at = now() where id = b_id;
  update public.pro_photos set client_hidden = not ok, public = ok where booking_id = b_id and kind in ('before', 'after');
  if not coalesce(same, false) and b.pro_id is not null then
    perform public.notify(b.pro_id, case when ok then format('%s lets you show the photos of the job on your page.', public.public_name(b.client_id))
      else format('%s asks to keep the photos of the job private.', public.public_name(b.client_id)) end, '/orders/' || b_id || '#photos');
  end if;
end;
$$;
revoke all on function public.answer_job_photos(uuid, boolean) from public, anon;
grant execute on function public.answer_job_photos(uuid, boolean) to authenticated;
-- (last text: 0016; the pages of before call it for "Keep them private")
create or replace function public.hide_job_photos(b_id uuid) returns void
language sql security definer set search_path = public as $$ select public.answer_job_photos(b_id, false) $$;

-- 8. Money ------------------------------------------------------------------------------------------------------------------------------

-- (last text: 0076)
create or replace function public.invoice_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare b public.bookings; sub numeric := 0; mat numeric := 0; it jsonb; line numeric; chk boolean; issuing boolean;
  works boolean; pr record; biz text;
begin
  -- An invoice stays with its job: moved to another job it would leave the first job's total and skip its check.
  if tg_op = 'UPDATE' and new.booking_id is distinct from old.booking_id then
    raise exception 'an invoice stays with its job';
  end if;
  if tg_op = 'UPDATE' and old.status in ('paid', 'void') and new.status = old.status then
    raise exception 'a paid or void invoice cannot be changed';
  end if;
  -- A void invoice stays void (it cannot come back as sent or paid without the checks below).
  if tg_op = 'UPDATE' and old.status = 'void' and new.status <> 'void' then
    raise exception 'a void invoice cannot be changed';
  end if;
  -- A paid invoice stays paid: sent again, it would ask the client to pay again, past the checks below.
  if tg_op = 'UPDATE' and old.status = 'paid' and new.status <> 'paid' then
    raise exception 'a paid invoice cannot be changed';
  end if;
  -- A sent invoice stays as the client got it: back as a draft it could be changed after the client saw it.
  if tg_op = 'UPDATE' and old.status <> 'draft' and new.status = 'draft' then
    raise exception 'a sent invoice cannot go back to a draft';
  end if;
  if tg_op = 'UPDATE' and old.status = 'sent' and (new.items is distinct from old.items or new.tax_rate is distinct from old.tax_rate
     or new.notes is distinct from old.notes or new.payment_instructions is distinct from old.payment_instructions
     or new.due_days is distinct from old.due_days) then
    raise exception 'a sent invoice cannot be changed: void it and send a new one';
  end if;
  -- The number, the author and the address of its page never change (the client's email and notes link to it: Codex
  -- Part 6 review 24).
  if tg_op = 'UPDATE' and (new.number is distinct from old.number or new.created_by is distinct from old.created_by
                           or new.id is distinct from old.id) then
    raise exception 'an invoice keeps its number, author and link';
  end if;
  -- "I've paid" is the client's own note, written only by client_paid().
  if (tg_op = 'INSERT' and (new.client_paid_at is not null or new.client_paid_how is not null))
     or (tg_op = 'UPDATE' and (new.client_paid_at is distinct from old.client_paid_at or new.client_paid_how is distinct from old.client_paid_how)
         and coalesce(current_setting('nf.client_paid', true), '') <> '1') then
    raise exception 'only the client records their payment';
  end if;
  -- One invoice of a job at a time: two invoices sent at once cannot both pass the $1,000 check below.
  select * into b from public.bookings where id = new.booking_id for update;
  -- The writer may still bill the job as it is now (its row is locked here): a technician taken off the job while their
  -- save or send waited for this lock does not bill the job of the one who has it now (the access rule above read the
  -- job before the change). The client's "I've paid" and the reminders (no one signed in) are the database's own steps.
  if auth.uid() is not null and coalesce(current_setting('nf.client_paid', true), '') <> '1'
     and coalesce(current_setting('nf.reminding', true), '') <> '1'
     and b.pro_id is distinct from auth.uid() and not (b.company_id is not null and public.is_company_staff(b.company_id)) then
    raise exception using errcode = 'insufficient_privilege', message = 'permission denied: you cannot bill this job';
  end if;
  -- The parties come from the job (they cannot be faked). A sent invoice keeps the technician it was sent with, next to
  -- the license it was sent under: a job given to another technician later does not change a sent bill.
  if tg_op = 'UPDATE' and old.status <> 'draft' then
    new.pro_id := old.pro_id; new.company_id := old.company_id; new.client_id := old.client_id;
  else
    new.pro_id := b.pro_id; new.company_id := b.company_id; new.client_id := b.client_id;
  end if;
  if tg_op = 'UPDATE' then new.extra := old.extra; new.submit_key := old.submit_key; end if;
  -- A new edit number for every change (the site sends a draft only as the page showed it).
  if tg_op = 'INSERT' then new.rev := 0; else new.rev := old.rev + 1; end if;
  -- Reminders are counted only by invoice_reminders().
  if tg_op = 'INSERT' then
    new.reminders := 0; new.reminded_at := null;
  elsif coalesce(current_setting('nf.reminding', true), '') <> '1' then
    new.reminders := old.reminders; new.reminded_at := old.reminded_at;
  end if;
  -- A bill whose lines and tax are the ones it had keeps its sums (0103): a line written by an old form is not checked again when the
  -- bill is only paid, cancelled or reminded about (one such line stopped the reminders of all bills).
  if tg_op = 'UPDATE' and new.items is not distinct from old.items and new.tax_rate is not distinct from old.tax_rate then
    new.subtotal := old.subtotal; new.tax := old.tax; new.total := old.total;
  else
  for it in select * from jsonb_array_elements(new.items) loop
    if coalesce(btrim(it->>'description'), '') = '' or (it->>'qty')::numeric <= 0 or (it->>'qty')::numeric > 1000
       or abs((it->>'price')::numeric) > 500000 or coalesce(it->>'kind', '') not in ('labor', 'material', 'fee', 'discount') then
      raise exception 'invalid invoice line';
    end if;
    -- New lines: cents only, so the form, the page and this total always agree; a line (quantity times price) of at most
    -- $500,000, as one line of a quote (0075), so an accepted quote's lines come over as they are (Codex Part 6 review 11).
    if (it->>'qty')::numeric <> round((it->>'qty')::numeric, 2) or (it->>'price')::numeric <> round((it->>'price')::numeric, 2)
            or char_length(it->>'description') > 120 or round(abs((it->>'price')::numeric) * (it->>'qty')::numeric, 2) > 500000 then
      raise exception 'invalid invoice line';
    end if;
    line := round((it->>'qty')::numeric * abs((it->>'price')::numeric), 2) * case when it->>'kind' = 'discount' then -1 else 1 end;
    sub := sub + line;
    if it->>'kind' = 'material' then mat := mat + line; end if;
  end loop;
  new.subtotal := sub;
  new.tax := round(mat * new.tax_rate / 100, 2);
  new.total := sub + new.tax;
  end if;
  if new.total < 0 then raise exception 'total cannot be negative'; end if;
  -- California: without a CSLB license a pro bills only jobs under $1,000 in total (all invoices of the job
  -- together) with no permit, the same rule as bookings and quotes. Checked when an invoice is written, when its
  -- total changes and when it is sent. A pro of a checked company bills under the company's license.
  if tg_op = 'INSERT' then chk := true;
  else chk := new.total is distinct from old.total or (old.status in ('draft', 'void') and new.status not in ('draft', 'void')); end if;
  -- A job is billed once a technician is on it (the license that counts is the technician's, or their company's).
  if chk and new.status <> 'void' and b.pro_id is null then
    raise exception 'assign a technician before billing';
  end if;
  -- The license of the side that bills: a company job, the company's (or the technician's own); a pro's own job, the
  -- pro's own license only (job_licensed above).
  works := public.job_licensed(b.pro_id, b);
  if chk and new.status <> 'void' and b.pro_id is not null and not works
     and (public.booking_job_needs_license(b.pro_id, b, new.id)
          or new.total + coalesce((select sum(i.total) from public.invoices i
                                   where i.booking_id = new.booking_id and i.id <> new.id and i.status <> 'void'), 0) >= 1000) then
    raise exception 'license needed: an invoice of $1,000 or more for one job needs a CSLB license';
  end if;
  -- When it was sent, paid and voided: set here, never by the writer.
  issuing := new.status in ('sent', 'paid') and (tg_op = 'INSERT' or old.status = 'draft');
  if tg_op = 'INSERT' then
    new.issued_at := case when issuing then now() end;
    new.paid_at := case when new.status = 'paid' then now() end;
    new.voided_at := case when new.status = 'void' then now() end;
  else
    new.issued_at := case when issuing then now() else old.issued_at end;
    new.paid_at := case when new.status = 'paid' and old.status <> 'paid' then now() else old.paid_at end;
    new.voided_at := case when new.status = 'void' and old.status <> 'void' then now() else old.voided_at end;
  end if;
  -- An invoice goes out only against the agreed price its sender saw: the site sends the price its page showed, and a
  -- draft sent without one carries the price it was saved with. A quote the client accepted meanwhile changed the
  -- price (the lines were written for the old one), so the sender looks again first: a stale tab cannot send it.
  if issuing and new.agreed is distinct from (case when b.quote_id is not null then b.price_estimate end) then
    raise exception 'agreed price changed: the job''s agreed price is now %, check the lines and send again',
      coalesce(to_char(case when b.quote_id is not null then b.price_estimate end, 'FM999G999G990D00'), 'none');
  end if;
  -- Nothing to pay (a repair under warranty): the bill is settled when it is sent, never a debt with reminders (0103).
  if issuing and new.status = 'sent' and new.total = 0 then new.status := 'paid'; new.paid_at := now(); end if;
  -- What the client got keeps the license it was sent under (a license that lapses later does not change a sent bill),
  -- and the agreed price of the job when it was sent. A draft keeps the agreed price its lines were written for, as the
  -- writer's page showed it: a draft saved from a page opened before a quote changed the price keeps the old price, so
  -- the draft and its form still say that the price changed, and it is sent only once the sender names the new price
  -- (Codex Part 6 review 9). A draft written without one (the page showed no agreed price) keeps none, so a price
  -- agreed after it was written is checked against its lines too.
  if issuing then
    new.agreed := case when b.quote_id is not null then b.price_estimate end;
  elsif new.status = 'draft' then
    null;
  elsif tg_op = 'UPDATE' then
    new.agreed := old.agreed;
  else
    new.agreed := null;
  end if;
  if issuing then
    -- the license that covers the job (the one the job's quotes show): a company job's company, else the pro's own;
    -- none for a handyman's job, as on the handyman's quotes (Codex Part 6 review 27)
    new.cslb_no := case when public.job_licensed(new.pro_id, b) then public.job_license_no(new.pro_id, b) end;
  elsif tg_op = 'UPDATE' and new.status <> 'draft' then
    new.cslb_no := old.cslb_no;
  else
    new.cslb_no := null;
  end if;
  -- The names it was sent with, as its page shows them (Codex Part 6 review 14): the job (its accepted quote, else the
  -- service), who sent it (the company it was made for; a one-person business's own name, one that says "licensed"
  -- only with a checked license on the bill; else the pro), the technician, whom it was billed to, the address and the
  -- visit. A draft shows them as they are now.
  if issuing then
    select p.display_name, p.business_name, p.company_id into pr from public.pros p where p.id = new.pro_id;
    biz := case when new.company_id is null and pr.company_id is null and nullif(btrim(pr.business_name), '') is not null
                 and (new.cslb_no is not null or not public.license_claim(pr.business_name)) then btrim(pr.business_name) end;
    new.sent_as := jsonb_build_object(
      'job', public.invoice_job_title(new.booking_id),
      'from', coalesce(case when new.company_id is not null then (select nullif(btrim(c.name), '') from public.companies c where c.id = new.company_id) end,
                       biz, nullif(btrim(pr.display_name), ''), 'NovaFides pro'),
      'biz', biz,
      'tech', nullif(btrim(pr.display_name), ''),
      'bill', (select nullif(btrim(c.full_name), '') from public.profiles c where c.id = new.client_id),
      'address', nullif(btrim(b.address), ''),
      'visit', b.starts_at);
  elsif tg_op = 'UPDATE' and new.status <> 'draft' then
    new.sent_as := old.sent_as;
  else
    new.sent_as := null;
  end if;
  return new;
end;
$$;

-- (last text: 0076)
create or replace function public.invoice_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare amt text := to_char(new.total, 'FM999G999G990D00'); job text; others numeric; over numeric := 0;
begin
  -- One invoice per job unless the pro chose another one (a void invoice does not count). Checked after the row passed
  -- the access rules, and after invoice_before locked the job: a second tab sending at the same moment waits there
  -- and then sees the first invoice here.
  if tg_op = 'INSERT' and not coalesce(new.extra, false) and new.status <> 'void'
     and exists (select 1 from public.invoices i where i.booking_id = new.booking_id and i.id <> new.id and i.status <> 'void') then
    raise exception 'this job already has an invoice';
  end if;
  -- Above the price the client agreed to (the sums before tax, with the other bills of this job): the bill says why (0103).
  if new.status in ('sent', 'paid') and new.agreed is not null and (tg_op = 'INSERT' or old.status = 'draft') then
    others := coalesce((select sum(i.subtotal) from public.invoices i where i.booking_id = new.booking_id and i.id <> new.id and i.status in ('sent', 'paid')), 0);
    over := new.subtotal + others - new.agreed;
    if over > 0 and nullif(btrim(coalesce(new.notes, '')), '') is null then raise exception 'above the agreed price: say in the notes why the bill is higher'; end if;
  end if;
  if new.total = 0 and new.status = 'paid' and (tg_op = 'INSERT' or old.status = 'draft') then
    perform public.notify(new.client_id, format('Invoice %s from %s: nothing to pay.', new.number, public.invoice_from_name(new)), '/invoice/' || new.id);
  elsif new.status = 'sent' and (tg_op = 'INSERT' or old.status = 'draft') then
    job := public.invoice_job_title(new.booking_id);
    perform public.notify(new.client_id,
      case when job is null then format('New invoice %s from %s: $%s.', new.number, public.invoice_from_name(new), amt)
           else format('New invoice %s from %s: $%s — %s.', new.number, public.invoice_from_name(new), amt, job) end
        || case when over <= 0 then ''
             when others <> 0 then format(' With the other bills of this job it is $%s more than the agreed price.', to_char(over, 'FM999G999G990D00'))
             else format(' It is $%s more than the agreed price.', to_char(over, 'FM999G999G990D00')) end,
      '/invoice/' || new.id);
  elsif new.status = 'paid' and (tg_op = 'INSERT' or old.status <> 'paid') then
    perform public.notify(new.client_id, format('Invoice %s ($%s) is marked paid.', new.number, amt), '/invoice/' || new.id);
  elsif tg_op = 'UPDATE' and new.status = 'void' and old.status = 'sent' then
    perform public.notify(new.client_id, case when new.client_paid_at is null then format('Invoice %s ($%s) was cancelled: no payment is due.', new.number, amt)
      else format('Invoice %s ($%s) was cancelled. You said you had paid it: agree with %s on the money.', new.number, amt, public.invoice_from_name(new)) end, '/invoice/' || new.id);
  end if;
  return new;
end;
$$;

-- (last text: 0083)
create or replace function public.invoice_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare r public.invoices; n int := 0;
begin
  for r in select i.* from public.invoices i
            cross join lateral (select i.issued_at + make_interval(days => case when coalesce(i.due_days, 0) > 0 then i.due_days else 7 end) as d1) d
            -- the reminder moment that has come last: the due moment, or a week after it
            cross join lateral (select case when now() >= d.d1 + interval '7 days' then d.d1 + interval '7 days' else d.d1 end as slot) m
            where i.status = 'sent' and i.total > 0 and i.client_paid_at is null and i.issued_at is not null and i.reminders < 5 and i.auto_remind
              and now() >= d.d1
              and (i.reminded_at is null or (i.reminded_at < m.slot - interval '24 hours' and i.reminded_at <= now() - interval '24 hours'))
            -- in the order of their jobs: each update locks the job's row (invoice_before), and a technician's removal locks
            -- the jobs it gives back in that same order, so the two never each hold a job the other one needs
            order by i.booking_id, i.id limit 200 for update of i skip locked loop
    begin -- each bill on its own: one that cannot be saved does not stop the reminders of all the others (0103)
      perform set_config('nf.reminding', '1', true);
      update public.invoices set reminders = r.reminders + 1, reminded_at = now() where id = r.id;
      perform set_config('nf.reminding', '', true);
      perform public.notify(r.client_id, format('Reminder: invoice %s from %s ($%s) is waiting for payment.', r.number,
        public.invoice_from_name(r), to_char(r.total, 'FM999G999G990D00')), '/invoice/' || r.id);
      n := n + 1;
    exception when others then raise warning 'invoice reminder %: %', r.id, sqlerrm;
    end;
  end loop;
  return n;
end;
$$;

-- (last text: 0076)
create or replace function public.client_paid(inv uuid, how text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v public.invoices; me uuid := auth.uid(); who text; txt text; b public.bookings; r uuid; staff boolean; co uuid;
begin
  if me is null then raise exception 'sign in first'; end if;
  how := nullif(btrim(how), '');
  if how is not null and how not in ('cash', 'check', 'card', 'zelle', 'venmo', 'transfer', 'other') then
    raise exception 'invalid payment method';
  end if;
  select * into v from public.invoices where id = inv for update;
  if not found or v.client_id is distinct from me then raise exception 'invoice not found'; end if;
  if v.status <> 'sent' then raise exception 'this invoice is not waiting for payment'; end if;
  if v.client_paid_at is not null then return; end if;
  -- The author's team row is read with a share lock, before the invoice is changed (that locks the job's row, and a
  -- removal takes the team row before the job's rows: never each holding what the other needs). A removal at this very
  -- moment waits for this step and then passes the note on (member_left_paid_notes below), or this step waits for the
  -- removal and then tells everyone who can mark the invoice paid.
  select company_id into co from public.bookings where id = v.booking_id;
  perform 1 from public.company_members m where co is not null and m.company_id = co
     and m.profile_id = v.created_by and m.role in ('owner', 'manager') for share;
  staff := found;
  perform set_config('nf.client_paid', '1', true);
  update public.invoices set client_paid_at = now(), client_paid_how = how where id = inv;
  perform set_config('nf.client_paid', '', true);
  who := public.public_name(me);
  txt := format('%s says they paid invoice %s ($%s)%s. Check and mark it paid.', who, v.number,
           to_char(v.total, 'FM999G999G990D00'),
           case how when 'cash' then ' in cash' when 'check' then ' by check' when 'card' then ' by card'
                    when 'zelle' then ' by Zelle' when 'venmo' then ' by Venmo' when 'transfer' then ' by bank transfer' else '' end);
  -- Told: whoever wrote the invoice, while they can still mark it paid (the job's pro, or an owner or manager of the
  -- job's company), or the job's pro when the writer left the team; and the owner and managers of a company job, who keep
  -- the company's money (0103). The job as it is now (its row is locked since the invoice changed: a technician who left is
  -- no longer on an open job).
  select * into b from public.bookings where id = v.booking_id;
  for r in select distinct x.id from (select case when v.created_by = b.pro_id or staff then v.created_by else b.pro_id end as id
                                       union select m.profile_id from public.company_members m
                                        where b.company_id is not null and m.company_id = b.company_id and m.role in ('owner', 'manager')) x
            where x.id is not null loop
    perform public.notify(r, txt, '/invoice/' || inv);
  end loop;
end;
$$;

-- (last text: 0078)
create or replace function public.send_quote(conv uuid, title text, lines jsonb, includes text default null, notes text default null,
  valid_until date default null, service text default null, booking uuid default null,
  dur text default null, replace_id uuid default null, separate boolean default false, permit boolean default null,
  submit_key uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare c public.conversations; b public.bookings; prev public.quotes; q_id uuid; tot numeric := 0; l jsonb; v int := 1;
  amt numeric; clean jsonb := '[]'::jsonb; d text := nullif(btrim(left(coalesce(dur, ''), 60)), '');
  t text := btrim(coalesce(send_quote.title, '')); asked boolean;
begin
  -- one quote at a time in a chat: the second of two quick sends waits here and then sees the first one
  select * into c from public.conversations where id = conv for update;
  if c.id is null or auth.uid() is null or c.pro_id is distinct from auth.uid() or c.peer_id is not null then raise exception 'not your chat'; end if;
  -- the same send again (its key): the quote it made, whatever happened in the chat since (Codex Part 6 review 31)
  if submit_key is not null then
    select q.id into q_id from public.quotes q where q.pro_id = auth.uid() and q.conversation_id = conv and q.submit_key = send_quote.submit_key;
    if q_id is not null then return q_id; end if;
  end if;
  if public.account_closed(c.client_id) then raise exception 'account closed: this client closed the account'; end if;
  if jsonb_typeof(lines) is distinct from 'array' or jsonb_array_length(lines) not between 1 and 20 then raise exception 'quote needs 1 to 20 lines'; end if;
  for l in select * from jsonb_array_elements(lines) loop
    if jsonb_typeof(l) <> 'object' or coalesce(l->>'kind', '') not in ('labor', 'material', 'trip', 'urgent', 'discount', 'other')
       or char_length(btrim(coalesce(l->>'label', ''))) not between 1 and 80
       or coalesce(l->>'amount', '') !~ '^\d{1,6}(\.\d{1,2})?$' then raise exception 'bad quote line'; end if;
    amt := (l->>'amount')::numeric;
    if amt > 500000 then raise exception 'bad quote line'; end if;
    clean := clean || jsonb_build_array(jsonb_build_object('kind', l->>'kind', 'label', btrim(l->>'label'), 'amount', amt));
    tot := tot + case when l->>'kind' = 'discount' then -1 else 1 end * amt;
  end loop;
  if tot < 0 then raise exception 'quote total below zero'; end if;
  if tot = 0 then raise exception 'quote total is zero: write at least one price'; end if; -- a forgotten amount, not a free job (0103)
  if send_quote.valid_until is not null and send_quote.valid_until < (now() at time zone 'America/Los_Angeles')::date then
    raise exception 'valid until is in the past';
  end if;
  if d is not null and (public.non_latin(d) or public.bad_text(d)) then raise exception 'english only: duration'; end if;
  if service is not null and not exists (select 1 from public.services where id = service) then service := null; end if;
  -- The site asks "does this job need a city building permit?" for a new job without a service from a pro whose license
  -- does not cover it (web/app/orders/actions.ts): there "Not sure" (null) is an answer, not a missing one.
  asked := booking is null and service is null and not public.pro_works_licensed(auth.uid());
  if booking is not null then
    -- The job's row before its quotes, the order every other step takes (marking a job done locks the job and then
    -- closes its open quotes, 0075; accept_quote locks the job and then the quote): never two steps waiting on each other.
    select * into b from public.bookings where id = booking for update;
    if b.id is null or b.pro_id is distinct from auth.uid() or b.client_id <> c.client_id or b.status in ('done', 'cancelled') then raise exception 'not your job'; end if;
  end if;
  if booking is null and replace_id is not null then
    -- "New version of": only the quote the pro picked, if it is still open
    select * into prev from public.quotes q
     where q.id = replace_id and q.conversation_id = conv and q.booking_id is null and q.status = 'sent' for update;
    if prev.id is null then raise exception 'quote to replace is no longer open'; end if;
    v := prev.version + 1;
    update public.quotes set status = 'replaced', decided_at = now() where id = prev.id;
  elsif booking is null and coalesce(separate, false) then
    null; -- another job: the open quotes for other jobs stay open
  else
    -- a change for a job (or an older caller): the newest earlier quote for the same job is the previous version
    select * into prev from public.quotes q where q.conversation_id = conv and q.booking_id is not distinct from booking
      and q.status in ('sent', 'accepted') order by q.created_at desc limit 1;
    if prev.id is not null then v := prev.version + 1; end if;
    update public.quotes set status = 'replaced', decided_at = now()
     where conversation_id = conv and booking_id is not distinct from booking and status = 'sent';
  end if;
  -- A hundred versions at most: the rules that look back over the versions (quote_chain_permit) and forward over them
  -- (quote_of_my_job, 0075) then always see all of them.
  if v > 100 then raise exception 'too many versions: a quote has 100 versions at most'; end if;
  -- A new version is the same job: it keeps the service of the version it replaces when none is chosen, and a job that
  -- was said to need a permit still needs one (the quote's license check and accept_quote read both). Otherwise the
  -- pro's answer stands as given when they were asked: "Not sure" after an earlier "No" is "Not sure", the card does
  -- not keep saying "No building permit needed, says the pro" (Codex Part 6 review 28); not asked, the answer before.
  insert into public.quotes (conversation_id, booking_id, pro_id, client_id, service_id, title, lines, total, includes, notes, valid_until, version, replaces, duration, permit, submit_key)
    values (conv, booking, auth.uid(), c.client_id, coalesce(service, b.service_id, prev.service_id), t, clean, tot,
            nullif(btrim(send_quote.includes), ''), nullif(btrim(send_quote.notes), ''), send_quote.valid_until, v, prev.id, d,
            case when send_quote.permit or prev.permit then true when asked then send_quote.permit else coalesce(send_quote.permit, prev.permit) end,
            send_quote.submit_key)
    returning id into q_id;
  -- A quote is the pro's answer: a quiet chat (a new client while the pro takes no new jobs, 0035) is a normal chat
  -- from now on, so the client's next message reaches the pro, as after a message of the pro's (Codex Part 6 review 24).
  update public.conversations set last_message_at = now(), quiet = false where id = conv;
  perform public.notify(c.client_id,
    case when prev.id is not null
      then format('Updated quote from %s: $%s (was $%s) — %s.', public.public_name(auth.uid()), to_char(tot, 'FM999G999G990D00'), to_char(prev.total, 'FM999G999G990D00'), t)
      else format('New quote from %s: $%s — %s.', public.public_name(auth.uid()), to_char(tot, 'FM999G999G990D00'), t) end,
    '/messages/' || conv);
  return q_id;
end;
$$;

-- (last text: 0065)
create or replace function public.add_outside_review(p uuid, stars integer, what text, words text DEFAULT NULL::text, yr integer DEFAULT NULL::integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := auth.uid(); nm text; rid uuid; parts text[]; again boolean;
begin
  if me is null then raise exception 'sign in first'; end if;
  if me = p then raise exception 'own profile'; end if;
  if not exists (select 1 from public.pros x where x.id = p and x.status in ('verified', 'pending') and x.is_demo is not true) then raise exception 'pro not found'; end if;
  if exists (select 1 from public.pros x where x.id = me) then raise exception 'pros cannot review'; end if;
  -- one review for one pro: a second one changes the first, and the page says so (0103)
  again := exists (select 1 from public.outside_reviews where pro_id = p and client_id = me);
  if not again and (select count(*) from public.outside_reviews where pro_id = p) >= 40 then raise exception 'shelf is full'; end if;
  if not again and (select count(*) from public.outside_reviews where client_id = me and created_at > now() - interval '30 days') >= 5 then raise exception 'too many'; end if;
  if public.bad_text(concat_ws(' ', what, words)) then raise exception 'inappropriate words'; end if;
  select full_name into nm from public.profiles where id = me;
  if btrim(coalesce(nm, '')) = '' then raise exception 'name needed'; end if; -- it stands under the review
  parts := regexp_split_to_array(btrim(nm), '\s+');
  nm := case when array_length(parts, 1) > 1 then parts[1] || ' ' || left(parts[array_length(parts, 1)], 1) || '.' else parts[1] end;
  insert into public.outside_reviews (pro_id, client_id, author_name, rating, job, body, job_year)
  values (p, me, nm, stars, btrim(what), nullif(btrim(coalesce(words, '')), ''), yr)
  on conflict (pro_id, client_id) do update set rating = excluded.rating, job = excluded.job, body = excluded.body, job_year = excluded.job_year
  returning id into rid;
  perform public.notify(p, nm || case when again then ' changed the review of a past job.' else ' confirmed a past job and left a review.' end, '/account/reviews');
  return rid;
end;
$function$;

-- 9. People --------------------------------------------------------------------------------------------------------------------------------

-- Did this person close the account (delete_my_account, 0102)?
create or replace function public.account_closed(uid uuid) returns boolean
language sql stable security definer set search_path = public, auth as $$
  select exists (select 1 from auth.users u where u.id = uid and u.email like 'deleted-%@deleted.novafides.invalid');
$$;
revoke all on function public.account_closed(uuid) from public, anon, authenticated;
create or replace function public.client_gone(public.conversations) returns boolean
language sql stable security definer set search_path = public as $$ select public.account_closed($1.client_id) $$;
-- A chat in which nobody has written yet is no chat for the other side (opened by "Message" and left).
create or replace function public.has_words(public.conversations) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.messages m where m.conversation_id = $1.id and not coalesce(m.auto, false))
      or exists (select 1 from public.quotes q where q.conversation_id = $1.id);
$$;
revoke all on function public.client_gone(public.conversations), public.has_words(public.conversations) from public, anon;
grant execute on function public.client_gone(public.conversations), public.has_words(public.conversations) to authenticated;

-- (last text: 0078)
create or replace function public.message_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare c public.conversations; other uuid; d text;
begin
  select * into c from public.conversations where id = new.conversation_id;
  -- only the auto-reply (0048, sent from inside the trigger of the client's message) is automatic: a message written
  -- through the site or the API cannot call itself automatic to skip the checks below
  if coalesce(new.auto, false) and pg_trigger_depth() < 2 then new.auto := false; end if;
  -- a private chat photo (0079) is sent from the sender's own folder
  if new.photo_url like '/chat-photo/%' and split_part(substr(new.photo_url, 13), '/', 1) is distinct from new.sender_id::text then
    raise exception 'not your photo';
  end if;
  if c.peer_id is not null then
    if not public.neighbors_match(c.client_id, c.peer_id) then raise exception 'neighbor chat closed: you are no longer matched as neighbors'; end if;
  elsif public.is_colleague_chat(c) then
    other := case when new.sender_id = c.client_id then c.pro_id else c.client_id end;
    if not public.pro_chat_allowed(new.sender_id, other) then raise exception 'colleague chat closed: this pro does not take messages from colleagues'; end if;
  elsif not coalesce(new.auto, false) and new.sender_id is distinct from c.client_id then
    -- the pro or the company office writing to a client (the auto-reply is checked when it is saved)
    if public.account_closed(c.client_id) then raise exception 'account closed: this client closed the account'; end if;
    d := public.review_deal(new.body);
    if d is not null then raise exception 'review deal: %', d using errcode = '23514'; end if;
  end if;
  new.flagged := regexp_replace(new.body, 'https://(www\.)?novafides\.pro(/[^[:space:]]*)?(?=[[:space:]]|$)', '', 'gi')
      ~* '(\d{3}[\s.)-]*\d{3}[\s.-]*\d{4})|([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})|(https?://|www\.)'
    and not public.is_colleague_chat(c)
    and not exists (select 1 from public.bookings b where b.client_id = c.client_id
      and (b.pro_id = c.pro_id or b.company_id = c.company_id) and b.status in ('confirmed', 'on_the_way', 'in_progress', 'done'));
  new.scam := public.scam_text(new.body);
  return new;
end;
$$;

-- (last text: 0015)
create or replace function public.conversation_rules() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.peer_id is not null then
    if not public.neighbors_match(new.client_id, new.peer_id) then raise exception 'neighbor chat closed: you are not matched as neighbors'; end if;
  -- nobody writes to themselves, nor to an office they keep (a technician does write to the office)
  elsif new.pro_id = new.client_id then raise exception 'own chat: this is your own page';
  elsif new.company_id is not null and exists (select 1 from public.company_members m where m.company_id = new.company_id and m.profile_id = new.client_id and m.role in ('owner', 'manager')) then
    raise exception 'own chat: this is your own company';
  elsif public.is_colleague_chat(new) and not public.pro_chat_allowed(new.client_id, new.pro_id) then
    raise exception 'colleague chat closed: this pro does not take messages from colleagues';
  end if;
  return new;
end;
$$;

-- "Ken Testov" is read as "Ken T."; the name of a closed account ("Former client") stays whole.
create or replace function public.short_person(n text) returns text
language sql immutable set search_path = public as $$
  select case when x = 'Former client' or position(' ' in x) = 0 then nullif(x, '') else split_part(x, ' ', 1) || ' ' || left(split_part(x, ' ', 2), 1) || '.' end
    from (select regexp_replace(btrim(coalesce(n, '')), '\s+', ' ', 'g') as x) q;
$$;
revoke all on function public.short_person(text) from public, anon, authenticated;

-- (last text: 0014)
create or replace function public.public_name(uid uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select display_name from public.pros where id = uid), (select public.short_person(full_name) from public.profiles where id = uid), 'NovaFides member');
$$;

-- A neighbor is a first name with one letter, a pro among them too (the page promises that no full name is shown).
create or replace function public.neighbor_name(uid uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select public.short_person(coalesce(nullif(btrim(f.full_name), ''), p.display_name)) from public.profiles f left join public.pros p on p.id = f.id where f.id = uid), 'NovaFides member');
$$;
revoke all on function public.neighbor_name(uuid) from public, anon;
grant execute on function public.neighbor_name(uuid) to authenticated;

-- (last text: 0035)
create or replace function public.message_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare c public.conversations; who text; more boolean;
begin
  select * into c from public.conversations where id = new.conversation_id;
  update public.conversations set last_message_at = new.created_at,
    -- the pro answered: from now on it is a normal chat
    quiet = case when c.quiet and new.sender_id = c.pro_id then false else quiet end
  where id = c.id;
  -- Several photos are sent as several messages: one note is enough (0103).
  more := btrim(coalesce(new.body, '')) = '' and exists (select 1 from public.messages m where m.conversation_id = c.id and m.sender_id = new.sender_id
    and m.id < new.id and m.created_at > new.created_at - interval '1 minute' and not coalesce(m.auto, false));
  if more then return new; end if;
  who := public.public_name(new.sender_id);
  if c.peer_id is not null then
    perform public.notify(case when new.sender_id = c.client_id then c.peer_id else c.client_id end, format('New message from %s.', public.neighbor_name(new.sender_id)), '/messages/' || c.id);
  elsif new.sender_id = c.client_id then
    -- quiet chat while the pro is not taking jobs: no notification
    if c.pro_id is not null and not (c.quiet and not public.pro_accepting(c.pro_id)) then
      perform public.notify(c.pro_id, format('New message from %s.', who), '/messages/' || c.id);
    end if;
    if c.company_id is not null then
      perform public.notify(m.profile_id, format('New message from %s.', who), '/messages/' || c.id)
        from public.company_members m where m.company_id = c.company_id and m.role in ('owner', 'manager');
    end if;
  else
    -- the client reads who wrote: the pro, or the company (whoever of its office it was)
    perform public.notify(c.client_id, format('New message from %s.', coalesce((select k.name from public.companies k where k.id = c.company_id), who)), '/messages/' || c.id);
  end if;
  return new;
end;
$$;

-- (last text: 0048)
create or replace function public.messages_auto_reply() returns trigger
language plpgsql security definer set search_path = public as $$
declare c public.conversations; txt text; was_quiet boolean;
begin
  if new.auto then return null; end if;
  select * into c from public.conversations where id = new.conversation_id;
  if c.pro_id is null or c.peer_id is not null or new.sender_id <> c.client_id or public.is_colleague_chat(c) then return null; end if; -- it is written for clients
  select auto_reply into txt from public.pros where id = c.pro_id;
  if txt is null then return null; end if;
  if exists (select 1 from public.messages m where m.conversation_id = c.id and m.sender_id = c.pro_id and m.created_at > now() - interval '12 hours') then return null; end if;
  was_quiet := c.quiet;
  insert into public.messages (conversation_id, sender_id, body, auto) values (c.id, c.pro_id, txt, true);
  -- an automatic answer is not the pro answering: a quiet chat stays quiet
  if was_quiet then update public.conversations set quiet = true where id = c.id; end if;
  return null;
end;
$$;

-- The full name comes with a confirmed visit (0102), in the lists of waiting chats too.
-- (last text: 0088)
create or replace function public.office_waiting_chats(cid uuid) returns table (conversation_id uuid, client_id uuid, client_name text, since timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, c.client_id, case when public.shares_booking(c.client_id) then nullif(trim(p.full_name), '') else nullif(public.public_name(c.client_id), 'NovaFides member') end, t.at
    from public.conversations c
    cross join lateral (
      select max(m.created_at) as at from public.messages m
       where m.conversation_id = c.id and m.sender_id = c.client_id and not coalesce(m.auto, false)
    ) t
    left join public.profiles p on p.id = c.client_id
   where public.is_company_staff(cid) and c.company_id = cid and c.peer_id is null and t.at is not null
     and t.at > coalesce((select max(m.created_at) from public.messages m
                           where m.conversation_id = c.id and m.sender_id is distinct from c.client_id and not coalesce(m.auto, false)), '-infinity')
     and t.at > coalesce((select max(q.created_at) from public.quotes q where q.conversation_id = c.id), '-infinity')
   order by t.at;
$$;

-- (last text: 0093)
create or replace function public.pro_waiting_chats()
returns table (conversation_id uuid, client_id uuid, client_name text, since timestamptz, quiet boolean)
language sql stable security definer set search_path = public as $$
  select c.id, c.client_id, coalesce(case when public.shares_booking(c.client_id) then nullif(trim(p.full_name), '') end, nullif(public.public_name(c.client_id), 'NovaFides member')), t.at, coalesce(c.quiet, false)
  from public.conversations c
  cross join lateral (
    select max(m.created_at) as at from public.messages m
     where m.conversation_id = c.id and m.sender_id = c.client_id and not coalesce(m.auto, false)
  ) t
  left join public.profiles p on p.id = c.client_id
  where auth.uid() is not null and c.pro_id = auth.uid() and c.peer_id is null and t.at is not null
    and not public.is_colleague_chat(c)
    and not exists (select 1 from public.user_blocks b where b.user_id = auth.uid() and b.blocked_id = c.client_id)
    and t.at > coalesce((select max(m.created_at) from public.messages m
                          where m.conversation_id = c.id and m.sender_id is distinct from c.client_id and not coalesce(m.auto, false)), '-infinity')
    and t.at > coalesce((select max(q.created_at) from public.quotes q where q.conversation_id = c.id), '-infinity')
  order by t.at;
$$;

-- "Elm St", "Elm St." and "elm street" are one street.
create or replace function public.street_plain(s text) returns text
language sql immutable set search_path = public as $$
  select case split_part(t, ' ', n) when '' then t else btrim(regexp_replace(t, '\S+$', '')) || ' ' || coalesce(
      (select w.whole from (values ('st', 'street'), ('str', 'street'), ('ave', 'avenue'), ('av', 'avenue'), ('rd', 'road'), ('dr', 'drive'), ('blvd', 'boulevard'), ('ln', 'lane'),
         ('ct', 'court'), ('pl', 'place'), ('ter', 'terrace'), ('terr', 'terrace'), ('cir', 'circle'), ('wy', 'way'), ('hwy', 'highway'), ('pkwy', 'parkway'), ('sq', 'square')) w(short, whole)
        where w.short = split_part(t, ' ', n)), split_part(t, ' ', n)) end
    from (select x.t, greatest(cardinality(string_to_array(x.t, ' ')), 1) as n from (select btrim(regexp_replace(lower(coalesce(s, '')), '[.,\s]+', ' ', 'g')) as t) x) y;
$$;
revoke all on function public.street_plain(text) from public, anon;
grant execute on function public.street_plain(text) to authenticated;

-- (last text: 0015)
create or replace function public.neighbor_reach(a public.neighbor_settings, b public.neighbor_settings) returns boolean
language sql immutable as $$
  select case a.scope
    when 'bayarea' then true
    when 'city' then a.city is not null and lower(a.city) = lower(b.city)
    else a.city is not null and a.street is not null and lower(a.city) = lower(b.city) and public.street_plain(a.street) = public.street_plain(b.street) end;
$$;

-- (last text: 0101)
drop function if exists public.my_neighbors(int);
create or replace function public.my_neighbors(lim int default 60)
returns table (user_id uuid, name text, city text, street text, interests text[], about text, is_pro boolean)
language sql stable security definer set search_path = public as $$
  select b.user_id, public.neighbor_name(b.user_id), b.city,
    case when a.street is not null and public.street_plain(a.street) = public.street_plain(b.street) and lower(a.city) = lower(b.city) then b.street end,
    b.interests, b.about, exists (select 1 from public.pros p where p.id = b.user_id and p.status = 'verified')
  from public.neighbor_settings a join public.neighbor_settings b on b.user_id <> a.user_id
  where a.user_id = auth.uid() and public.neighbors_match(a.user_id, b.user_id)
  order by (lower(b.city) = lower(a.city)) desc, b.updated_at desc
  limit least(coalesce(lim, 60), 201);
$$;
revoke all on function public.my_neighbors(int) from public, anon;
grant execute on function public.my_neighbors(int) to authenticated;

-- (last text: 0101)
create or replace function public.neighbor_ask_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.open_neighbor(new.user_id) then raise exception 'neighbors: turn it on first'; end if;
  if public.count_day(new.user_id, 'neighbor_ask', new.created_at) > 3 then raise exception 'neighbors limit: 3 questions per day'; end if;
  new.author_name := public.neighbor_name(new.user_id);
  new.city := (select public.site_city(s.city) from public.neighbor_settings s where s.user_id = new.user_id);
  new.found_at := null;
  return new;
end;
$$;

-- (last text: 0101)
create or replace function public.neighbor_rec_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare k public.neighbor_asks;
begin
  if not public.open_neighbor(new.user_id) then raise exception 'neighbors: turn it on first'; end if;
  if not exists (select 1 from public.pros p where p.id = new.pro_id and p.status = 'verified' and not coalesce(p.is_demo, false)) then raise exception 'neighbors: only a checked pro'; end if;
  perform public.refuse_blocked(new.user_id, new.pro_id);
  -- taken down as a false one: it does not come back by itself (one removed for its words may be written anew)
  if exists (select 1 from public.neighbor_recs r join public.removed_things x on x.what = 'rec' and x.thing_id = r.id::text and x.decision is distinct from 'back' and x.reason in ('spam', 'scam', 'other')
              where r.user_id = new.user_id and r.pro_id = new.pro_id and r.hidden_at is not null) then raise exception 'neighbors: removed by NovaFides'; end if;
  perform pg_advisory_xact_lock(hashtextextended('nf_neighbor:' || new.user_id::text, 0)); -- two at one moment are counted one after the other
  if public.count_day(new.user_id, 'neighbor_rec', new.created_at) > 10 then raise exception 'neighbors limit: 10 recommendations per day'; end if;
  select public.site_city(s.city), s.scope = 'street' into new.city, new.narrow from public.neighbor_settings s where s.user_id = new.user_id;
  if new.ask_id is null then
    new.note := ''; -- nobody would read the words
  else
    select * into k from public.neighbor_asks where id = new.ask_id and hidden_at is null for share; -- "I found someone" waits for this answer, or the answer for it
    if k.id is null or (k.user_id <> new.user_id and (lower(k.city) <> lower(new.city) or not public.city_neighbors(new.user_id, k.user_id))) then raise exception 'neighbors: no such question'; end if;
    if k.user_id = new.user_id then raise exception 'neighbors: your own question'; end if;
    if k.found_at is not null then raise exception 'neighbors: found already'; end if;
    if (select count(*) from public.neighbor_recs r where r.ask_id = k.id and r.user_id = new.user_id and r.hidden_at is null) >= 3 then raise exception 'neighbors limit: 3 pros for one question'; end if;
    new.note := btrim(new.note);
  end if;
  new.author_name := public.neighbor_name(new.user_id);
  return new;
end;
$$;

-- The ones there are: a pro who asked or recommended as a neighbor.
update public.neighbor_asks k set author_name = public.neighbor_name(k.user_id) where exists (select 1 from public.pros p where p.id = k.user_id);
update public.neighbor_recs r set author_name = public.neighbor_name(r.user_id) where exists (select 1 from public.pros p where p.id = r.user_id);

-- A pro who books another pro is a client with a name: the name of the page, when the account has none.
create or replace function public.pro_name_for_client() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.profiles set full_name = new.display_name where id = new.id and btrim(coalesce(full_name, '')) = '';
  return null;
end;
$$;
revoke all on function public.pro_name_for_client() from public, anon, authenticated;
drop trigger if exists pros_name_for_client on public.pros;
create trigger pros_name_for_client after insert on public.pros for each row execute function public.pro_name_for_client();
update public.profiles f set full_name = p.display_name from public.pros p where p.id = f.id and btrim(coalesce(f.full_name, '')) = '';

-- A comment under a post is a question to its author: when the author writes there, the people who commented before hear it.

-- (last text: 0100)
create or replace function public.post_comment_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.notify_again(p.pro_id, '/feed/' || p.id, format('%s commented on your post.', new.author_name), '%s new comments on your post.')
    from public.posts p where p.id = new.post_id and p.pro_id <> new.user_id;
  perform public.notify_again(c.user_id, '/feed/' || new.post_id, format('%s answered the comments on their post.', new.author_name), '%s new comments on a post you commented on.')
    from (select distinct x.user_id from public.post_comments x join public.posts p on p.id = x.post_id and p.pro_id = new.user_id
           where x.post_id = new.post_id and x.user_id <> new.user_id and x.hidden_at is null and not public.blocked_between(x.user_id, new.user_id)) c;
  return new;
end;
$$;

-- (last text: 0100)
create or replace function public.note_kind(link text, body text) returns text
language sql immutable as $$
  select case
    when link like '/feed/%' and body ~ ' (commented on your post|new comments on your post|answered the comments on their post|new comments on a post you commented on)[.]$' then 'comments'
    when link like '/lounge%' and body ~ ' (replied in the Lounge|new replies in the Lounge)[.]$' then 'comments'
    when link like '/questions/%' and body ~ ' (answered your question|new answers to your question|picked your answer as the best)[.]$' then 'answers'
    when link like '/feed/%' and (body like 'New post from %' or body ~ ' shared a post with friends[.]$') then 'posts'
    when link like '/friends?tab=friends%' or (link = '/account' and body ~ ' recommends you on their page[.]$') then 'friends'
    when link like '/questions?%' and body ~ '^[0-9]+ questions? waits? for an answer in your trade[.]$' then 'waiting'
    when link like '/neighbors%' and body ~ ' (recommends a pro to you|new recommendations from neighbors|asks? whom you recommend)[.]$' then 'neighbors'
    when link like '/pro/%#neighbors' and body ~ '^A neighbor from .+ recommends you[.]$' then 'neighbors'
    when link like '/pro/%' and body like 'New verified pro on NovaFides: %' then 'newpros'
    when link like '/my-home%' and body like 'Home reminder: %' then 'home'
  end;
$$;

-- (last text: 0094)
create or replace function public.mark_best(q uuid, a bigint) returns void
language plpgsql security definer set search_path = public as $$
declare pro uuid; who text;
begin
  if not exists (select 1 from public.questions where id = q and user_id = auth.uid() and hidden_at is null) then raise exception 'not your question'; end if;
  if a is not null then
    select pro_id into pro from public.answers where id = a and question_id = q and hidden_at is null;
    if pro is null then raise exception 'answer not found'; end if;
  end if;
  update public.questions set best_answer_id = a where id = q;
  -- marked, unmarked and marked again: told once
  if pro is not null and not exists (select 1 from public.notifications n where n.user_id = pro and n.link = '/questions/' || q and n.body = format('%s picked your answer as the best.', public.public_name(auth.uid()))) then
    who := public.public_name(auth.uid());
    perform public.notify(pro, format('%s picked your answer as the best.', who), '/questions/' || q);
  end if;
end;
$$;

-- «Скипидар» is a solvent, not an insult.
-- (last text: 0094)
create or replace function public.bad_text_plain(s text) returns boolean
language sql immutable as $$
  select t ~ $r$(fuck|shit(?!a|o|su|zu|eru)|bitch|cunt(?!h)|asshole|whore|nigg(?!l)|fagg|porn(?!chai|sak|thip|tip)|pussy(?![ -]willow)|motherf|mierda|chingad|pendej|cabron|maricon|пизд|шлюх|дерьм|говн|залуп(?!ил|лен)|пидор|(?<!ски)пидар|гандон|pizd|blyad|blyat|pidor|zalup)$r$
      or t ~ $r$(^|[^a-zа-я])(cock|cocks|sex(?![ -]bolt)|sexy|anal|cum|tits|boobs?|penis|vagina|rape|slut|bastard(?![ -](file|cut|rasp|saw|thread|size))|retard|nude|ass|puta|puto|culo|verga|joto|pinche|жоп[аыуе]|сук[аи]|мудак|мраз[ьи]|еба[лт]|ебл[аио]|zhop[ae]|suka)($|[^a-zа-я])$r$
      or t ~ $r$(^|[^a-zа-я])(ебан|заеб|уеб|выеб|отъеб|выбляд|бля([дт]|$|[^а-я])|(на|по|ни|до|о|а|за|от)?ху[йяеию])$r$
    -- valves are called so: ball cock, sill cock, stopcock
    from (select regexp_replace(s, $r$(ball|sill|stop|pet|bib|gas|curb|corporation|drain|hose|air|water|angle|test|gauge|pilot|shut-?off|cut-?off)[ -]?cocks?|boob lights?|nude (paint|colou?r|shade|tone)s?|ass['’]y|cum laude|same[ -]sex|pinche (aqui|aca|el boton|el enlace|de cocina)$r$, ' ', 'g') as t) x
$$;

-- (last text: 0071)
create or replace function public.set_handle(new_handle text) returns text
language plpgsql security definer set search_path = public as $$
declare h text := lower(trim(new_handle)); cur text;
begin
  if h !~ '^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$' or h like '%--%' then raise exception 'handle: 3-30 letters, digits or dashes'; end if;
  if public.bad_text(h) or public.bad_text(replace(h, '-', ' ')) then raise exception 'handle: rude words'; end if;
  if public.is_reserved_handle(h) then raise exception 'handle: this address is reserved'; end if;
  select slug into cur from public.pros where id = auth.uid() for update;
  if cur is null then raise exception 'not a pro'; end if;
  if h = cur then return h; end if;
  perform pg_advisory_xact_lock(least(hashtext('nf_handle:' || h), hashtext('nf_handle:' || cur)));
  perform pg_advisory_xact_lock(greatest(hashtext('nf_handle:' || h), hashtext('nf_handle:' || cur)));
  if exists (select 1 from public.pros where slug = h) or exists (select 1 from public.companies where slug = h)
     or exists (select 1 from public.pro_handles where handle = h and pro_id is distinct from auth.uid()) then
    raise exception 'handle: this address is taken';
  end if;
  insert into public.pro_handles (handle, pro_id) values (cur, auth.uid()) on conflict (handle) do nothing;
  delete from public.pro_handles where handle = h and pro_id = auth.uid();
  update public.pros set slug = h where id = auth.uid();
  return h;
end;
$$;

-- Invites to a job: one that was moved after a "yes" remembers it, so whoever counted on the helper hears that nobody comes.
alter table public.job_invites add column if not exists was_yes boolean not null default false, add column if not exists silent_told timestamptz;

-- (last text: 0097)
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
    perform public.notify(b.client_id, public.public_name(v.from_id) || ' will come to your visit on ' || public.pacific_stamp(b.starts_at) || ' without '
        || public.public_name(v.to_id) || '.', '/orders/' || b.id)
      from public.bookings b where b.id = v.booking_id and b.pro_id = v.from_id and b.starts_at > now() and b.status in ('confirmed', 'on_the_way', 'in_progress');
  end if;
end;
$$;

-- (last text: 0097)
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
  update public.job_invites set status = case when yes then 'yes' else 'no' end, answer_note = left(btrim(coalesce(words, '')), 300), answered_at = now(), was_yes = false where id = i;
  perform public.notify(v.from_id, public.public_name(me) || case when yes then ' will come to the job on ' else ' cannot come to the job on ' end
    || public.pacific_stamp(v.starts_at) || '.', '/friends/job/' || i);
  -- a second person comes to the client's home: the client hears who, before the day
  if yes and b.starts_at is not null then
    perform public.notify(b.client_id, public.public_name(v.from_id) || ' will bring a helper to your visit on ' || public.pacific_stamp(b.starts_at)
      || ': ' || public.public_name(me) || '.', '/orders/' || b.id);
  -- the visit moved, and the helper the client was told about cannot come any more
  elsif not yes and v.was_yes and b.starts_at > now() and b.pro_id = v.from_id and b.status in ('requested', 'confirmed', 'on_the_way', 'in_progress') then
    perform public.notify(b.client_id, public.public_name(v.from_id) || ' will come to your visit on ' || public.pacific_stamp(b.starts_at) || ' without '
        || public.public_name(me) || '.', '/orders/' || b.id);
  end if;
end;
$$;

-- (last text: 0097)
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
      update public.job_invites set starts_at = t, status = 'asked', moved = true, was_yes = v.was_yes or v.status = 'yes', silent_told = null, answered_at = null, answer_note = '' where id = v.id;
      perform public.notify(v.to_id, public.public_name(v.from_id) || ' moved the job to ' || public.pacific_stamp(t) || '. Can you still come?', '/friends/job/' || v.id);
    end if;
  end loop;
  return null;
end;
$$;

-- Two hours before the job and still no answer: the one who asked hears it once, while there is time to call or to ask somebody else.
create or replace function public.invites_silent() returns int
language plpgsql security definer set search_path = public as $$
declare v public.job_invites; n int := 0;
begin
  for v in select * from public.job_invites where status = 'asked' and silent_told is null and starts_at > now() and starts_at <= now() + interval '2 hours'
             and created_at < now() - interval '30 minutes' order by id for update skip locked loop
    update public.job_invites set silent_told = now() where id = v.id;
    perform public.notify(v.from_id, format('%s has not answered about the job on %s yet. Call them or invite somebody else.', public.public_name(v.to_id), public.pacific_stamp(v.starts_at)), '/friends/job/' || v.id);
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function public.invites_silent() from public, anon, authenticated;

-- (last text: 0078)
create or replace function public.deal_upkeep() returns integer
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.quotes q set status = 'closed', decided_at = now()
   where q.status = 'sent' and q.booking_id is not null
     and exists (select 1 from public.bookings b where b.id = q.booking_id and b.status in ('done', 'cancelled'));
  get diagnostics n = row_count;
  return n + public.invoice_reminders() + public.invites_silent();
end;
$$;

-- 10. Alerts about a new pro ----------------------------------------------------------------------------------------------------------------

-- The cities of the site with their centers (web/lib/areas.ts).
create or replace function public.city_spots() returns table (name text, lat numeric, lng numeric)
language sql immutable set search_path = public as $$
  select v.name, v.lat, v.lng from (values
    ('San Francisco', 37.7749, -122.4194), ('Daly City', 37.6879, -122.4702), ('South San Francisco', 37.6547, -122.4077), ('San Bruno', 37.6305, -122.4111), ('Millbrae', 37.5985, -122.3872),
    ('Burlingame', 37.5841, -122.3661), ('San Mateo', 37.563, -122.3255), ('Foster City', 37.5585, -122.2711), ('Belmont', 37.5202, -122.2758), ('San Carlos', 37.5072, -122.2605),
    ('Redwood City', 37.4852, -122.2364), ('Menlo Park', 37.453, -122.1817), ('Palo Alto', 37.4419, -122.143), ('Los Altos', 37.3852, -122.1141), ('Mountain View', 37.3861, -122.0839),
    ('Sunnyvale', 37.3688, -122.0363), ('Santa Clara', 37.3541, -121.9552), ('Cupertino', 37.323, -122.0322), ('San Jose', 37.3382, -121.8863), ('Milpitas', 37.4323, -121.8996),
    ('Fremont', 37.5485, -121.9886), ('Hayward', 37.6688, -122.0808), ('Oakland', 37.8044, -122.2712), ('Half Moon Bay', 37.4636, -122.4286)
  ) v(name, lat, lng);
$$;
revoke all on function public.city_spots() from public, anon, authenticated;

-- Does this pro come to that city? The area drawn on the map decides (a circle with half a mile to spare, or a polygon), as in the
-- search. Without one: 25 miles around a city the pro names, or the whole Bay Area when they say so.
create or replace function public.pro_comes_to(p public.pros, city text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare c record; t text := lower(concat_ws(' · ', p.area, p.online_area)); poly jsonb := p.service_polygon; n int; i int; j int; inside boolean := false; yi numeric; xi numeric; yj numeric; xj numeric;
begin
  if btrim(coalesce(city, '')) = '' then return true; end if;
  select * into c from public.city_spots() s where lower(s.name) = lower(btrim(city));
  if c.name is null then return position(lower(btrim(city)) in t) > 0; end if;
  if p.base_lat is not null and p.base_lng is not null then
    if jsonb_typeof(poly) = 'array' and jsonb_array_length(poly) >= 3 then
      n := jsonb_array_length(poly); j := n - 1;
      for i in 0 .. n - 1 loop
        yi := (poly -> i ->> 0)::numeric; xi := (poly -> i ->> 1)::numeric; yj := (poly -> j ->> 0)::numeric; xj := (poly -> j ->> 1)::numeric;
        if (yi > c.lat) <> (yj > c.lat) and c.lng < (xj - xi) * (c.lat - yi) / (yj - yi) + xi then inside := not inside; end if;
        j := i;
      end loop;
      return inside;
    end if;
    return public.flat_miles(p.base_lat, p.base_lng, c.lat, c.lng) <= coalesce(p.service_radius_mi, 15) + 0.5;
  end if;
  return t like '%bay area%' or exists (select 1 from public.city_spots() s where position(lower(s.name) in t) > 0 and public.flat_miles(s.lat, s.lng, c.lat, c.lng) <= 25);
end;
$$;
-- Miles between two points, on a flat map (right within the Bay Area).
create or replace function public.flat_miles(a_lat numeric, a_lng numeric, b_lat numeric, b_lng numeric) returns numeric
language sql immutable set search_path = public as $$
  select sqrt(power((a_lat - b_lat) * 69, 2) + power((a_lng - b_lng) * 69 * cos(radians((a_lat + b_lat) / 2))::numeric, 2));
$$;
revoke all on function public.pro_comes_to(public.pros, text) from public, anon, authenticated;
revoke all on function public.flat_miles(numeric, numeric, numeric, numeric) from public, anon, authenticated;

-- (last text: 0023)
create or replace function public.pro_verified_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'verified' and not coalesce(new.is_demo, false) and (tg_op = 'INSERT' or old.status is distinct from 'verified') then
    perform public.notify(s.user_id, format('New verified pro on NovaFides: %s.', new.display_name), '/pro/' || new.slug)
    from public.saved_searches s
    where (s.trade is null or s.trade = new.trade)
      and (s.city is null or public.pro_comes_to(new, s.city))
      and s.user_id <> new.id
      -- a page that was stopped and opened again is not new for those who were told once
      and not exists (select 1 from public.notifications n where n.user_id = s.user_id and n.link = '/pro/' || new.slug and n.body like 'New verified pro on NovaFides: %');
  end if;
  return new;
end;
$$;

-- The shared list shows the same marks as the pro's own card.
-- (last text: 0071)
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
        'slug', p.slug, 'name', p.display_name, 'trade', p.trade, 'custom_trade', p.custom_trade,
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

-- 11. Finished jobs -------------------------------------------------------------------------------------------------------------------------

-- One number on the page, in the job history, in the passport and for the level: the visits that were finished. (The view added up the
-- jobs of the catalog, so a job agreed on in a typed quote did not count.) Demo profiles keep their drawn number.
create or replace function public.pro_done_jobs(p uuid) returns bigint
language sql stable security definer set search_path = public as $$
  select case when x.is_demo then (select coalesce(sum(ps.jobs_count), 0) from public.pro_services ps where ps.pro_id = p)
              else (select count(*) from public.bookings b where b.pro_id = p and b.status = 'done') end
    from public.pros x where x.id = p;
$$;
revoke all on function public.pro_done_jobs(uuid) from public;
grant execute on function public.pro_done_jobs(uuid) to anon, authenticated;

-- (last text: 0077)
create or replace view public.pro_stats with (security_invoker = true) as
 WITH pub AS (
         SELECT r_1.id,
            r_1.booking_id,
            r_1.client_id,
            r_1.pro_id,
            r_1.company_id,
            r_1.author_name,
            r_1.service_id,
            r_1.tier,
            r_1.punctuality,
            r_1.workmanship,
            r_1.cleanliness,
            r_1.communication,
            r_1.pricing,
            r_1.body,
            r_1.resolved,
            r_1.updated_once,
            r_1.publish_at,
            r_1.hidden,
            r_1.created_at,
            r_1.weight,
            r_1.weight_reason,
            r_1.weight_by_admin,
            r_1.needs_review,
            r_1.helpful_count,
            r_1.office_score,
            r_1.overall,
            r_1.public_noted,
            r_1.changed_at,
            review_score(r_1.*) AS s
           FROM reviews r_1
          WHERE r_1.publish_at <= now() AND NOT r_1.hidden
        )
 SELECT p.id AS pro_id,
    count(r.id) AS reviews,
    round(sum(r.weight * r.s) / NULLIF(sum(r.weight), 0::numeric), 2) AS rating,
    round(sum(r.weight * r.punctuality::numeric) / NULLIF(sum(r.weight) FILTER (WHERE r.punctuality IS NOT NULL), 0::numeric) * 20::numeric) AS punctuality,
    round(sum(r.weight * r.workmanship::numeric) / NULLIF(sum(r.weight) FILTER (WHERE r.workmanship IS NOT NULL), 0::numeric) * 20::numeric) AS workmanship,
    round(sum(r.weight * r.cleanliness::numeric) / NULLIF(sum(r.weight) FILTER (WHERE r.cleanliness IS NOT NULL), 0::numeric) * 20::numeric) AS cleanliness,
    round(sum(r.weight * r.communication::numeric) / NULLIF(sum(r.weight) FILTER (WHERE r.communication IS NOT NULL), 0::numeric) * 20::numeric) AS communication,
    round(sum(r.weight * r.pricing::numeric) / NULLIF(sum(r.weight) FILTER (WHERE r.pricing IS NOT NULL), 0::numeric) * 20::numeric) AS pricing,
    pro_done_jobs(p.id) AS jobs,
    count(r.id) FILTER (WHERE r.weight < 1::numeric) AS not_full,
    round((3::numeric * 4.2 + COALESCE(sum(r.weight * r.s), 0::numeric)) / (3::numeric + COALESCE(sum(r.weight), 0::numeric)), 3) AS rank_score,
    count(r.id) FILTER (WHERE r.weight > 0::numeric) AS counted,
    count(r.id) FILTER (WHERE round(r.s) = 5::numeric) AS stars5,
    count(r.id) FILTER (WHERE round(r.s) = 4::numeric) AS stars4,
    count(r.id) FILTER (WHERE round(r.s) = 3::numeric) AS stars3,
    count(r.id) FILTER (WHERE round(r.s) = 2::numeric) AS stars2,
    count(r.id) FILTER (WHERE round(r.s) = 1::numeric) AS stars1
   FROM pros p
     LEFT JOIN pub r ON r.pro_id = p.id
  GROUP BY p.id;

notify pgrst, 'reload schema';
