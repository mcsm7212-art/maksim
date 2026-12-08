-- Moderation journal: every decision made in the admin page is written down and cannot be edited or erased

create table if not exists public.admin_log (
  id bigint generated always as identity primary key,
  admin_id uuid not null default auth.uid() references public.profiles (id),
  action text not null check (char_length(action) between 2 and 80),
  target text not null default '' check (char_length(target) <= 200),
  note text check (char_length(note) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists admin_log_created_idx on public.admin_log (created_at desc);
alter table public.admin_log enable row level security;
drop policy if exists admin_log_read on public.admin_log;
create policy admin_log_read on public.admin_log for select using (public.is_admin());
drop policy if exists admin_log_insert on public.admin_log;
create policy admin_log_insert on public.admin_log for insert with check (public.is_admin() and admin_id = auth.uid());
-- no update and no delete policy: the journal only grows
grant select, insert on public.admin_log to authenticated;
