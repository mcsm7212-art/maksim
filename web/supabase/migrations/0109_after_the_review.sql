-- 0109: what the second reading of the coming release found (an independent reviewer went over 0102-0108 and the pages).
--   1. The client's yes to photos of their home counts for the photos that were on their page, photo by photo; a file changed later
--      is a new photo.
--   2. A job of several days is over when its last day is over: nobody is asked on the second morning how it went.
--   3. A visit that takes longer meets the rest of the calendar: a promise to a colleague refuses it, a time taken in the pro's own
--      calendar is said; and the helpers of the visit follow its length whoever changed it.
--   4. A step from an old page: the page says which state it showed, and "decline" never cancels a visit that was confirmed meanwhile.
--   5. Bills from the start of the work on: a bill names the client in full, and a request is no reason to learn that name.
--   7. What comes late, or twice, on a weak phone line: "running late" from an old page, the same request from two tabs, an older sum after
--      the newer one. And the price the client was shown keeps the name of the pro it belongs to when the office sends another one.
--   8. A photo of a record is a file its writer put into the storage of the site, never an address of another site.
--   9. What eight walkers with a character met (27 December): who left a company's team went on opening its finished jobs and billing its
--      clients in its name; a technician who broke down on the way could not hand the visit back.
--  10. What eight testers met on the repaired site (27 December): a job done under a license could not be billed after that license had ended; the
--      quotes of a stopped company's technicians stayed open; a job passed on while a visit with the first pro stood.
--  11. What eight testers and a repeater met in the fifth round (27 December): the client of a job whose pro has no page any more could write to nobody; a finished
--      job put its kind of work on the pro's list; the office sent a technician to a client who had blocked them.
--   6. Smaller ones: a company stopped at the very moment of a request, the urgent extra after a move by the office, $0 quotes and
--      bills, an answer to a report written over another one, the calendar read again from an old address, notes about photos in a
--      chat, chats of closed accounts, emails that open the Team page, own jobs, and working hours saved in one step.

-- 9. A company's visit and the technician who left its team ------------------------------------------------------------------------

-- "Company jobs and office chats are closed to you", the site says to a technician who leaves a team, and "they lose access right away" to its
-- office. The finished visits stayed open to them all the same: the client's name, street and chat, and the buttons that send a bill in the
-- company's name, cancel the bill of the office or mark it paid. Now a visit of a company closes with the team row. One under way stays with
-- the technician until it is done: somebody stands at the client's door. Their page, their reviews and their number of jobs stay theirs.
create or replace function public.open_to_tech(co uuid, st text, who uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = public as $$
  select co is null or st in ('on_the_way', 'in_progress') or exists (select 1 from public.company_members m where m.company_id = co and m.profile_id = who);
$$;
revoke all on function public.open_to_tech(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.open_to_tech(uuid, text, uuid) to anon, authenticated, service_role; -- (the rule below asks it with the reader's rights)

-- (last text: 0001) The steps of a visit, its installed parts, its photos and the pro's marks of the client follow this rule: theirs look for the visit.
drop policy if exists bookings_read on public.bookings;
create policy bookings_read on public.bookings for select using (client_id = auth.uid() or (pro_id = auth.uid() and public.open_to_tech(company_id, status))
  or (company_id is not null and public.is_company_staff(company_id)) or public.is_admin());

-- (last texts: 0018, 0102, 0075, 0078, 0087)

create or replace function public.is_booking_party(b_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.bookings b where b.id = b_id and (b.client_id = auth.uid() or (b.pro_id = auth.uid() and public.open_to_tech(b.company_id, b.status))
    or (b.company_id is not null and public.is_company_staff(b.company_id))));
$$;

create or replace function public.shares_booking(other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.bookings b
    where b.client_id = other and b.status in ('confirmed', 'on_the_way', 'in_progress', 'done')
      and ((b.pro_id = auth.uid() and public.open_to_tech(b.company_id, b.status)) or (b.company_id is not null and public.is_company_staff(b.company_id))));
$$;

create or replace function public.quote_of_my_job(q_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  with recursive later(id, booking_id, depth) as (
    select q.id, q.booking_id, 1 from public.quotes q where q.id = q_id
    union all
    select n.id, n.booking_id, l.depth + 1 from public.quotes n join later l on n.replaces = l.id where l.depth < 100)
  select exists (select 1 from later l join public.bookings b on b.id = l.booking_id
                  where (b.pro_id = auth.uid() and public.open_to_tech(b.company_id, b.status)) or (b.company_id is not null and public.is_company_staff(b.company_id)));
$$;

create or replace function public.my_job_licensed(bid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.job_licensed(b.pro_id, b) from public.bookings b where b.id = bid and b.pro_id = auth.uid() and public.open_to_tech(b.company_id, b.status);
$$;

create or replace function public.set_warranty(b_id uuid, days int) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings;
begin
  select * into b from public.bookings where id = b_id for update;
  -- the signed-in checks of 0069 stay as they were: the job's pro or its company's staff, and an unknown answer counts as no
  if b.id is null or auth.uid() is null
     or not coalesce((b.pro_id = auth.uid() and public.open_to_tech(b.company_id, b.status)) or (b.company_id is not null and public.is_company_staff(b.company_id)), false) then raise exception 'not your job'; end if;
  if b.status not in ('in_progress', 'done') then raise exception 'the job has not started'; end if;
  if days is null or days < 0 or days > 3650 then raise exception 'bad warranty'; end if;
  if b.client_confirmed_at is not null and days < coalesce(b.warranty_days, 0) then raise exception 'warranty can only be extended'; end if;
  update public.bookings set warranty_days = days where id = b_id;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'warranty', jsonb_build_object('days', days));
end;
$$;

-- Money is stricter: a bill goes out in the company's name and under its license, so only its office and a technician who is on the team now
-- write one, cancel one or mark one paid. (Who left in the middle of a visit brings the work to its end; the office makes the bill.)
-- (last text: 0006)
create or replace function public.can_bill(b_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.bookings b where b.id = b_id
    and ((b.pro_id = auth.uid() and (b.company_id is null or public.is_company_member(b.company_id)))
         or (b.company_id is not null and public.is_company_staff(b.company_id))));
$$;

-- The money of a company's job is the company's: its office hears of every bill its technician sends, cancels or marks paid. It heard nothing, and
-- none of the three can be taken back. (last text: 0103)

create or replace function public.invoice_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare amt text := to_char(new.total, 'FM999G999G990D00'); job text; others numeric; over numeric := 0; what text;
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
  if new.company_id is not null and auth.uid() is not null and auth.uid() is distinct from new.client_id and not public.is_company_staff(new.company_id) then
    what := case when new.status in ('sent', 'paid') and (tg_op = 'INSERT' or old.status = 'draft') then case when public.account_closed(new.client_id)
          then '%1$s issued invoice %2$s ($%4$s). The client closed the account, so nothing went out: somebody has to send them the bill on paper or as a PDF.' else '%s sent invoice %s to %s ($%s).' end
      when tg_op = 'UPDATE' and new.status = 'paid' and old.status = 'sent' then '%s marked invoice %s to %s ($%s) as paid.'
      when tg_op = 'UPDATE' and new.status = 'void' and old.status = 'sent' then '%s cancelled invoice %s to %s ($%s).' end;
    if what is not null then
      perform public.notify(m.profile_id, format(what, public.public_name(auth.uid()), new.number, public.public_name(new.client_id), amt), '/invoice/' || new.id)
        from public.company_members m where m.company_id = new.company_id and m.role in ('owner', 'manager');
    end if;
  end if;
  return new;
end;
$$;

-- The notes a person cannot open any more leave the bell, and the emails that were to carry them.
create or replace function public.tidy_notes(who uuid) returns void
language plpgsql security definer set search_path = public as $$
declare cut bigint[];
begin
  -- one at a time with the person marking their notes read (mark_notes_read, the same lock on the person). A visit is always held before this lock,
  -- never after it (company_remove_member below).
  perform pg_advisory_xact_lock(hashtextextended('nf_notes:' || who::text, 0));
  with gone as (delete from public.notifications n where n.user_id = who and not public.note_reader_ok(n) returning n.email_req)
  select coalesce(array_agg(distinct email_req) filter (where email_req is not null), '{}') into cut from gone;
  -- the emails that carried them are not sent again without them (email_cut, 0080); a statement of its own, so it sees an email sent again by
  -- the upkeep that this step waited for
  update public.notifications set email_cut = true, email_redo = false where user_id = who and email_req = any(cut);
end;
$$;
revoke all on function public.tidy_notes(uuid) from public, anon, authenticated;
-- Who leaves, whatever their part in the team, keeps no notes they cannot open any more. (last text: 0080, only owners and managers)
create or replace function public.member_left_tidy_notes() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.tidy_notes(old.profile_id);
  return old;
end;
$$;
-- And the notes about the one visit they kept, because they were on the way or at work when they left: its page closes when it is done or given back.
-- The same for a technician whose visit the office gave to somebody else.
create or replace function public.job_left_tidy_notes() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.pro_id is distinct from new.pro_id or not public.open_to_tech(new.company_id, new.status, old.pro_id) then perform public.tidy_notes(old.pro_id); end if;
  return null;
end;
$$;
revoke all on function public.job_left_tidy_notes() from public, anon, authenticated;
drop trigger if exists bookings_tech_notes on public.bookings;
create trigger bookings_tech_notes after update of pro_id, status on public.bookings for each row
  when (old.pro_id is not null and old.company_id is not null and (old.pro_id is distinct from new.pro_id or old.status is distinct from new.status))
  execute function public.job_left_tidy_notes();

-- (last text: 0107) Their open visits are held before their place in the team goes: with it the notes are tidied, and whoever holds a visit may be
-- about to tidy the same notes. (What they have offered in the name of the company closes with it: firm_changed below.)

create or replace function public.company_remove_member(cid uuid, member uuid) returns void
language plpgsql security definer set search_path = public as $$
declare my_role text; their_role text; cname text; who text; r record; back int := 0; stays boolean;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  -- The technician's row first, before their membership row (as accept_invite takes it before it calls this): an owner
  -- removing them at the moment they accept another team's link waits for the move, or the move for the removal. In
  -- the other order each held the row the other one needed and PostgreSQL cancelled one of the two.
  perform 1 from public.pros where id = member for no key update;
  -- Their team row is held from here on, so the role checked below is the role removed: an owner making a waiting
  -- technician a manager (answer_manager) at this moment waits for the removal, or the removal reads the new role.
  select role into their_role from public.company_members where company_id = cid and profile_id = member for update;
  if their_role is null then return; end if;
  if their_role = 'owner' then raise exception 'The owner cannot leave or be removed.'; end if;
  if member <> auth.uid() then
    select role into my_role from public.company_members where company_id = cid and profile_id = auth.uid();
    if my_role is null or my_role = 'technician' or (my_role = 'manager' and their_role <> 'technician') then
      raise exception 'not allowed';
    end if;
  end if;
  select name into cname from public.companies where id = cid;
  select coalesce(p.display_name, nullif(pr.full_name, ''), 'A team member') into who
    from public.profiles pr left join public.pros p on p.id = pr.id where pr.id = member;

  -- Their open visits and the proposals of them are locked after their row (office_assign and answer_swap take the
  -- technician's row before the visit too, so one waits for the other), all in one go and in a fixed order: two people
  -- leaving at once never each hold a visit the other needs. A job the client cancels at this moment stays cancelled.
  -- (0109) The visit they are on now is held too: it may be ending at this very moment, and with it their question about its photos.
  perform 1 from public.bookings where company_id = cid
     and ((pro_id = member and (status in ('assigning', 'needs_time', 'requested', 'confirmed', 'on_the_way', 'in_progress')
          or photos_asked_at is not null and (photos_answered_at is null or photos_answered_at < photos_asked_at))) or swap_proposed_pro = member)
   order by id for update;
  delete from public.company_members where company_id = cid and profile_id = member;
  update public.pros set company_id = null where id = member and company_id = cid;
  for r in select id, client_id, status, starts_at from public.bookings
           where company_id = cid and pro_id = member and status in ('assigning', 'needs_time', 'requested', 'confirmed') for update loop
    if r.status = 'requested' and r.starts_at is not null and r.starts_at <= now() + interval '1 hour' then
      update public.bookings set status = 'cancelled', swap_proposed_pro = null where id = r.id;
      insert into public.booking_events (booking_id, actor_id, type, payload) values (r.id, null, 'expired', jsonb_build_object('starts_at', r.starts_at));
      perform public.notify(r.client_id, format('%s did not confirm the visit for %s in time, so the request was closed. You can pick another time or another pro.',
        coalesce(public.public_name(member), 'The pro'), public.pacific_stamp(r.starts_at)), '/orders/' || r.id);
      continue;
    end if;
    update public.bookings set pro_id = null, status = 'assigning', chosen_by = 'office', swap_proposed_pro = null where id = r.id;
    insert into public.booking_events (booking_id, actor_id, type, payload)
      values (r.id, auth.uid(), 'tech_left', jsonb_build_object('from', member));
    back := back + 1;
    perform public.notify(r.client_id, format('Your technician is no longer with %s. The office will assign another one and confirm the time with you. You can also cancel the visit.', cname), '/orders/' || r.id);
  end loop;
  perform public.swap_over(member, cid, auth.uid()); -- (0109, part 11: the client and the office hear that the proposal is over)
  update public.bookings set swap_proposed_pro = null where company_id = cid and swap_proposed_pro = member;
  stays := exists (select 1 from public.bookings b where b.company_id = cid and b.pro_id = member and b.status in ('on_the_way', 'in_progress'));
  -- The question about photos of a finished job of the company: whoever asked it shows none of them any more (answer_job_photos).
  -- (One that the client is reading at this moment is read, and stays: nobody waits here.)
  delete from public.notifications where id in (select n.id from public.bookings b join public.notifications n on n.user_id = b.client_id and n.link = '/orders/' || b.id || '#photos'
    where b.company_id = cid and b.pro_id = member and b.status not in ('on_the_way', 'in_progress') and n.read_at is null
      and n.body like '% asks to show the photos of your job on their page. %' for update of n skip locked);
  update public.bookings set photos_asked_at = null where company_id = cid and pro_id = member and status not in ('on_the_way', 'in_progress')
     and photos_asked_at is not null and (photos_answered_at is null or photos_answered_at < photos_asked_at); -- (back on the team one day, they may ask anew)

  if member = auth.uid() then
    perform public.notify(m.profile_id, format(case
        when back > 0 and stays then '%s left the %s team. Their open visits are back in Open jobs to reassign. The visit they are on now stays with them until it is done.'
        when back > 0 then '%s left the %s team. Their open visits are back in Open jobs to reassign.'
        when stays then '%s left the %s team. The visit they are on now stays with them until it is done.'
        else '%s left the %s team.' end, who, cname),
        case when back > 0 then '/business#jobs' else '/business/team' end)
      from public.company_members m where m.company_id = cid and m.role in ('owner', 'manager');
  else
    perform public.notify(member, format(case
        when stays and their_role = 'technician' then 'You are no longer on the %s team. The visit you are on now stays with you until it is done; the other company jobs are closed to you. Your profile, reviews and job count stay yours.'
        when stays then 'You are no longer on the %s team. The visit you are on now stays with you until it is done; the other company jobs and office chats are closed to you. Your profile, reviews and job count stay yours.'
        when their_role = 'technician' then 'You are no longer on the %s team. Company jobs are closed to you. Your profile, reviews and job count stay yours.'
        when exists (select 1 from public.pros where id = member)
        then 'You are no longer on the %s team. Company jobs and office chats are closed to you. Your profile, reviews and job count stay yours.'
        else 'You are no longer on the %s team. Company jobs and office chats are closed to you.' end, cname), '/account');
  end if;
end;
$$;

-- A review of the work of somebody who has left the team since: it is theirs, but the visit is closed to them, and so is the place where they
-- would rate the client. The note says the day alone and opens "My reviews". (last text: 0103)

create or replace function public.review_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare r public.reviews; mine boolean;
begin
  if tg_table_name = 'reviews' then
    if new.publish_at > now() then
      select public.open_to_tech(b.company_id, b.status, new.pro_id) into mine from public.bookings b where b.id = new.booking_id;
      perform public.notify(new.pro_id, format(case when mine is false then '%s left a review of your work. You will see it on %s.'
          else '%s left a review for the job. You will see it when you rate the client too, or on %s.' end,
        new.author_name, to_char(new.publish_at at time zone 'America/Los_Angeles', 'YYYY-MM-DD')), case when mine is false then '/account/reviews' else '/orders/' || new.booking_id end);
    end if;
  else
    select * into r from public.reviews where id = new.review_id;
    perform public.notify(r.client_id, format('%s replied to your review.', coalesce(public.office_name(new), public.public_name(new.author_id), 'The pro')),
      '/orders/' || r.booking_id || '#review');
  end if;
  return new;
end;
$$;

-- A review a moderator has hidden takes no new words: they stayed hidden as well, nobody looked at them, and the pro read that the client had updated
-- the review. (last text: 0077)

create or replace function public.update_review_after_fix(b_id uuid, stars int, words text default null,
  s1 int default null, s2 int default null, s3 int default null, s4 int default null, s5 int default null) returns void
language plpgsql security definer set search_path = public as $$
declare r public.reviews;
begin
  select * into r from public.reviews where booking_id = b_id and client_id = auth.uid() for update;
  if r.id is null then raise exception 'no review'; end if;
  if r.company_id is not null and (exists (select 1 from public.company_members m where m.company_id = r.company_id and m.profile_id = auth.uid())
       or exists (select 1 from public.pros p where p.id = auth.uid() and p.company_id = r.company_id)) then
    raise exception 'own review: you work at this company now'; -- (0109, as review_check_insert)
  end if;
  if r.hidden then raise exception 'review hidden'; end if;
  if r.updated_once then raise exception 'already updated'; end if;
  if not exists (select 1 from public.problems pr where pr.booking_id = b_id and pr.status = 'resolved') then raise exception 'no solved problem'; end if;
  if stars is null or stars not between 1 and 5
     or exists (select 1 from unnest(array[s1, s2, s3, s4, s5]) x where x is not null and x not between 1 and 5) then
    raise exception 'bad rating';
  end if;
  update public.reviews set overall = stars, punctuality = s1, workmanship = s2, cleanliness = s3, communication = s4, pricing = s5,
    body = left(nullif(btrim(coalesce(words, '')), ''), 2000), resolved = true, updated_once = true where id = r.id;
  perform public.notify(r.pro_id, 'A client updated the review after the problem was solved.', '/account/reviews');
end;
$$;

-- "Marks from other pros" beside a request: the pro's own mark of last time stood there as one of another pro. (last text: 0102)

create or replace function public.client_marks(b_id uuid) returns table (jobs int, agreements numeric, access numeric, payment numeric)
language sql stable security definer set search_path = public as $$
  select count(*)::int, round(avg(r.agreements), 1), round(avg(r.access), 1), round(avg(r.payment), 1)
    from public.bookings b join public.client_ratings r on r.client_id = b.client_id and r.booking_id <> b.id and r.pro_id is distinct from b.pro_id and r.pro_id is distinct from auth.uid()
     -- (and to the office of a company its own technicians are no other pros)
     and (b.company_id is null or (not exists (select 1 from public.bookings k where k.id = r.booking_id and k.company_id = b.company_id)
          and not exists (select 1 from public.company_members m where m.company_id = b.company_id and m.profile_id = r.pro_id)))
   where b.id = b_id and b.status in ('assigning', 'needs_time', 'requested', 'confirmed', 'on_the_way', 'in_progress')
     and ((b.pro_id = auth.uid() and public.open_to_tech(b.company_id, b.status)) or (b.company_id is not null and public.is_company_staff(b.company_id)) or public.is_admin())
  having count(*) > 0;
$$;

-- The place of a note: who recommends me opens at the recommendation (it led to Today, where nothing of it stands), and it stays among the notes
-- about friends. "A verified pro now works in …" (0111) is one of the notes about new pros. (last texts: 0094, 0103)

create or replace function public.limit_recs() returns trigger
language plpgsql security definer set search_path = public as $$
declare note text := format('%s recommends you on their page.', (select display_name from public.pros where id = new.pro_id));
begin
  -- only a pro NovaFides has checked vouches for colleagues (the site asks the same)
  if not exists (select 1 from public.pros where id = new.pro_id and status = 'verified') then
    raise exception 'only checked pros can recommend colleagues';
  end if;
  if (select count(*) from public.pro_recommendations where pro_id = new.pro_id) >= 12 then
    raise exception 'recommendation limit: 12 colleagues';
  end if;
  if not exists (select 1 from public.pros where id = new.colleague_id and status = 'verified') then
    raise exception 'only verified pros can be recommended';
  end if;
  if not exists (select 1 from public.notifications n where n.user_id = new.colleague_id and n.body = note and n.created_at > now() - interval '30 days') then
    perform public.notify(new.colleague_id, note, coalesce('/pro/' || (select slug from public.pros where id = new.pro_id) || '#recommends', '/account'));
  end if;
  return new;
end;
$$;

create or replace function public.note_kind(link text, body text) returns text
language sql immutable as $$
  select case
    when link = '/friends?tab=friends#jobs' then null -- (invites to a job that were closed: about work, it always comes)
    when link like '/feed/%' and body ~ ' (commented on your post|new comments on your post|answered the comments on their post|new comments on a post you commented on)[.]$' then 'comments'
    when link like '/lounge%' and body ~ ' (replied in the Lounge|new replies in the Lounge)[.]$' then 'comments'
    when link like '/questions/%' and body ~ ' (answered your question|new answers to your question|picked your answer as the best)[.]$' then 'answers'
    when link like '/feed/%' and (body like 'New post from %' or body ~ ' shared a post with friends[.]$') then 'posts'
    when link like '/friends?tab=friends%' or ((link = '/account' or link like '/pro/%#recommends') and body ~ ' recommends you on their page[.]$') then 'friends'
    when link like '/questions?%' and body ~ '^[0-9]+ questions? waits? for an answer in your trade[.]$' then 'waiting'
    when link like '/neighbors%' and body ~ ' (recommends a pro to you|new recommendations from neighbors|asks? whom you recommend)[.]$' then 'neighbors'
    when link like '/pro/%#neighbors' and body ~ '^A neighbor from .+ recommends you[.]$' then 'neighbors'
    when link like '/pro/%' and (body like 'New verified pro on NovaFides: %' or body like 'A verified pro now works in %') then 'newpros'
    when link like '/my-home%' and body like 'Home reminder: %' then 'home'
  end;
$$;

-- The commonest curses of Spanish came through ("chinga", "hijueputa"): only one form of the first word was on the list. (last text: 0103; the
-- same list stands in lib/clean-words.ts)

create or replace function public.bad_text_plain(s text) returns boolean
language sql immutable as $$
  select t ~ $r$(fuck|shit(?!a|o|su|zu|eru)|bitch|cunt(?!h)|asshole|whore|nigg(?!l)|fagg|porn(?!chai|sak|thip|tip)|pussy(?![ -]willow)|motherf|mierda|(?<!pi)ching(a(?!ri)|ue(?!tt))|hijuep|hijoput|pendej|cabron|maricon|пизд|шлюх|дерьм|говн|залуп(?!ил|лен)|пидор|(?<!ски)пидар|гандон|pizd|blyad|blyat|pidor|zalup)$r$
      or t ~ $r$(^|[^a-zа-я])(cock|cocks|sex(?![ -]bolt)|sexy|anal|cum|tits|boobs?|penis|vagina|rape|slut|bastard(?![ -](file|cut|rasp|saw|thread|size))|retard|nude|ass|puta|puto|culo|verga|joto|pinche|жоп[аыуе]|сук[аи]|мудак|мраз[ьи]|еба[лт]|ебл[аио]|zhop[ae]|suka)($|[^a-zа-я])$r$
      or t ~ $r$(^|[^a-zа-я])(ебан|заеб|уеб|выеб|отъеб|выбляд|бля([дт]|$|[^а-я])|(на|по|ни|до|о|а|за|от)?ху[йяеию])$r$
    -- valves are called so: ball cock, sill cock, stopcock
    from (select regexp_replace(s, $r$(ball|sill|stop|pet|bib|gas|curb|corporation|drain|hose|air|water|angle|test|gauge|pilot|shut-?off|cut-?off)[ -]?cocks?|boob lights?|nude (paint|colou?r|shade|tone)s?|ass['’]y|cum laude|same[ -]sex|pinche (aqui|aca|el boton|el enlace|de cocina)$r$, ' ', 'g') as t) x
$$;

-- A question in a trade that no checked pro does yet reaches nobody: the daily note goes to the pros of its trade. The administrator hears of
-- it, and can answer it or look for such a pro.
create or replace function public.question_nobody() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.trade is not null and new.hidden_at is null and not exists (select 1 from public.pros p where p.status = 'verified' and p.trade = new.trade and not coalesce(p.is_demo, false) and p.id <> new.user_id) then
    perform public.note_admins('A client asked a question in a trade that no checked pro does yet.', '/questions/' || new.id);
  end if;
  return null;
end;
$$;
revoke all on function public.question_nobody() from public, anon, authenticated;
drop trigger if exists questions_nobody on public.questions;
create trigger questions_nobody after insert on public.questions for each row execute function public.question_nobody();

-- 1. Photos of a client's home ----------------------------------------------------------------------------------------------------

-- A file of the storage without what its address says about the size: "<folder>/<name>". (The big file and its smaller copies are one photo.)
create or replace function public.photo_file(u text) returns text
language sql immutable set search_path = public as $$
  select regexp_replace(substring(coalesce(u, '') from '([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/[^/?#]+)$'), '(\.[tm])?\.[a-z]+$', '');
$$;
revoke all on function public.photo_file(text) from public, anon, authenticated;

-- Which visit a file was taken at. It is kept beside the records of the photos, for good: a record can be deleted, or get another file, and
-- the picture of a client's home still lies in the pro's folder. Nobody reads or writes this list.
create table if not exists public.job_photo_files (
  file text primary key,
  booking_id uuid not null, -- (no foreign key: the picture stays one of a client's home when the visit is gone)
  at timestamptz not null default now()
);
alter table public.job_photo_files enable row level security;
revoke all on public.job_photo_files from public, anon, authenticated;
insert into public.job_photo_files (file, booking_id, at)
  select distinct on (public.photo_file(f.url)) public.photo_file(f.url), f.booking_id, f.created_at from public.pro_photos f
   where f.booking_id is not null and public.photo_file(f.url) is not null order by public.photo_file(f.url), f.created_at
  on conflict (file) do nothing;
insert into public.job_photo_files (file, booking_id, at) -- (the photo beside an installed part was taken there as well)
  select distinct on (public.photo_file(j.photo_url)) public.photo_file(j.photo_url), j.booking_id, j.created_at from public.job_parts j
   where public.photo_file(j.photo_url) is not null order by public.photo_file(j.photo_url), j.created_at
  on conflict (file) do nothing;
-- (One that a pro had put on their own page as well stays with the job: there the client says yes to it, and only then others see it.)
delete from public.pro_photos f where f.booking_id is null and exists (select 1 from public.job_photo_files x where x.file = public.photo_file(f.url));
-- Whether the owner of a folder still finds a file of it in the list (photos_read, 0110). A photo taken at a job is found by the people of that job:
-- who has left the company since reads its visits and their photos no more, and the list of the own folder still gave the address of every one.
create or replace function public.photo_listed(name text) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.job_photo_files x where x.file = public.photo_file($1) and not public.is_booking_party(x.booking_id));
$$;
revoke all on function public.photo_listed(text) from public, anon;
grant execute on function public.photo_listed(text) to authenticated, service_role;

-- Is one of these files of mine a photo of a client's job? The site asks before it copies photos for a post to friends or for the Lounge into
-- the closed storage (lib/photo-place.ts): the copy gets a name of its own, and nobody would know any more what it shows.
create or replace function public.has_job_photo(urls text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from unnest(coalesce(urls, '{}')) u join public.job_photo_files x on x.file = public.photo_file(u) where split_part(x.file, '/', 1) = auth.uid()::text);
$$;
revoke all on function public.has_job_photo(text[]) from public, anon, authenticated;
grant execute on function public.has_job_photo(text[]) to authenticated;

-- Does a file of this person stand somewhere already where others look at it: the own page, a post, the Lounge, a question, a project, a request
-- to a pro, a face, a logo? Then it is no photo of a client's home that waits for the client's yes.
create or replace function public.photo_elsewhere(f text, who uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.pro_photos x where x.pro_id = who and x.booking_id is null and public.photo_file(x.url) = f)
    or exists (select 1 from public.pros x where x.id = who and f in (public.photo_file(x.photo_url), public.photo_file(x.figure_url)))
    or exists (select 1 from public.companies x where x.owner_id = who and public.photo_file(x.logo_url) = f)
    or exists (select 1 from public.posts x, unnest(x.photos) u where x.pro_id = who and public.photo_file(u) = f)
    or exists (select 1 from public.lounge_posts x, unnest(x.photos) u where x.pro_id = who and public.photo_file(u) = f)
    or exists (select 1 from public.questions x, unnest(x.photos) u where x.user_id = who and public.photo_file(u) = f)
    or exists (select 1 from public.client_projects x, unnest(x.photos) u where x.client_id = who and public.photo_file(u) = f)
    or exists (select 1 from public.bookings x, unnest(x.photos) u where x.client_id = who and public.photo_file(u) = f);
$$;
revoke all on function public.photo_elsewhere(text, uuid) from public, anon, authenticated;

-- (last text: 0103) The mark "agreed" is written by the client's answer only (answer_job_photos), whatever a page sends. And a photo of a
-- visit stays with that visit: taken off it past the forms, brought to the visit of somebody else who says yes to it, or shown a second time
-- as a work photo of the pro's own page, it would be open to everybody without the client's yes. (Whoever uploads the same picture once more
-- as a new file is not seen by this: the rules of the site forbid it, and the client can report it.)
create or replace function public.pro_photo_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare f text := public.photo_file(new.url); home uuid;
begin
  if auth.uid() is not null then
    if tg_op = 'UPDATE' and (new.booking_id is distinct from old.booking_id or (new.kind = 'portfolio') is distinct from (old.kind = 'portfolio')) then
      raise exception 'photos: a photo stays with the visit it was taken at';
    end if;
    -- (another file in its place would take away what the client agreed to show, or what a problem of the job is about: a wrong photo is deleted, delete_job_photo)
    if tg_op = 'UPDATE' and old.booking_id is not null and new.url is distinct from old.url then raise exception 'photos: a photo of a job keeps its file'; end if;
    if f is not null and (tg_op = 'INSERT' or new.url is distinct from old.url) then
      perform pg_advisory_xact_lock(hashtextextended('nf_photo:' || f, 0)); -- (the same file at the same moment in two windows)
      select x.booking_id into home from public.job_photo_files x where x.file = f;
      if home is not null and new.booking_id is null then raise exception 'photos: a photo of a client''s job is not a photo of your own page'; end if;
      if home <> new.booking_id then raise exception 'photos: a photo stays with the visit it was taken at'; end if;
      if home is null and new.booking_id is not null and public.photo_elsewhere(f, new.pro_id) then
        raise exception 'photos: a photo of your own page is not a photo of this job'; -- (it is open to others already, whatever the client answers)
      end if;
    end if;
  end if;
  if new.booking_id is not null then
    if new.kind = 'portfolio' then raise exception 'photos: a photo of a client''s job is not a photo of your own page'; end if;
    if f is not null then insert into public.job_photo_files (file, booking_id) values (f, new.booking_id) on conflict (file) do nothing; end if;
    if tg_op = 'INSERT' then new.agreed := false;
    elsif coalesce(current_setting('nf.photos_answer', true), '') <> new.booking_id::text then
      -- another file, or another visit, is another photo: the client has not seen it
      new.agreed := old.agreed and new.url = old.url and new.booking_id is not distinct from old.booking_id;
    end if;
    if not new.agreed then new.public := false; end if;
    if new.service_id is null then select service_id into new.service_id from public.bookings where id = new.booking_id; end if;
  else
    new.agreed := false;
  end if;
  if new.client_hidden then new.public := false; end if;
  return new;
end;
$$;
revoke all on function public.pro_photo_before() from public, anon, authenticated;

-- May a photo be written under this name (asked by the rule of the storage, 0110)? A file that a record shows stays the picture it was:
-- the administrator compared a face with a paper, a client agreed to a photo of their home, a post was left up after a report. Deleted
-- and sent again under its old name it would be another picture at the same address. The big file and its smaller copies are one photo.
create or replace function public.photo_name_free(file text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); part text := '/' || regexp_replace(coalesce(file, ''), '(\.[tm])?\.[a-z]+$', '') || '.';
begin
  if me is null or split_part(file, '/', 1) <> me::text then return false; end if;
  return not exists (select 1 from public.pros r where r.id = me and (strpos(r.photo_url, part) > 0 or strpos(r.figure_url, part) > 0))
    and not exists (select 1 from public.pro_photos r where r.pro_id = me and strpos(r.url, part) > 0)
    and not exists (select 1 from public.companies r where r.owner_id = me and strpos(r.logo_url, part) > 0)
    and not exists (select 1 from public.job_parts r where r.pro_id = me and strpos(r.photo_url, part) > 0)
    and not exists (select 1 from public.bookings r where r.client_id = me and strpos(array_to_string(r.photos, ' '), part) > 0)
    and not exists (select 1 from public.messages r where r.photo_url is not null and r.sender_id = me and strpos(r.photo_url, part) > 0)
    and not exists (select 1 from public.posts r where r.pro_id = me and strpos(array_to_string(r.photos, ' '), part) > 0)
    and not exists (select 1 from public.lounge_posts r where r.pro_id = me and strpos(array_to_string(r.photos, ' '), part) > 0)
    and not exists (select 1 from public.questions r where r.user_id = me and strpos(array_to_string(r.photos, ' '), part) > 0)
    and not exists (select 1 from public.client_projects r where r.client_id = me and strpos(array_to_string(r.photos, ' '), part) > 0)
    and not exists (select 1 from public.user_reports r where r.target_id = me and strpos(array_to_string(r.photos, ' '), part) > 0)
    and not exists (select 1 from public.removed_things r where r.author_id = me and strpos(array_to_string(r.photos, ' '), part) > 0);
end;
$$;
revoke all on function public.photo_name_free(text) from public, anon;
grant execute on function public.photo_name_free(text) to authenticated, service_role;
-- May its owner take a photo away (asked by the rule of the storage, 0110)? One that went to somebody in a chat stays there as the other side
-- got it, also a photo of a request, which lies among the photos of the pages; and one in a report that is still open waits for the
-- administrator, as when its record is deleted (loose_photos, 0095). A photo of a client's job, or of a part installed there, stays as long as
-- its record: the client and the office look at it, and it stays what the client said yes to. And a photo that a post, a talk in the Lounge, a
-- question or a project shows stays as long as they do: a form pressed twice cleans up behind itself, and must not take away what the other
-- press has put up. (Its closed copy of the same name shows nothing of the open one.) Everything else in the own folder goes.
create or replace function public.photo_may_go(file text) returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare me uuid := auth.uid(); part text := '/' || regexp_replace(coalesce(file, ''), '(\.[tm])?\.[a-z]+$', '') || '.';
begin
  if me is null or split_part(file, '/', 1) <> me::text then return false; end if;
  -- a record with this photo is being written at this very moment (photos_own holds the same lock until it stands there): it stays, and nobody waits
  if not pg_try_advisory_xact_lock(hashtextextended('nf_photo:' || trim('/.' from part), 0)) then return false; end if;
  return not exists (select 1 from public.messages r where r.photo_url is not null and r.sender_id = me and strpos(r.photo_url, part) > 0)
    and not exists (select 1 from public.posts r where r.pro_id = me and strpos(array_to_string(r.photos, ' '), '/photos' || part) > 0)
    and not exists (select 1 from public.lounge_posts r where r.pro_id = me and strpos(array_to_string(r.photos, ' '), '/photos' || part) > 0)
    and not exists (select 1 from public.questions r where r.user_id = me and strpos(array_to_string(r.photos, ' '), '/photos' || part) > 0)
    and not exists (select 1 from public.client_projects r where r.client_id = me and strpos(array_to_string(r.photos, ' '), '/photos' || part) > 0)
    and not exists (select 1 from public.pro_photos r where r.pro_id = me and r.booking_id is not null and strpos(r.url, part) > 0)
    and not exists (select 1 from public.job_parts r where r.pro_id = me and strpos(r.photo_url, part) > 0)
    and not exists (select 1 from public.user_reports r where r.target_id = me and r.status = 'open' and strpos(array_to_string(r.photos, ' '), part) > 0);
end;
$$;
revoke all on function public.photo_may_go(text) from public, anon;
grant execute on function public.photo_may_go(text) to authenticated, service_role;
-- The same for a photo in the closed storage (0096): not while a post or a talk is just being written with it, and then only when no record and no
-- open report holds it. In this order, in two questions: a record that stood a moment before the answer is seen by the second one.
create or replace function public.closed_may_go(file text) returns boolean
language plpgsql volatile security definer set search_path = public as $$
begin
  if auth.uid() is null or split_part(file, '/', 1) <> auth.uid()::text then return false; end if;
  if not pg_try_advisory_xact_lock(hashtextextended('nf_photo:' || regexp_replace(file, '\.[a-z]+$', ''), 0)) then return false; end if;
  return exists (select 1 from public.loose_photos(array['/closed-photo/' || file]));
end;
$$;
revoke all on function public.closed_may_go(text) from public, anon;
grant execute on function public.closed_may_go(text) to authenticated, service_role;
-- And one that waited so for the administrator while its owner closed the account: after the decision nobody holds it any more, and nobody
-- comes back to delete it. The administrator takes it away with the decision (0110; lib/photo-place.ts), and nothing else.
create or replace function public.photo_left_over(file text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare own text := split_part(coalesce(file, ''), '/', 1); part text := '/' || regexp_replace(coalesce(file, ''), '(\.[tm])?\.[a-z]+$', '') || '.';
begin
  if not public.is_admin() or own !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then return false; end if;
  if not public.account_closed(own::uuid) then return false; end if;
  return not exists (select 1 from public.messages r where r.photo_url is not null and r.sender_id = own::uuid and strpos(r.photo_url, part) > 0)
    and not exists (select 1 from public.user_reports r where r.target_id = own::uuid and r.status = 'open' and strpos(array_to_string(r.photos, ' '), part) > 0);
end;
$$;
revoke all on function public.photo_left_over(text) from public, anon;
grant execute on function public.photo_left_over(text) to authenticated;
-- (asked at every upload: by the person, not through the whole table)
create index if not exists messages_own_photos on public.messages (sender_id) where photo_url is not null;
create index if not exists questions_user_idx on public.questions (user_id, created_at desc);
create index if not exists job_parts_pro_idx on public.job_parts (pro_id);
create index if not exists user_reports_target_idx on public.user_reports (target_id);
-- One person has one company. Two tabs that sent the form at the same moment made two, and the second one stood in the administrator's queue with nobody in its team.
drop index if exists public.companies_owner_idx;
create unique index if not exists companies_one_owner on public.companies (owner_id);
-- And its owner is in its team from the first moment, by the step that makes it: the site wrote that down in a step of its own, and when that one was lost the company was nobody's. (What
-- people write themselves; the database's own steps name the team as they need it.) One that waits without its owner gets them.
create or replace function public.owner_in_team() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.company_members (company_id, profile_id, role) values (new.id, new.owner_id, 'owner');
  return null;
end;
$$;
revoke all on function public.owner_in_team() from public, anon, authenticated;
drop trigger if exists companies_owner_in_team on public.companies;
create trigger companies_owner_in_team after insert on public.companies for each row when (current_user = 'authenticated') execute function public.owner_in_team();
insert into public.company_members (company_id, profile_id, role) select c.id, c.owner_id, 'owner' from public.companies c
 where c.owner_id is not null and not exists (select 1 from public.company_members m where m.company_id = c.id and m.profile_id = c.owner_id) on conflict do nothing;
-- And the lists every page asks for by their owner, so that they stay as quick with a hundred thousand rows as with a hundred.
create index if not exists availability_rules_pro_idx on public.availability_rules (pro_id);
create index if not exists booking_events_booking_idx on public.booking_events (booking_id);
create index if not exists pro_photos_booking_idx on public.pro_photos (booking_id) where booking_id is not null;
create index if not exists job_parts_booking_idx on public.job_parts (booking_id);
create index if not exists conversations_peer_idx on public.conversations (peer_id) where peer_id is not null;
create index if not exists conversations_company_idx on public.conversations (company_id) where company_id is not null;
create index if not exists pros_company_idx on public.pros (company_id) where company_id is not null;
create index if not exists quotes_client_idx on public.quotes (client_id);
create index if not exists invoices_company_idx on public.invoices (company_id) where company_id is not null;
create index if not exists reviews_company_idx on public.reviews (company_id) where company_id is not null;
create index if not exists user_blocks_blocked_idx on public.user_blocks (blocked_id);

-- The photos the client said yes to until now: the ones that were there when they answered. Only once, when the mark is new: from then on
-- the client's own answers say which photos they saw.
do $$ declare r record; begin
  if exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'pro_photos' and c.column_name = 'agreed') then return; end if;
  alter table public.pro_photos add column agreed boolean not null default false;
  for r in select b.id, b.photos_answered_at as at from public.bookings b where b.photos_ok and b.photos_answered_at is not null loop
    perform set_config('nf.photos_answer', r.id::text, true);
    update public.pro_photos set agreed = true where booking_id = r.id and kind in ('before', 'after') and not client_hidden and created_at <= r.at;
  end loop;
  perform set_config('nf.photos_answer', '', true);
end $$;

-- A photo of a record is a file its writer put into the storage of the site. The forms always looked at that, the database did not: past the
-- forms a pro could write the address of another site, and the picture behind it could change after the administrator had compared it with
-- an ID, or after a client had agreed to it; and that site would learn who looks. (A file in somebody else's folder is not the writer's
-- either: its owner may delete it.) The page shows files of its own storage only (lib/photos.ts ourFile); the database does not know the
-- name of that storage, so it asks for the place and for the folder.
create or replace function public.own_photo(u text, who uuid) returns boolean
language sql immutable set search_path = public as $$
  select coalesce(u, '') = '' or coalesce(strpos(u, '..') = 0
    and u ~ ('^(https?://[^/?#\\@]+/storage/v1/object/public/photos|/chat-photo|/closed-photo)/' || who || '/[A-Za-z0-9._-]+$'), false);
$$;
revoke all on function public.own_photo(text, uuid) from public, anon, authenticated;

-- The arguments: the column with the writer ('' = whoever is signed in), then the columns with the photos. A photo that stood in the record
-- already may stay, so that an old record can be corrected in other ways. And a photo of a client's job (job_photo_files) goes to nobody but
-- the people of that job and, by the writer's own hand, into a chat: not into a post, the Lounge or a question, not to another pro with a
-- request of the writer's own, and it is no face and no logo. The photo beside an installed part is one of that visit in the same way, from
-- the moment it stands there: the client of another visit would see the home of this one.
-- And a post, a talk in the Lounge, a question and a project name no file that is not there any more: of two presses of one form the slower one
-- may find that the quicker one has cleaned up. Then nothing is written, instead of a record with an empty frame. (Whether a file lies there the
-- storage knows, 0110. The repo's database tests have none, and there every file does.)
create or replace function public.photo_lies(u text) returns boolean
language sql stable security definer set search_path = public as $$ select true; $$;
revoke all on function public.photo_lies(text) from public, anon, authenticated;
create or replace function public.photos_own() returns trigger
language plpgsql security definer set search_path = public as $$
declare n jsonb := to_jsonb(new); o jsonb; who uuid; c text; u text; f text; home text; files text[] := '{}'; urls text[] := '{}';
begin
  if auth.uid() is null then return new; end if; -- the work of the site itself
  if tg_op = 'UPDATE' then o := to_jsonb(old); end if;
  who := case when tg_argv[0] = '' then auth.uid() else (n ->> tg_argv[0])::uuid end;
  for i in 1 .. tg_nargs - 1 loop
    c := tg_argv[i];
    continue when n -> c is not distinct from o -> c;
    for u in select x from jsonb_array_elements_text(case when jsonb_typeof(n -> c) = 'array' then n -> c else jsonb_build_array(n -> c) end) x loop
      continue when coalesce((o -> c) @> to_jsonb(u), false);
      if not public.own_photo(u, who) then raise exception 'photo: not your own file'; end if;
      f := public.photo_file(u); continue when f is null or tg_table_name in ('pro_photos', 'messages'); -- (pro_photos: pro_photo_before)
      files := files || f; urls := urls || u;
    end loop;
  end loop;
  -- The same file at the same moment in a post and as a photo of a job: one of the two waits for the other and then sees it (as in
  -- pro_photo_before; always in the same order, so that two records with the same pictures do not wait for each other).
  for f in select distinct x from unnest(files) x order by x loop
    perform pg_advisory_xact_lock(hashtextextended('nf_photo:' || f, 0));
  end loop;
  if tg_table_name in ('posts', 'lounge_posts', 'questions', 'client_projects') then
    foreach u in array urls loop
      if not public.photo_lies(u) then raise exception 'photo gone: add it again'; end if;
    end loop;
  end if;
  foreach f in array files loop
    if tg_table_name = 'job_parts' then
      select x.booking_id::text into home from public.job_photo_files x where x.file = f;
      if home <> n ->> 'booking_id' then raise exception 'photos: a photo stays with the visit it was taken at'; end if;
      if home is null and public.photo_elsewhere(f, who) then raise exception 'photos: a photo of your own page is not a photo of this job'; end if;
      insert into public.job_photo_files (file, booking_id) values (f, (n ->> 'booking_id')::uuid) on conflict (file) do nothing;
    elsif exists (select 1 from public.job_photo_files x where x.file = f) then
      raise exception 'photos: a photo of a client''s job is not a photo of your own page';
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function public.photos_own() from public, anon, authenticated;
drop trigger if exists b_own_files on public.pros;
create trigger b_own_files before insert or update of photo_url, figure_url on public.pros for each row execute function public.photos_own('id', 'photo_url', 'figure_url');
drop trigger if exists b_own_files on public.pro_photos;
create trigger b_own_files before insert or update of url on public.pro_photos for each row execute function public.photos_own('pro_id', 'url');
drop trigger if exists b_own_files on public.companies;
create trigger b_own_files before insert or update of logo_url on public.companies for each row when (new.logo_url is not null) execute function public.photos_own('', 'logo_url');
drop trigger if exists b_own_files on public.job_parts;
create trigger b_own_files before insert or update of photo_url on public.job_parts for each row when (new.photo_url is not null) execute function public.photos_own('pro_id', 'photo_url');
drop trigger if exists b_own_files on public.messages;
create trigger b_own_files before insert or update of photo_url on public.messages for each row when (new.photo_url is not null) execute function public.photos_own('sender_id', 'photo_url');
drop trigger if exists b_own_files on public.bookings;
create trigger b_own_files before insert or update of photos on public.bookings for each row when (cardinality(new.photos) > 0) execute function public.photos_own('client_id', 'photos');
drop trigger if exists b_own_files on public.posts;
create trigger b_own_files before insert or update of photos on public.posts for each row when (cardinality(new.photos) > 0) execute function public.photos_own('pro_id', 'photos');
drop trigger if exists b_own_files on public.lounge_posts;
create trigger b_own_files before insert or update of photos on public.lounge_posts for each row when (cardinality(new.photos) > 0) execute function public.photos_own('pro_id', 'photos');
drop trigger if exists b_own_files on public.questions;
create trigger b_own_files before insert or update of photos on public.questions for each row when (cardinality(new.photos) > 0) execute function public.photos_own('user_id', 'photos');
drop trigger if exists b_own_files on public.client_projects;
create trigger b_own_files before insert or update of photos on public.client_projects for each row when (cardinality(new.photos) > 0) execute function public.photos_own('client_id', 'photos');

-- The parts installed on a visit (0017, 0087): the rule let everybody read them, also without signing in, with the visit, the number of the
-- part and its photo, for every pro who is checked. They belong to the job: the pro who did it, the client, the office of the company and
-- the administrator read them (whoever may read the visit itself: a technician who has left the company since does not, and takes none of it away).
drop policy if exists job_parts_read on public.job_parts;
create policy job_parts_read on public.job_parts for select to authenticated using (
  public.is_admin() or exists (select 1 from public.bookings b where b.id = job_parts.booking_id));
drop policy if exists job_parts_delete on public.job_parts;
create policy job_parts_delete on public.job_parts for delete to authenticated using (
  public.is_admin() or (pro_id = auth.uid() and exists (select 1 from public.bookings b where b.id = job_parts.booking_id)));
-- The same for the photos "before" and "after" of a job: they show the home of a client of the company. (The ones the client agreed to show, and that
-- stand on the page of who did the work, stay readable for everybody.)
drop policy if exists pro_photos_read on public.pro_photos;
create policy pro_photos_read on public.pro_photos for select using (
  (pro_id = auth.uid() and (booking_id is null or kind = 'portfolio')) or public.is_admin()
  or ((kind = 'portfolio' or public) and exists (select 1 from public.pros p where p.id = pro_photos.pro_id and p.status in ('verified', 'pending')))
  or (booking_id is not null and exists (select 1 from public.bookings b where b.id = pro_photos.booking_id)));
drop policy if exists pro_photos_delete on public.pro_photos;
create policy pro_photos_delete on public.pro_photos for delete using (
  public.is_admin() or (pro_id = auth.uid() and (booking_id is null or kind = 'portfolio'))); -- (a photo of a job: delete_job_photo, part 11)
drop policy if exists pro_photos_update on public.pro_photos;
create policy pro_photos_update on public.pro_photos for update using (
  pro_id = auth.uid() and (booking_id is null or kind = 'portfolio' or exists (select 1 from public.bookings b where b.id = pro_photos.booking_id))) with check (pro_id = auth.uid());

-- (last text: 0017) Who installed this part before: the pro and how often, for whoever looks for the part. Not the photo of it any more: it was
-- taken in the home of a client, and nobody asked them. (The column stays, empty.)

-- (last text: 0003) A pro had room for 200 photos in all, the ones "before" and "after" of every job among them. Those of a finished job are kept, and
-- those of a company somebody has left cannot be deleted by them any more: after enough jobs no photo could be added anywhere. Now 200 stand for
-- the pro's own page, and each job has room for 40 of its own.
create or replace function public.limit_pro_photos() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.booking_id is null then
    if (select count(*) from public.pro_photos where pro_id = new.pro_id and booking_id is null) >= 200 then raise exception 'photo limit reached (200)'; end if;
  elsif (select count(*) from public.pro_photos where pro_id = new.pro_id and booking_id = new.booking_id) >= 40 then
    raise exception 'photo limit: 40 for one job';
  end if;
  return new;
end;
$$;

create or replace function public.parts_lookup(part_nos text[] default '{}', brand text default null, words text default null)
returns table (pro_id uuid, times bigint, part_no text, name text, photo_url text, exact boolean)
language sql stable security definer set search_path = public as $$
  with keys as (select lower(regexp_replace(k, '[^A-Za-z0-9]', '', 'g')) k from unnest(coalesce(part_nos, '{}')) k),
  m as (
    select j.*, (j.part_key <> '' and exists (select 1 from keys where k <> '' and (k = j.part_key or (length(k) >= 6 and length(j.part_key) >= 6 and (k like '%' || j.part_key or j.part_key like '%' || k))))) as exact
    from public.job_parts j join public.pros p on p.id = j.pro_id and p.status = 'verified'
    where (j.part_key <> '' and exists (select 1 from keys where k <> '' and (k = j.part_key or (length(k) >= 6 and length(j.part_key) >= 6 and (k like '%' || j.part_key or j.part_key like '%' || k)))))
       or (parts_lookup.brand is not null and parts_lookup.brand <> '' and lower(j.brand) = lower(parts_lookup.brand)
           and (parts_lookup.words is null or exists (select 1 from regexp_split_to_table(lower(parts_lookup.words), '\s+') w where length(w) > 3 and lower(j.name) like '%' || w || '%')))
  )
  select pro_id, count(*), (array_agg(part_no order by created_at desc))[1], (array_agg(name order by created_at desc))[1],
         null::text, bool_or(exact)
  from m group by pro_id order by bool_or(exact) desc, count(*) desc limit 20;
$$;

create or replace function public.ask_job_photos(b_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; n int; fresh int;
begin
  -- Their place in the team first, before the visit (as client_paid does): whoever takes them off the team at this moment waits, and finds the question; or they wait, and are off the team.
  perform 1 from public.company_members m where m.profile_id = auth.uid() and m.company_id = (select x.company_id from public.bookings x where x.id = b_id) for share;
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or b.pro_id is distinct from auth.uid() or not public.open_to_tech(b.company_id, b.status) then raise exception 'not your job'; end if;
  if b.status not in ('in_progress', 'done') then raise exception 'photos: after the work'; end if;
  if public.account_closed(b.client_id) then raise exception 'account closed: this client closed the account'; end if;
  select count(*), count(*) filter (where not ph.agreed) into n, fresh from public.pro_photos ph where ph.booking_id = b_id and ph.pro_id = b.pro_id and ph.kind in ('before', 'after');
  if n = 0 then raise exception 'photos: none yet'; end if;
  if b.photos_ok is false then raise exception 'photos: the client said no'; end if;
  if b.photos_asked_at is not null and (b.photos_answered_at is null or b.photos_answered_at < b.photos_asked_at) then raise exception 'photos: asked already'; end if;
  if b.photos_ok and fresh = 0 then raise exception 'photos: nothing new'; end if;
  update public.bookings set photos_asked_at = now() where id = b_id;
  perform public.notify(b.client_id, format('%s asks to show the photos of your job on their page. You decide on the order.', public.public_name(b.pro_id)), '/orders/' || b_id || '#photos');
end;
$$;

-- `seen`: the photos that were on the client's page, `files`: their addresses. A photo the pro added, or another file put in its place, after
-- the page was opened waits for the next question.
drop function if exists public.answer_job_photos(uuid, boolean);
drop function if exists public.answer_job_photos(uuid, boolean, uuid[]);

create or replace function public.answer_job_photos(b_id uuid, ok boolean, seen uuid[] default null, files text[] default null) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; same boolean; n int;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or b.client_id is distinct from auth.uid() then raise exception 'not your job'; end if;
  if ok is null then raise exception 'photos: yes or no'; end if;
  -- (0109: nor when the technician who asked has left the company since: its finished jobs are closed to them, and a yes put the photos on their own page.
  -- The no always counts.)
  if ok and (b.photos_asked_at is null and b.photos_ok is null or not public.open_to_tech(b.company_id, b.status, b.pro_id)) then raise exception 'photos: nobody asked'; end if;
  same := b.photos_ok is not distinct from ok and b.photos_answered_at >= coalesce(b.photos_asked_at, b.photos_answered_at)
    and not (ok and exists (select 1 from public.pro_photos ph where ph.booking_id = b_id and ph.pro_id = b.pro_id and ph.kind in ('before', 'after') and ph.id = any (seen) and not ph.agreed));
  update public.bookings set photos_ok = ok, photos_answered_at = now() where id = b_id;
  perform set_config('nf.photos_answer', b_id::text, true);
  if ok then
    -- (one that was agreed before and that the pro took off the page stays off: the pro puts it back. The yes is given to the pro who asks: a
    -- photo of a technician who was on this visit before would have come onto the page of that one, and nobody asked the client about it.)
    update public.pro_photos ph set agreed = true, client_hidden = false, public = ph.public or not ph.agreed
     where ph.booking_id = b_id and ph.pro_id = b.pro_id and ph.kind in ('before', 'after') and ph.id = any (seen) and (files is null or ph.url = any (files));
    get diagnostics n = row_count;
    if n = 0 then raise exception 'photos: the photos changed, look again'; end if;
  else
    update public.pro_photos set agreed = false, client_hidden = true, public = false where booking_id = b_id and kind in ('before', 'after');
  end if;
  perform set_config('nf.photos_answer', '', true);
  if not coalesce(same, false) and b.pro_id is not null then
    perform public.notify(b.pro_id, case when ok then format('%s lets you show the photos of the job on your page.', public.public_name(b.client_id))
      else format('%s asks to keep the photos of the job private.', public.public_name(b.client_id)) end, '/orders/' || b_id || '#photos');
  end if;
end;
$$;

revoke all on function public.answer_job_photos(uuid, boolean, uuid[], text[]) from public, anon;
grant execute on function public.answer_job_photos(uuid, boolean, uuid[], text[]) to authenticated, service_role;

-- 2. Jobs of several days ---------------------------------------------------------------------------------------------------------

-- The start of a visit moved to its last day: the same clock time, one day later for each further day (34 hours are two days, 58 are
-- three). "The day of the visit has passed" is said of that day.
create or replace function public.visit_last_day(t timestamptz, hours int) returns timestamptz
language sql immutable parallel safe set search_path = public as $$
  select case when hours > 12 then ((t at time zone 'America/Los_Angeles') + (hours / 24) * interval '1 day') at time zone 'America/Los_Angeles' else t end;
$$;
revoke all on function public.visit_last_day(timestamptz, int) from public;
grant execute on function public.visit_last_day(timestamptz, int) to anon, authenticated, service_role;
-- The same as a column of the visit, so that the lists and the numbers of the site can ask for it (?last_day=lt.…).
create or replace function public.last_day(b public.bookings) returns timestamptz
language sql immutable parallel safe set search_path = public as $$ select public.visit_last_day(b.starts_at, b.hours) $$;
revoke all on function public.last_day(public.bookings) from public, anon;
grant execute on function public.last_day(public.bookings) to authenticated, service_role;

-- (last text: 0102) `seen_status`: the state the page showed. "Decline the request" pressed on a page that was open while the visit
-- was confirmed on another phone changes nothing; before, it cancelled a visit both sides had agreed on. And a job that was started can be
-- closed as not done (the "undone" below).
drop function if exists public.set_booking_status(uuid, text, timestamptz, int, uuid);

create or replace function public.set_booking_status(b_id uuid, new_status text, seen_start timestamptz default null, eta_min int default null,
  seen_pro uuid default null, seen_status text default null) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; who text; txt text; client_acts boolean; missed boolean; no_deal boolean; undone boolean; anyway boolean;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or auth.uid() is null
     or not coalesce(b.pro_id = auth.uid() or (b.company_id is not null and public.is_company_staff(b.company_id))
          or (b.client_id = auth.uid() and new_status = 'cancelled'), false) then
    raise exception 'not allowed';
  end if;
  if new_status not in ('confirmed', 'on_the_way', 'in_progress', 'done', 'cancelled') then raise exception 'bad status'; end if;
  -- "On my way" may say when the pro arrives: 5 minutes to 3 hours from now.
  if eta_min is not null and (new_status <> 'on_the_way' or eta_min < 5 or eta_min > 180) then raise exception 'bad arrival time'; end if;
  -- A second tap on the same step changes nothing (also a second "done" or "cancel" from an old page: no error).
  -- (Not for a page that shows another time or another technician: "on my way" is said about that visit, and somebody else is on the way
  -- to this one.)
  if new_status = b.status then
    if new_status not in ('done', 'cancelled') and seen_start is not null and b.starts_at is distinct from seen_start then raise exception 'time changed: another time stands there now'; end if;
    if new_status not in ('done', 'cancelled') and seen_pro is not null and b.pro_id is distinct from seen_pro then raise exception 'technician changed: another technician is on this visit now'; end if;
    return;
  end if;
  -- Who has left the team keeps only the visit they are on the way to or at work on (open_to_tech). One of a past day that still bears their name
  -- waits for the office: they could set off to it again, and have the client's street and phone once more.
  if b.pro_id = auth.uid() and not public.open_to_tech(b.company_id, b.status) then raise exception 'not allowed'; end if;
  -- A finished or cancelled job stays closed: it cannot be opened again, and "done" counts once in the pro's
  -- job count (marking it done again added another job every time).
  if b.status in ('done', 'cancelled') then raise exception 'this job is closed'; end if;
  if seen_status is not null and seen_status <> b.status then raise exception 'step changed: the job is now %', b.status; end if;
  -- a step answers the visit the page showed: the time set meanwhile may suit the pro who refused, and is not the one that was started or
  -- finished from an old page (a yes asks for the time below, in words of its own)
  if new_status <> 'confirmed' and seen_start is not null and b.starts_at is distinct from seen_start then raise exception 'time changed: another time stands there now'; end if;
  if b.status = 'needs_time' and new_status <> 'cancelled' then raise exception 'the client has not picked a time yet'; end if;
  client_acts := b.client_id = auth.uid() and not coalesce(b.pro_id = auth.uid() or (b.company_id is not null and public.is_company_staff(b.company_id)), false);
  -- A visit whose day has passed and that nobody closed (0102): the pro or the office marks it done without pressing "On my
  -- way" first, and any side may say that it did not take place.
  missed := b.status in ('confirmed', 'on_the_way') and public.visit_day_passed(public.visit_last_day(b.starts_at, b.hours));
  -- The client cancels only before the work starts (an old open page could cancel a job already under way).
  if client_acts and b.status not in ('assigning', 'needs_time', 'requested', 'confirmed') and not missed then
    raise exception 'too late to cancel: the work has started';
  end if;
  -- A company's visit is cancelled by its office (owner or manager), not by the technician on it: the technician is the
  -- company's worker and tells the office "I can't make it" instead (cant_make_it). This covers declining a client's
  -- request to them too; the office decides.
  if new_status = 'cancelled' and not client_acts and b.company_id is not null and b.pro_id = auth.uid()
     and not public.is_company_staff(b.company_id) then
    raise exception 'office cancels: tell the office you can''t make it';
  end if;
  -- A step from a page that showed another technician on the visit (an old board: the office gave it to someone else
  -- meanwhile) changes nothing.
  if seen_pro is not null and b.pro_id is distinct from seen_pro then
    raise exception 'technician changed: another technician is on this visit now';
  end if;
  -- Each step follows the one before it: a button on an old open page cannot start or finish a visit that went back to
  -- waiting for a confirmation meanwhile (the client moved it).
  if (new_status = 'confirmed' and b.status <> 'requested')
     or (new_status = 'on_the_way' and b.status <> 'confirmed')
     or (new_status = 'in_progress' and b.status not in ('confirmed', 'on_the_way'))
     or (new_status = 'done' and b.status <> 'in_progress' and not missed) then
    raise exception 'step changed: the job is now %', b.status;
  end if;
  -- A job that was started and not done: the client said no to the price, a part is missing, "Start work" was a mistake. Who did it, or the
  -- office of a company's visit, closes it as not done; "Job done" was the only way out before, and it was not true. While a bill stands the
  -- job stays open: the client would owe money for work that was not done.
  undone := new_status = 'cancelled' and b.status = 'in_progress' and not client_acts;
  if undone and exists (select 1 from public.invoices i where i.booking_id = b_id and i.status = 'paid' and i.total > 0) then raise exception 'job paid: the client has paid a bill of this job'; end if;
  if undone and exists (select 1 from public.invoices i where i.booking_id = b_id and i.status = 'sent' and i.total > 0) then raise exception 'job billed: a bill of this job is open'; end if;
  -- A profile that was not approved (suspended) takes no new visit and sets off to none: its page is hidden. Its open visits are
  -- closed when it is stopped (0103); work that was under way at that moment can still be marked done.
  if new_status in ('confirmed', 'on_the_way', 'in_progress') and exists (select 1 from public.pros p where p.id = b.pro_id and p.status = 'suspended') then
    raise exception 'technician unavailable: this profile cannot take new visits now';
  end if;
  if new_status = 'confirmed' and b.starts_at is not null then
    -- The confirm is for the time the pro saw: the client may have moved the visit meanwhile (a page from before this
    -- rule sends no time: it is sent back to look again).
    if seen_start is null then raise exception 'time changed: reload the page and confirm again'; end if;
    if b.starts_at <> seen_start then raise exception 'time changed: the client moved this visit'; end if;
    if b.starts_at < now() then raise exception 'visit time: the time has passed'; end if;
    -- The request closes an hour before the visit (both sides are told so): a confirm after that is too late.
    if b.starts_at <= now() + interval '1 hour' then raise exception 'too late to confirm: the request closed an hour before the visit'; end if;
  end if;
  -- "On my way" and "Start work" on the day of the visit (Bay Area time) or within 3 hours before it: pressed days
  -- early, they told the client the pro was on the way. (A visit with nobody on it is refused by its own rule, 0070.)
  if new_status in ('on_the_way', 'in_progress') and b.pro_id is not null and b.starts_at is not null and b.starts_at > now() + interval '3 hours'
     and (b.starts_at at time zone 'America/Los_Angeles')::date > (now() at time zone 'America/Los_Angeles')::date then
    raise exception 'too early: this visit is on %', public.pacific_stamp(b.starts_at);
  end if;
  -- "I can't make it" stood with the office, and the technician goes after all: the ask closes with this step (office_requests_settle), and the office
  -- was not told, while it was looking for somebody else.
  anyway := new_status in ('on_the_way', 'in_progress') and b.company_id is not null and b.pro_id = auth.uid()
    and exists (select 1 from public.office_requests r where r.booking_id = b_id and r.kind = 'cant_make' and r.author_id = auth.uid() and r.closed_at is null);
  update public.bookings set status = new_status, done_at = case when new_status = 'done' then now() else done_at end,
    -- when the technician set off and started (the office's day board shows them)
    on_way_at = case when new_status = 'on_the_way' then now() else on_way_at end,
    started_at = case when new_status = 'in_progress' then now() else started_at end,
    -- the arrival time the pro gave with "On my way" (the client's page shows it until the work starts)
    eta_at = case when new_status = 'on_the_way' and eta_min is not null then now() + make_interval(mins => eta_min)
                  when new_status in ('in_progress', 'done', 'cancelled') then null else eta_at end,
    -- an office's open proposal of another technician ends once the visit is under way (it can no longer be accepted)
    swap_proposed_pro = case when new_status in ('on_the_way', 'in_progress', 'done', 'cancelled') then null else swap_proposed_pro end
   where id = b_id;
  if anyway then
    insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'tech_coming', jsonb_build_object('to', b.pro_id));
    perform public.notify(m.profile_id, case when b.starts_at is null then format('%s is doing the job after all.', public.public_name(b.pro_id))
        else format('%s is going to the visit for %s after all.', public.public_name(b.pro_id), public.pacific_stamp(b.starts_at)) end, '/orders/' || b_id)
      from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from auth.uid();
  end if;
  -- No visit was agreed yet: a "no" to the request, not a cancelled visit.
  no_deal := new_status = 'cancelled' and not client_acts and b.status in ('requested', 'assigning');
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'status',
    jsonb_build_object('status', new_status) || case when eta_min is not null then jsonb_build_object('eta_min', eta_min) else '{}'::jsonb end
    || case when new_status = 'cancelled' and missed then '{"missed": true}'::jsonb when no_deal then '{"declined": true}'::jsonb when undone then '{"undone": true}'::jsonb else '{}'::jsonb end);
  -- this call moved the job (for the rest of this transaction only): decline_with_note sends its words only with a
  -- cancel it made itself (Codex Part 7 review 4)
  perform set_config('nf.status_set', b_id::text || ':' || new_status, true);
  if new_status = 'done' and b.service_id is not null and b.pro_id is not null then
    perform set_config('nf.trusted', '1', true);
    -- (0109: a job that is not on the pro's own list is not put there: part 11)
    perform pg_advisory_xact_lock(hashtextextended('nf_jobs:' || b.pro_id, 0)); -- (protect_jobs_count)
    update public.pro_services set jobs_count = jobs_count + 1 where pro_id = b.pro_id and service_id = b.service_id;
    perform set_config('nf.trusted', '', true);
  end if;
  -- Who acted, as the other side should read it: the pro by name, an office by the company name.
  who := case when client_acts then public.public_name(b.client_id)
              when b.pro_id is not null and auth.uid() = b.pro_id then public.public_name(b.pro_id)
              else coalesce((select name from public.companies where id = b.company_id), public.public_name(auth.uid())) end;
  if new_status = 'confirmed' then
    perform public.notify(b.client_id, case when b.starts_at is null then format('%s confirmed your visit.', who)
      else format('%s confirmed your visit for %s.', who, public.pacific_stamp(b.starts_at)) end, '/orders/' || b_id);
    -- the office confirmed it: the technician who has to come hears it too, with the client and the day
    if b.pro_id is not null and b.pro_id is distinct from auth.uid() then
      perform public.notify(b.pro_id, case when b.starts_at is null then format('%s confirmed your visit with %s.', who, public.public_name(b.client_id))
        else format('%s confirmed your visit with %s for %s.', who, public.public_name(b.client_id), public.pacific_stamp(b.starts_at)) end, '/orders/' || b_id);
    end if;
  end if;
  if new_status = 'cancelled' then
    if client_acts then
      txt := case when missed then format('%s closed the visit for %s: it did not take place.', who, public.pacific_stamp(b.starts_at))
                  when b.starts_at is null then format('%s cancelled the request.', who)
                  else format('%s cancelled the visit for %s.', who, public.pacific_stamp(b.starts_at)) end;
      if b.pro_id is not null then perform public.notify(b.pro_id, txt, '/orders/' || b_id); end if;
      if b.company_id is not null then
        perform public.notify(m.profile_id, txt, '/orders/' || b_id) from public.company_members m
          where m.company_id = b.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from b.pro_id;
      end if;
    elsif b.company_id is not null then
      -- The office cancelled a company visit: the client can ask the office for another time or technician (or book
      -- someone else), and the technician on it hears it too.
      perform public.notify(b.client_id, case
        when undone then format('%s closed your job for %s: the work was not done. If that is not so, say it on the order. You can also write to the office for another time or technician.', who, public.pacific_stamp(b.starts_at))
        when missed then format('%s closed your visit for %s: it did not take place. If that is not so, say it on the order. You can also write to the office for another time or technician.', who, public.pacific_stamp(b.starts_at))
        when no_deal and b.starts_at is null then format('%s declined your request. You can write to the office for another time or technician.', who)
        when no_deal then format('%s declined your request for %s. You can write to the office for another time or technician.', who, public.pacific_stamp(b.starts_at))
        when b.starts_at is null then format('%s cancelled your request. You can write to the office for another time or technician.', who)
        else format('%s cancelled your visit for %s. You can write to the office for another time or technician.', who, public.pacific_stamp(b.starts_at)) end, '/orders/' || b_id);
      if b.pro_id is not null and b.pro_id is distinct from auth.uid() then
        perform public.notify(b.pro_id, case when undone then format('%s closed your job for %s: the work was not done.', who, public.pacific_stamp(b.starts_at))
          when missed then format('%s closed your visit for %s: it did not take place.', who, public.pacific_stamp(b.starts_at))
          when b.starts_at is null then format('%s cancelled one of your jobs.', who)
          else format('%s cancelled your visit for %s.', who, public.pacific_stamp(b.starts_at)) end, '/orders/' || b_id);
      end if;
    else
      perform public.notify(b.client_id, case
        when undone then format('%s closed your job for %s: the work was not done. If that is not so, say it on the order. You can also pick another time or another pro.', who, public.pacific_stamp(b.starts_at))
        when missed then format('%s closed your visit for %s: it did not take place. If that is not so, say it on the order. You can also pick another time or another pro.', who, public.pacific_stamp(b.starts_at))
        when no_deal and b.starts_at is not null then format('%s declined your request for %s. You can pick another time or another pro.', who, public.pacific_stamp(b.starts_at))
        when b.starts_at is null then format('%s cancelled your request. You can pick another pro.', who)
        else format('%s cancelled your visit for %s. You can pick another pro.', who, public.pacific_stamp(b.starts_at)) end, '/orders/' || b_id);
    end if;
  end if;
  -- with the arrival time when the pro gave one (the text the pro saw before sending it)
  if new_status = 'on_the_way' then
    perform public.notify(b.client_id, case when eta_min is null then 'Your pro is on the way.'
      else format('%s is on the way: arriving in about %s min, around %s.', who, eta_min, public.pacific_stamp(now() + make_interval(mins => eta_min))) end,
      '/orders/' || b_id);
  end if;
  if new_status = 'done' and b.pro_id is null then perform public.notify(b.client_id, 'The job is marked done. Please confirm.', '/orders/' || b_id); end if;
end;
$$;

revoke all on function public.set_booking_status(uuid, text, timestamptz, int, uuid, text) from public, anon;
grant execute on function public.set_booking_status(uuid, text, timestamptz, int, uuid, text) to authenticated, service_role;

drop function if exists public.decline_with_note(uuid, timestamptz, text);
drop function if exists public.decline_with_note(uuid, timestamptz, text, text);

-- Takes the caller's chat with this client until the end of the step: a chat comes before its job in every step that needs both (send_quote,
-- send_agreed_sum). A refusal with words took the job first and the chat with its message: at the moment of a sum for the same visit, sent
-- from another tab, each of the two waited for the other, and the database stopped one of them.
create or replace function public.hold_chat(p_client uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform 1 from public.conversations c where c.client_id = p_client and c.pro_id = auth.uid() and c.peer_id is null for update;
end;
$$;
revoke all on function public.hold_chat(uuid) from public, anon;
grant execute on function public.hold_chat(uuid) to authenticated, service_role;

create or replace function public.decline_with_note(b_id uuid, seen timestamptz, note text, seen_status text default null, seen_pro uuid default null) returns uuid
language plpgsql security invoker set search_path = public as $$
declare st text; cl uuid; pr uuid; c uuid; words text := left(btrim(coalesce(note, '')), 1000);
begin
  perform pg_advisory_xact_lock(hashtextextended('decline:' || b_id::text, 0));
  select b.status, b.client_id, b.pro_id into st, cl, pr from public.bookings b where b.id = b_id;
  if st = 'cancelled' then return null; end if;
  if words <> '' and pr = auth.uid() then perform public.hold_chat(cl); end if;
  perform public.set_booking_status(b_id, 'cancelled', seen, null::int, seen_pro, seen_status);
  if words = '' or pr is distinct from auth.uid() then return null; end if;
  -- the status read above may be old by now: set_booking_status may have waited for another step on the job (the
  -- client's cancel, or this pro's own plain decline in another tab) and found it closed, changing nothing; the words
  -- go only with the cancel this call made, which set_booking_status marks for this transaction (Codex Part 7 reviews
  -- 3 and 4)
  if coalesce(current_setting('nf.status_set', true), '') <> b_id::text || ':cancelled' then
    return null;
  end if;
  select id into c from public.conversations where client_id = cl and pro_id = pr and peer_id is null;
  if c is null then return null; end if;
  insert into public.messages (conversation_id, sender_id, body) values (c, auth.uid(), words);
  return c;
end;
$$;

revoke all on function public.decline_with_note(uuid, timestamptz, text, text, uuid) from public, anon;
grant execute on function public.decline_with_note(uuid, timestamptz, text, text, uuid) to authenticated, service_role;

create or replace function public.confirm_done(b_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; closes boolean;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or b.client_id is distinct from auth.uid() then raise exception 'not your job'; end if;
  closes := b.status in ('confirmed', 'on_the_way', 'in_progress') and b.pro_id is not null and public.visit_day_passed(public.visit_last_day(b.starts_at, b.hours), 1);
  -- A job that its pro or office closed as not done, or as a visit that did not take place, or cancelled after the hour it was to begin, in the
  -- last 30 days: the client who says that it was done has the last word, and can review it. (With only the first of the three, work that was
  -- done could be closed the next morning as a visit that never was, and nobody could say anything about it.)
  if b.status = 'cancelled' and b.pro_id is not null and exists (select 1 from public.booking_events e where e.booking_id = b_id and e.type = 'status'
       and e.payload ->> 'status' = 'cancelled' and e.actor_id <> b.client_id and e.created_at > now() - interval '30 days'
       and (e.payload ? 'undone' or e.payload ? 'missed' or e.created_at >= b.starts_at and not e.payload ? 'declined' and not e.payload ? 'stopped')) then closes := true; end if;
  if b.status <> 'done' and not closes then raise exception 'the pro has not marked it done yet'; end if;
  if b.client_confirmed_at is not null then return; end if;
  update public.bookings set client_confirmed_at = now(), status = 'done', done_at = coalesce(done_at, now()),
         eta_at = case when closes then null else eta_at end, swap_proposed_pro = case when closes then null else swap_proposed_pro end
   where id = b_id;
  if closes then
    insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'status', '{"status": "done", "by_client": true}');
    -- the job counts for the pro as one they marked done themselves (set_booking_status)
    if b.service_id is not null then
      perform set_config('nf.trusted', '1', true);
      perform pg_advisory_xact_lock(hashtextextended('nf_jobs:' || b.pro_id, 0));
      update public.pro_services set jobs_count = jobs_count + 1 where pro_id = b.pro_id and service_id = b.service_id; -- (as there, 0109)
      perform set_config('nf.trusted', '', true);
    end if;
  end if;
  insert into public.booking_events (booking_id, actor_id, type) values (b_id, auth.uid(), 'client_confirmed');
  if closes then
    perform public.notify(b.pro_id, format('%s says the work is done: the visit for %s is closed as finished.', public.public_name(b.client_id), public.pacific_stamp(b.starts_at)), '/orders/' || b_id);
    if b.company_id is not null then
      perform public.notify(m.profile_id, format('%s says the work is done: the visit for %s is closed as finished.', public.public_name(b.client_id), public.pacific_stamp(b.starts_at)), '/orders/' || b_id)
        from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from b.pro_id;
    end if;
  elsif b.pro_id is not null then
    perform public.notify(b.pro_id, case when b.starts_at is null then format('%s confirmed the job is done.', public.public_name(b.client_id))
      else format('%s confirmed the job is done: the visit for %s.', public.public_name(b.client_id), public.pacific_stamp(b.starts_at)) end, '/orders/' || b_id);
  end if;
end;
$$;

-- (last text: 0102) the street and the phone, kept apart again when the job was closed as not done, come back with the client's "it was done"

create or replace function public.booking_reveal_address() returns trigger
language plpgsql security definer set search_path = public as $$
declare a public.booking_address;
begin
  if new.status in ('confirmed', 'on_the_way', 'in_progress', 'done') and (old.status in ('assigning', 'needs_time', 'requested') or (old.status = 'cancelled' and new.status = 'done')) then
    select * into a from public.booking_address x where x.booking_id = new.id;
    new.address := coalesce(nullif(a.address, ''), new.address);
    if coalesce(a.phone, '') <> '' and public.phone_line(new.notes) is null then
      new.notes := concat_ws(E'\n', nullif(new.notes, ''), '📞 ' || a.phone);
    end if;
  end if;
  return new;
end;
$$;

-- (last texts: 0102) A finished job counts as confirmed 5 days after it was done, or after the team answered the last report about it: the job
-- of last week with a fresh answer was confirmed in the same minute, "the client did not answer for 5 days". And the note that asks for the
-- review says who, when and what to press: a tap on a star alone sent nothing.

create or replace function public.auto_confirm_done() returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; r record;
begin
  -- Job by job in id order, leaving out a job another step holds right now (the next run takes it): the payment
  -- reminders (0076, run at the same minute) lock jobs in id order too, so the two never wait for each other in a
  -- circle (Codex Part 6 review 9).
  for r in select b.id, b.client_id, b.pro_id, b.done_at from public.bookings b
            where b.status = 'done' and b.client_confirmed_at is null and b.done_at < now() - interval '5 days'
              and not exists (select 1 from public.problems p where p.booking_id = b.id and (p.status = 'open' or p.resolved_at > now() - interval '5 days') and (p.kind <> 'behavior' or p.reporter_id = b.client_id))
            order by b.id for update of b skip locked loop
    -- The list above was read when the run began. A problem reported while the earlier jobs were being confirmed is
    -- seen here, once the job is held (from now on a new report on it waits for this run): the job is left as it is
    -- (Codex Part 6 review 10).
    if exists (select 1 from public.problems p where p.booking_id = r.id and (p.status = 'open' or p.resolved_at > now() - interval '5 days') and (p.kind <> 'behavior' or p.reporter_id = r.client_id)) then continue; end if;
    update public.bookings set client_confirmed_at = now(), auto_confirmed = true where id = r.id;
    insert into public.booking_events (booking_id, actor_id, type) values (r.id, null, 'auto_confirmed');
    perform public.notify(r.client_id, format(case when exists (select 1 from public.problems p where p.booking_id = r.id and p.resolved_at > r.done_at and (p.kind <> 'behavior' or p.reporter_id = r.client_id))
        then 'Your job with %s now counts as complete: 5 days have passed since the NovaFides team answered the problem report. You can rate the work.'
        when exists (select 1 from public.problems p where p.booking_id = r.id and (p.kind <> 'behavior' or p.reporter_id = r.client_id))
        then 'Your job with %s now counts as complete: it was marked done 5 days ago. You can rate the work.'
        else 'Your job with %s now counts as complete: it was marked done 5 days ago and no problem was reported. You can rate the work.' end,
      coalesce(public.public_name(r.pro_id), 'your pro')), '/orders/' || r.id);
    if r.pro_id is not null then
      perform public.notify(r.pro_id, format('The job with %s now counts as complete: the client did not answer for 5 days.', public.public_name(r.client_id)), '/orders/' || r.id);
    end if;
    n := n + 1;
  end loop;
  return n;
end;
$$;

create or replace function public.booking_done_rate() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'done' and old.status is distinct from 'done' and new.pro_id is not null and auth.uid() is distinct from new.client_id then
    perform public.notify(new.client_id, case when new.starts_at is null then format('%s marked your job done. Confirm it and leave a review: choose the stars and press “Post review”.', public.public_name(new.pro_id))
      else format('%s marked your job of %s done. Confirm it and leave a review: choose the stars and press “Post review”.', public.public_name(new.pro_id), public.pacific_stamp(new.starts_at)) end, '/orders/' || new.id || '#rate');
  end if;
  return null;
end;
$$;

-- (last text: 0102) "I can't make it" is about the time its page showed: the office may have moved the visit since.
-- And the van that breaks down on the way: the page and the note said "give it to another technician", and the office could only cancel, because
-- a technician under way stays on the visit. Now the visit goes back to "confirmed": the office sends another technician, sets another time or
-- cancels it, as with any visit, and the client, who was told that somebody is coming, reads at once that nobody is. The ask stays open
-- (office_requests_settle ends it when the technician sets off again).
-- Somebody who has left the team keeps the visit they are on the way to, and only that one. When they turn back it is not theirs any more: it goes
-- to the office and waits for another technician, as their other visits did on the day they left (company_remove_member). It would have stayed with
-- somebody who cannot open it, and the office could have pressed "Keep the technician". Their words to the office stay open with it
-- (office_requests_settle): the office reads why the visit came back.
-- (`told` in the event: a visit whose day had passed is not told to its client, and the office does not read that it was.)
drop function if exists public.cant_make_it(uuid, text);
drop function if exists public.cant_make_it(uuid, text, timestamptz);

create or replace function public.cant_make_it(b_id uuid, note text, seen_start timestamptz default null, seen_status text default null) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; words text := left(btrim(coalesce(note, '')), 500); who text; missed boolean;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or auth.uid() is null or b.pro_id is distinct from auth.uid() or b.company_id is null then
    raise exception 'not allowed';
  end if;
  if b.status not in ('needs_time', 'requested', 'confirmed', 'on_the_way') then
    raise exception 'step changed: the job is now %', b.status;
  end if;
  -- (a page that showed no time yet says so with its status)
  if (seen_start is not null or seen_status = 'needs_time') and b.starts_at is distinct from seen_start then raise exception 'time changed: another time stands there now'; end if;
  if exists (select 1 from public.office_requests r where r.booking_id = b_id and r.kind = 'cant_make' and r.closed_at is null) then
    perform public.office_words(b_id, 'cant_make', words); return;
  end if;
  -- (who has left the team says it only of the visit they are on the way to; the words sent already may still be put right, above)
  if not public.open_to_tech(b.company_id, b.status) then raise exception 'not allowed'; end if;
  who := coalesce(public.public_name(auth.uid()), 'The technician');
  -- the day of the visit has passed: the technician says that it did not take place (0102)
  missed := b.status in ('confirmed', 'on_the_way') and public.visit_day_passed(public.visit_last_day(b.starts_at, b.hours));
  perform public.notify(m.profile_id, case
      when missed then format('%s says the visit for %s did not take place. Set a new time or close it.', who, public.pacific_stamp(b.starts_at))
      when b.starts_at is null
      then format('%s can''t make it to one of their jobs. Give it to another technician or cancel it.', who)
      else format('%s can''t make it to the visit for %s. Give it to another technician or cancel it.', who, public.pacific_stamp(b.starts_at)) end, '/business#jobs')
    from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from auth.uid();
  if b.status = 'on_the_way' then
    insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'turned_back', jsonb_build_object('from', b.pro_id, 'told', not missed));
    if missed or public.open_to_tech(b.company_id, 'confirmed') then
      update public.bookings set status = 'confirmed', eta_at = null, on_way_at = null where id = b_id;
    else
      update public.bookings set pro_id = null, status = 'assigning', chosen_by = 'office', swap_proposed_pro = null, eta_at = null, on_way_at = null where id = b_id;
      insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'tech_left', jsonb_build_object('from', b.pro_id));
    end if;
    if not missed then
      perform public.notify(b.client_id, format('%s is not on the way to you any more. The office of %s will write to you about the visit.', who,
        (select c.name from public.companies c where c.id = b.company_id)), '/orders/' || b_id);
    end if;
  end if;
  insert into public.office_requests (booking_id, company_id, kind, author_id, note) values (b_id, b.company_id, 'cant_make', auth.uid(), words);
end;
$$;

-- The same request to the office once more, with other words: no answer came to the first press, and its writer has put more into it since. It
-- counted as sent, and the new words were lost. Now they take the place of the first ones, and the office hears that they have changed. (Sent
-- without words, the first ones stay.)
create or replace function public.office_words(bid uuid, what text, words text) returns void
language plpgsql security definer set search_path = public as $$
declare co uuid;
begin
  if coalesce(words, '') = '' then return; end if;
  update public.office_requests r set note = words where r.booking_id = bid and r.kind = what and r.closed_at is null and r.note is distinct from words returning r.company_id into co;
  if co is null then return; end if;
  perform public.notify(m.profile_id, format('%s changed the note to your office. Open the job to read it.', public.public_name(auth.uid())), '/business#jobs')
    from public.company_members m where m.company_id = co and m.role in ('owner', 'manager') and m.profile_id is distinct from auth.uid();
end;
$$;
revoke all on function public.office_words(uuid, text, text) from public, anon, authenticated;
-- (last text: 0088)

create or replace function public.ask_other_tech(b_id uuid, note text, seen_pro uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; words text := left(btrim(coalesce(note, '')), 500); who text;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or auth.uid() is null or b.client_id is distinct from auth.uid() or b.company_id is null then
    raise exception 'not allowed';
  end if;
  if b.pro_id is null then raise exception 'no technician yet: the office has not assigned one'; end if;
  if seen_pro is not null and b.pro_id is distinct from seen_pro then
    raise exception 'technician changed: the office gave the visit to another technician';
  end if;
  if b.status not in ('needs_time', 'requested', 'confirmed') then raise exception 'step changed: the job is now %', b.status; end if;
  if exists (select 1 from public.office_requests r where r.booking_id = b_id and r.kind = 'other_tech' and r.closed_at is null) then
    perform public.office_words(b_id, 'other_tech', words); return;
  end if;
  insert into public.office_requests (booking_id, company_id, kind, author_id, note) values (b_id, b.company_id, 'other_tech', auth.uid(), words);
  who := coalesce(public.public_name(auth.uid()), 'The client');
  perform public.notify(m.profile_id, case when b.starts_at is null
      then format('%s asks for another technician for their job.', who)
      else format('%s asks for another technician for the visit on %s.', who, public.pacific_stamp(b.starts_at)) end, '/business#jobs')
    from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager');
end;
$$;

-- (last text: 0088) The office keeps a technician who had set off and turned back: their client was told at once that nobody is on the way, so the
-- client is also told that they come after all. (An ask from before the way is between the technician and the office, as it was.) And whether this
-- press closed the ask: "the technician stays on the visit, and the one who asked is told", an old page said also when it had been closed before.
drop function if exists public.close_office_request(uuid);

create or replace function public.close_office_request(req uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare r public.office_requests; b public.bookings; co text; bid uuid; cid uuid;
begin
  select booking_id, company_id into bid, cid from public.office_requests where id = req;
  if bid is null or auth.uid() is null or not public.is_company_staff(cid) then raise exception 'not allowed'; end if;
  -- The visit's row first, then the request's: the order office_assign and the request triggers take them in. Another
  -- office user giving the visit to someone else at this moment finishes first and settles the request (this then
  -- changes nothing), or waits for this and sees no open ask (its pick is then a proposal to the client). Without it
  -- both went through: the client heard "kept your technician" and "your technician changed" at once.
  select * into b from public.bookings where id = bid for update;
  select * into r from public.office_requests where id = req for update;
  if r.closed_at is not null then return false; end if;
  update public.office_requests set closed_at = now(), closed_by = auth.uid() where id = req;
  select coalesce(name, 'The office') into co from public.companies where id = r.company_id;
  if r.kind = 'cant_make' and b.pro_id = r.author_id and b.status not in ('done', 'cancelled') then
    perform public.notify(r.author_id, case when b.starts_at is null then format('%s keeps you on the job.', co)
      else format('%s keeps you on the visit for %s.', co, public.pacific_stamp(b.starts_at)) end, '/orders/' || b.id);
    if b.status = 'confirmed' and (select e.type from public.booking_events e where e.booking_id = b.id
        and e.type in ('turned_back', 'tech_kept', 'assigned', 'reassigned', 'swap_accepted', 'office_time', 'rescheduled', 'late', 'status') order by e.id desc limit 1) = 'turned_back' then
      insert into public.booking_events (booking_id, actor_id, type, payload) values (b.id, auth.uid(), 'tech_kept', jsonb_build_object('to', b.pro_id));
      if not public.visit_day_passed(public.visit_last_day(b.starts_at, b.hours)) then
        perform public.notify(b.client_id, format('%s will come after all: the office of %s kept them on your visit.', coalesce(public.public_name(b.pro_id), 'The technician'), co), '/orders/' || b.id);
      end if;
    end if;
  elsif r.kind = 'other_tech' and b.client_id = r.author_id and b.status not in ('done', 'cancelled') then
    perform public.notify(r.author_id, format('%s kept your technician. You can write to the office about it.', co), '/orders/' || b.id);
  end if;
  return true;
end;
$$;

revoke all on function public.cant_make_it(uuid, text, timestamptz, text) from public, anon;
grant execute on function public.cant_make_it(uuid, text, timestamptz, text) to authenticated, service_role;

create or replace function public.booking_upkeep() returns integer
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; since timestamptz; kept boolean; sent int; co text;
begin
  perform public.auto_confirm_done();
  -- Not confirmed an hour before its time: the request closes, both sides hear it and the time is free again. A job with an
  -- accepted quote does not close: the price the two agreed on stays, and the client picks another time (0102).
  for r in select b.id, b.client_id, b.pro_id, b.company_id, b.starts_at, b.quote_id from public.bookings b
            where b.status = 'requested' and b.starts_at is not null and b.starts_at <= now() + interval '1 hour'
            for update skip locked loop
    kept := r.quote_id is not null and r.pro_id is not null;
    update public.bookings set status = case when kept then 'needs_time' else 'cancelled' end,
      starts_at = case when kept then null else starts_at end, swap_proposed_pro = null where id = r.id;
    insert into public.booking_events (booking_id, actor_id, type, payload) values (r.id, null, 'expired',
      jsonb_build_object('starts_at', r.starts_at) || case when kept then '{"kept": true}'::jsonb else '{}'::jsonb end);
    perform public.notify(r.client_id, format(case when kept then '%s did not confirm the visit for %s in time. The price you agreed on stays: pick another time.'
        else '%s did not confirm the visit for %s in time, so the request was closed. You can pick another time or another pro.' end,
      coalesce(public.public_name(r.pro_id), 'The pro'), public.pacific_stamp(r.starts_at)), '/orders/' || r.id);
    if r.pro_id is not null then
      perform public.notify(r.pro_id, format(case when kept then 'The visit with %s for %s was not confirmed in time. The agreed price stays, and the client picks another time.'
          else 'The request from %s for %s closed: it was not confirmed in time.' end,
        public.public_name(r.client_id), public.pacific_stamp(r.starts_at)), '/orders/' || r.id);
    end if;
    -- the office of a company hears it too (0102)
    if r.company_id is not null then
      perform public.notify(m.profile_id, format('%s did not confirm the visit of %s for %s in time.', coalesce(public.public_name(r.pro_id), 'The technician'),
          public.public_name(r.client_id), public.pacific_stamp(r.starts_at)), '/orders/' || r.id)
        from public.company_members m where m.company_id = r.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from r.pro_id;
    end if;
    n := n + 1;
  end loop;
  -- One reminder to the pro when a request (or its new time) has waited 3 hours. The rows are locked: a confirm at this
  -- moment gets no reminder, and two runs at once send one.
  for r in select b.id, b.client_id, b.pro_id, b.company_id, b.starts_at, b.created_at from public.bookings b
            where b.status = 'requested' and b.pro_id is not null and b.starts_at > now() + interval '1 hour'
            for update of b skip locked loop
    since := coalesce((select max(e.created_at) from public.booking_events e where e.booking_id = r.id and e.type in ('created', 'rescheduled', 'time_set')), r.created_at);
    if since < now() - interval '3 hours'
       and not exists (select 1 from public.booking_events e where e.booking_id = r.id and e.type = 'reminded' and e.created_at >= since) then
      insert into public.booking_events (booking_id, actor_id, type) values (r.id, null, 'reminded');
      perform public.notify(r.pro_id, format('Reminder: %s is waiting for your answer about the visit on %s.',
        public.public_name(r.client_id), public.pacific_stamp(r.starts_at)), '/orders/' || r.id);
      if r.company_id is not null then -- the office may confirm it too (0102)
        perform public.notify(m.profile_id, format('Reminder: %s is waiting for your answer about the visit on %s.', public.public_name(r.client_id), public.pacific_stamp(r.starts_at)), '/orders/' || r.id)
          from public.company_members m where m.company_id = r.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from r.pro_id;
      end if;
    end if;
  end loop;
  -- A visit whose technician left the team (company_remove_member) and that nobody took over in time: its time is free again,
  -- the client and the office hear it, and the request goes on waiting for a technician and a new time (0102).
  for r in select b.id, b.client_id, b.company_id, b.starts_at from public.bookings b
            where b.status = 'assigning' and b.company_id is not null and b.starts_at is not null and b.starts_at <= now()
            for update skip locked loop
    select coalesce(name, 'The office') into co from public.companies where id = r.company_id;
    update public.bookings set starts_at = null, swap_proposed_pro = null where id = r.id;
    insert into public.booking_events (booking_id, actor_id, type, payload) values (r.id, null, 'expired', jsonb_build_object('starts_at', r.starts_at, 'nobody', true));
    perform public.notify(r.client_id, format('%s did not find a technician for your visit on %s in time. The office will offer another time. You can also cancel the visit.',
      co, public.pacific_stamp(r.starts_at)), '/orders/' || r.id);
    perform public.notify(m.profile_id, format('No technician was assigned to the visit of %s for %s. Offer another time or close the request.',
        public.public_name(r.client_id), public.pacific_stamp(r.starts_at)), '/business#jobs')
      from public.company_members m where m.company_id = r.company_id and m.role in ('owner', 'manager');
  end loop;
  -- A request that waits for a technician: the office is reminded after 3 hours and once more after a day (0102). It never
  -- closes by itself: the office or the client closes it.
  for r in select b.id, b.client_id, b.company_id, b.created_at from public.bookings b
            where b.status = 'assigning' and b.company_id is not null and b.created_at < now() - interval '3 hours'
            for update of b skip locked loop
    since := coalesce((select max(e.created_at) from public.booking_events e where e.booking_id = r.id and e.type in ('created', 'tech_left', 'expired')), r.created_at);
    sent := (select count(*) from public.booking_events e where e.booking_id = r.id and e.type = 'reminded' and e.created_at >= since);
    if (sent = 0 and since < now() - interval '3 hours') or (sent = 1 and since < now() - interval '24 hours') then
      insert into public.booking_events (booking_id, actor_id, type) values (r.id, null, 'reminded');
      perform public.notify(m.profile_id, format('Reminder: %s is waiting for a technician. The request was sent %s.',
          public.public_name(r.client_id), public.pacific_stamp(r.created_at)), '/business#jobs')
        from public.company_members m where m.company_id = r.company_id and m.role in ('owner', 'manager');
    end if;
  end loop;
  -- A price agreed on, and no time picked for a day: one reminder to the client (0102).
  for r in select b.id, b.client_id, b.pro_id, b.created_at from public.bookings b
            where b.status = 'needs_time' and b.pro_id is not null and b.created_at < now() - interval '24 hours'
            for update of b skip locked loop
    since := coalesce((select max(e.created_at) from public.booking_events e where e.booking_id = r.id and e.type in ('created', 'quote_accepted', 'expired')), r.created_at);
    if since < now() - interval '24 hours'
       and not exists (select 1 from public.booking_events e where e.booking_id = r.id and e.type = 'reminded' and e.created_at >= since) then
      insert into public.booking_events (booking_id, actor_id, type) values (r.id, null, 'reminded');
      perform public.notify(r.client_id, format('Reminder: pick a time for your visit with %s. The price is agreed.', coalesce(public.public_name(r.pro_id), 'your pro')), '/orders/' || r.id);
    end if;
  end loop;
  -- A visit nobody closed (0102). From 8 in the morning after its day the pro (and the office of a company) is asked how it
  -- went, once per visit time; a day later, if nobody said it, the client is. Visits of the last week only: older ones stay
  -- on the lists, first among what waits, and nobody is written to about them.
  if extract(hour from now() at time zone 'America/Los_Angeles') >= 8 then
    for r in select b.id, b.client_id, b.pro_id, b.company_id, b.starts_at, b.status, public.visit_day_passed(public.visit_last_day(b.starts_at, b.hours), 1) as day_later from public.bookings b
              where b.status in ('confirmed', 'on_the_way', 'in_progress') and b.pro_id is not null
                and public.visit_last_day(b.starts_at, b.hours) > now() - interval '7 days' and public.visit_day_passed(public.visit_last_day(b.starts_at, b.hours))
              for update of b skip locked loop
      if not exists (select 1 from public.booking_events e where e.booking_id = r.id and e.type = 'not_closed' and not coalesce((e.payload->>'client')::boolean, false)
                       and (e.payload->>'for')::timestamptz = r.starts_at) then
        insert into public.booking_events (booking_id, actor_id, type, payload) values (r.id, null, 'not_closed', jsonb_build_object('for', r.starts_at));
        perform public.notify(r.pro_id, format(case when r.status = 'in_progress' then 'The job with %s from %s is still marked as in progress. When the work is finished, press “Job done”.'
            else 'The visit with %s for %s is still open. Say if the work is done or the visit did not take place.' end,
          public.public_name(r.client_id), public.pacific_stamp(r.starts_at)), '/orders/' || r.id);
        if r.company_id is not null then
          perform public.notify(m.profile_id, format('The visit of %s for %s is still open: nobody has said how it went.',
              coalesce(public.public_name(r.pro_id), 'The technician'), public.pacific_stamp(r.starts_at)), '/orders/' || r.id)
            from public.company_members m where m.company_id = r.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from r.pro_id;
        end if;
      elsif r.day_later and not exists (select 1 from public.booking_events e where e.booking_id = r.id and e.type = 'not_closed' and (e.payload->>'client')::boolean
                       and (e.payload->>'for')::timestamptz = r.starts_at)
            -- the pro heard it first: at least 20 hours ago
            and exists (select 1 from public.booking_events e where e.booking_id = r.id and e.type = 'not_closed' and e.created_at < now() - interval '20 hours'
                       and (e.payload->>'for')::timestamptz = r.starts_at) then
        insert into public.booking_events (booking_id, actor_id, type, payload) values (r.id, null, 'not_closed', jsonb_build_object('for', r.starts_at, 'client', true));
        perform public.notify(r.client_id, format('Is the work with %s finished? The visit was on %s. You can say so on the order.',
          coalesce(public.public_name(r.pro_id), 'your pro'), public.pacific_stamp(r.starts_at)), '/orders/' || r.id || '#how');
      end if;
    end loop;
  end if;
  -- A company visit whose time passed 10 minutes ago with nobody on the way: the office hears it once per visit time
  -- (its day board marks the visit late too).
  for r in select b.id, b.company_id, b.pro_id, b.starts_at from public.bookings b
            where b.status = 'confirmed' and b.company_id is not null and b.pro_id is not null
              and b.starts_at <= now() - interval '10 minutes' and b.starts_at > now() - interval '3 hours'
              and not exists (select 1 from public.office_requests q where q.booking_id = b.id and q.kind = 'cant_make' and q.closed_at is null)
              and not exists (select 1 from public.booking_events e where e.booking_id = b.id and e.type = 'late_start'
                                and (e.payload->>'for')::timestamptz = b.starts_at)
            for update of b skip locked loop
    -- checked again with the visit held (as the reminders above): an upkeep run at the same moment may have sent it
    -- after this run's list was made
    continue when exists (select 1 from public.booking_events e where e.booking_id = r.id and e.type = 'late_start'
                            and (e.payload->>'for')::timestamptz = r.starts_at);
    insert into public.booking_events (booking_id, actor_id, type, payload) values (r.id, null, 'late_start', jsonb_build_object('for', r.starts_at));
    perform public.notify(m.profile_id, format('%s has not set off for the visit at %s.', coalesce(public.public_name(r.pro_id), 'The technician'), public.pacific_stamp(r.starts_at)), '/business/board')
      from public.company_members m where m.company_id = r.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from r.pro_id;
  end loop;
  return n;
end;
$$;

revoke all on function public.close_office_request(uuid) from public, anon;
grant execute on function public.close_office_request(uuid) to authenticated, service_role;

-- The history of a company's visit, for its office: what its technician and its client asked the office for stands there too (it was nowhere any more
-- once it was answered). An "I can't make it" from the way has its own line (turned_back). (last text: 0088)
create or replace function public.visit_history(b_id uuid) returns table (type text, created_at timestamptz, payload jsonb, actor text, actor_role text)
language sql stable security definer set search_path = public as $$
  select x.type, x.created_at, x.payload, x.actor, x.actor_role from (
    select e.type, e.created_at, e.payload, e.id, 1 as part,
           case when e.actor_id is not null then public.public_name(e.actor_id) end as actor,
           case when e.actor_id is null then 'site' when e.actor_role is not null then e.actor_role when e.actor_id = b.client_id then 'client'
                else coalesce((select case when m.role = 'technician' then 'technician' else 'office' end from public.company_members m
                                where m.company_id = b.company_id and m.profile_id = e.actor_id), 'other') end as actor_role
      from public.bookings b join public.booking_events e on e.booking_id = b.id
     where b.id = b_id and b.company_id is not null and public.is_company_staff(b.company_id)
    union all
    select 'asked_' || r.kind, r.created_at, jsonb_build_object('from', r.author_id), null, 0,
           case when r.author_id is not null then public.public_name(r.author_id) end, case r.kind when 'other_tech' then 'client' else 'technician' end
      from public.bookings b join public.office_requests r on r.booking_id = b.id
     where b.id = b_id and b.company_id is not null and public.is_company_staff(b.company_id)
       and not exists (select 1 from public.booking_events e where e.booking_id = b.id and e.type = 'turned_back' and e.created_at = r.created_at)) x
   order by x.created_at, x.part, x.id;
$$;

-- The CSLB number the work of a visit was begun under (part 10 says why). Written by booking_job_license below, never by a sender. (Whether the column is new is kept
-- for part 10: the jobs begun before it get their number once. Run again later, this file would write one into jobs that have none on purpose.)
do $$ begin
  perform set_config('nf.work_license_new', case when exists (select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'bookings' and column_name = 'work_license') then 'no' else 'yes' end, false);
end $$;
alter table public.bookings add column if not exists work_license text;
comment on column public.bookings.work_license is 'The CSLB number the work of this visit was begun under; null: none';

-- (last text: 0078) A helper comes with the pro, and the license has ended or a new number is still being checked: without a confirmed contractor license
-- nobody may work for them, however small the job is. The pro calls the helper off, or waits for the check. (The visits of a company are staffed by its
-- office, no helper is invited to them.)

create or replace function public.booking_job_license() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.pro_id is not null
     and (new.pro_id is distinct from old.pro_id or new.price_estimate is distinct from old.price_estimate
          or new.service_id is distinct from old.service_id or new.quote_id is distinct from old.quote_id
          or (new.status in ('requested', 'confirmed', 'on_the_way', 'in_progress')
              and (new.status is distinct from old.status or new.starts_at is distinct from old.starts_at)))
     and not public.job_licensed(new.pro_id, new)
     and public.booking_job_needs_license(new.pro_id, new) then
    raise exception 'license needed: this pro has no valid CSLB license for this job now';
  end if;
  if new.status in ('on_the_way', 'in_progress') and new.status is distinct from old.status and new.pro_id is not null and new.company_id is null
     and public.job_license_no(new.pro_id, new) is null
     and exists (select 1 from public.job_invites i where i.booking_id = new.id and i.from_id = new.pro_id and i.status = 'yes'
          and i.starts_at + make_interval(hours => i.hours) > now()) then -- (one whose hours are over does not come any more)
    raise exception 'license needed: a helper comes with you, and nobody may work for you without a confirmed license';
  end if;
  -- the license the work is begun under, or finished under: the number was confirmed in between, or nobody had pressed "Start work" (part 10)
  if new.work_license is null and new.status in ('in_progress', 'done') and new.status is distinct from old.status and public.job_licensed(new.pro_id, new) then
    new.work_license := public.job_license_no(new.pro_id, new);
  end if;
  return new;
end;
$$;

-- Why an open quote was closed with no visit behind it: the page of its pro was stopped, or that of the company it was written for; its writer takes no jobs for
-- that company any more, or has begun to take them for one; the client has closed the account. (Null: the job behind it ended, or one from before this column,
-- where the page was stopped.)
alter table public.quotes add column if not exists closed_why text;
alter table public.quotes drop constraint if exists quotes_closed_why_check;
alter table public.quotes add constraint quotes_closed_why_check check (closed_why in ('stopped', 'company', 'left', 'joined', 'account'));

-- Whose job a new job of this pro is: that of the company they take jobs for, once NovaFides has checked it (booking_before_insert), else their own (null).
create or replace function public.firm_of(p uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select c.id from public.pros x join public.companies c on c.id = x.company_id and c.status = 'verified' where x.id = p;
$$;
revoke all on function public.firm_of(uuid) from public, anon, authenticated;
-- For whom a quote offers the work: the firm of that day; for a visit, the visit's own.
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'quotes' and column_name = 'company_id') then
    alter table public.quotes add column company_id uuid references public.companies (id) on delete set null;
    update public.quotes q set company_id = case when q.booking_id is not null then (select b.company_id from public.bookings b where b.id = q.booking_id)
        else (select m.company_id from public.company_members m where m.company_id = public.firm_of(q.pro_id) and m.profile_id = q.pro_id and m.created_at <= q.created_at) end
      where q.status = 'sent';
  end if;
end;
$$;
comment on column public.quotes.company_id is 'The company the work is offered for; null: the pro alone';

-- A quote for a job nobody has booked yet is an offer of one firm. The yes makes the job that of the firm of its own day: a client who said yes to a pro on their
-- own became the client of a company nobody had named to them, its office read the job, and a quote sent for a company became a private job. So when a pro begins to
-- take jobs for a company, or takes none for it any more (also when NovaFides checks a company whose technicians had offered work on their own until then), the
-- quotes of before close at once. The client hears why, once for a chat, and the pro how many there were (not one whose last day has passed: no news for anybody).
create or replace function public.firm_changed(p uuid) returns void
language plpgsql security definer set search_path = public as $$
declare f uuid := public.firm_of(p); nm text := coalesce(public.public_name(p), 'The pro'); firm text; r record; came int := 0; went int := 0; left_co text;
begin
  select c.name into firm from public.companies c where c.id = f;
  perform 1 from public.quotes x where x.pro_id = p and x.booking_id is null and x.status = 'sent' order by x.id for update; -- (several are always held in this order)
  for r in with shut as (update public.quotes x set status = 'closed', decided_at = now(), closed_why = case when x.company_id is null then 'joined' else 'left' end
      where x.pro_id = p and x.booking_id is null and x.status = 'sent' and x.company_id is distinct from f returning x.conversation_id, x.client_id, x.company_id, x.valid_until)
    select s.conversation_id, s.client_id, (select c.name from public.companies c where c.id = s.company_id) as co, count(*)::int as n
      from shut s where s.valid_until is null or s.valid_until >= (now() at time zone 'America/Los_Angeles')::date group by 1, 2, 3 loop
    if r.co is null then came := came + r.n; else went := went + r.n; left_co := r.co; end if;
    perform public.notify(r.client_id, case when r.co is null then format('%s takes jobs for %s now, so their quote is closed. Ask them for a new one, or pick another pro.', nm, firm)
      else format('%s takes no jobs for %s any more, so their quote is closed. You can write to the office, or pick another pro.', nm, r.co) end, '/messages/' || r.conversation_id);
  end loop;
  if came > 0 then
    perform public.notify(p, format('You take jobs for %s now, so your open quotes from before are closed: %s. The clients know. A new quote you send is for the company.', firm, came), '/messages');
  end if;
  if went > 0 then
    perform public.notify(p, format('You take no jobs for %s any more, so your open quotes for it are closed: %s. The clients know.', left_co, went), '/messages');
  end if;
end;
$$;
revoke all on function public.firm_changed(uuid) from public, anon, authenticated;
create or replace function public.firm_moved() returns trigger
language plpgsql security definer set search_path = public as $$
declare t uuid;
begin
  if tg_table_name = 'pros' then perform public.firm_changed(new.id);
  else for t in select x.id from public.pros x where x.company_id = new.id order by x.id loop perform public.firm_changed(t); end loop; end if;
  return null;
end;
$$;
revoke all on function public.firm_moved() from public, anon, authenticated;
drop trigger if exists pros_firm_moved on public.pros;
create trigger pros_firm_moved after update of company_id on public.pros for each row when (old.company_id is distinct from new.company_id) execute function public.firm_moved();
drop trigger if exists companies_firm_moved on public.companies;
create trigger companies_firm_moved after update of status on public.companies for each row when (new.status = 'verified' and old.status is distinct from new.status) execute function public.firm_moved();

-- (last text: 0078)

create or replace function public.quotes_license_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare b public.bookings; lic boolean;
begin
  if new.booking_id is not null then
    select * into b from public.bookings where id = new.booking_id;
  end if;
  new.company_id := case when new.booking_id is not null then b.company_id else public.firm_of(new.pro_id) end; -- (0109)
  -- A quote names a license only when one covers it: a handyman's names none, also in a licensed company or with a
  -- license number of their own (the license does not cover a handyman's work, and accept_quote reads a named license
  -- as "sent licensed": a handyman's "Not sure" quote could not be accepted, Codex Part 6 review 27).
  if b.id is not null then
    lic := public.job_licensed(new.pro_id, b);
    new.pro_license := case when lic then public.job_license_no(new.pro_id, b) end;
  else
    lic := public.pro_works_licensed(new.pro_id);
    new.pro_license := case when lic then public.new_job_license_no(new.pro_id) end;
  end if;
  if not lic then
    if new.total >= 1000 then
      raise exception 'license needed: a quote of $1,000 or more needs a CSLB license';
    end if;
    if coalesce(new.permit, false)
       or coalesce((select s.needs_permit from public.services s where s.id = new.service_id), false)
       or (b.id is not null and public.booking_permit_job(b))
       or (new.replaces is not null and public.quote_chain_permit(new.replaces)) then
      raise exception 'license needed: this job needs a permit, so it needs a CSLB license';
    end if;
  end if;
  return new;
end;
$$;

-- The open quotes that close with a page: a pro's own; for a company, those that offer its work. Not one for work under way.
create or replace function public.open_quotes(p uuid, c uuid) returns setof public.quotes
language sql stable security definer set search_path = public as $$
  select x.* from public.quotes x where x.status = 'sent' and (x.pro_id = p or x.company_id = c)
     and not exists (select 1 from public.bookings k where k.id = x.booking_id and k.pro_id = x.pro_id and k.status = 'in_progress');
$$;
revoke all on function public.open_quotes(uuid, uuid) from public, anon, authenticated;
-- How many of them a page has, for the administrator's question before the press: the numbers stop_visits says after it.
create or replace function public.page_quotes(ids uuid[]) returns table (id uuid, n int)
language sql stable security definer set search_path = public as $$
  select i.x, (select count(*)::int from public.open_quotes((select p.id from public.pros p where p.id = i.x), (select c.id from public.companies c where c.id = i.x)) q
                where q.valid_until is null or q.valid_until >= (now() at time zone 'America/Los_Angeles')::date)
    from (select distinct unnest(ids) as x) i where public.is_admin();
$$;
revoke all on function public.page_quotes(uuid[]) from public, anon;
grant execute on function public.page_quotes(uuid[]) to authenticated, service_role;

create or replace function public.stop_visits(p uuid, c uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b public.bookings; nm text; co text; n int := 0; under int := 0; back int := 0; quotes_n int; url text; q record; techs uuid[] := '{}';
begin
  nm := case when p is not null then (select display_name from public.pros where id = p) else (select name from public.companies where id = c) end;
  perform 1 from public.bookings x where (x.pro_id = p or x.company_id = c or x.swap_proposed_pro = p) and x.status not in ('done', 'cancelled') order by x.id for update;
  perform public.swap_over(p); -- (0109, part 11)
  select count(*)::int into quotes_n from public.open_quotes(p, c) x where x.valid_until is null or x.valid_until >= (now() at time zone 'America/Los_Angeles')::date;
  for b in select * from public.bookings x where (x.pro_id = p or x.company_id = c) and x.status not in ('done', 'cancelled') order by x.id loop
    if b.status = 'in_progress' then under := under + 1; continue; end if;
    if public.visit_day_passed(public.visit_last_day(b.starts_at, b.hours)) then continue; end if;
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
    if co is not null then back := back + 1; else n := n + 1; end if;
  end loop;
  -- A quote nobody has answered yet cannot become a visit any more, and its client is told: once for a chat, and not beside the note about a visit
  -- closed above. The one for work under way stays open: that work is brought to its end, with its price (send_quote, accept_quote). One whose last
  -- day has passed is no news for anybody, and is not counted. A company offers through its technicians: what one of them has offered in its name closes with its
  -- page (a yes made a private job of the technician, under the license the company had).
  perform 1 from public.quotes x where x.status = 'sent' and x.id in (select o.id from public.open_quotes(p, c) o) order by x.id for update; -- (several are always held in this order)
  for q in with shut as (update public.quotes x set status = 'closed', decided_at = now(), closed_why = case when p is not null then 'stopped' else 'company' end
      where x.status = 'sent' and x.id in (select o.id from public.open_quotes(p, c) o) returning x.conversation_id, x.client_id, x.pro_id, x.booking_id, x.valid_until)
    select s.conversation_id, s.client_id, s.pro_id, bool_or(s.booking_id is null or exists (select 1 from public.bookings k where k.id = s.booking_id and k.pro_id = s.pro_id and k.status <> 'cancelled')) as say
      from shut s where s.valid_until is null or s.valid_until >= (now() at time zone 'America/Los_Angeles')::date group by 1, 2, 3 loop
    if c is not null and q.pro_id <> all (techs) then
      techs := techs || q.pro_id;
      perform public.notify(q.pro_id, format('Your open quotes are closed: NovaFides stopped the page of %s.', nm), '/messages');
    end if;
    if q.say then perform public.notify(q.client_id, format('%s cannot take your job: NovaFides stopped their page. Their quote is closed. You can pick another pro.', nm), '/messages/' || q.conversation_id); end if;
  end loop;
  return jsonb_build_object('closed', n, 'back', back, 'quotes', quotes_n, 'under_way', under);
end;
$$;

-- 3. A longer visit and the rest of the calendar ----------------------------------------------------------------------------------

-- What stands in the calendar of the visit's pro in the time that a longer visit would add: a promise to a colleague first, else the
-- first busy time of their own calendar. The times of helpers of this same visit do not count.
create or replace function public.visit_meets_busy(b_id uuid, want int, out at timestamptz, out promised boolean)
language sql stable security definer set search_path = public as $$
  select x.starts_at, x.invite_id is not null
    from public.bookings b join public.pro_busy x on x.pro_id = b.pro_id
   where b.id = b_id and b.starts_at is not null and coalesce(want, 2) > coalesce(b.hours, 2)
     and tstzrange(x.starts_at, x.ends_at) && tstzrange(b.starts_at + coalesce(b.hours, 2) * interval '1 hour', b.starts_at + coalesce(want, 2) * interval '1 hour')
     and not exists (select 1 from public.job_invites i where i.id = x.invite_id and i.booking_id = b_id)
   order by (x.invite_id is not null) desc, x.starts_at limit 1;
$$;
revoke all on function public.visit_meets_busy(uuid, int) from public, anon, authenticated;

-- The helpers of a visit follow its length, whoever changed it (the client's yes to a quote did not reach them).
create or replace function public.invites_follow_hours() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.job_invites set hours = hours where booking_id = new.id and status = 'yes'; -- (invite_takes_time counts the times again)
  return null;
end;
$$;
revoke all on function public.invites_follow_hours() from public, anon, authenticated;
drop trigger if exists bookings_invite_hours on public.bookings;
create trigger bookings_invite_hours after update of hours on public.bookings for each row when (old.hours is distinct from new.hours) execute function public.invites_follow_hours();

-- (last text: 0104) Returns 'set', 'same', or 'busy <time>': saved, and the pro's own calendar is taken from then on.

create or replace function public.set_visit_hours(b_id uuid, hrs int) returns text
language plpgsql security definer set search_path = public as $$
declare b public.bookings; nxt timestamptz; who text; staff boolean; meets record;
begin
  select * into b from public.bookings where id = b_id for update;
  staff := b.company_id is not null and coalesce(public.is_company_staff(b.company_id), false);
  if b.id is null or auth.uid() is null or not ((b.pro_id is not distinct from auth.uid() and public.open_to_tech(b.company_id, b.status)) or staff) then raise exception 'not allowed'; end if;
  if b.status in ('done', 'cancelled') then raise exception 'this job is closed'; end if;
  if not public.visit_hours_ok(hrs) then raise exception 'visit hours: pick how long the visit takes'; end if;
  if b.hours is not distinct from hrs then return 'same'; end if;
  -- A promise to a colleague is a job too: a longer visit does not run into it. A time taken in the pro's own calendar may be
  -- this very visit, written there by hand, so it is only said.
  select * into meets from public.visit_meets_busy(b_id, hrs);
  if meets.promised then raise exception 'visit hours: other work starts at %', public.pacific_stamp(meets.at); end if;
  begin
    update public.bookings set hours = hrs where id = b_id;
  exception when exclusion_violation then
    select min(o.starts_at) into nxt from public.bookings o
     where o.pro_id = b.pro_id and o.id <> b_id and o.status not in ('cancelled', 'done') and o.starts_at > b.starts_at;
    raise exception 'visit hours: the next visit starts at %', public.pacific_stamp(nxt);
  end;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'visit_hours', jsonb_build_object('from', b.hours, 'to', hrs));
  if b.starts_at is not null and b.status in ('confirmed', 'on_the_way', 'in_progress') and coalesce(b.hours, 2) <> hrs then
    who := case when b.pro_id is not distinct from auth.uid() then public.public_name(b.pro_id)
                else coalesce((select c.name from public.companies c where c.id = b.company_id), 'The office') end;
    perform public.notify(b.client_id, format('%s: your visit on %s will take about %s.', who, public.pacific_stamp(b.starts_at), public.visit_hours_words(hrs)), '/orders/' || b_id);
    if b.company_id is not null then
      perform public.notify(m.profile_id, format('%s: the visit with %s on %s will take about %s.', who, public.public_name(b.client_id), public.pacific_stamp(b.starts_at),
          public.visit_hours_words(hrs)), '/orders/' || b_id)
        from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from auth.uid() and m.profile_id is distinct from b.pro_id;
    end if;
    if b.pro_id is distinct from auth.uid() then
      perform public.notify(b.pro_id, case when meets.at is null then format('%s: the visit with %s on %s will take about %s.', who, public.public_name(b.client_id), public.pacific_stamp(b.starts_at),
          public.visit_hours_words(hrs))
        else format('%s: the visit with %s on %s will take about %s. Your own calendar is taken from %s.', who, public.public_name(b.client_id), public.pacific_stamp(b.starts_at),
          public.visit_hours_words(hrs), public.pacific_stamp(meets.at)) end, '/orders/' || b_id);
    end if;
  end if;
  return case when meets.at is null then 'set' else 'busy ' || public.pacific_stamp(meets.at) end;
end;
$$;

-- (last text: 0104) The visit takes the time the client agreed to; the pro and the office hear what stands in the way of it. And a
-- quote of nothing, left from before 0103, is no price to agree on.

CREATE OR REPLACE FUNCTION public.accept_quote(q_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare q public.quotes; b public.bookings; b_id uuid; bk uuid; who uuid; lic boolean; qp uuid; nxt timestamptz; meets record;
begin
  select booking_id, client_id, pro_id into bk, who, qp from public.quotes where id = q_id;
  if auth.uid() is null or who is distinct from auth.uid() then raise exception 'not your quote'; end if;
  perform public.hold_accounts(array[who]); -- (0109: closed at this very moment in another tab)
  if public.account_closed(who) then raise exception 'not your quote'; end if;
  if bk is not null then
    select * into b from public.bookings where id = bk for update;
  else
    -- A new job takes the pro's team as it is when the job is made (booking_before_insert). The pro's row is held
    -- (for share) until then, before the quote's, so a move to another team (accept_invite takes the pro's row first)
    -- waits for this step, or this step waits for the move and then checks the new team's license.
    perform 1 from public.pros where id = qp for share;
    -- (and its company, before the quote: NovaFides stopping its page at this moment closes this quote, or waits for the yes; 0109)
    perform 1 from public.companies c where c.id = (select p.company_id from public.pros p where p.id = qp) for share;
  end if;
  select * into q from public.quotes where id = q_id for update;
  if q.id is null or q.client_id is distinct from auth.uid() then raise exception 'not your quote'; end if;
  -- accepted meanwhile (a new job was made for it): no longer open
  if q.status <> 'sent' or q.booking_id is distinct from bk or q.total <= 0 then raise exception 'quote is no longer open'; end if;
  -- a page NovaFides stopped: the client hears that, and not that something went wrong (work under way is brought to its end)
  if b.status is distinct from 'in_progress' and exists (select 1 from public.pros p where p.id = q.pro_id and p.status = 'suspended') then raise exception 'pro stopped: this pro takes no jobs on NovaFides now'; end if;
  -- (0109) the last look: the firm that offered the work is the one that would do it (firm_changed closes such quotes at once)
  if q.booking_id is null and q.company_id is distinct from public.firm_of(q.pro_id) then raise exception 'quote is no longer open'; end if;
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
    -- The visit takes as long as the quote says (0104). A visit that stands in the way stays: the pro hears it below.
    if q.hours is not null and q.hours is distinct from b.hours then
      select * into meets from public.visit_meets_busy(b_id, q.hours);
      nxt := public.visit_takes(b_id, q.hours);
      if meets.at is not null and (nxt is null or meets.at < nxt) then
        perform public.notify(q.pro_id, format('The job with %s takes %s by your quote, but your calendar is taken from %s. Check that both fit.',
            public.public_name(auth.uid()), public.visit_hours_words(q.hours), public.pacific_stamp(meets.at)), '/orders/' || b_id);
        perform public.notify(k.profile_id, format('The job with %s takes %s by the quote of %s, but their calendar is taken from %s. Check that both fit.',
            public.public_name(auth.uid()), public.visit_hours_words(q.hours), public.public_name(q.pro_id), public.pacific_stamp(meets.at)), '/orders/' || b_id)
          from public.company_members k where k.company_id = b.company_id and k.role in ('owner', 'manager') and k.profile_id is distinct from q.pro_id;
      end if;
    end if;
  end if;
  update public.quotes set status = 'accepted', decided_at = now(), booking_id = b_id where id = q_id;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'quote_accepted', jsonb_build_object('quote', q_id, 'total', q.total, 'version', q.version));
  perform public.notify(q.pro_id, format('%s accepted your quote ($%s).', public.public_name(auth.uid()), to_char(q.total, 'FM999G999G990D00')), '/orders/' || b_id);
  -- the office of a company's job hears the price its technician agreed on
  perform public.notify(m.profile_id, format('%s accepted the quote of %s ($%s).', public.public_name(auth.uid()), public.public_name(q.pro_id), to_char(q.total, 'FM999G999G990D00')), '/orders/' || b_id)
    from public.bookings x join public.company_members m on m.company_id = x.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from q.pro_id
   where x.id = b_id;
  if nxt is not null then
    perform public.notify(q.pro_id, format('The job with %s takes %s by your quote, but your next visit starts at %s. Move one of the two visits.',
        public.public_name(auth.uid()), public.visit_hours_words(q.hours), public.pacific_stamp(nxt)), '/orders/' || b_id);
    perform public.notify(m.profile_id, format('The job with %s takes %s by the quote of %s, but their next visit starts at %s. Move one of the two visits.',
        public.public_name(auth.uid()), public.visit_hours_words(q.hours), public.public_name(q.pro_id), public.pacific_stamp(nxt)), '/orders/' || b_id)
      from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from q.pro_id;
  end if;
  return b_id;
end;
$function$;

-- How long a job takes for its client (lib/visit-length.ts agreedLength): as the calendar keeps it, or by the accepted quote when that is longer (another visit stood in the way of all
-- of it), as long as neither the pro nor the office has set another length since that yes. A visit that gets another time or another technician takes all of it along: it kept the
-- short time of the day it was moved from, and another client could book the rest of what had been promised to this one.
create or replace function public.agreed_hours(b public.bookings) returns int
language sql stable security definer set search_path = public as $$
  select coalesce((select q.hours from public.quotes q where q.booking_id = b.id and q.status = 'accepted' and q.hours > coalesce(b.hours, 2)
     and coalesce((select max(e.created_at) from public.booking_events e where e.booking_id = b.id and e.type = 'visit_hours'), '-infinity')
      <= coalesce((select max(e.created_at) from public.booking_events e where e.booking_id = b.id and e.type = 'quote_accepted'), '-infinity')
   order by q.decided_at desc nulls last limit 1), b.hours);
$$;
revoke all on function public.agreed_hours(public.bookings) from public, anon, authenticated;

-- (last text: 0104) The extra for an urgent visit is for a visit of today only: moved to another day by the office it goes too, as
-- when the client moves the visit.

create or replace function public.office_assign(b_id uuid, new_pro uuid, new_start timestamptz, seen_start timestamptz default null,
  seen_pro text default null, hrs int default null) returns text
language plpgsql security definer set search_path = public as $$
declare b public.bookings; tech_name text; old_name text; co text; waits boolean; same boolean; t timestamptz; asked boolean; h int; was int;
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
  -- (0109) Nobody comes to the door of somebody they have blocked or who has blocked them: neither of the two could write to the other, and no price could
  -- be sent. And nobody works on their own order, which they would then close and review themselves. (The office does not read which of the reasons it is.)
  if new_pro is distinct from b.pro_id and (new_pro = b.client_id or exists (select 1 from public.user_blocks u
       where (u.user_id = b.client_id and u.blocked_id = new_pro) or (u.user_id = new_pro and u.blocked_id = b.client_id))) then
    raise exception 'technician barred: % cannot be sent to this client', tech_name;
  end if;
  select display_name into old_name from public.pros where id = b.pro_id;
  select coalesce(name, 'The office') into co from public.companies where id = b.company_id;
  same := b.pro_id is not null and new_pro = b.pro_id;
  -- How long the visit takes, when the office says it (0104).
  if hrs is not null and not public.visit_hours_ok(hrs) then raise exception 'visit hours: pick how long the visit takes'; end if;
  h := coalesce(hrs, b.hours); was := public.agreed_hours(b);
  if same and h is distinct from b.hours and (new_start is null or new_start = b.starts_at) then
    if seen_start is distinct from b.starts_at then raise exception 'time changed: the visit time changed meanwhile'; end if;
    perform public.set_visit_hours(b_id, h);
    return 'hours_set';
  end if;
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
    if public.pro_busy_at(new_pro, b.starts_at, h) then raise exception 'technician busy: % has that time blocked in their calendar', tech_name; end if;
    if b.starts_at is not null and exists (select 1 from public.bookings o where o.pro_id = new_pro and o.id <> b_id
         and o.status not in ('cancelled', 'done') and o.starts_at is not null and public.visit_range(o.starts_at, o.hours) && public.visit_range(b.starts_at, h)) then
      raise exception 'bookings_no_overlap: % already has a visit at that time', tech_name;
    end if;
    -- (0109) The same question stands already (a colleague of the office asked it, or an old page): the client is not asked twice.
    if b.swap_proposed_pro = new_pro and h is not distinct from b.hours then return 'proposed'; end if;
    if h is distinct from b.hours then perform public.set_visit_hours(b_id, h); end if;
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
    if public.pro_busy_at(new_pro, coalesce(new_start, b.starts_at), h) then
      raise exception 'technician busy: % has that time blocked in their calendar', tech_name;
    end if;
  end if;
  t := case when waits then null else coalesce(new_start, b.starts_at) end;
  update public.bookings
     set pro_id = new_pro, starts_at = t, hours = h,
         urgent_fee = case when (t at time zone 'America/Los_Angeles')::date = (now() at time zone 'America/Los_Angeles')::date then urgent_fee end,
         status = case when waits then 'needs_time' else 'confirmed' end,
         chosen_by = 'office', swap_proposed_pro = null
   where id = b_id;
  -- (0109) Nobody touched the length, and the calendar of before could not keep all that the client has agreed to: now it does, as far as the technician is free.
  if hrs is null and was is distinct from b.hours and not public.pro_busy_at(new_pro, t, was) then perform public.visit_takes(b_id, was); end if;
  -- Another length is written down, as when it is changed by itself (set_visit_hours): from now on it counts, not the one of the quote (agreed_hours), and the client reads it.
  if h is distinct from b.hours then
    insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'visit_hours', jsonb_build_object('from', b.hours, 'to', h));
    if t is not null and (was is not null or b.status = 'confirmed') and h <> coalesce(was, 2) then
      perform public.notify(b.client_id, format('%s: your visit on %s will take about %s.', co, public.pacific_stamp(t), public.visit_hours_words(h)), '/orders/' || b_id);
    end if;
  end if;
  if same then
    insert into public.booking_events (booking_id, actor_id, type, payload)
      values (b_id, auth.uid(), 'office_time', jsonb_build_object('from', b.starts_at, 'to', t));
    perform public.notify(b.client_id, format('%s set a new arrival time for your visit: %s.', co, public.pacific_stamp(t)), '/orders/' || b_id);
    if h is distinct from b.hours then
      perform public.notify(new_pro, format('%s: the visit with %s on %s will take about %s.', co, public.public_name(b.client_id), public.pacific_stamp(t), public.visit_hours_words(h)), '/orders/' || b_id);
    end if;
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

-- 4. Bills ------------------------------------------------------------------------------------------------------------------------

-- (last text: 0103) A bill is written once the work has started. Before that a pro could write one for any request and read in it the
-- client's full name, which the site shows them only after they confirm the visit.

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
  -- (0109) The client is closing the account in another tab at this very moment: the closing waits for this bill and finds it unpaid, or the bill waits for the
  -- closing, and the office reads that nothing went out (invoice_after). Neither saw the other: a bill stood unpaid, sent to somebody who is gone.
  if new.status in ('sent', 'paid') and (tg_op = 'INSERT' or old.status = 'draft') then
    perform public.hold_accounts(array[(select k.client_id from public.bookings k where k.id = new.booking_id)]);
  end if;
  -- One invoice of a job at a time: two invoices sent at once cannot both pass the $1,000 check below.
  select * into b from public.bookings where id = new.booking_id for update;
  -- The writer may still bill the job as it is now (its row is locked here): a technician taken off the job while their
  -- save or send waited for this lock does not bill the job of the one who has it now (the access rule above read the
  -- job before the change). The client's "I've paid" and the reminders (no one signed in) are the database's own steps.
  if auth.uid() is not null and coalesce(current_setting('nf.client_paid', true), '') <> '1'
     and coalesce(current_setting('nf.reminding', true), '') <> '1'
     and not (b.pro_id is not distinct from auth.uid() and (b.company_id is null or public.is_company_member(b.company_id))) -- (0109: not who left the team)
     and not (b.company_id is not null and public.is_company_staff(b.company_id)) then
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
  if new.status <> 'void' and b.status not in ('in_progress', 'done') and (tg_op = 'INSERT' or (old.status = 'draft' and new.status in ('sent', 'paid'))) then
    raise exception 'bill: the work has not started';
  end if;
  -- The license of the side that bills: a company job, the company's (or the technician's own); a pro's own job, the
  -- pro's own license only (job_licensed above).
  -- (0109) and the one the work was begun under: what was agreed and done under a license is owed, also when it has ended since
  works := public.job_licensed(b.pro_id, b) or b.work_license is not null;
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
    -- (0109: the one its work was begun under, when it was begun under one)
    new.cslb_no := coalesce(b.work_license, case when public.job_licensed(new.pro_id, b) then public.job_license_no(new.pro_id, b) end);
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

-- Nothing to pay is not a debt: an old bill of $0 does not hold an account open. And a report that is still open keeps what it is about, the
-- words and the photos, until the team has decided: whoever was reported could close the account, and nobody would know any more for what.
-- With the decision they go (close_reports, 0112; close_chat_report, 0111). A decision made in the very moment of the closing waits for it, or
-- the closing for the decision (hold_accounts): each of them found the other one not done yet, and the words stayed for good.
create or replace function public.hold_accounts(who uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare x uuid;
begin
  -- (always in the same order: two decisions about the same two people do not wait for each other)
  for x in select distinct u from unnest(who) u where u is not null order by u loop
    perform pg_advisory_xact_lock(hashtextextended('nf_account:' || x, 0));
  end loop;
end;
$$;
revoke all on function public.hold_accounts(uuid[]) from public, anon, authenticated;

create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public, auth as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not signed in'; end if;
  perform public.hold_accounts(array[uid]);
  if exists (select 1 from public.pros where id = uid) or exists (select 1 from public.company_members where profile_id = uid)
     or exists (select 1 from public.companies where owner_id = uid) or exists (select 1 from public.profiles where id = uid and role in ('admin', 'pro', 'company')) then
    raise exception 'account: pro or company';
  end if;
  if exists (select 1 from public.bookings where client_id = uid and status not in ('done', 'cancelled')) then raise exception 'account: open orders'; end if;
  if exists (select 1 from public.invoices where client_id = uid and status = 'sent' and client_paid_at is null and total > 0) then raise exception 'account: unpaid bills'; end if;

  -- the visits that are changed below, before anything else is held: whoever takes a technician off a team holds a visit first and a quote after it
  perform 1 from public.bookings where client_id = uid and (photos <> '{}' or public.phone_line(notes) is not null) order by id for update;

  -- what only this person needs: removed
  delete from public.pro_saves where user_id = uid;
  delete from public.pro_lists where user_id = uid;
  delete from public.home_reminders where user_id = uid;
  delete from public.notifications where user_id = uid;
  delete from public.saved_searches where user_id = uid;
  delete from public.neighbor_recs where user_id = uid;
  delete from public.neighbor_asks where user_id = uid;
  delete from public.neighbor_settings where user_id = uid;
  delete from public.day_counts where user_id = uid;
  delete from public.neighbor_blocks where user_id = uid or blocked_id = uid;
  delete from public.user_blocks where user_id = uid or blocked_id = uid;
  delete from public.answer_votes where user_id = uid;
  delete from public.post_likes where user_id = uid;
  delete from public.review_helpful where user_id = uid;
  delete from public.trade_requests where user_id = uid;
  delete from public.work_requests where client_id = uid;
  delete from public.client_projects where client_id = uid;
  -- offers nobody can answer any more: they stood on the pro's side as "waiting for the client"
  perform 1 from public.quotes where client_id = uid and status = 'sent' order by id for update; -- (several are always held in this order)
  update public.quotes set status = 'closed', decided_at = now(), closed_why = 'account' where client_id = uid and status = 'sent';
  delete from public.handoffs where client_id = uid and status = 'asked';
  -- the copies kept for reports and removed records
  update public.removed_things set body = '', photos = '{}', objection = null where author_id = uid;
  update public.user_reports set copy = null, photos = '{}' where target_id = uid and status <> 'open';
  update public.user_reports set body = '' where reporter_id = uid and status <> 'open';
  -- what pros wrote about this client for themselves (notes, how the client was to work with)
  delete from public.pro_client_notes where client_id = uid;
  delete from public.client_ratings where client_id = uid;
  -- the full address of each job (the client's own copy; a pro keeps what the job showed them)
  delete from public.booking_address a using public.bookings b where b.id = a.booking_id and b.client_id = uid;
  -- the request photos and question photos (the files themselves are removed by the site before this call)
  update public.bookings set photos = '{}' where client_id = uid and photos <> '{}';
  -- the phone given with a visit (the last line of its request, 0102)
  update public.bookings set notes = public.without_phone(notes) where client_id = uid and public.phone_line(notes) is not null;
  update public.questions set photos = '{}' where user_id = uid and photos <> '{}';

  -- words this person wrote for others stay, under "Former client" (honest reviews are never removed)
  update public.reviews set author_name = 'Former client' where client_id = uid;
  update public.outside_reviews set author_name = 'Former client' where client_id = uid;
  update public.questions set author_name = 'Former client' where user_id = uid;
  update public.post_comments set author_name = 'Former client', author_slug = null where user_id = uid;
  update public.profiles set full_name = 'Former client', phone = null, email_notify = false, quiet_from = null, quiet_to = null, notes_off = '{}' where id = uid;

  -- sign-in: no email or phone left, blocked for good, every session ended
  update auth.users set email = 'deleted-' || uid::text || '@deleted.novafides.invalid', phone = null, email_change = '', phone_change = '',
         raw_user_meta_data = '{}'::jsonb, banned_until = '2999-01-01 00:00:00+00' where id = uid;
  delete from auth.identities where user_id = uid;
  delete from auth.one_time_tokens where user_id = uid;
  delete from auth.refresh_tokens where user_id = uid::text;
  delete from auth.sessions where user_id = uid;
end;
$$;

-- 5. Smaller ones -----------------------------------------------------------------------------------------------------------------

-- (last text: 0105) The company is held too while the visit is written: stopped at this very moment, it either gets no visit any more,
-- or its visits are closed with this one among them (refuse_check).
-- What the price of the pro is for stays on the job as well: true, the whole job (a work photo's price, a job of their own list, a job
-- the list prices as one); false, an hour or one piece; null, nobody's price, or a job from before this column. The pages had to ask the
-- photo, and it may say something else by then. And beside a price for an hour or a piece, the smallest job of the pro as it was then:
-- the client asked for the job under those terms (null: none was set, or a quote was accepted). `price_by`: the pro whose own price it is.
-- The office of a company may send another technician, who has prices of their own: the number the client was shown stays, and nobody calls
-- it the price of the new one.
alter table public.bookings add column if not exists price_whole boolean;
alter table public.bookings add column if not exists least_job numeric(10,2);
alter table public.bookings add column if not exists price_by uuid;

create or replace function public.booking_before_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare co uuid; est numeric; own numeric; least_job int; piece boolean := false; own_set numeric; told text;
begin
  -- (0109) The client is closing the account in another tab at this very moment: this request waits and is refused, or the closing waits and finds an open order.
  perform public.hold_accounts(array[new.client_id]);
  if public.account_closed(new.client_id) then raise exception 'account closed: this client closed the account'; end if;
  -- Only an office proposes another technician (office_assign); a new request never carries one.
  new.swap_proposed_pro := null;
  -- The visit fee and the extra for an urgent visit are the pro's own, read below, whatever the request carries (0102).
  new.trip_fee := null; new.urgent_fee := null; new.price_whole := null; new.least_job := null; new.price_by := null; new.work_license := null;
  -- Only accept_quote links a new booking to a quote (the client accepts it there, with its checks): a request
  -- cannot borrow an old, expired or still open quote to set its own price.
  if new.quote_id is not null and new.quote_id::text is distinct from current_setting('nf.accepting_quote', true) then
    new.quote_id := null;
  end if;
  -- A job of the pro's own list (0105): by its name, as the pro wrote it there; the name stays on the visit when the pro
  -- changes the list later. A name that is not in the list of this pro, or a job that waits for a license check, is dropped.
  if new.own_job is not null then
    select c.name, c.price into new.own_job, own_set from public.pro_custom_services c
     where c.pro_id = new.pro_id and new.service_id is null and not c.needs_approval and lower(btrim(c.name)) = lower(btrim(new.own_job))
     order by c.id limit 1;
  end if;
  -- What this pro's work photo said when the job was asked: it still counts if the pro edits or deletes the photo.
  if new.pro_id is not null and exists (select 1 from public.pro_photos ph where ph.id = new.ref_photo_id and ph.pro_id = new.pro_id) then
    new.ref_photo_permit := public.photo_needs_permit(new.ref_photo_id);
    new.ref_photo_license := public.photo_needs_license(new.ref_photo_id);
  else
    new.ref_photo_permit := null; new.ref_photo_license := null;
  end if;
  if new.pro_id is not null then
    -- The pro's team as it is now: the row is held (for share) until the job is written, so a move to another team
    -- (accept_invite holds the row from its start) finishes first and the job goes to the new team, or the move waits
    -- for the job and then gives it back to the old team's office with the pro's other open jobs.
    select company_id, min_job into co, least_job from public.pros where id = new.pro_id and status in ('verified', 'pending') for share;
    if not found then raise exception 'this pro is not available'; end if;
    -- What the booking page named: the visit fee (null: not set, 0: none) and, for a visit of today while the pro is online
    -- for urgent calls, the extra for it. They stay on the job when the pro changes them later. A quote has its own total.
    if new.quote_id is null then
      select p.trip_fee, case when p.accepting and p.urgent_ok and p.online_until > now() and p.urgent_fee > 0
               and (new.starts_at at time zone 'America/Los_Angeles')::date = (now() at time zone 'America/Los_Angeles')::date then p.urgent_fee end
        into new.trip_fee, new.urgent_fee from public.pros p where p.id = new.pro_id;
    end if;
    -- The office sees the job only when NovaFides checked the company.
    select c.id into new.company_id from public.companies c where c.id = co and c.status = 'verified' for share;
    -- (0109) The company the page has named to the client goes along with the request (app/book/actions.ts): the pro joined one, or left it, in the moment since
    -- the site looked. Its office would read a visit whose client was told of no office: nothing is written, and the form says it.
    told := nullif(current_setting('request.headers', true), '')::json ->> 'x-nf-office';
    if told is not null and new.quote_id is null and told <> coalesce(new.company_id::text, 'none') then
      raise exception 'office changed: %', coalesce((select k.name from public.companies k where k.id = new.company_id), '');
    end if;
    -- The price of the job: the total of the quote the client is accepting now; else the pro's own price (on their photo
    -- of this same job, else in their list), not less than their smallest job. It is read here, once, whatever number the
    -- request carries: the pro may have set or changed the price since the page was opened. Without one the usual price of
    -- the area, never less, only serves the license rule: price_usual then keeps the pages from showing it (0090).
    own := (select nullif(ph.price, 0) from public.pro_photos ph where ph.id = new.ref_photo_id and ph.pro_id = new.pro_id and ph.service_id = new.service_id);
    if own is null then
      select nullif(ps.price, 0), sv.unit not in ('job', 'visit') into own, piece
        from public.pro_services ps join public.services sv on sv.id = ps.service_id
       where ps.pro_id = new.pro_id and ps.service_id = new.service_id and ps.active;
    end if;
    own := coalesce(own, own_set);
    if new.quote_id is not null and exists (select 1 from public.quotes q where q.id = new.quote_id
         and q.client_id = new.client_id and q.pro_id = new.pro_id and q.total = new.price_estimate) then
      est := new.price_estimate; new.price_usual := false; new.price_whole := true;
    elsif own is not null then
      -- A price for an hour or for one piece stays what the pro set ("$80 per hour"): the smallest job is the least the whole
      -- job costs, it does not turn one hour into $300 (0102). The license rule below goes on counting the greater of the two.
      est := greatest(own, coalesce(least_job, 0)); new.price_estimate := case when piece then own else est end; new.price_usual := false; new.price_whole := not coalesce(piece, false); new.price_by := new.pro_id;
    elsif new.own_job is not null then
      -- the pro set no price for this job of their own: there is no number to show, and the catalog has no usual one
      est := coalesce(least_job, 0); new.price_estimate := null; new.price_usual := false;
    else
      est := greatest(coalesce(new.price_estimate, 0), public.booking_price_floor(new.pro_id, new.service_id, new.ref_photo_id));
      if est > coalesce(new.price_estimate, 0) then new.price_estimate := est; end if;
      new.price_usual := new.quote_id is null and new.service_id is not null;
    end if;
    if new.quote_id is null and least_job > 0 then new.least_job := least_job; end if;
    if not public.pro_works_licensed(new.pro_id)
       and (public.job_needs_license(new.pro_id, new.service_id, case when new.quote_id is null then greatest(est, coalesce(least_job, 0)) else est end, new.ref_photo_id)
            or public.photo_needs_license(new.ref_photo_id)
            or public.permit_name(new.own_job)) then
      raise exception 'license needed: this job needs a CSLB license ($1,000 or more, or a permit)';
    end if;
  else
    perform 1 from public.companies where id = new.company_id and status = 'verified' for share;
    if not found then raise exception 'this company is not available'; end if;
    -- A company job: the usual price of the service at least (the booking page shows it), checked again when the
    -- office gives the job to a technician.
    est := public.booking_price_floor(null, new.service_id, null);
    if est > coalesce(new.price_estimate, 0) then new.price_estimate := est; end if;
    new.price_usual := new.quote_id is null and new.service_id is not null; -- nobody of the company named a price yet
  end if;
  return new;
end;
$function$;

-- (last text: 0067) The same at every later step: a license that runs out after the request. A price for an hour or a piece, and a
-- request that names no job, were confirmed and started although the pro takes no job under $1,000 and has no license any more.

create or replace function public.booking_job_needs_license(p_pro uuid, b public.bookings, p_skip uuid default null) returns boolean
language sql stable security definer set search_path = public as $$
  select public.booking_permit_job(b)
      or public.job_needs_license(p_pro, b.service_id, b.price_estimate, null)
      or (b.quote_id is null and coalesce(b.least_job, 0) >= 1000)
      or (coalesce(b.ref_photo_license, false)
          and not exists (select 1 from public.quotes q where q.id = b.quote_id and q.booking_id = b.id and q.client_id = b.client_id
                            and q.status in ('sent', 'accepted') and q.total = b.price_estimate))
      or coalesce((select sum(i.total) from public.invoices i
                   where i.booking_id = b.id and i.status <> 'void' and i.id is distinct from p_skip), 0) >= 1000;
$$;

-- (last text: 0086) A price of $0 is none here too.

create or replace function public.booking_price_floor(p_pro uuid, p_service text, p_photo uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select greatest(
    coalesce(
      (select nullif(ph.price, 0) from public.pro_photos ph where ph.id = p_photo and ph.pro_id = p_pro
         and ph.service_id = p_service and ph.price is not null),
      (select nullif(ps.price, 0) from public.pro_services ps where ps.pro_id = p_pro and ps.service_id = p_service and ps.active
         and ps.price is not null),
      public.round_price(coalesce((select (s.price_low + s.price_high) / 2 from public.services s where s.id = p_service), 0))),
    case when p_service is not null then coalesce((select pr.min_job from public.pros pr where pr.id = p_pro), 0) else 0 end);
$$;

-- (last text: 0091) My clients: the price of one hour is not what the client paid for the job, and neither is the price of the
-- technician who was on the visit before. A client one keeps a note about stays on the list when the visit was cancelled or waits for another
-- time: the note ("gate code 4411, two dogs") stood nowhere any more. By the short name then, as everywhere before a confirmed visit. And the clients of
-- a company one has left are not on it (part 9). `last_day` is a day that was (it said "last: today" for a visit of this evening, and "next visit" named the last of
-- all that are to come); `next_at`: the next one. The sum is what the bills of the finished jobs come to, and of a job without a bill the price of the quote the
-- client has accepted (a visit that was billed with $95 counted as the $180 of the price list, and one nobody had agreed on a price for as well).
drop function if exists public.pro_clients();
create or replace function public.pro_clients()
returns table (client_id uuid, name text, jobs int, done int, last_day date, total numeric, note text, conv uuid, next_at timestamptz)
language sql stable security definer set search_path = public as $$
  with had as (
    select b.client_id as cl, count(*)::int as n, (count(*) filter (where b.status = 'done'))::int as fin,
      (max(coalesce(b.starts_at, b.created_at)) filter (where b.status not in ('confirmed', 'on_the_way') or coalesce(b.starts_at, b.created_at) <= now()) at time zone 'America/Los_Angeles')::date as day,
      min(b.starts_at) filter (where b.status in ('confirmed', 'on_the_way') and b.starts_at > now()) as nxt,
      coalesce(sum(coalesce((select sum(i.total) from public.invoices i where i.booking_id = b.id and i.status in ('sent', 'paid')),
        case when b.quote_id is not null then b.price_estimate end)) filter (where b.status = 'done'), 0) as sum
    from public.bookings b
    where b.pro_id = auth.uid() and b.status in ('confirmed', 'on_the_way', 'in_progress', 'done') and public.open_to_tech(b.company_id, b.status)
    group by b.client_id),
  noted as (
    select t.client_id as cl from public.pro_client_notes t where t.pro_id = auth.uid() and btrim(t.note) <> ''
      and (exists (select 1 from public.bookings b where b.client_id = t.client_id and b.pro_id = auth.uid() and public.open_to_tech(b.company_id, b.status))
           or exists (select 1 from public.conversations c where c.client_id = t.client_id and c.pro_id = auth.uid() and c.peer_id is null)))
  select x.cl, coalesce(case when h.cl is not null then nullif(p.full_name, '') end, nullif(public.public_name(x.cl), 'NovaFides member'), 'Client'), coalesce(h.n, 0), coalesce(h.fin, 0), h.day, coalesce(h.sum, 0),
    coalesce((select t.note from public.pro_client_notes t where t.pro_id = auth.uid() and t.client_id = x.cl), ''),
    (select c.id from public.conversations c where c.pro_id = auth.uid() and c.client_id = x.cl and c.peer_id is null limit 1), h.nxt
  from (select cl from had union select cl from noted) x join public.profiles p on p.id = x.cl left join had h on h.cl = x.cl
  order by h.nxt nulls last, h.day desc nulls last, 2;
$$;
revoke all on function public.pro_clients() from public, anon;
grant execute on function public.pro_clients() to authenticated, service_role;

-- (last texts: 0101, 0102, 0094) A note to the administrator opens the list it is about, not only the page.

create or replace function public.admin_queue_note() returns trigger
language plpgsql security definer set search_path = public as $$
declare msg text := case tg_table_name when 'user_reports' then 'New report from a chat.' when 'pros' then 'A new pro is waiting for a check.' else 'A new company is waiting for a check.' end;
begin
  if tg_table_name = 'user_reports' then
    if new.what <> 'chat' then
      -- ten people report one record: one note is enough
      if exists (select 1 from public.user_reports r where r.what = new.what and r.thing_id = new.thing_id and r.status = 'open' and r.id <> new.id) then return null; end if;
      msg := case new.what when 'post' then 'New report: a post.' when 'comment' then 'New report: a comment.' when 'question' then 'New report: a question.' when 'answer' then 'New report: an answer.'
        when 'lounge' then 'New report: a Lounge post.' when 'reply' then 'New report: a Lounge reply.' when 'ask' then 'New report: a question to neighbors.' when 'rec' then 'New report: a neighbor''s recommendation.'
        else 'New report: a client''s project.' end;
    end if;
  end if;
  insert into public.notifications (user_id, body, link) select id, msg, '/admin' || case tg_table_name when 'pros' then '#pros' when 'companies' then '#companies' else '#reports' end from public.profiles where role = 'admin';
  return null;
end;
$$;

create or replace function public.problem_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare b public.bookings; by_client boolean; who text; other text;
begin
  if tg_op = 'INSERT' then
    -- before the insert: five already sent in a day means this sixth one is refused
    if (select count(*) from public.problems where reporter_id = new.reporter_id and created_at > now() - interval '1 day') >= 5 then
      raise exception 'problem limit: 5 per day';
    end if;
    -- the answers are not the reporter's to write
    new.resolution := null; new.resolved_at := null; new.answer := null; new.answered_by := null; new.answered_at := null;
    select * into b from public.bookings where id = new.booking_id;
    by_client := new.reporter_id = b.client_id;
    -- the one who reports, as the other side knows them: the client by name, an office by the company's name, a pro by theirs
    who := case when by_client or new.reporter_id = b.pro_id then public.public_name(new.reporter_id)
                else coalesce((select name from public.companies where id = b.company_id), public.public_name(new.reporter_id)) end;
    perform public.notify(p.id, 'New problem report on a job.', '/admin#problems') from public.profiles p where p.role = 'admin';
    -- the other side hears about a report on the job, but not about one on their behavior (only the team sees that)
    if new.kind <> 'behavior' then
      if by_client then
        if b.pro_id is not null then perform public.notify(b.pro_id, format('%s reported a problem on your job. You have 48 hours to answer on the order.', who), '/orders/' || new.booking_id || '#problem-' || new.id); end if;
      else
        perform public.notify(b.client_id, format('%s reported a problem on your order. You have 48 hours to answer there.', who), '/orders/' || new.booking_id || '#problem-' || new.id);
        -- the office reported: its technician knows about it
        if b.pro_id is distinct from new.reporter_id and b.pro_id is not null then
          perform public.notify(b.pro_id, format('%s reported a problem on your job with %s. The NovaFides team will help.', who, public.public_name(b.client_id)), '/orders/' || new.booking_id || '#problem-' || new.id);
        end if;
      end if;
      -- the company answers for its job: the office hears about a report of the client, and of its own technician
      if b.company_id is not null then
        perform public.notify(m.profile_id, case when by_client then format('%s reported a problem on a job of your company. You have 48 hours to answer on the order.', who)
            else format('%s reported a problem on your company''s job with %s. The NovaFides team will help.', who, public.public_name(b.client_id)) end, '/orders/' || new.booking_id || '#problem-' || new.id)
          from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager') and m.profile_id <> new.reporter_id and m.profile_id is distinct from b.pro_id;
      end if;
    end if;
  elsif new.status = 'resolved' and old.status = 'open' then
    new.resolved_at := now();
    select * into b from public.bookings where id = new.booking_id;
    -- each side reads the job by the other's name: the client by the pro's (or the company's), the others by the client's
    who := public.public_name(b.client_id);
    other := coalesce((select name from public.companies where id = b.company_id), public.public_name(b.pro_id));
    perform public.notify(new.reporter_id, format('The NovaFides team answered your problem report about the job with %s.', case when new.reporter_id = b.client_id then other else who end), '/orders/' || new.booking_id || '#problem-' || new.id);
    -- the other side was told about the report, so it is told how it ended
    if new.kind <> 'behavior' then
      perform public.notify(x, format('The NovaFides team answered the problem report on your job with %s.', case when x = b.client_id then other else who end), '/orders/' || new.booking_id || '#problem-' || new.id)
        from (select unnest(array[b.client_id, b.pro_id]) as x
              union select m.profile_id from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager')) o
        where x is not null and x is distinct from new.reporter_id;
    end if;
  end if;
  return new;
end;
$$;

-- The very same report about a visit from two tabs at the same moment, or pressed once more while the first press is still on its way: the site
-- looks for the first one before it writes, both looked before either stood there, and the administrator and the other side heard twice. The
-- second one waits now, and is not written.
create or replace function public.problem_twice() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.reporter_id is distinct from auth.uid() then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('nf_problem:' || new.booking_id || ':' || new.reporter_id, 0));
  if exists (select 1 from public.problems p where p.booking_id = new.booking_id and p.reporter_id = new.reporter_id and p.kind = new.kind and p.body = new.body and p.status = 'open') then return null; end if;
  return new;
end;
$$;
revoke all on function public.problem_twice() from public, anon, authenticated;
-- (its name puts it before problems_after_insert, which tells everybody and, whatever its name says, runs before the insert)
drop trigger if exists problems_twice on public.problems;
drop trigger if exists b_twice on public.problems;
create trigger b_twice before insert on public.problems for each row execute function public.problem_twice();

-- The same for a question, a Lounge post and a question to the neighbors: the same words of one person within a day are one record. The site
-- looks for the first one before it writes and leads to it; sent from two tabs at one moment, neither saw the other. The second one waits here
-- and is refused, and the site then finds the first. (After the triggers that fill in the row: their names put them before.)
-- A post and a comment are one only within a minute: pressed again while the first press was still on its way. Later the same words are meant.
create or replace function public.said_twice() returns trigger
language plpgsql security definer set search_path = public as $$
declare there boolean; day_ago timestamptz := now() - interval '1 day'; minute_ago timestamptz := now() - interval '1 minute';
begin
  if tg_table_name = 'questions' then
    perform pg_advisory_xact_lock(hashtextextended('nf_said:q:' || new.user_id, 0));
    select exists (select 1 from public.questions r where r.user_id = new.user_id and r.created_at > day_ago and r.hidden_at is null and r.title = new.title and r.body = new.body
      and r.trade is not distinct from new.trade and r.city is not distinct from new.city and r.photos = new.photos) into there;
  elsif tg_table_name = 'lounge_posts' then
    perform pg_advisory_xact_lock(hashtextextended('nf_said:l:' || new.pro_id, 0));
    select exists (select 1 from public.lounge_posts r where r.pro_id = new.pro_id and r.created_at > day_ago and r.hidden_at is null and r.kind = new.kind and r.body = new.body
      and r.trade is not distinct from new.trade and r.city is not distinct from new.city and r.need_on is not distinct from new.need_on and r.photos = new.photos) into there;
  elsif tg_table_name = 'posts' then
    perform pg_advisory_xact_lock(hashtextextended('nf_said:p:' || new.pro_id, 0));
    select exists (select 1 from public.posts r where r.pro_id = new.pro_id and r.created_at > minute_ago and r.body = new.body and r.tag = new.tag and r.audience = new.audience and r.photos = new.photos) into there;
  elsif tg_table_name = 'post_comments' then
    perform pg_advisory_xact_lock(hashtextextended('nf_said:c:' || new.user_id, 0));
    select exists (select 1 from public.post_comments r where r.user_id = new.user_id and r.post_id = new.post_id and r.created_at > minute_ago and r.body = new.body) into there;
  elsif tg_table_name = 'client_projects' then -- (its photos have names of their own: the same ones are the same send)
    perform pg_advisory_xact_lock(hashtextextended('nf_said:j:' || new.client_id, 0));
    select exists (select 1 from public.client_projects r where r.client_id = new.client_id and r.pro_id = new.pro_id and r.created_at > day_ago and r.status <> 'declined' and r.hidden_at is null
      and r.body = new.body and r.photos = new.photos) into there;
  elsif tg_table_name = 'home_reminders' then -- (one that was ticked off may be set again)
    perform pg_advisory_xact_lock(hashtextextended('nf_said:r:' || new.user_id, 0));
    select exists (select 1 from public.home_reminders r where r.user_id = new.user_id and r.created_at > day_ago and r.done_at is null and r.title = new.title and r.due = new.due
      and r.booking_id is not distinct from new.booking_id) into there;
  else
    perform pg_advisory_xact_lock(hashtextextended('nf_said:n:' || new.user_id, 0));
    select exists (select 1 from public.neighbor_asks r where r.user_id = new.user_id and r.created_at > day_ago and r.hidden_at is null and r.found_at is null
      and r.trade is not distinct from new.trade and r.body = new.body and r.city = new.city) into there;
  end if;
  if there then raise exception 'twice: these words stand here already'; end if;
  return new;
end;
$$;
revoke all on function public.said_twice() from public, anon, authenticated;
drop trigger if exists questions_twice on public.questions;
create trigger questions_twice before insert on public.questions for each row execute function public.said_twice();
drop trigger if exists lounge_posts_twice on public.lounge_posts;
create trigger lounge_posts_twice before insert on public.lounge_posts for each row execute function public.said_twice();
drop trigger if exists neighbor_ask_twice on public.neighbor_asks;
create trigger neighbor_ask_twice before insert on public.neighbor_asks for each row execute function public.said_twice();
drop trigger if exists posts_twice on public.posts;
create trigger posts_twice before insert on public.posts for each row execute function public.said_twice();
-- And one send of the form is one post, however often its button was pressed while no answer came and whatever was changed in between: the form
-- gives every post a key (as a booking, a quote and a bill have one). The second press waits for the first one and is refused, whoever sees the post.
alter table public.posts add column if not exists submit_key uuid;
create unique index if not exists posts_submit_key on public.posts (pro_id, submit_key);
drop trigger if exists post_comments_twice on public.post_comments;
create trigger post_comments_twice before insert on public.post_comments for each row execute function public.said_twice();
drop trigger if exists b_twice on public.client_projects; -- (before the daily limit is counted: client_projects_before)
create trigger b_twice before insert on public.client_projects for each row execute function public.said_twice();
drop trigger if exists b_twice on public.home_reminders; -- (before the thirty open ones are counted: home_reminders_before)
create trigger b_twice before insert on public.home_reminders for each row execute function public.said_twice();
-- An installed part: two equal ones may be meant (two valves), so the form gives every part a key, as a post has one.
alter table public.job_parts add column if not exists submit_key uuid;
create unique index if not exists job_parts_submit_key on public.job_parts (pro_id, submit_key);

create or replace function public.ask_again(r uuid, words text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if char_length(btrim(coalesce(words, ''))) < 2 then raise exception 'thing: say why'; end if;
  update public.removed_things set objection = left(btrim(ask_again.words), 500), objected_at = now()
   where id = r and author_id = auth.uid() and objection is null and decision is null;
  if not found then raise exception 'thing: asked already'; end if;
  insert into public.notifications (user_id, body, link) select id, 'An author asks you to look again at a removed record.', '/admin#again' from public.profiles where role = 'admin';
end;
$$;

-- (last text: 0094) A report that comes while the administrator removes the same record waits for the end of that step: it was closed with
-- the others, and its writer was told a decision about words nobody had read. Then the record is gone, and the page says so.

create or replace function public.report_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare t record;
begin
  new.status := 'open'; new.resolution := null;
  if new.what = 'chat' then
    new.copy := null; new.photos := '{}'; new.link := null;
    -- (the very same report from two tabs at one moment is one, as with a report about a visit; and nobody has more than five open by a race)
    perform pg_advisory_xact_lock(hashtextextended('nf_chat_report:' || new.reporter_id, 0));
    if exists (select 1 from public.user_reports r where r.reporter_id = new.reporter_id and r.status = 'open' and r.what = 'chat'
               and r.conversation_id is not distinct from new.conversation_id and r.kind = new.kind and r.body = new.body) then return null; end if;
    if (select count(*) from public.user_reports r where r.reporter_id = new.reporter_id and r.status = 'open' and r.what = 'chat') >= 5 then raise exception 'report limit: 5 open'; end if;
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('nf_thing:' || new.what || ':' || new.thing_id, 0)); -- (remove_thing and keep_thing hold it too, 0112)
  select * into t from public.thing(new.what, new.thing_id);
  if t.author is null or t.hidden then raise exception 'report: not found'; end if;
  if t.author = new.reporter_id then raise exception 'report: your own'; end if;
  if (select count(*) from public.user_reports r where r.reporter_id = new.reporter_id and r.what <> 'chat' and r.created_at > now() - interval '1 day') >= 10 then raise exception 'report limit: 10 per day'; end if;
  new.conversation_id := null; new.target_id := t.author; new.copy := t.body; new.photos := coalesce(t.photos, '{}'); new.link := t.link;
  return new;
end;
$$;

create or replace function public.office_waiting_chats(cid uuid) returns table (conversation_id uuid, client_id uuid, client_name text, since timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, c.client_id, case when public.shares_booking(c.client_id) then nullif(trim(p.full_name), '') else nullif(public.public_name(c.client_id), 'NovaFides member') end, t.at
    from public.conversations c
    cross join lateral (
      select max(m.created_at) as at from public.messages m
       where m.conversation_id = c.id and m.sender_id = c.client_id and not coalesce(m.auto, false)
    ) t
    left join public.profiles p on p.id = c.client_id
   where public.is_company_staff(cid) and c.company_id = cid and c.peer_id is null and t.at is not null and not public.account_closed(c.client_id)
     -- somebody of the office blocked this client: nobody can answer, so nobody waits (as in pro_waiting_chats)
     and not exists (select 1 from public.user_blocks ub join public.company_members om on om.profile_id = ub.user_id and om.company_id = cid and om.role in ('owner', 'manager') where ub.blocked_id = c.client_id)
     and t.at > coalesce((select max(m.created_at) from public.messages m
                           where m.conversation_id = c.id and m.sender_id is distinct from c.client_id and not coalesce(m.auto, false)), '-infinity')
     and t.at > coalesce((select max(q.created_at) from public.quotes q where q.conversation_id = c.id), '-infinity')
   order by t.at;
$$;

-- (last text: 0102) `seen`: when the answer on the page was written ('' or null for none). The office and its technician may both answer: the
-- second one reads the first answer before writing over it.
drop function if exists public.answer_problem(uuid, text);

create or replace function public.answer_problem(p_id uuid, words text, seen text default null) returns void
language plpgsql security definer set search_path = public as $$
declare p public.problems; b public.bookings; t text := btrim(coalesce(words, '')); mine boolean; who text;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into p from public.problems where id = p_id for update;
  if p.id is null or p.kind = 'behavior' then raise exception 'not allowed'; end if;
  select * into b from public.bookings where id = p.booking_id;
  mine := case when p.reporter_id = b.client_id then (b.pro_id = auth.uid() and public.open_to_tech(b.company_id, b.status)) or (b.company_id is not null and public.is_company_staff(b.company_id))
               else b.client_id = auth.uid() end;
  if not coalesce(mine, false) then raise exception 'not allowed'; end if;
  -- these very words of this person stand there already (no answer came to the first press)
  if p.answered_by = auth.uid() and p.answer = left(t, 2000) then return; end if;
  if p.status <> 'open' then raise exception 'report closed: the team has answered it'; end if;
  if char_length(t) < 5 then raise exception 'answer: too short'; end if;
  if p.answered_at is distinct from nullif(seen, '')::timestamptz then raise exception 'answer changed: another answer stands there now'; end if;
  update public.problems set answer = left(t, 2000), answered_by = auth.uid(), answered_at = now() where id = p_id;
  if p.answered_at is null then
    -- each side reads the other as in the note about the report itself: the client by name, an office by the company's name, a pro by theirs
    who := case when b.client_id = auth.uid() or b.pro_id = auth.uid() then public.public_name(auth.uid())
                else coalesce((select name from public.companies where id = b.company_id), public.public_name(auth.uid())) end;
    perform public.notify(x.id, format('%s answered the problem report of %s.', who, public.public_name(p.reporter_id)), '/admin#problems') from public.profiles x where x.role = 'admin';
    perform public.notify(p.reporter_id, case when b.starts_at is null then format('%s answered your problem report.', who)
      else format('%s answered your problem report about the visit for %s.', who, public.pacific_stamp(b.starts_at)) end, '/orders/' || p.booking_id || '#problem-' || p.id);
  end if;
end;
$$;

revoke all on function public.answer_problem(uuid, text, text) from public, anon;
grant execute on function public.answer_problem(uuid, text, text) to authenticated, service_role;

-- (last text: 0097) `read_from`: the address the calendar was read from. A slow answer of a calendar the pro has changed or turned off
-- since is thrown away (-1): before, the busy times of the old calendar came back.
drop function if exists public.replace_pro_busy(jsonb);

create or replace function public.replace_pro_busy(blocks jsonb, read_from text default null) returns integer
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
  perform 1 from public.pro_private where pro_id = me for update;
  if read_from is not null and read_from is distinct from (select v.busy_ics_url from public.pro_private v where v.pro_id = me) then return -1; end if;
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

revoke all on function public.replace_pro_busy(jsonb, text) from public, anon;
grant execute on function public.replace_pro_busy(jsonb, text) to authenticated, service_role;

-- "Turn off": the address and the times read from it go in one step. In two, the times of another calendar connected in between were lost.
create or replace function public.busy_off() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  perform 1 from public.pro_private where pro_id = auth.uid() for update;
  update public.pro_private set busy_ics_url = null, busy_sync_error = null, busy_synced_at = null, busy_tried_at = null where pro_id = auth.uid();
  delete from public.pro_busy where pro_id = auth.uid() and invite_id is null; -- (jobs promised to colleagues stay)
end;
$$;
revoke all on function public.busy_off() from public, anon;
grant execute on function public.busy_off() to authenticated, service_role;

-- (last text: 0103) Several photos sent together make one note. The next photo is quiet only for somebody who still has an unread note
-- of this chat from the last minute: one who opened the chat after the first photo hears of the others.
create or replace function public.chat_note(uid uuid, c_id uuid, txt text, more boolean) returns void
language sql security definer set search_path = public as $$
  select public.notify(uid, txt, '/messages/' || c_id)
   where not (more and exists (select 1 from public.notifications n where n.user_id = uid and n.link = '/messages/' || c_id and n.read_at is null
                                 and n.created_at > now() - interval '1 minute'));
$$;
revoke all on function public.chat_note(uuid, uuid, text, boolean) from public, anon, authenticated;

create or replace function public.message_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare c public.conversations; who text; more boolean;
begin
  select * into c from public.conversations where id = new.conversation_id;
  update public.conversations set last_message_at = new.created_at,
    -- the pro answered: from now on it is a normal chat
    quiet = case when c.quiet and new.sender_id = c.pro_id then false else quiet end
  where id = c.id;
  if current_setting('nf.no_chat_note', true) = 'on' and new.sender_id = c.client_id then return new; end if; -- (0109: a job passed on, answer_handoff says it)
  -- Several photos are sent as several messages: one note is enough (0103).
  more := btrim(coalesce(new.body, '')) = '' and exists (select 1 from public.messages m where m.conversation_id = c.id and m.sender_id = new.sender_id
    and m.id < new.id and m.created_at > new.created_at - interval '1 minute' and not coalesce(m.auto, false));
  who := public.public_name(new.sender_id);
  if c.peer_id is not null then
    perform public.chat_note(case when new.sender_id = c.client_id then c.peer_id else c.client_id end, c.id, format('New message from %s.', public.neighbor_name(new.sender_id)), more);
  elsif new.sender_id = c.client_id then
    -- quiet chat while the pro is not taking jobs: no notification
    if c.pro_id is not null and not (c.quiet and not public.pro_accepting(c.pro_id)) then
      perform public.chat_note(c.pro_id, c.id, format('New message from %s.', who), more);
    end if;
    if c.company_id is not null then
      perform public.chat_note(m.profile_id, c.id, format('New message from %s.', who), more)
        from public.company_members m where m.company_id = c.company_id and m.role in ('owner', 'manager');
    end if;
  else
    -- the client reads who wrote: the pro, or the company (whoever of its office it was)
    perform public.chat_note(c.client_id, c.id, format('New message from %s.', coalesce((select k.name from public.companies k where k.id = c.company_id), who)), more);
  end if;
  return new;
end;
$$;

-- (last texts: 0102) "… left the team" opens the Team page (0107): it goes by email like the other notes of the office, and only to
-- somebody who still runs the company. And a closed account gets no notes: nobody is there to read them, and they named other people.

create or replace function public.note_emailable(link text, body text) returns boolean
language sql immutable set search_path = public as $$
  select coalesce(link like '/messages/%' or link like '/orders/%' or link like '/invoice/%' or link like '/friends/job/%' or link like '/client/%'
    or link in ('/admin', '/business', '/business#reviews', '/business#jobs', '/business#team', '/business/board', '/business/team', '/pro', '/account/reviews', '/account/projects', '/my-home#reminders',
                '/account/profile#license', '/account/work#links', '/rules#limits')
    or link like '/admin#%'
    or (link = '/account' and public.note_kind(link, body) is null)
    or link like '/friends?tab=friends%' or public.note_kind(link, body) = 'newpros' or body = 'New booking request.', false);
$$;

create or replace function public.note_reader_ok(nt public.notifications) returns boolean
language sql stable security definer set search_path = public as $$
  select case when nt.link ~ '^/messages/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then exists (
                select 1 from public.conversations c where c.id = substr(nt.link, 11)::uuid
                   and (c.client_id = nt.user_id or c.pro_id = nt.user_id or c.peer_id = nt.user_id
                        or (c.company_id is not null and exists (select 1 from public.company_members m
                              where m.company_id = c.company_id and m.profile_id = nt.user_id and m.role in ('owner', 'manager')))))
              -- an order: its client, the pro on it, the owner and managers of its company, the team
              when nt.link ~ '^/orders/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(#|$)' then
                exists (select 1 from public.profiles a where a.id = nt.user_id and a.role = 'admin')
                or not exists (select 1 from public.bookings b where b.id = substr(nt.link, 9, 36)::uuid)
                or exists (select 1 from public.bookings b where b.id = substr(nt.link, 9, 36)::uuid
                   and (b.client_id = nt.user_id or (b.pro_id = nt.user_id and public.open_to_tech(b.company_id, b.status, nt.user_id))
                        or exists (select 1 from public.company_members m where m.company_id = b.company_id and m.profile_id = nt.user_id and m.role in ('owner', 'manager'))))
              when nt.link in ('/business', '/business/board', '/business/team') or nt.link like '/business#%' then nt.company_id is not null and exists (
                select 1 from public.company_members m where m.profile_id = nt.user_id and m.company_id = nt.company_id
                   and m.role in ('owner', 'manager'))
              when nt.link ~ '^/invoice/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                   and (nt.body like '% says they paid invoice %' or nt.body ~ ' (sent|cancelled|marked) invoice [^ ]+ to ' or nt.body ~ ' issued invoice [^ ]+ \(') and nt.body not like 'New invoice %'
                   and nt.body not like 'Reminder: invoice %' then exists (
                select 1 from public.invoices i join public.bookings b on b.id = i.booking_id
                 where i.id = substr(nt.link, 10)::uuid
                   and ((b.pro_id = nt.user_id and (b.company_id is null or exists (select 1 from public.company_members t where t.company_id = b.company_id and t.profile_id = nt.user_id)))
                        or exists (select 1 from public.company_members m where m.company_id = b.company_id
                          and m.profile_id = nt.user_id and m.role in ('owner', 'manager'))))
              else true end;
$$;

create or replace function public.notifications_office() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.account_closed(new.user_id) then return null; end if;
  if new.company_id is null and (new.link in ('/business', '/business/board', '/business/team') or new.link like '/business#%') then
    new.company_id := (select m.company_id from public.company_members m
                        where m.profile_id = new.user_id and m.role in ('owner', 'manager'));
  end if;
  -- A note about a chat, an office or a client's "I've paid" that its person cannot open (note_reader_ok above) is not
  -- written at all: a manager taken off the team at this very moment gets neither the email nor the client's name in
  -- the bell (Codex Part 6 review 19).
  if not public.note_reader_ok(new) then return null; end if;
  if public.note_off(new.user_id, new.link, new.body) then return null; end if;
  return new;
end;
$$;

-- The pro's own jobs: one name once (a visit is booked by the name, 0105), and a job of the site's list that needs a permit is not
-- opened under the same words as an "own" one.
do $$ declare r record; begin
  for r in select id, name, row_number() over (partition by pro_id, lower(btrim(name)) order by id) as n from public.pro_custom_services loop
    if r.n > 1 then update public.pro_custom_services set name = left(btrim(r.name), 74) || ' (' || r.n || ')' where id = r.id; end if;
  end loop;
end $$;
create unique index if not exists pro_custom_services_one_name on public.pro_custom_services (pro_id, lower(btrim(name)));
create or replace function public.permit_name(n text) returns boolean
language sql stable set search_path = public as $$
  select exists (select 1 from public.services s where s.needs_permit and not s.is_custom and lower(btrim(s.name)) = lower(btrim(n)));
$$;
revoke all on function public.permit_name(text) from public, anon, authenticated;

create or replace function public.pro_custom_service_rules() returns trigger
language plpgsql security definer set search_path = public as $$
declare lic text; co uuid;
begin
  if (select count(*) from public.pro_custom_services where pro_id = new.pro_id and id is distinct from new.id) >= 60 then
    raise exception 'custom service limit: 60';
  end if;
  select license_no, company_id into lic, co from public.pros where id = new.pro_id;
  new.category := nullif(btrim(new.category), '');
  -- Without a license that counts: an own number or a company still being checked makes the job wait; nothing at all refuses it.
  if (coalesce(new.price, 0) >= 1000 or public.permit_name(new.name)) and public.pro_license_no(new.pro_id) is null then
    if coalesce(lic, '') = '' and co is null then raise exception 'license needed: jobs of $1,000 or more and jobs with a permit need a CSLB license'; end if;
    new.needs_approval := true;
  elsif not public.is_admin() then
    new.needs_approval := false;
  end if;
  return new;
end;
$$;

-- (last text: 0078) The same for a visit that is already there: its steps, its technician and its bill ask for the license.

create or replace function public.booking_permit_job(b public.bookings) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select s.needs_permit from public.services s where s.id = b.service_id), false)
      or coalesce(b.ref_photo_permit, false)
      or public.permit_name(b.own_job)
      or exists (select 1 from public.quotes q left join public.services s on s.id = q.service_id
                 where (coalesce(s.needs_permit, false) or coalesce(q.permit, false))
                   and (q.id = b.quote_id
                        or (q.booking_id = b.id and q.status = 'accepted')
                        -- a quote replaced after the client accepted it (a quote replaced before that was never agreed:
                        -- a heater quote sent by mistake and corrected does not make a faucet job a permit job, so the
                        -- office can still give it to a technician without a license, Codex review 8)
                        or (q.booking_id = b.id and q.status = 'replaced'
                            and exists (select 1 from public.booking_events e where e.booking_id = b.id
                                          and e.type = 'quote_accepted' and e.payload->>'quote' = q.id::text))));
$$;

-- Jobs saved before this rule wait for a license too. (Their own trigger would refuse the change where there is no number at all.)
alter table public.pro_custom_services disable trigger pro_custom_services_rules;
update public.pro_custom_services c set needs_approval = true
 where not c.needs_approval and (c.price >= 1000 or public.permit_name(c.name)) and public.pro_license_no(c.pro_id) is null;
alter table public.pro_custom_services enable trigger pro_custom_services_rules;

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
    update public.pro_custom_services set needs_approval = true where pro_id = who and (price >= 1000 or public.permit_name(name));
  end if;
  perform public.notify(who, format('Your CSLB license #%s is not active in the official list. Jobs of $1,000 or more and jobs with a permit are closed until you send an active number.', num), '/account/profile#license');
  insert into public.admin_log (admin_id, action, target, note) values (auth.uid(), 'License ended', left(nm, 200), num);
  return r;
end;
$$;

-- The working week in one step: two tabs saving at the same moment left a day with the hours of both.
create or replace function public.replace_week(days jsonb) returns void
language plpgsql security invoker set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if jsonb_typeof(days) is distinct from 'array' or jsonb_array_length(days) > 14 then raise exception 'hours: at most 14 rows'; end if;
  perform pg_advisory_xact_lock(hashtextextended('nf_week:' || auth.uid()::text, 0));
  delete from public.availability_rules where pro_id = auth.uid();
  insert into public.availability_rules (pro_id, weekday, start_time, end_time)
    select auth.uid(), (d->>'weekday')::int, (d->>'start_time')::time, (d->>'end_time')::time from jsonb_array_elements(days) d;
end;
$$;
revoke all on function public.replace_week(jsonb) from public, anon;
grant execute on function public.replace_week(jsonb) to authenticated, service_role;

-- (last text: 0082) `ids`: the notes that stood unread when the page began to read its content. A message written while the page was
-- being read keeps its note, and so do all of them when the page could not be shown (the page marks them after its content came).
drop function if exists public.mark_notes_read(text);

create or replace function public.mark_notes_read(p_link text default null, ids bigint[] default null) returns int
language sql security invoker set search_path = public as $$
  select pg_advisory_xact_lock(hashtextextended('nf_notes:' || auth.uid()::text, 0));
  with r as (update public.notifications set read_at = now()
              where user_id = auth.uid() and read_at is null
                and (p_link is null or link = p_link or left(link, length(p_link) + 1) = p_link || '#')
                and (ids is null or id = any (ids)) returning 1)
  select count(*)::int from r;
$$;

revoke all on function public.mark_notes_read(text, bigint[]) from public, anon;
grant execute on function public.mark_notes_read(text, bigint[]) to authenticated;

-- 7. What comes late, or twice ----------------------------------------------------------------------------------------------------

-- (last text: 0088) "Running late" says the technician and the time that stood on the page: a press that comes late on a weak line, or
-- from an old page, never tells the client about the visit of somebody else, or about the time of before.
drop function if exists public.job_running_late(uuid, int);
drop function if exists public.job_running_late(uuid, int, uuid, timestamptz);

create or replace function public.job_running_late(b_id uuid, minutes int, seen_pro uuid default null, seen_start timestamptz default null, seen_eta timestamptz default null) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare b public.bookings; eta timestamptz; who text;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or auth.uid() is null
     or not coalesce((b.pro_id = auth.uid() and public.open_to_tech(b.company_id, b.status)) or (b.company_id is not null and public.is_company_staff(b.company_id)), false) then
    raise exception 'not allowed';
  end if;
  if b.status not in ('confirmed', 'on_the_way') then raise exception 'step changed: the job is now %', b.status; end if;
  if minutes is null or minutes < 5 or minutes > 180 then raise exception 'bad arrival time'; end if;
  if seen_pro is not null and b.pro_id is distinct from seen_pro then raise exception 'technician changed: another technician is on this visit now'; end if;
  if seen_start is not null and b.starts_at is distinct from seen_start then raise exception 'time changed: another time stands there now'; end if;
  -- pressed once more because no answer came: this very note went out (its arrival time is the answer)
  if seen_eta is not null then
    select (e.payload->>'eta')::timestamptz into eta from public.booking_events e where e.booking_id = b_id and e.type = 'late' and e.actor_id = auth.uid() and e.created_at > now() - interval '10 minutes'
      and (e.payload->>'minutes')::int = minutes and (e.payload->>'seen')::timestamptz = seen_eta order by e.id desc limit 1;
    if eta is not null then return eta; end if;
  end if;
  -- The new arrival time is counted from the one the page showed: "On my way" may have gone out since, and the client would read a time nobody has seen.
  if seen_eta is not null and coalesce(b.eta_at, b.starts_at) is distinct from seen_eta then raise exception 'arrival changed: the client has another arrival time now'; end if;
  -- five per visit time: each note keeps the visit time it was sent for, so a visit moved to another time (by the
  -- client, the pro or a company office) starts counting again (Codex Part 7 review 2)
  if (select count(*) from public.booking_events e where e.booking_id = b_id and e.type = 'late'
        and (e.payload->>'for')::timestamptz is not distinct from b.starts_at) >= 5 then
    raise exception 'too many late notes: write to the client in the chat';
  end if;
  if exists (select 1 from public.booking_events e where e.booking_id = b_id and e.type = 'late' and e.created_at > now() - interval '10 minutes') then
    raise exception 'too soon: one late note in 10 minutes';
  end if;
  eta := greatest(coalesce(b.eta_at, b.starts_at, now()), now()) + make_interval(mins => minutes);
  update public.bookings set eta_at = eta where id = b_id;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'late', jsonb_build_object('minutes', minutes, 'eta', eta, 'for', b.starts_at, 'seen', seen_eta));
  who := case when b.pro_id is not null and auth.uid() = b.pro_id then public.public_name(b.pro_id)
              else coalesce((select name from public.companies where id = b.company_id), public.public_name(auth.uid())) end;
  perform public.notify(b.client_id, format('%s is running about %s min late: new arrival around %s.', who, minutes, public.pacific_stamp(eta)), '/orders/' || b_id);
  -- The office of a company visit hears it too: its technician's lateness is the office's business.
  if b.company_id is not null then
    perform public.notify(m.profile_id, case when eta <= b.starts_at then format('%s comes about %s min later than the client was told: around %s. The visit is at %s.',
        coalesce(public.public_name(b.pro_id), 'The technician'), minutes, public.pacific_stamp(eta), public.pacific_stamp(b.starts_at))
      else format('%s is running about %s min late for the visit at %s: new arrival around %s.',
        coalesce(public.public_name(b.pro_id), 'The technician'), minutes, public.pacific_stamp(coalesce(b.starts_at, eta)), public.pacific_stamp(eta)) end, '/business/board')
      from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from auth.uid();
  end if;
  return eta;
end;
$$;

revoke all on function public.job_running_late(uuid, int, uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.job_running_late(uuid, int, uuid, timestamptz, timestamptz) to authenticated, service_role;

-- A client's request to one pro (the estimate form, "Compare offers", "Call me back", the first message): the chat, the note that it is a
-- client's request, and the words with their photos, in one step. The site did it in four, and two sends of the same words at the same
-- moment (two tabs, a tap repeated on a weak line) both found nothing yet and both wrote. Now the second one waits and finds the first.
-- The same words to the same pro within a day are one request: only photos that are not in the chat yet are added. The sender's own
-- rights apply (security invoker), as when the site wrote the rows itself.
create or replace function public.send_request(p_pro uuid, words text, shots text[] default '{}', p_post uuid default null, p_photo uuid default null) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare me uuid := auth.uid(); c uuid; again boolean; rest text[];
  many constant text := E'\n👥 The client chose [0-9]+ pros to compare offers$'; -- the last line of a request to several: another number is not another request
begin
  if me is null then raise exception 'not signed in'; end if;
  if p_pro = me then raise exception 'own chat: this is your own page'; end if;
  perform pg_advisory_xact_lock(hashtextextended('nf_request:' || me || ':' || p_pro, 0));
  select x.id into c from public.conversations x where x.client_id = me and x.pro_id = p_pro and x.company_id is null and x.peer_id is null;
  again := exists (select 1 from public.messages m where m.conversation_id = c and m.sender_id = me and m.created_at >= now() - interval '1 day'
    and regexp_replace(m.body, many, '') = regexp_replace(words, many, ''));
  select coalesce(array_agg(u.url order by u.n), '{}') into rest from unnest(shots[1:6]) with ordinality u(url, n)
    where not exists (select 1 from public.messages m where m.conversation_id = c and m.sender_id = me and m.photo_url = u.url and m.created_at >= now() - interval '1 day');
  -- the note makes a chat between two pros a client's chat, with quotes (is_colleague_chat, 0093); a work or a post that is gone meanwhile
  -- does not stop the request, it goes without that link
  if not again then
    begin
      insert into public.work_requests (client_id, pro_id, post_id, photo_id, conversation_id) values (me, p_pro, p_post, p_photo, c);
    exception when foreign_key_violation then
      insert into public.work_requests (client_id, pro_id, conversation_id) values (me, p_pro, c);
    end;
  end if;
  if c is null then
    insert into public.conversations (client_id, pro_id) values (me, p_pro) on conflict do nothing returning id into c;
    if c is null then -- opened at the same moment by another button
      select x.id into c from public.conversations x where x.client_id = me and x.pro_id = p_pro and x.company_id is null and x.peer_id is null;
    end if;
  end if;
  if not again then insert into public.messages (conversation_id, sender_id, body) values (c, me, words); end if;
  if cardinality(rest) > 0 then
    insert into public.messages (conversation_id, sender_id, body, photo_url) select c, me, '', u.url from unnest(rest) with ordinality u(url, n) order by u.n;
  end if;
  return jsonb_build_object('conv', c, 'same', again and cardinality(rest) = 0);
end;
$$;
revoke all on function public.send_request(uuid, text, text[], uuid, uuid) from public, anon;
grant execute on function public.send_request(uuid, text, text[], uuid, uuid) to authenticated;

-- "Start work" without an agreed price: the sum said in person goes to the client as a quote for this visit, in the chat of the job.
-- `mine`: the keys of the sums this page has sent before without hearing an answer: the newer sum takes the place of one that did arrive.
-- Any other quote that stands (a sum of before that comes late, after the newer one; a quote sent from the chat meanwhile; one the client
-- has accepted) is not touched, and this one is refused. One past its "valid until" day stands no more: nobody can accept it.
-- The same send again after a lost answer finds its own quote; when the client has said no to it meanwhile, or the pro has taken it back,
-- that is the answer: the page must not go on as if the sum had just gone out.
-- `seen_start`, `seen_pro`: the visit as the page showed it. When it has moved, or somebody else goes there now, no sum goes out; one that had
-- gone before (its answer was lost) is told as sent.
drop function if exists public.send_agreed_sum(uuid, text, numeric, uuid, uuid[]);
create or replace function public.send_agreed_sum(b_id uuid, title text, total numeric, submit_key uuid, mine uuid[] default '{}', seen_start timestamptz default null, seen_pro uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare chat uuid; b public.bookings; job text := btrim(coalesce(send_agreed_sum.title, ''));
begin
  if submit_key is null then raise exception 'not allowed'; end if;
  perform public.hold_accounts(array(select x.client_id from public.bookings x where x.id = b_id and x.pro_id = auth.uid())); -- (first of all, as in send_quote)
  chat := public.open_job_chat(b_id); -- whose job it is, and whether its chat may open
  perform 1 from public.conversations c where c.id = chat for update; -- one quote at a time in a chat, as in send_quote
  perform 1 from public.pros p where p.id = auth.uid() for share; -- (a page that is being stopped, as there: before the job)
  perform 1 from public.companies k where k.id = (select p.company_id from public.pros p where p.id = auth.uid()) for share; -- (and that of the company)
  -- then the job and its quotes, in the order of every other step: a yes or a no the client gives at this moment comes before or after
  select * into b from public.bookings x where x.id = b_id for update;
  if b.status in ('done', 'cancelled') then raise exception 'this job is closed'; end if;
  if not exists (select 1 from public.quotes q where q.booking_id = b_id and q.submit_key = send_agreed_sum.submit_key) then
    if seen_start is not null and b.starts_at is distinct from seen_start then raise exception 'time changed: another time stands there now'; end if;
    if seen_pro is not null and b.pro_id is distinct from seen_pro then raise exception 'technician changed: another technician is on this visit now'; end if;
  end if;
  perform 1 from public.quotes q where q.booking_id = b_id order by q.id for update;
  if exists (select 1 from public.quotes q where q.booking_id = b_id and q.submit_key is distinct from send_agreed_sum.submit_key
             and (q.status = 'accepted' or q.status = 'sent' and coalesce(q.valid_until, 'infinity') >= (now() at time zone 'America/Los_Angeles')::date
                  and (q.submit_key is null or q.submit_key <> all (coalesce(mine, '{}'))))) then
    raise exception 'quote changed: another quote for this job stands now';
  end if;
  if exists (select 1 from public.quotes q where q.booking_id = b_id and q.submit_key = send_agreed_sum.submit_key and q.status not in ('sent', 'accepted')) then
    raise exception 'sum answered: this quote is not open any more';
  end if;
  perform public.send_quote(conv => chat, title => job, lines => jsonb_build_array(jsonb_build_object('kind', 'labor', 'label', job, 'amount', send_agreed_sum.total)),
    booking => b_id, submit_key => send_agreed_sum.submit_key);
  return chat;
end;
$$;
revoke all on function public.send_agreed_sum(uuid, text, numeric, uuid, uuid[], timestamptz, uuid) from public, anon;
grant execute on function public.send_agreed_sum(uuid, text, numeric, uuid, uuid[], timestamptz, uuid) to authenticated;

-- 9. What the eight checkers found (26 December 2026) -------------------------------------------------------------------------------------

-- A page NovaFides stopped: its pro went on sending quotes in the old chats, the client pressed "Accept" and read that something went wrong.
-- (last text: 0104)

create or replace function public.send_quote(conv uuid, title text, lines jsonb, includes text default null, notes text default null,
  valid_until date default null, service text default null, booking uuid default null,
  dur text default null, replace_id uuid default null, separate boolean default false, permit boolean default null,
  submit_key uuid default null, hrs int default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare c public.conversations; b public.bookings; prev public.quotes; q_id uuid; tot numeric := 0; l jsonb; v int := 1;
  amt numeric; clean jsonb := '[]'::jsonb; d text := nullif(btrim(left(coalesce(dur, ''), 60)), '');
  t text := btrim(coalesce(send_quote.title, '')); asked boolean;
begin
  -- (0109) the client is closing the account at this very moment: this quote waits and is refused, or the closing waits and closes it
  perform public.hold_accounts(array(select k.client_id from public.conversations k where k.id = conv and k.pro_id = auth.uid()));
  -- one quote at a time in a chat: the second of two quick sends waits here and then sees the first one
  select * into c from public.conversations where id = conv for update;
  if c.id is null or auth.uid() is null or c.pro_id is distinct from auth.uid() or c.peer_id is not null then raise exception 'not your chat'; end if;
  -- the same send again (its key): the quote it made, whatever happened in the chat since (Codex Part 6 review 31)
  if submit_key is not null then
    select q.id into q_id from public.quotes q where q.pro_id = auth.uid() and q.conversation_id = conv and q.submit_key = send_quote.submit_key;
    if q_id is not null then return q_id; end if;
  end if;
  if public.account_closed(c.client_id) then raise exception 'account closed: this client closed the account'; end if;
  -- A page NovaFides stopped takes no new jobs (0103); work that was under way when it was stopped is brought to its end, with its price. Its
  -- row is held (for share) until the quote is written: the administrator who is stopping it at this moment comes first, or waits and then
  -- closes this quote with the others. (The chat, then the pro, then the job: the order of a message and of every decision.)
  perform 1 from public.pros p where p.id = auth.uid() for share;
  perform 1 from public.companies k where k.id = (select p.company_id from public.pros p where p.id = auth.uid()) for share; -- (the page of the company that is being stopped)
  if exists (select 1 from public.pros p where p.id = auth.uid() and p.status = 'suspended')
     and not exists (select 1 from public.bookings x where x.id = booking and x.pro_id = auth.uid() and x.status = 'in_progress') then
    raise exception 'page stopped: this page takes no new jobs now';
  end if;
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
  if hrs is not null and not public.visit_hours_ok(hrs) then raise exception 'visit hours: pick how long the visit takes'; end if;
  if service is not null and not exists (select 1 from public.services where id = service) then service := null; end if;
  -- The site asks "does this job need a city building permit?" for a new job without a service from a pro whose license
  -- does not cover it (web/app/orders/actions.ts): there "Not sure" (null) is an answer, not a missing one.
  asked := booking is null and service is null and not public.pro_works_licensed(auth.uid());
  if booking is not null then
    -- The job's row before its quotes, the order every other step takes (marking a job done locks the job and then
    -- closes its open quotes, 0075; accept_quote locks the job and then the quote): never two steps waiting on each other.
    select * into b from public.bookings where id = booking for update;
    if b.id is null or b.pro_id is distinct from auth.uid() or not public.open_to_tech(b.company_id, b.status) or b.client_id <> c.client_id or b.status in ('done', 'cancelled') then raise exception 'not your job'; end if;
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
  insert into public.quotes (conversation_id, booking_id, pro_id, client_id, service_id, title, lines, total, includes, notes, valid_until, version, replaces, duration, permit, submit_key, hours)
    values (conv, booking, auth.uid(), c.client_id, coalesce(service, b.service_id, prev.service_id), t, clean, tot,
            nullif(btrim(send_quote.includes), ''), nullif(btrim(send_quote.notes), ''), send_quote.valid_until, v, prev.id, d,
            case when send_quote.permit or prev.permit then true when asked then send_quote.permit else coalesce(send_quote.permit, prev.permit) end,
            send_quote.submit_key, hrs)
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

-- For 30 days after the end of a job its pro, or the office of a company, may still open the chat with the client: a tool that stayed there,
-- another time after a visit that was cancelled. Before, the button was gone with the job, and only the client could write first.
-- (last text: 0106)
create or replace function public.job_lately(b public.bookings) returns boolean
language sql stable security definer set search_path = public as $$
  select case b.status when 'done' then coalesce(b.done_at, b.created_at) > now() - interval '30 days'
    when 'cancelled' then coalesce((select max(e.created_at) from public.booking_events e where e.booking_id = b.id and e.type in ('status', 'expired')), b.created_at) > now() - interval '30 days'
    else true end;
$$;
revoke all on function public.job_lately(public.bookings) from public, anon, authenticated;

create or replace function public.open_job_chat(b_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare b public.bookings; cid uuid; boss uuid; office boolean;
begin
  select * into b from public.bookings where id = b_id;
  if auth.uid() is null or b.id is null or b.client_id is not distinct from b.pro_id then raise exception 'not your job'; end if;

  -- (0109) The client of a job that was agreed or done. Every way to write to somebody starts on their page, and a page that NovaFides has stopped is
  -- not shown any more, while the visit, its bill and its warranty stand. The chat that is there already, else a new one: with the office of a company's
  -- visit, with its technician who is on the way or at work, with the pro.
  if b.client_id = auth.uid() then
    if b.status not in ('confirmed', 'on_the_way', 'in_progress', 'done') then raise exception 'not your job'; end if;
    office := b.company_id is not null and b.status not in ('on_the_way', 'in_progress');
    if not office and b.pro_id is null then raise exception 'not your job'; end if;
    for i in 1..2 loop
      select c.id into cid from public.conversations c where c.client_id = auth.uid() and c.peer_id is null
         and case when office then c.company_id = b.company_id and c.pro_id is null else c.pro_id = b.pro_id and c.company_id is null end;
      if cid is not null or i = 2 then return cid; end if;
      if exists (select 1 from public.user_blocks u where u.user_id = auth.uid()
           and u.blocked_id = case when office then (select k.owner_id from public.companies k where k.id = b.company_id) else b.pro_id end) then
        raise exception 'you blocked this pro';
      end if;
      insert into public.conversations (client_id, pro_id, company_id) values (auth.uid(), case when not office then b.pro_id end, case when office then b.company_id end)
        on conflict do nothing returning id into cid;
      if cid is not null then return cid; end if; -- (none: a second tap made it first)
    end loop;
  end if;

  -- The owner or a manager of the company the client asked: the chat of the office with this client. One who also does this
  -- visit themselves writes as its technician once it is confirmed, because a quote goes out in that chat (0103).
  if b.company_id is not null and public.is_company_staff(b.company_id)
     and (b.pro_id is distinct from auth.uid() or b.status not in ('confirmed', 'on_the_way', 'in_progress')) then
    if not public.job_lately(b) then raise exception 'this job is closed'; end if;
    select c.id into cid from public.conversations c where c.client_id = b.client_id and c.company_id = b.company_id and c.pro_id is null and c.peer_id is null;
    if cid is not null then return cid; end if;
    if public.account_closed(b.client_id) then raise exception 'account closed: this client closed the account'; end if;
    -- a company NovaFides stopped writes to nobody new about the visits that were closed with it
    if b.status = 'cancelled' and exists (select 1 from public.companies k where k.id = b.company_id and k.status = 'suspended') then
      raise exception 'page not approved: this profile takes no new visits now';
    end if;
    select owner_id into boss from public.companies where id = b.company_id;
    -- the same as for a message of the office (messages_block_guard): the client who blocked the owner hears nobody from it
    if exists (select 1 from public.user_blocks u where u.user_id = b.client_id and u.blocked_id = boss) then raise exception 'not accepting messages'; end if;
    if exists (select 1 from public.user_blocks u join public.company_members m on m.profile_id = u.user_id and m.company_id = b.company_id
               and m.role in ('owner', 'manager') where u.blocked_id = b.client_id) then raise exception 'you blocked this client'; end if;
    insert into public.conversations (client_id, company_id) values (b.client_id, b.company_id) on conflict do nothing returning id into cid;
    if cid is null then
      select c.id into cid from public.conversations c where c.client_id = b.client_id and c.company_id = b.company_id and c.pro_id is null and c.peer_id is null;
    end if;
    return cid;
  end if;

  if b.pro_id is distinct from auth.uid() or not public.open_to_tech(b.company_id, b.status) then raise exception 'not your job'; end if;
  if not public.job_lately(b) then raise exception 'this job is closed'; end if;
  -- The client of a company's visit talks with its office (0088). Once the visit is confirmed, the technician who does the work opens
  -- the job's chat to agree on the price: a quote goes out in a chat, and the site promises one before the work starts (0103).
  if b.company_id is not null and b.status not in ('confirmed', 'on_the_way', 'in_progress') then raise exception 'company job: its client writes to the office'; end if;
  select c.id into cid from public.conversations c where c.client_id = b.client_id and c.pro_id = b.pro_id and c.company_id is null and c.peer_id is null;
  if cid is not null then return cid; end if;
  if public.account_closed(b.client_id) then raise exception 'account closed: this client closed the account'; end if;
  -- A profile that was not approved takes no new visit (0088), so a request it cannot confirm opens no chat. A visit
  -- agreed before that goes on, with its chat.
  if b.status in ('requested', 'cancelled') and exists (select 1 from public.pros p where p.id = b.pro_id and p.status = 'suspended') then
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

-- A technician gave the client of their company to a pro outside of it, while the company's visit stood. Its office decides who comes. (A client who
-- also came to the pro on their own may be passed on once no visit of the company is theirs.) The office may have given the visit to another
-- technician since: the first one still has the chat, so the events of the visit are asked as well.
create or replace function public.was_on_visit(b uuid, who uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.bookings x where x.id = b and x.pro_id = who)
      or exists (select 1 from public.booking_events e where e.booking_id = b and e.type in ('assigned', 'reassigned', 'tech_left', 'swap_accepted')
                 and who::text in (e.payload ->> 'from', e.payload ->> 'to'));
$$;
revoke all on function public.was_on_visit(uuid, uuid) from public, anon, authenticated;
-- The company whose office decides who comes to this client, for a reader who came to them as its technician; null: the client is the reader's own.
-- (The chat asks it before it offers to pass the job to a colleague.)
create or replace function public.client_office(cl uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select b.company_id from public.bookings b where b.client_id = cl and b.company_id is not null and not public.is_company_staff(b.company_id) and public.was_on_visit(b.id, auth.uid())
    and ((b.pro_id = auth.uid() and b.status not in ('done', 'cancelled'))
         or ((b.status not in ('done', 'cancelled') or exists (select 1 from public.company_members m where m.company_id = b.company_id and m.profile_id = auth.uid()))
             and not exists (select 1 from public.bookings o where o.client_id = cl and o.pro_id = auth.uid() and o.company_id is null)
             and not exists (select 1 from public.work_requests w where w.client_id = cl and w.pro_id = auth.uid())))
  order by b.status in ('done', 'cancelled'), b.created_at desc limit 1;
$$;
revoke all on function public.client_office(uuid) from public, anon;
grant execute on function public.client_office(uuid) to authenticated;
-- (last text: 0093)

create or replace function public.offer_handoff(conv uuid, colleague uuid, words text) returns uuid
language plpgsql security definer set search_path = public as $$
declare c public.conversations; h uuid; w text := left(btrim(coalesce(words, '')), 600);
begin
  select * into c from public.conversations where id = conv and pro_id = auth.uid() and company_id is null and peer_id is null;
  if c.id is null or public.is_colleague_chat(c) then raise exception 'not your client chat'; end if;
  if public.client_office(c.client_id) is not null then raise exception 'company job: its office decides who comes'; end if;
  if colleague = auth.uid() or not public.is_verified_pro(colleague) then raise exception 'pick a verified colleague'; end if;
  if not exists (select 1 from public.pro_contacts where pro_id = auth.uid() and colleague_id = colleague) then raise exception 'add this pro to your colleagues first'; end if;
  if colleague = c.client_id then raise exception 'pick a verified colleague'; end if;
  if public.bad_text(w) then raise exception 'please keep it polite'; end if;
  if (select count(*) from public.handoffs where from_pro = auth.uid() and created_at > now() - interval '1 day') >= 10 then raise exception 'handoff limit: 10 per day'; end if;
  if exists (select 1 from public.handoffs where conversation_id = conv and status = 'asked') then raise exception 'already waiting for the client'; end if;
  insert into public.handoffs (conversation_id, client_id, from_pro, to_pro, note) values (conv, c.client_id, auth.uid(), colleague, w) returning id into h;
  insert into public.notifications (user_id, body, link)
  values (c.client_id, public.public_name(auth.uid()) || ' cannot take your job and suggests ' || public.public_name(colleague) || '. Your answer is needed.', '/messages/' || conv);
  return h;
end;
$$;

-- The client by the full name for who has an agreed visit with them (whose door they ring at, whom the bill is for), "Ken T." for everybody
-- else, as before. (last texts: 0102)
create or replace function public.client_known(c uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(case when public.shares_booking(c) then (select nullif(btrim(p.full_name), '') from public.profiles p where p.id = c) end, nullif(public.public_name(c), 'NovaFides member'));
$$;
revoke all on function public.client_known(uuid) from public, anon, authenticated;
create or replace function public.client_name(public.bookings) returns text
language sql stable security definer set search_path = public as $$ select public.client_known($1.client_id) $$;
create or replace function public.client_name(public.conversations) returns text
language sql stable security definer set search_path = public as $$ select public.client_known($1.client_id) $$;
create or replace function public.client_name(public.invoices) returns text
language sql stable security definer set search_path = public as $$ select public.client_known($1.client_id) $$;

-- "Unpaid invoices: 1 · $0": a bill of $0 is nobody's debt. (last text: 0083)

create or replace function public.my_invoice_totals() returns jsonb
language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'owed', coalesce(sum(total) filter (where status = 'sent'), 0),
    'owed_n', count(*) filter (where status = 'sent'),
    'late', coalesce(sum(total) filter (where status = 'sent' and client_paid_at is null and (issued_at at time zone 'America/Los_Angeles')::date
      + case when coalesce(due_days, 0) > 0 then due_days else 7 end < (now() at time zone 'America/Los_Angeles')::date), 0),
    'late_n', count(*) filter (where status = 'sent' and client_paid_at is null and (issued_at at time zone 'America/Los_Angeles')::date
      + case when coalesce(due_days, 0) > 0 then due_days else 7 end < (now() at time zone 'America/Los_Angeles')::date),
    'paid7', coalesce(sum(total) filter (where status = 'paid' and paid_at >= now() - interval '7 days'), 0),
    'paid7_n', count(*) filter (where status = 'paid' and paid_at >= now() - interval '7 days'),
    'paid30', coalesce(sum(total) filter (where status = 'paid' and paid_at >= now() - interval '30 days'), 0))
  from public.invoices where pro_id = auth.uid() and company_id is null and total > 0;
$$;

-- The mark "Paid on time" for a client who has not paid yet: the pro gives the other two now and this one later, once.
create or replace function public.rate_payment(b_id uuid, mark int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if mark is null or mark not between 1 and 5 then raise exception 'rating: 1 to 5'; end if;
  update public.client_ratings set payment = mark where booking_id = b_id and pro_id = auth.uid() and payment is null;
  if not found then raise exception 'rating: not open'; end if;
end;
$$;
revoke all on function public.rate_payment(uuid, int) from public, anon;
grant execute on function public.rate_payment(uuid, int) to authenticated;

-- 10. Pressed once more, and pages that are out of date (the second reviewer, 26 December 2026) -------------------------------------------------

-- The client gave the time and the address, no answer came, they put the house number right and pressed again: the first address stayed, and the
-- site said that all was well. Now the corrected one counts for as long as nobody has confirmed the visit (the pro reads the street only then);
-- after that the site says which one stands. (last text: 0104)

create or replace function public.set_booking_time(b_id uuid, starts timestamptz, addr text) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; why text; stands text; h int;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or b.client_id is distinct from auth.uid() then raise exception 'not your job'; end if;
  if b.status in ('requested', 'confirmed', 'on_the_way', 'in_progress') and b.starts_at = starts and char_length(coalesce(trim(addr), '')) >= 5 then
    stands := case when b.status = 'requested' then (select nullif(a.address, '') from public.booking_address a where a.booking_id = b_id) end;
    if trim(addr) = coalesce(stands, b.address) then return; end if;
    if b.status <> 'requested' then raise exception 'address set: the visit is confirmed for the address of before'; end if;
    update public.bookings set address = trim(addr) where id = b_id; -- (booking_secret_address keeps the street apart)
    update public.booking_address set address = trim(addr), updated_at = now() where booking_id = b_id;
    return;
  end if;
  if b.status <> 'needs_time' then raise exception 'time already set'; end if;
  if char_length(coalesce(trim(addr), '')) < 5 then raise exception 'enter the job address'; end if;
  h := public.agreed_hours(b); -- (all that the client has agreed to, 0109)
  if b.pro_id is not null then
    why := public.visit_time_problem(b.pro_id, starts, h);
    if why is not null then raise exception 'visit time: %', why; end if;
  elsif starts is null or starts < now() + interval '1 hour' then
    raise exception 'visit time: pick a time in the future';
  end if;
  -- The license may have lapsed since the quote was accepted (or the technician left the company).
  if b.pro_id is not null and not public.pro_works_licensed(b.pro_id) and public.booking_job_needs_license(b.pro_id, b) then
    raise exception 'license needed: this pro has no valid CSLB license for this job now';
  end if;
  update public.bookings set starts_at = starts, hours = h, address = trim(addr), status = 'requested' where id = b_id;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'time_set', jsonb_build_object('starts_at', starts));
  perform public.notify(b.pro_id, format('%s picked a time: %s. Please confirm the visit.', public.public_name(b.client_id), public.pacific_stamp(starts)), '/orders/' || b_id);
  if b.company_id is not null then
    perform public.notify(m.profile_id, format('%s picked a time for the job: %s. The visit needs a confirmation.',
        public.public_name(b.client_id), public.pacific_stamp(starts)), '/business#jobs')
      from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from b.pro_id;
  end if;
end;
$$;

-- Another time is asked for the visit the page showed: an old page gave up a visit that had been confirmed meanwhile, or moved the one of another
-- technician. And the calendar keeps all of the new time that the client has agreed to (agreed_hours): the page offers only times that hold it. (last text: 0104)
drop function if exists public.reschedule_booking(uuid, timestamptz);

create or replace function public.reschedule_booking(b_id uuid, starts timestamptz, seen_start timestamptz default null, seen_pro uuid default null, seen_status text default null) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; why text; h int;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or b.client_id is distinct from auth.uid() then raise exception 'not your job'; end if;
  if b.status not in ('requested', 'confirmed') or b.pro_id is null then raise exception 'this visit cannot be moved now'; end if;
  if starts = b.starts_at then return; end if;
  if seen_start is not null and b.starts_at is distinct from seen_start then raise exception 'time changed: another time stands there now'; end if;
  if seen_pro is not null and b.pro_id is distinct from seen_pro then raise exception 'technician changed: another technician is on this visit now'; end if;
  if seen_status is not null and b.status <> seen_status then raise exception 'step changed: the job is now %', b.status; end if;
  h := public.agreed_hours(b);
  why := public.visit_time_problem(b.pro_id, starts, h);
  if why is not null then raise exception 'visit time: %', why; end if;
  if not public.pro_works_licensed(b.pro_id) and public.booking_job_needs_license(b.pro_id, b) then
    raise exception 'license needed: this pro has no valid CSLB license for this job now';
  end if;
  update public.bookings set starts_at = starts, hours = h, status = 'requested',
    -- the extra for an urgent visit is for a visit of today only (0102)
    urgent_fee = case when (starts at time zone 'America/Los_Angeles')::date = (now() at time zone 'America/Los_Angeles')::date then urgent_fee end
   where id = b_id;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'rescheduled', jsonb_build_object('from', b.starts_at, 'to', starts));
  perform public.notify(b.pro_id, format('%s moved the visit from %s to %s. Please confirm the new time.', public.public_name(b.client_id),
    public.pacific_stamp(b.starts_at), public.pacific_stamp(starts)), '/orders/' || b_id);
  -- The office of a company visit hears it too (it used to hear only of a cancel).
  if b.company_id is not null then
    perform public.notify(m.profile_id, format('%s moved the visit with %s from %s to %s. The new time needs a confirmation.',
        public.public_name(b.client_id), coalesce(public.public_name(b.pro_id), 'the technician'), public.pacific_stamp(b.starts_at), public.pacific_stamp(starts)), '/business#jobs')
      from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from b.pro_id;
  end if;
end;
$$;

revoke all on function public.reschedule_booking(uuid, timestamptz, timestamptz, uuid, text) from public, anon;
grant execute on function public.reschedule_booking(uuid, timestamptz, timestamptz, uuid, text) to authenticated, service_role;

-- The number that is confirmed already, sent again (no answer came, and the administrator had said yes meanwhile): the license went back to "being
-- checked", and jobs that need one were closed to the pro again. (last text: 0031)

create or replace function public.submit_license(n text) returns void
language plpgsql security definer set search_path = public as $$
declare num text := regexp_replace(coalesce(n, ''), '\D', '', 'g'); p public.pros;
begin
  select * into p from public.pros where id = auth.uid() for no key update; -- (license_answer takes it too, 0112)
  if auth.uid() is null or p.trade is null then raise exception 'not a pro'; end if;
  if num !~ '^[0-9]{5,8}$' then raise exception 'license format: 5 to 8 digits'; end if;
  if p.license_no = num and p.license_status = 'verified' then return; end if;
  perform set_config('nf.license_submit', '1', true);
  update public.pros set license_no = num, license_status = 'pending', license_checked_at = null, license_auto = public.cslb_check(num, p.trade) where id = auth.uid();
  perform set_config('nf.license_submit', '', true);
end;
$$;

-- The very same words about a past job, sent again: the pro was told that the review had been changed. (last text: 0103)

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
  if exists (select 1 from public.company_members m where m.profile_id = me and (m.company_id = (select x.company_id from public.pros x where x.id = p)
       or exists (select 1 from public.company_members k where k.company_id = m.company_id and k.profile_id = p))) then raise exception 'own team'; end if; -- (0109: as with a booking)
  perform pg_advisory_xact_lock(hashtextextended('nf_past_job:' || p || ':' || me, 0)); -- (two presses at once: the second one reads the first)
  -- one review for one pro: a second one changes the first, and the page says so (0103)
  again := exists (select 1 from public.outside_reviews where pro_id = p and client_id = me);
  if not again and (select count(*) from public.outside_reviews where pro_id = p) >= 40 then raise exception 'shelf is full'; end if;
  if not again and (select count(*) from public.outside_reviews where client_id = me and created_at > now() - interval '30 days') >= 5 then raise exception 'too many'; end if;
  if public.bad_text(concat_ws(' ', what, words)) then raise exception 'inappropriate words'; end if;
  select full_name into nm from public.profiles where id = me;
  if btrim(coalesce(nm, '')) = '' then raise exception 'name needed'; end if; -- it stands under the review
  parts := regexp_split_to_array(btrim(nm), '\s+');
  nm := case when array_length(parts, 1) > 1 then parts[1] || ' ' || left(parts[array_length(parts, 1)], 1) || '.' else parts[1] end;
  select x.id into rid from public.outside_reviews x where x.pro_id = p and x.client_id = me and x.rating = stars and x.job = btrim(what)
    and x.body is not distinct from nullif(btrim(coalesce(words, '')), '') and x.job_year is not distinct from yr;
  if rid is not null then return rid; end if;
  insert into public.outside_reviews (pro_id, client_id, author_name, rating, job, body, job_year)
  values (p, me, nm, stars, btrim(what), nullif(btrim(coalesce(words, '')), ''), yr)
  on conflict (pro_id, client_id) do update set rating = excluded.rating, job = excluded.job, body = excluded.body, job_year = excluded.job_year
  returning id into rid;
  perform public.notify(p, nm || case when again then ' changed the review of a past job.' else ' confirmed a past job and left a review.' end, '/account/reviews');
  return rid;
end;
$function$;

-- "I can't make it" was said about the time that stood there: any other time ends it, also one the client chose. It stayed, and the technician
-- could say nothing about the new one. (last text: 0088)

create or replace function public.office_requests_settle() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (new.pro_id is distinct from old.pro_id and new.pro_id is not null)
     or (new.status is distinct from old.status and new.status in ('on_the_way', 'in_progress', 'done', 'cancelled')) then
    update public.office_requests set closed_at = now(), closed_by = auth.uid() where booking_id = new.id and closed_at is null;
  elsif new.pro_id is distinct from old.pro_id then
    -- Nobody is on the visit any more: who was on it has left the team, or their page was stopped. What they wrote to the office about it stays
    -- until somebody else is chosen (it was closed with their name, and the office never read why they could not come). The client's wish for
    -- another technician is met.
    update public.office_requests set closed_at = now(), closed_by = auth.uid() where booking_id = new.id and kind <> 'cant_make' and closed_at is null;
  elsif new.starts_at is distinct from old.starts_at and new.pro_id is not null then
    update public.office_requests set closed_at = now(), closed_by = auth.uid() where booking_id = new.id and kind = 'cant_make' and closed_at is null;
  end if;
  return null;
end;
$$;

-- The client's answer to another technician is kept with both names. And the second of two open pages says whose answer ended the proposal: after
-- the client's own "Keep my pro" it said that the office had taken it back. (last text: 0104)

create or replace function public.answer_swap(b_id uuid, accept boolean, shown_pro uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; co text; me text := public.public_name(auth.uid()); h int;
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
  if b.swap_proposed_pro is null then
    raise exception '%', case (select e.type from public.booking_events e where e.booking_id = b_id and e.type in ('swap_proposed', 'swap_accepted', 'swap_declined') order by e.id desc limit 1)
      when 'swap_declined' then 'no proposal: you kept your pro' when 'swap_accepted' then 'no proposal: you said yes already'
      else 'no proposal: the office withdrew it or chose another way' end;
  end if;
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
  -- (0109) nor one who has blocked the client since, or whom the client has blocked (office_assign looks at the same; block_after ends the question)
  if accept and exists (select 1 from public.user_blocks u where (u.user_id = b.client_id and u.blocked_id = b.swap_proposed_pro) or (u.user_id = b.swap_proposed_pro and u.blocked_id = b.client_id)) then
    raise exception 'technician unavailable: the proposed technician cannot take this job';
  end if;
  if accept and public.pro_busy_at(b.swap_proposed_pro, b.starts_at, b.hours) then
    raise exception 'technician busy: the proposed technician has that time blocked in their calendar';
  end if;
  if accept then
    update public.bookings set pro_id = b.swap_proposed_pro, swap_proposed_pro = null where id = b_id;
    -- (0109) the calendar of before could not keep all that the client has agreed to: the one of the new technician does, as far as they are free (office_assign)
    h := public.agreed_hours(b);
    if h is distinct from b.hours and not public.pro_busy_at(b.swap_proposed_pro, b.starts_at, h) then perform public.visit_takes(b_id, h); end if;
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
    values (b_id, auth.uid(), case when accept then 'swap_accepted' else 'swap_declined' end, jsonb_build_object('from', b.pro_id, 'to', b.swap_proposed_pro));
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

-- The review of a finished job and the answer only NovaFides reads ("Would you hire this pro again?") are one step. They were two, and when the
-- answer to the first was lost, the second never went. With the rights of the client, as before.
create or replace function public.post_review(b_id uuid, stars int, words text default null, hire boolean default null,
  s1 int default null, s2 int default null, s3 int default null, s4 int default null, s5 int default null, office int default null) returns uuid
language plpgsql security invoker set search_path = public as $$
declare who uuid; r uuid;
begin
  select b.pro_id into who from public.bookings b where b.id = b_id and b.client_id = auth.uid();
  if who is null then raise exception 'not your job' using errcode = '42501'; end if;
  insert into public.reviews (booking_id, client_id, pro_id, overall, punctuality, workmanship, cleanliness, communication, pricing, office_score, body)
    values (b_id, auth.uid(), who, stars, s1, s2, s3, s4, s5, office, nullif(btrim(coalesce(words, '')), '')) returning id into r;
  if hire is not null then insert into public.review_private (review_id, would_hire_again) values (r, hire); end if;
  return r;
end;
$$;
revoke all on function public.post_review(uuid, int, text, boolean, int, int, int, int, int, int) from public, anon;
grant execute on function public.post_review(uuid, int, text, boolean, int, int, int, int, int, int) to authenticated;
-- That answer read by the one who gave it: a second press with another answer (none came to the first) counted as the same review. And it
-- belongs to the copy of the client's data. Nobody else but the administrator reads it.
create or replace function public.my_hire_answers() returns table (booking_id uuid, hire boolean)
language sql stable security definer set search_path = public as $$
  select r.booking_id, v.would_hire_again from public.reviews r join public.review_private v on v.review_id = r.id where r.client_id = auth.uid() and r.booking_id is not null;
$$;
revoke all on function public.my_hire_answers() from public, anon;
grant execute on function public.my_hire_answers() to authenticated;

-- A project its pro did not know goes to another pro: the new one and the end of the old one are one step (a second press made a second one).
create or replace function public.project_to_another(p uuid, new_pro uuid) returns uuid
language plpgsql security invoker set search_path = public as $$
declare o public.client_projects; n uuid;
begin
  delete from public.client_projects x where x.id = p and x.client_id = auth.uid() and x.status = 'declined' returning * into o; -- (its photos stay: the new one shows them)
  if o.id is null then raise exception 'project gone: it was sent or removed already'; end if;
  insert into public.client_projects (client_id, pro_id, body, photos) values (auth.uid(), new_pro, o.body, o.photos) returning id into n;
  return n;
end;
$$;
revoke all on function public.project_to_another(uuid, uuid) from public, anon;
grant execute on function public.project_to_another(uuid, uuid) to authenticated;

-- What became of my reports of a chat, now with my own words in them: the site knows by them that the very same report stands there already.
-- And all of them, the newest first: with other words there may be two (sent from two tabs), and the answer to the earlier one could be read
-- nowhere, though its note led to the chat. (last text: 0103)
drop function if exists public.my_chat_report(uuid);
create function public.my_chat_report(conv uuid) returns table (status text, resolution text, created_at timestamptz, kind text, body text, decided_at timestamptz)
language sql stable security definer set search_path = public as $$
  select r.status, r.resolution, r.created_at, r.kind, r.body, (select max(l.created_at) from public.admin_log l where l.action = 'Chat report closed' and l.target = 'report ' || r.id)
    from public.user_reports r where r.conversation_id = conv and r.reporter_id = auth.uid() and r.what = 'chat' order by r.id desc limit 20;
$$;
revoke all on function public.my_chat_report(uuid) from public, anon;
grant execute on function public.my_chat_report(uuid) to authenticated;

-- 10. The license of a job that has begun, a job passed on, bills of closed accounts ---------------------------------------------------------------

-- Every price, bill and page asked whether the pro of a job is licensed TODAY. A job agreed and done under a license could not be billed any more once
-- that license had ended, or once NovaFides had stopped the page of the company for whatever reason, not even by a draft written before; and its client
-- read "No contractor license, jobs under $1,000" beside work that was done under one. A visit now keeps the number its work was begun under. Only the
-- database writes it: booking_job_license when the work starts or ends, and never a sender (booking_before_insert).

-- Whether the official list says that a number is not in force today. (A number it does not hold: only the whole list can say that.)
create or replace function public.license_ended(num text) returns boolean
language sql stable security definer set search_path = public as $$
  select case public.cslb_check(num, null) ->> 'result' when 'inactive' then true when 'not_found' then exists (select 1 from public.cslb_imports i where i.rows > 10000) else false end;
$$;
revoke all on function public.license_ended(text) from public, anon, authenticated;

-- (last text: 0076) Work under way when NovaFides stops the page of a company is brought to its end, with its price: the license it was begun under covers it, as
-- the own number of a stopped pro does. Not one that has ended since: then nothing new of $1,000 or more is agreed.
create or replace function public.job_license_no(p uuid, b public.bookings) returns text
language sql stable security definer set search_path = public as $$
  select case when b.company_id is null then public.pro_own_license_no(p)
    else coalesce(public.company_license_no(b.company_id), case when b.status = 'in_progress' and b.work_license is not null and not public.license_ended(b.work_license) then b.work_license end,
                  public.pro_own_license_no(p)) end;
$$;
-- The number that covers a job now, for the pages that show its quotes: "the license this quote names has ended or changed", they said of a company that was
-- stopped for another reason. For the people of the job.
create or replace function public.license_now(b public.bookings) returns text
language sql stable security definer set search_path = public as $$
  select public.job_license_no(x.pro_id, x) from public.bookings x where x.id = b.id and public.job_licensed(x.pro_id, x) and (public.is_booking_party(x.id) or public.is_admin());
$$;
revoke all on function public.license_now(public.bookings) from public, anon;
grant execute on function public.license_now(public.bookings) to authenticated, service_role;
-- The jobs begun or done before this column: the license their accepted quote names (none, when it names none), else the one of today.
update public.bookings b set work_license = x.no
  from (select k.id, case when k.quote_id is not null then (select q.pro_license from public.quotes q where q.id = k.quote_id)
                          when public.job_licensed(k.pro_id, k) then public.job_license_no(k.pro_id, k) end as no
          from public.bookings k where current_setting('nf.work_license_new', true) = 'yes' and k.work_license is null and k.pro_id is not null and k.status in ('in_progress', 'done')) x
 where x.id = b.id and x.no is not null;
do $$ begin perform set_config('nf.work_license_new', '', false); end $$;

-- (last text: 0031) The last day of a license is a day of California: from the late afternoon on it counted as ended there.

create or replace function public.cslb_check(num text, trd text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r public.cslb_licenses; need text[]; res text;
begin
  if not exists (select 1 from public.cslb_licenses limit 1) then return jsonb_build_object('result', 'no_list', 'checked_at', now()); end if;
  select * into r from public.cslb_licenses where license_no = ltrim(num, '0') or license_no = num limit 1;
  if r.license_no is null then return jsonb_build_object('result', 'not_found', 'checked_at', now()); end if;
  need := case trd when 'plumbing' then array['C36'] when 'electrical' then array['C10'] when 'construction' then array['B', 'B2'] else null end;
  res := case
    when upper(r.status) <> 'CLEAR' or (r.expires is not null and r.expires < (now() at time zone 'America/Los_Angeles')::date) then 'inactive'
    when need is not null and not (r.classes && need) then 'class'
    else 'ok' end;
  return jsonb_build_object('result', res, 'name', r.name, 'name2', r.name2, 'city', r.city, 'status', r.status, 'status2', r.status2,
    'classes', r.classes, 'expires', r.expires, 'list_date', r.updated, 'checked_at', now());
end;
$$;

-- (last text: 0093) The client says yes to a colleague while a visit with the first pro stands: it is not part of that yes. The visit stayed confirmed, in both
-- calendars, and nobody said so. Now the pro hears it with the answer; the client reads it on the card of the chat.

create or replace function public.answer_handoff(h uuid, yes boolean) returns uuid
language plpgsql security definer set search_path = public as $$
declare r public.handoffs; nc uuid; me text := public.public_name(auth.uid());
begin
  select * into r from public.handoffs where id = h and client_id = auth.uid() and status = 'asked' for update;
  if r.id is null then raise exception 'nothing to answer'; end if;
  if not coalesce(yes, false) then
    update public.handoffs set status = 'declined', answered_at = now() where id = h;
    insert into public.notifications (user_id, body, link) values (r.from_pro, me || ' prefers not to be passed to a colleague.', '/messages/' || r.conversation_id);
    return null;
  end if;
  if not public.is_verified_pro(r.to_pro) then raise exception 'this pro is not available any more'; end if;
  insert into public.work_requests (client_id, pro_id) values (auth.uid(), r.to_pro);
  select id into nc from public.conversations where client_id = auth.uid() and pro_id = r.to_pro and company_id is null and peer_id is null limit 1;
  if nc is null then
    insert into public.conversations (client_id, pro_id) values (auth.uid(), r.to_pro) returning id into nc;
  end if;
  -- (0109: the colleague reads "… passed you a job. The client agreed …" below, and not a second note about the message that says so)
  perform set_config('nf.no_chat_note', 'on', true);
  insert into public.messages (conversation_id, sender_id, body)
  values (nc, auth.uid(), 'Passed on by ' || public.public_name(r.from_pro) || case when r.note <> '' then ': ' || r.note else '.' end);
  perform set_config('nf.no_chat_note', '', true);
  update public.handoffs set status = 'agreed', answered_at = now(), new_conversation_id = nc where id = h;
  insert into public.notifications (user_id, body, link) values
    (r.from_pro, me || ' agreed: the job goes to ' || public.public_name(r.to_pro) || '.', '/messages/' || r.conversation_id),
    (r.to_pro, public.public_name(r.from_pro) || ' passed you a job. The client agreed and is waiting for your answer.', '/messages/' || nc);
  insert into public.notifications (user_id, body, link)
    select r.from_pro, case when b.starts_at is null then format('Your job with %s is still open. If you are not doing it, cancel it on its page.', me)
        else format('Your visit with %s on %s still stands. If you are not coming, cancel it on its page.', me, public.pacific_stamp(b.starts_at)) end, '/orders/' || b.id
      from public.bookings b where b.client_id = auth.uid() and b.pro_id = r.from_pro and b.company_id is null and b.status in ('needs_time', 'requested', 'confirmed') and (b.starts_at is null or b.starts_at > now())
      order by b.starts_at nulls last limit 3;
  return nc;
end;
$$;

-- (last texts: 0103, 0083) A client who has closed the account reads no reminder: the bill of the finished job went on "reminding", and its page counted.

create or replace function public.invoice_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare r public.invoices; n int := 0;
begin
  for r in select i.* from public.invoices i
            cross join lateral (select i.issued_at + make_interval(days => case when coalesce(i.due_days, 0) > 0 then i.due_days else 7 end) as d1) d
            -- the reminder moment that has come last: the due moment, or a week after it
            cross join lateral (select case when now() >= d.d1 + interval '7 days' then d.d1 + interval '7 days' else d.d1 end as slot) m
            where i.status = 'sent' and i.total > 0 and i.client_paid_at is null and i.issued_at is not null and i.reminders < 5 and i.auto_remind and not public.account_closed(i.client_id)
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

create or replace function public.remind_invoice(inv uuid) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare r public.invoices;
begin
  if auth.uid() is null then
    raise exception using errcode = 'insufficient_privilege', message = 'permission denied: you cannot bill this job';
  end if;
  -- the invoice first, then its job (invoice_before): the order of every other change of an invoice
  select * into r from public.invoices where id = inv for update;
  if not found or not public.can_bill(r.booking_id) then
    raise exception using errcode = 'insufficient_privilege', message = 'permission denied: you cannot bill this job';
  end if;
  if r.status <> 'sent' or r.client_paid_at is not null or r.issued_at is null then
    raise exception 'not waiting for payment';
  end if;
  if public.account_closed(r.client_id) then raise exception 'account closed: this client closed the account'; end if;
  if r.reminders >= 5 then raise exception 'too many reminders: write to the client instead'; end if;
  if coalesce(r.reminded_at, r.issued_at) > now() - interval '24 hours' then
    raise exception 'too soon: one reminder a day';
  end if;
  perform set_config('nf.reminding', '1', true);
  update public.invoices set reminders = r.reminders + 1, reminded_at = now() where id = r.id;
  perform set_config('nf.reminding', '', true);
  perform public.notify(r.client_id, format('Reminder: invoice %s from %s ($%s) is waiting for payment.', r.number,
    public.invoice_from_name(r), to_char(r.total, 'FM999G999G990D00')), '/invoice/' || r.id);
  return now();
end;
$$;

-- (last text: 0103) A client says yes to a quote for a new job: the office read it twice, "New job from Kim T. for Tim Tech." and "Kim T. accepted the quote of
-- Tim Tech ($140.00)." (accept_quote), and both opened the same order. The second one says it all.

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
  if new.company_id is not null and new.quote_id is null then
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

-- (last text: 0077) The note about a review opens the review on the order, not its top.

create or replace function public.review_went_public(rid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r public.reviews; c uuid; who text; st int;
begin
  update public.reviews set public_noted = true
   where id = rid and not public_noted and publish_at <= now() and not hidden
  returning * into r;
  if r.id is null then return; end if;
  -- (inside the review upkeep, its own weighing at its end weighs them: below)
  if coalesce(current_setting('nf.review_upkeep', true), '') <> 'on' then
    for c in select distinct x.client_id from public.reviews x where x.pro_id = r.pro_id or x.client_id = r.client_id order by 1 loop
      perform public.review_weigh(c);
    end loop;
  end if;
  st := round(public.review_score(r));
  who := coalesce(public.public_name(r.pro_id), 'your pro');
  perform public.notify(r.client_id, format('Your review of %s is now public.', who), '/orders/' || r.booking_id || '#review');
  perform public.notify(r.pro_id, format('The review from %s is now public: %s of 5 stars. You can reply once.', r.author_name, st), '/account/reviews');
  if r.company_id is not null then
    perform public.notify(m.profile_id, format('New public review of %s: %s of 5 stars.', who, st), '/business#reviews')
      from public.company_members m where m.company_id = r.company_id and m.role in ('owner', 'manager') and m.profile_id <> r.pro_id;
  end if;
end;
$$;

-- 11. What eight testers and a repeater met in the fifth round ----------------------------------------------------------------------

-- A finished job put its kind of work on the pro's own list: somebody who changes faucets and did a toilet once as a favour "offered" toilets from then on, without a
-- price and without a word to them. The number of finished jobs is kept for what the pro offers (set_booking_status, confirm_done), and a job they put on the list later
-- starts with those of its kind that they have done already. (last text: 0001)
create or replace function public.protect_jobs_count() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('nf.trusted', true), '') <> '1' then
    if tg_op = 'UPDATE' and new.pro_id = old.pro_id and new.service_id = old.service_id then new.jobs_count := old.jobs_count;
    else -- (a visit of this kind that is being finished at this moment waits, or this one waits for it: counted once either way)
      -- (a row that is being changed is held already: while it waited for that visit, the visit would wait for the row)
      if tg_op = 'UPDATE' and not pg_try_advisory_xact_lock(hashtextextended('nf_jobs:' || new.pro_id, 0)) then
        raise exception 'busy: a visit of yours is being finished at this moment, please try again' using errcode = '55P03';
      end if;
      perform pg_advisory_xact_lock(hashtextextended('nf_jobs:' || new.pro_id, 0));
      new.jobs_count := (select count(*)::int from public.bookings b where b.pro_id = new.pro_id and b.service_id = new.service_id and b.status = 'done');
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.protect_jobs_count() from public, anon, authenticated;

-- The busy times of a pro were told for 15 days. A job of several days that starts at the end of the calendar, and a visit the office moves to the week after, met a time
-- that was taken, and the page learned it only from the refusal. The pages about one pro or one team ask further ahead; the lists stay with 15 days. (last text: 0104)
drop function if exists public.pros_busy_ranges(uuid[]);

create or replace function public.pros_busy_ranges(p_ids uuid[], days int default 15) returns table (pro_id uuid, ranges jsonb)
language sql stable security definer set search_path = public as $$
  select r.pro_id, jsonb_agg(jsonb_build_array(r.s, r.e) order by r.s) from (
    select b.pro_id, b.starts_at as s, upper(public.visit_range(b.starts_at, b.hours)) as e from public.bookings b
      where b.pro_id = any (p_ids[1:500]) and b.starts_at is not null and upper(public.visit_range(b.starts_at, b.hours)) > now()
        and b.starts_at < now() + make_interval(days => least(greatest(coalesce(days, 15), 1), 60)) and b.status not in ('cancelled', 'done')
    union all
    select x.pro_id, x.starts_at, x.ends_at from public.pro_busy x
      where x.pro_id = any (p_ids[1:500]) and x.ends_at > now() and x.starts_at < now() + make_interval(days => least(greatest(coalesce(days, 15), 1), 60))
  ) r group by r.pro_id;
$$;

revoke all on function public.pros_busy_ranges(uuid[], int) from public;
grant execute on function public.pros_busy_ranges(uuid[], int) to anon, authenticated, service_role;

-- Whom the office cannot send to which of its visits (office_assign refuses them): the lists of technicians leave them out, and say that somebody is left out.
create or replace function public.office_cannot_send(b_ids uuid[]) returns table (booking_id uuid, pro_id uuid)
language sql stable security definer set search_path = public as $$
  select b.id, p.id from public.bookings b join public.pros p on p.company_id = b.company_id and p.id is distinct from b.pro_id
   where b.id = any (b_ids[1:500]) and public.is_company_staff(b.company_id)
     and (p.id = b.client_id or exists (select 1 from public.user_blocks u where (u.user_id = b.client_id and u.blocked_id = p.id) or (u.user_id = p.id and u.blocked_id = b.client_id)));
$$;
revoke all on function public.office_cannot_send(uuid[]) from public, anon;
grant execute on function public.office_cannot_send(uuid[]) to authenticated, service_role;

-- How many open offers for new jobs each member of a team has out in the name of the company: they close when the member goes (firm_changed), and the office, which does not
-- read a technician's own chats, is told the number before it presses "Remove from team".
create or replace function public.company_open_offers(cid uuid) returns table (pro_id uuid, n int)
language sql stable security definer set search_path = public as $$
  select x.pro_id, count(*)::int from public.quotes x
   where x.company_id = cid and x.booking_id is null and x.status = 'sent' and (x.valid_until is null or x.valid_until >= (now() at time zone 'America/Los_Angeles')::date)
     and public.is_company_staff(cid)
   group by x.pro_id;
$$;
revoke all on function public.company_open_offers(uuid) from public, anon;
grant execute on function public.company_open_offers(uuid) to authenticated, service_role;

-- A client who joined the team of the company afterwards reviewed the work of a colleague, and nobody saw that it came from inside. (last text: 0077)

create or replace function public.review_check_insert() returns trigger
language plpgsql set search_path = public as $$
declare b record;
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  select id, client_id, pro_id, company_id, service_id, tier, status, client_confirmed_at into b
    from public.bookings where id = new.booking_id;
  if b.id is null or b.pro_id is null or b.client_id is distinct from auth.uid() or new.client_id is distinct from auth.uid() then
    raise exception 'not your job' using errcode = '42501';
  end if;
  if b.status <> 'done' then raise exception 'the job is not finished yet'; end if;
  if b.client_confirmed_at is null then raise exception 'confirm the job first'; end if;
  if new.overall is null then raise exception 'choose a star rating'; end if;
  if b.company_id is not null and (exists (select 1 from public.company_members m where m.company_id = b.company_id and m.profile_id = auth.uid())
       or exists (select 1 from public.pros p where p.id = auth.uid() and p.company_id = b.company_id)) then
    raise exception 'own review: you work at this company now';
  end if;
  new.pro_id := b.pro_id; new.company_id := b.company_id; new.service_id := b.service_id; new.tier := coalesce(b.tier, 'standard');
  if b.company_id is null then new.office_score := null; end if;
  -- First name and the initial of the last name, as the form says (also for a pro who reviews as a client: a pro's
  -- public name is their full display name).
  new.author_name := coalesce((select nullif(regexp_replace(btrim(pf.full_name), '^(\S+)\s.*?(\S)\S*$', '\1 \2.'), '')
                                 from public.profiles pf where pf.id = auth.uid()), public.public_name(auth.uid()), 'Client');
  new.created_at := now(); new.publish_at := now() + interval '14 days';
  new.updated_once := false; new.public_noted := false;
  return new;
end;
$$;

-- "Rate this client" pressed on a page that was open while the client closed the account: a mark about nobody stayed. The rating waits for the closing, or the closing
-- for the rating and takes it away with the rest (delete_my_account).
create or replace function public.client_rating_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- (somebody else's client: the rule of the table refuses it, and says nothing about the account)
  if not exists (select 1 from public.bookings b where b.id = new.booking_id and b.pro_id = new.pro_id and b.client_id = new.client_id) then return new; end if;
  perform public.hold_accounts(array[new.client_id]);
  if public.account_closed(new.client_id) then raise exception 'account closed: this client closed the account'; end if;
  return new;
end;
$$;
revoke all on function public.client_rating_before() from public, anon, authenticated;
drop trigger if exists client_ratings_before on public.client_ratings;
create trigger client_ratings_before before insert on public.client_ratings for each row execute function public.client_rating_before();

-- "… asks to change your technician to …. Your approval is needed." stayed unread, and went out by email in the morning, after the proposal was over: another one stood
-- there, the visit was cancelled, the office chose another way. The question goes with the proposal, whoever ended it.
create or replace function public.swap_question_over() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.notifications where id in (select n.id from public.notifications n where n.user_id = new.client_id and n.link = '/orders/' || new.id and n.read_at is null
    and n.body like '% asks to change your technician to %. Your approval is needed.' for update skip locked); -- (one that is being read at this moment stays: nobody waits here)
  return null;
end;
$$;
revoke all on function public.swap_question_over() from public, anon, authenticated;
drop trigger if exists bookings_swap_over on public.bookings;
create trigger bookings_swap_over after update of swap_proposed_pro on public.bookings for each row
  when (old.swap_proposed_pro is not null and new.swap_proposed_pro is distinct from old.swap_proposed_pro) execute function public.swap_question_over();

-- The technician whom the office has proposed cannot come (they left the team, NovaFides stopped their page, the owner takes no visits any more): the proposal was
-- gone without a word. The client had read a question that stood nowhere any more, and the office waited for an answer. `who`: who did it (nobody: the site); `c`: only the
-- visits of this client.
create or replace function public.swap_over(p uuid, co uuid default null, who uuid default null, c uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; stays text;
begin
  for b in select * from public.bookings x where x.swap_proposed_pro = p and (co is null or x.company_id = co) and (c is null or x.client_id = c) and x.status not in ('done', 'cancelled') order by x.id for update loop
    stays := public.public_name(b.pro_id);
    update public.bookings set swap_proposed_pro = null where id = b.id;
    insert into public.booking_events (booking_id, actor_id, type, payload) values (b.id, who, 'swap_off', jsonb_build_object('from', b.pro_id, 'to', p));
    perform public.notify(b.client_id, format('%s no longer asks to change your technician. %s stays your technician.', coalesce((select k.name from public.companies k where k.id = b.company_id), 'The office'), stays), '/orders/' || b.id);
    perform public.notify(m.profile_id, format('Your question to %s about another technician is closed: %s cannot come. %s stays on the visit.', public.public_name(b.client_id), public.public_name(p), stays), '/orders/' || b.id)
      from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager');
  end loop;
end;
$$;
revoke all on function public.swap_over(uuid, uuid, uuid, uuid) from public, anon, authenticated;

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
    perform public.swap_over(me, c_id, me);
    update public.pros set company_id = null where id = me;
  end if;
end;
$$;

-- A pro who changed the name went on answering, advising and commenting under the old one: the texts keep a copy of the name. It follows the page now. (What a person wrote
-- as a client, bills and quotes keep the name of their day.)
create or replace function public.name_follows() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.answers set author_name = new.display_name where pro_id = new.id and author_name = old.display_name;
  update public.lounge_posts set author_name = new.display_name where pro_id = new.id and author_name = old.display_name;
  update public.lounge_replies set author_name = new.display_name where pro_id = new.id and author_name = old.display_name;
  update public.post_comments set author_name = new.display_name where user_id = new.id and author_name = old.display_name;
  update public.questions set author_name = new.display_name where user_id = new.id and author_name = old.display_name;
  return null;
end;
$$;
revoke all on function public.name_follows() from public, anon, authenticated;
drop trigger if exists pros_name_follows on public.pros;
create trigger pros_name_follows after update of display_name on public.pros for each row when (old.display_name is distinct from new.display_name) execute function public.name_follows();
-- (and those that were changed before today)
update public.answers x set author_name = p.display_name from public.pros p where p.id = x.pro_id and x.author_name is distinct from p.display_name;
update public.lounge_posts x set author_name = p.display_name from public.pros p where p.id = x.pro_id and x.author_name is distinct from p.display_name;
update public.lounge_replies x set author_name = p.display_name from public.pros p where p.id = x.pro_id and x.author_name is distinct from p.display_name;
update public.post_comments x set author_name = p.display_name from public.pros p where p.id = x.user_id and x.author_slug is not null and x.author_name is distinct from p.display_name;

-- "Usually replies within 5 minutes" is the middle of the first answers of the last 90 days, from three chats on. It was counted only when a chat got an answer: a pro
-- who had stopped answering kept the number of the spring. Fewer than three chats: no number; and every pro who has one is counted once a day (review_upkeep, a
-- ninety-sixth of them at every run; a page that somebody holds at this moment is left for tomorrow). (last texts: 0093, 0077)

create or replace function public.recalc_response(p uuid) returns void
language plpgsql security definer set search_path = public as $$
declare med numeric; n int;
begin
  select percentile_cont(0.5) within group (order by extract(epoch from (answered - asked)) / 60), count(*) into med, n
  from (
    select (select min(m.created_at) from public.messages m where m.conversation_id = c.id and m.sender_id = c.client_id) as asked,
           (select min(m.created_at) from public.messages m where m.conversation_id = c.id and m.sender_id = p and not m.auto) as answered
    from public.conversations c where c.pro_id = p and c.peer_id is null and c.created_at > now() - interval '90 days' and not public.is_colleague_chat(c)
  ) x where asked is not null and answered > asked;
  med := case when n >= 3 then least(greatest(round(med)::int, 1), 2880) end;
  update public.pros set response_minutes = med::int where id = p and is_demo is not true and response_minutes is distinct from med::int;
end;
$$;

create or replace function public.review_upkeep() returns integer
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; c uuid; was text := current_setting('nf.review_upkeep', true);
begin
  -- While the upkeep runs, the review triggers leave the weighing to its end (review_weights_trigger and
  -- review_went_public above); the mark is put back as it was when the upkeep ends (an error undoes it with the rest).
  -- It is set here with set_config: a custom setting in the function's own SET clause needs a superuser, and the live
  -- database's owner is not one ("permission denied to set parameter").
  perform set_config('nf.review_upkeep', 'on', true);
  -- Review by review, leaving out one someone holds right now (the next run takes it).
  for r in select x.id from public.reviews x
            where x.publish_at > now() and not x.hidden and not x.public_noted
              and exists (select 1 from public.client_ratings c where c.booking_id = x.booking_id)
            order by x.id for update of x skip locked loop
    update public.reviews set publish_at = now() where id = r.id;
    n := n + 1;
  end loop;
  for r in select id from public.reviews where not public_noted and publish_at <= now() and not hidden
            order by publish_at limit 500 for update skip locked loop
    perform public.review_went_public(r.id);
    n := n + 1;
  end loop;
  -- The weighing: every client that a change of the last half hour concerns (the same pro or the same client, as after
  -- each change) is weighed again with every review in view, also for the reviews this run made public. Two changes
  -- saved at the same moment were each weighed without the other: here they are weighed with both (Codex Part 6 review
  -- 11). The upkeep waits at most a moment for a review someone else holds: a client with a review held right now is put
  -- on the list of clients left for later (review_weigh above), so the upkeep and a person changing a review never wait
  -- for each other in a circle (Codex Part 6 review 12). Every client on that list is weighed too, also after the half
  -- hour has passed, so a client left out on two runs in a row is never lost (Codex Part 6 review 13).
  for c in select x.client_id from public.reviews x
            where x.pro_id in (select y.pro_id from public.reviews y where y.changed_at > now() - interval '30 minutes')
               or x.client_id in (select y.client_id from public.reviews y where y.changed_at > now() - interval '30 minutes')
           union
           select d.client_id from public.review_weigh_due d
           order by 1 loop
    perform public.review_weigh(c);
  end loop;
  for r in select p.id from public.pros p where p.response_minutes is not null and p.is_demo is not true
             and ((hashtext(p.id::text) % 96) + 96) % 96 = (extract(epoch from now())::bigint / 900) % 96 order by p.id for no key update skip locked loop
    perform public.recalc_response(r.id);
  end loop;
  perform set_config('nf.review_upkeep', coalesce(was, ''), true);
  return n;
end;
$$;

-- A client who has agreed to a colleague stood on under "waiting for your answer" with the pro who had passed them on. (last text: 0108)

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
    and not public.account_closed(c.client_id)
    and not exists (select 1 from public.handoffs h where h.conversation_id = c.id and h.status = 'agreed' and h.answered_at >= t.at)
  order by t.at;
$$;

-- "Opened" beside an invite on the Team page: a link for a manager works for one address only, and anybody else who opened it was not that person. (last text: 0088)

create or replace function public.invite_opened(invite_code text)
returns void language sql security definer set search_path = public as $$
  update public.company_invites set opened_at = now()
  where code = invite_code and opened_at is null and used_by is null and expires_at > now() and auth.uid() is not null
    and (role <> 'manager' or lower(coalesce(email, '')) = lower(coalesce((select u.email from auth.users u where u.id = auth.uid()), '')))
    -- someone of the company itself (the owner checking the link) is not the invited person
    and not exists (select 1 from public.company_members m where m.company_id = company_invites.company_id and m.profile_id = auth.uid()
      and not (m.role = 'technician' and company_invites.role = 'manager')); -- (a technician of the team who is asked to be its manager is, 0109)
$$;

-- A wrong photo of a job is taken away by the pro who took it, with some seconds for "Undo". The page has no button for a photo that the client agreed to show, nor while a problem
-- of the job is open: both sides and the team look at the photos then. An older page, or the seconds of "Undo" themselves, deleted it all the same. Now the visit is held first, as
-- the client's answer and a new report hold it, and both are looked at under that lock. With the last photo that waited for the client's answer the question goes too: their note
-- led to an order without a photo to answer about. (A report about behavior stays between the client and the team: it keeps nothing here, so that a refusal does not give it away.)
create or replace function public.delete_job_photo(p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare ph public.pro_photos; b public.bookings;
begin
  select * into ph from public.pro_photos where id = p_id and pro_id = auth.uid() and booking_id is not null and kind in ('before', 'after');
  if ph.id is null then return false; end if; -- (gone already, somebody else's, or a photo of the own page)
  select * into b from public.bookings where id = ph.booking_id for update;
  if b.pro_id is distinct from auth.uid() or not public.open_to_tech(b.company_id, b.status) then return false; end if;
  select * into ph from public.pro_photos where id = p_id for update; -- as it stands now
  if ph.id is null then return false; end if;
  if ph.agreed then raise exception 'photo stays: the client agreed to show it'; end if;
  if exists (select 1 from public.problems p where p.booking_id = b.id and p.status = 'open' and (p.kind <> 'behavior' or p.reporter_id = auth.uid())) then
    raise exception 'photo stays: a problem of the job is open';
  end if;
  delete from public.pro_photos where id = p_id;
  if b.photos_asked_at is not null and (b.photos_answered_at is null or b.photos_answered_at < b.photos_asked_at)
     and not exists (select 1 from public.pro_photos x where x.booking_id = b.id and x.pro_id = b.pro_id and x.kind in ('before', 'after') and not x.agreed) then
    update public.bookings set photos_asked_at = null where id = b.id;
    delete from public.notifications n where n.user_id = b.client_id and n.read_at is null and n.link = '/orders/' || b.id || '#photos'
      and n.body like '% asks to show the photos of your job on their page. %';
  end if;
  return true;
end;
$$;
revoke all on function public.delete_job_photo(uuid) from public, anon, authenticated;
grant execute on function public.delete_job_photo(uuid) to authenticated;

-- The old addresses of pages (0009): everybody reads them, only the functions write them. The live database still gave signed-in people the right to
-- write the table; its row security has no rule for that, so nothing went through. Now the two say the same.
revoke insert, update, delete on public.pro_handles from anon, authenticated;

-- The technician blocks the client while the client still thinks about them, or the client blocks the technician: after a yes they stood at the door all the same. The question goes with
-- the block, and both sides hear that it is over (that somebody was blocked is not said). (last text: 0094)

create or replace function public.block_after() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.pro_contacts where (pro_id = new.user_id and colleague_id = new.blocked_id) or (pro_id = new.blocked_id and colleague_id = new.user_id);
  if found then -- after the block is lifted a personal link does not bring the friendship back by itself (0098)
    insert into public.friend_asks (from_id, to_id, asked_at, ended_at) values (new.blocked_id, new.user_id, now() - interval '1 day', now())
      on conflict (from_id, to_id) do update set ended_at = now();
  end if;
  delete from public.pro_recommendations where (pro_id = new.user_id and colleague_id = new.blocked_id) or (pro_id = new.blocked_id and colleague_id = new.user_id);
  delete from public.notifications where read_at is null and ((user_id = new.user_id and link = '/friends?tab=friends#r-' || new.blocked_id) or (user_id = new.blocked_id and link = '/friends?tab=friends#r-' || new.user_id));
  -- An office that asks the client about this very technician at this moment holds the visit: it is waited for, and its question is found below; or it waits, and finds the block.
  perform 1 from public.bookings b where b.client_id in (new.user_id, new.blocked_id) and b.status not in ('done', 'cancelled')
     and exists (select 1 from public.pros p where p.id in (new.user_id, new.blocked_id) and p.id <> b.client_id and p.company_id = b.company_id)
   order by b.id for update;
  perform public.swap_over(new.blocked_id, null, null, new.user_id);
  perform public.swap_over(new.user_id, null, null, new.blocked_id);
  return null;
end;
$$;

-- A new account that has opened ten chats in a day opens no more, except with a pro who has a visit of theirs. The office of a company that has one was not meant by that: the client
-- could not ask how to pay its bill. (last text: 0106)

create or replace function public.conversations_newbie_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.peer_id is null and (new.pro_id = auth.uid()) is not true
     and not (new.company_id is not null and new.client_id is distinct from auth.uid() and public.is_company_staff(new.company_id))
     and not exists (select 1 from public.bookings b where b.client_id = new.client_id and (b.pro_id = new.pro_id or (new.pro_id is null and b.company_id = new.company_id)))
     and (select created_at from public.profiles where id = new.client_id) > now() - interval '3 days'
     and (select count(*) from public.conversations x where x.client_id = new.client_id and x.peer_id is null and x.created_at > now() - interval '24 hours'
           and not exists (select 1 from public.bookings b where b.client_id = x.client_id and (b.pro_id = x.pro_id or (x.pro_id is null and b.company_id = x.company_id)) and b.created_at <= x.created_at)) >= 10 then
    raise exception 'too many new chats today';
  end if;
  return new;
end;
$$;

-- A technician leaves the company while they are at work on a visit, and finishes it: from then on the visit is closed to them. Their question to the client, whether the photos of the job
-- may be shown, stood on in the bell and went out by email, and led to an order that does not ask any more. It goes with the end of the visit. A job that is called off ("the work was
-- not done") has nothing to show: the question goes, whoever asked it.
create or replace function public.photos_question_over() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'cancelled' or not public.open_to_tech(new.company_id, new.status, new.pro_id) then
    new.photos_asked_at := null;
    delete from public.notifications where id in (select n.id from public.notifications n where n.user_id = new.client_id and n.read_at is null and n.link = '/orders/' || new.id || '#photos'
      and n.body like '% asks to show the photos of your job on their page. %' for update skip locked); -- (one that is being read at this moment stays, as in company_remove_member)
  end if;
  return new;
end;
$$;
revoke all on function public.photos_question_over() from public, anon, authenticated;
drop trigger if exists bookings_photos_over on public.bookings;
create trigger bookings_photos_over before update of status on public.bookings for each row
  when (new.status in ('done', 'cancelled') and old.status is distinct from new.status and (new.status = 'cancelled' or new.company_id is not null) and new.photos_asked_at is not null
    and (new.photos_answered_at is null or new.photos_answered_at < new.photos_asked_at)) execute function public.photos_question_over();

-- What only the site finds out about a pro: how fast they answer, and when their license was last looked at (a date far ahead kept a license that had ended out of the
-- administrator's list). Written past the pages, a pro's own row took any answer. The functions of the site write them as before, and so does the administrator.
create or replace function public.pros_facts_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('anon', 'authenticated') and not public.is_admin() then
    new.response_minutes := case when tg_op = 'UPDATE' then old.response_minutes end;
    new.license_checked_at := case when tg_op = 'UPDATE' then old.license_checked_at end;
    new.bonded := case when tg_op = 'UPDATE' then old.bonded else false end;
  end if;
  return new;
end;
$$;
revoke all on function public.pros_facts_guard() from public, anon, authenticated;
drop trigger if exists pros_facts_guard on public.pros;
create trigger pros_facts_guard before insert or update of response_minutes, license_checked_at, bonded on public.pros for each row execute function public.pros_facts_guard();

-- The guards of a table run before its row rules, and with the eyes of the database. Who wrote a row in the name of somebody else heard from them whether that person had such a reminder
-- ("these words stand here already"), was blocked by a pro, or had asked for as many searches as one may: the rule of the table refused the row only when they had nothing to say. Now the
-- name is looked at first, with the words of that rule, as on the tables of the neighbors. (own_name_only: 0101)
do $$
declare t text[];
begin
  foreach t slice 1 in array array[['bookings', 'client_id'], ['client_ratings', 'pro_id'], ['home_reminders', 'user_id'], ['job_parts', 'pro_id'], ['lounge_posts', 'pro_id'], ['messages', 'sender_id'],
    ['posts', 'pro_id'], ['pro_contacts', 'pro_id'], ['pro_custom_services', 'pro_id'], ['pro_helpers', 'pro_id'], ['pro_photos', 'pro_id'], ['pro_snippets', 'pro_id'], ['pro_tips', 'pro_id'],
    ['problems', 'reporter_id'], ['questions', 'user_id'], ['review_reports', 'reporter_id'], ['saved_searches', 'user_id'], ['trade_requests', 'user_id']] loop
    execute format('create or replace trigger a_own_name before insert on public.%I for each row execute function public.own_name_only(%L)', t[1], t[2]);
  end loop;
end;
$$;
