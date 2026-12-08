-- "Pass the job": a pro who cannot take a job suggests a colleague; nothing moves until the client agrees

create table if not exists public.handoffs (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  client_id uuid not null references public.profiles (id) on delete cascade,
  from_pro uuid not null references public.pros (id) on delete cascade,
  to_pro uuid not null references public.pros (id) on delete cascade,
  note text not null default '' check (char_length(note) <= 600),
  status text not null default 'asked' check (status in ('asked', 'agreed', 'declined', 'withdrawn')),
  new_conversation_id uuid references public.conversations (id) on delete set null,
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  check (from_pro <> to_pro)
);
create unique index if not exists handoffs_one_open on public.handoffs (conversation_id) where status = 'asked';
create index if not exists handoffs_client_idx on public.handoffs (client_id);
alter table public.handoffs enable row level security;
drop policy if exists handoffs_read on public.handoffs;
-- the colleague sees it only after the client said yes
create policy handoffs_read on public.handoffs for select using (
  client_id = auth.uid() or from_pro = auth.uid() or (to_pro = auth.uid() and status = 'agreed') or public.is_admin());
grant select on public.handoffs to authenticated;

create or replace function public.offer_handoff(conv uuid, colleague uuid, words text) returns uuid
language plpgsql security definer set search_path = public as $$
declare c public.conversations; h uuid; w text := left(btrim(coalesce(words, '')), 600);
begin
  select * into c from public.conversations where id = conv and pro_id = auth.uid() and company_id is null and peer_id is null;
  if c.id is null then raise exception 'not your client chat'; end if;
  if colleague = auth.uid() or not public.is_verified_pro(colleague) then raise exception 'pick a verified colleague'; end if;
  if not exists (select 1 from public.pro_contacts where pro_id = auth.uid() and colleague_id = colleague) then raise exception 'add this pro to your colleagues first'; end if;
  if colleague = c.client_id then raise exception 'pick a verified colleague'; end if;
  if public.bad_text(w) then raise exception 'please keep it polite'; end if;
  if (select count(*) from public.handoffs where from_pro = auth.uid() and created_at > now() - interval '1 day') >= 10 then raise exception 'handoff limit: 10 per day'; end if;
  if exists (select 1 from public.handoffs where conversation_id = conv and status = 'asked') then raise exception 'already waiting for the client'; end if;
  insert into public.handoffs (conversation_id, client_id, from_pro, to_pro, note) values (conv, c.client_id, auth.uid(), colleague, w) returning id into h;
  insert into public.notifications (user_id, body, link)
  values (c.client_id, public.public_name(auth.uid()) || ' cannot take your job and suggests ' || public.public_name(colleague) || '. Your answer is needed.', '/messages/' || conv);
  return h;
end;
$$;

create or replace function public.withdraw_handoff(h uuid) returns void
language sql security definer set search_path = public as $$
  update public.handoffs set status = 'withdrawn', answered_at = now() where id = h and from_pro = auth.uid() and status = 'asked';
$$;

-- the client answers; on "yes" a chat with the colleague opens and carries the note
create or replace function public.answer_handoff(h uuid, yes boolean) returns uuid
language plpgsql security definer set search_path = public as $$
declare r public.handoffs; nc uuid; me text := public.public_name(auth.uid());
begin
  select * into r from public.handoffs where id = h and client_id = auth.uid() and status = 'asked' for update;
  if r.id is null then raise exception 'nothing to answer'; end if;
  if not coalesce(yes, false) then
    update public.handoffs set status = 'declined', answered_at = now() where id = h;
    insert into public.notifications (user_id, body, link) values (r.from_pro, me || ' prefers not to be passed to a colleague.', '/messages/' || r.conversation_id);
    return null;
  end if;
  if not public.is_verified_pro(r.to_pro) then raise exception 'this pro is not available any more'; end if;
  select id into nc from public.conversations where client_id = auth.uid() and pro_id = r.to_pro and company_id is null and peer_id is null limit 1;
  if nc is null then
    insert into public.conversations (client_id, pro_id) values (auth.uid(), r.to_pro) returning id into nc;
  end if;
  insert into public.messages (conversation_id, sender_id, body)
  values (nc, auth.uid(), 'Passed on by ' || public.public_name(r.from_pro) || case when r.note <> '' then ': ' || r.note else '.' end);
  update public.handoffs set status = 'agreed', answered_at = now(), new_conversation_id = nc where id = h;
  insert into public.notifications (user_id, body, link) values
    (r.from_pro, me || ' agreed: the job goes to ' || public.public_name(r.to_pro) || '.', '/messages/' || r.conversation_id),
    (r.to_pro, public.public_name(r.from_pro) || ' passed you a job. The client agreed and is waiting for your answer.', '/messages/' || nc);
  return nc;
end;
$$;

revoke all on function public.offer_handoff(uuid, uuid, text), public.withdraw_handoff(uuid), public.answer_handoff(uuid, boolean) from public, anon;
grant execute on function public.offer_handoff(uuid, uuid, text), public.withdraw_handoff(uuid), public.answer_handoff(uuid, boolean) to authenticated;
