-- Part 8: the public pro page names the kind of insurance an admin saw, and a price the pro set is used exactly.

-- 1. The kind of insurance document the admin saw when checking a pro: general liability, workers' compensation, or both.
--    The page then says "Liability insurance · seen Dec 2026" instead of a bare "Insurance checked" (California: an
--    "insured" claim names the kind of insurance). Only an admin sets it, like `insured` itself; it goes with `insured`.
alter table public.pros add column if not exists insurance_kind text
  check (insurance_kind in ('liability', 'workers_comp', 'both'));

create or replace function public.pro_trust_fields() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    new.insurance_claimed := coalesce(new.insured, false);
    new.insured := case when tg_op = 'INSERT' then false else old.insured end;
    new.insurance_kind := case when tg_op = 'INSERT' then null else old.insurance_kind end;
    if tg_op = 'UPDATE' then new.insurance_checked_at := old.insurance_checked_at; new.id_checked_at := old.id_checked_at; end if;
  else
    if new.id_verified and (tg_op = 'INSERT' or not old.id_verified) then new.id_checked_at := now(); end if;
    -- a new kind of insurance seen (liability, then both) is a new check: it gets today's date
    if new.insured and (tg_op = 'INSERT' or not old.insured or new.insurance_kind is distinct from old.insurance_kind) then new.insurance_checked_at := now(); end if;
    if not new.id_verified then new.id_checked_at := null; end if;
    if not new.insured then new.insurance_checked_at := null; new.insurance_kind := null; end if;
  end if;
  return new;
end;
$$;
drop trigger if exists pros_trust_fields on public.pros;
create trigger pros_trust_fields before insert or update of insured, id_verified, insurance_checked_at, id_checked_at, insurance_kind on public.pros
  for each row execute function public.pro_trust_fields();

-- 2. A price the pro set is the price: $129 stays $129 on the page, in the request and in the order (it was rounded to
--    $130 like the usual Bay Area price). Only the usual price, which is an average, is still rounded. A job the client
--    chose costs at least the pro's smallest job, as the page and the booking form say ($129 with a $300 minimum is $300).
create or replace function public.booking_price_floor(p_pro uuid, p_service text, p_photo uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select greatest(
    coalesce(
      (select ph.price from public.pro_photos ph where ph.id = p_photo and ph.pro_id = p_pro
         and ph.service_id = p_service and ph.price is not null),
      (select ps.price from public.pro_services ps where ps.pro_id = p_pro and ps.service_id = p_service and ps.active
         and ps.price is not null),
      public.round_price(coalesce((select (s.price_low + s.price_high) / 2 from public.services s where s.id = p_service), 0))),
    case when p_service is not null then coalesce((select pr.min_job from public.pros pr where pr.id = p_pro), 0) else 0 end);
$$;
revoke execute on function public.booking_price_floor(uuid, text, uuid) from public, anon, authenticated;
