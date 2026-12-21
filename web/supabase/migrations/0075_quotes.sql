-- Part 6, package 1: quotes without errors (test copy first; live only after the owner's yes).
--  · Every line amount is kept to the cent: an amount with more than two decimals, a sign or an exponent is refused (the
--    page reads "12.50" and "12,50" as $12.50 and sends cents), and the total is the sum of exactly what is stored.
--  · A "valid until" day before today (Pacific) is refused. The job length is saved with the quote in the same step, so a
--    refused length means nothing was sent (no quote without the length the pro typed).
--  · Quotes in one chat are sent one at a time (the chat row is locked), so two quick sends never leave two open versions.
--  · A quote for a NEW job replaces an open one only when the pro chose "New version of" it (replace_id), or keeps the
--    others open ("another job": separate). A call with neither keeps the old behaviour (replace the open new-job quote).
--  · The client is told when the pro withdraws a quote; a decline may carry a reason, and the pro is told it.
--  · A change quote still open when its job is finished or cancelled closes ('closed'): no Accept that would be refused.
--  · The client's notification names the job, and a new version says the total it replaces.

-- Who reads a quote: its client and its pro, NovaFides admins, the office of the company whose chat it is in, and,
-- for the quotes of a job (with the earlier versions of the job's first quote, replaced before the client accepted
-- it, which carry no job), the job's technician now (another one may have taken the job over) and the office of the
-- company whose job it is. Not the office of the company a pro belongs to now for the pro's own quotes, nor for the
-- jobs of a company the pro worked for before (that company's office still reads those).
create index if not exists quotes_replaces on public.quotes (replaces) where replaces is not null;
drop function if exists public.quote_of_office_job(uuid) cascade;
create or replace function public.quote_of_my_job(q_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  with recursive later(id, booking_id, depth) as (
    select q.id, q.booking_id, 1 from public.quotes q where q.id = q_id
    union all
    select n.id, n.booking_id, l.depth + 1 from public.quotes n join later l on n.replaces = l.id where l.depth < 100)
  select exists (select 1 from later l join public.bookings b on b.id = l.booking_id
                  where b.pro_id = auth.uid() or (b.company_id is not null and public.is_company_staff(b.company_id)));
$$;
revoke execute on function public.quote_of_my_job(uuid) from public, anon;
grant execute on function public.quote_of_my_job(uuid) to authenticated, service_role;
drop policy if exists quotes_read on public.quotes;
create policy quotes_read on public.quotes for select using (
  client_id = auth.uid() or pro_id = auth.uid() or public.is_admin()
  or exists (select 1 from public.conversations c where c.id = quotes.conversation_id and c.company_id is not null and public.is_company_staff(c.company_id))
  or public.quote_of_my_job(quotes.id));

alter table public.quotes drop constraint if exists quotes_status_check;
alter table public.quotes add constraint quotes_status_check
  check (status in ('sent', 'accepted', 'declined', 'replaced', 'withdrawn', 'closed'));
alter table public.quotes add column if not exists decline_reason text
  check (decline_reason is null or decline_reason in ('price', 'timing', 'found', 'other'));

drop function if exists public.send_quote(uuid, text, jsonb, text, text, date, text, uuid);
create or replace function public.send_quote(conv uuid, title text, lines jsonb, includes text default null, notes text default null,
  valid_until date default null, service text default null, booking uuid default null,
  dur text default null, replace_id uuid default null, separate boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare c public.conversations; b public.bookings; prev public.quotes; q_id uuid; tot numeric := 0; l jsonb; v int := 1;
  amt numeric; clean jsonb := '[]'::jsonb; d text := nullif(btrim(left(coalesce(dur, ''), 60)), '');
  t text := btrim(coalesce(send_quote.title, ''));
begin
  -- one quote at a time in a chat: the second of two quick sends waits here and then sees the first one
  select * into c from public.conversations where id = conv for update;
  if c.id is null or auth.uid() is null or c.pro_id is distinct from auth.uid() or c.peer_id is not null then raise exception 'not your chat'; end if;
  if jsonb_typeof(lines) is distinct from 'array' or jsonb_array_length(lines) not between 1 and 20 then raise exception 'quote needs 1 to 20 lines'; end if;
  for l in select * from jsonb_array_elements(lines) loop
    if jsonb_typeof(l) <> 'object' or coalesce(l->>'kind', '') not in ('labor', 'material', 'trip', 'urgent', 'discount', 'other')
       or char_length(btrim(coalesce(l->>'label', ''))) not between 1 and 80
       or coalesce(l->>'amount', '') !~ '^\d{1,6}(\.\d{1,2})?$' then raise exception 'bad quote line'; end if;
    amt := (l->>'amount')::numeric;
    if amt > 500000 then raise exception 'bad quote line'; end if;
    clean := clean || jsonb_build_array(jsonb_build_object('kind', l->>'kind', 'label', btrim(l->>'label'), 'amount', amt));
    tot := tot + case when l->>'kind' = 'discount' then -1 else 1 end * amt;
  end loop;
  if tot < 0 then raise exception 'quote total below zero'; end if;
  if send_quote.valid_until is not null and send_quote.valid_until < (now() at time zone 'America/Los_Angeles')::date then
    raise exception 'valid until is in the past';
  end if;
  if d is not null and (public.non_latin(d) or public.bad_text(d)) then raise exception 'english only: duration'; end if;
  if service is not null and not exists (select 1 from public.services where id = service) then service := null; end if;
  if booking is not null then
    select * into b from public.bookings where id = booking;
    if b.id is null or b.pro_id is distinct from auth.uid() or b.client_id <> c.client_id or b.status in ('done', 'cancelled') then raise exception 'not your job'; end if;
  end if;
  if booking is null and replace_id is not null then
    -- "New version of": only the quote the pro picked, if it is still open
    select * into prev from public.quotes q
     where q.id = replace_id and q.conversation_id = conv and q.booking_id is null and q.status = 'sent' for update;
    if prev.id is null then raise exception 'quote to replace is no longer open'; end if;
    v := prev.version + 1;
    update public.quotes set status = 'replaced', decided_at = now() where id = prev.id;
  elsif booking is null and coalesce(separate, false) then
    null; -- another job: the open quotes for other jobs stay open
  else
    -- a change for a job (or an older caller): the newest earlier quote for the same job is the previous version
    select * into prev from public.quotes q where q.conversation_id = conv and q.booking_id is not distinct from booking
      and q.status in ('sent', 'accepted') order by q.created_at desc limit 1;
    if prev.id is not null then v := prev.version + 1; end if;
    update public.quotes set status = 'replaced', decided_at = now()
     where conversation_id = conv and booking_id is not distinct from booking and status = 'sent';
  end if;
  insert into public.quotes (conversation_id, booking_id, pro_id, client_id, service_id, title, lines, total, includes, notes, valid_until, version, replaces, duration)
    values (conv, booking, auth.uid(), c.client_id, coalesce(service, b.service_id), t, clean, tot,
            nullif(btrim(send_quote.includes), ''), nullif(btrim(send_quote.notes), ''), send_quote.valid_until, v, prev.id, d)
    returning id into q_id;
  update public.conversations set last_message_at = now() where id = conv;
  perform public.notify(c.client_id,
    case when prev.id is not null
      then format('Updated quote from %s: $%s (was $%s) — %s.', public.public_name(auth.uid()), to_char(tot, 'FM999G999G990D00'), to_char(prev.total, 'FM999G999G990D00'), t)
      else format('New quote from %s: $%s — %s.', public.public_name(auth.uid()), to_char(tot, 'FM999G999G990D00'), t) end,
    '/messages/' || conv);
  return q_id;
end;
$$;
revoke execute on function public.send_quote(uuid, text, jsonb, text, text, date, text, uuid, text, uuid, boolean) from public, anon;
grant execute on function public.send_quote(uuid, text, jsonb, text, text, date, text, uuid, text, uuid, boolean) to authenticated, service_role;

-- The client declines, optionally saying why (the pro is told the reason).
drop function if exists public.decline_quote(uuid);
create or replace function public.decline_quote(q_id uuid, reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare q public.quotes; r text := case when reason in ('price', 'timing', 'found', 'other') then reason end;
begin
  select * into q from public.quotes where id = q_id for update;
  if q.id is null or auth.uid() is null or q.client_id is distinct from auth.uid() then raise exception 'not your quote'; end if;
  if q.status <> 'sent' then raise exception 'quote is no longer open'; end if;
  update public.quotes set status = 'declined', decided_at = now(), decline_reason = r where id = q_id;
  perform public.notify(q.pro_id, format('%s declined your quote for “%s”%s', public.public_name(auth.uid()), q.title,
    case r when 'price' then ': the price is too high.' when 'timing' then ': the timing does not work.'
           when 'found' then ': they found another pro.' else '.' end), '/messages/' || q.conversation_id);
end;
$$;
revoke execute on function public.decline_quote(uuid, text) from public, anon;
grant execute on function public.decline_quote(uuid, text) to authenticated, service_role;

-- The pro withdraws an open quote: the client is told, so nobody waits for a price that is gone.
create or replace function public.withdraw_quote(q_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare q public.quotes;
begin
  update public.quotes set status = 'withdrawn', decided_at = now()
   where id = q_id and auth.uid() is not null and pro_id = auth.uid() and status = 'sent' returning * into q;
  if q.id is null then raise exception 'quote is no longer open'; end if;
  perform public.notify(q.client_id, format('%s withdrew the quote for “%s” ($%s).', public.public_name(auth.uid()), q.title,
    to_char(q.total, 'FM999G999G990D00')), '/messages/' || q.conversation_id);
end;
$$;
revoke execute on function public.withdraw_quote(uuid) from public, anon;
grant execute on function public.withdraw_quote(uuid) to authenticated, service_role;

-- A change quote that is still open when its job is finished or cancelled can no longer be accepted: it closes. So does
-- one of a technician the job no longer has (they left the team, the office gave the job to someone else, the client
-- took the proposed swap): accept_quote refuses it, so the client is not shown an Accept button that cannot work.
create or replace function public.quotes_close_with_job() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('done', 'cancelled') and old.status is distinct from new.status then
    update public.quotes set status = 'closed', decided_at = now() where booking_id = new.id and status = 'sent';
  elsif new.pro_id is distinct from old.pro_id then
    update public.quotes set status = 'closed', decided_at = now()
     where booking_id = new.id and status = 'sent' and pro_id is distinct from new.pro_id;
  end if;
  return null;
end;
$$;
drop trigger if exists bookings_close_quotes on public.bookings;
create trigger bookings_close_quotes after update of status, pro_id on public.bookings
  for each row execute function public.quotes_close_with_job();
-- the ones already left open on finished or cancelled jobs, or from a technician the job no longer has
update public.quotes q set status = 'closed', decided_at = now()
 where q.status = 'sent' and exists (select 1 from public.bookings b where b.id = q.booking_id
                                      and (b.status in ('done', 'cancelled') or b.pro_id is distinct from q.pro_id));
