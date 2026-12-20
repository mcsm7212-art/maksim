-- Booking rules the database now keeps itself (the booking review of December 2026, every finding checked by hand).
--  1. One pro, one visit at a time: two-hour visits of the same pro never overlap (before, only the same start time was
--     refused, so 10:00 and 11:00 could both be booked), and a client's request cannot land on a time the pro blocked.
--  2. A client's request, move or time pick starts at least two hours ahead (so the pro has an hour to confirm before
--     the request closes, see 9), within the 14-day calendar, on the pro's own
--     working hours (every two hours from the start of a working stretch, the visit ending by closing time): the same
--     times the booking page offers, so an old open page or a typed time cannot book 10:30 or 3 AM.
--  3. Nobody books themselves or their own company (a fake job would count in the pro's jobs and reviews).
--  4. A job the pro turned off in their list cannot be booked from an old link or an old photo of it (a photo of it no
--     longer rides along with another job either), and an old price of a turned-off job is no longer used.
--  5. The exact address reaches the pro or office only once they confirm the visit: until then the job shows the area
--     (a known town, state, ZIP), as the order page promises, and a cancelled job goes back to the area. The client
--     always sees the full address.
--  6. The client cancels only before work starts; a confirm carries the time the pro saw, so a confirm from an old page
--     cannot approve a time the client changed meanwhile; a confirm comes at the latest an hour before the visit (when the
--     request closes); each step follows the one before it (an old page cannot start a visit that waits for a confirm).
--  7. An office confirms a visit only with an arrival time in the future, never changes the technician once the visit is
--     under way (that put a job in progress back to "confirmed"), and never gives or proposes a technician who is busy
--     then (another visit, or a time blocked in their calendar); the client's yes to a proposal follows the same rule,
--     and goes only to the technician the client was shown. An office page that is out of date (another technician or
--     another time since it opened) changes nothing, and a technician who leaves the company never keeps its visits.
--  8. A request sent twice (a lost answer, a second tap) makes one booking: the form carries a key.
--  9. Every 15 minutes (where the database has a scheduler): finished jobs left unanswered for 5 days count as
--     confirmed (before, only when someone opened Orders); a request the pro never confirmed closes an hour before its
--     time and both sides hear it; a pro gets one reminder when a request waits 3 hours.

-- Supabase keeps extensions in their own schema (a plain test database gets it here too).
do $$ begin if not exists (select 1 from pg_namespace where nspname = 'extensions') then create schema extensions; end if; end $$;
create extension if not exists btree_gist with schema extensions;

-- 1. ----------------------------------------------------------------------------------------------------------------
-- A visit takes two hours (the calendar and the busy times count it so). Fixed hours, so the same for every time zone.
create or replace function public.visit_range(t timestamptz) returns tstzrange
language sql immutable parallel safe set search_path = public as $$
  select tstzrange(t, t + interval '2 hours');
$$;

-- Open visits that overlap already (allowed before) would stop the rule below halfway: the migration stops first, with
-- their number, so they are settled by hand.
do $$ declare n int; begin
  select count(*) into n from public.bookings a join public.bookings b on a.pro_id = b.pro_id and a.id < b.id
   where a.status not in ('cancelled', 'done') and b.status not in ('cancelled', 'done')
     and a.starts_at is not null and b.starts_at is not null
     and public.visit_range(a.starts_at) && public.visit_range(b.starts_at);
  if n > 0 then raise exception 'bookings_no_overlap: % pairs of open visits of the same pro overlap; settle them first', n; end if;
end $$;

alter table public.bookings drop constraint if exists bookings_no_overlap;
alter table public.bookings add constraint bookings_no_overlap exclude using gist
  (pro_id with =, public.visit_range(starts_at) with &&)
  where (status not in ('cancelled', 'done') and pro_id is not null and starts_at is not null);

-- 2. ----------------------------------------------------------------------------------------------------------------
-- Why a client may not take this time with this pro (null = fine). Mirrors lib/time.ts visitStarts and lib/data.ts.
create or replace function public.visit_time_problem(p_pro uuid, t timestamptz) returns text
language plpgsql stable security definer set search_path = public as $$
declare loc timestamp; m int; s int; r record; ok boolean := false; c timestamptz;
begin
  if t is null then return 'pick a time'; end if;
  if t < now() + interval '2 hours' then return 'pick a time in the future'; end if;
  -- the calendar's 14 days: today and the next 13 (Pacific)
  if (t at time zone 'America/Los_Angeles')::date >= (now() at time zone 'America/Los_Angeles')::date + 14 then
    return 'pick a time from the calendar';
  end if;
  loc := t at time zone 'America/Los_Angeles';
  if extract(second from loc) <> 0 then return 'pick a time from the calendar'; end if;
  m := extract(hour from loc)::int * 60 + extract(minute from loc)::int;
  for r in select a.start_time, a.end_time from public.availability_rules a
            where a.pro_id = p_pro and a.weekday = extract(dow from loc)::int loop
    s := extract(hour from r.start_time)::int * 60 + extract(minute from r.start_time)::int;
    -- Closing time as a real moment; one the spring clock change skips (2:30 AM that day) ends the stretch when the
    -- clocks jump, as the calendar counts it.
    c := (loc::date + r.end_time) at time zone 'America/Los_Angeles';
    if (c at time zone 'America/Los_Angeles') <> loc::date + r.end_time then
      c := date_trunc('hour', loc::date + r.end_time) at time zone 'America/Los_Angeles';
    end if;
    if m >= s and (m - s) % 120 = 0 and t + interval '2 hours' <= c then
      ok := true;
    end if;
  end loop;
  if not ok then return 'pick a time from the calendar'; end if;
  if exists (select 1 from public.pro_busy x where x.pro_id = p_pro and tstzrange(x.starts_at, x.ends_at) && public.visit_range(t)) then
    return 'that time was just taken';
  end if;
  return null;
end;
$$;
revoke execute on function public.visit_time_problem(uuid, timestamptz) from public, anon;

-- 3, 4 and the request's own rules (2) at insert. Runs after bookings_before_insert (names run in order), which sets the
-- company and the price.
create or replace function public.booking_client_rules() returns trigger
language plpgsql security definer set search_path = public as $$
declare why text;
begin
  if new.pro_id is not null and new.pro_id = new.client_id then
    raise exception 'own booking: you cannot book yourself';
  end if;
  if exists (select 1 from public.company_members m where m.profile_id = new.client_id
              and (m.company_id = new.company_id or m.company_id = (select p.company_id from public.pros p where p.id = new.pro_id))) then
    raise exception 'own booking: you cannot book your own company';
  end if;
  if new.chosen_by = 'client' and new.status = 'requested' and new.pro_id is not null and new.starts_at is not null then
    why := public.visit_time_problem(new.pro_id, new.starts_at);
    if why is not null then raise exception 'visit time: %', why; end if;
    if char_length(btrim(coalesce(new.address, ''))) < 5 then raise exception 'enter the job address'; end if;
  end if;
  if new.status = 'assigning' and new.pro_id is null and new.quote_id is null
     and char_length(btrim(coalesce(new.address, ''))) < 5 then
    raise exception 'enter the job address';
  end if;
  if new.pro_id is not null and new.service_id is not null and new.quote_id is null
     and exists (select 1 from public.pro_services ps where ps.pro_id = new.pro_id and ps.service_id = new.service_id and not ps.active) then
    raise exception 'service off: this pro does not offer this job now';
  end if;
  return new;
end;
$$;
drop trigger if exists bookings_rules on public.bookings;
create trigger bookings_rules before insert on public.bookings for each row execute function public.booking_client_rules();

-- A request from the site is the client's own: to a pro, it has its time and waits for the pro ("requested", so the
-- time rules above apply and it closes by itself if nobody confirms); to a company, it waits for the office.
drop policy if exists bookings_insert on public.bookings;
create policy bookings_insert on public.bookings for insert with check (
  client_id = auth.uid()
  and ((pro_id is not null and chosen_by = 'client' and starts_at is not null and status = 'requested')
    or (pro_id is null and company_id is not null and status = 'assigning')));

-- 4. The price of a job the pro turned off is not used any more (the usual price stands in, as on the page).
create or replace function public.booking_price_floor(p_pro uuid, p_service text, p_photo uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select ph.price from public.pro_photos ph where ph.id = p_photo and ph.pro_id = p_pro
       and ph.service_id = p_service and ph.price is not null),
    public.round_price(coalesce(
      (select ps.price from public.pro_services ps where ps.pro_id = p_pro and ps.service_id = p_service and ps.active),
      (select (s.price_low + s.price_high) / 2 from public.services s where s.id = p_service), 0)));
$$;

-- 4. A photo of a job the pro turned off no longer starts a request for it, also with no job chosen in the form: the
-- link to the photo is dropped, as for another pro's photo (0063). Its permit and license marks stay (copied before
-- this runs), so the job keeps its license rule. A job from the pro's own quote keeps its photo.
create or replace function public.booking_ref_photo() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.ref_photo_id is not null and (new.pro_id is null
     or not exists (select 1 from public.pro_photos where id = new.ref_photo_id and pro_id = new.pro_id)) then
    new.ref_photo_id := null;
  elsif new.ref_photo_id is not null and new.quote_id is null
     and exists (select 1 from public.pro_photos ph join public.pro_services ps on ps.pro_id = ph.pro_id and ps.service_id = ph.service_id
                  where ph.id = new.ref_photo_id and not ps.active) then
    new.ref_photo_id := null;
  end if;
  return new;
end;
$$;

-- 5. ----------------------------------------------------------------------------------------------------------------
create table if not exists public.booking_address (
  booking_id uuid primary key references public.bookings(id) on delete cascade deferrable initially deferred,
  address text not null,
  updated_at timestamptz not null default now()
);
alter table public.booking_address enable row level security;
revoke all on public.booking_address from public, anon, authenticated;
grant select on public.booking_address to authenticated;
drop policy if exists booking_address_read on public.booking_address;
create policy booking_address_read on public.booking_address for select to authenticated using (
  exists (select 1 from public.bookings b where b.id = booking_id and b.client_id = auth.uid()) or public.is_admin());

-- The towns of the Bay Area and around it, as people write them in an address (the 101 cities, the places with their own
-- mail name, a few short forms like "SF"). bay_town('san jose') gives 'San Jose'; a word that is not a town gives null.
create or replace function public.bay_town(a text) returns text
language plpgsql immutable set search_path = public as $$
declare k text := translate(lower(replace(btrim(regexp_replace(coalesce(a, ''), '\s+', ' ', 'g')), '.', '')), 'áàéèíóúüñ', 'aaeeiouun'); e text;
begin
  if k = '' then return null; end if;
  foreach e in array array[
    'Alameda', 'Albany', 'Berkeley', 'Dublin', 'Emeryville', 'Fremont', 'Hayward', 'Livermore', 'Newark', 'Oakland',
    'Piedmont', 'Pleasanton', 'San Leandro', 'Union City', 'Antioch', 'Brentwood', 'Clayton', 'Concord', 'Danville',
    'El Cerrito', 'Hercules', 'Lafayette', 'Martinez', 'Moraga', 'Oakley', 'Orinda', 'Pinole', 'Pittsburg',
    'Pleasant Hill', 'Richmond', 'San Pablo', 'San Ramon', 'Walnut Creek', 'Belvedere', 'Corte Madera', 'Fairfax',
    'Larkspur', 'Mill Valley', 'Novato', 'Ross', 'San Anselmo', 'San Rafael', 'Sausalito', 'Tiburon',
    'American Canyon', 'Calistoga', 'Napa', 'St. Helena', 'Yountville', 'San Francisco', 'Atherton', 'Belmont',
    'Brisbane', 'Burlingame', 'Colma', 'Daly City', 'East Palo Alto', 'Foster City', 'Half Moon Bay', 'Hillsborough',
    'Menlo Park', 'Millbrae', 'Pacifica', 'Portola Valley', 'Redwood City', 'San Bruno', 'San Carlos', 'San Mateo',
    'South San Francisco', 'Woodside', 'Campbell', 'Cupertino', 'Gilroy', 'Los Altos', 'Los Altos Hills',
    'Los Gatos', 'Milpitas', 'Monte Sereno', 'Morgan Hill', 'Mountain View', 'Palo Alto', 'San Jose', 'Santa Clara',
    'Saratoga', 'Sunnyvale', 'Benicia', 'Dixon', 'Fairfield', 'Rio Vista', 'Suisun City', 'Vacaville', 'Vallejo',
    'Cloverdale', 'Cotati', 'Healdsburg', 'Petaluma', 'Rohnert Park', 'Santa Rosa', 'Sebastopol', 'Sonoma',
    'Windsor', 'Castro Valley', 'San Lorenzo', 'Sunol', 'Ashland', 'Cherryland', 'Alamo', 'Bay Point',
    'Bethel Island', 'Blackhawk', 'Byron', 'Crockett', 'Diablo', 'Discovery Bay', 'El Sobrante', 'Kensington',
    'Knightsen', 'Pacheco', 'Port Costa', 'Rodeo', 'North Richmond', 'Bolinas', 'Dillon Beach', 'Forest Knolls',
    'Greenbrae', 'Inverness', 'Kentfield', 'Lagunitas', 'Marin City', 'Muir Beach', 'Nicasio', 'Olema',
    'Point Reyes Station', 'San Geronimo', 'Stinson Beach', 'Tomales', 'Woodacre', 'Angwin', 'Oakville',
    'Pope Valley', 'Rutherford', 'El Granada', 'Emerald Hills', 'La Honda', 'Ladera', 'Loma Mar', 'Montara',
    'Moss Beach', 'North Fair Oaks', 'Pescadero', 'San Gregorio', 'Alviso', 'Coyote', 'Mount Hamilton',
    'Redwood Estates', 'San Martin', 'Stanford', 'Elmira', 'Bodega Bay', 'Boyes Hot Springs', 'Forestville',
    'Geyserville', 'Glen Ellen', 'Graton', 'Guerneville', 'Jenner', 'Kenwood', 'Monte Rio', 'Occidental',
    'Penngrove', 'Santa Cruz', 'Scotts Valley', 'Capitola', 'Watsonville', 'Aptos', 'Ben Lomond', 'Boulder Creek',
    'Felton', 'Soquel', 'Tracy', 'Mountain House', 'Hollister', 'SF=San Francisco', 'San Fran=San Francisco',
    'SSF=South San Francisco', 'So San Francisco=South San Francisco', 'S San Francisco=South San Francisco',
    'Mtn View=Mountain View', 'Mt View=Mountain View', 'Saint Helena=St. Helena', 'EPA=East Palo Alto',
    'Redwood Shores=Redwood City', 'Palo Alto Hills=Palo Alto', 'SJ=San Jose'
  ] loop
    if lower(replace(split_part(e, '=', 1), '.', '')) = k then return coalesce(nullif(split_part(e, '=', 2), ''), e); end if;
  end loop;
  return null;
end;
$$;

-- The area of an address, for the pro before confirming: a known town (bay_town) and the state and ZIP right after it
-- ("Apt 4, 123 Main St, San Mateo, CA 94401" gives "San Mateo, CA 94401"; what follows them, such as a gate code, is
-- not read); without a known town, the state and ZIP that end the address in pieces of their own ("One Embarcadero
-- Center, CA 94111" gives "CA 94111"), else just "CA". Nothing else of what was typed ever shows: any other words
-- could be a street, a unit or a gate code. Never empty for an address that is not (an empty one means "no address").
create or replace function public.address_area(a text) returns text
language plpgsql immutable set search_path = public as $$
declare s text := btrim(regexp_replace(coalesce(a, ''), '\s+', ' ', 'g')); p text[]; w text[]; i int; j int; k int; n int; np int;
  tail text := ''; wtail text := ''; head text; town text; z text; zs text[];
  st constant text := '(ca|calif\.?|california)';
  zip constant text := '9\d{4}(-\d{4})?';
  country constant text := '^(usa|u\.s\.a|us|u\.s|united states( of america)?)\.?$';
  -- the last word of a street ("Main St", "Oak Ave.", "El Camino Real", "Broadway")
  street constant text := '^(st|street|ave|avenue|av|rd|road|blvd|boulevard|dr|drive|ln|lane|way|ct|court|pl|place|ter|terrace|cir|circle|hwy|highway|pkwy|parkway|expy|expressway|real|broadway|plaza|sq|square|loop|trl|trail|aly|alley)\.?$';
  -- a unit written between the street and the town ("Apt 4", "Unit B2", "Ste. 100", "# 4"; "#4" is one word)
  unit constant text := '^(#|apt|apartment|unit|ste|suite|no|rm|room|fl|floor|bldg|building|spc|space|lot)\.?$';
begin
  if s = '' then return s; end if;
  -- a country at the very end, also with no comma before it ("…, CA 94401 USA"), is never part of the area
  s := btrim(regexp_replace(s, '([\s,]+(usa|u\.s\.a\.?|us|u\.s\.|united states( of america)?))+[\s,.]*$', '', 'i'));
  -- the state and ZIP written together ("CA94401") are read as two words
  s := regexp_replace(s, '\m(ca|calif\.?|california)(9\d{4})', '\1 \2', 'gi');
  p := regexp_split_to_array(s, '\s*,\s*'); np := array_length(p, 1);
  -- a country after the state and ZIP inside the address ("…, CA 94401 USA, gate 1234", also "USA." or "U.S.") is not
  -- read either
  for j in 1 .. np loop
    p[j] := btrim(regexp_replace(p[j], '\s(usa|u\.s\.a|us|u\.s|united states( of america)?)\.?$', '', 'i'));
  end loop;
  -- The town: the last piece that names a known town, from the end of the address. It is the whole piece ("…, San
  -- Mateo, CA"), or right after the street in one piece ("123 Main St San Mateo"), also with a unit between them ("123
  -- Main St Apt 4 San Mateo") or a unit at the start of the piece ("123 Main St, Apt 4 San Mateo CA 94401"); the state
  -- and ZIP may end the same piece ("San Mateo CA 94401"). Pieces after the town that hold anything else ("…, CA 94401,
  -- gate code CA 91234") are skipped: the town found before them is the area.
  i := np;
  while town is null and i >= 1 loop
    w := regexp_split_to_array(p[i], ' '); n := array_length(w, 1); wtail := '';
    while n >= 2 and (w[n] ~* country or w[n] ~* ('^' || st || '$') or w[n] ~* ('^' || zip || '$')) loop
      if w[n] !~* country then wtail := btrim(w[n] || ' ' || wtail); end if;
      n := n - 1;
    end loop;
    head := array_to_string(w[1:n], ' ');
    town := public.bay_town(head);
    if town is null then
      k := case when w[1] ~ '^#\S+$' then 2 when n >= 3 and w[1] ~* unit then 3 else 0 end;
      if k > 0 then town := public.bay_town(array_to_string(w[k:n], ' ')); end if;
    end if;
    j := 2;
    while town is null and j <= n loop
      if w[j - 1] ~* street then
        town := public.bay_town(array_to_string(w[j:n], ' '));
        k := case when w[j] ~ '^#\S+$' then j + 1 when j < n and w[j] ~* unit then j + 2 else 0 end;
        if town is null and k > 0 then town := public.bay_town(array_to_string(w[k:n], ' ')); end if;
      end if;
      j := j + 1;
    end loop;
    if town is null then i := i - 1; end if;
  end loop;
  if town is not null then
    -- the town's state and ZIP: at the end of its piece, then in the pieces right after it that hold only those
    -- ("…, San Mateo, CA, 94401", "…, San Mateo, CA 94401, USA"); five digits there are a ZIP after a known town
    tail := wtail; j := i + 1;
    while j <= np and (p[j] = '' or p[j] ~* country or p[j] ~* ('^' || st || '$') or p[j] ~* ('^(' || st || '\s*)?' || zip || '$')) loop
      if p[j] <> '' and p[j] !~* country then tail := btrim(tail || ' ' || p[j]); end if;
      j := j + 1;
    end loop;
  else
    -- No known town: the pieces at the very end that hold nothing but the state and ZIP, in any order ("…, CA 94401,
    -- USA", "…, CA, 94401"), and five digits only with the state ("…, gate code, 91234" is no ZIP). A state and number
    -- in a piece with other words need a known town before them ("…, gate code CA 91234" is not an area).
    i := np;
    while i >= 1 and (p[i] = '' or p[i] ~* country or p[i] ~* ('^' || st || '$') or p[i] ~* ('^(' || st || '\s*)?' || zip || '$')) loop
      if p[i] <> '' and p[i] !~* country then tail := btrim(p[i] || ' ' || tail); end if;
      i := i - 1;
    end loop;
    if tail !~* ('(^| )' || st || '( |$)') then tail := ''; end if;
  end if;
  -- the end as "CA 94401": the state written one way, and one ZIP, its five digits only (a ZIP+4 can point at one
  -- building). With the state, the ZIP is the number written right after it: a number before the state is not one
  -- ("…, gate code, 91234, CA 94401" shows "CA 94401"). Without the state (after a known town), the only number there:
  -- two numbers say nothing.
  if tail <> '' then
    w := string_to_array(tail, ' ');
    if tail ~* ('(^| )' || st || '( |$)') then
      for j in 2 .. cardinality(w) loop
        if w[j - 1] ~* ('^' || st || '$') and w[j] ~ ('^' || zip || '$') then z := left(w[j], 5); exit; end if;
      end loop;
    else
      zs := array(select left(x, 5) from unnest(w) x where x ~ ('^' || zip || '$'));
      if cardinality(zs) = 1 then z := zs[1]; end if;
    end if;
    tail := concat_ws(' ', 'CA', z);
  end if;
  if town is not null then return town || case when tail <> '' then ', ' || tail else '' end; end if;
  if tail <> '' then return tail; end if;
  return 'CA';
end;
$$;

-- Jobs waiting for a confirmation today keep their full address apart (done before the triggers exist).
insert into public.booking_address (booking_id, address)
  select id, btrim(address) from public.bookings
   where status in ('assigning', 'needs_time', 'requested') and btrim(coalesce(address, '')) <> ''
  on conflict (booking_id) do nothing;
update public.bookings set address = public.address_area(address)
 where status in ('assigning', 'needs_time', 'requested') and btrim(coalesce(address, '')) <> ''
   and exists (select 1 from public.booking_address a where a.booking_id = bookings.id);
-- A cancelled job: the pro keeps only the area too (the client still sees the full address, from booking_address).
insert into public.booking_address (booking_id, address)
  select id, btrim(address) from public.bookings where status = 'cancelled' and btrim(coalesce(address, '')) <> ''
  on conflict (booking_id) do nothing;
update public.bookings set address = public.address_area(address)
 where status = 'cancelled' and btrim(coalesce(address, '')) <> ''
   and exists (select 1 from public.booking_address a where a.booking_id = bookings.id);

-- Also when a confirmed job goes back to waiting (the client moved it, the technician left the company): whoever
-- confirms it next sees the full address then. And when a confirmed job is cancelled: the pro's access to the exact
-- address ends with the job (the client keeps it).
create or replace function public.booking_secret_address() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if btrim(coalesce(new.address, '')) <> ''
     and ((new.status in ('assigning', 'needs_time', 'requested')
           and (tg_op = 'INSERT' or new.address is distinct from old.address or old.status not in ('assigning', 'needs_time', 'requested')))
       or (tg_op = 'UPDATE' and new.status = 'cancelled' and old.status in ('confirmed', 'on_the_way', 'in_progress'))) then
    insert into public.booking_address (booking_id, address) values (new.id, btrim(new.address))
      on conflict (booking_id) do update set address = excluded.address, updated_at = now();
    new.address := public.address_area(new.address);
  end if;
  return new;
end;
$$;
drop trigger if exists bookings_secret_address on public.bookings;
create trigger bookings_secret_address before insert or update of address, status on public.bookings
  for each row execute function public.booking_secret_address();

create or replace function public.booking_reveal_address() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('confirmed', 'on_the_way', 'in_progress', 'done') and old.status in ('assigning', 'needs_time', 'requested') then
    new.address := coalesce((select a.address from public.booking_address a where a.booking_id = new.id), new.address);
  end if;
  return new;
end;
$$;
drop trigger if exists bookings_reveal_address on public.bookings;
create trigger bookings_reveal_address before update of status on public.bookings
  for each row execute function public.booking_reveal_address();

-- 6. ----------------------------------------------------------------------------------------------------------------
drop function if exists public.set_booking_status(uuid, text);
create or replace function public.set_booking_status(b_id uuid, new_status text, seen_start timestamptz default null) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; who text; txt text; client_acts boolean;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or auth.uid() is null
     or not coalesce(b.pro_id = auth.uid() or (b.company_id is not null and public.is_company_staff(b.company_id))
          or (b.client_id = auth.uid() and new_status = 'cancelled'), false) then
    raise exception 'not allowed';
  end if;
  if new_status not in ('confirmed', 'on_the_way', 'in_progress', 'done', 'cancelled') then raise exception 'bad status'; end if;
  -- A second tap on the same step changes nothing (also a second "done" or "cancel" from an old page: no error).
  if new_status = b.status then return; end if;
  -- A finished or cancelled job stays closed: it cannot be opened again, and "done" counts once in the pro's
  -- job count (marking it done again added another job every time).
  if b.status in ('done', 'cancelled') then raise exception 'this job is closed'; end if;
  if b.status = 'needs_time' and new_status <> 'cancelled' then raise exception 'the client has not picked a time yet'; end if;
  client_acts := b.client_id = auth.uid() and not coalesce(b.pro_id = auth.uid() or (b.company_id is not null and public.is_company_staff(b.company_id)), false);
  -- The client cancels only before the work starts (an old open page could cancel a job already under way).
  if client_acts and b.status not in ('assigning', 'needs_time', 'requested', 'confirmed') then
    raise exception 'too late to cancel: the work has started';
  end if;
  -- Each step follows the one before it: a button on an old open page cannot start or finish a visit that went back to
  -- waiting for a confirmation meanwhile (the client moved it).
  if (new_status = 'confirmed' and b.status <> 'requested')
     or (new_status = 'on_the_way' and b.status <> 'confirmed')
     or (new_status = 'in_progress' and b.status not in ('confirmed', 'on_the_way'))
     or (new_status = 'done' and b.status <> 'in_progress') then
    raise exception 'step changed: the job is now %', b.status;
  end if;
  -- A profile that was not approved (suspended) takes no new visit: its page is hidden. The request closes by itself
  -- an hour before the visit, or a company office proposes another technician to the client.
  if new_status = 'confirmed' and exists (select 1 from public.pros p where p.id = b.pro_id and p.status = 'suspended') then
    raise exception 'technician unavailable: this profile cannot take new visits now';
  end if;
  if new_status = 'confirmed' and b.starts_at is not null then
    -- The confirm is for the time the pro saw: the client may have moved the visit meanwhile (a page from before this
    -- rule sends no time: it is sent back to look again).
    if seen_start is null then raise exception 'time changed: reload the page and confirm again'; end if;
    if b.starts_at <> seen_start then raise exception 'time changed: the client moved this visit'; end if;
    if b.starts_at < now() then raise exception 'visit time: the time has passed'; end if;
    -- The request closes an hour before the visit (both sides are told so): a confirm after that is too late.
    if b.starts_at <= now() + interval '1 hour' then raise exception 'too late to confirm: the request closed an hour before the visit'; end if;
  end if;
  update public.bookings set status = new_status, done_at = case when new_status = 'done' then now() else done_at end,
    -- an office's open proposal of another technician ends once the visit is under way (it can no longer be accepted)
    swap_proposed_pro = case when new_status in ('on_the_way', 'in_progress', 'done', 'cancelled') then null else swap_proposed_pro end
   where id = b_id;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'status', jsonb_build_object('status', new_status));
  if new_status = 'done' and b.service_id is not null and b.pro_id is not null then
    perform set_config('nf.trusted', '1', true);
    insert into public.pro_services (pro_id, service_id, jobs_count) values (b.pro_id, b.service_id, 1)
      on conflict (pro_id, service_id) do update set jobs_count = public.pro_services.jobs_count + 1;
    perform set_config('nf.trusted', '', true);
  end if;
  -- Who acted, as the other side should read it: the pro by name, an office by the company name.
  who := case when client_acts then public.public_name(b.client_id)
              when b.pro_id is not null and auth.uid() = b.pro_id then public.public_name(b.pro_id)
              else coalesce((select name from public.companies where id = b.company_id), public.public_name(auth.uid())) end;
  if new_status = 'confirmed' then
    perform public.notify(b.client_id, case when b.starts_at is null then format('%s confirmed your visit.', who)
      else format('%s confirmed your visit for %s.', who, public.pacific_stamp(b.starts_at)) end, '/orders/' || b_id);
  end if;
  if new_status = 'cancelled' then
    if client_acts then
      txt := case when b.starts_at is null then format('%s cancelled the request.', who)
                  else format('%s cancelled the visit for %s.', who, public.pacific_stamp(b.starts_at)) end;
      if b.pro_id is not null then perform public.notify(b.pro_id, txt, '/orders/' || b_id); end if;
      if b.company_id is not null then
        perform public.notify(m.profile_id, txt, '/business') from public.company_members m
          where m.company_id = b.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from b.pro_id;
      end if;
    else
      perform public.notify(b.client_id, case when b.starts_at is null then format('%s cancelled your request. You can pick another pro.', who)
        else format('%s cancelled your visit for %s. You can pick another pro.', who, public.pacific_stamp(b.starts_at)) end, '/orders/' || b_id);
    end if;
  end if;
  if new_status = 'on_the_way' then perform public.notify(b.client_id, 'Your pro is on the way.', '/orders/' || b_id); end if;
  if new_status = 'done' and b.pro_id is null then perform public.notify(b.client_id, 'The job is marked done. Please confirm.', '/orders/' || b_id); end if;
end;
$$;
revoke execute on function public.set_booking_status(uuid, text, timestamptz) from public, anon;
grant execute on function public.set_booking_status(uuid, text, timestamptz) to authenticated, service_role;

-- The client's move and time pick follow the same time rule as a new request (2).
create or replace function public.reschedule_booking(b_id uuid, starts timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; why text;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or b.client_id is distinct from auth.uid() then raise exception 'not your job'; end if;
  if b.status not in ('requested', 'confirmed') or b.pro_id is null then raise exception 'this visit cannot be moved now'; end if;
  if starts = b.starts_at then return; end if;
  why := public.visit_time_problem(b.pro_id, starts);
  if why is not null then raise exception 'visit time: %', why; end if;
  if not public.pro_works_licensed(b.pro_id) and public.booking_job_needs_license(b.pro_id, b) then
    raise exception 'license needed: this pro has no valid CSLB license for this job now';
  end if;
  update public.bookings set starts_at = starts, status = 'requested' where id = b_id;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'rescheduled', jsonb_build_object('from', b.starts_at, 'to', starts));
  perform public.notify(b.pro_id, 'The client moved the visit to another time. Please confirm the new time.', '/orders/' || b_id);
end;
$$;

create or replace function public.set_booking_time(b_id uuid, starts timestamptz, addr text) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; why text;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or b.client_id is distinct from auth.uid() then raise exception 'not your job'; end if;
  if b.status <> 'needs_time' then raise exception 'time already set'; end if;
  if char_length(coalesce(trim(addr), '')) < 5 then raise exception 'enter the job address'; end if;
  if b.pro_id is not null then
    why := public.visit_time_problem(b.pro_id, starts);
    if why is not null then raise exception 'visit time: %', why; end if;
  elsif starts is null or starts < now() + interval '1 hour' then
    raise exception 'visit time: pick a time in the future';
  end if;
  -- The license may have lapsed since the quote was accepted (or the technician left the company).
  if b.pro_id is not null and not public.pro_works_licensed(b.pro_id) and public.booking_job_needs_license(b.pro_id, b) then
    raise exception 'license needed: this pro has no valid CSLB license for this job now';
  end if;
  update public.bookings set starts_at = starts, address = trim(addr), status = 'requested' where id = b_id;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'time_set', jsonb_build_object('starts_at', starts));
  perform public.notify(b.pro_id, 'The client picked a time. Please confirm the visit.', '/orders/' || b_id);
end;
$$;

-- 7. ----------------------------------------------------------------------------------------------------------------
-- A time the pro blocked in their own calendar (the imported busy times) during a two-hour visit from t.
create or replace function public.pro_busy_at(p_pro uuid, t timestamptz) returns boolean
language sql stable security definer set search_path = public as $$
  select t is not null and exists (select 1 from public.pro_busy x where x.pro_id = p_pro
    and tstzrange(x.starts_at, x.ends_at) && public.visit_range(t));
$$;
revoke execute on function public.pro_busy_at(uuid, timestamptz) from public, anon, authenticated;

-- The client's answer to another technician (as in 0069), and not once the visit is under way or to a technician who
-- blocked that time in their calendar (another visit at that time is refused by the overlap rule, 1). The page sends
-- the technician it showed: if the office proposed someone else since, the answer (a yes or a no) does not go to that
-- other person, and an answer that names nobody (a page from before this rule) counts as one for someone else.
-- The checks go from the job to the proposal, so an old page hears why ("under way" before "no proposal": the
-- proposal itself ends when the technician sets off). After a yes the new technician opens the job from the note,
-- and the technician taken off hears it.
drop function if exists public.answer_swap(uuid, boolean);
create or replace function public.answer_swap(b_id uuid, accept boolean, shown_pro uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; co text;
begin
  -- A yes holds the row of the technician it names first (for share) and then the visit's, in the order
  -- company_remove_member takes them (the technician's row, then their visits and the proposals of them): a yes at the
  -- moment that technician leaves waits for the removal and hears that the proposal ended, and neither waits for what
  -- the other holds (in the other order the database cancelled one of the two as a deadlock).
  if accept and shown_pro is not null then perform 1 from public.pros where id = shown_pro for share; end if;
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or b.client_id is distinct from auth.uid() then raise exception 'not allowed'; end if;
  if b.status in ('done', 'cancelled') then raise exception 'this job is closed'; end if;
  if b.status in ('on_the_way', 'in_progress') then raise exception 'too late to change the technician: the visit is under way'; end if;
  -- A request nobody confirmed an hour before its time is closing (booking_upkeep cancels it): no yes to a new
  -- technician then (a no only clears the proposal).
  if accept and b.status = 'requested' and b.starts_at is not null and b.starts_at <= now() + interval '1 hour' then
    raise exception 'request closed: nobody confirmed this request an hour before the visit';
  end if;
  if b.swap_proposed_pro is null then raise exception 'no proposal: the office withdrew it or chose another way'; end if;
  if shown_pro is distinct from b.swap_proposed_pro then
    raise exception 'the proposal changed: the office proposed another technician';
  end if;
  -- Only a technician of the company that runs the job can be proposed (office_assign checks the same), and not one
  -- suspended since the proposal (the row is held since the start: it is the one the answer named).
  if accept and (b.company_id is null or not exists (select 1 from public.pros p where p.id = b.swap_proposed_pro and p.company_id = b.company_id)) then
    raise exception 'not allowed';
  end if;
  if accept and exists (select 1 from public.pros p where p.id = b.swap_proposed_pro and p.status = 'suspended') then
    raise exception 'technician unavailable: the proposed technician cannot take jobs now';
  end if;
  if accept and public.pro_busy_at(b.swap_proposed_pro, b.starts_at) then
    raise exception 'technician busy: the proposed technician has that time blocked in their calendar';
  end if;
  if accept then
    update public.bookings set pro_id = b.swap_proposed_pro, swap_proposed_pro = null where id = b_id;
    perform public.notify(b.swap_proposed_pro, 'A client accepted you for a job.', '/orders/' || b_id);
    -- The technician taken off the visit hears it too, as when the office changes the technician itself (the job only
    -- left their list, and they might still drive there).
    if b.pro_id is not null then
      select coalesce(name, 'The office') into co from public.companies where id = b.company_id;
      perform public.notify(b.pro_id, case when b.starts_at is null then format('%s gave one of your jobs to another technician.', co)
        else format('%s gave your visit for %s to another technician.', co, public.pacific_stamp(b.starts_at)) end, '/pro');
    end if;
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
revoke execute on function public.answer_swap(uuid, boolean, uuid) from public, anon;
grant execute on function public.answer_swap(uuid, boolean, uuid) to authenticated, service_role;

-- The office assigns, changes or proposes a technician (as in 0069), with these rules added:
-- * not once the visit is under way, not a technician who blocked that time in their calendar or was suspended, and
--   no proposal for a request that is closing (nobody confirmed it an hour before the visit);
-- * keeping the time the client asked for confirms their request (also for a visit waiting for a technician), so only
--   the time the office saw (seen_start: the client may have moved the visit since the page opened; a page that sends
--   none saw no time, as a page from before this rule) and a request only until it closed an hour before the visit;
-- * the same technician again only with a new arrival time (the office agreed one with the client): the time changes,
--   the technician stays, and both hear the new time;
-- * the client and the technician hear the arrival time, and the order opens from the note (it said only "assigned");
-- * a proposal to the client opens their order, where they answer it;
-- * a page that is out of date changes nothing: the technician it showed (seen_pro) and the time it showed must still
--   be the visit's own (another office user may have assigned the visit meanwhile, or the client picked a time while
--   the page showed none), whenever the visit keeps its time: a proposal, or a change of technician only.
drop function if exists public.office_assign(uuid, uuid, timestamptz);
drop function if exists public.office_assign(uuid, uuid, timestamptz, timestamptz);
create or replace function public.office_assign(b_id uuid, new_pro uuid, new_start timestamptz, seen_start timestamptz default null,
  seen_pro text default null) returns text
language plpgsql security definer set search_path = public as $$
declare b public.bookings; tech_name text; old_name text; co text; waits boolean; same boolean; t timestamptz;
begin
  -- The technician's row is held first (for share), then the visit's, in the order company_remove_member takes them
  -- (the technician's row, then their visits): taking them off the team at this moment waits for this and then gives
  -- the job back to the office, or this waits for the removal and is refused. In the other order each could hold what
  -- the other needs, and the database cancelled one of the two as a deadlock.
  perform 1 from public.pros where id = new_pro for share;
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or b.company_id is null or not public.is_company_staff(b.company_id) then
    raise exception 'not allowed';
  end if;
  if b.status in ('done', 'cancelled') then raise exception 'this job is closed'; end if;
  -- The technician on the way or at work stays: a change then put the job back to "confirmed" in the middle of the visit.
  if b.status in ('on_the_way', 'in_progress') then raise exception 'too late to change the technician: the visit is under way'; end if;
  -- The technician the page showed (seen_pro: '' for none; a page from before this rule sends nothing): another office
  -- user, or the client's yes to a proposal, may have changed it since, and a save from the old page would undo that
  -- unseen (two managers assigning the same waiting visit: the second one replaced the first one's technician).
  if seen_pro is not null and coalesce(b.pro_id::text, '') <> seen_pro then
    raise exception '%', case when b.pro_id is null then 'technician changed: no technician is on this visit now'
      else 'technician changed: another technician is on this visit now' end;
  end if;
  -- (Their row is held since the start, so they stay on the team until the job is given.)
  if not exists (select 1 from public.pros p where p.id = new_pro and p.company_id = b.company_id) then
    raise exception 'technician is not on this company team';
  end if;
  select display_name into tech_name from public.pros where id = new_pro;
  if exists (select 1 from public.pros p where p.id = new_pro and p.status = 'suspended') then
    raise exception 'technician unavailable: % cannot take jobs now', tech_name;
  end if;
  select display_name into old_name from public.pros where id = b.pro_id;
  select coalesce(name, 'The office') into co from public.companies where id = b.company_id;
  same := b.pro_id is not null and new_pro = b.pro_id;

  if b.pro_id is not null and b.chosen_by = 'client' then
    if same then raise exception 'same technician: pick another technician'; end if;
    -- The proposal keeps the client's time, so only the time the office saw (the client may have moved the visit, or
    -- picked one while the page showed none: a job from a quote waits for its time).
    if b.starts_at is distinct from seen_start then
      raise exception '%', case when seen_start is null or b.starts_at is null then 'time changed: the visit time changed meanwhile'
        else 'time changed: the client moved this visit' end;
    end if;
    -- The proposal keeps the client's time: a request nobody confirmed an hour before it is closing.
    if b.status = 'requested' and b.starts_at is not null and b.starts_at <= now() + interval '1 hour' then
      raise exception 'request closed: nobody confirmed this request an hour before the visit';
    end if;
    -- The client keeps their time, so the proposed technician must be free then (else the client's yes would fail).
    if public.pro_busy_at(new_pro, b.starts_at) then raise exception 'technician busy: % has that time blocked in their calendar', tech_name; end if;
    if b.starts_at is not null and exists (select 1 from public.bookings o where o.pro_id = new_pro and o.id <> b_id
         and o.status not in ('cancelled', 'done') and o.starts_at is not null and public.visit_range(o.starts_at) && public.visit_range(b.starts_at)) then
      raise exception 'bookings_no_overlap: % already has a visit at that time', tech_name;
    end if;
    update public.bookings set swap_proposed_pro = new_pro where id = b_id;
    insert into public.booking_events (booking_id, actor_id, type, payload)
      values (b_id, auth.uid(), 'swap_proposed', jsonb_build_object('from', b.pro_id, 'to', new_pro));
    -- The note opens the order, where the client answers (and so it also goes by email: notes that open /account do not).
    perform public.notify(b.client_id, format('%s asks to change your technician to %s. Your approval is needed.', co, tech_name), '/orders/' || b_id);
    return 'proposed';
  end if;

  -- A job from an accepted quote whose client has not given the time and address yet (the technician left before
  -- that) waits for them again, so the client can still pick them (and the time stays empty until then);
  -- otherwise the visit is confirmed, and a confirmed visit needs its arrival time, in the future.
  waits := b.quote_id is not null and coalesce(trim(b.address), '') = '';
  if same and (waits or new_start is null or new_start = b.starts_at) then
    raise exception 'same technician: pick another technician or a new arrival time';
  end if;
  if not waits then
    if coalesce(new_start, b.starts_at) is null then raise exception 'arrival time: pick the arrival time'; end if;
    if coalesce(new_start, b.starts_at) < now() then raise exception 'visit time: pick a time in the future'; end if;
    -- Keeping the time the client asked for confirms their request (an office-chosen visit the client moved waits as
    -- "requested", like any other; a visit waits for a technician as "assigning", also after its technician left the
    -- company): only the time the office saw, and a request only before it closed.
    if b.status in ('requested', 'assigning') and b.starts_at is not null and (new_start is null or new_start = b.starts_at) then
      if seen_start is distinct from b.starts_at then raise exception 'time changed: the client moved this visit'; end if;
      if b.status = 'requested' and b.starts_at <= now() + interval '1 hour' then
        raise exception 'too late to confirm: the request closed an hour before the visit';
      end if;
    end if;
    -- Any other visit keeps its time too only as the page showed it (another office user may have set a new one, or
    -- the client picked one while the page showed none).
    if b.starts_at is not null and (new_start is null or new_start = b.starts_at) and seen_start is distinct from b.starts_at then
      raise exception 'time changed: the visit time changed meanwhile';
    end if;
    if public.pro_busy_at(new_pro, coalesce(new_start, b.starts_at)) then
      raise exception 'technician busy: % has that time blocked in their calendar', tech_name;
    end if;
  end if;
  t := case when waits then null else coalesce(new_start, b.starts_at) end;
  update public.bookings
     set pro_id = new_pro, starts_at = t,
         status = case when waits then 'needs_time' else 'confirmed' end,
         chosen_by = 'office', swap_proposed_pro = null
   where id = b_id;
  if same then
    insert into public.booking_events (booking_id, actor_id, type, payload)
      values (b_id, auth.uid(), 'office_time', jsonb_build_object('from', b.starts_at, 'to', t));
    perform public.notify(b.client_id, format('%s set a new arrival time for your visit: %s.', co, public.pacific_stamp(t)), '/orders/' || b_id);
    perform public.notify(new_pro, format('%s set a new arrival time for your visit: %s.', co, public.pacific_stamp(t)), '/orders/' || b_id);
    return 'time_set';
  end if;
  insert into public.booking_events (booking_id, actor_id, type, payload)
    values (b_id, auth.uid(), case when b.pro_id is null then 'assigned' else 'reassigned' end,
            jsonb_build_object('from', b.pro_id, 'to', new_pro));
  perform public.notify(b.client_id,
    case when b.pro_id is null and t is null then format('%s assigned %s to your visit.', co, tech_name)
         when b.pro_id is null then format('%s assigned %s to your visit for %s.', co, tech_name, public.pacific_stamp(t))
         when t is null then format('%s changed your technician: %s → %s.', co, old_name, tech_name)
         else format('%s changed your technician: %s → %s. The visit: %s.', co, old_name, tech_name, public.pacific_stamp(t)) end,
    '/orders/' || b_id);
  perform public.notify(new_pro, case when t is null then 'You have a new job assigned.'
    else format('You have a new job assigned for %s.', public.pacific_stamp(t)) end, '/orders/' || b_id);
  -- The technician taken off the visit hears it too (the job only left their list).
  if b.pro_id is not null then
    perform public.notify(b.pro_id, case when b.starts_at is null then format('%s gave one of your jobs to another technician.', co)
      else format('%s gave your visit for %s to another technician.', co, public.pacific_stamp(b.starts_at)) end, '/pro');
  end if;
  return case when b.pro_id is null then 'assigned' else 'reassigned' end;
end;
$$;
revoke execute on function public.office_assign(uuid, uuid, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.office_assign(uuid, uuid, timestamptz, timestamptz, text) to authenticated, service_role;

-- A technician leaves the company (as in 0069): their open visits go back to the office, except a request nobody
-- confirmed an hour before its time. That one closes now, as booking_upkeep closes it within 15 minutes: back with the
-- office as a visit waiting for a technician, it could still be confirmed at its old time.
create or replace function public.company_remove_member(cid uuid, member uuid) returns void
language plpgsql security definer set search_path = public as $$
declare my_role text; their_role text; cname text; who text; r record;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select role into their_role from public.company_members where company_id = cid and profile_id = member;
  if their_role is null then return; end if;
  if their_role = 'owner' then raise exception 'The owner cannot leave or be removed.'; end if;
  if member <> auth.uid() then
    select role into my_role from public.company_members where company_id = cid and profile_id = auth.uid();
    if my_role is null or my_role = 'technician' or (my_role = 'manager' and their_role <> 'technician') then
      raise exception 'not allowed';
    end if;
  end if;
  select name into cname from public.companies where id = cid;
  select coalesce(p.display_name, nullif(pr.full_name, ''), 'A team member') into who
    from public.profiles pr left join public.pros p on p.id = pr.id where pr.id = member;

  delete from public.company_members where company_id = cid and profile_id = member;
  update public.pros set company_id = null where id = member and company_id = cid;

  -- Their open visits and the proposals of them are locked after their row (office_assign and answer_swap take the
  -- technician's row before the visit too, so one waits for the other), all in one go and in a fixed order: two people
  -- leaving at once never each hold a visit the other needs. A job the client cancels at this moment stays cancelled.
  perform 1 from public.bookings where company_id = cid
     and ((pro_id = member and status in ('assigning', 'needs_time', 'requested', 'confirmed')) or swap_proposed_pro = member)
   order by id for update;
  for r in select id, client_id, status, starts_at from public.bookings
           where company_id = cid and pro_id = member and status in ('assigning', 'needs_time', 'requested', 'confirmed') for update loop
    if r.status = 'requested' and r.starts_at is not null and r.starts_at <= now() + interval '1 hour' then
      update public.bookings set status = 'cancelled', swap_proposed_pro = null where id = r.id;
      insert into public.booking_events (booking_id, actor_id, type, payload) values (r.id, null, 'expired', jsonb_build_object('starts_at', r.starts_at));
      perform public.notify(r.client_id, format('%s did not confirm the visit for %s in time, so the request was closed. You can pick another time or another pro.',
        coalesce(public.public_name(member), 'The pro'), public.pacific_stamp(r.starts_at)), '/orders/' || r.id);
      continue;
    end if;
    update public.bookings set pro_id = null, status = 'assigning', chosen_by = 'office', swap_proposed_pro = null where id = r.id;
    insert into public.booking_events (booking_id, actor_id, type, payload)
      values (r.id, auth.uid(), 'tech_left', jsonb_build_object('from', member));
    perform public.notify(r.client_id, format('Your technician is no longer with %s. The office will assign another one and confirm the time with you. You can also cancel the visit.', cname), '/orders/' || r.id);
  end loop;
  update public.bookings set swap_proposed_pro = null where company_id = cid and swap_proposed_pro = member;

  if member = auth.uid() then
    perform public.notify(m.profile_id, format('%s left the %s team. Their open visits are back in Open jobs to reassign.', who, cname), '/business#jobs')
      from public.company_members m where m.company_id = cid and m.role in ('owner', 'manager');
  else
    perform public.notify(member, format('You are no longer on the %s team. Company jobs and office chats are closed to you. Your profile, reviews and job count stay yours.', cname), '/account');
  end if;
end;
$$;

-- 8. ----------------------------------------------------------------------------------------------------------------
alter table public.bookings add column if not exists submit_key uuid;
create unique index if not exists bookings_submit_key on public.bookings (client_id, submit_key) where submit_key is not null;

-- 9. ----------------------------------------------------------------------------------------------------------------
create or replace function public.booking_upkeep() returns integer
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; since timestamptz;
begin
  perform public.auto_confirm_done();
  -- Not confirmed an hour before its time: the request closes, both sides hear it and the time is free again.
  for r in select b.id, b.client_id, b.pro_id, b.starts_at from public.bookings b
            where b.status = 'requested' and b.starts_at is not null and b.starts_at <= now() + interval '1 hour'
            for update skip locked loop
    update public.bookings set status = 'cancelled', swap_proposed_pro = null where id = r.id;
    insert into public.booking_events (booking_id, actor_id, type, payload) values (r.id, null, 'expired', jsonb_build_object('starts_at', r.starts_at));
    perform public.notify(r.client_id, format('%s did not confirm the visit for %s in time, so the request was closed. You can pick another time or another pro.',
      coalesce(public.public_name(r.pro_id), 'The pro'), public.pacific_stamp(r.starts_at)), '/orders/' || r.id);
    if r.pro_id is not null then
      perform public.notify(r.pro_id, format('The request from %s for %s closed: it was not confirmed in time.',
        public.public_name(r.client_id), public.pacific_stamp(r.starts_at)), '/orders/' || r.id);
    end if;
    n := n + 1;
  end loop;
  -- One reminder to the pro when a request (or its new time) has waited 3 hours. The rows are locked: a confirm at this
  -- moment gets no reminder, and two runs at once send one.
  for r in select b.id, b.client_id, b.pro_id, b.starts_at, b.created_at from public.bookings b
            where b.status = 'requested' and b.pro_id is not null and b.starts_at > now() + interval '1 hour'
            for update of b skip locked loop
    since := coalesce((select max(e.created_at) from public.booking_events e where e.booking_id = r.id and e.type in ('created', 'rescheduled', 'time_set')), r.created_at);
    if since < now() - interval '3 hours'
       and not exists (select 1 from public.booking_events e where e.booking_id = r.id and e.type = 'reminded' and e.created_at >= since) then
      insert into public.booking_events (booking_id, actor_id, type) values (r.id, null, 'reminded');
      perform public.notify(r.pro_id, format('Reminder: %s is waiting for your answer about the visit on %s.',
        public.public_name(r.client_id), public.pacific_stamp(r.starts_at)), '/orders/' || r.id);
    end if;
  end loop;
  return n;
end;
$$;
revoke execute on function public.booking_upkeep() from public, anon, authenticated;

do $$ begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'booking-upkeep';
  perform cron.schedule('booking-upkeep', '*/15 * * * *', 'select public.booking_upkeep()');
exception when others then raise notice 'pg_cron is not available here: run public.booking_upkeep() by hand';
end $$;
