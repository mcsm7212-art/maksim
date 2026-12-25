-- 0106: the office of a company writes to the client of its visit first.
-- Only the client could open the chat with a company: an office with a question about a request (what faucet, which floor) could
-- neither write nor call, because the phone opens with the confirmed visit. A solo pro could since 0091 (open_job_chat).
-- Rights stay as they are: open_job_chat is for signed-in people, the limit is a trigger.

create or replace function public.open_job_chat(b_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare b public.bookings; cid uuid; boss uuid;
begin
  select * into b from public.bookings where id = b_id;
  if auth.uid() is null or b.id is null or b.client_id = auth.uid() or b.client_id is not distinct from b.pro_id then raise exception 'not your job'; end if;

  -- The owner or a manager of the company the client asked: the chat of the office with this client. One who also does this
  -- visit themselves writes as its technician once it is confirmed, because a quote goes out in that chat (0103).
  if b.company_id is not null and public.is_company_staff(b.company_id)
     and (b.pro_id is distinct from auth.uid() or b.status not in ('confirmed', 'on_the_way', 'in_progress')) then
    if b.status in ('done', 'cancelled') then raise exception 'this job is closed'; end if;
    select c.id into cid from public.conversations c where c.client_id = b.client_id and c.company_id = b.company_id and c.pro_id is null and c.peer_id is null;
    if cid is not null then return cid; end if;
    if public.account_closed(b.client_id) then raise exception 'account closed: this client closed the account'; end if;
    select owner_id into boss from public.companies where id = b.company_id;
    -- the same as for a message of the office (messages_block_guard): the client who blocked the owner hears nobody from it
    if exists (select 1 from public.user_blocks u where u.user_id = b.client_id and u.blocked_id = boss) then raise exception 'not accepting messages'; end if;
    if exists (select 1 from public.user_blocks u join public.company_members m on m.profile_id = u.user_id and m.company_id = b.company_id
               and m.role in ('owner', 'manager') where u.blocked_id = b.client_id) then raise exception 'you blocked this client'; end if;
    insert into public.conversations (client_id, company_id) values (b.client_id, b.company_id) on conflict do nothing returning id into cid;
    if cid is null then
      select c.id into cid from public.conversations c where c.client_id = b.client_id and c.company_id = b.company_id and c.pro_id is null and c.peer_id is null;
    end if;
    return cid;
  end if;

  if b.pro_id is distinct from auth.uid() then raise exception 'not your job'; end if;
  if b.status in ('done', 'cancelled') then raise exception 'this job is closed'; end if;
  -- The client of a company's visit talks with its office (0088). Once the visit is confirmed, the technician who does the work opens
  -- the job's chat to agree on the price: a quote goes out in a chat, and the site promises one before the work starts (0103).
  if b.company_id is not null and b.status not in ('confirmed', 'on_the_way', 'in_progress') then raise exception 'company job: its client writes to the office'; end if;
  select c.id into cid from public.conversations c where c.client_id = b.client_id and c.pro_id = b.pro_id and c.company_id is null and c.peer_id is null;
  if cid is not null then return cid; end if;
  if public.account_closed(b.client_id) then raise exception 'account closed: this client closed the account'; end if;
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

-- The limit of ten new chats a day is for a new client who writes to everybody. A chat the pro or the office opens about
-- the client's own request is not the client's, and is not stopped by it.
create or replace function public.conversations_newbie_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.peer_id is null and (new.pro_id = auth.uid()) is not true
     and not (new.company_id is not null and new.client_id is distinct from auth.uid() and public.is_company_staff(new.company_id))
     and not exists (select 1 from public.bookings b where b.client_id = new.client_id and b.pro_id = new.pro_id)
     and (select created_at from public.profiles where id = new.client_id) > now() - interval '3 days'
     and (select count(*) from public.conversations x where x.client_id = new.client_id and x.peer_id is null and x.created_at > now() - interval '24 hours'
           and not exists (select 1 from public.bookings b where b.client_id = x.client_id and b.pro_id = x.pro_id and b.created_at <= x.created_at)) >= 10 then
    raise exception 'too many new chats today';
  end if;
  return new;
end;
$$;
