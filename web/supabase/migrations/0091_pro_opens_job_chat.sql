-- 0091: the pro opens the chat with the client of their own open job, and "My clients" adds up only the pro's prices.
-- A quote goes out in a chat, and only the client could start one. A request from the booking form comes without a chat,
-- so the client read "the price comes in the quote" while the pro had no way to send it.

-- The chat of my open job: the one I already have with its client, else a new one. The client asked for this pro, so the
-- pro does not write to a stranger, and the client hears nothing before the first message.
create or replace function public.open_job_chat(b_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare b public.bookings; cid uuid;
begin
  select * into b from public.bookings where id = b_id;
  if auth.uid() is null or b.id is null or b.pro_id is distinct from auth.uid() or b.client_id = b.pro_id then raise exception 'not your job'; end if;
  if b.status in ('done', 'cancelled') then raise exception 'this job is closed'; end if;
  -- The client of a company's visit talks with its office (0088): the technician on it opens no chat of their own.
  if b.company_id is not null then raise exception 'company job: its client writes to the office'; end if;
  select c.id into cid from public.conversations c where c.client_id = b.client_id and c.pro_id = b.pro_id and c.company_id is null and c.peer_id is null;
  if cid is not null then return cid; end if;
  -- A profile that was not approved takes no new visit (0088), so a request it cannot confirm opens no chat. A visit
  -- agreed before that goes on, with its chat.
  if b.status = 'requested' and exists (select 1 from public.pros p where p.id = b.pro_id and p.status = 'suspended') then
    raise exception 'page not approved: this profile takes no new visits now';
  end if;
  -- Blocked, either way. The table's own guard asks only whether the pro blocked the client, because until now only the
  -- client opened a chat. The pro hears the same words as when a message is refused, never "the client blocked you".
  if exists (select 1 from public.user_blocks u where u.user_id = b.client_id and u.blocked_id = b.pro_id) then raise exception 'not accepting messages'; end if;
  if exists (select 1 from public.user_blocks u where u.user_id = b.pro_id and u.blocked_id = b.client_id) then raise exception 'you blocked this client'; end if;
  insert into public.conversations (client_id, pro_id) values (b.client_id, b.pro_id) on conflict do nothing returning id into cid;
  -- A second tap, or the client writing at the same moment, made it first: the same chat for both.
  if cid is null then
    select c.id into cid from public.conversations c where c.client_id = b.client_id and c.pro_id = b.pro_id and c.company_id is null and c.peer_id is null;
  end if;
  return cid;
end;
$$;
revoke all on function public.open_job_chat(uuid) from public, anon;
grant execute on function public.open_job_chat(uuid) to authenticated;

-- The brake on new accounts (0048: 10 new chats a day) is for the person who opens them: a pro who answers a job of a
-- new client is not stopped by the chats that client opened, and a chat with a pro whom the client had already asked for a
-- job (the pro may have opened it) is not one of the ten.
create or replace function public.conversations_newbie_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.peer_id is null and (new.pro_id = auth.uid()) is not true
     and not exists (select 1 from public.bookings b where b.client_id = new.client_id and b.pro_id = new.pro_id)
     and (select created_at from public.profiles where id = new.client_id) > now() - interval '3 days'
     and (select count(*) from public.conversations x where x.client_id = new.client_id and x.peer_id is null and x.created_at > now() - interval '24 hours'
           and not exists (select 1 from public.bookings b where b.client_id = x.client_id and b.pro_id = x.pro_id and b.created_at <= x.created_at)) >= 10 then
    raise exception 'too many new chats today';
  end if;
  return new;
end;
$$;

-- "My clients" (0049) added the usual price of the area to what a client brought when the pro never named one (0090).
-- Now only a number of the pro's counts: a quote's total, or the pro's own price.
create or replace function public.pro_clients()
returns table (client_id uuid, name text, jobs int, done int, last_day date, total numeric, note text, conv uuid)
language sql stable security definer set search_path = public as $$
  select b.client_id, coalesce(nullif(p.full_name, ''), 'Client'), count(*)::int, count(*) filter (where b.status = 'done')::int,
    max((coalesce(b.starts_at, b.created_at) at time zone 'America/Los_Angeles')::date),
    coalesce(sum(b.price_estimate) filter (where b.status = 'done' and (b.quote_id is not null or not b.price_usual)), 0),
    coalesce((select n.note from public.pro_client_notes n where n.pro_id = auth.uid() and n.client_id = b.client_id), ''),
    (select c.id from public.conversations c where c.pro_id = auth.uid() and c.client_id = b.client_id and c.peer_id is null limit 1)
  from public.bookings b join public.profiles p on p.id = b.client_id
  where b.pro_id = auth.uid() and b.status in ('confirmed', 'on_the_way', 'in_progress', 'done')
  group by b.client_id, p.full_name order by 5 desc nulls last;
$$;
grant execute on function public.pro_clients() to authenticated;
