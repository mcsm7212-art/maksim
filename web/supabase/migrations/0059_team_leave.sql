-- A person leaves a company team, or the office removes them (audit: close office access when staff leave).
-- Owner can remove anyone but themself; a manager can remove technicians; anyone but the owner can leave.
-- Effects, all at once:
--   * the team row goes, so office chats, the day board and company jobs close for that person (RLS uses company_members);
--   * their pro profile stops showing the company (and the company license);
--   * open visits they had for the company go back to the office to reassign, and each client is told;
--   * reviews and job counts stay with the person (they always belonged to them).
create or replace function public.company_remove_member(cid uuid, member uuid) returns void
language plpgsql security definer set search_path = public as $$
declare my_role text; their_role text; cname text; who text; r record;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select role into their_role from public.company_members where company_id = cid and profile_id = member;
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

  for r in select id, client_id from public.bookings
           where company_id = cid and pro_id = member and status in ('assigning', 'requested', 'confirmed') loop
    update public.bookings set pro_id = null, status = 'assigning', chosen_by = 'office', swap_proposed_pro = null where id = r.id;
    insert into public.booking_events (booking_id, actor_id, type, payload)
      values (r.id, auth.uid(), 'tech_left', jsonb_build_object('from', member));
    perform public.notify(r.client_id, format('Your technician is no longer with %s. The office will assign another one and confirm the time with you. You can also cancel the visit.', cname), '/orders/' || r.id);
  end loop;
  update public.bookings set swap_proposed_pro = null where company_id = cid and swap_proposed_pro = member;

  if member = auth.uid() then
    perform public.notify(m.profile_id, format('%s left the %s team. Their open visits are back in Open jobs to reassign.', who, cname), '/business#jobs')
      from public.company_members m where m.company_id = cid and m.role in ('owner', 'manager');
  else
    perform public.notify(member, format('You are no longer on the %s team. Company jobs and office chats are closed to you. Your profile, reviews and job count stay yours.', cname), '/account');
  end if;
end;
$$;
revoke execute on function public.company_remove_member(uuid, uuid) from public, anon;
grant execute on function public.company_remove_member(uuid, uuid) to authenticated;

-- Office staff list with names (profiles are private, so the office reads names through this).
create or replace function public.company_staff_list(cid uuid)
returns table (profile_id uuid, role text, name text, joined timestamptz)
language sql stable security definer set search_path = public as $$
  select m.profile_id, m.role, coalesce(p.display_name, nullif(pr.full_name, ''), 'Team member'), m.created_at
    from public.company_members m
    join public.profiles pr on pr.id = m.profile_id
    left join public.pros p on p.id = m.profile_id
   where m.company_id = cid and public.is_company_staff(cid)
   order by m.created_at;
$$;
revoke execute on function public.company_staff_list(uuid) from public, anon;
grant execute on function public.company_staff_list(uuid) to authenticated;
