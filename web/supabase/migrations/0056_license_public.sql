-- The pro page shows who holds a checked CSLB license, its classes and expiry, as on the state site.
-- Only for numbers NovaFides already verified for a pro or a verified company; the full CSLB list stays admin-only.
create or replace function public.license_public(no text)
returns table (name text, classes text[], expires date)
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(c.name2, ''), c.name), c.classes, c.expires
  from public.cslb_licenses c
  where c.license_no = no
    and (exists (select 1 from public.pros p where p.license_no = no and p.license_status = 'verified')
      or exists (select 1 from public.companies co where co.license_no = no and co.status = 'verified'));
$$;
revoke all on function public.license_public(text) from public;
grant execute on function public.license_public(text) to anon, authenticated;
