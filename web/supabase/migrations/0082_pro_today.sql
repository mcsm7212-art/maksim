-- Part 7, package 2: the pro's Today on one screen, with counts that match.
--
-- 1) "Clients waiting for a reply" is worked out once, here, and used everywhere: on Today, in "Messages from clients"
--    and on the Messages tab of the pro's bottom bar. A client waits when their last own message (not an automatic one)
--    is newer than the last answer on the pro's side: a message from the pro (or the office), or a quote. Chats started
--    by another pro are friend chats, not client chats, and a client the pro blocked does not wait.
-- 2) The Messages tab of a pro counts the chats waiting for them: those clients, and any other chat with a notification
--    the pro has not opened yet (a message from a pro friend, a quote the client accepted).
-- 3) Opening an order or an invoice marks its notifications read, like opening a chat already does ("#rate" and other
--    parts of the same page count too).
-- 4) Indexes for the lists the dashboard reads every time (they were read by scanning whole tables).

create index if not exists messages_conv_time on public.messages (conversation_id, created_at);
create index if not exists conversations_pro_time on public.conversations (pro_id, last_message_at desc) where pro_id is not null;
create index if not exists notifications_user_time on public.notifications (user_id, created_at desc);
create index if not exists notifications_unread on public.notifications (user_id) where read_at is null;
create index if not exists reviews_pro_time on public.reviews (pro_id, created_at desc);
create index if not exists quotes_pro_status on public.quotes (pro_id, status);
create index if not exists invoices_pro_status on public.invoices (pro_id, status);

-- 1) The pro's client chats where the client spoke last, the longest wait first. Only the caller's own chats.
create or replace function public.pro_waiting_chats()
returns table (conversation_id uuid, client_id uuid, client_name text, since timestamptz, quiet boolean)
language sql stable security definer set search_path = public as $$
  select c.id, c.client_id, nullif(trim(p.full_name), ''), t.at, coalesce(c.quiet, false)
  from public.conversations c
  cross join lateral (
    select max(m.created_at) as at from public.messages m
     where m.conversation_id = c.id and m.sender_id = c.client_id and not coalesce(m.auto, false)
  ) t
  left join public.profiles p on p.id = c.client_id
  where auth.uid() is not null and c.pro_id = auth.uid() and c.peer_id is null and t.at is not null
    and not exists (select 1 from public.pros x where x.id = c.client_id)
    and not exists (select 1 from public.user_blocks b where b.user_id = auth.uid() and b.blocked_id = c.client_id)
    and t.at > coalesce((select max(m.created_at) from public.messages m
                          where m.conversation_id = c.id and m.sender_id is distinct from c.client_id and not coalesce(m.auto, false)), '-infinity')
    and t.at > coalesce((select max(q.created_at) from public.quotes q where q.conversation_id = c.id), '-infinity')
  order by t.at;
$$;
revoke execute on function public.pro_waiting_chats() from public, anon;
grant execute on function public.pro_waiting_chats() to authenticated;

-- 2) The number on the pro's Messages tab: waiting clients and chats with an unopened notification, each chat once.
create or replace function public.pro_chat_badge() returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from (
    select w.conversation_id::text as id from public.pro_waiting_chats() w
    union
    select lower(substring(n.link from '^/messages/([0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12})'))
      from public.notifications n
     where auth.uid() is not null and n.user_id = auth.uid() and n.read_at is null
       and n.link ~ '^/messages/[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}'
  ) x;
$$;
revoke execute on function public.pro_chat_badge() from public, anon;
grant execute on function public.pro_chat_badge() to authenticated;

-- 3) As in 0080, and a page's own parts count as the page: "/orders/<id>" also marks "/orders/<id>#rate".
create or replace function public.mark_notes_read(p_link text default null) returns int
language sql security invoker set search_path = public as $$
  select pg_advisory_xact_lock(hashtextextended('nf_notes:' || auth.uid()::text, 0));
  with r as (update public.notifications set read_at = now()
              where user_id = auth.uid() and read_at is null
                and (p_link is null or link = p_link or left(link, length(p_link) + 1) = p_link || '#') returning 1)
  select count(*)::int from r;
$$;
revoke execute on function public.mark_notes_read(text) from public, anon;
grant execute on function public.mark_notes_read(text) to authenticated;
