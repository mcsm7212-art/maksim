-- Invite stages for the company office: link created → the person signed in with it → joined → verified.
-- "Signed in with it" is marked only for a signed-in person, so link previews in messengers do not count as a visit.
alter table public.company_invites add column if not exists opened_at timestamptz;

create or replace function public.invite_opened(invite_code text)
returns void language sql security definer set search_path = public as $$
  update public.company_invites set opened_at = now()
  where code = invite_code and opened_at is null and used_by is null and expires_at > now() and auth.uid() is not null;
$$;
revoke all on function public.invite_opened(text) from public;
grant execute on function public.invite_opened(text) to authenticated;
