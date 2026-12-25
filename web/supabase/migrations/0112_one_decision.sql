-- 0112: the administrator decides once, by what stood on the page (after the second review, part F).
-- Two windows, or a page left open, could undo a decision: a license confirmed in one and stopped in the other, an approval over a
-- refusal, a review hidden for words its writer had already corrected. Every decision is one step here now: it takes the row, looks
-- whether the question is still the one of the page, and changes the page, the jobs, the note and the journal together or not at all.
-- The CSLB list is replaced as a whole: a license that left the list leaves the site's copy too.

-- 1. A page that was closed always has a way back ------------------------------------------------------------------------------
-- refuse_check (0103) writes the reason. A page closed by any other way (the old site in the minutes of a release, a hand in the
-- database) had none: the person saw no reason and could ask nobody to look again.
create or replace function public.refusal_made() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'pros' then insert into public.refusals (pro_id, reason) values (new.id, 'please contact support') on conflict do nothing;
  else insert into public.refusals (company_id, reason) values (new.id, 'please contact support') on conflict do nothing; end if;
  return null;
end;
$$;
revoke all on function public.refusal_made() from public, anon, authenticated;
drop trigger if exists pros_refusal_made on public.pros;
create trigger pros_refusal_made after update of status on public.pros for each row when (new.status = 'suspended' and old.status is distinct from new.status) execute function public.refusal_made();
drop trigger if exists companies_refusal_made on public.companies;
create trigger companies_refusal_made after update of status on public.companies for each row when (new.status = 'suspended' and old.status is distinct from new.status) execute function public.refusal_made();
insert into public.refusals (pro_id, reason) select p.id, 'please contact support' from public.pros p where p.status = 'suspended' on conflict do nothing;
insert into public.refusals (company_id, reason) select c.id, 'please contact support' from public.companies c where c.status = 'suspended' on conflict do nothing;

-- "Once a day" counts from the request, also when it was answered with another refusal in the same hour.
alter table public.refusals add column if not exists asked_at timestamptz;
update public.refusals set asked_at = again_at where asked_at is null and again_at is not null;
create or replace function public.ask_check(p_kind text, who uuid, words text, number text default null) returns void
language plpgsql security definer set search_path = public as $$
declare t text := left(btrim(coalesce(words, '')), 500); x public.refusals; num text := regexp_replace(coalesce(number, ''), '\D', '', 'g');
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  -- the page is held first, then its refusal: the order of the administrator's decisions
  if p_kind = 'pro' then
    perform 1 from public.pros p where p.id = who and who = auth.uid() and p.status = 'suspended' for no key update;
    if found then select r.* into x from public.refusals r where r.pro_id = who for update; end if;
  else
    perform 1 from public.companies c where c.id = who and c.owner_id = auth.uid() and c.status = 'suspended' for no key update;
    if found then select r.* into x from public.refusals r where r.company_id = who for update; end if;
  end if;
  if x.id is null then raise exception 'check: nothing to ask'; end if;
  if x.asked_at > now() - interval '1 day' then raise exception 'check: asked already'; end if;
  if char_length(t) < 5 then raise exception 'check: say what you corrected'; end if;
  if num <> '' and num !~ '^[0-9]{5,8}$' then raise exception 'license format: 5 to 8 digits'; end if;
  if p_kind = 'pro' then
    if num <> '' and num is distinct from (select p.license_no from public.pros p where p.id = who) then perform public.submit_license(num); end if;
  else
    update public.companies set license_no = case when num <> '' then num else license_no end, status = 'pending' where id = who;
  end if;
  update public.refusals set again_at = now(), asked_at = now(), again_words = t where id = x.id;
  perform public.note_admins(case when p_kind = 'pro' then 'A pro who was not approved asks for another check.' else 'A company that was not approved asks for another check.' end,
    case when p_kind = 'pro' then '/admin#refused' else '/admin#companies' end);
end;
$$;

-- 2. The license of a pro ------------------------------------------------------------------------------------------------------
-- The jobs that need a license: opened when a license covers the pro (an own one or that of a checked company), closed without one.
create or replace function public.license_jobs(who uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.pro_license_no(who) is not null then
    update public.pro_services set active = true, needs_approval = false where pro_id = who and needs_approval;
    update public.pro_custom_services set needs_approval = false where pro_id = who and needs_approval;
  else
    update public.pro_custom_services set needs_approval = true where pro_id = who and not needs_approval and (price >= 1000 or public.permit_name(name));
    update public.pro_services ps set active = false, needs_approval = false from public.services s
     where ps.pro_id = who and s.id = ps.service_id
       and (ps.needs_approval or (ps.active and (s.needs_permit or coalesce(nullif(ps.price, 0), (s.price_low + s.price_high) / 2) >= 1000)));
  end if;
end;
$$;
revoke all on function public.license_jobs(uuid) from public, anon, authenticated;

-- A number that was not confirmed is taken off. The jobs go first: without a number the database takes no change of a big own job.
create or replace function public.license_off(who uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.pros set license_status = 'none', license_checked_at = now() where id = who;
  perform public.license_jobs(who);
  update public.pros set license_no = null where id = who;
end;
$$;
revoke all on function public.license_off(uuid) from public, anon, authenticated;

-- The checked company whose license covers this pro's work, when the own one does not (any more): their jobs stay open.
create or replace function public.license_from(who uuid) returns text
language sql stable security definer set search_path = public as $$
  select c.name from public.pros p join public.companies c on c.id = p.company_id
   where p.id = who and p.license_status is distinct from 'verified' and public.pro_license_no(p.id) is not null;
$$;
revoke all on function public.license_from(uuid) from public, anon, authenticated;

-- "Licenses to check": the administrator looked at this number on the CSLB site. Null: it does not wait any more (decided in another
-- window, the page was stopped), or the pro has sent another number; then nothing is changed. 'covered': the number is taken off, and
-- the license of their company covers the jobs.
drop function if exists public.license_answer(uuid, text, boolean);
create or replace function public.license_answer(who uuid, num text, ok boolean) returns text
language plpgsql security definer set search_path = public as $$
declare p public.pros; co text;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  select * into p from public.pros where id = who for no key update;
  if p.id is null or p.license_no is distinct from num or p.license_status is distinct from 'pending' or p.status <> 'verified' then return null; end if;
  if ok then
    if num !~ '^[0-9]{5,8}$' then raise exception 'license format: 5 to 8 digits'; end if;
    update public.pros set license_status = 'verified', license_checked_at = now() where id = who;
    perform public.license_jobs(who);
    perform public.notify(who, 'Your CSLB license is confirmed. Jobs that need a license are open to you now.', '/account/profile#license');
  else
    perform public.license_off(who); co := public.license_from(who);
    perform public.notify(who, case when co is not null then format('We could not confirm your CSLB license number, so it was removed. The license of %s still covers your jobs.', co)
      else 'We could not confirm your CSLB license number, so it was removed. For now you take jobs under $1,000 without a permit.'
        || case when p.company_id is null and p.trade <> 'handyman' then ' Check the number and send it again in your account.' else '' end /* (a technician and a handyman have no field for a number) */ end, '/account/profile#license');
  end if;
  insert into public.admin_log (admin_id, action, target, note) values (auth.uid(), case when ok then 'License confirmed' else 'License not confirmed, number removed' end, left(p.display_name, 200), num);
  return case when co is null then 'done' else 'covered' end;
end;
$$;
revoke all on function public.license_answer(uuid, text, boolean) from public, anon;
grant execute on function public.license_answer(uuid, text, boolean) to authenticated;

-- "Licenses that ended": the card must still stand in that list. "Still active" pressed in another window took it out.
-- {"company": name}: the license of that company still covers the pro, so no job was closed.
create or replace function public.license_decide(p_kind text, who uuid, num text, gone boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare nm text; co text;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if p_kind = 'pro' then
    select display_name into nm from public.pros where id = who and license_no = num and license_status = 'verified' for no key update;
  else
    select name into nm from public.companies where id = who and license_no = num and status = 'verified' for no key update;
  end if;
  if nm is null or not exists (select 1 from public.lapsed_licenses() l where l.kind = p_kind and l.id = who and l.license_no = num) then raise exception 'license changed: look at it again'; end if;
  if not gone then
    if p_kind = 'pro' then update public.pros set license_checked_at = now() where id = who; else update public.companies set license_checked_at = now() where id = who; end if;
    insert into public.admin_log (admin_id, action, target, note) values (auth.uid(), 'License still active', left(nm, 200), num);
    return '{}';
  end if;
  if p_kind = 'company' then return public.refuse_check('company', who, format('the CSLB license #%s is not active in the official list', num)); end if;
  update public.pros set license_status = 'expired', license_checked_at = now() where id = who;
  -- a checked company's license may still cover this pro
  if public.pro_license_no(who) is null then
    update public.pro_services ps set active = false, needs_approval = true from public.services s
     where ps.pro_id = who and s.id = ps.service_id and ps.active and (s.needs_permit or coalesce(nullif(ps.price, 0), (s.price_low + s.price_high) / 2) >= 1000);
    update public.pro_custom_services set needs_approval = true where pro_id = who and (price >= 1000 or public.permit_name(name));
  end if;
  co := public.license_from(who);
  perform public.notify(who, case when co is not null then format('Your CSLB license #%s is not active in the official list. The license of %s still covers your jobs.', num, co)
    else format('Your CSLB license #%s is not active in the official list. Jobs of $1,000 or more and jobs with a permit are closed until you send an active number.', num) end, '/account/profile#license');
  insert into public.admin_log (admin_id, action, target, note) values (auth.uid(), 'License ended', left(nm, 200), num);
  return case when co is null then '{}' else jsonb_build_object('company', co) end; -- whose license covers the jobs: they stay open
end;
$$;

-- 3. The check of a new page, or of one that was refused, in one step ----------------------------------------------------------
-- `num`: the license number on the card ('' = none); `seen`: the status it showed; `refused`: when the refusal on it was written.
-- 'before': decided in another window meanwhile. 'changed': another number stands there now. Then nothing is changed.
-- 'approved-no': the pro works, but the number was not confirmed and is taken off; 'approved-covered': the same, and the license of
-- their company covers the jobs.
create or replace function public.approve_check(p_kind text, who uuid, num text, seen text default null, refused timestamptz default null,
  lic_ok boolean default false, id_ok boolean default false, ins text default null) returns text
language plpgsql security definer set search_path = public as $$
declare n text := btrim(coalesce(num, '')); p public.pros; c public.companies; shut timestamptz; ok boolean := coalesce(lic_ok, false) and btrim(coalesce(num, '')) <> ''; bad boolean; co text;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if ins is not null and ins not in ('liability', 'workers_comp', 'both') then raise exception 'insurance: pick the kind'; end if;
  if p_kind = 'pro' then
    select * into p from public.pros where id = who for no key update;
    if p.id is null then raise exception 'check: not found'; end if;
    select r.at into shut from public.refusals r where r.pro_id = who;
    if p.status = 'verified' or (seen is not null and seen <> p.status) or (refused is not null and refused is distinct from shut) then return 'before'; end if;
    if coalesce(p.license_no, '') <> n then return 'changed'; end if;
    if ok and n !~ '^[0-9]{5,8}$' then raise exception 'license format: 5 to 8 digits'; end if;
    bad := n <> '' and not ok;
    update public.pros set status = 'verified', license_status = case when ok then 'verified' else 'none' end, license_checked_at = now(),
      id_verified = coalesce(id_ok, false), insured = ins is not null, insurance_kind = ins where id = who;
    if bad then perform public.license_off(who); co := public.license_from(who); elsif public.pro_license_no(who) is not null then perform public.license_jobs(who); end if;
    perform public.notify(who, case
        when co is not null then format('We checked your profile. We could not confirm your CSLB license number, so it was removed. The license of %s still covers your jobs.', co)
        when bad then 'We checked your profile. We could not confirm your CSLB license number, so it was removed. For now you take jobs under $1,000 without a permit.'
          || case when p.company_id is null and p.trade <> 'handyman' then ' Check the number and send it again in your account.' else '' end
        when p.status = 'suspended' then 'We checked your page again: it is open, and clients can ask you for visits.'
        else 'We checked your profile: the “not checked yet” label is gone from your page.' end, case when bad then '/account/profile#license' else '/pro' end);
    insert into public.admin_log (admin_id, action, target) values (auth.uid(), case when bad then 'Pro approved, license not confirmed' else 'Pro approved' end, left(p.display_name, 200));
    return case when co is not null then 'approved-covered' when bad then 'approved-no' else 'approved' end;
  elsif p_kind = 'company' then
    select * into c from public.companies where id = who for no key update;
    if c.id is null then raise exception 'check: not found'; end if;
    select r.at into shut from public.refusals r where r.company_id = who;
    if c.status = 'verified' or (seen is not null and seen <> c.status) or (refused is not null and refused is distinct from shut) then return 'before'; end if;
    if coalesce(c.license_no, '') <> n then return 'changed'; end if;
    if n !~ '^[0-9]{5,8}$' then raise exception 'license format: 5 to 8 digits'; end if;
    update public.companies set status = 'verified' where id = who;
    -- its license covers its technicians: the jobs that waited for it are open
    perform public.license_jobs(t.id) from public.pros t where t.company_id = who;
    perform public.notify(c.owner_id, 'Your company is verified and now public on NovaFides.', '/business');
    insert into public.admin_log (admin_id, action, target) values (auth.uid(), 'Company approved', left(c.name, 200));
    return 'approved';
  end if;
  raise exception 'check: not found';
end;
$$;
revoke all on function public.approve_check(text, uuid, text, text, timestamptz, boolean, boolean, text) from public, anon;
grant execute on function public.approve_check(text, uuid, text, text, timestamptz, boolean, boolean, text) to authenticated;

-- 4. Reviews -------------------------------------------------------------------------------------------------------------------
-- `edited`: whether the writer's one correction stood on the page (reviews.updated_once). False: decided already, nothing is changed.
drop function if exists public.admin_review_hide(uuid, bigint, text, text);
create or replace function public.admin_review_hide(rid uuid, report bigint default null, why text default null, words text default null, edited boolean default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare rv public.reviews; q public.review_reports; x record; t text := nullif(left(btrim(coalesce(words, '')), 500), ''); reason text; nm text;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  reason := coalesce(why, (select r.reason from public.review_reports r where r.id = report and r.review_id = rid));
  if reason is null or reason not in ('not_a_customer', 'extortion', 'abuse', 'personal_data', 'competitor', 'other') then raise exception 'review: pick a reason'; end if;
  select * into rv from public.reviews where id = rid for update;
  if rv.id is null then raise exception 'no such review'; end if;
  if report is not null then
    select * into q from public.review_reports r where r.id = report and r.review_id = rid for update;
    if q.id is null or q.status <> 'open' then return false; end if; -- answered in another window
  elsif rv.hidden or not rv.needs_review then return false; -- the list of odd patterns: decided in another window
  end if;
  if edited is not null and edited is distinct from coalesce(rv.updated_once, false) then raise exception 'review: changed since'; end if;
  update public.reviews set hidden = true, hidden_reason = reason, weight_by_admin = weight_by_admin or needs_review, needs_review = false where id = rid;
  for x in update public.review_reports set status = 'upheld', answer = t, decided_at = now() where review_id = rid and status = 'open' returning reporter_id loop
    perform public.notify(x.reporter_id, format('The review from %s that you reported is hidden now.', rv.author_name), public.review_place(rv, x.reporter_id));
  end loop;
  if rv.hidden then return true; end if; -- hidden before: its writer knows
  nm := coalesce(public.public_name(rv.pro_id), 'the pro');
  perform public.notify(rv.client_id, format(case reason
      when 'not_a_customer' then 'Your review of %s is hidden: it does not come from a customer of this pro.'
      when 'extortion' then 'Your review of %s is hidden: it was used to ask for money or a discount.'
      when 'abuse' then 'Your review of %s is hidden: it has insults or threats.'
      when 'personal_data' then 'Your review of %s is hidden: it shows private data.'
      when 'competitor' then 'Your review of %s is hidden: it comes from a competitor of this pro.'
      else 'Your review of %s is hidden: it breaks the rules of the site.' end, nm), '/orders/' || rv.booking_id);
  return true;
end;
$$;
revoke all on function public.admin_review_hide(uuid, bigint, text, text, boolean) from public, anon;
grant execute on function public.admin_review_hide(uuid, bigint, text, text, boolean) to authenticated;

drop function if exists public.admin_review_decide(uuid, text);
create or replace function public.admin_review_decide(rid uuid, decision text, edited boolean default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare rv public.reviews;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if decision not in ('count', 'keep') then raise exception 'unknown decision'; end if;
  select * into rv from public.reviews where id = rid for update;
  if rv.id is null or rv.hidden or not rv.needs_review then return false; end if;
  if edited is not null and edited is distinct from coalesce(rv.updated_once, false) then raise exception 'review: changed since'; end if;
  if decision = 'count' then
    update public.reviews set weight = 1, weight_reason = 'admin', weight_by_admin = true, needs_review = false where id = rid;
  else
    update public.reviews set weight_by_admin = true, needs_review = false where id = rid;
  end if;
  return true;
end;
$$;
revoke all on function public.admin_review_decide(uuid, text, boolean) from public, anon;
grant execute on function public.admin_review_decide(uuid, text, boolean) to authenticated;

-- 5. Who wrote what in the chat of a report ------------------------------------------------------------------------------------
-- The client talks with the office and with the technician of a company. The office's words stood under the technician's name.
-- `name`: the person who wrote (the administrator reads only the chats somebody reported).
drop function if exists public.admin_problem_chat(uuid);
create or replace function public.admin_problem_chat(p_id uuid)
returns table (at timestamptz, who text, body text, photo_url text, name text)
language plpgsql stable security definer set search_path = public as $$
declare b public.bookings;
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  select bk.* into b from public.problems pr join public.bookings bk on bk.id = pr.booking_id where pr.id = p_id;
  if b.id is null then return; end if;
  return query
    select m.created_at, case when m.auto then 'auto' when m.sender_id = b.client_id then 'client' when c.pro_id is not null and m.sender_id = c.pro_id then 'pro' when c.company_id is not null then 'office' else 'pro' end,
           m.body, m.photo_url, case when not m.auto then public.public_name(m.sender_id) end
      from public.messages m join public.conversations c on c.id = m.conversation_id
     where c.peer_id is null and c.client_id = b.client_id
       and (c.booking_id = b.id or (b.pro_id is not null and c.pro_id = b.pro_id) or (b.company_id is not null and c.company_id = b.company_id))
     order by m.created_at desc, m.id desc limit 300;
end;
$$;
revoke all on function public.admin_problem_chat(uuid) from public, anon;
grant execute on function public.admin_problem_chat(uuid) to authenticated;

drop function if exists public.admin_report_chat(bigint);
create or replace function public.admin_report_chat(r_id bigint)
returns table (at timestamptz, who text, body text, photo_url text, name text)
language plpgsql stable security definer set search_path = public as $$
declare r public.user_reports; c public.conversations;
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  select * into r from public.user_reports where id = r_id and what = 'chat';
  select * into c from public.conversations where id = r.conversation_id;
  if c.id is null then return; end if;
  return query
    select m.created_at, case when m.auto then 'auto' when (m.sender_id = c.client_id) = (r.reporter_id = c.client_id) then 'reporter' else 'other' end, m.body, m.photo_url,
           case when m.auto then null when c.peer_id is not null then public.neighbor_name(m.sender_id) else public.public_name(m.sender_id) end
      from public.messages m where m.conversation_id = c.id order by m.created_at desc, m.id desc limit 100;
end;
$$;
revoke all on function public.admin_report_chat(bigint) from public, anon;
grant execute on function public.admin_report_chat(bigint) to authenticated;

-- 6. The CSLB list ---------------------------------------------------------------------------------------------------------------
-- The file has only the licenses of today: one that was revoked or closed is simply not in the next file. The site kept its old row,
-- which said "active" until the old end date. Now each upload has a number, every row carries the number of the upload that brought it,
-- and the end of a whole upload takes out what the file did not have. An upload that broke off takes nothing out and is not named as
-- the list of the site; the rows it brought are true ones, only newer.
alter table public.cslb_imports add column if not exists done_at timestamptz; -- null: under way, or broken off
update public.cslb_imports set done_at = created_at where done_at is null and rows > 0;
alter table public.cslb_imports alter column done_at set default now();
alter table public.cslb_licenses add column if not exists import_id bigint;
drop policy if exists cslb_admin on public.cslb_licenses;
create policy cslb_admin on public.cslb_licenses for all using ((select public.is_admin()))
  with check ((select public.is_admin()) and (import_id is null or import_id = (select max(i.id) from public.cslb_imports i))); -- a second upload ends the first one

create or replace function public.cslb_start() returns bigint
language plpgsql security definer set search_path = public as $$
declare n bigint;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  perform pg_advisory_xact_lock(hashtextextended('nf_cslb', 0)); -- the end of one upload and the start of the next do not cross
  insert into public.cslb_imports (rows, done_at) values (0, null) returning id into n;
  return n;
end;
$$;
revoke all on function public.cslb_start() from public, anon;
grant execute on function public.cslb_start() to authenticated;

-- `sent`: how many lines the page sent. Refused, with nothing taken out, when lines got lost on the way or when the file has much less
-- than the last whole one (a list of one county, half a file). From month to month the list changes by about one line in a hundred: more
-- than three in a hundred less may be a download that broke off, so the administrator says first that the file is whole (`sure`).
-- `kept`: the licenses of lines the page could not read (a wrong date): their old rows stay.
drop function if exists public.cslb_finish(bigint, int, date);
create or replace function public.cslb_finish(imp bigint, sent int, dated date, kept text[] default null, sure boolean default false) returns jsonb
language plpgsql security definer set search_path = public set statement_timeout = '55s' as $$
declare n int; before int; gone int;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  perform pg_advisory_xact_lock(hashtextextended('nf_cslb', 0));
  perform 1 from public.cslb_imports where id = imp and done_at is null for update;
  if not found or imp <> (select max(id) from public.cslb_imports) then raise exception 'list: another upload was started'; end if;
  select count(*) into n from public.cslb_licenses where import_id = imp;
  select i.rows into before from public.cslb_imports i where i.done_at is not null order by i.id desc limit 1;
  if n = 0 or n < sent * 0.98 then raise exception 'list: lines were lost'; end if; -- (a number that stands twice in the file is one row)
  if before > 10000 and n < before * 0.8 then raise exception 'list: % of %', n, before; end if;
  if before > 10000 and n < before * 0.97 and not coalesce(sure, false) then raise exception 'list shorter: % of %', n, before; end if;
  delete from public.cslb_licenses where import_id is distinct from imp and license_no <> all (coalesce(kept, '{}'));
  get diagnostics gone = row_count;
  update public.cslb_imports set rows = n, data_date = dated, done_at = now() where id = imp;
  return jsonb_build_object('rows', n, 'gone', gone, 'pros', public.cslb_recheck_all());
end;
$$;
revoke all on function public.cslb_finish(bigint, int, date, text[], boolean) from public, anon;
grant execute on function public.cslb_finish(bigint, int, date, text[], boolean) to authenticated;

-- "Not in the list" says something only when a whole list was uploaded.
create or replace function public.lapsed_licenses()
returns table (kind text, id uuid, slug text, name text, license_no text, result text, found jsonb)
language sql stable security definer set search_path = public as $$
  select x.kind, x.id, x.slug, x.name, x.license_no, x.c ->> 'result', x.c
    from (select 'pro' as kind, p.id, p.slug, p.display_name as name, p.license_no, p.license_checked_at as seen, public.cslb_check(p.license_no, p.trade) as c
            from public.pros p where p.license_status = 'verified' and coalesce(p.license_no, '') <> '' and p.status = 'verified' and not coalesce(p.is_demo, false)
          union all
          select 'company', c.id, c.slug, c.name, c.license_no, c.license_checked_at, public.cslb_check(c.license_no, c.trade)
            from public.companies c where c.status = 'verified' and coalesce(c.license_no, '') <> '') x
    cross join (select exists (select 1 from public.cslb_imports i where i.done_at is not null and i.rows > 10000) as whole, (select max(updated) from public.cslb_licenses) as last) l
   where (x.c ->> 'result' = 'inactive' or (x.c ->> 'result' = 'not_found' and l.whole))
     and (x.seen is null or (x.seen at time zone 'America/Los_Angeles')::date < coalesce((x.c ->> 'list_date')::date, l.last)
          or ((x.c ->> 'expires')::date < current_date and (x.c ->> 'expires')::date >= (x.seen at time zone 'America/Los_Angeles')::date))
   order by x.name, x.id;
$$;
