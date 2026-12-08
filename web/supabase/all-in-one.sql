-- NovaFides: the whole database in one file (migrations 0001-0055 + service catalog).
-- Paste into Supabase → SQL Editor → New query → Run. Run it once, on an empty project.
-- NovaFides marketplace: initial schema
-- Roles: client, pro (independent or company technician), company (owner/manager accounts).
-- Row Level Security is on for every table. Writes that change several rows at once
-- (assigning a technician, swapping, completing a job) go through SECURITY DEFINER functions.

create extension if not exists "pgcrypto";

-- ───────────────────────── profiles ─────────────────────────
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role text not null default 'client' check (role in ('client', 'pro', 'company', 'admin')),
  full_name text,
  phone text,
  created_at timestamptz not null default now()
);

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

-- New auth user -> profile row
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, role)
  values (new.id,
          coalesce(new.raw_user_meta_data ->> 'full_name', ''),
          coalesce(nullif(new.raw_user_meta_data ->> 'role', ''), 'client'))
  on conflict (id) do nothing;
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ───────────────────────── catalog ─────────────────────────
create table public.services (
  id text primary key,                         -- slug, e.g. faucet-replacement
  trade text not null check (trade in ('plumbing', 'electrical', 'handyman')),
  group_name text not null,
  name text not null,
  price_low numeric(10,2) not null,
  price_high numeric(10,2) not null,
  unit text not null default 'job',
  needs_permit boolean not null default false,
  emergency boolean not null default false,
  handyman_ok boolean not null default false,
  is_custom boolean not null default false,
  created_at timestamptz not null default now()
);

-- ───────────────────────── companies ─────────────────────────
create table public.companies (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  trade text not null check (trade in ('plumbing', 'electrical', 'handyman')),
  accent text not null default '#B57A50',
  base_theme text not null default 'dark' check (base_theme in ('dark', 'graphite', 'light', 'teal')),
  logo_url text,
  city text,
  license_no text,
  since_year int,
  warranty_months int default 0,
  about text,
  status text not null default 'pending' check (status in ('pending', 'verified', 'suspended')),
  owner_id uuid not null references public.profiles (id),
  created_at timestamptz not null default now()
);

create table public.company_members (
  company_id uuid references public.companies (id) on delete cascade,
  profile_id uuid references public.profiles (id) on delete cascade,
  role text not null check (role in ('owner', 'manager', 'technician')),
  created_at timestamptz not null default now(),
  primary key (company_id, profile_id)
);

create or replace function public.is_company_staff(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.company_members
                 where company_id = cid and profile_id = auth.uid() and role in ('owner', 'manager'));
$$;

-- Invite links for technicians
create table public.company_invites (
  code text primary key default encode(gen_random_bytes(9), 'hex'),
  company_id uuid not null references public.companies (id) on delete cascade,
  role text not null default 'technician' check (role in ('manager', 'technician')),
  created_by uuid references public.profiles (id),
  used_by uuid references public.profiles (id),
  expires_at timestamptz not null default now() + interval '14 days',
  created_at timestamptz not null default now()
);

-- ───────────────────────── pros ─────────────────────────
create table public.pros (
  id uuid primary key references public.profiles (id) on delete cascade,
  slug text unique not null,
  display_name text not null,
  company_id uuid references public.companies (id) on delete set null,
  trade text not null check (trade in ('plumbing', 'electrical', 'handyman')),
  tiers text[] not null default array['standard'] check (tiers <@ array['economy', 'standard', 'premium']),
  years_exp int,
  area text,
  bio text,
  languages text[] default array['English'],
  license_no text,
  license_status text not null default 'none' check (license_status in ('none', 'pending', 'verified', 'expired')),
  license_checked_at timestamptz,
  insured boolean not null default false,
  bonded boolean not null default false,
  id_verified boolean not null default false,
  photo_url text,
  uniform_color text,
  accent text,
  trip_fee numeric(10,2) not null default 95,
  online_until timestamptz,
  response_minutes int,
  status text not null default 'pending' check (status in ('pending', 'verified', 'suspended')),
  created_at timestamptz not null default now()
);
create index pros_trade_idx on public.pros (trade) where status = 'verified';

create table public.pro_services (
  pro_id uuid references public.pros (id) on delete cascade,
  service_id text references public.services (id),
  price numeric(10,2),            -- null = price on quote
  jobs_count int not null default 0,  -- verified jobs on NovaFides, maintained by complete_booking()
  primary key (pro_id, service_id)
);

create table public.availability_rules (
  id bigint generated always as identity primary key,
  pro_id uuid not null references public.pros (id) on delete cascade,
  weekday int not null check (weekday between 0 and 6),
  start_time time not null,
  end_time time not null check (end_time > start_time)
);

-- ───────────────────────── bookings ─────────────────────────
create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles (id),
  company_id uuid references public.companies (id),
  pro_id uuid references public.pros (id),
  service_id text references public.services (id),   -- null = estimate visit
  tier text not null default 'standard' check (tier in ('economy', 'standard', 'premium')),
  starts_at timestamptz,
  day_pref text check (day_pref in ('today', 'tomorrow', 'week')),
  address text,
  notes text,
  status text not null default 'requested'
    check (status in ('assigning', 'requested', 'confirmed', 'on_the_way', 'in_progress', 'done', 'cancelled')),
  chosen_by text not null default 'client' check (chosen_by in ('client', 'office')),
  swap_proposed_pro uuid references public.pros (id),
  price_estimate numeric(10,2),
  created_at timestamptz not null default now(),
  check (pro_id is not null or company_id is not null)
);
create index bookings_client_idx on public.bookings (client_id);
create index bookings_pro_idx on public.bookings (pro_id, starts_at);
create index bookings_company_idx on public.bookings (company_id, starts_at);

create table public.booking_events (
  id bigint generated always as identity primary key,
  booking_id uuid not null references public.bookings (id) on delete cascade,
  actor_id uuid references public.profiles (id),
  type text not null,
  payload jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create table public.notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  body text not null,
  link text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

-- ───────────────────────── chat ─────────────────────────
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles (id),
  company_id uuid references public.companies (id),
  pro_id uuid references public.pros (id),
  booking_id uuid references public.bookings (id),
  created_at timestamptz not null default now(),
  check (company_id is not null or pro_id is not null)
);
create table public.messages (
  id bigint generated always as identity primary key,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id uuid not null references public.profiles (id),
  body text not null check (char_length(body) between 1 and 4000),
  flagged boolean not null default false,   -- links / phone numbers before booking
  created_at timestamptz not null default now()
);

create or replace function public.in_conversation(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.conversations c
    where c.id = cid and (
      c.client_id = auth.uid()
      or c.pro_id = auth.uid()
      or (c.company_id is not null and public.is_company_staff(c.company_id))
    ));
$$;

-- ───────────────────────── reviews ─────────────────────────
create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid unique not null references public.bookings (id),
  client_id uuid not null references public.profiles (id),
  pro_id uuid not null references public.pros (id),
  company_id uuid references public.companies (id),
  author_name text not null default 'Client',   -- first name + last initial, shown publicly
  service_id text references public.services (id),
  tier text not null default 'standard',
  punctuality smallint not null check (punctuality between 1 and 5),
  workmanship smallint not null check (workmanship between 1 and 5),
  cleanliness smallint not null check (cleanliness between 1 and 5),
  communication smallint not null check (communication between 1 and 5),
  pricing smallint not null check (pricing between 1 and 5),
  body text check (char_length(body) <= 2000),
  resolved boolean not null default false,
  updated_once boolean not null default false,
  -- double-blind: visible when the pro has also rated the client, or 14 days after submission
  publish_at timestamptz not null default now() + interval '14 days',
  hidden boolean not null default false,      -- set by moderation only
  created_at timestamptz not null default now()
);

-- Private answers only the platform sees
create table public.review_private (
  review_id uuid primary key references public.reviews (id) on delete cascade,
  would_hire_again boolean not null
);

create table public.review_replies (
  review_id uuid primary key references public.reviews (id) on delete cascade,
  author_id uuid not null references public.profiles (id),
  body text not null check (char_length(body) between 1 and 600),
  publish_at timestamptz not null default now(),
  edited boolean not null default false,
  created_at timestamptz not null default now()
);

-- Pro rates the client (visible only to pros and the platform)
create table public.client_ratings (
  booking_id uuid primary key references public.bookings (id),
  pro_id uuid not null references public.pros (id),
  client_id uuid not null references public.profiles (id),
  agreements smallint check (agreements between 1 and 5),
  access smallint check (access between 1 and 5),
  payment smallint check (payment between 1 and 5),
  created_at timestamptz not null default now()
);

create table public.review_reports (
  id bigint generated always as identity primary key,
  review_id uuid not null references public.reviews (id) on delete cascade,
  reporter_id uuid not null references public.profiles (id),
  reason text not null check (reason in ('not_a_customer', 'extortion', 'abuse', 'personal_data', 'competitor', 'other')),
  details text,
  status text not null default 'open' check (status in ('open', 'upheld', 'rejected')),
  created_at timestamptz not null default now()
);

-- ───────────────────────── subscriptions ─────────────────────────
create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  pro_id uuid references public.pros (id) on delete cascade,
  company_id uuid references public.companies (id) on delete cascade,
  plan text not null check (plan in ('founding', 'pro', 'company')),
  seats int not null default 1,
  status text not null default 'trialing' check (status in ('trialing', 'active', 'past_due', 'canceled')),
  stripe_customer_id text,
  stripe_subscription_id text,
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  check ((pro_id is null) <> (company_id is null))
);

-- ───────────────────────── public views ─────────────────────────
create view public.pro_stats with (security_invoker = true) as
select p.id as pro_id,
       count(r.*) filter (where r.publish_at <= now() and not r.hidden) as reviews,
       round(avg((r.punctuality + r.workmanship + r.cleanliness + r.communication + r.pricing) / 5.0)
             filter (where r.publish_at <= now() and not r.hidden), 2) as rating,
       round(avg(r.punctuality) filter (where r.publish_at <= now() and not r.hidden) * 20) as punctuality,
       round(avg(r.workmanship) filter (where r.publish_at <= now() and not r.hidden) * 20) as workmanship,
       round(avg(r.cleanliness) filter (where r.publish_at <= now() and not r.hidden) * 20) as cleanliness,
       round(avg(r.communication) filter (where r.publish_at <= now() and not r.hidden) * 20) as communication,
       round(avg(r.pricing) filter (where r.publish_at <= now() and not r.hidden) * 20) as pricing,
       (select coalesce(sum(jobs_count), 0) from public.pro_services ps where ps.pro_id = p.id) as jobs
from public.pros p
left join public.reviews r on r.pro_id = p.id
group by p.id;

-- ───────────────────────── RLS ─────────────────────────
alter table public.profiles enable row level security;
alter table public.services enable row level security;
alter table public.companies enable row level security;
alter table public.company_members enable row level security;
alter table public.company_invites enable row level security;
alter table public.pros enable row level security;
alter table public.pro_services enable row level security;
alter table public.availability_rules enable row level security;
alter table public.bookings enable row level security;
alter table public.booking_events enable row level security;
alter table public.notifications enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.reviews enable row level security;
alter table public.review_private enable row level security;
alter table public.review_replies enable row level security;
alter table public.client_ratings enable row level security;
alter table public.review_reports enable row level security;
alter table public.subscriptions enable row level security;

-- profiles: you see and edit your own; staff of a company and pros on a booking see the client's name via the booking functions
create policy profiles_self_select on public.profiles for select using (id = auth.uid() or public.is_admin());
create policy profiles_self_update on public.profiles for update using (id = auth.uid())
  with check (id = auth.uid() and role = (select role from public.profiles where id = auth.uid()));

-- pros and offices see the name and phone of clients they have bookings with
create or replace function public.shares_booking(other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.bookings b
    where b.client_id = other and (b.pro_id = auth.uid() or (b.company_id is not null and public.is_company_staff(b.company_id))));
$$;
create policy profiles_booking_contacts on public.profiles for select using (public.shares_booking(id));

-- catalog: everyone reads; admins write
create policy services_read on public.services for select using (true);
create policy services_admin on public.services for all using (public.is_admin()) with check (public.is_admin());

-- companies: public sees verified; owner/staff see their own; owner edits (not status)
create policy companies_read on public.companies for select
  using (status = 'verified' or owner_id = auth.uid() or public.is_company_staff(id) or public.is_admin());
create policy companies_insert on public.companies for insert
  with check (owner_id = auth.uid() and status = 'pending');
create policy companies_update on public.companies for update
  using (public.is_company_staff(id) or public.is_admin())
  with check (public.is_admin() or status = (select c.status from public.companies c where c.id = companies.id));

create policy members_read on public.company_members for select
  using (profile_id = auth.uid() or public.is_company_staff(company_id) or public.is_admin()
         or exists (select 1 from public.companies c where c.id = company_id and c.status = 'verified'));
create policy members_owner_insert on public.company_members for insert
  with check (exists (select 1 from public.companies c where c.id = company_id and c.owner_id = auth.uid()));
create policy members_staff_delete on public.company_members for delete using (public.is_company_staff(company_id));

create policy invites_staff on public.company_invites for all
  using (public.is_company_staff(company_id)) with check (public.is_company_staff(company_id));

-- pros: public sees verified; the pro sees and edits self (not verification fields); company staff see their techs
create policy pros_read on public.pros for select
  using (status = 'verified' or id = auth.uid() or (company_id is not null and public.is_company_staff(company_id)) or public.is_admin());
create policy pros_insert on public.pros for insert with check (id = auth.uid() and status = 'pending');
create policy pros_update_self on public.pros for update using (id = auth.uid() or public.is_admin())
  with check (
    public.is_admin() or (
      license_status = (select p.license_status from public.pros p where p.id = pros.id)
      and id_verified = (select p.id_verified from public.pros p where p.id = pros.id)
      and status = (select p.status from public.pros p where p.id = pros.id)
    ));

create policy pro_services_read on public.pro_services for select using (true);
create policy pro_services_insert on public.pro_services for insert with check (pro_id = auth.uid() or public.is_admin());
create policy pro_services_update on public.pro_services for update using (pro_id = auth.uid() or public.is_admin()) with check (pro_id = auth.uid() or public.is_admin());
create policy pro_services_delete on public.pro_services for delete using (pro_id = auth.uid() or public.is_admin());

-- Job counters change only when a booking is marked done (set_booking_status sets nf.trusted).
create or replace function public.protect_jobs_count() returns trigger
language plpgsql as $$
begin
  if coalesce(current_setting('nf.trusted', true), '') <> '1' then
    new.jobs_count := case when tg_op = 'UPDATE' then old.jobs_count else 0 end;
  end if;
  return new;
end;
$$;
create trigger pro_services_protect before insert or update on public.pro_services
  for each row execute function public.protect_jobs_count();

create policy availability_read on public.availability_rules for select using (true);
create policy availability_write on public.availability_rules for all
  using (pro_id = auth.uid()) with check (pro_id = auth.uid());

-- bookings: client, assigned pro, company staff
create policy bookings_read on public.bookings for select
  using (client_id = auth.uid() or pro_id = auth.uid()
         or (company_id is not null and public.is_company_staff(company_id)) or public.is_admin());
create policy bookings_insert on public.bookings for insert
  with check (client_id = auth.uid() and status in ('requested', 'assigning')
              and ((pro_id is not null and chosen_by = 'client') or (pro_id is null and company_id is not null)));
-- other changes go through functions below

create policy booking_events_read on public.booking_events for select
  using (exists (select 1 from public.bookings b where b.id = booking_id));

create policy notifications_own on public.notifications for select using (user_id = auth.uid());
create policy notifications_mark_read on public.notifications for update using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy conversations_read on public.conversations for select using (public.in_conversation(id));
create policy conversations_insert on public.conversations for insert with check (client_id = auth.uid());
create policy messages_read on public.messages for select using (public.in_conversation(conversation_id));
create policy messages_insert on public.messages for insert
  with check (sender_id = auth.uid() and public.in_conversation(conversation_id));

-- reviews: public reads published; client writes once for a completed booking
create policy reviews_read on public.reviews for select
  using ((publish_at <= now() and not hidden) or client_id = auth.uid() or pro_id = auth.uid() or public.is_admin());
create policy reviews_insert on public.reviews for insert
  with check (client_id = auth.uid() and exists (
    select 1 from public.bookings b
    where b.id = booking_id and b.client_id = auth.uid() and b.status = 'done' and b.pro_id = reviews.pro_id));
create policy review_private_insert on public.review_private for insert
  with check (exists (select 1 from public.reviews r where r.id = review_id and r.client_id = auth.uid()));
create policy review_private_admin on public.review_private for select using (public.is_admin());

create policy replies_read on public.review_replies for select
  using (publish_at <= now() or author_id = auth.uid() or public.is_admin());
create policy replies_insert on public.review_replies for insert
  with check (author_id = auth.uid() and exists (
    select 1 from public.reviews r
    where r.id = review_id and (r.pro_id = auth.uid() or (r.company_id is not null and public.is_company_staff(r.company_id)))));

create policy client_ratings_insert on public.client_ratings for insert
  with check (pro_id = auth.uid() and exists (select 1 from public.bookings b where b.id = booking_id and b.pro_id = auth.uid() and b.status = 'done'));
create policy client_ratings_read on public.client_ratings for select
  using (public.is_admin() or exists (select 1 from public.pros p where p.id = auth.uid() and p.status = 'verified'));

create policy reports_insert on public.review_reports for insert with check (reporter_id = auth.uid());
create policy reports_admin on public.review_reports for all using (public.is_admin()) with check (public.is_admin());

create policy subscriptions_read on public.subscriptions for select
  using (pro_id = auth.uid() or (company_id is not null and public.is_company_staff(company_id)) or public.is_admin());

-- ───────────────────────── functions (business rules) ─────────────────────────
-- Booked start times for a pro (no client details), used to hide taken slots.
create or replace function public.pro_busy_times(p_id uuid) returns table (starts_at timestamptz)
language sql stable security definer set search_path = public as $$
  select b.starts_at from public.bookings b
  where b.pro_id = p_id and b.starts_at > now() and b.status not in ('cancelled', 'done');
$$;
grant execute on function public.pro_busy_times(uuid) to anon, authenticated;

create or replace function public.notify(uid uuid, msg text, url text default null) returns void
language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, body, link) values (uid, msg, url);
$$;
revoke execute on function public.notify(uuid, text, text) from public, anon, authenticated;

-- Office assigns or reassigns a technician on a company booking.
-- Office-chosen bookings: change happens right away and the client is notified.
-- Client-chosen bookings: only a proposal; the client must accept.
create or replace function public.office_assign(b_id uuid, new_pro uuid, new_start timestamptz) returns text
language plpgsql security definer set search_path = public as $$
declare b public.bookings; tech_name text; old_name text;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or b.company_id is null or not public.is_company_staff(b.company_id) then
    raise exception 'not allowed';
  end if;
  if not exists (select 1 from public.pros p where p.id = new_pro and p.company_id = b.company_id) then
    raise exception 'technician is not on this company team';
  end if;
  select display_name into tech_name from public.pros where id = new_pro;
  select display_name into old_name from public.pros where id = b.pro_id;

  if b.pro_id is not null and b.chosen_by = 'client' then
    update public.bookings set swap_proposed_pro = new_pro where id = b_id;
    insert into public.booking_events (booking_id, actor_id, type, payload)
      values (b_id, auth.uid(), 'swap_proposed', jsonb_build_object('from', b.pro_id, 'to', new_pro));
    perform public.notify(b.client_id, format('%s asks to change your technician to %s. Your approval is needed.', (select name from public.companies where id = b.company_id), tech_name), '/account');
    return 'proposed';
  end if;

  update public.bookings
     set pro_id = new_pro, starts_at = coalesce(new_start, starts_at), status = 'confirmed', chosen_by = 'office', swap_proposed_pro = null
   where id = b_id;
  insert into public.booking_events (booking_id, actor_id, type, payload)
    values (b_id, auth.uid(), case when b.pro_id is null then 'assigned' else 'reassigned' end,
            jsonb_build_object('from', b.pro_id, 'to', new_pro));
  perform public.notify(b.client_id,
    case when b.pro_id is null then format('%s assigned %s to your visit.', (select name from public.companies where id = b.company_id), tech_name)
         else format('%s changed your technician: %s → %s.', (select name from public.companies where id = b.company_id), old_name, tech_name) end,
    '/account');
  perform public.notify(new_pro, 'You have a new job assigned.', '/pro');
  return case when b.pro_id is null then 'assigned' else 'reassigned' end;
end;
$$;

-- Client answers a swap proposal
create or replace function public.answer_swap(b_id uuid, accept boolean) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.client_id <> auth.uid() or b.swap_proposed_pro is null then raise exception 'not allowed'; end if;
  if accept then
    update public.bookings set pro_id = b.swap_proposed_pro, swap_proposed_pro = null where id = b_id;
    perform public.notify(b.swap_proposed_pro, 'A client accepted you for a job.', '/pro');
  else
    update public.bookings set swap_proposed_pro = null where id = b_id;
  end if;
  insert into public.booking_events (booking_id, actor_id, type, payload)
    values (b_id, auth.uid(), case when accept then 'swap_accepted' else 'swap_declined' end, '{}');
  if b.company_id is not null then
    perform public.notify(m.profile_id, case when accept then 'Client accepted the technician change.' else 'Client kept their technician.' end, '/business')
      from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager');
  end if;
end;
$$;

-- Pro (or office) updates job status; 'done' increments the verified job counter
create or replace function public.set_booking_status(b_id uuid, new_status text) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings;
begin
  select * into b from public.bookings where id = b_id for update;
  if not (b.pro_id = auth.uid() or (b.company_id is not null and public.is_company_staff(b.company_id))
          or (b.client_id = auth.uid() and new_status = 'cancelled')) then
    raise exception 'not allowed';
  end if;
  if new_status not in ('confirmed', 'on_the_way', 'in_progress', 'done', 'cancelled') then raise exception 'bad status'; end if;
  update public.bookings set status = new_status where id = b_id;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'status', jsonb_build_object('status', new_status));
  if new_status = 'done' and b.service_id is not null and b.pro_id is not null then
    perform set_config('nf.trusted', '1', true);
    insert into public.pro_services (pro_id, service_id, jobs_count) values (b.pro_id, b.service_id, 1)
      on conflict (pro_id, service_id) do update set jobs_count = public.pro_services.jobs_count + 1;
    perform set_config('nf.trusted', '', true);
  end if;
  if new_status in ('on_the_way', 'done') then
    perform public.notify(b.client_id, case new_status when 'on_the_way' then 'Your pro is on the way.' else 'Job marked done. Please rate your pro.' end, '/account');
  end if;
end;
$$;

-- Accept an invite link and join a company team
create or replace function public.accept_invite(invite_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare inv public.company_invites;
begin
  select * into inv from public.company_invites where code = invite_code for update;
  if inv.code is null or inv.used_by is not null or inv.expires_at < now() then raise exception 'invite is not valid'; end if;
  insert into public.company_members (company_id, profile_id, role) values (inv.company_id, auth.uid(), inv.role)
    on conflict do nothing;
  update public.company_invites set used_by = auth.uid() where code = invite_code;
  update public.pros set company_id = inv.company_id where id = auth.uid();
  return inv.company_id;
end;
$$;

-- New booking: fill company from the chosen pro, block double-booking, notify the pro or the office.
create unique index bookings_no_double on public.bookings (pro_id, starts_at)
  where status not in ('cancelled') and pro_id is not null and starts_at is not null;

create or replace function public.booking_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.pro_id is not null then
    select company_id into new.company_id from public.pros where id = new.pro_id and status = 'verified';
    if not found then raise exception 'this pro is not available'; end if;
  elsif not exists (select 1 from public.companies where id = new.company_id and status = 'verified') then
    raise exception 'this company is not available';
  end if;
  return new;
end;
$$;
create trigger bookings_before_insert before insert on public.bookings
  for each row execute function public.booking_before_insert();

create or replace function public.booking_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.booking_events (booking_id, actor_id, type) values (new.id, new.client_id, 'created');
  if new.pro_id is not null then
    perform public.notify(new.pro_id, 'New booking request.', '/account');
  end if;
  if new.company_id is not null then
    perform public.notify(m.profile_id, case when new.pro_id is null then 'New visit request: assign a technician.' else 'New booking for your technician.' end, '/business')
      from public.company_members m where m.company_id = new.company_id and m.role in ('owner', 'manager');
  end if;
  return new;
end;
$$;
create trigger bookings_after_insert after insert on public.bookings
  for each row execute function public.booking_after_insert();

-- Sign-up step: a client account becomes a pro or company account (once).
create or replace function public.become(new_role text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if new_role not in ('pro', 'company') then raise exception 'bad role'; end if;
  update public.profiles set role = new_role where id = auth.uid() and role in ('client', new_role);
  if not found then raise exception 'role already set'; end if;
end;
$$;
grant execute on function public.become(text) to authenticated;

-- Pro switches "Online now" on for a few hours, or off.
create or replace function public.set_online(hours int) returns void
language sql security definer set search_path = public as $$
  update public.pros set online_until = case when hours > 0 then now() + make_interval(hours => least(hours, 12)) else null end
  where id = auth.uid();
$$;
grant execute on function public.set_online(int) to authenticated;

grant execute on function public.office_assign(uuid, uuid, timestamptz) to authenticated;
grant execute on function public.answer_swap(uuid, boolean) to authenticated;
grant execute on function public.set_booking_status(uuid, text) to authenticated;
-- Shows the company name on an invite link before the technician accepts it.
create or replace function public.invite_info(invite_code text) returns table (company_name text, valid boolean)
language sql stable security definer set search_path = public as $$
  select c.name, (i.used_by is null and i.expires_at > now())
  from public.company_invites i join public.companies c on c.id = i.company_id where i.code = invite_code;
$$;
grant execute on function public.invite_info(text) to authenticated;

grant execute on function public.accept_invite(text) to authenticated;

-- Photo storage (Supabase only). Public bucket; each user writes only inside a folder named after their user id.
insert into storage.buckets (id, name, public) values ('photos', 'photos', true) on conflict (id) do nothing;
create policy photos_read on storage.objects for select using (bucket_id = 'photos');
create policy photos_write_own on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy photos_update_own on storage.objects for update to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy photos_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);

-- Launch version of pro profiles: pros describe their experience and skills and upload work photos.
-- Levels, job counters and the skill passport stay hidden until a pro has enough real jobs and reviews (see lib/levels.ts).

alter table public.pros
  add column if not exists experience text check (char_length(experience) <= 2000),
  add column if not exists skills text[] not null default '{}';

create table public.pro_photos (
  id uuid primary key default gen_random_uuid(),
  pro_id uuid not null references public.pros (id) on delete cascade,
  url text not null,
  caption text check (char_length(caption) <= 140),
  -- portfolio: any work photo the pro uploads; before / after: taken on a NovaFides job
  kind text not null default 'portfolio' check (kind in ('portfolio', 'before', 'after')),
  booking_id uuid references public.bookings (id) on delete set null,
  created_at timestamptz not null default now(),
  check ((kind = 'portfolio') or booking_id is not null)
);
create index pro_photos_pro_idx on public.pro_photos (pro_id, created_at desc);

alter table public.pro_photos enable row level security;

-- Portfolio photos of verified pros are public. Job photos (before/after) are seen by the pro,
-- the client of that job and the company office, because they show the inside of a home.
create policy pro_photos_read on public.pro_photos for select using (
  pro_id = auth.uid() or public.is_admin()
  or (kind = 'portfolio' and exists (select 1 from public.pros p where p.id = pro_id and p.status = 'verified'))
  or (booking_id is not null and exists (select 1 from public.bookings b where b.id = booking_id))
);
create policy pro_photos_insert on public.pro_photos for insert with check (
  pro_id = auth.uid()
  and (booking_id is null or exists (select 1 from public.bookings b where b.id = booking_id and b.pro_id = auth.uid()))
);

-- At most 200 photos per pro (a trigger, because a policy cannot count its own table).
create or replace function public.limit_pro_photos() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.pro_photos where pro_id = new.pro_id) >= 200 then
    raise exception 'photo limit reached (200)';
  end if;
  return new;
end;
$$;
create trigger pro_photos_limit before insert on public.pro_photos
  for each row execute function public.limit_pro_photos();
create policy pro_photos_update on public.pro_photos for update using (pro_id = auth.uid()) with check (pro_id = auth.uid());
create policy pro_photos_delete on public.pro_photos for delete using (pro_id = auth.uid() or public.is_admin());

grant select on public.pro_photos to anon, authenticated;
grant insert, update, delete on public.pro_photos to authenticated;

-- Pros can stop offering a service without losing its verified job count.
alter table public.pro_services add column if not exists active boolean not null default true;

-- Moderators can hide a review after upholding a report (never for an honest negative review).
create policy reviews_admin_update on public.reviews for update using (public.is_admin()) with check (public.is_admin());

-- Notifications sent by a moderator.
create or replace function public.admin_notify(uid uuid, msg text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  perform public.notify(uid, msg, '/account');
end;
$$;
grant execute on function public.admin_notify(uuid, text) to authenticated;

-- Reply rules: one calm public reply; after a low rating (average under 3) the pro waits 1 hour before replying.
create or replace function public.reply_rules() returns trigger
language plpgsql security definer set search_path = public as $$
declare r public.reviews; avg numeric;
begin
  select * into r from public.reviews where id = new.review_id;
  avg := (r.punctuality + r.workmanship + r.cleanliness + r.communication + r.pricing) / 5.0;
  if avg < 3 and now() < r.created_at + interval '1 hour' then
    raise exception 'cool-off: you can reply 1 hour after a low rating';
  end if;
  new.author_id := auth.uid();
  return new;
end;
$$;
create trigger review_replies_rules before insert on public.review_replies
  for each row execute function public.reply_rules();

-- Double-blind: a review goes public when the pro has rated the client too (or after 14 days).
create or replace function public.publish_when_both_rated() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'client_ratings' then
    update public.reviews set publish_at = least(publish_at, now()) where booking_id = new.booking_id;
  elsif exists (select 1 from public.client_ratings c where c.booking_id = new.booking_id) then
    new.publish_at := now();
  end if;
  return new;
end;
$$;
create trigger client_ratings_publish after insert on public.client_ratings
  for each row execute function public.publish_when_both_rated();
create trigger reviews_publish before insert on public.reviews
  for each row execute function public.publish_when_both_rated();

-- The pro and the office notified about a new review; the client notified about a reply.
create or replace function public.review_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'reviews' then
    perform public.notify(new.pro_id, 'You have a new review. You can reply once, calmly, up to 600 characters.', '/account/reviews');
  else
    perform public.notify((select client_id from public.reviews where id = new.review_id), 'The pro replied to your review.', '/account');
  end if;
  return new;
end;
$$;
create trigger reviews_notify after insert on public.reviews for each row execute function public.review_notify();
create trigger replies_notify after insert on public.review_replies for each row execute function public.review_notify();

-- Double-blind: the pro sees a review only once it is published.
drop policy reviews_read on public.reviews;
create policy reviews_read on public.reviews for select using (
  (publish_at <= now() and (not hidden or pro_id = auth.uid())) or client_id = auth.uid() or public.is_admin()
);

-- ── Chat ──
create unique index if not exists conversations_one_per_pair
  on public.conversations (client_id, coalesce(pro_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(company_id, '00000000-0000-0000-0000-000000000000'::uuid));
alter table public.conversations add column if not exists last_message_at timestamptz not null default now();

-- Pros and offices may see the name of clients who booked them or wrote to them.
create or replace function public.shares_booking(other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.bookings b
    where b.client_id = other and (b.pro_id = auth.uid() or (b.company_id is not null and public.is_company_staff(b.company_id))))
  or exists (select 1 from public.conversations c
    where c.client_id = other and (c.pro_id = auth.uid() or (c.company_id is not null and public.is_company_staff(c.company_id))));
$$;

-- Messages: flag contact details sent before a booking is confirmed; notify the other side.
create or replace function public.message_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare c public.conversations; who text;
begin
  select * into c from public.conversations where id = new.conversation_id;
  update public.conversations set last_message_at = new.created_at where id = c.id;
  select coalesce(nullif(full_name, ''), 'Someone') into who from public.profiles where id = new.sender_id;
  if new.sender_id = c.client_id then
    if c.pro_id is not null then perform public.notify(c.pro_id, format('New message from %s.', who), '/messages/' || c.id); end if;
    if c.company_id is not null then
      perform public.notify(m.profile_id, format('New message from %s.', who), '/messages/' || c.id)
        from public.company_members m where m.company_id = c.company_id and m.role in ('owner', 'manager');
    end if;
  else
    perform public.notify(c.client_id, 'You have a new message.', '/messages/' || c.id);
  end if;
  return new;
end;
$$;
create trigger messages_after after insert on public.messages for each row execute function public.message_after();

create or replace function public.message_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare c public.conversations;
begin
  select * into c from public.conversations where id = new.conversation_id;
  new.flagged := new.body ~* '(\d{3}[\s.)-]*\d{3}[\s.-]*\d{4})|([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})|(https?://|www\.)'
    and not exists (select 1 from public.bookings b where b.client_id = c.client_id
      and (b.pro_id = c.pro_id or b.company_id = c.company_id) and b.status in ('confirmed', 'on_the_way', 'in_progress', 'done'));
  return new;
end;
$$;
create trigger messages_before before insert on public.messages for each row execute function public.message_before();

-- Check participants on the row itself, so a new conversation can be returned right after insert.
drop policy conversations_read on public.conversations;
create policy conversations_read on public.conversations for select using (
  client_id = auth.uid() or pro_id = auth.uid() or (company_id is not null and public.is_company_staff(company_id)) or public.is_admin()
);

-- Photos in chat: a message can be a photo with an optional caption.
alter table public.messages add column if not exists photo_url text;
alter table public.messages drop constraint if exists messages_body_check;
alter table public.messages add constraint messages_body_check
  check (char_length(body) <= 4000 and (char_length(body) >= 1 or photo_url is not null));

-- "Online now": the pro picks the city they are working in right now. Only the city is shown, never a location.
alter table public.pros add column if not exists online_area text check (char_length(online_area) <= 60);
drop function if exists public.set_online(int);
create or replace function public.set_online(hours int, area text default null) returns void
language sql security definer set search_path = public as $$
  update public.pros set
    online_until = case when set_online.hours > 0 then now() + make_interval(hours => least(set_online.hours, 12)) else null end,
    online_area = case when set_online.hours > 0 then coalesce(nullif(set_online.area, ''), pros.online_area, pros.area) else pros.online_area end
  where id = auth.uid();
$$;
grant execute on function public.set_online(int, text) to authenticated;

-- Invoices: the pro or the company office bills the client for a booking. NovaFides does not take payments;
-- the invoice shows how to pay (Zelle, card link, check...) and the pro marks it paid.
create sequence if not exists public.invoice_no start 1001;

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  number text unique not null default 'NF-' || nextval('public.invoice_no'),
  booking_id uuid not null references public.bookings (id) on delete restrict,
  pro_id uuid references public.pros (id),
  company_id uuid references public.companies (id),
  client_id uuid not null references public.profiles (id),
  created_by uuid not null references public.profiles (id),
  -- [{ "kind": "labor" | "material" | "fee" | "discount", "description": "...", "qty": 1, "price": 120.00 }]
  items jsonb not null default '[]' check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 40),
  tax_rate numeric(5,3) not null default 0 check (tax_rate between 0 and 15),   -- % on materials (CA sales tax)
  subtotal numeric(10,2) not null default 0,
  tax numeric(10,2) not null default 0,
  total numeric(10,2) not null default 0,
  notes text check (char_length(notes) <= 1000),
  payment_instructions text check (char_length(payment_instructions) <= 500),
  status text not null default 'draft' check (status in ('draft', 'sent', 'paid', 'void')),
  issued_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);
create index invoices_client_idx on public.invoices (client_id);
create index invoices_booking_idx on public.invoices (booking_id);

-- Who may bill a booking: its pro, or the office of its company.
create or replace function public.can_bill(b_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.bookings b where b.id = b_id
    and (b.pro_id = auth.uid() or (b.company_id is not null and public.is_company_staff(b.company_id))));
$$;

-- Fill parties from the booking and compute totals on the server, so they cannot be faked.
create or replace function public.invoice_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare b public.bookings; sub numeric := 0; mat numeric := 0; it jsonb; line numeric;
begin
  if tg_op = 'UPDATE' and old.status in ('paid', 'void') and new.status = old.status then
    raise exception 'a paid or void invoice cannot be changed';
  end if;
  select * into b from public.bookings where id = new.booking_id;
  new.pro_id := b.pro_id; new.company_id := b.company_id; new.client_id := b.client_id;
  for it in select * from jsonb_array_elements(new.items) loop
    if coalesce(it->>'description', '') = '' or (it->>'qty')::numeric <= 0 or (it->>'qty')::numeric > 1000
       or abs((it->>'price')::numeric) > 100000 or coalesce(it->>'kind', '') not in ('labor', 'material', 'fee', 'discount') then
      raise exception 'invalid invoice line';
    end if;
    line := round((it->>'qty')::numeric * abs((it->>'price')::numeric), 2) * case when it->>'kind' = 'discount' then -1 else 1 end;
    sub := sub + line;
    if it->>'kind' = 'material' then mat := mat + line; end if;
  end loop;
  new.subtotal := sub;
  new.tax := round(mat * new.tax_rate / 100, 2);
  new.total := sub + new.tax;
  if new.total < 0 then raise exception 'total cannot be negative'; end if;
  if new.status = 'sent' and new.issued_at is null then new.issued_at := now(); end if;
  if new.status = 'paid' and new.paid_at is null then new.paid_at := now(); end if;
  return new;
end;
$$;
create trigger invoices_before before insert or update on public.invoices
  for each row execute function public.invoice_before();

create or replace function public.invoice_after() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'sent' and (tg_op = 'INSERT' or old.status <> 'sent') then
    perform public.notify(new.client_id, format('New invoice %s: $%s.', new.number, to_char(new.total, 'FM999999990.00')), '/invoice/' || new.id);
  end if;
  return new;
end;
$$;
create trigger invoices_after after insert or update on public.invoices
  for each row execute function public.invoice_after();

alter table public.invoices enable row level security;
create policy invoices_billing_read on public.invoices for select using (public.can_bill(booking_id) or public.is_admin());
create policy invoices_client_read on public.invoices for select using (client_id = auth.uid() and status <> 'draft');
create policy invoices_insert on public.invoices for insert with check (public.can_bill(booking_id) and created_by = auth.uid());
create policy invoices_update on public.invoices for update using (public.can_bill(booking_id)) with check (public.can_bill(booking_id));
grant select, insert, update on public.invoices to authenticated;
grant usage on sequence public.invoice_no to authenticated;

-- Calendar sync without OAuth:
--  1) export: each pro gets a secret iCal feed URL with their NovaFides jobs (Google / Apple / Outlook subscribe to it);
--  2) import: a pro pastes the secret iCal address of their own calendar; we store only busy time ranges (no titles).

create table public.pro_private (
  pro_id uuid primary key references public.pros (id) on delete cascade,
  calendar_token text unique,
  busy_ics_url text check (char_length(busy_ics_url) <= 600),
  busy_synced_at timestamptz,
  busy_sync_error text
);
alter table public.pro_private enable row level security;
create policy pro_private_self on public.pro_private for all using (pro_id = auth.uid()) with check (pro_id = auth.uid());
grant select, insert, update, delete on public.pro_private to authenticated;

-- Busy ranges imported from the pro's own calendar. Public like booked times: no titles, only time ranges.
create table public.pro_busy (
  id bigint generated always as identity primary key,
  pro_id uuid not null references public.pros (id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at)
);
create index pro_busy_pro_idx on public.pro_busy (pro_id, starts_at);
alter table public.pro_busy enable row level security;
create policy pro_busy_read on public.pro_busy for select using (true);
create policy pro_busy_write on public.pro_busy for all using (pro_id = auth.uid()) with check (pro_id = auth.uid());
grant select on public.pro_busy to anon, authenticated;
grant insert, update, delete on public.pro_busy to authenticated;

-- Busy ranges for a pro: NovaFides jobs (2-hour visits) plus imported calendar blocks.
create or replace function public.pro_busy_ranges(p_id uuid) returns table (starts_at timestamptz, ends_at timestamptz)
language sql stable security definer set search_path = public as $$
  select b.starts_at, b.starts_at + interval '2 hours' from public.bookings b
    where b.pro_id = p_id and b.starts_at > now() - interval '2 hours' and b.status not in ('cancelled', 'done')
  union all
  select x.starts_at, x.ends_at from public.pro_busy x where x.pro_id = p_id and x.ends_at > now();
$$;
grant execute on function public.pro_busy_ranges(uuid) to anon, authenticated;

-- iCal export: the jobs of the pro who owns this secret token (read by calendar apps without signing in).
create or replace function public.calendar_feed(token text)
returns table (id uuid, starts_at timestamptz, status text, service_id text, address text, notes text, client_name text, updated timestamptz)
language sql stable security definer set search_path = public as $$
  select b.id, b.starts_at, b.status, b.service_id, b.address, b.notes, p.full_name, b.created_at
  from public.pro_private pp
  join public.bookings b on b.pro_id = pp.pro_id
  left join public.profiles p on p.id = b.client_id
  where pp.calendar_token = token and char_length(token) >= 24
    and b.starts_at is not null and b.starts_at > now() - interval '30 days'
    and b.status in ('requested', 'confirmed', 'on_the_way', 'in_progress', 'done');
$$;
grant execute on function public.calendar_feed(text) to anon, authenticated;

-- Explicit table permissions for the API roles. Newer Supabase projects no longer grant these automatically.
-- Row Level Security (enabled on every table) still decides which rows each user may read or change.
grant usage on schema public to anon, authenticated;
grant select on all tables in schema public to anon, authenticated;
grant insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to anon, authenticated;
-- notify() writes notifications for others; keep it callable only from the database's own functions.
revoke execute on function public.notify(uuid, text, text) from public, anon, authenticated;

-- Short addresses (novafides.com/max) and business cards.
-- The pro's handle is pros.slug. Old handles are kept here so printed cards and QR codes keep working after a change.
create table public.pro_handles (
  handle text primary key,
  pro_id uuid not null references public.pros (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.pro_handles enable row level security;
create policy pro_handles_read on public.pro_handles for select using (true);
grant select on public.pro_handles to anon, authenticated;

-- Phone number the pro chooses to print on their own cards (never shown on the website).
alter table public.pro_private add column if not exists card_phone text check (char_length(card_phone) <= 30);

create or replace function public.is_reserved_handle(h text) returns boolean language sql immutable as $$
  select h = any (array['search','companies','company','pro','online','ask','login','join','account','business','admin','messages',
    'invoice','book','rules','api','auth','lang','invite','about','help','support','privacy','terms','contact','blog','pros','novafides',
    'www','app','static','assets','public','settings','signup','signin','logout','dashboard','map','card','cards','qr','new','edit']);
$$;

-- Change my short address. Returns the new handle. The old one keeps pointing to me.
create or replace function public.set_handle(new_handle text) returns text
language plpgsql security definer set search_path = public as $$
declare h text := lower(trim(new_handle)); cur text;
begin
  if h !~ '^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$' or h like '%--%' then raise exception 'handle: 3-30 letters, digits or dashes'; end if;
  if public.is_reserved_handle(h) then raise exception 'handle: this address is reserved'; end if;
  select slug into cur from public.pros where id = auth.uid();
  if cur is null then raise exception 'not a pro'; end if;
  if h = cur then return h; end if;
  if exists (select 1 from public.pros where slug = h) or exists (select 1 from public.companies where slug = h)
     or exists (select 1 from public.pro_handles where handle = h and pro_id <> auth.uid()) then
    raise exception 'handle: this address is taken';
  end if;
  insert into public.pro_handles (handle, pro_id) values (cur, auth.uid()) on conflict (handle) do nothing;
  delete from public.pro_handles where handle = h and pro_id = auth.uid();
  update public.pros set slug = h where id = auth.uid();
  return h;
end;
$$;
grant execute on function public.set_handle(text) to authenticated;

-- Launch period: NovaFides charges nothing. Every pro who joins before the subscription start date is a Founding Pro
-- and keeps that mark (and the special terms announced with the start date). When billing is announced, a later
-- migration sets the default to false so new pros are no longer founding.
alter table public.pros add column if not exists founding_pro boolean not null default true;
-- The pro cannot change it themselves (only through this default or an admin).
create or replace function public.protect_founding() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.founding_pro is distinct from old.founding_pro and not public.is_admin() then
    new.founding_pro := old.founding_pro;
  end if;
  if tg_op = 'INSERT' and not public.is_admin() then
    new.founding_pro := (select column_default::boolean from information_schema.columns
                         where table_schema = 'public' and table_name = 'pros' and column_name = 'founding_pro');
  end if;
  return new;
end;
$$;
create trigger pros_protect_founding before insert or update on public.pros
  for each row execute function public.protect_founding();

-- Social features: saved / hidden pros ("My pros"), pro posts with likes (feed), colleague recommendations, popular pros.

-- "My pros": a user saves a pro (also follows their posts) or hides a pro from their search.
create table public.pro_saves (
  user_id uuid not null references public.profiles (id) on delete cascade,
  pro_id uuid not null references public.pros (id) on delete cascade,
  status text not null default 'saved' check (status in ('saved', 'hidden')),
  created_at timestamptz not null default now(),
  primary key (user_id, pro_id)
);
create index pro_saves_pro_idx on public.pro_saves (pro_id) where status = 'saved';
alter table public.pro_saves enable row level security;
create policy pro_saves_own on public.pro_saves for all using (user_id = auth.uid()) with check (user_id = auth.uid() and pro_id <> auth.uid());

-- Public count of people who saved a pro (no names).
create or replace function public.save_counts(ids uuid[]) returns table (pro_id uuid, saves bigint)
language sql stable security definer set search_path = public as $$
  select s.pro_id, count(*) from public.pro_saves s where s.pro_id = any (ids) and s.status = 'saved' group by s.pro_id;
$$;

-- Posts: a pro shares finished work (photos + short text).
create table public.posts (
  id uuid primary key default gen_random_uuid(),
  pro_id uuid not null references public.pros (id) on delete cascade,
  body text not null default '' check (char_length(body) <= 1000),
  photos text[] not null default '{}' check (cardinality(photos) <= 6),
  created_at timestamptz not null default now(),
  check (char_length(body) > 0 or cardinality(photos) > 0)
);
create index posts_pro_idx on public.posts (pro_id, created_at desc);
create index posts_created_idx on public.posts (created_at desc);
alter table public.posts enable row level security;
create policy posts_read on public.posts for select using (
  pro_id = auth.uid() or public.is_admin() or exists (select 1 from public.pros p where p.id = pro_id and p.status = 'verified'));
create policy posts_insert on public.posts for insert with check (pro_id = auth.uid());
create policy posts_delete on public.posts for delete using (pro_id = auth.uid() or public.is_admin());

create table public.post_likes (
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
alter table public.post_likes enable row level security;
create policy post_likes_read on public.post_likes for select using (true);
create policy post_likes_own on public.post_likes for insert with check (user_id = auth.uid());
create policy post_likes_delete on public.post_likes for delete using (user_id = auth.uid());

-- At most 3 posts per pro per day (keeps the feed useful, not spammy).
create or replace function public.limit_posts() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.posts where pro_id = new.pro_id and created_at > now() - interval '1 day') >= 3 then
    raise exception 'post limit: 3 posts per day';
  end if;
  return new;
end;
$$;
create trigger posts_limit before insert on public.posts for each row execute function public.limit_posts();

-- New post → notify people who saved the pro.
create or replace function public.post_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text;
begin
  select display_name into who from public.pros where id = new.pro_id;
  perform public.notify(s.user_id, format('New post from %s.', who), '/feed')
    from public.pro_saves s where s.pro_id = new.pro_id and s.status = 'saved';
  return new;
end;
$$;
create trigger posts_notify after insert on public.posts for each row execute function public.post_notify();

-- A pro vouches for colleagues ("my electrician is Sam").
create table public.pro_recommendations (
  pro_id uuid not null references public.pros (id) on delete cascade,
  colleague_id uuid not null references public.pros (id) on delete cascade,
  note text check (char_length(note) <= 140),
  created_at timestamptz not null default now(),
  primary key (pro_id, colleague_id),
  check (pro_id <> colleague_id)
);
alter table public.pro_recommendations enable row level security;
create policy recs_read on public.pro_recommendations for select using (true);
create policy recs_insert on public.pro_recommendations for insert with check (pro_id = auth.uid());
create policy recs_delete on public.pro_recommendations for delete using (pro_id = auth.uid());

create or replace function public.limit_recs() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.pro_recommendations where pro_id = new.pro_id) >= 12 then
    raise exception 'recommendation limit: 12 colleagues';
  end if;
  if not exists (select 1 from public.pros where id = new.colleague_id and status = 'verified') then
    raise exception 'only verified pros can be recommended';
  end if;
  perform public.notify(new.colleague_id, format('%s recommends you on their page.', (select display_name from public.pros where id = new.pro_id)), '/account');
  return new;
end;
$$;
create trigger recs_limit before insert on public.pro_recommendations for each row execute function public.limit_recs();

-- Popular pros: most finished NovaFides jobs in the last 90 days (counts only, no client data).
create or replace function public.popular_pros(lim int default 8) returns table (pro_id uuid, jobs bigint)
language sql stable security definer set search_path = public as $$
  select b.pro_id, count(*) from public.bookings b join public.pros p on p.id = b.pro_id and p.status = 'verified'
  where b.status = 'done' and b.created_at > now() - interval '90 days'
  group by b.pro_id order by count(*) desc limit least(lim, 24);
$$;

grant select, insert, update, delete on public.pro_saves, public.posts, public.post_likes, public.pro_recommendations to authenticated;
grant select on public.posts, public.post_likes, public.pro_recommendations to anon;
grant execute on function public.save_counts(uuid[]), public.popular_pros(int) to anon, authenticated;

-- Urgent calls: a pro says "I take urgent calls" (optionally with an extra call-out fee).
-- Clients see the pro as ready for urgent calls only while the pro is also online.
alter table public.pros add column if not exists urgent_ok boolean not null default false;
alter table public.pros add column if not exists urgent_fee numeric(8,2);
alter table public.pros drop constraint if exists pros_urgent_fee_check;
alter table public.pros add constraint pros_urgent_fee_check check (urgent_fee is null or (urgent_fee >= 0 and urgent_fee <= 500));

create or replace function public.set_urgent(take boolean, fee numeric default null) returns void
language sql security definer set search_path = public as $$
  update public.pros set urgent_ok = coalesce(set_urgent.take, false),
    urgent_fee = case when set_urgent.take then set_urgent.fee else pros.urgent_fee end
  where id = auth.uid();
$$;
revoke all on function public.set_urgent(boolean, numeric) from public, anon;
grant execute on function public.set_urgent(boolean, numeric) to authenticated;

-- Full-height photo of the pro on a transparent background, shown big on their page with a glow in their clothing colour.
alter table public.pros add column if not exists figure_url text check (figure_url is null or char_length(figure_url) <= 500);

-- Community: comments on posts, questions answered by verified pros, and the pros-only Lounge.
-- Names shown next to comments/questions are saved when written: pros by their public name,
-- everyone else by first name + last initial ("Anna C."), so clients never expose their full name.

create or replace function public.public_name(uid uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select display_name from public.pros where id = uid),
    (select case when position(' ' in trim(full_name)) > 0
              then split_part(trim(full_name), ' ', 1) || ' ' || left(split_part(trim(full_name), ' ', 2), 1) || '.'
              else nullif(trim(full_name), '') end
       from public.profiles where id = uid),
    'NovaFides member');
$$;

create or replace function public.is_verified_pro(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.pros where id = uid and status = 'verified');
$$;

-- Same daily limit helper for every table below.
create or replace function public.daily_count(tbl text, col text, uid uuid) returns int
language plpgsql stable security definer set search_path = public as $$
declare n int;
begin
  execute format('select count(*) from public.%I where %I = $1 and created_at > now() - interval ''1 day''', tbl, col) into n using uid;
  return n;
end;
$$;
revoke execute on function public.daily_count(text, text, uuid) from public, anon, authenticated;

-- ───────── comments on feed posts ─────────
create table public.post_comments (
  id bigint generated always as identity primary key,
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  author_name text not null default '',
  author_slug text,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create index post_comments_post_idx on public.post_comments (post_id, created_at);
alter table public.post_comments enable row level security;
create policy post_comments_read on public.post_comments for select using (exists (select 1 from public.posts p where p.id = post_id));
create policy post_comments_insert on public.post_comments for insert with check (user_id = auth.uid());
create policy post_comments_delete on public.post_comments for delete using (
  user_id = auth.uid() or public.is_admin() or exists (select 1 from public.posts p where p.id = post_id and p.pro_id = auth.uid()));

create or replace function public.post_comment_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.daily_count('post_comments', 'user_id', new.user_id) >= 40 then raise exception 'comment limit: 40 per day'; end if;
  new.author_name := public.public_name(new.user_id);
  new.author_slug := (select slug from public.pros where id = new.user_id and status = 'verified');
  return new;
end;
$$;
create trigger post_comments_before before insert on public.post_comments for each row execute function public.post_comment_before();

create or replace function public.post_comment_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare owner uuid;
begin
  select pro_id into owner from public.posts where id = new.post_id;
  if owner is distinct from new.user_id then
    perform public.notify(owner, format('%s commented on your post.', new.author_name), '/feed/' || new.post_id);
  end if;
  return new;
end;
$$;
create trigger post_comments_notify after insert on public.post_comments for each row execute function public.post_comment_notify();

-- ───────── questions answered by verified pros ─────────
create table public.questions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  author_name text not null default '',
  trade text check (trade in ('plumbing', 'electrical', 'handyman')),
  city text check (char_length(city) <= 60),
  title text not null check (char_length(title) between 5 and 140),
  body text not null default '' check (char_length(body) <= 2000),
  photos text[] not null default '{}' check (cardinality(photos) <= 4),
  best_answer_id bigint,
  created_at timestamptz not null default now()
);
create index questions_created_idx on public.questions (created_at desc);
alter table public.questions enable row level security;
create policy questions_read on public.questions for select using (true);
create policy questions_insert on public.questions for insert with check (user_id = auth.uid() and best_answer_id is null);
create policy questions_delete on public.questions for delete using (user_id = auth.uid() or public.is_admin());

create or replace function public.question_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.daily_count('questions', 'user_id', new.user_id) >= 5 then raise exception 'question limit: 5 per day'; end if;
  new.author_name := public.public_name(new.user_id);
  return new;
end;
$$;
create trigger questions_before before insert on public.questions for each row execute function public.question_before();

create table public.answers (
  id bigint generated always as identity primary key,
  question_id uuid not null references public.questions (id) on delete cascade,
  pro_id uuid not null references public.pros (id) on delete cascade,
  author_name text not null default '',
  body text not null check (char_length(body) between 2 and 2000),
  created_at timestamptz not null default now(),
  unique (question_id, pro_id)
);
create index answers_q_idx on public.answers (question_id);
alter table public.answers enable row level security;
create policy answers_read on public.answers for select using (true);
create policy answers_insert on public.answers for insert with check (pro_id = auth.uid() and public.is_verified_pro(auth.uid()));
create policy answers_delete on public.answers for delete using (pro_id = auth.uid() or public.is_admin());
alter table public.questions add constraint questions_best_fk foreign key (best_answer_id) references public.answers (id) on delete set null;

create or replace function public.answer_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.daily_count('answers', 'pro_id', new.pro_id) >= 30 then raise exception 'answer limit: 30 per day'; end if;
  new.author_name := public.public_name(new.pro_id);
  return new;
end;
$$;
create trigger answers_before before insert on public.answers for each row execute function public.answer_before();

create or replace function public.answer_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.notify(q.user_id, format('%s answered your question.', new.author_name), '/questions/' || q.id)
    from public.questions q where q.id = new.question_id and q.user_id <> new.pro_id;
  return new;
end;
$$;
create trigger answers_notify after insert on public.answers for each row execute function public.answer_notify();

create table public.answer_votes (
  answer_id bigint not null references public.answers (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (answer_id, user_id)
);
alter table public.answer_votes enable row level security;
create policy answer_votes_read on public.answer_votes for select using (true);
create policy answer_votes_insert on public.answer_votes for insert with check (
  user_id = auth.uid() and not exists (select 1 from public.answers a where a.id = answer_id and a.pro_id = auth.uid()));
create policy answer_votes_delete on public.answer_votes for delete using (user_id = auth.uid());

-- The person who asked picks the most helpful answer (or clears it with null).
create or replace function public.mark_best(q uuid, a bigint) returns void
language plpgsql security definer set search_path = public as $$
declare pro uuid; who text;
begin
  if not exists (select 1 from public.questions where id = q and user_id = auth.uid()) then raise exception 'not your question'; end if;
  if a is not null then
    select pro_id into pro from public.answers where id = a and question_id = q;
    if pro is null then raise exception 'answer not found'; end if;
  end if;
  update public.questions set best_answer_id = a where id = q;
  if pro is not null then
    who := public.public_name(auth.uid());
    perform public.notify(pro, format('%s picked your answer as the best.', who), '/questions/' || q);
  end if;
end;
$$;
grant execute on function public.mark_best(uuid, bigint) to authenticated;

-- ───────── the Lounge: verified pros only ─────────
create table public.lounge_posts (
  id uuid primary key default gen_random_uuid(),
  pro_id uuid not null references public.pros (id) on delete cascade,
  author_name text not null default '',
  author_slug text,
  kind text not null default 'talk' check (kind in ('talk', 'help', 'handoff')),
  trade text check (trade in ('plumbing', 'electrical', 'handyman')),
  city text check (char_length(city) <= 60),
  body text not null check (char_length(body) between 2 and 1500),
  photos text[] not null default '{}' check (cardinality(photos) <= 4),
  created_at timestamptz not null default now()
);
create index lounge_posts_created_idx on public.lounge_posts (created_at desc);
alter table public.lounge_posts enable row level security;
create policy lounge_posts_read on public.lounge_posts for select using (public.is_verified_pro(auth.uid()) or public.is_admin());
create policy lounge_posts_insert on public.lounge_posts for insert with check (pro_id = auth.uid() and public.is_verified_pro(auth.uid()));
create policy lounge_posts_delete on public.lounge_posts for delete using (pro_id = auth.uid() or public.is_admin());

create table public.lounge_replies (
  id bigint generated always as identity primary key,
  post_id uuid not null references public.lounge_posts (id) on delete cascade,
  pro_id uuid not null references public.pros (id) on delete cascade,
  author_name text not null default '',
  author_slug text,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index lounge_replies_post_idx on public.lounge_replies (post_id, created_at);
alter table public.lounge_replies enable row level security;
create policy lounge_replies_read on public.lounge_replies for select using (public.is_verified_pro(auth.uid()) or public.is_admin());
create policy lounge_replies_insert on public.lounge_replies for insert with check (pro_id = auth.uid() and public.is_verified_pro(auth.uid()));
create policy lounge_replies_delete on public.lounge_replies for delete using (pro_id = auth.uid() or public.is_admin());

create or replace function public.lounge_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'lounge_posts' and public.daily_count('lounge_posts', 'pro_id', new.pro_id) >= 10 then raise exception 'lounge limit: 10 posts per day'; end if;
  if tg_table_name = 'lounge_replies' and public.daily_count('lounge_replies', 'pro_id', new.pro_id) >= 60 then raise exception 'lounge limit: 60 replies per day'; end if;
  new.author_name := public.public_name(new.pro_id);
  new.author_slug := (select slug from public.pros where id = new.pro_id);
  return new;
end;
$$;
create trigger lounge_posts_before before insert on public.lounge_posts for each row execute function public.lounge_before();
create trigger lounge_replies_before before insert on public.lounge_replies for each row execute function public.lounge_before();

create or replace function public.lounge_reply_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.notify(p.pro_id, format('%s replied in the Lounge.', new.author_name), '/lounge#' || p.id)
    from public.lounge_posts p where p.id = new.post_id and p.pro_id <> new.pro_id;
  return new;
end;
$$;
create trigger lounge_replies_notify after insert on public.lounge_replies for each row execute function public.lounge_reply_notify();

grant select on public.post_comments, public.questions, public.answers, public.answer_votes to anon, authenticated;
grant insert, delete on public.post_comments, public.questions, public.answers, public.answer_votes, public.lounge_posts, public.lounge_replies to authenticated;
grant select on public.lounge_posts, public.lounge_replies to authenticated;
grant execute on function public.public_name(uuid), public.is_verified_pro(uuid) to anon, authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- Chats between two verified pros (colleagues) may share phones and emails freely: no contact warning there.
create or replace function public.message_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare c public.conversations;
begin
  select * into c from public.conversations where id = new.conversation_id;
  new.flagged := new.body ~* '(\d{3}[\s.)-]*\d{3}[\s.-]*\d{4})|([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})|(https?://|www\.)'
    and not (c.pro_id is not null and public.is_verified_pro(c.client_id) and public.is_verified_pro(c.pro_id))
    and not exists (select 1 from public.bookings b where b.client_id = c.client_id
      and (b.pro_id = c.pro_id or b.company_id = c.company_id) and b.status in ('confirmed', 'on_the_way', 'in_progress', 'done'));
  return new;
end;
$$;

-- 1) Construction becomes a fourth trade (CSLB B, General Building Contractor).
-- 2) Pros can pause new jobs ("not taking jobs now", optionally until a date).
-- 3) Pros keep a colleague list and choose who may message them: all pros, only colleagues, or nobody.
-- 4) Neighbors: anyone may opt in to chat with neighbors on the same street, in the same city or across the Bay Area,
--    optionally only with neighbors who share their interests (trades). Off by default; blocking is one click.

-- ───────── 1) construction ─────────
do $$ declare r record; begin
  for r in select conrelid::regclass as t, conname from pg_constraint
    where contype = 'c' and pg_get_constraintdef(oid) like '%handyman%'
      and conrelid in ('public.companies'::regclass, 'public.services'::regclass, 'public.pros'::regclass, 'public.questions'::regclass, 'public.lounge_posts'::regclass)
  loop execute format('alter table %s drop constraint %I', r.t, r.conname); end loop;
end $$;
alter table public.companies add constraint companies_trade_check check (trade in ('plumbing', 'electrical', 'handyman', 'construction'));
alter table public.services add constraint services_trade_check check (trade in ('plumbing', 'electrical', 'handyman', 'construction'));
alter table public.pros add constraint pros_trade_check check (trade in ('plumbing', 'electrical', 'handyman', 'construction'));
alter table public.questions add constraint questions_trade_check check (trade in ('plumbing', 'electrical', 'handyman', 'construction'));
alter table public.lounge_posts add constraint lounge_posts_trade_check check (trade in ('plumbing', 'electrical', 'handyman', 'construction'));

-- ───────── 2) taking jobs or not ─────────
alter table public.pros add column if not exists accepting boolean not null default true;
alter table public.pros add column if not exists paused_until date;

-- Paused pros start taking jobs again by themselves on paused_until.
create or replace function public.pro_accepting(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select accepting or (paused_until is not null and paused_until <= (now() at time zone 'America/Los_Angeles')::date)
    from public.pros where id = p_id), true);
$$;
grant execute on function public.pro_accepting(uuid) to anon, authenticated;

create or replace function public.set_accepting(take boolean, until date default null) returns void
language sql security definer set search_path = public as $$
  update public.pros set accepting = coalesce(set_accepting.take, true),
    paused_until = case when set_accepting.take then null else set_accepting.until end
  where id = auth.uid();
$$;
revoke all on function public.set_accepting(boolean, date) from public, anon;
grant execute on function public.set_accepting(boolean, date) to authenticated;

create or replace function public.booking_needs_open_pro() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.pro_id is not null and not public.pro_accepting(new.pro_id) then
    raise exception 'pro not accepting: this pro is not taking new jobs right now';
  end if;
  return new;
end;
$$;
drop trigger if exists bookings_open_pro on public.bookings;
create trigger bookings_open_pro before insert on public.bookings for each row execute function public.booking_needs_open_pro();

-- ───────── 3) colleagues ─────────
alter table public.conversations add column if not exists peer_id uuid references public.profiles (id) on delete cascade;
alter table public.pros add column if not exists colleague_chat text not null default 'all';
alter table public.pros drop constraint if exists pros_colleague_chat_check;
alter table public.pros add constraint pros_colleague_chat_check check (colleague_chat in ('all', 'contacts', 'off'));

create table if not exists public.pro_contacts (
  pro_id uuid not null references public.pros (id) on delete cascade,
  colleague_id uuid not null references public.pros (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (pro_id, colleague_id),
  check (pro_id <> colleague_id)
);
alter table public.pro_contacts enable row level security;
drop policy if exists pro_contacts_own on public.pro_contacts;
create policy pro_contacts_own on public.pro_contacts for all using (pro_id = auth.uid()) with check (pro_id = auth.uid());
grant select, insert, delete on public.pro_contacts to authenticated;

-- May `sender` (a pro) write to colleague `target`? Decided by the target's setting.
create or replace function public.pro_chat_allowed(sender uuid, target uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case (select colleague_chat from public.pros where id = target)
    when 'off' then false
    when 'contacts' then exists (select 1 from public.pro_contacts where pro_id = target and colleague_id = sender)
    else true end;
$$;
grant execute on function public.pro_chat_allowed(uuid, uuid) to authenticated;

-- A pro-to-pro chat with no job between them is a colleague chat.
create or replace function public.is_colleague_chat(c public.conversations) returns boolean
language sql stable security definer set search_path = public as $$
  select c.pro_id is not null and c.peer_id is null and public.is_verified_pro(c.client_id) and public.is_verified_pro(c.pro_id)
    and not exists (select 1 from public.bookings b where b.client_id = c.client_id and b.pro_id = c.pro_id);
$$;

-- ───────── 4) neighbors ─────────
create table if not exists public.neighbor_settings (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  open boolean not null default false,
  city text check (char_length(city) <= 60),
  street text check (char_length(street) <= 80),
  scope text not null default 'city' check (scope in ('street', 'city', 'bayarea')),
  interests text[] not null default '{}' check (interests <@ array['plumbing', 'electrical', 'handyman', 'construction']),
  about text check (char_length(about) <= 200),
  updated_at timestamptz not null default now()
);
alter table public.neighbor_settings enable row level security;
drop policy if exists neighbor_settings_own on public.neighbor_settings;
create policy neighbor_settings_own on public.neighbor_settings for all using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.neighbor_settings to authenticated;

create table if not exists public.neighbor_blocks (
  user_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, blocked_id)
);
alter table public.neighbor_blocks enable row level security;
drop policy if exists neighbor_blocks_own on public.neighbor_blocks;
create policy neighbor_blocks_own on public.neighbor_blocks for all using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, delete on public.neighbor_blocks to authenticated;

-- Does `a`'s chosen circle reach `b`? (street → same street and city; city → same city; bayarea → everyone)
create or replace function public.neighbor_reach(a public.neighbor_settings, b public.neighbor_settings) returns boolean
language sql immutable as $$
  select case a.scope
    when 'bayarea' then true
    when 'city' then a.city is not null and lower(a.city) = lower(b.city)
    else a.city is not null and a.street is not null and lower(a.city) = lower(b.city) and lower(trim(a.street)) = lower(trim(b.street)) end;
$$;

-- Both opted in, each inside the other's circle, interests overlap when either chose some, and nobody blocked anyone.
create or replace function public.neighbors_match(x uuid, y uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select x <> y and exists (
    select 1 from public.neighbor_settings a, public.neighbor_settings b
    where a.user_id = x and b.user_id = y and a.open and b.open
      and public.neighbor_reach(a, b) and public.neighbor_reach(b, a)
      and (cardinality(a.interests) = 0 or cardinality(b.interests) = 0 or a.interests && b.interests))
    and not exists (select 1 from public.neighbor_blocks k where (k.user_id = x and k.blocked_id = y) or (k.user_id = y and k.blocked_id = x));
$$;

create or replace function public.my_neighbors(lim int default 60)
returns table (user_id uuid, name text, city text, street text, interests text[], about text)
language sql stable security definer set search_path = public as $$
  select b.user_id, public.public_name(b.user_id), b.city,
    case when a.street is not null and lower(trim(a.street)) = lower(trim(b.street)) and lower(a.city) = lower(b.city) then b.street end,
    b.interests, b.about
  from public.neighbor_settings a join public.neighbor_settings b on b.user_id <> a.user_id
  where a.user_id = auth.uid() and public.neighbors_match(a.user_id, b.user_id)
  order by (lower(b.city) = lower(a.city)) desc, b.updated_at desc
  limit least(coalesce(lim, 60), 200);
$$;
grant execute on function public.my_neighbors(int) to authenticated;

-- Neighbor chats are conversations with a peer instead of a pro or company.
alter table public.conversations add column if not exists peer_id uuid references public.profiles (id) on delete cascade;
do $$ declare r record; begin
  for r in select conname from pg_constraint where conrelid = 'public.conversations'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%company_id IS NOT NULL%'
  loop execute format('alter table public.conversations drop constraint %I', r.conname); end loop;
end $$;
alter table public.conversations add constraint conversations_target_check check (
  (peer_id is null and (company_id is not null or pro_id is not null)) or (peer_id is not null and company_id is null and pro_id is null));
drop index if exists public.conversations_one_per_pair;
create unique index conversations_one_per_pair on public.conversations (client_id,
  coalesce(pro_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(company_id, '00000000-0000-0000-0000-000000000000'::uuid),
  coalesce(peer_id, '00000000-0000-0000-0000-000000000000'::uuid));

create or replace function public.in_conversation(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.conversations c where c.id = cid and (
    c.client_id = auth.uid() or c.pro_id = auth.uid() or c.peer_id = auth.uid()
    or (c.company_id is not null and public.is_company_staff(c.company_id))));
$$;
drop policy if exists conversations_read on public.conversations;
create policy conversations_read on public.conversations for select using (
  client_id = auth.uid() or pro_id = auth.uid() or peer_id = auth.uid() or (company_id is not null and public.is_company_staff(company_id)) or public.is_admin());

-- New chat: colleague rules and neighbor rules are checked here.
create or replace function public.conversation_rules() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.peer_id is not null then
    if not public.neighbors_match(new.client_id, new.peer_id) then raise exception 'neighbor chat closed: you are not matched as neighbors'; end if;
  elsif public.is_colleague_chat(new) and not public.pro_chat_allowed(new.client_id, new.pro_id) then
    raise exception 'colleague chat closed: this pro does not take messages from colleagues';
  end if;
  return new;
end;
$$;
drop trigger if exists conversations_rules on public.conversations;
create trigger conversations_rules before insert on public.conversations for each row execute function public.conversation_rules();

-- New message: the same rules, both ways (a closed setting also stops replies in old chats).
create or replace function public.message_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare c public.conversations; other uuid;
begin
  select * into c from public.conversations where id = new.conversation_id;
  if c.peer_id is not null then
    if not public.neighbors_match(c.client_id, c.peer_id) then raise exception 'neighbor chat closed: you are no longer matched as neighbors'; end if;
  elsif public.is_colleague_chat(c) then
    other := case when new.sender_id = c.client_id then c.pro_id else c.client_id end;
    if not public.pro_chat_allowed(new.sender_id, other) then raise exception 'colleague chat closed: this pro does not take messages from colleagues'; end if;
  end if;
  new.flagged := new.body ~* '(\d{3}[\s.)-]*\d{3}[\s.-]*\d{4})|([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})|(https?://|www\.)'
    and not public.is_colleague_chat(c)
    and not exists (select 1 from public.bookings b where b.client_id = c.client_id
      and (b.pro_id = c.pro_id or b.company_id = c.company_id) and b.status in ('confirmed', 'on_the_way', 'in_progress', 'done'));
  return new;
end;
$$;

-- Notify the other side, including neighbor chats.
create or replace function public.message_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare c public.conversations; who text;
begin
  select * into c from public.conversations where id = new.conversation_id;
  update public.conversations set last_message_at = new.created_at where id = c.id;
  who := public.public_name(new.sender_id);
  if c.peer_id is not null then
    perform public.notify(case when new.sender_id = c.client_id then c.peer_id else c.client_id end, format('New message from %s.', who), '/messages/' || c.id);
  elsif new.sender_id = c.client_id then
    if c.pro_id is not null then perform public.notify(c.pro_id, format('New message from %s.', who), '/messages/' || c.id); end if;
    if c.company_id is not null then
      perform public.notify(m.profile_id, format('New message from %s.', who), '/messages/' || c.id)
        from public.company_members m where m.company_id = c.company_id and m.role in ('owner', 'manager');
    end if;
  else
    perform public.notify(c.client_id, 'You have a new message.', '/messages/' || c.id);
  end if;
  return new;
end;
$$;

-- Photo search: a client photographs a problem, AI recognizes the job, and we show pros who have done it,
-- with their photos of that kind of job. Job photos (before/after) stay private unless the pro shows them
-- on their page; the client of that job can always hide them again.

alter table public.pro_photos add column if not exists service_id text references public.services (id) on delete set null;
alter table public.pro_photos add column if not exists public boolean not null default false;
alter table public.pro_photos add column if not exists client_hidden boolean not null default false;
create index if not exists pro_photos_service_idx on public.pro_photos (service_id) where service_id is not null;

-- Job photos get the job's service automatically; a photo the client hid can't be shown again.
create or replace function public.pro_photo_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.booking_id is not null and new.service_id is null then
    select service_id into new.service_id from public.bookings where id = new.booking_id;
  end if;
  if new.client_hidden then new.public := false; end if;
  return new;
end;
$$;
drop trigger if exists pro_photos_before on public.pro_photos;
create trigger pro_photos_before before insert or update on public.pro_photos for each row execute function public.pro_photo_before();

drop policy if exists pro_photos_read on public.pro_photos;
create policy pro_photos_read on public.pro_photos for select using (
  pro_id = auth.uid() or public.is_admin()
  or ((kind = 'portfolio' or public) and exists (select 1 from public.pros p where p.id = pro_id and p.status = 'verified'))
  or (booking_id is not null and exists (select 1 from public.bookings b where b.id = booking_id))
);

-- The client of a job hides its photos from the pro's public page (for good).
create or replace function public.hide_job_photos(b_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.bookings where id = b_id and client_id = auth.uid()) then raise exception 'not your job'; end if;
  update public.pro_photos set client_hidden = true, public = false where booking_id = b_id;
end;
$$;
grant execute on function public.hide_job_photos(uuid) to authenticated;

-- A small daily allowance of photo searches per visitor (each one is an AI call).
create table if not exists public.photo_search_log (
  id bigint generated always as identity primary key,
  who text not null,
  created_at timestamptz not null default now()
);
create index if not exists photo_search_log_who_idx on public.photo_search_log (who, created_at desc);
alter table public.photo_search_log enable row level security;
create or replace function public.photo_search_quota(who text, per_day int default 30) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.photo_search_log l where l.who = photo_search_quota.who and l.created_at > now() - interval '1 day') >= per_day then return false; end if;
  insert into public.photo_search_log (who) values (photo_search_quota.who);
  delete from public.photo_search_log where created_at < now() - interval '3 days';
  return true;
end;
$$;
grant execute on function public.photo_search_quota(text, int) to anon, authenticated;

-- Parts that pros installed on NovaFides jobs: NovaFides' own parts database.
-- "Max replaced this exact Grohe cartridge 3 times" — no client details are stored or shown.
create table if not exists public.job_parts (
  id bigint generated always as identity primary key,
  booking_id uuid not null references public.bookings (id) on delete cascade,
  pro_id uuid not null references public.pros (id) on delete cascade,
  service_id text references public.services (id) on delete set null,
  brand text check (char_length(brand) <= 40),
  part_no text check (char_length(part_no) <= 40),
  name text not null check (char_length(name) between 2 and 120),
  photo_url text check (char_length(photo_url) <= 500),
  part_key text generated always as (lower(regexp_replace(coalesce(part_no, ''), '[^A-Za-z0-9]', '', 'g'))) stored,
  created_at timestamptz not null default now()
);
create index if not exists job_parts_key_idx on public.job_parts (part_key) where part_key <> '';
create index if not exists job_parts_brand_idx on public.job_parts (lower(brand));
alter table public.job_parts enable row level security;
drop policy if exists job_parts_read on public.job_parts;
create policy job_parts_read on public.job_parts for select using (
  pro_id = auth.uid() or public.is_admin() or public.is_verified_pro(pro_id));
drop policy if exists job_parts_insert on public.job_parts;
create policy job_parts_insert on public.job_parts for insert with check (
  pro_id = auth.uid() and exists (select 1 from public.bookings b where b.id = booking_id and b.pro_id = auth.uid() and b.status in ('in_progress', 'done')));
drop policy if exists job_parts_delete on public.job_parts;
create policy job_parts_delete on public.job_parts for delete using (pro_id = auth.uid() or public.is_admin());
grant select on public.job_parts to anon, authenticated;
grant insert, delete on public.job_parts to authenticated;
grant usage, select on all sequences in schema public to authenticated;

create or replace function public.job_part_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.service_id is null then select service_id into new.service_id from public.bookings where id = new.booking_id; end if;
  return new;
end;
$$;
drop trigger if exists job_parts_before on public.job_parts;
create trigger job_parts_before before insert on public.job_parts for each row execute function public.job_part_before();

-- Pros who installed a part: by exact part number, or by brand + words of the part type.
create or replace function public.parts_lookup(part_nos text[] default '{}', brand text default null, words text default null)
returns table (pro_id uuid, times bigint, part_no text, name text, photo_url text, exact boolean)
language sql stable security definer set search_path = public as $$
  with keys as (select lower(regexp_replace(k, '[^A-Za-z0-9]', '', 'g')) k from unnest(coalesce(part_nos, '{}')) k),
  m as (
    select j.*, (j.part_key <> '' and exists (select 1 from keys where k <> '' and (k = j.part_key or (length(k) >= 6 and length(j.part_key) >= 6 and (k like '%' || j.part_key or j.part_key like '%' || k))))) as exact
    from public.job_parts j join public.pros p on p.id = j.pro_id and p.status = 'verified'
    where (j.part_key <> '' and exists (select 1 from keys where k <> '' and (k = j.part_key or (length(k) >= 6 and length(j.part_key) >= 6 and (k like '%' || j.part_key or j.part_key like '%' || k)))))
       or (parts_lookup.brand is not null and parts_lookup.brand <> '' and lower(j.brand) = lower(parts_lookup.brand)
           and (parts_lookup.words is null or exists (select 1 from regexp_split_to_table(lower(parts_lookup.words), '\s+') w where length(w) > 3 and lower(j.name) like '%' || w || '%')))
  )
  select pro_id, count(*), (array_agg(part_no order by created_at desc))[1], (array_agg(name order by created_at desc))[1],
         (array_agg(photo_url order by created_at desc) filter (where photo_url is not null))[1], bool_or(exact)
  from m group by pro_id order by bool_or(exact) desc, count(*) desc limit 20;
$$;
grant execute on function public.parts_lookup(text[], text, text) to anon, authenticated;

-- Quotes in chat and a clear order flow:
--   pro sends a quote in the chat → client accepts (price agreed) → client picks a time (visit requested)
--   → pro confirms → on the way → in progress → pro marks done → client confirms the job is complete.
-- A changed scope is a new version of the quote; old versions stay in the history.
-- "Report a problem" inside an order goes to the NovaFides team with the order attached.

-- ───────── bookings: a "needs time" step, link to the accepted quote, client confirmation ─────────
do $$ declare r record; begin
  for r in select conname from pg_constraint where conrelid = 'public.bookings'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%assigning%'
  loop execute format('alter table public.bookings drop constraint %I', r.conname); end loop;
end $$;
alter table public.bookings add constraint bookings_status_check
  check (status in ('assigning', 'needs_time', 'requested', 'confirmed', 'on_the_way', 'in_progress', 'done', 'cancelled'));
alter table public.bookings add column if not exists quote_id uuid;
alter table public.bookings add column if not exists client_confirmed_at timestamptz;

-- ───────── quotes ─────────
create table if not exists public.quotes (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  booking_id uuid references public.bookings (id) on delete set null,
  pro_id uuid not null references public.pros (id) on delete cascade,
  client_id uuid not null references public.profiles (id) on delete cascade,
  service_id text references public.services (id) on delete set null,
  title text not null check (char_length(title) between 3 and 120),
  lines jsonb not null default '[]',
  total numeric(10,2) not null default 0,
  includes text check (char_length(includes) <= 1000),
  notes text check (char_length(notes) <= 1000),
  valid_until date,
  version int not null default 1,
  replaces uuid references public.quotes (id) on delete set null,
  status text not null default 'sent' check (status in ('sent', 'accepted', 'declined', 'replaced', 'withdrawn')),
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists quotes_conv_idx on public.quotes (conversation_id, created_at);
create index if not exists quotes_booking_idx on public.quotes (booking_id);
alter table public.bookings drop constraint if exists bookings_quote_fk;
alter table public.bookings add constraint bookings_quote_fk foreign key (quote_id) references public.quotes (id) on delete set null;
alter table public.quotes enable row level security;
drop policy if exists quotes_read on public.quotes;
create policy quotes_read on public.quotes for select using (
  client_id = auth.uid() or pro_id = auth.uid() or public.is_admin()
  or exists (select 1 from public.pros p where p.id = pro_id and p.company_id is not null and public.is_company_staff(p.company_id)));
grant select on public.quotes to authenticated;
-- all writes go through the functions below

create or replace function public.send_quote(conv uuid, title text, lines jsonb, includes text default null, notes text default null,
  valid_until date default null, service text default null, booking uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare c public.conversations; b public.bookings; prev public.quotes; q_id uuid; tot numeric := 0; l jsonb; v int := 1;
begin
  select * into c from public.conversations where id = conv;
  if c.id is null or c.pro_id is distinct from auth.uid() or c.peer_id is not null then raise exception 'not your chat'; end if;
  if jsonb_typeof(lines) <> 'array' or jsonb_array_length(lines) not between 1 and 20 then raise exception 'quote needs 1 to 20 lines'; end if;
  for l in select * from jsonb_array_elements(lines) loop
    if coalesce(l->>'kind', '') not in ('labor', 'material', 'trip', 'urgent', 'discount', 'other')
       or char_length(coalesce(l->>'label', '')) not between 1 and 80
       or (l->>'amount')::numeric < 0 or (l->>'amount')::numeric > 500000 then raise exception 'bad quote line'; end if;
    tot := tot + case when l->>'kind' = 'discount' then -1 else 1 end * (l->>'amount')::numeric;
  end loop;
  if tot < 0 then raise exception 'quote total below zero'; end if;
  if service is not null and not exists (select 1 from public.services where id = service) then service := null; end if;
  if booking is not null then
    select * into b from public.bookings where id = booking;
    if b.id is null or b.pro_id is distinct from auth.uid() or b.client_id <> c.client_id or b.status in ('done', 'cancelled') then raise exception 'not your job'; end if;
  end if;
  -- the newest earlier quote in this chat (for this job, or still without a job) becomes the previous version
  select * into prev from public.quotes q where q.conversation_id = conv and q.booking_id is not distinct from booking
    and q.status in ('sent', 'accepted') order by q.created_at desc limit 1;
  if prev.id is not null then v := prev.version + 1; end if;
  update public.quotes set status = 'replaced', decided_at = now() where conversation_id = conv and booking_id is not distinct from booking and status = 'sent';
  insert into public.quotes (conversation_id, booking_id, pro_id, client_id, service_id, title, lines, total, includes, notes, valid_until, version, replaces)
    values (conv, booking, auth.uid(), c.client_id, coalesce(service, b.service_id), send_quote.title, lines, tot,
            nullif(trim(send_quote.includes), ''), nullif(trim(send_quote.notes), ''), send_quote.valid_until, v, prev.id)
    returning id into q_id;
  update public.conversations set last_message_at = now() where id = conv;
  perform public.notify(c.client_id, format('New quote from %s: $%s.', public.public_name(auth.uid()), to_char(tot, 'FM999G999G990D00')), '/messages/' || conv);
  return q_id;
end;
$$;
grant execute on function public.send_quote(uuid, text, jsonb, text, text, date, text, uuid) to authenticated;

-- Client accepts: the price is agreed. A new job waits for the client to pick a time; a changed scope updates the job.
create or replace function public.accept_quote(q_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare q public.quotes; b_id uuid;
begin
  select * into q from public.quotes where id = q_id for update;
  if q.id is null or q.client_id <> auth.uid() then raise exception 'not your quote'; end if;
  if q.status <> 'sent' then raise exception 'quote is no longer open'; end if;
  if q.valid_until is not null and q.valid_until < (now() at time zone 'America/Los_Angeles')::date then raise exception 'quote expired'; end if;
  if q.booking_id is null then
    insert into public.bookings (client_id, pro_id, service_id, status, chosen_by, price_estimate, quote_id)
      values (q.client_id, q.pro_id, q.service_id, 'needs_time', 'client', q.total, q.id) returning id into b_id;
  else
    b_id := q.booking_id;
    update public.quotes set status = 'replaced', decided_at = now() where booking_id = b_id and status = 'accepted';
    update public.bookings set price_estimate = q.total, quote_id = q.id where id = b_id;
  end if;
  update public.quotes set status = 'accepted', decided_at = now(), booking_id = b_id where id = q_id;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'quote_accepted', jsonb_build_object('quote', q_id, 'total', q.total, 'version', q.version));
  perform public.notify(q.pro_id, format('%s accepted your quote ($%s).', public.public_name(auth.uid()), to_char(q.total, 'FM999G999G990D00')), '/orders/' || b_id);
  return b_id;
end;
$$;
grant execute on function public.accept_quote(uuid) to authenticated;

create or replace function public.decline_quote(q_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare q public.quotes;
begin
  select * into q from public.quotes where id = q_id for update;
  if q.id is null or q.client_id <> auth.uid() then raise exception 'not your quote'; end if;
  if q.status <> 'sent' then raise exception 'quote is no longer open'; end if;
  update public.quotes set status = 'declined', decided_at = now() where id = q_id;
  perform public.notify(q.pro_id, format('%s declined your quote.', public.public_name(auth.uid())), '/messages/' || q.conversation_id);
end;
$$;
grant execute on function public.decline_quote(uuid) to authenticated;

create or replace function public.withdraw_quote(q_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.quotes set status = 'withdrawn', decided_at = now() where id = q_id and pro_id = auth.uid() and status = 'sent';
  if not found then raise exception 'quote is no longer open'; end if;
end;
$$;
grant execute on function public.withdraw_quote(uuid) to authenticated;

-- Client picks the visit time (and address) for an agreed job; the pro then confirms as usual.
create or replace function public.set_booking_time(b_id uuid, starts timestamptz, addr text) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or b.client_id <> auth.uid() then raise exception 'not your job'; end if;
  if b.status <> 'needs_time' then raise exception 'time already set'; end if;
  if starts is null or starts < now() then raise exception 'pick a time in the future'; end if;
  if char_length(coalesce(trim(addr), '')) < 5 then raise exception 'enter the job address'; end if;
  update public.bookings set starts_at = starts, address = trim(addr), status = 'requested' where id = b_id;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'time_set', jsonb_build_object('starts_at', starts));
  perform public.notify(b.pro_id, 'The client picked a time. Please confirm the visit.', '/orders/' || b_id);
end;
$$;
grant execute on function public.set_booking_time(uuid, timestamptz, text) to authenticated;

-- Pros cannot move a job forward before a time is picked.
create or replace function public.set_booking_status(b_id uuid, new_status text) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings;
begin
  select * into b from public.bookings where id = b_id for update;
  if not (b.pro_id = auth.uid() or (b.company_id is not null and public.is_company_staff(b.company_id))
          or (b.client_id = auth.uid() and new_status = 'cancelled')) then
    raise exception 'not allowed';
  end if;
  if new_status not in ('confirmed', 'on_the_way', 'in_progress', 'done', 'cancelled') then raise exception 'bad status'; end if;
  if b.status = 'needs_time' and new_status <> 'cancelled' then raise exception 'the client has not picked a time yet'; end if;
  update public.bookings set status = new_status where id = b_id;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'status', jsonb_build_object('status', new_status));
  if new_status = 'done' and b.service_id is not null and b.pro_id is not null then
    perform set_config('nf.trusted', '1', true);
    insert into public.pro_services (pro_id, service_id, jobs_count) values (b.pro_id, b.service_id, 1)
      on conflict (pro_id, service_id) do update set jobs_count = public.pro_services.jobs_count + 1;
    perform set_config('nf.trusted', '', true);
  end if;
  if new_status in ('on_the_way', 'done') then
    perform public.notify(b.client_id, case new_status when 'on_the_way' then 'Your pro is on the way.' else 'Your pro marked the job done. Please confirm and rate.' end, '/orders/' || b_id);
  end if;
end;
$$;

-- Client confirms the work is complete.
create or replace function public.confirm_done(b_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or b.client_id <> auth.uid() then raise exception 'not your job'; end if;
  if b.status <> 'done' then raise exception 'the pro has not marked it done yet'; end if;
  if b.client_confirmed_at is not null then return; end if;
  update public.bookings set client_confirmed_at = now() where id = b_id;
  insert into public.booking_events (booking_id, actor_id, type) values (b_id, auth.uid(), 'client_confirmed');
  if b.pro_id is not null then perform public.notify(b.pro_id, 'The client confirmed the job is complete.', '/orders/' || b_id); end if;
end;
$$;
grant execute on function public.confirm_done(uuid) to authenticated;

-- ───────── "Report a problem" on an order ─────────
create table if not exists public.problems (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('no_show', 'quality', 'price', 'damage', 'behavior', 'other')),
  body text not null check (char_length(body) between 5 and 2000),
  status text not null default 'open' check (status in ('open', 'resolved')),
  resolution text check (char_length(resolution) <= 1000),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists problems_booking_idx on public.problems (booking_id);
create index if not exists problems_open_idx on public.problems (created_at) where status = 'open';
alter table public.problems enable row level security;
create or replace function public.is_booking_party(b_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.bookings b where b.id = b_id and (b.client_id = auth.uid() or b.pro_id = auth.uid()
    or (b.company_id is not null and public.is_company_staff(b.company_id))));
$$;
drop policy if exists problems_read on public.problems;
create policy problems_read on public.problems for select using (reporter_id = auth.uid() or public.is_admin() or public.is_booking_party(booking_id));
drop policy if exists problems_insert on public.problems;
create policy problems_insert on public.problems for insert with check (reporter_id = auth.uid() and public.is_booking_party(booking_id) and status = 'open');
drop policy if exists problems_admin on public.problems;
create policy problems_admin on public.problems for update using (public.is_admin()) with check (public.is_admin());
grant select, insert on public.problems to authenticated;
grant update on public.problems to authenticated;

create or replace function public.problem_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare b public.bookings;
begin
  if tg_op = 'INSERT' then
    if (select count(*) from public.problems where reporter_id = new.reporter_id and created_at > now() - interval '1 day') > 5 then
      raise exception 'problem limit: 5 per day';
    end if;
    select * into b from public.bookings where id = new.booking_id;
    perform public.notify(p.id, 'New problem report on a job.', '/admin') from public.profiles p where p.role = 'admin';
    perform public.notify(x, 'A problem was reported on your job. The NovaFides team will help.', '/orders/' || new.booking_id)
      from unnest(array[b.client_id, b.pro_id]) x where x is not null and x <> new.reporter_id;
  elsif new.status = 'resolved' and old.status = 'open' then
    new.resolved_at := now();
    perform public.notify(new.reporter_id, 'Your problem report was answered.', '/orders/' || new.booking_id);
  end if;
  return new;
end;
$$;
drop trigger if exists problems_after_insert on public.problems;
create trigger problems_after_insert before insert on public.problems for each row execute function public.problem_after();
drop trigger if exists problems_after_update on public.problems;
create trigger problems_after_update before update on public.problems for each row execute function public.problem_after();

-- A finished job frees its time (it already shows as free); only active jobs block double-booking.
drop index if exists public.bookings_no_double;
create unique index bookings_no_double on public.bookings (pro_id, starts_at)
  where status not in ('cancelled', 'done') and pro_id is not null and starts_at is not null;

-- Trust badges with dates, insurance only confirmed by NovaFides, pinned posts and post types, colleague notifications.

-- ───────── when each check was done ─────────
alter table public.pros add column if not exists id_checked_at timestamptz;
alter table public.pros add column if not exists insurance_checked_at timestamptz;
alter table public.pros add column if not exists insurance_claimed boolean not null default false;

-- A pro may say they are insured (shown to the admin); only the admin turns on the "Insured" badge.
create or replace function public.pro_trust_fields() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    new.insurance_claimed := coalesce(new.insured, false);
    new.insured := case when tg_op = 'INSERT' then false else old.insured end;
    if tg_op = 'UPDATE' then new.insurance_checked_at := old.insurance_checked_at; new.id_checked_at := old.id_checked_at; end if;
  else
    if new.id_verified and (tg_op = 'INSERT' or not old.id_verified) then new.id_checked_at := now(); end if;
    if new.insured and (tg_op = 'INSERT' or not old.insured) then new.insurance_checked_at := now(); end if;
    if not new.id_verified then new.id_checked_at := null; end if;
    if not new.insured then new.insurance_checked_at := null; end if;
  end if;
  return new;
end;
$$;
drop trigger if exists pros_trust_fields on public.pros;
create trigger pros_trust_fields before insert or update of insured, id_verified, insurance_checked_at, id_checked_at on public.pros
  for each row execute function public.pro_trust_fields();
-- existing confirmed checks: use the approval time we have
update public.pros set insurance_claimed = insured where insured and not insurance_claimed;

-- ───────── posts: pinned and a type ─────────
alter table public.posts add column if not exists pinned boolean not null default false;
alter table public.posts add column if not exists tag text not null default 'work' check (tag in ('work', 'tip', 'question', 'partner'));
create policy posts_update on public.posts for update using (pro_id = auth.uid()) with check (pro_id = auth.uid());
grant update on public.posts to authenticated;
create or replace function public.limit_pins() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.pinned and not coalesce(old.pinned, false) and (select count(*) from public.posts where pro_id = new.pro_id and pinned and id <> new.id) >= 3 then
    raise exception 'pin limit: 3 pinned posts';
  end if;
  return new;
end;
$$;
drop trigger if exists posts_pins on public.posts;
create trigger posts_pins before update of pinned on public.posts for each row execute function public.limit_pins();

-- ───────── colleagues: the other pro is told, and both see when it is mutual ─────────
create or replace function public.contact_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.notify(new.colleague_id, format('%s added you as a colleague.', public.public_name(new.pro_id)),
    '/' || (select slug from public.pros where id = new.pro_id));
  return new;
end;
$$;
drop trigger if exists pro_contacts_notify on public.pro_contacts;
create trigger pro_contacts_notify after insert on public.pro_contacts for each row execute function public.contact_notify();

-- Who added me as a colleague (ids only) — to show "mutual".
create or replace function public.added_me() returns setof uuid
language sql stable security definer set search_path = public as $$
  select pro_id from public.pro_contacts where colleague_id = auth.uid();
$$;
grant execute on function public.added_me() to authenticated;

-- Demo profiles, photos on the first request, and "I have the same problem" requests from a pro's work example.

-- Demo (example) profiles: clearly labeled, never bookable, never counted as available.
alter table public.pros add column if not exists is_demo boolean not null default false;
update public.pros set is_demo = true where id::text like '7e570000-0000-4000-8000-00000000000_';
create or replace function public.booking_needs_open_pro() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.pro_id is not null and exists (select 1 from public.pros where id = new.pro_id and is_demo) then
    raise exception 'demo profile: this is an example profile and cannot be booked';
  end if;
  if new.pro_id is not null and not public.pro_accepting(new.pro_id) then
    raise exception 'pro not accepting: this pro is not taking new jobs right now';
  end if;
  return new;
end;
$$;
-- only an admin marks or unmarks a demo profile
create or replace function public.protect_demo() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- signed-in users other than admins cannot change it; the database owner (SQL editor, migrations) can
  if auth.uid() is not null and not public.is_admin() then new.is_demo := old.is_demo; end if;
  return new;
end;
$$;
drop trigger if exists pros_protect_demo on public.pros;
create trigger pros_protect_demo before update of is_demo on public.pros for each row execute function public.protect_demo();

-- Photos sent with a booking request (up to 6).
alter table public.bookings add column if not exists photos text[] not null default '{}';
alter table public.bookings drop constraint if exists bookings_photos_check;
alter table public.bookings add constraint bookings_photos_check check (cardinality(photos) <= 6);

-- "I have the same problem": a request that started from one of the pro's work examples.
create table if not exists public.work_requests (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.profiles (id) on delete cascade,
  pro_id uuid not null references public.pros (id) on delete cascade,
  post_id uuid references public.posts (id) on delete set null,
  photo_id uuid references public.pro_photos (id) on delete set null,
  conversation_id uuid references public.conversations (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists work_requests_pro_idx on public.work_requests (pro_id, created_at desc);
alter table public.work_requests enable row level security;
drop policy if exists work_requests_read on public.work_requests;
create policy work_requests_read on public.work_requests for select using (client_id = auth.uid() or pro_id = auth.uid() or public.is_admin());
drop policy if exists work_requests_insert on public.work_requests;
create policy work_requests_insert on public.work_requests for insert with check (client_id = auth.uid() and client_id <> pro_id);
grant select, insert on public.work_requests to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- Honest rating: every review stays visible, but reviews that follow a suspicious pattern count less (or not at all)
-- in the rating, and a moderator looks at them. An honest one-off negative review always counts in full.
--
-- How a review's weight is chosen (public.review_recalc_client):
--   * competitor pattern: the author praises one pro (4.5+) and gives 2 or more other pros 2 stars or less, while those
--     pros are rated at least 2 stars higher by everyone else → weight 0 on all of that author's reviews, to the queue;
--   * harsh pattern: the author has 3+ comparable reviews and is on average 1.5+ stars below what everyone else gives
--     the same pros → the reviews that are 1.5+ below count 25%, to the queue;
--   * praise pattern: the same, 1.5+ above → those reviews count 25%, to the queue;
--   * resolved with the pro, 3 stars or less → counts 50% (the problem was fixed);
--   * otherwise → 100%.
--   "Comparable" means the pro has at least 3 reviews from other clients. A moderator's decision is final.
-- Display rating = weighted average. Search order uses a Bayesian score so 1 review of 5.0 does not beat 40 reviews of 4.9.

alter table public.reviews
  add column if not exists weight numeric(3,2) not null default 1 check (weight between 0 and 1),
  add column if not exists weight_reason text check (weight_reason in ('competitor', 'harsh', 'praise', 'resolved', 'admin')),
  add column if not exists weight_by_admin boolean not null default false,
  add column if not exists needs_review boolean not null default false,
  add column if not exists helpful_count int not null default 0;

create index if not exists reviews_client_idx on public.reviews (client_id);
create index if not exists reviews_queue_idx on public.reviews (needs_review) where needs_review;

-- A client cannot set the platform's own fields when writing a review.
create or replace function public.review_clean_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    new.weight := 1; new.weight_reason := null; new.weight_by_admin := false; new.needs_review := false;
    new.helpful_count := 0; new.hidden := false; new.resolved := false;
  end if;
  return new;
end;
$$;
drop trigger if exists reviews_clean on public.reviews;
create trigger reviews_clean before insert on public.reviews for each row execute function public.review_clean_insert();

create or replace function public.review_score(r public.reviews) returns numeric
language sql immutable as $$ select (r.punctuality + r.workmanship + r.cleanliness + r.communication + r.pricing) / 5.0 $$;

create or replace function public.review_devs(cid uuid)
returns table (id uuid, s numeric, dev numeric, resolved boolean)
language sql stable security definer set search_path = public as $$
  select r.id, public.review_score(r), case when o.n >= 3 then public.review_score(r) - o.m end, r.resolved
  from public.reviews r
  left join lateral (
    -- compare with what others give, leaving out reviews already found to follow a pattern
    select count(*) filter (where x.weight > 0) as n, sum(x.weight * public.review_score(x)) / nullif(sum(x.weight), 0) as m from public.reviews x
    where x.pro_id = r.pro_id and x.client_id <> r.client_id and not x.hidden
  ) o on true
  where r.client_id = cid and not r.hidden
$$;
revoke execute on function public.review_devs(uuid) from public, anon, authenticated;

create or replace function public.review_recalc_client(cid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  k int; mean_dev numeric; praised int; trashed int; flag text;
begin
  -- each review of this author: its score and how far it is from what other clients give the same pro
  select count(dev), avg(dev), count(*) filter (where s >= 4.5), count(*) filter (where s <= 2 and dev <= -2)
    into k, mean_dev, praised, trashed
  from public.review_devs(cid);

  flag := case
    when praised >= 1 and trashed >= 2 then 'competitor'
    when k >= 3 and mean_dev <= -1.5 then 'harsh'
    when k >= 3 and mean_dev >= 1.5 then 'praise'
  end;

  update public.reviews r set weight = v.w, weight_reason = v.why, needs_review = coalesce(v.why in ('competitor', 'harsh', 'praise'), false)
  from (
    select d.id,
      case when flag = 'competitor' then 'competitor'
           when flag = 'harsh' and d.dev <= -1.5 then 'harsh'
           when flag = 'praise' and d.dev >= 1.5 then 'praise'
           when d.resolved and d.s <= 3 then 'resolved' end as why,
      case when flag = 'competitor' then 0
           when flag = 'harsh' and d.dev <= -1.5 then 0.25
           when flag = 'praise' and d.dev >= 1.5 then 0.25
           when d.resolved and d.s <= 3 then 0.5 else 1 end as w
    from public.review_devs(cid) d
  ) v
  where r.id = v.id and not r.weight_by_admin
    and (r.weight, r.weight_reason) is distinct from (v.w, v.why);
end;
$$;
revoke execute on function public.review_recalc_client(uuid) from public, anon, authenticated;

-- A new or changed review moves the comparison for everyone who reviewed the same pro.
create or replace function public.review_weights_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
declare c uuid;
begin
  for c in select distinct client_id from public.reviews where pro_id = new.pro_id or client_id = new.client_id loop
    perform public.review_recalc_client(c);
  end loop;
  return null;
end;
$$;
drop trigger if exists reviews_weights on public.reviews;
create trigger reviews_weights after insert or update of punctuality, workmanship, cleanliness, communication, pricing, hidden, resolved
  on public.reviews for each row execute function public.review_weights_trigger();

-- Moderator decision on a review in the queue: 'count' (counts in full), 'keep' (keep the reduced weight).
-- Hiding stays a separate step and only for broken rules (fake, threat, abuse, personal data).
create or replace function public.admin_review_decide(rid uuid, decision text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if decision = 'count' then
    update public.reviews set weight = 1, weight_reason = 'admin', weight_by_admin = true, needs_review = false where id = rid;
  elsif decision = 'keep' then
    update public.reviews set weight_by_admin = true, needs_review = false where id = rid;
  else raise exception 'unknown decision'; end if;
end;
$$;
grant execute on function public.admin_review_decide(uuid, text) to authenticated;

-- "Helpful" votes: anyone signed in, except the author and the pro being reviewed; one vote each.
create table if not exists public.review_helpful (
  review_id uuid not null references public.reviews (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (review_id, user_id)
);
alter table public.review_helpful enable row level security;
drop policy if exists helpful_read on public.review_helpful;
create policy helpful_read on public.review_helpful for select using (user_id = auth.uid());
drop policy if exists helpful_insert on public.review_helpful;
create policy helpful_insert on public.review_helpful for insert with check (
  user_id = auth.uid() and exists (select 1 from public.reviews r where r.id = review_id
    and r.publish_at <= now() and not r.hidden and r.client_id <> auth.uid() and r.pro_id <> auth.uid()));
drop policy if exists helpful_delete on public.review_helpful;
create policy helpful_delete on public.review_helpful for delete using (user_id = auth.uid());
grant select, insert, delete on public.review_helpful to authenticated;

create or replace function public.review_helpful_count() returns trigger
language plpgsql security definer set search_path = public as $$
declare rid uuid := coalesce(new.review_id, old.review_id);
begin
  update public.reviews set helpful_count = (select count(*) from public.review_helpful where review_id = rid) where id = rid;
  return null;
end;
$$;
drop trigger if exists review_helpful_count on public.review_helpful;
create trigger review_helpful_count after insert or delete on public.review_helpful
  for each row execute function public.review_helpful_count();

-- Ratings: weighted average for display, Bayesian score (3 virtual reviews of 4.2) for ordering.
create or replace view public.pro_stats with (security_invoker = true) as
with pub as (
  select r.*, public.review_score(r) as s from public.reviews r where r.publish_at <= now() and not r.hidden
)
select p.id as pro_id,
       count(r.id) as reviews,
       round(sum(r.weight * r.s) / nullif(sum(r.weight), 0), 2) as rating,
       round(sum(r.weight * r.punctuality) / nullif(sum(r.weight), 0) * 20) as punctuality,
       round(sum(r.weight * r.workmanship) / nullif(sum(r.weight), 0) * 20) as workmanship,
       round(sum(r.weight * r.cleanliness) / nullif(sum(r.weight), 0) * 20) as cleanliness,
       round(sum(r.weight * r.communication) / nullif(sum(r.weight), 0) * 20) as communication,
       round(sum(r.weight * r.pricing) / nullif(sum(r.weight), 0) * 20) as pricing,
       (select coalesce(sum(jobs_count), 0) from public.pro_services ps where ps.pro_id = p.id) as jobs,
       count(r.id) filter (where r.weight < 1) as not_full,
       round((3 * 4.2 + coalesce(sum(r.weight * r.s), 0)) / (3 + coalesce(sum(r.weight), 0)), 3) as rank_score
from public.pros p
left join pub r on r.pro_id = p.id
group by p.id;
grant select on public.pro_stats to anon, authenticated;

-- Terms of Use and Privacy Policy: which version each person accepted, and when.
alter table public.profiles
  add column if not exists terms_version text,
  add column if not exists terms_accepted_at timestamptz;

-- New accounts: the sign-in form sends the accepted version with the sign-up.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, role, terms_version, terms_accepted_at)
  values (new.id,
          coalesce(new.raw_user_meta_data ->> 'full_name', ''),
          coalesce(nullif(new.raw_user_meta_data ->> 'role', ''), 'client'),
          nullif(new.raw_user_meta_data ->> 'terms_version', ''),
          case when coalesce(new.raw_user_meta_data ->> 'terms_version', '') <> '' then now() end)
  on conflict (id) do nothing;
  return new;
end;
$$;

-- Existing accounts accept the current version when they sign in (the same checkbox).
create or replace function public.accept_terms(v text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  if v is null or length(v) > 20 then raise exception 'bad version'; end if;
  update public.profiles set terms_version = v, terms_accepted_at = now()
  where id = auth.uid() and terms_version is distinct from v;
end;
$$;
revoke execute on function public.accept_terms(text) from public, anon;
grant execute on function public.accept_terms(text) to authenticated;

-- Discovery: "clients with similar picks choose…", saved searches, client "My project" posts confirmed by the pro, a simple public client card.

-- ── Who likes which pro (private; only counts leave the database) ──
-- A like = the client saved the pro (♥), rated them 4.5+ in a counted review, or booked them again (2+ finished jobs).
-- Only real clients count: people with a finished NovaFides job who are not pros themselves.
create or replace function public.client_likes() returns table (user_id uuid, pro_id uuid)
language sql stable security definer set search_path = public as $$
  with l as (
    select s.user_id, s.pro_id from public.pro_saves s where s.status = 'saved'
    union
    select r.client_id, r.pro_id from public.reviews r where not r.hidden and r.weight > 0 and public.review_score(r) >= 4.5
    union
    select b.client_id, b.pro_id from public.bookings b where b.status = 'done' and b.pro_id is not null group by 1, 2 having count(*) >= 2
  )
  select l.user_id, l.pro_id from l
  where not exists (select 1 from public.pros x where x.id = l.user_id)
    and exists (select 1 from public.bookings d where d.client_id = l.user_id and d.status = 'done');
$$;
revoke execute on function public.client_likes() from public, anon, authenticated;

-- Pros that clients with picks like mine also like (other trades too). Shown only when 3+ different clients agree.
create or replace function public.similar_picks(t text default null, lim int default 6) returns table (pro_id uuid, n bigint)
language sql stable security definer set search_path = public as $$
  with likes as (select * from public.client_likes()),
       mine as (select l.pro_id from likes l where l.user_id = auth.uid()),
       peers as (select distinct l.user_id from likes l where l.pro_id in (select pro_id from mine) and l.user_id <> auth.uid())
  select l.pro_id, count(distinct l.user_id) as n
  from likes l
  join peers using (user_id)
  join public.pros p on p.id = l.pro_id and p.status = 'verified' and not p.is_demo and (t is null or p.trade = t)
  where auth.uid() is not null
    and l.pro_id not in (select pro_id from mine)
    and l.pro_id <> auth.uid()
    and not exists (select 1 from public.pro_saves h where h.user_id = auth.uid() and h.pro_id = l.pro_id and h.status = 'hidden')
  group by l.pro_id having count(distinct l.user_id) >= 3
  order by 2 desc limit least(lim, 24);
$$;

-- On a pro's page: "Clients who chose X also choose…" (3+ different clients).
create or replace function public.also_chosen(p uuid, lim int default 6) returns table (pro_id uuid, n bigint)
language sql stable security definer set search_path = public as $$
  with likes as (select * from public.client_likes()),
       fans as (select distinct l.user_id from likes l where l.pro_id = p)
  select l.pro_id, count(distinct l.user_id) as n
  from likes l join fans using (user_id)
  join public.pros x on x.id = l.pro_id and x.status = 'verified' and not x.is_demo
  where l.pro_id <> p
  group by l.pro_id having count(distinct l.user_id) >= 3
  order by 2 desc limit least(lim, 24);
$$;
grant execute on function public.similar_picks(text, int), public.also_chosen(uuid, int) to anon, authenticated;

-- ── Saved searches: "tell me when a new verified pro joins" ──
create table if not exists public.saved_searches (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  trade text check (trade in ('plumbing', 'electrical', 'handyman', 'construction')),
  city text check (char_length(city) <= 60),
  created_at timestamptz not null default now(),
  unique (user_id, trade, city)
);
alter table public.saved_searches enable row level security;
drop policy if exists saved_searches_own on public.saved_searches;
create policy saved_searches_own on public.saved_searches for all using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, delete on public.saved_searches to authenticated;

create or replace function public.limit_saved_searches() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.saved_searches where user_id = new.user_id) >= 10 then raise exception 'saved search limit: 10'; end if;
  return new;
end;
$$;
drop trigger if exists saved_searches_limit on public.saved_searches;
create trigger saved_searches_limit before insert on public.saved_searches for each row execute function public.limit_saved_searches();

create or replace function public.pro_verified_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'verified' and not coalesce(new.is_demo, false) and (tg_op = 'INSERT' or old.status is distinct from 'verified') then
    perform public.notify(s.user_id, format('New verified pro on NovaFides: %s.', new.display_name), '/pro/' || new.slug)
    from public.saved_searches s
    where (s.trade is null or s.trade = new.trade)
      and (s.city is null or coalesce(new.area, '') ilike '%' || s.city || '%' or coalesce(new.online_area, '') ilike '%' || s.city || '%')
      and s.user_id <> new.id;
  end if;
  return new;
end;
$$;
drop trigger if exists pros_verified_notify on public.pros;
create trigger pros_verified_notify after insert or update of status on public.pros for each row execute function public.pro_verified_notify();

-- ── Client "My project": a client shows finished work and tags the pro; it goes public only after the pro confirms it ──
create table if not exists public.client_projects (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  pro_id uuid not null references public.pros (id) on delete cascade,
  author_name text not null default '',
  body text not null default '' check (char_length(body) <= 1000),
  photos text[] not null default '{}' check (cardinality(photos) between 1 and 6),
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'declined')),
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists client_projects_pro_idx on public.client_projects (pro_id, created_at desc);
create index if not exists client_projects_client_idx on public.client_projects (client_id, created_at desc);
alter table public.client_projects enable row level security;
drop policy if exists client_projects_read on public.client_projects;
create policy client_projects_read on public.client_projects for select using (
  client_id = auth.uid() or pro_id = auth.uid() or public.is_admin()
  or (status = 'confirmed' and exists (select 1 from public.pros p where p.id = pro_id and p.status = 'verified')));
drop policy if exists client_projects_insert on public.client_projects;
create policy client_projects_insert on public.client_projects for insert with check (client_id = auth.uid());
drop policy if exists client_projects_delete on public.client_projects;
create policy client_projects_delete on public.client_projects for delete using (client_id = auth.uid() or public.is_admin());
grant select on public.client_projects to anon;
grant select, insert, delete on public.client_projects to authenticated;

create or replace function public.client_project_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.pros where id = new.client_id) then raise exception 'only clients post projects'; end if;
  if not exists (select 1 from public.pros where id = new.pro_id and status = 'verified' and not is_demo) then raise exception 'pick a verified pro'; end if;
  if (select count(*) from public.client_projects where client_id = new.client_id and created_at > now() - interval '1 day') >= 3 then
    raise exception 'project limit: 3 per day';
  end if;
  new.status := 'pending'; new.decided_at := null;
  new.author_name := public.public_name(new.client_id);
  return new;
end;
$$;
drop trigger if exists client_projects_before on public.client_projects;
create trigger client_projects_before before insert on public.client_projects for each row execute function public.client_project_before();

create or replace function public.client_project_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.notify(new.pro_id, format('%s shared a project with your work. Confirm it was your job.', new.author_name), '/account/projects');
  return new;
end;
$$;
drop trigger if exists client_projects_notify on public.client_projects;
create trigger client_projects_notify after insert on public.client_projects for each row execute function public.client_project_notify();

-- The tagged pro confirms ("yes, this was my job") or declines.
create or replace function public.decide_project(pid uuid, ok boolean) returns void
language plpgsql security definer set search_path = public as $$
declare r public.client_projects;
begin
  select * into r from public.client_projects where id = pid;
  if r.id is null or r.pro_id <> auth.uid() then raise exception 'not your project'; end if;
  if r.status <> 'pending' then raise exception 'already decided'; end if;
  update public.client_projects set status = case when ok then 'confirmed' else 'declined' end, decided_at = now() where id = pid;
  perform public.notify(r.client_id, case when ok then format('%s confirmed your project. It is now public.', (select display_name from public.pros where id = r.pro_id))
    else format('%s did not confirm your project.', (select display_name from public.pros where id = r.pro_id)) end, '/client/' || r.client_id);
end;
$$;
grant execute on function public.decide_project(uuid, boolean) to authenticated;

-- ── Public client card: first name + last initial, member since, finished jobs (count only), confirmed projects ──
create or replace function public.client_card(uid uuid) returns table (name text, since timestamptz, jobs bigint, projects bigint, is_pro boolean)
language sql stable security definer set search_path = public as $$
  select public.public_name(uid), p.created_at,
         (select count(*) from public.bookings b where b.client_id = uid and b.status = 'done'),
         (select count(*) from public.client_projects c where c.client_id = uid and c.status = 'confirmed'),
         exists (select 1 from public.pros x where x.id = uid)
  from public.profiles p where p.id = uid;
$$;
grant execute on function public.client_card(uuid) to anon, authenticated;

-- Contact: a pro may show a phone number and call hours on their page (off by default).
alter table public.pros
  add column if not exists public_phone text check (char_length(public_phone) <= 30),
  add column if not exists call_hours text check (char_length(call_hours) <= 80);

-- Company invites can carry a prefilled profile (the office fills it, the technician checks and finishes it).
alter table public.company_invites add column if not exists prefill jsonb not null default '{}'::jsonb;

create or replace function public.invite_prefill(invite_code text) returns jsonb
language sql stable security definer set search_path = public as $$
  select i.prefill from public.company_invites i
  where i.code = invite_code and i.used_by is null and i.expires_at > now();
$$;
revoke execute on function public.invite_prefill(text) from public, anon;
grant execute on function public.invite_prefill(text) to authenticated;

-- Service area on a map: a point (the pro's base) and a radius in miles. Only the pro's own row; shown as a circle, never an exact address.
alter table public.pros
  add column if not exists base_lat numeric(8,5) check (base_lat between 32 and 42.5),
  add column if not exists base_lng numeric(8,5) check (base_lng between -125 and -114),
  add column if not exists service_radius_mi int check (service_radius_mi between 1 and 150);

-- Service area as a polygon the pro draws on the map (any US place, not only California).
alter table public.pros drop constraint if exists pros_base_lat_check;
alter table public.pros drop constraint if exists pros_base_lng_check;
alter table public.pros drop constraint if exists pros_service_radius_mi_check;
alter table public.pros add constraint pros_base_lat_check check (base_lat between 17 and 72);
alter table public.pros add constraint pros_base_lng_check check (base_lng between -180 and -60);
alter table public.pros add constraint pros_service_radius_mi_check check (service_radius_mi between 1 and 1500);
alter table public.pros add column if not exists service_polygon jsonb
  check (service_polygon is null or (jsonb_typeof(service_polygon) = 'array' and jsonb_array_length(service_polygon) between 3 and 60));

-- A pro's own services that are not in the catalog (name + price). Shown on the pro's page; clients ask for an estimate.
create table if not exists public.pro_custom_services (
  id bigint generated always as identity primary key,
  pro_id uuid not null references public.pros (id) on delete cascade,
  name text not null check (char_length(name) between 3 and 80),
  price numeric(10,2) check (price is null or (price > 0 and price < 1000000)),
  created_at timestamptz not null default now()
);
create index if not exists pro_custom_services_pro_idx on public.pro_custom_services (pro_id);
alter table public.pro_custom_services enable row level security;
drop policy if exists pcs_read on public.pro_custom_services;
create policy pcs_read on public.pro_custom_services for select using (true);
drop policy if exists pcs_own on public.pro_custom_services;
create policy pcs_own on public.pro_custom_services for all using (pro_id = auth.uid()) with check (pro_id = auth.uid());
grant select on public.pro_custom_services to anon, authenticated;
grant insert, update, delete on public.pro_custom_services to authenticated;

-- At most 20 own services; without a CSLB license, nothing over $1,000 (California minor-work limit).
create or replace function public.pro_custom_service_rules() returns trigger
language plpgsql security definer set search_path = public as $$
declare lic text; co uuid;
begin
  if (select count(*) from public.pro_custom_services where pro_id = new.pro_id and id is distinct from new.id) >= 20 then
    raise exception 'custom service limit: 20';
  end if;
  select license_no, company_id into lic, co from public.pros where id = new.pro_id;
  if coalesce(lic, '') = '' and co is null and coalesce(new.price, 0) > 1000 then
    raise exception 'license needed: jobs over $1,000 need a CSLB license';
  end if;
  return new;
end;
$$;
drop trigger if exists pro_custom_services_rules on public.pro_custom_services;
create trigger pro_custom_services_rules before insert or update on public.pro_custom_services for each row execute function public.pro_custom_service_rules();

-- "My trade is not in the list": a pro names their trade; admins see the requests and decide which trades to add next.
create table if not exists public.trade_requests (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  name text not null check (char_length(btrim(name)) between 2 and 60),
  created_at timestamptz not null default now(),
  unique (user_id, name)
);
alter table public.trade_requests enable row level security;
drop policy if exists trade_requests_insert on public.trade_requests;
create policy trade_requests_insert on public.trade_requests for insert with check (user_id = auth.uid());
drop policy if exists trade_requests_read on public.trade_requests;
create policy trade_requests_read on public.trade_requests for select using (user_id = auth.uid() or public.is_admin());
grant select, insert on public.trade_requests to authenticated;

-- At most 5 requests per person.
create or replace function public.limit_trade_requests() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.trade_requests where user_id = new.user_id) >= 5 then raise exception 'trade request limit: 5'; end if;
  new.name := btrim(new.name);
  return new;
end;
$$;
drop trigger if exists trade_requests_limit on public.trade_requests;
create trigger trade_requests_limit before insert on public.trade_requests for each row execute function public.limit_trade_requests();

-- A pro whose trade is not one of the four can add their own: trade = 'other' and the name in custom_trade.
-- Their jobs are their own services, grouped in their own categories. Nothing changes for anyone else.
alter table public.pros drop constraint if exists pros_trade_check;
alter table public.pros add constraint pros_trade_check check (trade in ('plumbing', 'electrical', 'handyman', 'construction', 'other'));
alter table public.pros add column if not exists custom_trade text;
alter table public.pros drop constraint if exists pros_custom_trade_check;
alter table public.pros add constraint pros_custom_trade_check check (
  (trade = 'other' and char_length(btrim(coalesce(custom_trade, ''))) between 2 and 40) or (trade <> 'other' and custom_trade is null));

alter table public.pro_custom_services add column if not exists category text;
alter table public.pro_custom_services drop constraint if exists pro_custom_services_category_check;
alter table public.pro_custom_services add constraint pro_custom_services_category_check check (category is null or char_length(btrim(category)) between 1 and 60);

-- Up to 60 own services now (a pro with their own trade lists all their jobs here); the $1,000 rule (California) stays,
-- now "$1,000 or more", the same as on the site.
create or replace function public.pro_custom_service_rules() returns trigger
language plpgsql security definer set search_path = public as $$
declare lic text; co uuid;
begin
  if (select count(*) from public.pro_custom_services where pro_id = new.pro_id and id is distinct from new.id) >= 60 then
    raise exception 'custom service limit: 60';
  end if;
  select license_no, company_id into lic, co from public.pros where id = new.pro_id;
  if coalesce(lic, '') = '' and co is null and coalesce(new.price, 0) >= 1000 then
    raise exception 'license needed: jobs of $1,000 or more need a CSLB license';
  end if;
  new.category := nullif(btrim(new.category), '');
  return new;
end;
$$;

-- License numbers are checked by hand by a NovaFides admin (CSLB has no open access for programs).
-- A pro cannot mark their own license as checked, and cannot swap the number after it was checked:
-- a new number always goes back to "pending" through submit_license().
create or replace function public.pros_license_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- only real signed-in users are limited; admins and database maintenance are not
  if auth.uid() is null or public.is_admin() then return new; end if;
  if tg_op = 'INSERT' then
    new.license_no := nullif(regexp_replace(coalesce(new.license_no, ''), '\D', '', 'g'), '');
    new.license_status := case when new.license_no is not null then 'pending' else 'none' end;
    new.license_checked_at := null;
    new.id_verified := false;
  elsif new.license_no is distinct from old.license_no and coalesce(current_setting('nf.license_submit', true), '') <> '1' then
    raise exception 'license number changes go through the check';
  end if;
  return new;
end;
$$;
drop trigger if exists pros_license_guard on public.pros;
create trigger pros_license_guard before insert or update on public.pros for each row execute function public.pros_license_guard();

-- A pro sends (or corrects) their CSLB license number: it waits for the admin check.
create or replace function public.submit_license(n text) returns void
language plpgsql security definer set search_path = public as $$
declare num text := regexp_replace(coalesce(n, ''), '\D', '', 'g');
begin
  if auth.uid() is null or not exists (select 1 from public.pros where id = auth.uid()) then raise exception 'not a pro'; end if;
  if num !~ '^[0-9]{5,8}$' then raise exception 'license format: 5 to 8 digits'; end if;
  perform set_config('nf.license_submit', '1', true);
  update public.pros set license_no = num, license_status = 'pending', license_checked_at = null where id = auth.uid();
  perform set_config('nf.license_submit', '', true);
end;
$$;
revoke execute on function public.submit_license(text) from public, anon;
grant execute on function public.submit_license(text) to authenticated;

-- The CSLB master license list (public data the admin downloads from the CSLB Data Portal and uploads in /admin).
-- Every license number a pro types is compared with it automatically; the admin still makes the final decision.
create table if not exists public.cslb_licenses (
  license_no text primary key check (license_no ~ '^[0-9]{1,8}$'),
  name text not null default '',        -- BusinessName
  name2 text not null default '',       -- BUS-NAME-2 (e.g. the owner's name in normal order)
  city text not null default '',
  status text not null default '',      -- PrimaryStatus: CLEAR = active
  status2 text not null default '',     -- SecondaryStatus (notes, e.g. workers' comp)
  classes text[] not null default '{}', -- normalized: C36, C10, B, B2 …
  expires date,
  updated date
);
alter table public.cslb_licenses enable row level security;
drop policy if exists cslb_admin on public.cslb_licenses;
create policy cslb_admin on public.cslb_licenses for all using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.cslb_licenses to authenticated;

create table if not exists public.cslb_imports (
  id bigint generated always as identity primary key,
  rows int not null, data_date date, created_at timestamptz not null default now()
);
alter table public.cslb_imports enable row level security;
drop policy if exists cslb_imports_admin on public.cslb_imports;
create policy cslb_imports_admin on public.cslb_imports for all using (public.is_admin()) with check (public.is_admin());
grant select, insert on public.cslb_imports to authenticated;

-- What the list says about a number, for a trade. result:
--   ok        found, active (CLEAR), not expired, the class fits the trade
--   class     found and active, but no class for this trade (e.g. C10 for a plumber)
--   inactive  found, but not CLEAR or expired
--   not_found not in the list
--   no_list   the list was never uploaded
create or replace function public.cslb_check(num text, trd text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r public.cslb_licenses; need text[]; res text;
begin
  if not exists (select 1 from public.cslb_licenses limit 1) then return jsonb_build_object('result', 'no_list', 'checked_at', now()); end if;
  select * into r from public.cslb_licenses where license_no = ltrim(num, '0') or license_no = num limit 1;
  if r.license_no is null then return jsonb_build_object('result', 'not_found', 'checked_at', now()); end if;
  need := case trd when 'plumbing' then array['C36'] when 'electrical' then array['C10'] when 'construction' then array['B', 'B2'] else null end;
  res := case
    when upper(r.status) <> 'CLEAR' or (r.expires is not null and r.expires < current_date) then 'inactive'
    when need is not null and not (r.classes && need) then 'class'
    else 'ok' end;
  return jsonb_build_object('result', res, 'name', r.name, 'name2', r.name2, 'city', r.city, 'status', r.status, 'status2', r.status2,
    'classes', r.classes, 'expires', r.expires, 'list_date', r.updated, 'checked_at', now());
end;
$$;
revoke execute on function public.cslb_check(text, text) from public, anon;
grant execute on function public.cslb_check(text, text) to authenticated;

alter table public.pros add column if not exists license_auto jsonb;

-- The check is stored with the pro whenever a number is set (sign-up or submit_license). Pros cannot write it.
create or replace function public.pros_license_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin() then
    if new.license_no is distinct from (case when tg_op = 'UPDATE' then old.license_no end) then
      new.license_auto := case when new.license_no is null then null else public.cslb_check(new.license_no, new.trade) end;
    end if;
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.license_no := nullif(regexp_replace(coalesce(new.license_no, ''), '\D', '', 'g'), '');
    new.license_status := case when new.license_no is not null then 'pending' else 'none' end;
    new.license_checked_at := null;
    new.id_verified := false;
    new.license_auto := case when new.license_no is null then null else public.cslb_check(new.license_no, new.trade) end;
  else
    if new.license_no is distinct from old.license_no and coalesce(current_setting('nf.license_submit', true), '') <> '1' then
      raise exception 'license number changes go through the check';
    end if;
    if new.license_auto is distinct from old.license_auto and coalesce(current_setting('nf.license_submit', true), '') <> '1' then
      new.license_auto := old.license_auto;
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.submit_license(n text) returns void
language plpgsql security definer set search_path = public as $$
declare num text := regexp_replace(coalesce(n, ''), '\D', '', 'g'); t text;
begin
  select trade into t from public.pros where id = auth.uid();
  if auth.uid() is null or t is null then raise exception 'not a pro'; end if;
  if num !~ '^[0-9]{5,8}$' then raise exception 'license format: 5 to 8 digits'; end if;
  perform set_config('nf.license_submit', '1', true);
  update public.pros set license_no = num, license_status = 'pending', license_checked_at = null, license_auto = public.cslb_check(num, t) where id = auth.uid();
  perform set_config('nf.license_submit', '', true);
end;
$$;

-- Admin: check everyone again after a new list was uploaded.
create or replace function public.cslb_recheck_all() returns int
language plpgsql security definer set search_path = public as $$
declare k int;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  update public.pros set license_auto = public.cslb_check(license_no, trade) where license_no is not null;
  get diagnostics k = row_count; return k;
end;
$$;
grant execute on function public.cslb_recheck_all() to authenticated;

-- Jobs that need a license (permit or $1,000+) may be added while the license is still being checked:
-- they are saved "waiting for approval" and stay hidden from clients until the admin confirms the license.
alter table public.pro_services add column if not exists needs_approval boolean not null default false;
alter table public.pro_custom_services add column if not exists needs_approval boolean not null default false;

-- Own jobs of $1,000+: without any license number refused; with a number not yet confirmed saved as waiting.
create or replace function public.pro_custom_service_rules() returns trigger
language plpgsql security definer set search_path = public as $$
declare lic text; st text; co uuid;
begin
  if (select count(*) from public.pro_custom_services where pro_id = new.pro_id and id is distinct from new.id) >= 60 then
    raise exception 'custom service limit: 60';
  end if;
  select license_no, license_status, company_id into lic, st, co from public.pros where id = new.pro_id;
  new.category := nullif(btrim(new.category), '');
  if coalesce(new.price, 0) >= 1000 and co is null and coalesce(st, '') <> 'verified' then
    if coalesce(lic, '') = '' then raise exception 'license needed: jobs of $1,000 or more need a CSLB license'; end if;
    new.needs_approval := true;
  elsif not public.is_admin() then
    new.needs_approval := false;
  end if;
  return new;
end;
$$;

-- Clients do not see own jobs that wait for the license check.
drop policy if exists pcs_read on public.pro_custom_services;
create policy pcs_read on public.pro_custom_services for select using (not needs_approval or pro_id = auth.uid() or public.is_admin());

-- Keeps rude words out of what clients see: names, own trades, own jobs and categories, bio, experience, skills.
-- English, Spanish and Russian (also Russian typed in Latin letters); common tricks like sh1t or f@ck are undone first.
-- Own trades, jobs and categories must be in Latin letters (profiles are in English).
create or replace function public.bad_text_plain(s text) returns boolean language sql immutable as $$
  select s ~ '(fuck|shit|bitch|cunt|asshole|whore|nigg|fagg|porn|pussy|motherf|mierda|chingad|pendej|cabron|maricon|хуй|хуе|хуя|пизд|бляд|блят|шлюх|дерьм|говн|залуп|пидор|пидар|гандон|pizd|blyad|blyat|pidor|zalup)'
      or s ~ '(^|[^a-zа-я])(cock|cocks|sex|sexy|anal|cum|tits|boobs?|penis|vagina|rape|slut|bastard|retard|nude|ass|puta|puto|culo|verga|joto|pinche|жоп[аыуе]|сук[аи]|мудак|мраз[ьи]|еба[лт]|ебл[аио]|zhop[ae]|suka)($|[^a-zа-я])'
      or s ~ '(^|[^a-zа-я])(ебан|заеб|уеб|выеб|отъеб)'
$$;
create or replace function public.bad_text(t text) returns boolean
language plpgsql immutable as $$
declare s text := translate(lower(translate(coalesce(t, ''), '0134@$5!|', 'oieaassii')), 'ё', 'е'); v text;
begin
  -- a "*" may stand for any vowel (f*ck, sh*t, b*tch): try each
  foreach v in array array['u', 'i', 'a', 'o', 'e'] loop
    if public.bad_text_plain(replace(s, '*', v)) then return true; end if;
  end loop;
  return false;
end;
$$;
grant execute on function public.bad_text(text) to anon, authenticated;
create or replace function public.has_cyrillic(t text) returns boolean language sql immutable as $$ select coalesce(t, '') ~ '[А-Яа-яЁё]' $$;

create or replace function public.pros_clean_words() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.is_admin() then return new; end if;
  if public.bad_text(concat_ws(' ', new.display_name, new.custom_trade, new.bio, new.experience, array_to_string(new.skills, ' '))) then
    raise exception 'inappropriate words';
  end if;
  if public.has_cyrillic(new.custom_trade) then raise exception 'english only: trade'; end if;
  return new;
end;
$$;
drop trigger if exists pros_clean_words on public.pros;
create trigger pros_clean_words before insert or update of display_name, custom_trade, bio, experience, skills on public.pros
  for each row execute function public.pros_clean_words();

create or replace function public.jobs_clean_words() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.is_admin() then return new; end if;
  if public.bad_text(concat_ws(' ', new.name, new.category)) then raise exception 'inappropriate words'; end if;
  if public.has_cyrillic(new.name) or public.has_cyrillic(new.category) then raise exception 'english only: jobs'; end if;
  return new;
end;
$$;
drop trigger if exists pro_custom_services_clean on public.pro_custom_services;
create trigger pro_custom_services_clean before insert or update on public.pro_custom_services for each row execute function public.jobs_clean_words();

create or replace function public.trade_requests_clean() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.bad_text(new.name) then raise exception 'inappropriate words'; end if;
  return new;
end;
$$;
drop trigger if exists trade_requests_clean on public.trade_requests;
create trigger trade_requests_clean before insert on public.trade_requests for each row execute function public.trade_requests_clean();

-- Profiles are written in English (the site translates only its own menus and buttons, never what people type).
-- The database refuses non-Latin letters (Cyrillic, Greek, Hebrew, Arabic, Indic, Chinese, Japanese, Korean …)
-- in everything clients see on a pro or company page. Accented Latin names (Lucía, José, Peña) are fine.
create or replace function public.non_latin(t text) returns boolean language sql immutable as $$
  select coalesce(t, '') ~ '[Ѐ-ԯͰ-Ͽ֐-ۿऀ-෿฀-໿぀-ヿ㐀-鿿가-힯]'
$$;
grant execute on function public.non_latin(text) to anon, authenticated;

create or replace function public.pros_clean_words() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.is_admin() then return new; end if;
  if public.bad_text(concat_ws(' ', new.display_name, new.custom_trade, new.bio, new.experience, array_to_string(new.skills, ' '))) then
    raise exception 'inappropriate words';
  end if;
  if public.non_latin(concat_ws(' ', new.display_name, new.custom_trade, new.bio, new.experience, array_to_string(new.skills, ' '), new.area, array_to_string(new.languages, ' '))) then
    raise exception 'english only: profile';
  end if;
  return new;
end;
$$;
drop trigger if exists pros_clean_words on public.pros;
create trigger pros_clean_words before insert or update of display_name, custom_trade, bio, experience, skills, area, languages on public.pros
  for each row execute function public.pros_clean_words();

create or replace function public.jobs_clean_words() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.is_admin() then return new; end if;
  if public.bad_text(concat_ws(' ', new.name, new.category)) then raise exception 'inappropriate words'; end if;
  if public.non_latin(concat_ws(' ', new.name, new.category)) then raise exception 'english only: jobs'; end if;
  return new;
end;
$$;

create or replace function public.trade_requests_clean() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.bad_text(new.name) then raise exception 'inappropriate words'; end if;
  if public.non_latin(new.name) then raise exception 'english only: trade'; end if;
  return new;
end;
$$;

create or replace function public.companies_clean_words() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.is_admin() then return new; end if;
  if public.bad_text(concat_ws(' ', new.name, new.about, new.city)) then raise exception 'inappropriate words'; end if;
  if public.non_latin(concat_ws(' ', new.name, new.about, new.city)) then raise exception 'english only: company'; end if;
  return new;
end;
$$;
drop trigger if exists companies_clean_words on public.companies;
create trigger companies_clean_words before insert or update of name, about, city on public.companies
  for each row execute function public.companies_clean_words();

-- While a pro is not taking new jobs, a NEW client can still write (after a warning on the site),
-- but the chat is "quiet": the pro gets no notification until they take jobs again or answer.
-- Clients the pro already worked with (a booking) or already chatted with are never quiet.
alter table public.conversations add column if not exists quiet boolean not null default false;

create or replace function public.conversation_quiet() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.quiet := new.pro_id is not null and new.peer_id is null and not public.pro_accepting(new.pro_id)
    and not exists (select 1 from public.bookings b where b.pro_id = new.pro_id and b.client_id = new.client_id);
  return new;
end;
$$;
drop trigger if exists conversations_quiet on public.conversations;
create trigger conversations_quiet before insert on public.conversations for each row execute function public.conversation_quiet();

create or replace function public.message_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare c public.conversations; who text;
begin
  select * into c from public.conversations where id = new.conversation_id;
  update public.conversations set last_message_at = new.created_at,
    -- the pro answered: from now on it is a normal chat
    quiet = case when c.quiet and new.sender_id = c.pro_id then false else quiet end
  where id = c.id;
  who := public.public_name(new.sender_id);
  if c.peer_id is not null then
    perform public.notify(case when new.sender_id = c.client_id then c.peer_id else c.client_id end, format('New message from %s.', who), '/messages/' || c.id);
  elsif new.sender_id = c.client_id then
    -- quiet chat while the pro is not taking jobs: no notification
    if c.pro_id is not null and not (c.quiet and not public.pro_accepting(c.pro_id)) then
      perform public.notify(c.pro_id, format('New message from %s.', who), '/messages/' || c.id);
    end if;
    if c.company_id is not null then
      perform public.notify(m.profile_id, format('New message from %s.', who), '/messages/' || c.id)
        from public.company_members m where m.company_id = c.company_id and m.role in ('owner', 'manager');
    end if;
  else
    perform public.notify(c.client_id, 'You have a new message.', '/messages/' || c.id);
  end if;
  return new;
end;
$$;

-- A pro's profiles on other review sites (Yelp, Google, Thumbtack, Nextdoor, Angi): links only, so clients can
-- open them and read the history there. NovaFides never copies ratings or reviews from those sites.
-- An admin checks that each link really is this pro's profile; changing the links removes the "checked" mark.
alter table public.pros add column if not exists ext_links jsonb not null default '{}'::jsonb;
alter table public.pros add column if not exists ext_checked_at timestamptz;

create or replace function public.ext_links_ok(j jsonb) returns boolean language sql immutable as $$
  select jsonb_typeof(j) = 'object' and not exists (
    select 1 from jsonb_each_text(j) e where char_length(e.value) > 400 or not (
      (e.key = 'yelp' and e.value ~* '^https://(www\.|m\.)?yelp\.com/biz/[^ ]+$') or
      (e.key = 'google' and e.value ~* '^https://(www\.google\.com/maps|maps\.google\.com|maps\.app\.goo\.gl|g\.page|g\.co|share\.google)/[^ ]+$') or
      (e.key = 'thumbtack' and e.value ~* '^https://(www\.)?thumbtack\.com/[^ ]+$') or
      (e.key = 'nextdoor' and e.value ~* '^https://(www\.)?nextdoor\.com/pages/[^ ]+$') or
      (e.key = 'angi' and e.value ~* '^https://(www\.)?angi\.com/[^ ]+$')))
$$;
alter table public.pros drop constraint if exists pros_ext_links_check;
alter table public.pros add constraint pros_ext_links_check check (public.ext_links_ok(ext_links));

create or replace function public.pros_ext_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  if tg_op = 'INSERT' then new.ext_checked_at := null;
  elsif new.ext_links is distinct from old.ext_links then new.ext_checked_at := null;
  else new.ext_checked_at := old.ext_checked_at; end if;
  return new;
end;
$$;
drop trigger if exists pros_ext_guard on public.pros;
create trigger pros_ext_guard before insert or update on public.pros for each row execute function public.pros_ext_guard();

-- Pro friends: two pros who added each other. A post can be for friends only (photos and news clients do not see).
create or replace function public.is_friend(other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
    and exists (select 1 from public.pro_contacts where pro_id = auth.uid() and colleague_id = other)
    and exists (select 1 from public.pro_contacts where pro_id = other and colleague_id = auth.uid());
$$;
grant execute on function public.is_friend(uuid) to authenticated, anon;

alter table public.posts add column if not exists audience text not null default 'public' check (audience in ('public', 'friends'));

drop policy if exists posts_read on public.posts;
create policy posts_read on public.posts for select using (
  pro_id = auth.uid() or public.is_admin()
  or (audience = 'public' and exists (select 1 from public.pros p where p.id = pro_id and p.status = 'verified'))
  or (audience = 'friends' and public.is_friend(pro_id)));

-- My friends (mutual), people who added me and wait for an answer, people I added who did not add me back.
create or replace function public.my_friends() returns table (pro_id uuid, kind text)
language sql stable security definer set search_path = public as $$
  select coalesce(a.colleague_id, b.pro_id),
         case when a.colleague_id is not null and b.pro_id is not null then 'friend' when b.pro_id is not null then 'incoming' else 'outgoing' end
  from (select colleague_id from public.pro_contacts where pro_id = auth.uid()) a
  full join (select pro_id from public.pro_contacts where colleague_id = auth.uid()) b on a.colleague_id = b.pro_id;
$$;
grant execute on function public.my_friends() to authenticated;

-- 1) "Pros I need": a pro's private list of pros from any trade (e.g. an electrician for my projects) with a note.
create table if not exists public.pro_helpers (
  pro_id uuid not null references public.pros (id) on delete cascade default auth.uid(),
  helper_id uuid not null references public.pros (id) on delete cascade,
  note text not null default '' check (char_length(note) <= 200),
  created_at timestamptz not null default now(),
  primary key (pro_id, helper_id), check (pro_id <> helper_id)
);
alter table public.pro_helpers enable row level security;
drop policy if exists pro_helpers_own on public.pro_helpers;
create policy pro_helpers_own on public.pro_helpers for all using (pro_id = auth.uid()) with check (pro_id = auth.uid());
grant select, insert, update, delete on public.pro_helpers to authenticated;

-- 2) Useful stores and tools: advice from pros of one trade for pros of the same trade, ranked by their votes.
-- The group is the trade; for an own trade it is its name.
create or replace function public.trade_group(p uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when trade = 'other' then 'other:' || lower(btrim(coalesce(custom_trade, ''))) else trade end from public.pros where id = p and status = 'verified';
$$;
grant execute on function public.trade_group(uuid) to authenticated;

create table if not exists public.pro_tips (
  id bigint generated always as identity primary key,
  pro_id uuid not null references public.pros (id) on delete cascade default auth.uid(),
  grp text not null default '',
  kind text not null check (kind in ('store', 'tool')),
  name text not null check (char_length(btrim(name)) between 2 and 80),
  place text not null default '' check (char_length(place) <= 60),
  note text not null default '' check (char_length(note) <= 300),
  url text check (url is null or (url ~* '^https://[^ ]+$' and char_length(url) <= 300)),
  created_at timestamptz not null default now()
);
create index if not exists pro_tips_grp_idx on public.pro_tips (grp, kind);
alter table public.pro_tips enable row level security;
drop policy if exists pro_tips_read on public.pro_tips;
create policy pro_tips_read on public.pro_tips for select using (pro_id = auth.uid() or public.is_admin() or grp = public.trade_group(auth.uid()));
drop policy if exists pro_tips_insert on public.pro_tips;
create policy pro_tips_insert on public.pro_tips for insert with check (pro_id = auth.uid());
drop policy if exists pro_tips_delete on public.pro_tips;
create policy pro_tips_delete on public.pro_tips for delete using (pro_id = auth.uid() or public.is_admin());
grant select, insert, delete on public.pro_tips to authenticated;

create or replace function public.pro_tips_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.grp := public.trade_group(new.pro_id);
  if new.grp is null or new.grp = 'other:' then raise exception 'only verified pros share tips'; end if;
  if (select count(*) from public.pro_tips where pro_id = new.pro_id) >= 40 then raise exception 'tip limit: 40'; end if;
  if public.bad_text(concat_ws(' ', new.name, new.place, new.note)) then raise exception 'inappropriate words'; end if;
  if public.non_latin(concat_ws(' ', new.name, new.place, new.note)) then raise exception 'english only: tips'; end if;
  new.name := btrim(new.name); new.url := nullif(btrim(coalesce(new.url, '')), '');
  return new;
end;
$$;
drop trigger if exists pro_tips_before on public.pro_tips;
create trigger pro_tips_before before insert on public.pro_tips for each row execute function public.pro_tips_before();

create table if not exists public.pro_tip_votes (
  tip_id bigint not null references public.pro_tips (id) on delete cascade,
  user_id uuid not null references public.pros (id) on delete cascade default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (tip_id, user_id)
);
alter table public.pro_tip_votes enable row level security;
drop policy if exists pro_tip_votes_read on public.pro_tip_votes;
create policy pro_tip_votes_read on public.pro_tip_votes for select using (exists (select 1 from public.pro_tips t where t.id = tip_id));
drop policy if exists pro_tip_votes_insert on public.pro_tip_votes;
create policy pro_tip_votes_insert on public.pro_tip_votes for insert with check (
  user_id = auth.uid() and exists (select 1 from public.pro_tips t where t.id = tip_id and t.pro_id <> auth.uid() and t.grp = public.trade_group(auth.uid())));
drop policy if exists pro_tip_votes_delete on public.pro_tip_votes;
create policy pro_tip_votes_delete on public.pro_tip_votes for delete using (user_id = auth.uid());
grant select, insert, delete on public.pro_tip_votes to authenticated;

-- A quote can say about how long the job takes ("2-3 hours", "1 day"): the client sees it before picking a time.
alter table public.quotes add column if not exists duration text check (duration is null or char_length(duration) <= 60);
create or replace function public.set_quote_duration(q_id uuid, d text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.non_latin(d) or public.bad_text(d) then raise exception 'english only: duration'; end if;
  update public.quotes set duration = nullif(btrim(left(d, 60)), '') where id = q_id and pro_id = auth.uid() and status = 'sent';
end;
$$;
grant execute on function public.set_quote_duration(uuid, text) to authenticated;

-- Calls: who sees the pro's phone (everyone or only the pro's own clients), call hours per day,
-- no calls while the pro is not taking jobs, and an option to hide from new clients while paused.
alter table public.pros add column if not exists call_from text not null default 'all' check (call_from in ('all', 'clients'));
alter table public.pros add column if not exists call_days jsonb;            -- null = the same as the work schedule
alter table public.pros add column if not exists call_pause boolean not null default true;   -- no calls while not taking jobs
alter table public.pros add column if not exists hide_paused boolean not null default false; -- not shown to new clients while paused

-- The number for "only my clients" is kept apart from the public profile row: only clients whose job the pro confirmed can read it.
create table if not exists public.pro_client_phone (
  pro_id uuid primary key references public.pros (id) on delete cascade default auth.uid(),
  phone text not null check (char_length(phone) between 7 and 30)
);
alter table public.pro_client_phone enable row level security;
drop policy if exists pro_client_phone_own on public.pro_client_phone;
create policy pro_client_phone_own on public.pro_client_phone for all using (pro_id = auth.uid()) with check (pro_id = auth.uid());
drop policy if exists pro_client_phone_clients on public.pro_client_phone;
create policy pro_client_phone_clients on public.pro_client_phone for select using (
  exists (select 1 from public.bookings b where b.pro_id = pro_client_phone.pro_id and b.client_id = auth.uid() and b.status in ('confirmed', 'on_the_way', 'in_progress', 'done')));
grant select, insert, update, delete on public.pro_client_phone to authenticated;

-- Going online with a place and a radius. The place is rounded to about 1 km before it is saved:
-- clients see only an approximate area, never the pro's exact position.
alter table public.pros add column if not exists online_lat numeric(6,2);
alter table public.pros add column if not exists online_lng numeric(7,2);
alter table public.pros add column if not exists online_radius_mi int check (online_radius_mi between 1 and 60);
alter table public.pros add column if not exists online_live boolean not null default false; -- the pro lets the page refresh the area while driving

create or replace function public.set_online_spot(hours int, lat numeric default null, lng numeric default null, radius int default null, live boolean default false, area text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if lat is not null and (lat not between 17 and 72 or lng not between -180 and -60) then raise exception 'place out of range'; end if;
  update public.pros set
    online_until = case when hours > 0 then now() + make_interval(hours => least(hours, 12)) else null end,
    online_area = case when hours > 0 then coalesce(nullif(left(set_online_spot.area, 60), ''), pros.online_area, pros.area) else pros.online_area end,
    online_lat = case when hours > 0 then round(lat, 2) else null end,
    online_lng = case when hours > 0 then round(lng, 2) else null end,
    online_radius_mi = case when hours > 0 and lat is not null then least(greatest(coalesce(radius, 10), 1), 60) else null end,
    online_live = hours > 0 and lat is not null and coalesce(live, false)
  where id = auth.uid();
end;
$$;
grant execute on function public.set_online_spot(int, numeric, numeric, int, boolean, text) to authenticated;

-- While online with "update while I drive": move the approximate area (nothing else changes).
create or replace function public.move_online_spot(lat numeric, lng numeric, area text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if lat not between 17 and 72 or lng not between -180 and -60 then raise exception 'place out of range'; end if;
  update public.pros set online_lat = round(lat, 2), online_lng = round(lng, 2), online_area = coalesce(nullif(left(move_online_spot.area, 60), ''), pros.online_area)
  where id = auth.uid() and online_live and online_until > now();
end;
$$;
grant execute on function public.move_online_spot(numeric, numeric, text) to authenticated;

-- "Usually replies in N min": measured from real chats. For each client chat of the last 90 days: time from the
-- client's first message to the pro's first reply. The middle value (median) is shown once there are 3 chats.
create or replace function public.recalc_response(p uuid) returns void
language plpgsql security definer set search_path = public as $$
declare med numeric; n int;
begin
  select percentile_cont(0.5) within group (order by extract(epoch from (answered - asked)) / 60), count(*) into med, n
  from (
    select (select min(m.created_at) from public.messages m where m.conversation_id = c.id and m.sender_id = c.client_id) as asked,
           (select min(m.created_at) from public.messages m where m.conversation_id = c.id and m.sender_id = p) as answered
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
  select * into c from public.conversations where id = new.conversation_id;
  -- only the pro's first reply in a client chat changes the number
  if c.pro_id = new.sender_id and c.peer_id is null
     and not exists (select 1 from public.messages m where m.conversation_id = new.conversation_id and m.sender_id = new.sender_id and m.id <> new.id) then
    perform public.recalc_response(c.pro_id);
  end if;
  return null;
end;
$$;
drop trigger if exists messages_response on public.messages;
create trigger messages_response after insert on public.messages for each row execute function public.messages_response_trg();

-- Job history on a pro's page: every finished job with its date, service, the photos the client allowed to show
-- and the published review. No client name beyond the review signature, no address.
create or replace function public.pro_jobs(p uuid, lim int default 40)
returns table (id uuid, day date, service_id text, rating numeric, review text, author text, before_urls text[], after_urls text[])
language sql stable security definer set search_path = public as $$
  select b.id, (coalesce(b.starts_at, b.created_at) at time zone 'America/Los_Angeles')::date, b.service_id,
    round((r.punctuality + r.workmanship + r.cleanliness + r.communication + r.pricing) / 5.0, 1), left(r.body, 500), r.author_name,
    array(select ph.url from public.pro_photos ph where ph.booking_id = b.id and ph.kind = 'before' and ph.public and not ph.client_hidden order by ph.created_at),
    array(select ph.url from public.pro_photos ph where ph.booking_id = b.id and ph.kind = 'after' and ph.public and not ph.client_hidden order by ph.created_at)
  from public.bookings b
  left join public.reviews r on r.booking_id = b.id and r.publish_at <= now() and not r.hidden
  where b.pro_id = p and b.status = 'done' and exists (select 1 from public.pros x where x.id = p and x.status = 'verified')
  order by 2 desc limit least(greatest(lim, 1), 100);
$$;
grant execute on function public.pro_jobs(uuid, int) to anon, authenticated;

-- When a job is marked done, the client gets a note with a one-tap rating link.
create or replace function public.booking_done_rate() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'done' and old.status is distinct from 'done' and new.pro_id is not null then
    perform public.notify(new.client_id, 'The job is done. Rate your pro: one tap on a star is enough.', '/orders/' || new.id || '#rate');
  end if;
  return null;
end;
$$;
drop trigger if exists bookings_done_rate on public.bookings;
create trigger bookings_done_rate after update of status on public.bookings for each row execute function public.booking_done_rate();

-- California: a contractor shows the license number in all advertising; a pro without a license may only take
-- jobs under $1,000 and must say there is no license. The site follows both.

-- The license a pro works under: the pro's own checked license, or the license of the verified company they work for.
create or replace function public.pro_license_no(p uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select x.license_no from public.pros x where x.id = p and x.license_status = 'verified' and x.license_no is not null),
    (select c.license_no from public.pros x join public.companies c on c.id = x.company_id where x.id = p and c.status = 'verified' and c.license_no is not null));
$$;
grant execute on function public.pro_license_no(uuid) to anon, authenticated;

-- Each quote keeps the license number it was sent under. Without a license, a quote of $1,000 or more is refused.
alter table public.quotes add column if not exists pro_license text;
create or replace function public.quotes_license_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.pro_license := public.pro_license_no(new.pro_id);
  if new.pro_license is null and new.total >= 1000 then
    raise exception 'license needed: a quote of $1,000 or more needs a CSLB license';
  end if;
  return new;
end;
$$;
drop trigger if exists quotes_license_guard on public.quotes;
create trigger quotes_license_guard before insert on public.quotes for each row execute function public.quotes_license_guard();

-- Quotes sent before this rule get the number their pro works under now.
update public.quotes set pro_license = public.pro_license_no(pro_id) where pro_license is null;

-- Orders: when the job was marked done, the pro's warranty, moving a visit to another time,
-- and confirming the job by itself when the client stays silent for 5 days (unless a problem is open).
alter table public.bookings add column if not exists done_at timestamptz;
alter table public.bookings add column if not exists warranty_days int check (warranty_days between 0 and 3650);
alter table public.bookings add column if not exists auto_confirmed boolean not null default false;
update public.bookings b set done_at = coalesce(
  (select max(e.created_at) from public.booking_events e where e.booking_id = b.id and e.type = 'status' and e.payload->>'status' = 'done'), b.starts_at, b.created_at)
where b.status = 'done' and b.done_at is null;

-- Same rules as before, plus: the moment of "done" is kept; the "rate your pro" note is sent by its own trigger.
create or replace function public.set_booking_status(b_id uuid, new_status text) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings;
begin
  select * into b from public.bookings where id = b_id for update;
  if not (b.pro_id = auth.uid() or (b.company_id is not null and public.is_company_staff(b.company_id))
          or (b.client_id = auth.uid() and new_status = 'cancelled')) then
    raise exception 'not allowed';
  end if;
  if new_status not in ('confirmed', 'on_the_way', 'in_progress', 'done', 'cancelled') then raise exception 'bad status'; end if;
  if b.status = 'needs_time' and new_status <> 'cancelled' then raise exception 'the client has not picked a time yet'; end if;
  update public.bookings set status = new_status, done_at = case when new_status = 'done' then now() else done_at end where id = b_id;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'status', jsonb_build_object('status', new_status));
  if new_status = 'done' and b.service_id is not null and b.pro_id is not null then
    perform set_config('nf.trusted', '1', true);
    insert into public.pro_services (pro_id, service_id, jobs_count) values (b.pro_id, b.service_id, 1)
      on conflict (pro_id, service_id) do update set jobs_count = public.pro_services.jobs_count + 1;
    perform set_config('nf.trusted', '', true);
  end if;
  if new_status = 'on_the_way' then perform public.notify(b.client_id, 'Your pro is on the way.', '/orders/' || b_id); end if;
  if new_status = 'done' and b.pro_id is null then perform public.notify(b.client_id, 'The job is marked done. Please confirm.', '/orders/' || b_id); end if;
end;
$$;

create or replace function public.booking_done_rate() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'done' and old.status is distinct from 'done' and new.pro_id is not null then
    perform public.notify(new.client_id, 'Your pro marked the job done. Confirm it and rate your pro: one tap on a star is enough.', '/orders/' || new.id || '#rate');
  end if;
  return null;
end;
$$;

-- The pro states the warranty on the work (in days) while the job is in progress or done.
create or replace function public.set_warranty(b_id uuid, days int) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or not (b.pro_id = auth.uid() or (b.company_id is not null and public.is_company_staff(b.company_id))) then raise exception 'not your job'; end if;
  if b.status not in ('in_progress', 'done') then raise exception 'the job has not started'; end if;
  if days is null or days < 0 or days > 3650 then raise exception 'bad warranty'; end if;
  update public.bookings set warranty_days = days where id = b_id;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'warranty', jsonb_build_object('days', days));
end;
$$;
grant execute on function public.set_warranty(uuid, int) to authenticated;

-- The client moves a visit to another free time. The pro confirms the new time again.
create or replace function public.reschedule_booking(b_id uuid, starts timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or b.client_id <> auth.uid() then raise exception 'not your job'; end if;
  if b.status not in ('requested', 'confirmed') or b.pro_id is null then raise exception 'this visit cannot be moved now'; end if;
  if starts is null or starts < now() + interval '1 hour' then raise exception 'pick a time in the future'; end if;
  if starts = b.starts_at then return; end if;
  update public.bookings set starts_at = starts, status = 'requested' where id = b_id;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'rescheduled', jsonb_build_object('from', b.starts_at, 'to', starts));
  perform public.notify(b.pro_id, 'The client moved the visit to another time. Please confirm the new time.', '/orders/' || b_id);
end;
$$;
grant execute on function public.reschedule_booking(uuid, timestamptz) to authenticated;

-- Silent client: 5 days after "done" the job counts as confirmed, unless a problem report is open.
create or replace function public.auto_confirm_done() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with x as (
    update public.bookings b set client_confirmed_at = now(), auto_confirmed = true
    where b.status = 'done' and b.client_confirmed_at is null and b.done_at < now() - interval '5 days'
      and not exists (select 1 from public.problems p where p.booking_id = b.id and p.status = 'open')
    returning b.id, b.client_id)
  insert into public.booking_events (booking_id, actor_id, type) select id, client_id, 'auto_confirmed' from x;
  get diagnostics n = row_count;
  return n;
end;
$$;
grant execute on function public.auto_confirm_done() to authenticated;

-- Block and report from any chat. A blocked person cannot write to the one who blocked them or open a new chat
-- with them; they only see that the message was not sent. Reports go to the admin.
create table if not exists public.user_blocks (
  user_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, blocked_id), check (user_id <> blocked_id)
);
alter table public.user_blocks enable row level security;
drop policy if exists user_blocks_own on public.user_blocks;
create policy user_blocks_own on public.user_blocks for all using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, delete on public.user_blocks to authenticated;

-- The other person in a chat (null for a chat with a company office).
create or replace function public.chat_other(cid uuid, me uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select case when c.client_id = me then coalesce(c.peer_id, c.pro_id) else c.client_id end
  from public.conversations c where c.id = cid and (c.client_id = me or c.pro_id = me or c.peer_id = me);
$$;
revoke all on function public.chat_other(uuid, uuid) from public, anon;
grant execute on function public.chat_other(uuid, uuid) to authenticated;

create or replace function public.messages_block_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare other uuid := public.chat_other(new.conversation_id, new.sender_id);
begin
  if other is not null and exists (select 1 from public.user_blocks b where b.user_id = other and b.blocked_id = new.sender_id) then
    raise exception 'not accepting messages';
  end if;
  return new;
end;
$$;
drop trigger if exists messages_block_guard on public.messages;
create trigger messages_block_guard before insert on public.messages for each row execute function public.messages_block_guard();

create or replace function public.conversations_block_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.user_blocks b where b.blocked_id = new.client_id and b.user_id in (new.pro_id, new.peer_id)) then
    raise exception 'not accepting messages';
  end if;
  return new;
end;
$$;
drop trigger if exists conversations_block_guard on public.conversations;
create trigger conversations_block_guard before insert on public.conversations for each row execute function public.conversations_block_guard();

create table if not exists public.user_reports (
  id bigint generated always as identity primary key,
  reporter_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  target_id uuid not null references public.profiles (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete set null,
  kind text not null check (kind in ('rude', 'spam', 'scam', 'unsafe', 'other')),
  body text not null default '' check (char_length(body) <= 1000),
  status text not null default 'open' check (status in ('open', 'closed')),
  resolution text check (char_length(resolution) <= 500),
  created_at timestamptz not null default now(),
  check (reporter_id <> target_id)
);
alter table public.user_reports enable row level security;
drop policy if exists user_reports_read on public.user_reports;
create policy user_reports_read on public.user_reports for select using (reporter_id = auth.uid() or public.is_admin());
drop policy if exists user_reports_insert on public.user_reports;
-- only about the other person of a chat I am in, at most 5 open reports at a time
create policy user_reports_insert on public.user_reports for insert with check (
  reporter_id = auth.uid() and conversation_id is not null and target_id = public.chat_other(conversation_id, auth.uid())
  and (select count(*) from public.user_reports r where r.reporter_id = auth.uid() and r.status = 'open') < 5);
drop policy if exists user_reports_admin on public.user_reports;
create policy user_reports_admin on public.user_reports for update using (public.is_admin()) with check (public.is_admin());
grant select, insert, update on public.user_reports to authenticated;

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

-- Stage 3 "Two passports": the pro's passport (numbers from finished jobs), reminders in "My home",
-- reviews from past clients on a separate shelf, and one rating update after a problem was solved.

-- 2) Reviews from past clients (work done before or outside NovaFides). A separate shelf: never part of the rating.
create table if not exists public.outside_reviews (
  id uuid primary key default gen_random_uuid(),
  pro_id uuid not null references public.pros (id) on delete cascade,
  client_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  author_name text not null default 'Client',
  rating smallint not null check (rating between 1 and 5),
  job text not null check (char_length(job) between 3 and 200),
  body text check (char_length(body) <= 1000),
  job_year int check (job_year between 1990 and 2100),
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  unique (pro_id, client_id), check (pro_id <> client_id)
);
create index if not exists outside_reviews_pro_idx on public.outside_reviews (pro_id, created_at desc);
alter table public.outside_reviews enable row level security;
drop policy if exists outside_reviews_read on public.outside_reviews;
create policy outside_reviews_read on public.outside_reviews for select using (not hidden or client_id = auth.uid() or public.is_admin());
drop policy if exists outside_reviews_admin on public.outside_reviews;
create policy outside_reviews_admin on public.outside_reviews for update using (public.is_admin()) with check (public.is_admin());
drop policy if exists outside_reviews_own_delete on public.outside_reviews;
create policy outside_reviews_own_delete on public.outside_reviews for delete using (client_id = auth.uid() or public.is_admin());
grant select, delete on public.outside_reviews to authenticated;
grant select on public.outside_reviews to anon;
grant update (hidden) on public.outside_reviews to authenticated;

create or replace function public.add_outside_review(p uuid, stars int, what text, words text default null, yr int default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); nm text; rid uuid; parts text[];
begin
  if me is null then raise exception 'sign in first'; end if;
  if me = p then raise exception 'own profile'; end if;
  if not exists (select 1 from public.pros x where x.id = p and x.status = 'verified' and x.is_demo is not true) then raise exception 'pro not found'; end if;
  if exists (select 1 from public.pros x where x.id = me) then raise exception 'pros cannot review'; end if;
  if (select count(*) from public.outside_reviews where pro_id = p) >= 40 then raise exception 'shelf is full'; end if;
  if (select count(*) from public.outside_reviews where client_id = me and created_at > now() - interval '30 days') >= 5 then raise exception 'too many'; end if;
  if public.bad_text(concat_ws(' ', what, words)) then raise exception 'inappropriate words'; end if;
  select full_name into nm from public.profiles where id = me;
  parts := regexp_split_to_array(btrim(coalesce(nm, '')), '\s+');
  nm := case when coalesce(parts[1], '') = '' then 'Client' when array_length(parts, 1) > 1 then parts[1] || ' ' || left(parts[array_length(parts, 1)], 1) || '.' else parts[1] end;
  insert into public.outside_reviews (pro_id, client_id, author_name, rating, job, body, job_year)
  values (p, me, nm, stars, btrim(what), nullif(btrim(coalesce(words, '')), ''), yr)
  on conflict (pro_id, client_id) do update set rating = excluded.rating, job = excluded.job, body = excluded.body, job_year = excluded.job_year
  returning id into rid;
  perform public.notify(p, nm || ' confirmed a past job and left a review.', '/account/reviews');
  return rid;
end;
$$;
grant execute on function public.add_outside_review(uuid, int, text, text, int) to authenticated;

-- 1) Pro passport: built only from finished jobs. No client names, addresses or prices.
create or replace function public.pro_passport(p uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not exists (select 1 from public.pros x where x.id = p and x.status = 'verified' and x.is_demo is not true) then null else jsonb_build_object(
    'jobs', (select count(*) from public.bookings b where b.pro_id = p and b.status = 'done'),
    'first_day', (select min((coalesce(b.done_at, b.starts_at, b.created_at) at time zone 'America/Los_Angeles')::date) from public.bookings b where b.pro_id = p and b.status = 'done'),
    'last_day', (select max((coalesce(b.done_at, b.starts_at, b.created_at) at time zone 'America/Los_Angeles')::date) from public.bookings b where b.pro_id = p and b.status = 'done'),
    'repeat_clients', (select count(*) from (select b.client_id from public.bookings b where b.pro_id = p and b.status = 'done' group by b.client_id having count(*) > 1) t),
    'clients', (select count(distinct b.client_id) from public.bookings b where b.pro_id = p and b.status = 'done'),
    'by_service', coalesce((select jsonb_agg(jsonb_build_object('service_id', t.service_id, 'n', t.n) order by t.n desc, t.service_id)
      from (select b.service_id, count(*) n from public.bookings b where b.pro_id = p and b.status = 'done' group by b.service_id) t), '[]'::jsonb),
    'reviews', (select count(*) from public.reviews r where r.pro_id = p and r.publish_at <= now() and not r.hidden),
    'skills', (select jsonb_build_object(
        'punctuality', round(avg(r.punctuality), 1), 'workmanship', round(avg(r.workmanship), 1), 'cleanliness', round(avg(r.cleanliness), 1),
        'communication', round(avg(r.communication), 1), 'pricing', round(avg(r.pricing), 1))
      from public.reviews r where r.pro_id = p and r.publish_at <= now() and not r.hidden),
    'colleagues', (select count(*) from public.pro_contacts c where c.colleague_id = p),
    'warranty_jobs', (select count(*) from public.bookings b where b.pro_id = p and b.status = 'done' and coalesce(b.warranty_days, 0) > 0),
    'outside', (select count(*) from public.outside_reviews o where o.pro_id = p and not o.hidden)
  ) end;
$$;
grant execute on function public.pro_passport(uuid) to anon, authenticated;

-- 3) One rating update after the problem with the job was solved.
create or replace function public.update_review_after_fix(b_id uuid, s1 int, s2 int, s3 int, s4 int, s5 int, words text default null) returns void
language plpgsql security definer set search_path = public as $$
declare r public.reviews;
begin
  select * into r from public.reviews where booking_id = b_id and client_id = auth.uid();
  if r.id is null then raise exception 'no review'; end if;
  if r.updated_once then raise exception 'already updated'; end if;
  if not exists (select 1 from public.problems pr where pr.booking_id = b_id and pr.status = 'resolved') then raise exception 'no solved problem'; end if;
  if least(s1, s2, s3, s4, s5) < 1 or greatest(s1, s2, s3, s4, s5) > 5 then raise exception 'bad rating'; end if;
  update public.reviews set punctuality = s1, workmanship = s2, cleanliness = s3, communication = s4, pricing = s5,
    body = coalesce(nullif(btrim(coalesce(words, '')), ''), body), resolved = true, updated_once = true where id = r.id;
  perform public.notify(r.pro_id, 'A client updated the review after the problem was solved.', '/account/reviews');
end;
$$;
grant execute on function public.update_review_after_fix(uuid, int, int, int, int, int, text) to authenticated;

-- 4) "My home" reminders: "check the water heater in a year". Shown on the page; a notification on the day.
create table if not exists public.home_reminders (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  booking_id uuid references public.bookings (id) on delete set null,
  title text not null check (char_length(title) between 2 and 160),
  due date not null,
  notified boolean not null default false,
  done_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists home_reminders_user_idx on public.home_reminders (user_id, due);
create index if not exists home_reminders_due_idx on public.home_reminders (due) where not notified and done_at is null;
alter table public.home_reminders enable row level security;
drop policy if exists home_reminders_own on public.home_reminders;
create policy home_reminders_own on public.home_reminders for all using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.home_reminders to authenticated;

create or replace function public.home_reminders_before() returns trigger
language plpgsql as $$
begin
  if (select count(*) from public.home_reminders where user_id = new.user_id and done_at is null) >= 30 then raise exception 'reminder limit: 30'; end if;
  return new;
end;
$$;
drop trigger if exists home_reminders_before on public.home_reminders;
create trigger home_reminders_before before insert on public.home_reminders for each row execute function public.home_reminders_before();

create or replace function public.send_due_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; r record;
begin
  for r in select id, user_id, title from public.home_reminders
           where not notified and done_at is null and due <= (now() at time zone 'America/Los_Angeles')::date limit 500 loop
    perform public.notify(r.user_id, 'Home reminder: ' || r.title, '/my-home#reminders');
    update public.home_reminders set notified = true where id = r.id;
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke execute on function public.send_due_reminders() from public, anon, authenticated;

-- Once a day at 9:00 Bay Area time (16:00/17:00 UTC), when the database has a scheduler.
do $$ begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'home-reminders';
  perform cron.schedule('home-reminders', '0 17 * * *', 'select public.send_due_reminders()');
exception when others then raise notice 'pg_cron is not available here: reminders show on the page only';
end $$;

-- "Ideas for the site" in the Pro Lounge: verified pros suggest changes, colleagues vote, the owner answers with a status

alter table public.lounge_posts drop constraint if exists lounge_posts_kind_check;
alter table public.lounge_posts add constraint lounge_posts_kind_check check (kind in ('talk', 'help', 'handoff', 'idea'));
alter table public.lounge_posts add column if not exists idea_status text check (idea_status in ('planned', 'done', 'later'));

create table if not exists public.lounge_votes (
  post_id uuid not null references public.lounge_posts (id) on delete cascade,
  pro_id uuid not null references public.pros (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, pro_id)
);
alter table public.lounge_votes enable row level security;
drop policy if exists lounge_votes_read on public.lounge_votes;
create policy lounge_votes_read on public.lounge_votes for select using (public.is_verified_pro(auth.uid()) or public.is_admin());
drop policy if exists lounge_votes_insert on public.lounge_votes;
create policy lounge_votes_insert on public.lounge_votes for insert with check (
  pro_id = auth.uid() and public.is_verified_pro(auth.uid())
  and exists (select 1 from public.lounge_posts p where p.id = post_id and p.kind = 'idea'));
drop policy if exists lounge_votes_delete on public.lounge_votes;
create policy lounge_votes_delete on public.lounge_votes for delete using (pro_id = auth.uid());
grant select, insert, delete on public.lounge_votes to authenticated;

-- only the owner of the site marks an idea as planned / done / later
create or replace function public.set_idea_status(p uuid, s text) returns void
language plpgsql security definer set search_path = public as $$
declare author uuid;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if s is not null and s not in ('planned', 'done', 'later') then raise exception 'bad status'; end if;
  update public.lounge_posts set idea_status = s where id = p and kind = 'idea' returning pro_id into author;
  if author is not null and s is not null then
    insert into public.notifications (user_id, body, link)
    values (author, case s when 'planned' then 'Your idea for the site is planned.' when 'done' then 'Your idea for the site is done.' else 'Your idea for the site is set aside for later.' end, '/lounge?kind=idea');
  end if;
end;
$$;
revoke all on function public.set_idea_status(uuid, text) from public, anon;
grant execute on function public.set_idea_status(uuid, text) to authenticated;

-- the owner hears about every new idea
create or replace function public.idea_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'idea' then
    insert into public.notifications (user_id, body, link) select id, 'New idea for the site from ' || new.author_name || '.', '/lounge?kind=idea' from public.profiles where role = 'admin';
  end if;
  return new;
end;
$$;
drop trigger if exists lounge_posts_idea on public.lounge_posts;
create trigger lounge_posts_idea after insert on public.lounge_posts for each row execute function public.idea_notify();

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

-- "My pros" by link: a client shares the pros they saved with neighbors and friends.
-- Only the saved list is shown (never addresses, prices, orders or chats); the link can be switched off at any time.

create table if not exists public.pro_lists (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  token text not null unique default encode(gen_random_bytes(9), 'hex'),
  created_at timestamptz not null default now()
);
alter table public.pro_lists enable row level security;
drop policy if exists pro_lists_own on public.pro_lists;
create policy pro_lists_own on public.pro_lists for all using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, delete on public.pro_lists to authenticated;

create or replace function public.shared_pros(t text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'owner', split_part(public.public_name(l.user_id), ' ', 1),
    'pros', coalesce((
      select jsonb_agg(jsonb_build_object(
        'slug', p.slug, 'name', p.display_name, 'trade', p.trade, 'area', p.area, 'photo', p.photo_url, 'accent', p.accent,
        'hired', exists (select 1 from public.bookings b where b.client_id = l.user_id and b.pro_id = p.id and b.status = 'done')
      ) order by p.trade, p.display_name)
      from public.pro_saves s join public.pros p on p.id = s.pro_id
      where s.user_id = l.user_id and s.status = 'saved' and p.status = 'verified'), '[]'::jsonb))
  from public.pro_lists l where l.token = t and char_length(t) >= 12;
$$;
revoke all on function public.shared_pros(text) from public;
grant execute on function public.shared_pros(text) to anon, authenticated;

-- Moderation journal: every decision made in the admin page is written down and cannot be edited or erased

create table if not exists public.admin_log (
  id bigint generated always as identity primary key,
  admin_id uuid not null default auth.uid() references public.profiles (id),
  action text not null check (char_length(action) between 2 and 80),
  target text not null default '' check (char_length(target) <= 200),
  note text check (char_length(note) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists admin_log_created_idx on public.admin_log (created_at desc);
alter table public.admin_log enable row level security;
drop policy if exists admin_log_read on public.admin_log;
create policy admin_log_read on public.admin_log for select using (public.is_admin());
drop policy if exists admin_log_insert on public.admin_log;
create policy admin_log_insert on public.admin_log for insert with check (public.is_admin() and admin_id = auth.uid());
-- no update and no delete policy: the journal only grows
grant select, insert on public.admin_log to authenticated;

-- generated by scripts/gen-seed.mjs; do not edit by hand
insert into public.services (id, trade, group_name, name, price_low, price_high, unit, needs_permit, emergency, handyman_ok) values
('faucet-replacement','plumbing','Faucets & Sinks','Faucet replacement',250,450,'job',false,false,true),
('kitchen-sink-installation','plumbing','Faucets & Sinks','Kitchen sink installation',450,1100,'job',false,false,false),
('bathroom-vanity-and-sink-installation','plumbing','Faucets & Sinks','Bathroom vanity & sink installation',500,1500,'job',false,false,false),
('garbage-disposal-installation','plumbing','Faucets & Sinks','Garbage disposal installation',350,600,'job',false,false,true),
('garbage-disposal-repair','plumbing','Faucets & Sinks','Garbage disposal repair',150,300,'job',false,true,false),
('shut-off-valve-replacement','plumbing','Faucets & Sinks','Shut-off valve replacement',200,400,'job',false,false,false),
('under-sink-leak-repair','plumbing','Faucets & Sinks','Under-sink leak repair',175,350,'job',false,true,false),
('running-toilet-repair','plumbing','Toilets','Running toilet repair',150,300,'job',false,false,true),
('toilet-installation-replacement','plumbing','Toilets','Toilet installation / replacement',400,700,'job',false,false,false),
('toilet-reseal-wax-ring','plumbing','Toilets','Toilet reseal (wax ring)',200,350,'job',false,false,true),
('clogged-toilet','plumbing','Toilets','Clogged toilet',150,300,'job',false,true,false),
('bidet-seat-installation','plumbing','Toilets','Bidet seat installation',150,350,'job',false,false,true),
('sink-tub-or-shower-drain-clearing','plumbing','Drains & Sewer','Sink, tub or shower drain clearing',175,300,'job',false,true,false),
('main-sewer-line-clearing','plumbing','Drains & Sewer','Main sewer line clearing',300,600,'job',false,true,false),
('hydro-jetting','plumbing','Drains & Sewer','Hydro-jetting',500,1000,'job',false,false,false),
('sewer-camera-inspection','plumbing','Drains & Sewer','Sewer camera inspection',250,450,'job',false,false,false),
('sewer-line-repair-replacement','plumbing','Drains & Sewer','Sewer line repair / replacement',3000,15000,'job',true,false,false),
('cleanout-installation','plumbing','Drains & Sewer','Cleanout installation',800,2500,'job',true,false,false),
('water-heater-repair','plumbing','Water Heaters','Water heater repair',200,500,'job',false,true,false),
('tank-water-heater-replacement','plumbing','Water Heaters','Tank water heater replacement',2200,3800,'job',true,true,false),
('tankless-water-heater-installation','plumbing','Water Heaters','Tankless water heater installation',5000,9000,'job',true,false,false),
('tankless-flush-and-descaling','plumbing','Water Heaters','Tankless flush & descaling',200,350,'job',false,false,false),
('expansion-tank-installation','plumbing','Water Heaters','Expansion tank installation',300,600,'job',true,false,false),
('hot-water-recirculation-pump','plumbing','Water Heaters','Hot water recirculation pump',700,1500,'job',false,false,false),
('leak-detection','plumbing','Pipes & Leaks','Leak detection',250,600,'job',false,true,false),
('pipe-leak-repair','plumbing','Pipes & Leaks','Pipe leak repair',300,900,'job',false,true,false),
('burst-pipe-emergency','plumbing','Pipes & Leaks','Burst pipe emergency',400,1500,'job',false,true,false),
('whole-house-repipe-pex-copper','plumbing','Pipes & Leaks','Whole-house repipe (PEX / copper)',8000,20000,'job',true,false,false),
('pressure-regulator-prv-replacement','plumbing','Pipes & Leaks','Pressure regulator (PRV) replacement',450,900,'job',false,false,false),
('outdoor-spigot-hose-bib-replacement','plumbing','Pipes & Leaks','Outdoor spigot (hose bib) replacement',200,400,'job',false,false,true),
('slab-leak-repair','plumbing','Pipes & Leaks','Slab leak repair',2000,6000,'job',true,false,false),
('water-service-line-replacement-meter-to-house','plumbing','Pipes & Leaks','Water service line replacement (meter to house)',3000,10000,'job',true,false,false),
('shower-valve-cartridge-replacement','plumbing','Showers & Tubs','Shower valve / cartridge replacement',300,800,'job',false,false,false),
('showerhead-or-handheld-shower-install','plumbing','Showers & Tubs','Showerhead or handheld shower install',120,250,'job',false,false,true),
('bathtub-or-shower-installation','plumbing','Showers & Tubs','Bathtub or shower installation',1500,5000,'job',true,false,false),
('tub-and-shower-re-caulking','plumbing','Showers & Tubs','Tub & shower re-caulking',150,350,'job',false,false,true),
('dishwasher-installation','plumbing','Appliances & Water Quality','Dishwasher installation',250,500,'job',false,false,true),
('washing-machine-hookup','plumbing','Appliances & Water Quality','Washing machine hookup',200,400,'job',false,false,true),
('fridge-water-line-ice-maker','plumbing','Appliances & Water Quality','Fridge water line / ice maker',150,300,'job',false,false,true),
('water-filtration-or-softener-installation','plumbing','Appliances & Water Quality','Water filtration or softener installation',500,2500,'job',false,false,false),
('reverse-osmosis-system','plumbing','Appliances & Water Quality','Reverse osmosis system',400,900,'job',false,false,false),
('gas-leak-detection-and-repair','plumbing','Gas','Gas leak detection & repair',250,900,'job',false,true,false),
('gas-line-installation-extension','plumbing','Gas','Gas line installation / extension',600,2500,'job',true,false,false),
('seismic-gas-shut-off-valve','plumbing','Gas','Seismic gas shut-off valve',400,900,'job',true,false,false),
('gas-appliance-hookup-range-dryer','plumbing','Gas','Gas appliance hookup (range, dryer)',200,450,'job',false,false,false),
('backflow-preventer-testing','plumbing','Outdoor & Other','Backflow preventer testing',100,200,'job',false,false,false),
('sump-pump-installation-repair','plumbing','Outdoor & Other','Sump pump installation / repair',500,1500,'job',false,true,false),
('plumbing-diagnostic-visit','plumbing','Outdoor & Other','Plumbing diagnostic visit',125,175,'visit',false,true,false),
('outlet-replacement','electrical','Outlets & Switches','Outlet replacement',150,250,'job',false,false,false),
('gfci-outlet-installation','electrical','Outlets & Switches','GFCI outlet installation',175,300,'job',false,false,false),
('usb-or-smart-outlet','electrical','Outlets & Switches','USB or smart outlet',175,300,'job',false,false,false),
('light-switch-or-dimmer-replacement','electrical','Outlets & Switches','Light switch or dimmer replacement',125,250,'job',false,false,false),
('smart-switch-installation','electrical','Outlets & Switches','Smart switch installation',150,300,'job',false,false,false),
('new-outlet-new-wire-run','electrical','Outlets & Switches','New outlet (new wire run)',250,500,'job',true,false,false),
('light-fixture-replacement','electrical','Lighting','Light fixture replacement',175,350,'job',false,false,false),
('recessed-lighting','electrical','Lighting','Recessed lighting',200,400,'per light',true,false,false),
('ceiling-fan-installation','electrical','Lighting','Ceiling fan installation',300,600,'job',false,false,false),
('chandelier-installation','electrical','Lighting','Chandelier installation',250,600,'job',false,false,false),
('under-cabinet-lighting','electrical','Lighting','Under-cabinet lighting',400,1200,'job',false,false,false),
('outdoor-and-landscape-lighting','electrical','Lighting','Outdoor & landscape lighting',500,2500,'job',true,false,false),
('troubleshooting-tripping-breaker-partial-outage','electrical','Panels & Circuits','Troubleshooting (tripping breaker, partial outage)',200,450,'job',false,true,false),
('breaker-replacement','electrical','Panels & Circuits','Breaker replacement',200,400,'job',false,true,false),
('new-dedicated-circuit','electrical','Panels & Circuits','New dedicated circuit',300,900,'job',true,false,false),
('240v-appliance-circuit-range-dryer-oven','electrical','Panels & Circuits','240V appliance circuit (range, dryer, oven)',500,1500,'job',true,false,false),
('panel-upgrade-100a-to-200a','electrical','Panels & Circuits','Panel upgrade (100A to 200A)',4000,7000,'job',true,false,false),
('subpanel-installation','electrical','Panels & Circuits','Subpanel installation',1500,3500,'job',true,false,false),
('whole-home-surge-protector','electrical','Panels & Circuits','Whole-home surge protector',300,700,'job',false,false,false),
('level-2-ev-charger-installation','electrical','EV & Energy','Level 2 EV charger installation',1200,2200,'job',true,false,false),
('ev-charger-with-panel-upgrade','electrical','EV & Energy','EV charger with panel upgrade',3500,6500,'job',true,false,false),
('generator-transfer-switch-or-interlock','electrical','EV & Energy','Generator transfer switch or interlock',800,2500,'job',true,false,false),
('home-battery-backup-preparation','electrical','EV & Energy','Home battery backup preparation',1500,4000,'job',true,false,false),
('hardwired-smoke-and-co-detectors','electrical','Safety & Old Wiring','Hardwired smoke & CO detectors',150,300,'per device',false,false,false),
('electrical-safety-inspection','electrical','Safety & Old Wiring','Electrical safety inspection',200,450,'visit',false,false,false),
('sparking-outlet-or-burning-smell','electrical','Safety & Old Wiring','Sparking outlet or burning smell',200,500,'job',false,true,false),
('knob-and-tube-wiring-replacement','electrical','Safety & Old Wiring','Knob-and-tube wiring replacement',8000,25000,'job',true,false,false),
('aluminum-wiring-remediation','electrical','Safety & Old Wiring','Aluminum wiring remediation',2000,8000,'job',true,false,false),
('room-rewiring','electrical','Safety & Old Wiring','Room rewiring',1500,4000,'job',true,false,false),
('video-doorbell-installation','electrical','Smart Home & Outdoor','Video doorbell installation',150,300,'job',false,false,true),
('smart-thermostat-installation','electrical','Smart Home & Outdoor','Smart thermostat installation',150,300,'job',false,false,true),
('hot-tub-or-spa-wiring','electrical','Smart Home & Outdoor','Hot tub or spa wiring',1500,3500,'job',true,false,false),
('outdoor-outlet-weatherproof','electrical','Smart Home & Outdoor','Outdoor outlet (weatherproof)',300,700,'job',true,false,false),
('electrical-diagnostic-visit','electrical','Smart Home & Outdoor','Electrical diagnostic visit',125,175,'visit',false,true,false),
('tv-wall-mounting','handyman','Mounting & Hanging','TV wall mounting',150,350,'job',false,false,true),
('shelves-installation','handyman','Mounting & Hanging','Shelves installation',100,250,'job',false,false,true),
('pictures-mirrors-and-art-hanging','handyman','Mounting & Hanging','Pictures, mirrors & art hanging',90,200,'job',false,false,true),
('curtain-rods-and-blinds','handyman','Mounting & Hanging','Curtain rods & blinds',100,300,'job',false,false,true),
('wall-cabinet-mounting','handyman','Mounting & Hanging','Wall cabinet mounting',150,400,'job',false,false,true),
('furniture-assembly','handyman','Furniture & Assembly','Furniture assembly',90,300,'job',false,false,true),
('bed-or-wardrobe-assembly','handyman','Furniture & Assembly','Bed or wardrobe assembly',150,400,'job',false,false,true),
('outdoor-furniture-and-grill-assembly','handyman','Furniture & Assembly','Outdoor furniture & grill assembly',100,300,'job',false,false,true),
('exercise-equipment-assembly','handyman','Furniture & Assembly','Exercise equipment assembly',150,350,'job',false,false,true),
('kids-playset-assembly','handyman','Furniture & Assembly','Kids'' playset assembly',300,800,'job',false,false,true),
('drywall-patch-and-repair','handyman','Walls & Paint','Drywall patch & repair',150,450,'job',false,false,true),
('paint-touch-up-one-wall-or-room','handyman','Walls & Paint','Paint touch-up (one wall or room)',250,900,'job',false,false,true),
('caulking-kitchen-bath-windows','handyman','Walls & Paint','Caulking (kitchen, bath, windows)',120,300,'job',false,false,true),
('wallpaper-removal-small-area','handyman','Walls & Paint','Wallpaper removal (small area)',250,800,'job',false,false,true),
('door-repair-and-adjustment','handyman','Doors & Windows','Door repair & adjustment',120,300,'job',false,false,true),
('door-lock-and-hardware-replacement','handyman','Doors & Windows','Door lock & hardware replacement',120,250,'job',false,false,true),
('interior-door-replacement-pre-hung','handyman','Doors & Windows','Interior door replacement (pre-hung)',300,700,'job',false,false,true),
('weatherstripping','handyman','Doors & Windows','Weatherstripping',120,300,'job',false,false,true),
('window-and-door-screen-repair','handyman','Doors & Windows','Window & door screen repair',90,200,'job',false,false,true),
('cabinet-door-and-drawer-fixes','handyman','Doors & Windows','Cabinet door & drawer fixes',90,250,'job',false,false,true),
('baseboard-and-trim-repair','handyman','Carpentry & Outdoors','Baseboard & trim repair',150,450,'job',false,false,true),
('fence-and-gate-repair','handyman','Carpentry & Outdoors','Fence & gate repair',200,800,'job',false,false,true),
('deck-board-replacement-small-area','handyman','Carpentry & Outdoors','Deck board replacement (small area)',250,900,'job',false,false,true),
('handrail-installation','handyman','Carpentry & Outdoors','Handrail installation',200,600,'job',false,false,true),
('gutter-cleaning','handyman','Carpentry & Outdoors','Gutter cleaning',150,350,'job',false,false,true),
('pressure-washing','handyman','Carpentry & Outdoors','Pressure washing',200,600,'job',false,false,true),
('grout-repair-and-regrouting','handyman','Floors & Tile','Grout repair & regrouting',200,600,'job',false,false,true),
('tile-replacement-a-few-tiles','handyman','Floors & Tile','Tile replacement (a few tiles)',200,500,'job',false,false,true),
('squeaky-floor-fix','handyman','Floors & Tile','Squeaky floor fix',150,400,'job',false,false,true),
('battery-smoke-detector-replacement','handyman','Home Maintenance','Battery smoke detector replacement',90,200,'job',false,false,true),
('hvac-filter-replacement','handyman','Home Maintenance','HVAC filter replacement',90,150,'job',false,false,true),
('childproofing','handyman','Home Maintenance','Childproofing',150,400,'job',false,false,true),
('holiday-lights-installation','handyman','Home Maintenance','Holiday lights installation',200,800,'job',false,false,true),
('small-repairs-hourly','handyman','Home Maintenance','Small repairs (hourly)',80,130,'per hour',false,false,true),
('kitchen-remodel','construction','Remodeling','Kitchen remodel',25000,80000,'job',true,false,false),
('bathroom-remodel','construction','Remodeling','Bathroom remodel',15000,45000,'job',true,false,false),
('interior-wall-removal','construction','Remodeling','Interior wall removal',3000,15000,'job',true,false,false),
('drywall-installation-whole-room','construction','Remodeling','Drywall installation, whole room',1500,5000,'job',false,false,false),
('flooring-installation-per-room','construction','Remodeling','Flooring installation, per room',1500,6000,'job',false,false,false),
('window-replacement','construction','Remodeling','Window replacement',800,2000,'per device',true,false,false),
('adu-construction','construction','Additions & ADUs','ADU construction',150000,400000,'job',true,false,false),
('room-addition','construction','Additions & ADUs','Room addition',80000,250000,'job',true,false,false),
('garage-conversion','construction','Additions & ADUs','Garage conversion',60000,180000,'job',true,false,false),
('deck-building','construction','Exterior & Structure','Deck building',15000,45000,'job',true,false,false),
('new-fence-installation','construction','Exterior & Structure','New fence installation',3000,12000,'job',false,false,false),
('concrete-patio-or-driveway','construction','Exterior & Structure','Concrete patio or driveway',6000,25000,'job',true,false,false),
('foundation-repair','construction','Exterior & Structure','Foundation repair',5000,30000,'job',true,false,false),
('roof-repair','construction','Exterior & Structure','Roof repair',800,4000,'job',false,true,false),
('siding-repair','construction','Exterior & Structure','Siding repair',1000,6000,'job',false,false,false),
('structural-framing-repair','construction','Exterior & Structure','Structural framing repair',2000,15000,'job',true,false,false)
on conflict (id) do update set trade = excluded.trade, group_name = excluded.group_name, name = excluded.name, price_low = excluded.price_low, price_high = excluded.price_high, unit = excluded.unit, needs_permit = excluded.needs_permit, emergency = excluded.emergency, handyman_ok = excluded.handyman_ok;

