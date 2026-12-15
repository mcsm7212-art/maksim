-- Company invites, fixed after the review of the invite flow (Claude + Codex):
--  1. A pro cannot put themself into a company (that would also lend them the company's license).
--     pros.company_id changes only through accept_invite / company_remove_member, or by an admin.
--  2. An invite counts only while it is valid: checked before the sign-up form saves anything (no license bypass).
--  3. Manager invites: only the owner makes them, each for one email; the person needs no pro profile,
--     and the owner approves before office access opens.
--  4. Moving to another team: the old team is left the usual way (its open jobs go back to its office, which is told).
--  5-7. invite_status() tells the page exactly what is going on with a link, so people see a clear message.
--  After Codex's review: the owner of a company cannot be changed by staff; one technician team at a time even
--  when two links are accepted at once; a company license counts only once the company is verified; managers do
--  not see or delete manager invites.

-- 1. No self-set company on the pro profile.
drop policy if exists pros_update_self on public.pros;
create policy pros_update_self on public.pros for update using (id = auth.uid() or public.is_admin())
  with check (
    public.is_admin() or (
      license_status = (select p.license_status from public.pros p where p.id = pros.id)
      and id_verified = (select p.id_verified from public.pros p where p.id = pros.id)
      and status = (select p.status from public.pros p where p.id = pros.id)
      and company_id is not distinct from (select p.company_id from public.pros p where p.id = pros.id)
    ));
drop policy if exists pros_insert on public.pros;
create policy pros_insert on public.pros for insert with check (id = auth.uid() and status = 'pending' and company_id is null);

-- Staff edit the company page, but not who owns it (that would hand out the owner's team row and powers).
drop policy if exists companies_update on public.companies;
create policy companies_update on public.companies for update
  using (public.is_company_staff(id) or public.is_admin())
  with check (public.is_admin() or (
    status = (select c.status from public.companies c where c.id = companies.id)
    and owner_id = (select c.owner_id from public.companies c where c.id = companies.id)));

-- Team rows are added only by functions (invites), except the owner's own row when the company is created.
drop policy if exists members_owner_insert on public.company_members;
create policy members_owner_insert on public.company_members for insert
  with check (profile_id = auth.uid() and role = 'owner'
              and exists (select 1 from public.companies c where c.id = company_id and c.owner_id = auth.uid()));

-- Leaving or removing someone goes only through company_remove_member() (open jobs back to the office, people told);
-- a direct delete let a manager take the owner off the team.
drop policy if exists members_staff_delete on public.company_members;

-- 3. Manager invites are for one email and wait for the owner's answer.
alter table public.company_invites add column if not exists email text
  check (email is null or (char_length(email) <= 120 and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'));
alter table public.company_invites add column if not exists waiting boolean not null default false; -- accepted, the owner has not answered yet

create or replace function public.is_company_owner(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.company_members where company_id = cid and profile_id = auth.uid() and role = 'owner');
$$;
-- Used inside policies, which also run for visitors; false without a sign-in.
grant execute on function public.is_company_owner(uuid) to anon, authenticated;

drop policy if exists invites_staff on public.company_invites;
drop policy if exists invites_read on public.company_invites;
drop policy if exists invites_create on public.company_invites;
drop policy if exists invites_delete on public.company_invites;
-- Technician links: the whole office. Manager invites (with the invited email): the owner only.
create policy invites_read on public.company_invites for select
  using (public.is_company_staff(company_id) and (role = 'technician' or public.is_company_owner(company_id)));
create policy invites_delete on public.company_invites for delete
  using (public.is_company_staff(company_id) and (role = 'technician' or public.is_company_owner(company_id)));
-- The office (owner or manager) invites technicians; only the owner invites a manager, and names the email.
create policy invites_create on public.company_invites for insert with check (
  public.is_company_staff(company_id) and used_by is null and not waiting and opened_at is null
  and (role = 'technician' or (role = 'manager' and email is not null and public.is_company_owner(company_id))));

-- 5-7. What a link means for the person who opened it.
--   state: missing | expired | used | member (already on this team) | waiting (manager, owner not answered yet)
--          | other_office (owner or manager of another company)
--          | other_email (a manager invite for someone else) | valid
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
    when mine is not null then 'member'
    when inv.used_by is not null then 'used'
    when inv.expires_at < now() then 'expired'
    when office then 'other_office'
    when inv.role = 'manager' and lower(coalesce(inv.email, '')) <> lower(coalesce(myemail, '')) then 'other_email'
    else 'valid' end;
  return jsonb_build_object('state', st, 'company', cname, 'role', inv.role, 'my_role', mine, 'other_company', other,
                            'expires', inv.expires_at, 'has_pro', exists (select 1 from public.pros where id = uid));
end;
$$;
revoke execute on function public.invite_status(text) from public, anon;
grant execute on function public.invite_status(text) to authenticated;

-- A technician is on one team at a time (also guards two links accepted at once), and a person runs one office.
create unique index if not exists company_members_one_tech on public.company_members (profile_id) where role = 'technician';
create unique index if not exists company_members_one_office on public.company_members (profile_id) where role in ('owner', 'manager');

-- Team members read their own company even while it is being checked (technicians are not office staff).
-- Checked through a function: a plain subquery on company_members would loop back through members_read into companies.
create or replace function public.is_company_member(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.company_members where company_id = cid and profile_id = auth.uid());
$$;
-- Policies run for visitors too (public company pages), so anon may call it; it is false without a sign-in.
grant execute on function public.is_company_member(uuid) to anon, authenticated;
drop policy if exists companies_member_read on public.companies;
create policy companies_member_read on public.companies for select using (public.is_company_member(id));

-- The admin switches on own jobs that waited for a license (the pro's own rule allowed only the pro to change them).
drop policy if exists pcs_admin on public.pro_custom_services;
create policy pcs_admin on public.pro_custom_services for update using (public.is_admin()) with check (public.is_admin());

-- Accept a link. Technician: joins at once (leaving another team first). Manager: waits for the owner.
create or replace function public.accept_invite(invite_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare inv public.company_invites; uid uuid := auth.uid(); st text; cname text; who text; old uuid;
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
  perform 1 from public.pros where id = uid for update;
  if not found then raise exception 'invite needs a pro profile'; end if;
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
revoke execute on function public.accept_invite(text) from public, anon;
grant execute on function public.accept_invite(text) to authenticated;

-- The owner's answer to a manager who accepted an invite.
create or replace function public.answer_manager(invite_code text, yes boolean) returns void
language plpgsql security definer set search_path = public as $$
declare inv public.company_invites; cname text;
begin
  select * into inv from public.company_invites where code = invite_code for update;
  if inv.code is null or not inv.waiting then raise exception 'nothing to answer'; end if;
  if not public.is_company_owner(inv.company_id) then raise exception 'not allowed'; end if;
  update public.company_invites set waiting = false where code = invite_code;
  select name into cname from public.companies where id = inv.company_id;
  if yes then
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
revoke execute on function public.answer_manager(text, boolean) from public, anon;
grant execute on function public.answer_manager(text, boolean) to authenticated;

-- Managers waiting for the owner's answer, with their names (profiles are private).
create or replace function public.company_waiting_managers(cid uuid)
returns table (code text, name text, email text, at timestamptz)
language sql stable security definer set search_path = public as $$
  select i.code, coalesce(nullif(pr.full_name, ''), 'New manager'), i.email, i.created_at
    from public.company_invites i join public.profiles pr on pr.id = i.used_by
   where i.company_id = cid and i.waiting and public.is_company_owner(cid)
   order by i.created_at;
$$;
revoke execute on function public.company_waiting_managers(uuid) from public, anon;
grant execute on function public.company_waiting_managers(uuid) to authenticated;

-- Own jobs of $1,000+: a company counts only with its verified license (pro_license_no), not any team membership.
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
  if coalesce(new.price, 0) >= 1000 and public.pro_license_no(new.pro_id) is null then
    if coalesce(lic, '') = '' and co is null then raise exception 'license needed: jobs of $1,000 or more need a CSLB license'; end if;
    new.needs_approval := true;
  elsif not public.is_admin() then
    new.needs_approval := false;
  end if;
  return new;
end;
$$;
