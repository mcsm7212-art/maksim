-- 0107: small things of a team, and the name of the job in a review.
--   1. "Their open visits are back in Open jobs" is said only when there were visits (a manager who left had none).
--   2. The owner can make a technician of the team a manager with the manager link: before, the person had to be removed from
--      the team first, and their visits went back to the office. Their pro page stays on the team, so their visits stay theirs.
--   3. A person whom the owner declined reads that, not "already used".
--   4. A manager who waits for the owner's answer is told so on every device (the page knew it only from a cookie).
--   5. A review of the pro's own job, or of a job started from a work photo, says which job it was; it said "Service".

alter table public.company_invites add column if not exists declined_at timestamptz;

create or replace function public.company_remove_member(cid uuid, member uuid) returns void
language plpgsql security definer set search_path = public as $$
declare my_role text; their_role text; cname text; who text; r record; back int := 0;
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

  delete from public.company_members where company_id = cid and profile_id = member;
  update public.pros set company_id = null where id = member and company_id = cid;

  -- Their open visits and the proposals of them are locked after their row (office_assign and answer_swap take the
  -- technician's row before the visit too, so one waits for the other), all in one go and in a fixed order: two people
  -- leaving at once never each hold a visit the other needs. A job the client cancels at this moment stays cancelled.
  perform 1 from public.bookings where company_id = cid
     and ((pro_id = member and status in ('assigning', 'needs_time', 'requested', 'confirmed')) or swap_proposed_pro = member)
   order by id for update;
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
  update public.bookings set swap_proposed_pro = null where company_id = cid and swap_proposed_pro = member;

  if member = auth.uid() then
    perform public.notify(m.profile_id, format(case when back > 0 then '%s left the %s team. Their open visits are back in Open jobs to reassign.' else '%s left the %s team.' end, who, cname),
        case when back > 0 then '/business#jobs' else '/business/team' end)
      from public.company_members m where m.company_id = cid and m.role in ('owner', 'manager');
  else
    perform public.notify(member, format(case when exists (select 1 from public.pros where id = member)
        then 'You are no longer on the %s team. Company jobs and office chats are closed to you. Your profile, reviews and job count stay yours.'
        else 'You are no longer on the %s team. Company jobs and office chats are closed to you.' end, cname), '/account');
  end if;
end;
$$;

-- What a link means for the person who opened it (copy of 0071 with 2 and 3 above).
create or replace function public.invite_status(invite_code text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare inv public.company_invites; uid uuid := auth.uid(); cname text; mine text; other text; myemail text; st text; office boolean;
begin
  select * into inv from public.company_invites where code = invite_code;
  if inv.code is null then return jsonb_build_object('state', 'missing'); end if;
  select name into cname from public.companies where id = inv.company_id;
  select role into mine from public.company_members where company_id = inv.company_id and profile_id = uid;
  select c.name into other from public.pros p join public.companies c on c.id = p.company_id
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
  return jsonb_build_object('state', st, 'company', cname, 'role', inv.role, 'my_role', mine, 'other_company', other,
                            'expires', inv.expires_at, 'has_pro', exists (select 1 from public.pros where id = uid));
end;
$$;

create or replace function public.answer_manager(invite_code text, yes boolean) returns void
language plpgsql security definer set search_path = public as $$
declare inv public.company_invites; cname text;
begin
  select * into inv from public.company_invites where code = invite_code for update;
  if inv.code is null or not inv.waiting then raise exception 'nothing to answer'; end if;
  if not public.is_company_owner(inv.company_id) then raise exception 'not allowed'; end if;
  update public.company_invites set waiting = false, declined_at = case when yes then null else now() end where code = invite_code;
  select name into cname from public.companies where id = inv.company_id;
  if yes then
    perform 1 from public.pros where id = inv.used_by for no key update;
    -- One office per person: they may have been approved by another company in the meantime.
    if exists (select 1 from public.company_members where profile_id = inv.used_by and role in ('owner', 'manager') and company_id <> inv.company_id) then
      raise exception 'already in another office';
    end if;
    -- If they joined as a technician meanwhile, they become the manager (the owner's row is never touched).
    insert into public.company_members (company_id, profile_id, role) values (inv.company_id, inv.used_by, 'manager')
      on conflict (company_id, profile_id) do update set role = 'manager' where public.company_members.role = 'technician';
    if not exists (select 1 from public.company_members where company_id = inv.company_id and profile_id = inv.used_by and role = 'manager') then
      raise exception 'could not make them a manager';
    end if;
    perform public.notify(inv.used_by, format('You are now a manager at %s. The office is open to you.', cname), '/business');
  else
    perform public.notify(inv.used_by, format('The owner of %s declined the manager invite.', cname), '/account');
  end if;
end;
$$;

-- The company whose owner has not answered this person's yes to a manager invite yet.
create or replace function public.my_waiting_office() returns text
language sql stable security definer set search_path = public as $$
  select c.name from public.company_invites i join public.companies c on c.id = i.company_id
   where i.used_by = auth.uid() and i.waiting order by i.created_at desc limit 1;
$$;
revoke execute on function public.my_waiting_office() from public, anon;
grant execute on function public.my_waiting_office() to authenticated;

-- The job of a review as the pro's own page names it: the title of the work photo the client started from, or the job of the
-- pro's own list. Never the title of a quote: that is between the client and the pro. A catalog job has its service_id.
create or replace function public.review_job(public.reviews) returns text
language sql stable security definer set search_path = public as $$
  select nullif(btrim(coalesce(nullif(btrim(ph.title), ''), b.own_job)), '')
    from public.reviews r join public.bookings b on b.id = r.booking_id left join public.pro_photos ph on ph.id = b.ref_photo_id
   where r.id = $1.id;
$$;
revoke execute on function public.review_job(public.reviews) from public;
grant execute on function public.review_job(public.reviews) to anon, authenticated;

notify pgrst, 'reload schema';
