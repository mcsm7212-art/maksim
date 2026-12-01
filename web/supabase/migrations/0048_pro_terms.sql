-- A pro's own terms: an auto-reply for clients and the smallest job they take.
-- Plus a brake for brand-new accounts, so one person cannot write to dozens of pros in a day.
alter table public.pros add column if not exists auto_reply text check (auto_reply is null or char_length(auto_reply) <= 300);
alter table public.pros add column if not exists min_job int check (min_job is null or min_job between 1 and 100000);
alter table public.messages add column if not exists auto boolean not null default false;

create or replace function public.set_pro_terms(reply text, smallest int) returns void
language plpgsql security definer set search_path = public as $$
declare r text := nullif(btrim(coalesce(reply, '')), '');
begin
  if r is not null and (public.bad_text(r) or public.non_latin(r)) then raise exception 'english only: auto-reply'; end if;
  if r is not null and char_length(r) > 300 then raise exception 'auto-reply is too long'; end if;
  update public.pros set auto_reply = r, min_job = case when smallest between 1 and 100000 then smallest else null end where id = auth.uid();
end;
$$;
grant execute on function public.set_pro_terms(text, int) to authenticated;

-- The auto-reply goes out when a client writes and the pro has not written in this chat for 12 hours.
create or replace function public.messages_auto_reply() returns trigger
language plpgsql security definer set search_path = public as $$
declare c public.conversations; txt text; was_quiet boolean;
begin
  if new.auto then return null; end if;
  select * into c from public.conversations where id = new.conversation_id;
  if c.pro_id is null or c.peer_id is not null or new.sender_id <> c.client_id then return null; end if;
  select auto_reply into txt from public.pros where id = c.pro_id;
  if txt is null then return null; end if;
  if exists (select 1 from public.messages m where m.conversation_id = c.id and m.sender_id = c.pro_id and m.created_at > now() - interval '12 hours') then return null; end if;
  was_quiet := c.quiet;
  insert into public.messages (conversation_id, sender_id, body, auto) values (c.id, c.pro_id, txt, true);
  -- an automatic answer is not the pro answering: a quiet chat stays quiet
  if was_quiet then update public.conversations set quiet = true where id = c.id; end if;
  return null;
end;
$$;
drop trigger if exists messages_auto_reply on public.messages;
create trigger messages_auto_reply after insert on public.messages for each row execute function public.messages_auto_reply();

-- "Usually replies in N min" counts only what the pro wrote personally.
create or replace function public.recalc_response(p uuid) returns void
language plpgsql security definer set search_path = public as $$
declare med numeric; n int;
begin
  select percentile_cont(0.5) within group (order by extract(epoch from (answered - asked)) / 60), count(*) into med, n
  from (
    select (select min(m.created_at) from public.messages m where m.conversation_id = c.id and m.sender_id = c.client_id) as asked,
           (select min(m.created_at) from public.messages m where m.conversation_id = c.id and m.sender_id = p and not m.auto) as answered
    from public.conversations c where c.pro_id = p and c.peer_id is null and c.created_at > now() - interval '90 days'
  ) x where asked is not null and answered > asked;
  if n >= 3 then update public.pros set response_minutes = least(greatest(round(med)::int, 1), 2880) where id = p and is_demo is not true; end if;
end;
$$;
revoke all on function public.recalc_response(uuid) from public, anon, authenticated;

create or replace function public.messages_response_trg() returns trigger
language plpgsql security definer set search_path = public as $$
declare c public.conversations;
begin
  if new.auto then return null; end if;
  select * into c from public.conversations where id = new.conversation_id;
  if c.pro_id = new.sender_id and c.peer_id is null
     and not exists (select 1 from public.messages m where m.conversation_id = new.conversation_id and m.sender_id = new.sender_id and not m.auto and m.id <> new.id) then
    perform public.recalc_response(c.pro_id);
  end if;
  return null;
end;
$$;

-- An account younger than 3 days can open at most 10 new chats with pros or companies in 24 hours.
create or replace function public.conversations_newbie_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.peer_id is null
     and (select created_at from public.profiles where id = new.client_id) > now() - interval '3 days'
     and (select count(*) from public.conversations x where x.client_id = new.client_id and x.peer_id is null and x.created_at > now() - interval '24 hours') >= 10 then
    raise exception 'too many new chats today';
  end if;
  return new;
end;
$$;
drop trigger if exists conversations_newbie_limit on public.conversations;
create trigger conversations_newbie_limit before insert on public.conversations for each row execute function public.conversations_newbie_limit();
