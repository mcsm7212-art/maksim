-- Booking notifications that were missing.
-- The client hears that the request went out and when the pro confirms the visit (the order page promised it);
-- both sides hear about a cancel; the pro's alert names the client and the time and opens the order (it opened the
-- account page and said only "New booking request."). An accepted quote already tells the pro "… accepted your
-- quote", so its booking (status needs_time) gets no second alert.
-- Times are written as Pacific wall-clock "YYYY-MM-DD HH24:MI"; the site shows them in the reader's language
-- (web/lib/notes.ts). Emails follow from notifications_email: every link here starts with /orders/ or /business.

create or replace function public.pacific_stamp(t timestamptz) returns text
language sql stable set search_path = public as $$
  select to_char(t at time zone 'America/Los_Angeles', 'YYYY-MM-DD HH24:MI');
$$;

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
    perform public.notify(m.profile_id, case when new.pro_id is null then 'New visit request: assign a technician.' else 'New booking for your technician.' end, '/business')
      from public.company_members m where m.company_id = new.company_id and m.role in ('owner', 'manager');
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

create or replace function public.set_booking_status(b_id uuid, new_status text) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; who text; txt text;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or auth.uid() is null
     or not coalesce(b.pro_id = auth.uid() or (b.company_id is not null and public.is_company_staff(b.company_id))
          or (b.client_id = auth.uid() and new_status = 'cancelled'), false) then
    raise exception 'not allowed';
  end if;
  if new_status not in ('confirmed', 'on_the_way', 'in_progress', 'done', 'cancelled') then raise exception 'bad status'; end if;
  -- A finished or cancelled job stays closed: it cannot be opened again, and "done" counts once in the pro's
  -- job count (marking it done again added another job every time).
  if b.status in ('done', 'cancelled') then raise exception 'this job is closed'; end if;
  if b.status = 'needs_time' and new_status <> 'cancelled' then raise exception 'the client has not picked a time yet'; end if;
  update public.bookings set status = new_status, done_at = case when new_status = 'done' then now() else done_at end,
    swap_proposed_pro = case when new_status in ('done', 'cancelled') then null else swap_proposed_pro end where id = b_id;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'status', jsonb_build_object('status', new_status));
  if new_status = 'done' and b.service_id is not null and b.pro_id is not null then
    perform set_config('nf.trusted', '1', true);
    insert into public.pro_services (pro_id, service_id, jobs_count) values (b.pro_id, b.service_id, 1)
      on conflict (pro_id, service_id) do update set jobs_count = public.pro_services.jobs_count + 1;
    perform set_config('nf.trusted', '', true);
  end if;
  -- Who acted, as the other side should read it: the pro by name, an office by the company name.
  who := case when auth.uid() = b.client_id then public.public_name(b.client_id)
              when b.pro_id is not null and auth.uid() = b.pro_id then public.public_name(b.pro_id)
              else coalesce((select name from public.companies where id = b.company_id), public.public_name(auth.uid())) end;
  if new_status = 'confirmed' and b.status <> 'confirmed' then
    perform public.notify(b.client_id, case when b.starts_at is null then format('%s confirmed your visit.', who)
      else format('%s confirmed your visit for %s.', who, public.pacific_stamp(b.starts_at)) end, '/orders/' || b_id);
  end if;
  if new_status = 'cancelled' then
    if auth.uid() = b.client_id then
      txt := case when b.starts_at is null then format('%s cancelled the request.', who)
                  else format('%s cancelled the visit for %s.', who, public.pacific_stamp(b.starts_at)) end;
      if b.pro_id is not null then perform public.notify(b.pro_id, txt, '/orders/' || b_id); end if;
      if b.company_id is not null then
        perform public.notify(m.profile_id, txt, '/business') from public.company_members m
          where m.company_id = b.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from b.pro_id;
      end if;
    else
      perform public.notify(b.client_id, case when b.starts_at is null then format('%s cancelled your request. You can pick another pro.', who)
        else format('%s cancelled your visit for %s. You can pick another pro.', who, public.pacific_stamp(b.starts_at)) end, '/orders/' || b_id);
    end if;
  end if;
  if new_status = 'on_the_way' then perform public.notify(b.client_id, 'Your pro is on the way.', '/orders/' || b_id); end if;
  if new_status = 'done' and b.pro_id is null then perform public.notify(b.client_id, 'The job is marked done. Please confirm.', '/orders/' || b_id); end if;
end;
$$;
