-- "Ask for a job like this": the request remembers which work photo the client started from,
-- so the pro sees that photo (and its title and price) in the order.
alter table public.bookings add column if not exists ref_photo_id uuid references public.pro_photos(id) on delete set null;

-- Only a photo of the same pro is kept; anything else is dropped quietly.
create or replace function public.booking_ref_photo() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.ref_photo_id is not null and (new.pro_id is null
     or not exists (select 1 from public.pro_photos where id = new.ref_photo_id and pro_id = new.pro_id)) then
    new.ref_photo_id := null;
  end if;
  return new;
end;
$$;
drop trigger if exists bookings_ref_photo on public.bookings;
create trigger bookings_ref_photo before insert on public.bookings
  for each row execute function public.booking_ref_photo();
