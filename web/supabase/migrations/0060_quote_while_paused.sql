-- A pause stops NEW requests. A quote the pro already sent is their own offer: the client can still accept it
-- (bots: "accept a quote" failed with "this pro is not taking new jobs" after the pro paused).
create or replace function public.booking_needs_open_pro() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.pro_id is not null and exists (select 1 from public.pros where id = new.pro_id and is_demo) then
    raise exception 'demo profile: this is an example profile and cannot be booked';
  end if;
  if new.pro_id is not null and not public.pro_accepting(new.pro_id)
     and not (new.quote_id is not null and exists (
       select 1 from public.quotes q
        where q.id = new.quote_id and q.pro_id = new.pro_id and q.client_id = new.client_id and q.status = 'sent')) then
    raise exception 'pro not accepting: this pro is not taking new jobs right now';
  end if;
  return new;
end;
$$;
