-- 0089: the visit fee is the pro's own choice.
-- Every profile carried $95 that nobody had chosen: it was the column's default and no form asked for it, but clients
-- saw it on the card, on the profile, in Compare and in the booking form. Now an empty fee means "the pro has not said",
-- and the pro sets it in the terms for clients, next to the smallest job. 0 = the visit is free.
alter table public.pros alter column trip_fee drop default;
alter table public.pros alter column trip_fee drop not null;
update public.pros set trip_fee = null where trip_fee = 95;
alter table public.pros drop constraint if exists pros_trip_fee_range;
alter table public.pros add constraint pros_trip_fee_range check (trip_fee is null or trip_fee between 0 and 1000);

-- The same call as before (0048, 0078) with the visit fee; the old one stays for a page opened before the change.
create or replace function public.set_pro_terms(reply text, smallest int, visit numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  if visit is not null and (visit < 0 or visit > 1000) then raise exception 'visit fee is out of range'; end if;
  perform public.set_pro_terms(reply, smallest);
  update public.pros set trip_fee = round(visit, 2) where id = auth.uid();
end;
$$;
revoke all on function public.set_pro_terms(text, int, numeric) from public, anon;
grant execute on function public.set_pro_terms(text, int, numeric) to authenticated;
