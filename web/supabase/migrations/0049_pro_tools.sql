-- Tools for a pro's working day: clients with private notes, ready-made replies, simple numbers,
-- and quiet hours for emails (for everyone).

-- 1) Quiet hours: no emails between these hours (Bay Area time). The notification still waits on the site.
alter table public.profiles add column if not exists quiet_from smallint check (quiet_from between 0 and 23);
alter table public.profiles add column if not exists quiet_to smallint check (quiet_to between 0 and 23);
create or replace function public.set_quiet_hours(h_from int, h_to int) returns void
language sql security definer set search_path = public as $$
  update public.profiles set quiet_from = case when h_from between 0 and 23 and h_to between 0 and 23 and h_from <> h_to then h_from end,
                             quiet_to = case when h_from between 0 and 23 and h_to between 0 and 23 and h_from <> h_to then h_to end where id = auth.uid();
$$;
grant execute on function public.set_quiet_hours(int, int) to authenticated;

create or replace function public.in_quiet_hours(f smallint, t smallint) returns boolean
language sql stable as $$
  select case when f is null or t is null then false
    when f < t then extract(hour from now() at time zone 'America/Los_Angeles') >= f and extract(hour from now() at time zone 'America/Los_Angeles') < t
    else extract(hour from now() at time zone 'America/Los_Angeles') >= f or extract(hour from now() at time zone 'America/Los_Angeles') < t end;
$$;

create or replace function public.notifications_email() returns trigger
language plpgsql security definer set search_path = public as $$
declare url text; secret text; em text; p public.profiles;
begin
  select value into url from public.app_config where key = 'notify_url';
  select value into secret from public.app_config where key = 'notify_secret';
  if url is null or secret is null then return null; end if;
  if not (new.link like '/messages/%' or new.link like '/orders/%' or new.link like '/invoice/%'
          or new.link in ('/admin', '/business', '/pro') or new.body = 'New booking request.') then return null; end if;
  select * into p from public.profiles where id = new.user_id;
  if p.id is null or not p.email_notify or public.in_quiet_hours(p.quiet_from, p.quiet_to) then return null; end if;
  if new.link like '/messages/%' and exists (select 1 from public.notifications n where n.user_id = new.user_id and n.link = new.link
       and n.emailed and n.id <> new.id and n.created_at > now() - interval '15 minutes') then return null; end if;
  select email into em from auth.users where id = new.user_id;
  if em is null then return null; end if;
  begin
    perform net.http_post(url := url, headers := jsonb_build_object('Content-Type', 'application/json', 'x-notify-secret', secret),
      body := jsonb_build_object('to', em, 'name', coalesce(p.full_name, ''), 'lang', p.lang, 'body', new.body, 'link', coalesce(new.link, '/account')));
    update public.notifications set emailed = true where id = new.id;
  exception when others then null;
  end;
  return null;
end;
$$;

-- 2) My clients: people whose job the pro confirmed, with a private note.
create table if not exists public.pro_client_notes (
  pro_id uuid not null references public.pros (id) on delete cascade default auth.uid(),
  client_id uuid not null references public.profiles (id) on delete cascade,
  note text not null default '' check (char_length(note) <= 500),
  updated_at timestamptz not null default now(),
  primary key (pro_id, client_id)
);
alter table public.pro_client_notes enable row level security;
drop policy if exists pro_client_notes_own on public.pro_client_notes;
create policy pro_client_notes_own on public.pro_client_notes for all using (pro_id = auth.uid()) with check (pro_id = auth.uid());
grant select, insert, update, delete on public.pro_client_notes to authenticated;

create or replace function public.pro_clients()
returns table (client_id uuid, name text, jobs int, done int, last_day date, total numeric, note text, conv uuid)
language sql stable security definer set search_path = public as $$
  select b.client_id, coalesce(nullif(p.full_name, ''), 'Client'), count(*)::int, count(*) filter (where b.status = 'done')::int,
    max((coalesce(b.starts_at, b.created_at) at time zone 'America/Los_Angeles')::date),
    coalesce(sum(b.price_estimate) filter (where b.status = 'done'), 0),
    coalesce((select n.note from public.pro_client_notes n where n.pro_id = auth.uid() and n.client_id = b.client_id), ''),
    (select c.id from public.conversations c where c.pro_id = auth.uid() and c.client_id = b.client_id and c.peer_id is null limit 1)
  from public.bookings b join public.profiles p on p.id = b.client_id
  where b.pro_id = auth.uid() and b.status in ('confirmed', 'on_the_way', 'in_progress', 'done')
  group by b.client_id, p.full_name order by 5 desc nulls last;
$$;
grant execute on function public.pro_clients() to authenticated;

-- 3) Ready-made replies for the chat (up to 10).
create table if not exists public.pro_snippets (
  id bigint generated always as identity primary key,
  pro_id uuid not null references public.pros (id) on delete cascade default auth.uid(),
  body text not null check (char_length(btrim(body)) between 2 and 300),
  created_at timestamptz not null default now()
);
alter table public.pro_snippets enable row level security;
drop policy if exists pro_snippets_own on public.pro_snippets;
create policy pro_snippets_own on public.pro_snippets for all using (pro_id = auth.uid()) with check (pro_id = auth.uid());
create or replace function public.pro_snippets_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.pro_snippets where pro_id = new.pro_id) >= 10 then raise exception 'reply limit: 10'; end if;
  if public.bad_text(new.body) then raise exception 'inappropriate words'; end if;
  new.body := btrim(new.body);
  return new;
end;
$$;
drop trigger if exists pro_snippets_before on public.pro_snippets;
create trigger pro_snippets_before before insert on public.pro_snippets for each row execute function public.pro_snippets_before();
grant select, insert, delete on public.pro_snippets to authenticated;

-- 4) Numbers: how many people opened the profile, wrote, and became jobs.
create table if not exists public.pro_views (
  pro_id uuid not null references public.pros (id) on delete cascade,
  day date not null default (now() at time zone 'America/Los_Angeles')::date,
  views int not null default 0,
  primary key (pro_id, day)
);
alter table public.pro_views enable row level security;
drop policy if exists pro_views_own on public.pro_views;
create policy pro_views_own on public.pro_views for select using (pro_id = auth.uid());
grant select on public.pro_views to authenticated;

create or replace function public.count_pro_view(p uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not distinct from p then return; end if; -- the pro's own visits do not count
  insert into public.pro_views (pro_id, views) select id, 1 from public.pros where id = p and status = 'verified' and is_demo is not true
  on conflict (pro_id, day) do update set views = public.pro_views.views + 1;
end;
$$;
grant execute on function public.count_pro_view(uuid) to anon, authenticated;

create or replace function public.pro_stats() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'views', coalesce((select sum(views) from public.pro_views where pro_id = auth.uid() and day > (now() at time zone 'America/Los_Angeles')::date - 30), 0),
    'chats', (select count(*) from public.conversations where pro_id = auth.uid() and peer_id is null and created_at > now() - interval '30 days'),
    'jobs', (select count(*) from public.bookings where pro_id = auth.uid() and status <> 'cancelled' and created_at > now() - interval '30 days'),
    'done', (select count(*) from public.bookings where pro_id = auth.uid() and status = 'done' and done_at > now() - interval '30 days'));
$$;
grant execute on function public.pro_stats() to authenticated;
