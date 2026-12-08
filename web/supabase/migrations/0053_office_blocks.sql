-- Block and report also work in chats with a company office

create or replace function public.chat_other(cid uuid, me uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select case when c.client_id = me then coalesce(c.peer_id, c.pro_id, (select owner_id from public.companies where id = c.company_id)) else c.client_id end
  from public.conversations c
  where c.id = cid and (c.client_id = me or c.pro_id = me or c.peer_id = me
    or (c.company_id is not null and exists (select 1 from public.company_members m where m.company_id = c.company_id and m.profile_id = me and m.role in ('owner', 'manager'))));
$$;

create or replace function public.messages_block_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare other uuid := public.chat_other(new.conversation_id, new.sender_id); c public.conversations;
begin
  if other is not null and exists (select 1 from public.user_blocks b where b.user_id = other and b.blocked_id = new.sender_id) then
    raise exception 'not accepting messages';
  end if;
  select * into c from public.conversations where id = new.conversation_id;
  if c.company_id is not null and c.pro_id is null then
    if new.sender_id = c.client_id then
      -- anyone in the office blocked this client
      if exists (select 1 from public.user_blocks b join public.company_members m on m.profile_id = b.user_id and m.company_id = c.company_id and m.role in ('owner', 'manager') where b.blocked_id = new.sender_id) then
        raise exception 'not accepting messages';
      end if;
    elsif exists (select 1 from public.user_blocks b where b.user_id = c.client_id and b.blocked_id = (select owner_id from public.companies where id = c.company_id)) then
      -- the client blocked the office: nobody from it writes
      raise exception 'not accepting messages';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.conversations_block_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.user_blocks b where b.blocked_id = new.client_id and b.user_id in (new.pro_id, new.peer_id)) then
    raise exception 'not accepting messages';
  end if;
  if new.company_id is not null and new.pro_id is null and exists (
    select 1 from public.user_blocks b join public.company_members m on m.profile_id = b.user_id and m.company_id = new.company_id and m.role in ('owner', 'manager') where b.blocked_id = new.client_id) then
    raise exception 'not accepting messages';
  end if;
  return new;
end;
$$;
