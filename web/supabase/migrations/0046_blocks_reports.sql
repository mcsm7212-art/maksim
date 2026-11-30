-- Block and report from any chat. A blocked person cannot write to the one who blocked them or open a new chat
-- with them; they only see that the message was not sent. Reports go to the admin.
create table if not exists public.user_blocks (
  user_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, blocked_id), check (user_id <> blocked_id)
);
alter table public.user_blocks enable row level security;
drop policy if exists user_blocks_own on public.user_blocks;
create policy user_blocks_own on public.user_blocks for all using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, delete on public.user_blocks to authenticated;

-- The other person in a chat (null for a chat with a company office).
create or replace function public.chat_other(cid uuid, me uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select case when c.client_id = me then coalesce(c.peer_id, c.pro_id) else c.client_id end
  from public.conversations c where c.id = cid and (c.client_id = me or c.pro_id = me or c.peer_id = me);
$$;
revoke all on function public.chat_other(uuid, uuid) from public, anon;
grant execute on function public.chat_other(uuid, uuid) to authenticated;

create or replace function public.messages_block_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare other uuid := public.chat_other(new.conversation_id, new.sender_id);
begin
  if other is not null and exists (select 1 from public.user_blocks b where b.user_id = other and b.blocked_id = new.sender_id) then
    raise exception 'not accepting messages';
  end if;
  return new;
end;
$$;
drop trigger if exists messages_block_guard on public.messages;
create trigger messages_block_guard before insert on public.messages for each row execute function public.messages_block_guard();

create or replace function public.conversations_block_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.user_blocks b where b.blocked_id = new.client_id and b.user_id in (new.pro_id, new.peer_id)) then
    raise exception 'not accepting messages';
  end if;
  return new;
end;
$$;
drop trigger if exists conversations_block_guard on public.conversations;
create trigger conversations_block_guard before insert on public.conversations for each row execute function public.conversations_block_guard();

create table if not exists public.user_reports (
  id bigint generated always as identity primary key,
  reporter_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  target_id uuid not null references public.profiles (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete set null,
  kind text not null check (kind in ('rude', 'spam', 'scam', 'unsafe', 'other')),
  body text not null default '' check (char_length(body) <= 1000),
  status text not null default 'open' check (status in ('open', 'closed')),
  resolution text check (char_length(resolution) <= 500),
  created_at timestamptz not null default now(),
  check (reporter_id <> target_id)
);
alter table public.user_reports enable row level security;
drop policy if exists user_reports_read on public.user_reports;
create policy user_reports_read on public.user_reports for select using (reporter_id = auth.uid() or public.is_admin());
drop policy if exists user_reports_insert on public.user_reports;
-- only about the other person of a chat I am in, at most 5 open reports at a time
create policy user_reports_insert on public.user_reports for insert with check (
  reporter_id = auth.uid() and conversation_id is not null and target_id = public.chat_other(conversation_id, auth.uid())
  and (select count(*) from public.user_reports r where r.reporter_id = auth.uid() and r.status = 'open') < 5);
drop policy if exists user_reports_admin on public.user_reports;
create policy user_reports_admin on public.user_reports for update using (public.is_admin()) with check (public.is_admin());
grant select, insert, update on public.user_reports to authenticated;
