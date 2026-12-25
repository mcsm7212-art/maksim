-- 0108: chats of people who closed their account, and the name in the answer to a report.
--   1. A client who closed the account reads nothing any more, so their chat no longer counts as "waiting for you".
--   2. "The NovaFides team answered your report about the chat with …" names the company for a chat with its office
--      (it named whoever of the office had been reported), as the page of that chat does.

create or replace function public.pro_waiting_chats()
returns table (conversation_id uuid, client_id uuid, client_name text, since timestamptz, quiet boolean)
language sql stable security definer set search_path = public as $$
  select c.id, c.client_id, coalesce(case when public.shares_booking(c.client_id) then nullif(trim(p.full_name), '') end, nullif(public.public_name(c.client_id), 'NovaFides member')), t.at, coalesce(c.quiet, false)
  from public.conversations c
  cross join lateral (
    select max(m.created_at) as at from public.messages m
     where m.conversation_id = c.id and m.sender_id = c.client_id and not coalesce(m.auto, false)
  ) t
  left join public.profiles p on p.id = c.client_id
  where auth.uid() is not null and c.pro_id = auth.uid() and c.peer_id is null and t.at is not null
    and not public.is_colleague_chat(c)
    and not exists (select 1 from public.user_blocks b where b.user_id = auth.uid() and b.blocked_id = c.client_id)
    and t.at > coalesce((select max(m.created_at) from public.messages m
                          where m.conversation_id = c.id and m.sender_id is distinct from c.client_id and not coalesce(m.auto, false)), '-infinity')
    and t.at > coalesce((select max(q.created_at) from public.quotes q where q.conversation_id = c.id), '-infinity')
    and not public.account_closed(c.client_id)
  order by t.at;
$$;
revoke all on function public.pro_waiting_chats() from public, anon;
grant execute on function public.pro_waiting_chats() to authenticated;

create or replace function public.close_chat_report(r_id bigint, words text) returns void
language plpgsql security definer set search_path = public as $$
declare t text := left(btrim(coalesce(words, '')), 500); r public.user_reports; office text;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if char_length(t) < 5 then raise exception 'report: say what you decided'; end if;
  update public.user_reports set status = 'closed', resolution = t where id = r_id and what = 'chat' and status = 'open' returning * into r;
  if r.id is null then raise exception 'report: closed already'; end if;
  -- a client's chat with an office has the company's name; the office itself reads the client's
  select co.name into office from public.conversations c join public.companies co on co.id = c.company_id
   where c.id = r.conversation_id and c.pro_id is null and c.client_id = r.reporter_id;
  perform public.notify(r.reporter_id, format('The NovaFides team answered your report about the chat with %s.', coalesce(office, public.public_name(r.target_id))),
    case when r.conversation_id is null then '/account/notifications' else '/messages/' || r.conversation_id end);
  insert into public.admin_log (admin_id, action, target, note) values (auth.uid(), 'Chat report closed', 'report ' || r_id, t);
end;
$$;
revoke all on function public.close_chat_report(bigint, text) from public, anon;
grant execute on function public.close_chat_report(bigint, text) to authenticated;

notify pgrst, 'reload schema';
