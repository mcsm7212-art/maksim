-- 0094: safety and order where people talk to each other (Part 12, package 2).
--
--  1. Rude words, phone numbers, emails and street addresses do not get into texts that others read.
--  2. Every post, comment, question, answer, Lounge post, Lounge reply and client's project can be reported.
--  3. The site's owner removes a record with a reason; its author sees why, may ask once to look again, and the record
--     can come back whole (nothing is erased).
--  4. One block works everywhere: chats, comments, likes, answers, the Lounge, friend requests, projects, new job
--     requests and neighbors.
--  5. Smaller rights: who liked what is nobody's business, a post is not rewritten behind the page's back, "online" lasts
--     12 hours at most.

-- 1. Open texts -----------------------------------------------------------------------------------------------------

-- The patterns are kept letter for letter as in lib/clean-words.ts and lib/open-text.ts (scripts/check-open-text.mts
-- compares them and the answers of both sides).
create or replace function public.bad_text_plain(s text) returns boolean
language sql immutable as $$
  select t ~ $r$(fuck|shit(?!a)|bitch|cunt(?!h)|asshole|whore|nigg(?!l)|fagg|porn|pussy|motherf|mierda|chingad|pendej|cabron|maricon|пизд|шлюх|дерьм|говн|залуп|пидор|пидар|гандон|pizd|blyad|blyat|pidor|zalup)$r$
      or t ~ $r$(^|[^a-zа-я])(cock|cocks|sex(?![ -]bolt)|sexy|anal|cum|tits|boobs?|penis|vagina|rape|slut|bastard(?![ -](file|cut|rasp|saw|thread))|retard|nude|ass|puta|puto|culo|verga|joto|pinche|жоп[аыуе]|сук[аи]|мудак|мраз[ьи]|еба[лт]|ебл[аио]|zhop[ae]|suka)($|[^a-zа-я])$r$
      or t ~ $r$(^|[^a-zа-я])(ебан|заеб|уеб|выеб|отъеб|выбляд|бля([дт]|$|[^а-я])|(на|по|ни|до|о|а|за|от)?ху[йяеию])$r$
    -- valves are called so: ball cock, sill cock, stopcock
    from (select regexp_replace(s, $r$(ball|sill|stop|pet|bib|gas|curb|corporation|drain|hose|air|water|shut-?off|cut-?off)[ -]?cocks?$r$, ' ', 'g') as t) x
$$;

create or replace function public.bad_text(t text) returns boolean
language plpgsql immutable as $$
declare v text;
  -- a plain number is not letters in disguise ("455 dollars"); then sh1t and accents are read as letters
  s text := translate(translate(regexp_replace(lower(coalesce(t, '')), $r$(^|[^a-z0-9@$!|*])[0-9][0-9.,]*(?![a-z0-9@$!|*])$r$, ' ', 'g'), '0134@$5!|', 'oieaassii'), 'ёáéíóúüñ', 'еaeiouun');
begin
  -- a "*" may stand for any vowel (f*ck, sh*t, b*tch): try each
  foreach v in array array['u', 'i', 'a', 'o', 'e'] loop
    if public.bad_text_plain(replace(s, '*', v)) then return true; end if;
  end loop;
  return false;
end;
$$;

-- What should not stand in a text that others read: 'words', 'phone', 'email', 'address', or null when it is fine.
create or replace function public.open_text(t text) returns text
language plpgsql immutable as $$
declare s text; a text := lower(regexp_replace(regexp_replace(coalesce(t, ''), $r$[\u00a0\u2000-\u200a\u202f\u205f\u3000]$r$, ' ', 'g'), $r$[\u00ad\u200b-\u200f\u2060\ufeff]$r$, '', 'g'));
begin
  if btrim(a) = '' then return null; end if;
  if public.bad_text(a) then return 'words'; end if;
  -- numbers of things and roads are taken out first: "serial 2319456789", "Hwy 92"
  s := regexp_replace(a, $r$(^|[^a-zа-я])((serial|serie|model|modelo|part|parts|pieza|sku|upc|s/n|p/n|permit|permiso|license|licence|licencia|lic|cslb|модел[ьи]|серийн[а-я]*|артикул|детал[ьи]|лицензи[яи])([\s.:]{0,3}(numbers?|num|no|n|número|numero|номер))?[\s.:#№]{0,4}[0-9a-z-]*[0-9][0-9a-z-]*|(hwy|highway|route|exit|interstate)[\s-]{0,2}[0-9]{1,3}(?![0-9]))$r$, ' ', 'g');
  if s ~ $r$(^|[^0-9a-z#$])([+]?1[\s.()/–—-]{0,3})?[(]?(?!8(00|33|44|55|66|77|88))[2-9]\d\d[\s.()/–—-]{0,3}[2-9]\d\d[\s.()/–—-]{0,3}\d\d[\s.()/–—-]{0,3}\d\d(?![0-9])$r$
    or s ~ $r$[+]\s?(?!1[\s.()/–—-]{0,3}8(00|33|44|55|66|77|88))\d([\s().–—-]{0,2}\d){8,14}$r$
    or s ~ $r$(^|[^a-zа-я])(call|text|txt|phone|tel|cell|mobile|whatsapp|llama|llame|llámame|llamame|teléfono|telefono|celular|звони|звоните|позвони|позвоните|тел|телефон)[^0-9\n]{0,15}[2-9]\d\d[\s.–—-]\d{4}(?![0-9])$r$
    or s ~ $r$wa[.]me/[0-9]$r$ then return 'phone'; end if;
  if a ~ $r$[a-z0-9._%+-]+@[a-z0-9-]+([.][a-z0-9-]+)*[.][a-z]{2,}$r$ then return 'email'; end if;
  if s ~ $r$(^|[^0-9a-z$#.,])\d{2,5}([\s-]+[0-9/]{1,4}|[a-z])?\s+(((?!(a|an|the|on|in|at|to|by|of|off|or|and|for|from|with|near|my|our|your|his|her|their|this|that|these|those|each|every|either|both|no|any|some|all|same|other|another|half|is|are|was|were|has|had|have|it|its|so|if|but|not|out|up|down|over|under|around|along|across|through|then|than|per|about|between|exit|corner|am|pm|years?|yrs?|months?|weeks?|days?|hours?|hrs?|minutes?|mins?|seconds?|secs?|miles?|mi|feet|foot|ft|inch|inches|yards?|yds?|meters?|sq|square|amps?|volts?|watts?|kw|kwh|hp|rpm|cfm|gpm|gallons?|gal|psi|gauge|ga|btu|degrees?|percent|dollars?|bucks|cash|cars?|wheels?|story|stories|bedrooms?|bathrooms?|baths?|units?|homes?|houses?|people|pros?|jobs?|times?|pieces?|pcs|packs?|lbs?|pounds?|tons?|models?|motors?|doors?|garage|panels?|breakers?|circuits?|outlets?|switch|switches|lights?|pipes?|copper|wires?|pumps?|tanks?|heaters?|valves?|screws?|bolts?|nails?|tiles?|sheets?|belts?|openers?)([^a-z]|$))[a-z][a-z'’.]*|\d{1,3}(st|nd|rd|th))\s+){1,4}(street(?!\s+(trees?|lights?|lamps?|parking|level|signs?|side|sweeping|cleaning|elbows?|ells?|tees?|fittings?|90s?|45s?))|st|avenue|ave|boulevard|blvd|rd|ln|parkway|pkwy|hwy|cir)([^a-z0-9]|$)$r$
    or s ~ $r$(^|[^0-9a-z$#.,])\d{3,5}([\s-]+[0-9/]{1,4}|[a-z])?\s+(((?!(a|an|the|on|in|at|to|by|of|off|or|and|for|from|with|near|my|our|your|his|her|their|this|that|these|those|each|every|either|both|no|any|some|all|same|other|another|half|is|are|was|were|has|had|have|it|its|so|if|but|not|out|up|down|over|under|around|along|across|through|then|than|per|about|between|exit|corner|am|pm|years?|yrs?|months?|weeks?|days?|hours?|hrs?|minutes?|mins?|seconds?|secs?|miles?|mi|feet|foot|ft|inch|inches|yards?|yds?|meters?|sq|square|amps?|volts?|watts?|kw|kwh|hp|rpm|cfm|gpm|gallons?|gal|psi|gauge|ga|btu|degrees?|percent|dollars?|bucks|cash|cars?|wheels?|story|stories|bedrooms?|bathrooms?|baths?|units?|homes?|houses?|people|pros?|jobs?|times?|pieces?|pcs|packs?|lbs?|pounds?|tons?|models?|motors?|doors?|garage|panels?|breakers?|circuits?|outlets?|switch|switches|lights?|pipes?|copper|wires?|pumps?|tanks?|heaters?|valves?|screws?|bolts?|nails?|tiles?|sheets?|belts?|openers?)([^a-z]|$))[a-z][a-z'’.]*|\d{1,3}(st|nd|rd|th))\s+){1,3}(road|lane|drive|dr|court|ct|circle|terrace|way|place|pl|highway|loop|plaza|alley)(?!\s+(too|more|less|better|worse|over|under|down|back|of|belts?|shafts?|motors?|size|sockets?|bits?|wheels?|there|time|work|repairs?|trees?|lights?|signs?|parking))([^a-z0-9]|$)$r$
    or s ~ $r$(^|[^0-9a-z$#.,])\d{2,5}([\s-]+[0-9/]{1,4}|[a-z])?\s+((n|s|e|w|north|south|east|west)[.]?\s+)?(el\s+camino|alameda\s+de|broadway|embarcadero|(calle|avenida|paseo|camino)\s+[a-z]{3,})([^a-z0-9]|$)$r$
    or s ~ $r$(^|[^0-9a-z$#.,/-])[1-9][a-z]?\s+(((?!((a|an|the|on|in|at|to|by|of|off|or|and|for|from|with|near|my|our|your|his|her|their|this|that|these|those|each|every|either|both|no|any|some|all|same|other|another|half|is|are|was|were|has|had|have|it|its|so|if|but|not|out|up|down|over|under|around|along|across|through|then|than|per|about|between|exit|corner|am|pm|years?|yrs?|months?|weeks?|days?|hours?|hrs?|minutes?|mins?|seconds?|secs?|miles?|mi|feet|foot|ft|inch|inches|yards?|yds?|meters?|sq|square|amps?|volts?|watts?|kw|kwh|hp|rpm|cfm|gpm|gallons?|gal|psi|gauge|ga|btu|degrees?|percent|dollars?|bucks|cash|cars?|wheels?|story|stories|bedrooms?|bathrooms?|baths?|units?|homes?|houses?|people|pros?|jobs?|times?|pieces?|pcs|packs?|lbs?|pounds?|tons?|models?|motors?|doors?|garage|panels?|breakers?|circuits?|outlets?|switch|switches|lights?|pipes?|copper|wires?|pumps?|tanks?|heaters?|valves?|screws?|bolts?|nails?|tiles?|sheets?|belts?|openers?)|mm|cm|v|w|st|nd|rd|th|way|lane|phase|speed|pole|prong|gang|star|hex|torx|impact|belt|chain|gear|disk|disc|hard|test)([^a-z]|$))([a-z][a-z'’.]*[a-rt-z'’.]|[a-z])|\d{1,3}(st|nd|rd|th))\s+){1,2}(street(?!\s+(trees?|lights?|lamps?|parking|power|level|signs?|side|sweeping|cleaning|elbows?|ells?|tees?|fittings?|90s?|45s?))|st|avenue|ave|boulevard|blvd|rd|ln)([^a-z0-9]|$)$r$
    or s ~ $r$(^|[^0-9a-z$#.,])\d\d([\s-]+[0-9/]{1,4}|[a-z])?\s+(((?!((a|an|the|on|in|at|to|by|of|off|or|and|for|from|with|near|my|our|your|his|her|their|this|that|these|those|each|every|either|both|no|any|some|all|same|other|another|half|is|are|was|were|has|had|have|it|its|so|if|but|not|out|up|down|over|under|around|along|across|through|then|than|per|about|between|exit|corner|am|pm|years?|yrs?|months?|weeks?|days?|hours?|hrs?|minutes?|mins?|seconds?|secs?|miles?|mi|feet|foot|ft|inch|inches|yards?|yds?|meters?|sq|square|amps?|volts?|watts?|kw|kwh|hp|rpm|cfm|gpm|gallons?|gal|psi|gauge|ga|btu|degrees?|percent|dollars?|bucks|cash|cars?|wheels?|story|stories|bedrooms?|bathrooms?|baths?|units?|homes?|houses?|people|pros?|jobs?|times?|pieces?|pcs|packs?|lbs?|pounds?|tons?|models?|motors?|doors?|garage|panels?|breakers?|circuits?|outlets?|switch|switches|lights?|pipes?|copper|wires?|pumps?|tanks?|heaters?|valves?|screws?|bolts?|nails?|tiles?|sheets?|belts?|openers?)|mm|cm|v|w|st|nd|rd|th|way|lane|phase|speed|pole|prong|gang|star|hex|torx|impact|belt|chain|gear|disk|disc|hard|test)([^a-z]|$))([a-z][a-z'’.]*[a-rt-z'’.]|[a-z])|\d{1,3}(st|nd|rd|th))\s+){1,2}(road|lane|drive|dr|court|ct|circle|terrace)(?!\s+(too|more|less|better|worse|over|under|down|back|of|belts?|shafts?|motors?|size|sockets?|bits?|wheels?|there|time|work|repairs?|trees?|lights?|signs?|parking|trips?|tests?))([^a-z0-9]|$)$r$ then return 'address'; end if;
  return null;
end;
$$;

-- The columns to look at come with the trigger. An old text is not looked at again until it is changed.
create or replace function public.open_text_guard() returns trigger
language plpgsql set search_path = public as $$
declare c text; p text; now_ jsonb := to_jsonb(new); was jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) end;
begin
  foreach c in array tg_argv loop
    if now_ ->> c is not null and (was is null or was ->> c is distinct from now_ ->> c) then
      p := public.open_text(now_ ->> c);
      if p is not null then raise exception 'open text: %', p; end if;
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function public.open_text_guard() from public, anon, authenticated;

create trigger b_open_text before insert or update of body on public.posts for each row execute function public.open_text_guard('body');
create trigger b_open_text before insert or update of body on public.post_comments for each row execute function public.open_text_guard('body');
create trigger b_open_text before insert or update of title, body, city on public.questions for each row execute function public.open_text_guard('title', 'body', 'city');
create trigger b_open_text before insert or update of body on public.answers for each row execute function public.open_text_guard('body');
create trigger b_open_text before insert or update of body, city on public.lounge_posts for each row execute function public.open_text_guard('body', 'city');
create trigger b_open_text before insert or update of body on public.lounge_replies for each row execute function public.open_text_guard('body');
create trigger b_open_text before insert or update of body on public.client_projects for each row execute function public.open_text_guard('body');
-- (by its name it runs after neighbor_settings_street, 0093: the street is looked at once its house number is cut off)
create trigger o_open_text before insert or update of about, street, city on public.neighbor_settings for each row execute function public.open_text_guard('about', 'street', 'city');
create trigger b_open_text before insert or update of note on public.pro_recommendations for each row execute function public.open_text_guard('note');

-- 2. Removed records are hidden, not erased --------------------------------------------------------------------------

alter table public.posts add column if not exists hidden_at timestamptz;
alter table public.post_comments add column if not exists hidden_at timestamptz;
alter table public.questions add column if not exists hidden_at timestamptz;
alter table public.answers add column if not exists hidden_at timestamptz;
alter table public.lounge_posts add column if not exists hidden_at timestamptz;
alter table public.lounge_replies add column if not exists hidden_at timestamptz;
alter table public.client_projects add column if not exists hidden_at timestamptz;

-- one answer per pro, not counting a removed one: the pro may write a better one
alter table public.answers drop constraint if exists answers_question_id_pro_id_key;
create unique index if not exists answers_one_per_pro on public.answers (question_id, pro_id) where hidden_at is null;

-- "I blocked this person": what they write is not shown to me (their comments under my own posts are: I may delete or
-- report them there).
create or replace function public.i_blocked(other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (select 1 from public.user_blocks where user_id = auth.uid() and blocked_id = other);
$$;
revoke all on function public.i_blocked(uuid) from public;
grant execute on function public.i_blocked(uuid) to anon, authenticated;

-- Who reads what: as before, without what was removed and without the people I blocked. A record under another record is
-- read only when that other one is.
drop policy if exists posts_read on public.posts;
create policy posts_read on public.posts for select using (hidden_at is null and (pro_id = auth.uid() or public.is_admin()
  or (((audience = 'public' and exists (select 1 from public.pros p where p.id = posts.pro_id and p.status = 'verified'))
    -- both are checked pros: one the owner of the site stopped neither reads the friends' posts nor is read there
    or (audience = 'friends' and (select public.is_verified_pro(auth.uid())) and public.is_friend(pro_id) and public.is_verified_pro(pro_id))) and not public.i_blocked(pro_id))));
drop policy if exists post_comments_read on public.post_comments;
create policy post_comments_read on public.post_comments for select using (hidden_at is null and exists (
  select 1 from public.posts p where p.id = post_comments.post_id and (p.pro_id = auth.uid() or public.is_admin() or not public.i_blocked(post_comments.user_id))));
drop policy if exists questions_read on public.questions;
create policy questions_read on public.questions for select using (hidden_at is null and (public.is_admin() or not public.i_blocked(user_id)));
drop policy if exists answers_read on public.answers;
create policy answers_read on public.answers for select using (hidden_at is null and exists (
  select 1 from public.questions q where q.id = answers.question_id and (q.user_id = auth.uid() or public.is_admin() or not public.i_blocked(answers.pro_id))));
drop policy if exists lounge_posts_read on public.lounge_posts;
create policy lounge_posts_read on public.lounge_posts for select using (hidden_at is null and (public.is_admin()
  or (public.is_verified_pro(auth.uid()) and not public.i_blocked(pro_id))));
drop policy if exists lounge_replies_read on public.lounge_replies;
create policy lounge_replies_read on public.lounge_replies for select using (hidden_at is null and exists (
  select 1 from public.lounge_posts p where p.id = lounge_replies.post_id and (p.pro_id = auth.uid() or public.is_admin() or not public.i_blocked(lounge_replies.pro_id))));
drop policy if exists client_projects_read on public.client_projects;
create policy client_projects_read on public.client_projects for select using (hidden_at is null and (client_id = auth.uid() or pro_id = auth.uid() or public.is_admin()
  or (status = 'confirmed' and not public.i_blocked(client_id) and exists (select 1 from public.pros p where p.id = client_projects.pro_id and p.status in ('verified', 'pending')))));

-- Writing under a record: only under one the person may read.
drop policy if exists posts_insert on public.posts;
create policy posts_insert on public.posts for insert with check (pro_id = auth.uid() and hidden_at is null);
drop policy if exists post_comments_insert on public.post_comments;
create policy post_comments_insert on public.post_comments for insert with check (user_id = auth.uid() and hidden_at is null
  and exists (select 1 from public.posts p where p.id = post_comments.post_id));
drop policy if exists questions_insert on public.questions;
create policy questions_insert on public.questions for insert with check (user_id = auth.uid() and best_answer_id is null and hidden_at is null);
drop policy if exists answers_insert on public.answers;
create policy answers_insert on public.answers for insert with check (pro_id = auth.uid() and public.is_verified_pro(auth.uid()) and hidden_at is null
  and exists (select 1 from public.questions q where q.id = answers.question_id));
drop policy if exists lounge_posts_insert on public.lounge_posts;
create policy lounge_posts_insert on public.lounge_posts for insert with check (pro_id = auth.uid() and public.is_verified_pro(auth.uid()) and hidden_at is null);
drop policy if exists lounge_replies_insert on public.lounge_replies;
create policy lounge_replies_insert on public.lounge_replies for insert with check (pro_id = auth.uid() and public.is_verified_pro(auth.uid()) and hidden_at is null
  and exists (select 1 from public.lounge_posts p where p.id = lounge_replies.post_id));
drop policy if exists client_projects_insert on public.client_projects;
create policy client_projects_insert on public.client_projects for insert with check (client_id = auth.uid() and hidden_at is null);
drop policy if exists post_likes_own on public.post_likes;
create policy post_likes_own on public.post_likes for insert with check (user_id = auth.uid() and exists (select 1 from public.posts p where p.id = post_likes.post_id));
drop policy if exists answer_votes_insert on public.answer_votes;
create policy answer_votes_insert on public.answer_votes for insert with check (user_id = auth.uid()
  and exists (select 1 from public.answers a where a.id = answer_votes.answer_id and a.pro_id <> auth.uid()));

-- What counts or marks these records does not see the removed ones.
create or replace function public.limit_pins() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.pinned and not coalesce(old.pinned, false) and (select count(*) from public.posts where pro_id = new.pro_id and pinned and hidden_at is null and id <> new.id) >= 3 then
    raise exception 'pin limit: 3 pinned posts';
  end if;
  return new;
end;
$$;

create or replace function public.mark_best(q uuid, a bigint) returns void
language plpgsql security definer set search_path = public as $$
declare pro uuid; who text;
begin
  if not exists (select 1 from public.questions where id = q and user_id = auth.uid() and hidden_at is null) then raise exception 'not your question'; end if;
  if a is not null then
    select pro_id into pro from public.answers where id = a and question_id = q and hidden_at is null;
    if pro is null then raise exception 'answer not found'; end if;
  end if;
  update public.questions set best_answer_id = a where id = q;
  if pro is not null then
    who := public.public_name(auth.uid());
    perform public.notify(pro, format('%s picked your answer as the best.', who), '/questions/' || q);
  end if;
end;
$$;

create or replace function public.client_card(uid uuid) returns table(name text, since timestamptz, jobs bigint, projects bigint, is_pro boolean)
language sql stable security definer set search_path = public as $$
  select public.public_name(uid), p.created_at,
         (select count(*) from public.bookings b where b.client_id = uid and b.status = 'done'),
         (select count(*) from public.client_projects c where c.client_id = uid and c.status = 'confirmed' and c.hidden_at is null),
         exists (select 1 from public.pros x where x.id = uid)
  from public.profiles p where p.id = uid;
$$;

create or replace function public.decide_project(pid uuid, ok boolean) returns void
language plpgsql security definer set search_path = public as $$
declare r public.client_projects;
begin
  select * into r from public.client_projects where id = pid and hidden_at is null;
  if r.id is null or r.pro_id is distinct from auth.uid() then raise exception 'not your project'; end if;
  if r.status <> 'pending' then raise exception 'already decided'; end if;
  update public.client_projects set status = case when ok then 'confirmed' else 'declined' end, decided_at = now() where id = pid;
  perform public.notify(r.client_id, case when ok then format('%s confirmed your project. It is now public.', (select display_name from public.pros where id = r.pro_id))
    else format('%s did not confirm your project.', (select display_name from public.pros where id = r.pro_id)) end, '/client/' || r.client_id);
end;
$$;

-- One record of any of the seven kinds: who wrote it, what it says, where it stands.
create or replace function public.thing(w text, i text) returns table (author uuid, body text, photos text[], link text, hidden boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if w in ('post', 'question', 'lounge', 'project') then
    if coalesce(i, '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return; end if;
  elsif w in ('comment', 'answer', 'reply') then
    -- one way to write a number: "012" would be a second report of the record 12
    if coalesce(i, '') !~ '^[1-9][0-9]{0,17}$' then return; end if;
  else return;
  end if;
  case w
    when 'post' then return query select t.pro_id, t.body, t.photos, '/feed/' || t.id, t.hidden_at is not null from public.posts t where t.id = i::uuid;
    when 'comment' then return query select t.user_id, t.body, '{}'::text[], '/feed/' || t.post_id || '#c-' || t.id, t.hidden_at is not null from public.post_comments t where t.id = i::bigint;
    when 'question' then return query select t.user_id, t.title || case when btrim(t.body) <> '' then E'\n\n' || t.body else '' end, t.photos, '/questions/' || t.id, t.hidden_at is not null from public.questions t where t.id = i::uuid;
    when 'answer' then return query select t.pro_id, t.body, '{}'::text[], '/questions/' || t.question_id || '#a-' || t.id, t.hidden_at is not null from public.answers t where t.id = i::bigint;
    when 'lounge' then return query select t.pro_id, t.body, t.photos, '/lounge?id=' || t.id || '#' || t.id, t.hidden_at is not null from public.lounge_posts t where t.id = i::uuid;
    when 'reply' then return query select t.pro_id, t.body, '{}'::text[], '/lounge?id=' || t.post_id || '#' || t.post_id, t.hidden_at is not null from public.lounge_replies t where t.id = i::bigint;
    else return query select t.client_id, t.body, t.photos, '/client/' || t.client_id, t.hidden_at is not null from public.client_projects t where t.id = i::uuid;
  end case;
end;
$$;
revoke all on function public.thing(text, text) from public, anon, authenticated;

-- A record of the Lounge has an address of its own, so a note about it opens it also under many newer ones.
create or replace function public.lounge_reply_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.notify(p.pro_id, format('%s replied in the Lounge.', new.author_name), '/lounge?id=' || p.id || '#' || p.id)
    from public.lounge_posts p where p.id = new.post_id and p.pro_id <> new.pro_id;
  return new;
end;
$$;

-- 3. Reports on every kind of record ---------------------------------------------------------------------------------

alter table public.user_reports
  add column if not exists what text not null default 'chat' constraint user_reports_what_check
    check (what in ('chat', 'post', 'comment', 'question', 'answer', 'lounge', 'reply', 'project')),
  add column if not exists thing_id text constraint user_reports_thing_id_check check (char_length(thing_id) <= 40),
  add column if not exists copy text,          -- what the record said when it was reported
  add column if not exists photos text[] not null default '{}',
  add column if not exists link text;
alter table public.user_reports add constraint user_reports_thing_check check ((what = 'chat') = (thing_id is null));
alter table public.user_reports drop constraint if exists user_reports_kind_check;
alter table public.user_reports add constraint user_reports_kind_check check (kind in ('rude', 'spam', 'scam', 'unsafe', 'private', 'other'));
-- one person reports one record once
create unique index if not exists user_reports_once on public.user_reports (reporter_id, what, thing_id) where what <> 'chat';
create index if not exists user_reports_thing on public.user_reports (what, thing_id) where what <> 'chat';

-- The database itself fills in who is reported and what the record says, and keeps the limits.
create or replace function public.report_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare t record;
begin
  new.status := 'open'; new.resolution := null;
  if new.what = 'chat' then
    new.copy := null; new.photos := '{}'; new.link := null;
    if (select count(*) from public.user_reports r where r.reporter_id = new.reporter_id and r.status = 'open' and r.what = 'chat') >= 5 then raise exception 'report limit: 5 open'; end if;
    return new;
  end if;
  select * into t from public.thing(new.what, new.thing_id);
  if t.author is null or t.hidden then raise exception 'report: not found'; end if;
  if t.author = new.reporter_id then raise exception 'report: your own'; end if;
  if (select count(*) from public.user_reports r where r.reporter_id = new.reporter_id and r.what <> 'chat' and r.created_at > now() - interval '1 day') >= 10 then raise exception 'report limit: 10 per day'; end if;
  new.conversation_id := null; new.target_id := t.author; new.copy := t.body; new.photos := coalesce(t.photos, '{}'); new.link := t.link;
  return new;
end;
$$;
revoke all on function public.report_before() from public, anon, authenticated;
create trigger b_report before insert on public.user_reports for each row execute function public.report_before();

drop policy if exists user_reports_insert on public.user_reports;
create policy user_reports_insert on public.user_reports for insert with check (reporter_id = auth.uid() and what = 'chat'
  and conversation_id is not null and target_id = public.chat_other(conversation_id, auth.uid()));
-- only a record this person may read (the read policies above answer that)
create policy user_reports_things on public.user_reports for insert with check (reporter_id = auth.uid() and conversation_id is null and case what
  when 'post' then exists (select 1 from public.posts t where t.id = thing_id::uuid)
  when 'comment' then exists (select 1 from public.post_comments t where t.id = thing_id::bigint)
  when 'question' then exists (select 1 from public.questions t where t.id = thing_id::uuid)
  when 'answer' then exists (select 1 from public.answers t where t.id = thing_id::bigint)
  when 'lounge' then exists (select 1 from public.lounge_posts t where t.id = thing_id::uuid)
  when 'reply' then exists (select 1 from public.lounge_replies t where t.id = thing_id::bigint)
  when 'project' then exists (select 1 from public.client_projects t where t.id = thing_id::uuid)
  else false end);
-- what was decided about a report, in the owner's own words, is for the owner of the site; the reporter gets a note
drop policy if exists user_reports_read on public.user_reports;
create policy user_reports_read on public.user_reports for select using (public.is_admin());

create or replace function public.admin_queue_note() returns trigger
language plpgsql security definer set search_path = public as $$
declare msg text := case tg_table_name when 'user_reports' then 'New report from a chat.' when 'pros' then 'A new pro is waiting for a check.' else 'A new company is waiting for a check.' end;
begin
  if tg_table_name = 'user_reports' then
    if new.what <> 'chat' then
      -- ten people report one record: one note is enough
      if exists (select 1 from public.user_reports r where r.what = new.what and r.thing_id = new.thing_id and r.status = 'open' and r.id <> new.id) then return null; end if;
      msg := case new.what when 'post' then 'New report: a post.' when 'comment' then 'New report: a comment.' when 'question' then 'New report: a question.' when 'answer' then 'New report: an answer.'
        when 'lounge' then 'New report: a Lounge post.' when 'reply' then 'New report: a Lounge reply.' else 'New report: a client''s project.' end;
    end if;
  end if;
  insert into public.notifications (user_id, body, link) select id, msg, '/admin' from public.profiles where role = 'admin';
  return null;
end;
$$;

-- 4. Removed with a reason, and back again ---------------------------------------------------------------------------

create table if not exists public.removed_things (
  id uuid primary key default gen_random_uuid(),
  what text not null check (what in ('post', 'comment', 'question', 'answer', 'lounge', 'reply', 'project')),
  thing_id text not null,
  author_id uuid not null references public.profiles(id) on delete cascade,
  link text,
  body text not null default '',               -- a copy for the author: the record itself is hidden from everybody
  photos text[] not null default '{}',
  reason text not null check (reason in ('rude', 'spam', 'scam', 'unsafe', 'private', 'other')),
  words text not null default '' check (char_length(words) <= 500),
  was_best boolean not null default false,
  objection text check (char_length(objection) between 2 and 500),
  objected_at timestamptz,
  decision text check (decision in ('stays', 'back')),
  answer text not null default '' check (char_length(answer) <= 500),
  decided_at timestamptz,
  created_at timestamptz not null default now());
create unique index if not exists removed_things_now on public.removed_things (what, thing_id) where decision is distinct from 'back';
create index if not exists removed_things_author on public.removed_things (author_id, created_at desc);
create trigger a_created_at before insert or update on public.removed_things for each row execute function public.keep_created_at();
alter table public.removed_things enable row level security;
create policy removed_things_read on public.removed_things for select using (author_id = auth.uid() or public.is_admin());
revoke all on public.removed_things from anon, authenticated;
grant select on public.removed_things to authenticated;

create or replace function public.hide_thing(w text, i text, yes boolean) returns void
language plpgsql security definer set search_path = public as $$
declare t timestamptz := case when yes then now() end;
begin
  case w
    when 'post' then update public.posts set hidden_at = t, pinned = pinned and not yes where id = i::uuid;
    when 'comment' then update public.post_comments set hidden_at = t where id = i::bigint;
    when 'question' then update public.questions set hidden_at = t where id = i::uuid;
    when 'answer' then update public.answers set hidden_at = t where id = i::bigint;
    when 'lounge' then update public.lounge_posts set hidden_at = t where id = i::uuid;
    when 'reply' then update public.lounge_replies set hidden_at = t where id = i::bigint;
    else update public.client_projects set hidden_at = t where id = i::uuid;
  end case;
end;
$$;
revoke all on function public.hide_thing(text, text, boolean) from public, anon, authenticated;

-- The open reports on a record get their answer; each reporter hears it once.
create or replace function public.close_reports(w text, i text, removed boolean, note text) returns void
language plpgsql security definer set search_path = public as $$
declare gone boolean := not removed and not exists (select 1 from public.thing(w, i)); -- its writer deleted it meanwhile
begin
  with done as (
    update public.user_reports set status = 'closed', resolution = left(case when removed then 'Removed' when gone then 'Deleted by the writer' else 'Stays' end
        || case when btrim(coalesce(note, '')) <> '' then ': ' || btrim(note) else '' end, 500)
     where what = w and thing_id = i and status = 'open' returning reporter_id, link)
  insert into public.notifications (user_id, body, link)
    select distinct on (reporter_id) reporter_id, case when removed then 'Thank you for your report. What you reported was removed.'
      when gone then 'Thank you for your report. The writer deleted it before we looked.'
      else 'We looked at your report. It does not break the rules, so it stays on the site. You can block this person.' end,
      case when removed or gone then '/rules#community' else link end
      from done where reporter_id is distinct from auth.uid();
end;
$$;
revoke all on function public.close_reports(text, text, boolean, text) from public, anon, authenticated;

-- My own earlier report on a record: 'open' (nobody has looked yet), 'closed' (decided), or nothing.
create or replace function public.my_report(w text, i text) returns text
language sql stable security definer set search_path = public as $$
  select r.status from public.user_reports r where r.reporter_id = auth.uid() and r.what = w and r.thing_id = i and w <> 'chat' limit 1;
$$;
revoke all on function public.my_report(text, text) from public, anon;
grant execute on function public.my_report(text, text) to authenticated;

create or replace function public.remove_thing(w text, i text, why text, words text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare t record; r uuid; best boolean := false; name text := case w when 'post' then 'post' when 'comment' then 'comment' when 'question' then 'question' when 'answer' then 'answer'
  when 'lounge' then 'Lounge post' when 'reply' then 'Lounge reply' else 'project' end;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if why is null or why not in ('rude', 'spam', 'scam', 'unsafe', 'private', 'other') then raise exception 'thing: pick a reason'; end if;
  if why = 'other' and char_length(btrim(coalesce(words, ''))) < 5 then raise exception 'thing: say why'; end if;
  perform pg_advisory_xact_lock(hashtextextended('nf_thing:' || w || ':' || i, 0));
  select * into t from public.thing(w, i);
  if t.author is null then raise exception 'thing: not found'; end if;
  if t.hidden then raise exception 'thing: removed already'; end if;
  if w = 'answer' then update public.questions set best_answer_id = null where best_answer_id = i::bigint; best := found; end if;
  perform public.hide_thing(w, i, true);
  insert into public.removed_things (what, thing_id, author_id, link, body, photos, reason, words, was_best)
    values (w, i, t.author, t.link, t.body, coalesce(t.photos, '{}'), why, left(btrim(coalesce(words, '')), 500), best) returning id into r;
  perform public.close_reports(w, i, true, words);
  if t.author is distinct from auth.uid() then perform public.notify(t.author, format('Your %s was removed. See why.', name), '/account/removed#r-' || r); end if;
  insert into public.admin_log (admin_id, action, target, note) values (auth.uid(), 'Removed: ' || name, left(public.public_name(t.author), 200), left(why || case when btrim(coalesce(words, '')) <> '' then ': ' || btrim(words) else '' end, 500));
  return r;
end;
$$;
revoke all on function public.remove_thing(text, text, text, text) from public, anon;
grant execute on function public.remove_thing(text, text, text, text) to authenticated;

-- "It does not break the rules": the reports are closed, the record stays.
create or replace function public.keep_thing(w text, i text, note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare who uuid;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  select target_id into who from public.user_reports where what = w and thing_id = i and status = 'open' limit 1;
  if who is null then return; end if;
  perform public.close_reports(w, i, false, note);
  insert into public.admin_log (admin_id, action, target, note) values (auth.uid(), case when exists (select 1 from public.thing(w, i)) then 'Report closed: it stays' else 'Report closed: the writer deleted it' end,
    left(public.public_name(who), 200), nullif(left(btrim(coalesce(note, '')), 500), ''));
end;
$$;
revoke all on function public.keep_thing(text, text, text) from public, anon;
grant execute on function public.keep_thing(text, text, text) to authenticated;

-- The author asks once to look again.
create or replace function public.ask_again(r uuid, words text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if char_length(btrim(coalesce(words, ''))) < 2 then raise exception 'thing: say why'; end if;
  update public.removed_things set objection = left(btrim(ask_again.words), 500), objected_at = now()
   where id = r and author_id = auth.uid() and objection is null and decision is null;
  if not found then raise exception 'thing: asked already'; end if;
  insert into public.notifications (user_id, body, link) select id, 'An author asks you to look again at a removed record.', '/admin' from public.profiles where role = 'admin';
end;
$$;
revoke all on function public.ask_again(uuid, text) from public, anon;
grant execute on function public.ask_again(uuid, text) to authenticated;

-- The second look: back on the site, or it stays removed. The author reads the answer either way.
create or replace function public.decide_removed(r uuid, back boolean, words text default '') returns void
language plpgsql security definer set search_path = public as $$
declare x public.removed_things; t record; name text;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  select * into x from public.removed_things where id = r for update;
  if x.id is null or x.decision = 'back' then raise exception 'thing: not found'; end if;
  name := case x.what when 'lounge' then 'Lounge post' when 'reply' then 'Lounge reply' else x.what end;
  if back then
    select * into t from public.thing(x.what, x.thing_id);
    if t.author is null then raise exception 'thing: not found'; end if;
    if x.what = 'answer' and exists (select 1 from public.answers a join public.answers b on b.question_id = a.question_id and b.pro_id = a.pro_id and b.hidden_at is null
      where a.id = x.thing_id::bigint and b.id <> a.id) then raise exception 'thing: another answer'; end if;
    perform public.hide_thing(x.what, x.thing_id, false);
    if x.was_best then update public.questions set best_answer_id = x.thing_id::bigint where best_answer_id is null and id = (select question_id from public.answers where id = x.thing_id::bigint); end if;
  end if;
  update public.removed_things set decision = case when back then 'back' else 'stays' end, answer = left(btrim(coalesce(decide_removed.words, '')), 500), decided_at = now() where id = r;
  perform public.notify(x.author_id, case when back then format('Your %s is back on the site.', name) else format('We looked again. Your %s stays removed.', name) end,
    case when back then x.link else '/account/removed#r-' || r end);
  insert into public.admin_log (admin_id, action, target, note) values (auth.uid(), case when back then 'Put back: ' else 'Looked again, stays removed: ' end || name, left(public.public_name(x.author_id), 200), nullif(left(btrim(coalesce(words, '')), 500), ''));
end;
$$;
revoke all on function public.decide_removed(uuid, boolean, text) from public, anon;
grant execute on function public.decide_removed(uuid, boolean, text) to authenticated;

-- 5. One block for everything ----------------------------------------------------------------------------------------

create or replace function public.refuse_blocked(me uuid, other uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if me is null or other is null then return; end if;
  if exists (select 1 from public.user_blocks where user_id = me and blocked_id = other) then raise exception 'blocked: you blocked this person'; end if;
  if exists (select 1 from public.user_blocks where user_id = other and blocked_id = me) then raise exception 'blocked: not available'; end if;
end;
$$;
revoke all on function public.refuse_blocked(uuid, uuid) from public, anon, authenticated;

create or replace function public.block_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'post_comments' then perform public.refuse_blocked(new.user_id, (select p.pro_id from public.posts p where p.id = new.post_id));
  elsif tg_table_name = 'post_likes' then perform public.refuse_blocked(new.user_id, (select p.pro_id from public.posts p where p.id = new.post_id));
  elsif tg_table_name = 'answers' then perform public.refuse_blocked(new.pro_id, (select q.user_id from public.questions q where q.id = new.question_id));
  elsif tg_table_name = 'answer_votes' then perform public.refuse_blocked(new.user_id, (select a.pro_id from public.answers a where a.id = new.answer_id));
  elsif tg_table_name = 'lounge_replies' then perform public.refuse_blocked(new.pro_id, (select p.pro_id from public.lounge_posts p where p.id = new.post_id));
  elsif tg_table_name in ('client_projects', 'work_requests') then perform public.refuse_blocked(new.client_id, new.pro_id);
  elsif tg_table_name = 'pro_recommendations' then perform public.refuse_blocked(new.pro_id, new.colleague_id);
  -- a quote and "I suggest this colleague" carry words and a note: they do not go around a block (a change to a job that
  -- is agreed already does go through), and a quote does not go to a colleague in a chat of two pros
  elsif tg_table_name = 'handoffs' then perform public.refuse_blocked(new.from_pro, new.client_id);
  elsif tg_table_name = 'quotes' and new.booking_id is null then
    perform public.refuse_blocked(new.pro_id, new.client_id);
    if exists (select 1 from public.conversations c where c.id = new.conversation_id and public.is_colleague_chat(c)) then raise exception 'not your client chat'; end if;
  end if;
  return new;
end;
$$;
revoke all on function public.block_guard() from public, anon, authenticated;
create trigger b_block_guard before insert on public.post_comments for each row execute function public.block_guard();
create trigger b_block_guard before insert on public.post_likes for each row execute function public.block_guard();
create trigger b_block_guard before insert on public.answers for each row execute function public.block_guard();
create trigger b_block_guard before insert on public.answer_votes for each row execute function public.block_guard();
create trigger b_block_guard before insert on public.lounge_replies for each row execute function public.block_guard();
create trigger b_block_guard before insert on public.client_projects for each row execute function public.block_guard();
create trigger b_block_guard before insert on public.work_requests for each row execute function public.block_guard();
create trigger b_block_guard before insert on public.pro_recommendations for each row execute function public.block_guard();
create trigger b_block_guard before insert on public.handoffs for each row execute function public.block_guard();
create trigger b_block_guard before insert on public.quotes for each row execute function public.block_guard();

-- A new job request between two people, one of whom blocked the other. Visits already agreed, a quote that is being
-- accepted and what a pro or an office writes down themselves are left alone.
create or replace function public.booking_block_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is distinct from new.client_id or new.quote_id is not null then return new; end if;
  perform public.refuse_blocked(new.client_id, new.pro_id);
  if new.company_id is not null and exists (select 1 from public.user_blocks b join public.company_members m on m.profile_id = b.user_id and m.company_id = new.company_id and m.role in ('owner', 'manager') where b.blocked_id = new.client_id) then
    raise exception 'blocked: not available';
  end if;
  return new;
end;
$$;
revoke all on function public.booking_block_guard() from public, anon, authenticated;
create trigger bookings_block_guard before insert on public.bookings for each row execute function public.booking_block_guard();

-- Friends no more, in both directions; the note about a request and what the two wrote about each other on their pages
-- ("I recommend") go with it.
create or replace function public.block_after() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.pro_contacts where (pro_id = new.user_id and colleague_id = new.blocked_id) or (pro_id = new.blocked_id and colleague_id = new.user_id);
  if found then -- after the block is lifted a personal link does not bring the friendship back by itself (0098)
    insert into public.friend_asks (from_id, to_id, asked_at, ended_at) values (new.blocked_id, new.user_id, now() - interval '1 day', now())
      on conflict (from_id, to_id) do update set ended_at = now();
  end if;
  delete from public.pro_recommendations where (pro_id = new.user_id and colleague_id = new.blocked_id) or (pro_id = new.blocked_id and colleague_id = new.user_id);
  delete from public.notifications where read_at is null and ((user_id = new.user_id and link = '/friends?tab=friends#r-' || new.blocked_id) or (user_id = new.blocked_id and link = '/friends?tab=friends#r-' || new.user_id));
  return null;
end;
$$;
revoke all on function public.block_after() from public, anon, authenticated;
create trigger user_blocks_after after insert on public.user_blocks for each row execute function public.block_after();

-- "Recommends you on their page" is told once in a month: taken down and written again it does not ring again and again.
create or replace function public.limit_recs() returns trigger
language plpgsql security definer set search_path = public as $$
declare note text := format('%s recommends you on their page.', (select display_name from public.pros where id = new.pro_id));
begin
  -- only a pro NovaFides has checked vouches for colleagues (the site asks the same)
  if not exists (select 1 from public.pros where id = new.pro_id and status = 'verified') then
    raise exception 'only checked pros can recommend colleagues';
  end if;
  if (select count(*) from public.pro_recommendations where pro_id = new.pro_id) >= 12 then
    raise exception 'recommendation limit: 12 colleagues';
  end if;
  if not exists (select 1 from public.pros where id = new.colleague_id and status = 'verified') then
    raise exception 'only verified pros can be recommended';
  end if;
  if not exists (select 1 from public.notifications n where n.user_id = new.colleague_id and n.body = note and n.created_at > now() - interval '30 days') then
    perform public.notify(new.colleague_id, note, '/account');
  end if;
  return new;
end;
$$;

-- Neighbors had a list of their own: the same people go to the one list. The old table is kept in step for the minutes
-- while the old pages are still open; the new pages do not use it.
insert into public.user_blocks (user_id, blocked_id, created_at) select user_id, blocked_id, created_at from public.neighbor_blocks where user_id <> blocked_id on conflict do nothing;
create or replace function public.neighbor_block_twin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then insert into public.user_blocks (user_id, blocked_id) values (new.user_id, new.blocked_id) on conflict do nothing; return null; end if;
  delete from public.user_blocks where user_id = old.user_id and blocked_id = old.blocked_id;
  return null;
end;
$$;
revoke all on function public.neighbor_block_twin() from public, anon, authenticated;
create trigger neighbor_blocks_twin after insert or delete on public.neighbor_blocks for each row execute function public.neighbor_block_twin();

create or replace function public.neighbors_match(x uuid, y uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select x <> y and exists (
    select 1 from public.neighbor_settings a, public.neighbor_settings b
    where a.user_id = x and b.user_id = y and a.open and b.open
      and public.neighbor_reach(a, b) and public.neighbor_reach(b, a)
      and (cardinality(a.interests) = 0 or cardinality(b.interests) = 0 or a.interests && b.interests))
    and not public.blocked_between(x, y);
$$;

-- 6. Smaller rights --------------------------------------------------------------------------------------------------

-- Pages show how many people liked a post, not who (0099 closes the lists: each person sees their own like).
create or replace function public.like_count(p public.posts) returns integer
language sql stable security definer set search_path = public as $$ select count(*)::int from public.post_likes where post_id = p.id $$;
create or replace function public.helpful_count(a public.answers) returns integer
language sql stable security definer set search_path = public as $$ select count(*)::int from public.answer_votes where answer_id = a.id $$;
create or replace function public.vote_count(p public.lounge_posts) returns integer
language sql stable security definer set search_path = public as $$ select count(*)::int from public.lounge_votes where post_id = p.id $$;
-- How many answers a question has, as this person reads it: counted in one step, not answer by answer through the rules.
create or replace function public.answer_count(q public.questions) returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.answers a where a.question_id = q.id and a.hidden_at is null
    and (q.user_id = auth.uid() or not exists (select 1 from public.user_blocks b where b.user_id = auth.uid() and b.blocked_id = a.pro_id));
$$;
revoke all on function public.like_count(public.posts), public.helpful_count(public.answers), public.answer_count(public.questions), public.vote_count(public.lounge_posts) from public, anon;
grant execute on function public.like_count(public.posts), public.helpful_count(public.answers), public.answer_count(public.questions) to anon, authenticated;
grant execute on function public.vote_count(public.lounge_posts) to authenticated;

-- The page of a post changes one thing: whether it is pinned.
revoke update on public.posts, public.post_likes from anon, authenticated;
grant update (pinned) on public.posts to authenticated;

-- "Online" is a promise for today: 12 hours at most, whatever is sent past the page.
create or replace function public.pros_online_cap() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('anon', 'authenticated') and new.online_until > now() + interval '12 hours 1 minute' then new.online_until := now() + interval '12 hours'; end if;
  return new;
end;
$$;
revoke all on function public.pros_online_cap() from public, anon, authenticated;
create trigger pros_online_cap before insert or update of online_until on public.pros for each row execute function public.pros_online_cap();

-- 7. A deleted account leaves no copies ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.delete_my_account()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not signed in'; end if;
  if exists (select 1 from public.pros where id = uid) or exists (select 1 from public.company_members where profile_id = uid)
     or exists (select 1 from public.companies where owner_id = uid) or exists (select 1 from public.profiles where id = uid and role in ('admin', 'pro', 'company')) then
    raise exception 'account: pro or company';
  end if;
  if exists (select 1 from public.bookings where client_id = uid and status not in ('done', 'cancelled')) then raise exception 'account: open orders'; end if;
  if exists (select 1 from public.invoices where client_id = uid and status = 'sent' and client_paid_at is null) then raise exception 'account: unpaid bills'; end if;

  -- what only this person needs: removed
  delete from public.pro_saves where user_id = uid;
  delete from public.pro_lists where user_id = uid;
  delete from public.home_reminders where user_id = uid;
  delete from public.notifications where user_id = uid;
  delete from public.saved_searches where user_id = uid;
  delete from public.neighbor_settings where user_id = uid;
  delete from public.neighbor_blocks where user_id = uid or blocked_id = uid;
  delete from public.user_blocks where user_id = uid or blocked_id = uid;
  delete from public.answer_votes where user_id = uid;
  delete from public.post_likes where user_id = uid;
  delete from public.review_helpful where user_id = uid;
  delete from public.trade_requests where user_id = uid;
  delete from public.work_requests where client_id = uid;
  delete from public.client_projects where client_id = uid;
  -- the copies kept for reports and removed records
  update public.removed_things set body = '', photos = '{}', objection = null where author_id = uid;
  update public.user_reports set copy = null, photos = '{}' where target_id = uid;
  update public.user_reports set body = '' where reporter_id = uid;
  -- what pros wrote about this client for themselves (notes, how the client was to work with)
  delete from public.pro_client_notes where client_id = uid;
  delete from public.client_ratings where client_id = uid;
  -- the full address of each job (the client's own copy; a pro keeps what the job showed them)
  delete from public.booking_address a using public.bookings b where b.id = a.booking_id and b.client_id = uid;
  -- the request photos and question photos (the files themselves are removed by the site before this call)
  update public.bookings set photos = '{}' where client_id = uid and photos <> '{}';
  update public.questions set photos = '{}' where user_id = uid and photos <> '{}';

  -- words this person wrote for others stay, under "Former client" (honest reviews are never removed)
  update public.reviews set author_name = 'Former client' where client_id = uid;
  update public.outside_reviews set author_name = 'Former client' where client_id = uid;
  update public.questions set author_name = 'Former client' where user_id = uid;
  update public.post_comments set author_name = 'Former client', author_slug = null where user_id = uid;
  update public.profiles set full_name = 'Former client', phone = null, email_notify = false, quiet_from = null, quiet_to = null where id = uid;

  -- sign-in: no email or phone left, blocked for good, every session ended
  update auth.users set email = 'deleted-' || uid::text || '@deleted.novafides.invalid', phone = null, email_change = '', phone_change = '',
         raw_user_meta_data = '{}'::jsonb, banned_until = '2999-01-01 00:00:00+00' where id = uid;
  delete from auth.identities where user_id = uid;
  delete from auth.one_time_tokens where user_id = uid;
  delete from auth.refresh_tokens where user_id = uid::text;
  delete from auth.sessions where user_id = uid;
end;
$function$;
