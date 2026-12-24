-- Part 9, package 6: the client's protection.
-- 1. A report about behavior is seen only by the NovaFides team and by the person who wrote it, not by the other side of
--    the job (it used to be shown to both), and the other side is not told about it.
-- 2. The NovaFides team reads the chat of a job with a problem report (the report form says so), through one function
--    for admins only; the chats stay closed to admins otherwise.
-- 3. Once the client confirmed the job, the warranty can only be made longer (a pro could shorten it after the fact).
-- 4. The client of a job sees what was installed on it also when the pro is not checked yet (the order page and My home).
-- 5. A client closes their own account: their name, email, phone and personal lists are removed, sign-in stops; the
--    jobs and the bills as issued stay with the pros (their business and tax records), reviews stay under
--    "Former client". Pro and company accounts are closed through support (a public page, team and clients).

-- 1. Behavior reports
drop policy if exists problems_read on public.problems;
create policy problems_read on public.problems for select using (
  reporter_id = auth.uid() or public.is_admin() or (public.is_booking_party(booking_id) and kind <> 'behavior'));

create or replace function public.problem_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare b public.bookings;
begin
  if tg_op = 'INSERT' then
    -- before the insert: five already sent in a day means this sixth one is refused
    if (select count(*) from public.problems where reporter_id = new.reporter_id and created_at > now() - interval '1 day') >= 5 then
      raise exception 'problem limit: 5 per day';
    end if;
    select * into b from public.bookings where id = new.booking_id;
    perform public.notify(p.id, 'New problem report on a job.', '/admin') from public.profiles p where p.role = 'admin';
    -- the other side hears about a report on the job, but not about one on their behavior (only the team sees that)
    if new.kind <> 'behavior' then
      perform public.notify(x, 'A problem was reported on your job. The NovaFides team will help.', '/orders/' || new.booking_id)
        from unnest(array[b.client_id, b.pro_id]) x where x is not null and x <> new.reporter_id;
    end if;
  elsif new.status = 'resolved' and old.status = 'open' then
    new.resolved_at := now();
    perform public.notify(new.reporter_id, 'Your problem report was answered.', '/orders/' || new.booking_id);
  end if;
  return new;
end;
$$;

-- 2. The chat of a reported job, for the NovaFides team: the job's own chat and the client's chat with its pro or company
--    (newest 300 messages; the page shows them oldest first).
create or replace function public.admin_problem_chat(p_id uuid)
returns table (at timestamptz, who text, body text, photo_url text)
language plpgsql stable security definer set search_path = public as $$
declare b public.bookings;
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  select bk.* into b from public.problems pr join public.bookings bk on bk.id = pr.booking_id where pr.id = p_id;
  if b.id is null then return; end if;
  return query
    select m.created_at, case when m.auto then 'auto' when m.sender_id = b.client_id then 'client' else 'pro' end, m.body, m.photo_url
      from public.messages m join public.conversations c on c.id = m.conversation_id
     where c.peer_id is null and c.client_id = b.client_id
       and (c.booking_id = b.id or (b.pro_id is not null and c.pro_id = b.pro_id) or (b.company_id is not null and c.company_id = b.company_id))
     order by m.created_at desc limit 300;
end;
$$;
revoke all on function public.admin_problem_chat(uuid) from public, anon;
grant execute on function public.admin_problem_chat(uuid) to authenticated;

-- 3. The warranty after the client confirmed: only longer
create or replace function public.set_warranty(b_id uuid, days int) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings;
begin
  select * into b from public.bookings where id = b_id for update;
  -- the signed-in checks of 0069 stay as they were: the job's pro or its company's staff, and an unknown answer counts as no
  if b.id is null or auth.uid() is null
     or not coalesce(b.pro_id = auth.uid() or (b.company_id is not null and public.is_company_staff(b.company_id)), false) then raise exception 'not your job'; end if;
  if b.status not in ('in_progress', 'done') then raise exception 'the job has not started'; end if;
  if days is null or days < 0 or days > 3650 then raise exception 'bad warranty'; end if;
  if b.client_confirmed_at is not null and days < coalesce(b.warranty_days, 0) then raise exception 'warranty can only be extended'; end if;
  update public.bookings set warranty_days = days where id = b_id;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'warranty', jsonb_build_object('days', days));
end;
$$;
grant execute on function public.set_warranty(uuid, int) to authenticated;

-- 4. Installed parts: the job's client reads them too
drop policy if exists job_parts_read on public.job_parts;
create policy job_parts_read on public.job_parts for select using (
  pro_id = auth.uid() or public.is_admin() or public.is_verified_pro(pro_id)
  or exists (select 1 from public.bookings b where b.id = booking_id and b.client_id = auth.uid()));

-- 5. Closing a client account. The site checks the email code first (it signs in again with it), then calls this.
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public, auth as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not signed in'; end if;
  if exists (select 1 from public.pros where id = uid) or exists (select 1 from public.company_members where profile_id = uid)
     or exists (select 1 from public.companies where owner_id = uid) or exists (select 1 from public.profiles where id = uid and role in ('admin', 'pro', 'company')) then
    raise exception 'account: pro or company';
  end if;
  if exists (select 1 from public.bookings where client_id = uid and status not in ('done', 'cancelled')) then raise exception 'account: open orders'; end if;
  if exists (select 1 from public.invoices where client_id = uid and status = 'sent' and client_paid_at is null) then raise exception 'account: unpaid bills'; end if;

  -- what only this person needs: removed
  delete from public.pro_saves where user_id = uid;
  delete from public.pro_lists where user_id = uid;
  delete from public.home_reminders where user_id = uid;
  delete from public.notifications where user_id = uid;
  delete from public.saved_searches where user_id = uid;
  delete from public.neighbor_settings where user_id = uid;
  delete from public.neighbor_blocks where user_id = uid or blocked_id = uid;
  delete from public.user_blocks where user_id = uid or blocked_id = uid;
  delete from public.answer_votes where user_id = uid;
  delete from public.post_likes where user_id = uid;
  delete from public.review_helpful where user_id = uid;
  delete from public.trade_requests where user_id = uid;
  delete from public.work_requests where client_id = uid;
  delete from public.client_projects where client_id = uid;
  -- what pros wrote about this client for themselves (notes, how the client was to work with)
  delete from public.pro_client_notes where client_id = uid;
  delete from public.client_ratings where client_id = uid;
  -- the full address of each job (the client's own copy; a pro keeps what the job showed them)
  delete from public.booking_address a using public.bookings b where b.id = a.booking_id and b.client_id = uid;
  -- the request photos and question photos (the files themselves are removed by the site before this call)
  update public.bookings set photos = '{}' where client_id = uid and photos <> '{}';
  update public.questions set photos = '{}' where user_id = uid and photos <> '{}';

  -- words this person wrote for others stay, under "Former client" (honest reviews are never removed)
  update public.reviews set author_name = 'Former client' where client_id = uid;
  update public.outside_reviews set author_name = 'Former client' where client_id = uid;
  update public.questions set author_name = 'Former client' where user_id = uid;
  update public.post_comments set author_name = 'Former client', author_slug = null where user_id = uid;
  update public.profiles set full_name = 'Former client', phone = null, email_notify = false, quiet_from = null, quiet_to = null where id = uid;

  -- sign-in: no email or phone left, blocked for good, every session ended
  update auth.users set email = 'deleted-' || uid::text || '@deleted.novafides.invalid', phone = null, email_change = '', phone_change = '',
         raw_user_meta_data = '{}'::jsonb, banned_until = '2999-01-01 00:00:00+00' where id = uid;
  delete from auth.identities where user_id = uid;
  delete from auth.one_time_tokens where user_id = uid;
  delete from auth.refresh_tokens where user_id = uid::text;
  delete from auth.sessions where user_id = uid;
end;
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
