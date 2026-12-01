-- Email for the notifications that matter (new message, request, quote, order steps, invoices, admin queues).
-- The database tells the site about a new notification; the site sends the email. Nothing is sent until the
-- site address and a shared secret are saved in app_config, so a fresh or test database stays silent.
do $$ begin create extension if not exists pg_net; exception when others then raise notice 'pg_net is not available here: emails stay off'; end $$;

alter table public.profiles add column if not exists lang text not null default 'en' check (lang in ('en', 'es', 'ru'));
alter table public.profiles add column if not exists email_notify boolean not null default true;
alter table public.notifications add column if not exists emailed boolean not null default false;

-- Settings only the database itself reads (no policies: nobody can select it through the site).
create table if not exists public.app_config (key text primary key, value text not null);
alter table public.app_config enable row level security;
revoke all on public.app_config from anon, authenticated;

create or replace function public.notifications_email() returns trigger
language plpgsql security definer set search_path = public as $$
declare url text; secret text; em text; p public.profiles;
begin
  select value into url from public.app_config where key = 'notify_url';
  select value into secret from public.app_config where key = 'notify_secret';
  if url is null or secret is null then return null; end if;
  -- only what a person would want in the mailbox; likes, comments and feed posts stay on the site
  if not (new.link like '/messages/%' or new.link like '/orders/%' or new.link like '/invoice/%'
          or new.link in ('/admin', '/business', '/pro') or new.body = 'New booking request.') then return null; end if;
  select * into p from public.profiles where id = new.user_id;
  if p.id is null or not p.email_notify then return null; end if;
  -- a lively chat: one email per chat in 15 minutes, not one per message
  if new.link like '/messages/%' and exists (select 1 from public.notifications n where n.user_id = new.user_id and n.link = new.link
       and n.emailed and n.id <> new.id and n.created_at > now() - interval '15 minutes') then return null; end if;
  select email into em from auth.users where id = new.user_id;
  if em is null then return null; end if;
  begin
    perform net.http_post(url := url, headers := jsonb_build_object('Content-Type', 'application/json', 'x-notify-secret', secret),
      body := jsonb_build_object('to', em, 'name', coalesce(p.full_name, ''), 'lang', p.lang, 'body', new.body, 'link', coalesce(new.link, '/account')));
    update public.notifications set emailed = true where id = new.id;
  exception when others then null; -- an email problem must never break the action that caused the notification
  end;
  return null;
end;
$$;
drop trigger if exists notifications_email on public.notifications;
create trigger notifications_email after insert on public.notifications for each row execute function public.notifications_email();

-- The admin hears about new work in the queues.
create or replace function public.admin_queue_note() returns trigger
language plpgsql security definer set search_path = public as $$
declare msg text := case tg_table_name when 'user_reports' then 'New report from a chat.' when 'pros' then 'A new pro is waiting for a check.' else 'A new company is waiting for a check.' end;
begin
  insert into public.notifications (user_id, body, link) select id, msg, '/admin' from public.profiles where role = 'admin';
  return null;
end;
$$;
drop trigger if exists user_reports_admin_note on public.user_reports;
create trigger user_reports_admin_note after insert on public.user_reports for each row execute function public.admin_queue_note();
drop trigger if exists pros_admin_note on public.pros;
create trigger pros_admin_note after insert on public.pros for each row when (new.status = 'pending' and new.is_demo is not true) execute function public.admin_queue_note();
drop trigger if exists companies_admin_note on public.companies;
create trigger companies_admin_note after insert on public.companies for each row when (new.status = 'pending') execute function public.admin_queue_note();

-- A person turns their own email notifications on or off, and the site remembers their language for emails.
create or replace function public.set_email_prefs(notify boolean default null, language text default null) returns void
language sql security definer set search_path = public as $$
  update public.profiles set email_notify = coalesce(notify, email_notify),
    lang = case when language in ('en', 'es', 'ru') then language else lang end where id = auth.uid();
$$;
grant execute on function public.set_email_prefs(boolean, text) to authenticated;
