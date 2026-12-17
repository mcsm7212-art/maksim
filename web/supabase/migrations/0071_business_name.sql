-- A one-person business without a CSLB license (the owner's choice, 17 Dec 2026): like on Yelp, such a business
-- can be on NovaFides, with a label. It joins as a pro and shows its business name; a company with technicians
-- needs a license (CSLB bulletin 24-07: without a license only jobs under $1,000 with no permit, done alone: hiring
-- even one worker needs a license; an ad must say the person is not licensed and must not claim a license).
--  * pros.business_name: the name the pro works under, shown instead of "Independent". English only, no rude words.
--  * Claims of a license: a person's name and the short address never claim one (a license NovaFides checked shows
--    as its own badge); the business name and the own trade only with a checked license (the pro's own or a checked
--    company's): there "licensed", "license", "lic", "contractor", "contracting", "CSLB" and "bonded" all count. The
--    description, experience, skills and area are free text: without a checked license only a claim is refused
--    ("licensed", "bonded", "CSLB", a license number, a contractor license, a contractor title or "I am a
--    contractor"), while honest sentences pass ("I am not licensed", "I worked for a licensed contractor",
--    "contractor-grade sinks", "a driver's license"). The site hides an older claim while there is no checked license.
--    Only new or changed text is checked, so an older text never blocks editing the rest. Names, business names and
--    own trades use Latin letters, digits and common signs only; free text may not use letters of other scripts that
--    only look Latin. The site keeps the license label next to everything else the pro writes (job names, photos).
--  * A company needs a CSLB license number (5 to 8 digits) from the start, also when made through the API; a checked
--    company always has one (also when the admin approves it), and technicians join only once NovaFides has checked
--    it (an office manager may join earlier).

alter table public.pros add column if not exists business_name text;
alter table public.pros drop constraint if exists pros_business_name_len;
alter table public.pros add constraint pros_business_name_len
  check (business_name is null or char_length(business_name) between 3 and 60);

-- Claims of a license (the site checks the same way with the same patterns: lib/claims.ts; a test compares both).
-- claim_copies: the text made plain (NFKD, hidden characters removed, lower case, the Latin look-alikes ı ł ø đ ŋ ŧ
-- mapped, also capital: lower() of the database locale may keep them, and a Turkish locale would turn I into ı), the
-- same with the usual digit and sign swaps (L1censed, B0nded), and both without the signs inside words (Licen-sed).
-- license_claim (names, business names, own trades, short addresses): any of the words counts; "lic" and "CSLB" also
-- next to digits or signs and with dots or spaces (Lic1045001, CALic#1045001, L.I.C., C.S.L.B.), but not "Li C.".
-- "Contract" alone is a common word: only "contractor" and "contracting" count.
-- license_claim_text (description, experience, one skill, area): claim_strip first takes out honest phrases
-- (negations, someone else's license, "contractor-grade", "a license is not required"), then only a claim counts.
-- lookalike_letters: letters of scripts that only look Latin (ꜱ ʟ Ꮮ ᒪ 🅛), refused in free text.
create or replace function public.claim_copies(t text) returns text[]
language sql immutable set search_path = public as $$
  select array[b.s, b.w, regexp_replace(b.s, '[-._''’‘ʻʼ*~+=:/]', '', 'g'), regexp_replace(b.w, '[-._''’‘ʻʼ*~+=:/]', '', 'g')]
  from (select a.s, translate(a.s, '0134@$5!|', 'oieaassii') as w
        from (select translate(lower(regexp_replace(normalize(coalesce(t, ''), NFKD),
                 '[\u0300-\u036F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u2028-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF0-\uFFF8\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0000-\U000E0FFF]',
                 '', 'g')), 'ıłøđŋŧŁØĐŊŦ', 'ilodntlodnt') as s) a) b;
$$;

create or replace function public.license_claim(t text) returns boolean
language sql immutable set search_path = public as $$
  select x.c[1] ~ x.p or x.c[2] ~ x.p or x.c[3] ~ x.j or x.c[4] ~ x.j
  from (select public.claim_copies(t) as c,
               '(licen[cs]|contract(or|ing)|c[^a-z0-9]{0,2}s[^a-z0-9]{0,2}l[^a-z0-9]{0,2}b|bonded|(^|[^a-z]|ca)(l[i1!|]c|l[^a-z0-9]{1,2}[i1!|][^a-z0-9]{1,2}c)([^a-z]|$))'::text as p,
               '(^|[^a-z])(licen[cs][a-z]*|contract(ors|or|ing)|bonded|cslb)([^a-z]|$)'::text as j) x;
$$;

create or replace function public.claim_strip(s text) returns text
language sql immutable set search_path = public as $$
  select regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(s,
    '((^|[^a-z])(not|non|nor|no|never|without|dont|doesnt|isnt|arent|cannot|cant|havent|hasnt)|n[''’]t)([ -]+(have|has|holds|hold|carries|carry|needs|need|been|be|yet|currently|any|an|a|the|my|our|own|state|california|ca|cslb|contractor[''’]?s?|general|valid|active)){0,4}[ -]+(licen[cs]ed([ -]+(general[ -]+)?contract(ors|or|ing))?|licen[cs]es?|bonded|cslb|contract(ors|or|ing))(([ ]*[,&/][ ]*|[ -]+)(and|nor|or)?[ -]*(licen[cs]ed|bonded|insured|licen[cs]es?))?', ' x ', 'g'),
    '((california|state|ca|cslb|contractor[''’]?s?|an|a|the)[ -]+){0,3}licen[cs]es?[ -]+((is|are)[ -]+)?(not|isn[''’]?t|aren[''’]?t)[ -]+(required|needed|necessary)', ' x ', 'g'),
    '(^|[^a-z])((working|worked|works|work|employed|trained|apprenticed|apprentice|helper|assistant|subcontracting|subcontracted|subcontractor|subcontract|partnering|partnered|partner)([ -]+(?!(done|performed|completed|installed|is|are|was|were)([^a-z]|$))[a-z0-9''’]+){0,3}[ -]+(alongside|under|with|for|to)|(hired|employed|trained|referred|recommended)[ -]+by)[ -]+((several|various|other|local|large|small|general|licensed|bonded|building|remodeling|construction|plumbing|electrical|roofing|hvac|home|many|big|the|our|an|my|a)[ -]+){0,4}(contract(ors|or|ing)|plumbers?|electricians?|builders?|roofers?|carpenters?|professionals?|pros?|companies|company|firms?|crews?|businesses|business)([ -]+(companies|company|firms?|crews?|businesses|business))?', ' x ', 'g'),
    'contract(ors|or)([''’]?s)?[ -]?(grade|quality|pricing|prices|price|discounts|discount|rates|rate|packs|pack|bags|bag|welcome|supplies|supply)', ' x ', 'g'),
    '(than|unlike|instead[ -]+of)[ -]+((your|any|big|large|general|licensed|the|an|a)[ -]+){0,3}contract(ors|or|ing)', ' x ', 'g');
$$;

create or replace function public.license_claim_text(t text) returns boolean
language sql immutable set search_path = public as $$
  select coalesce(bool_or(public.claim_strip(x) ~ '((^|[^a-z])licen[cs]ed([^a-z]|$)|(^|[^a-z])bonded([^a-z]|$)|c[^a-z0-9]{0,2}s[^a-z0-9]{0,2}l[^a-z0-9]{0,2}b|(^|[^a-z]|ca)(l[i1!|]c|l[^a-z0-9]{1,2}[i1!|][^a-z0-9]{1,2}c)([^a-z]|$)|contract(ors|or)[^a-z0-9]{0,3}s?[^a-z0-9]{0,3}licen[cs]e|licen[cs]e[^a-z0-9]{0,3}(#|no([^a-z]|$)|num|[0-9])|(^|[.!?;:•·|/,(

	]|[ ]-[ ])[ ]*([a-z''’-]+[ ]+){0,2}contract(ors|or|ing)([^a-z]|$)|(^|[^a-z])(i[''’]?m|i[ ]+am|we[''’]?re|we[ ]+are|i[''’]?ve[ ]+been|we[''’]?ve[ ]+been|i[ ]+have[ ]+been|we[ ]+have[ ]+been|your|as[ ]+an?|work[ ]+as[ ]+an?|working[ ]+as[ ]+an?)[ ]+((an?|the|your)[ ]+)?([a-z''’-]+[ ]+){0,2}contract(ors|or|ing)([^a-z]|$))'), false)
  from unnest(public.claim_copies(t)) as x;
$$;

create or replace function public.lookalike_letters(t text) returns boolean
language sql immutable set search_path = public as $$
  select regexp_replace(normalize(coalesce(t, ''), NFKD), '[\u0300-\u036F]', '', 'g') ~ '[\u0180-\u02AF\u0530-\u058F\u10A0-\u10FF\u13A0-\u167F\u16A0-\u16FF\u1D00-\u1DBF\u1E00-\u1EFF\u2100-\u214F\u2C60-\u2CFF\u2D30-\u2D7F\uA4D0-\uA4FF\uA720-\uA7FF\uAB30-\uABBF\U0001F150-\U0001F169\U0001F170-\U0001F189]';
$$;

-- Names, business names and own trades: Latin letters (accents, ʻ and ʼ are fine), digits and common signs only,
-- so letters of other scripts that only look Latin (and invisible characters) cannot hide a claim. The site checks the same.
-- Text in another alphabet (Cyrillic, Greek, …) gets the "English only" message of 0034 instead.
create or replace function public.odd_letters(t text) returns boolean
language sql immutable set search_path = public as $$
  select not public.non_latin(t)
         and regexp_replace(normalize(coalesce(t, ''), NFKD), '[\u0300-\u036F]', '', 'g')
             ~ '[^\u0020-\u007E\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u017F\u02BB\u02BC\u2018\u2019\u201C\u201D\u2013\u2014]';
$$;

-- The usual checks of the profile text now cover the business name too (copy of 0034 with business_name added).
create or replace function public.pros_clean_words() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.is_admin() then return new; end if;
  if public.bad_text(concat_ws(' ', new.display_name, new.custom_trade, new.bio, new.experience, array_to_string(new.skills, ' '), new.business_name)) then
    raise exception 'inappropriate words';
  end if;
  if public.non_latin(concat_ws(' ', new.display_name, new.custom_trade, new.bio, new.experience, array_to_string(new.skills, ' '), new.area, array_to_string(new.languages, ' '), new.business_name)) then
    raise exception 'english only: profile';
  end if;
  return new;
end;
$$;
drop trigger if exists pros_clean_words on public.pros;
create trigger pros_clean_words before insert or update of display_name, custom_trade, bio, experience, skills, area, languages, business_name on public.pros
  for each row execute function public.pros_clean_words();

-- Only new or changed text is checked, so editing other fields never fails because of an older text. The admin may
-- set a name the rule would refuse (a real surname such as Contractor, after a look at the person's ID).
create or replace function public.pros_claim_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  ins boolean := tg_op = 'INSERT';
  lic boolean;
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  if (ins or new.display_name is distinct from old.display_name) and public.odd_letters(new.display_name)
     or (ins or new.business_name is distinct from old.business_name) and public.odd_letters(new.business_name)
     or (ins or new.custom_trade is distinct from old.custom_trade) and public.odd_letters(new.custom_trade) then
    raise exception 'odd letters';
  end if;
  if (ins or new.bio is distinct from old.bio) and public.lookalike_letters(new.bio)
     or (ins or new.experience is distinct from old.experience) and public.lookalike_letters(new.experience)
     or (ins or new.skills is distinct from old.skills)
        and exists (select 1 from unnest(new.skills) as k(x)
                    where (ins or not (k.x = any (coalesce(old.skills, '{}'::text[])))) and public.lookalike_letters(k.x))
     or (ins or new.area is distinct from old.area) and public.lookalike_letters(new.area) then
    raise exception 'look-alike letters';
  end if;
  if (ins or new.display_name is distinct from old.display_name) and public.license_claim(new.display_name) then
    raise exception 'license claim: name';
  end if;
  if (ins or new.slug is distinct from old.slug) and public.license_claim(new.slug) then
    raise exception 'license claim: handle';
  end if;
  -- A new profile has no checked license yet.
  lic := not ins and public.pro_license_no(new.id) is not null;
  if lic then return new; end if;
  if (ins or new.business_name is distinct from old.business_name) and public.license_claim(new.business_name) then
    raise exception 'license claim: business';
  end if;
  if (ins or new.custom_trade is distinct from old.custom_trade) and public.license_claim(new.custom_trade) then
    raise exception 'license claim: trade';
  end if;
  -- Only skills that are new are checked (an older one stays, like an older description).
  if (ins or new.bio is distinct from old.bio) and public.license_claim_text(new.bio)
     or (ins or new.experience is distinct from old.experience) and public.license_claim_text(new.experience)
     or (ins or new.skills is distinct from old.skills)
        and exists (select 1 from unnest(new.skills) as k(x)
                    where (ins or not (k.x = any (coalesce(old.skills, '{}'::text[])))) and public.license_claim_text(k.x))
     or (ins or new.area is distinct from old.area) and public.license_claim_text(new.area) then
    raise exception 'license claim: text';
  end if;
  return new;
end;
$$;
drop trigger if exists pros_claim_guard on public.pros;
create trigger pros_claim_guard
  before insert or update of display_name, business_name, slug, custom_trade, bio, experience, skills, area on public.pros
  for each row execute function public.pros_claim_guard();

-- A company is made with a CSLB number of 5 to 8 digits and cannot drop it later (the admin checks it before the
-- company goes public; the site asked for it already, now the database does for every way in). A checked company
-- always has such a number: the admin cannot approve one without it either.
create or replace function public.companies_license_required() returns trigger
language plpgsql security definer set search_path = public as $$
declare ok boolean := regexp_replace(coalesce(new.license_no, ''), '\s', '', 'g') ~ '^[0-9]{5,8}$';
begin
  if auth.uid() is null then return new; end if;
  if new.status = 'verified' and not ok then raise exception 'company license required'; end if;
  if public.is_admin() then return new; end if;
  if (tg_op = 'INSERT' or new.license_no is distinct from old.license_no) and not ok then
    raise exception 'company license required';
  end if;
  return new;
end;
$$;
drop trigger if exists companies_license_required on public.companies;
create trigger companies_license_required before insert or update of license_no, status on public.companies
  for each row execute function public.companies_license_required();

-- A company license NovaFides checked (the same rule pro_license_no uses for a company's technicians).
create or replace function public.company_license_ok(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.companies c where c.id = cid and c.status = 'verified'
                   and regexp_replace(coalesce(c.license_no, ''), '\s', '', 'g') ~ '^[0-9]{5,8}$');
$$;
revoke execute on function public.company_license_ok(uuid) from public, anon;
grant execute on function public.company_license_ok(uuid) to authenticated;

-- Technician links only from a company whose license is checked (copy of 0064 with that added).
drop policy if exists invites_create on public.company_invites;
create policy invites_create on public.company_invites for insert with check (
  public.is_company_staff(company_id) and used_by is null and not waiting and opened_at is null
  and ((role = 'technician' and public.company_license_ok(company_id))
       or (role = 'manager' and email is not null and public.is_company_owner(company_id))));

-- What a link means for the person who opened it (copy of 0064 with one new state):
--   unchecked: a technician link of a company whose license is not checked (any more). accept_invite() refuses
--   every state but valid, so such a link cannot be accepted either, also when it was made before.
create or replace function public.invite_status(invite_code text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare inv public.company_invites; uid uuid := auth.uid(); cname text; mine text; other text; myemail text; st text; office boolean;
begin
  select * into inv from public.company_invites where code = invite_code;
  if inv.code is null then return jsonb_build_object('state', 'missing'); end if;
  select name into cname from public.companies where id = inv.company_id;
  select role into mine from public.company_members where company_id = inv.company_id and profile_id = uid;
  select c.name into other from public.pros p join public.companies c on c.id = p.company_id
   where p.id = uid and p.company_id <> inv.company_id;
  select email into myemail from auth.users where id = uid;
  -- One account works in one company office: the owner or a manager of another company cannot join this one.
  select exists (select 1 from public.company_members where profile_id = uid and role in ('owner', 'manager') and company_id <> inv.company_id) into office;
  st := case
    when inv.waiting and inv.used_by = uid then 'waiting'
    when mine is not null then 'member'
    when inv.used_by is not null then 'used'
    when inv.expires_at < now() then 'expired'
    when office then 'other_office'
    when inv.role = 'manager' and lower(coalesce(inv.email, '')) <> lower(coalesce(myemail, '')) then 'other_email'
    when inv.role = 'technician' and not public.company_license_ok(inv.company_id) then 'unchecked'
    else 'valid' end;
  return jsonb_build_object('state', st, 'company', cname, 'role', inv.role, 'my_role', mine, 'other_company', other,
                            'expires', inv.expires_at, 'has_pro', exists (select 1 from public.pros where id = uid));
end;
$$;
revoke execute on function public.invite_status(text) from public, anon;
grant execute on function public.invite_status(text) to authenticated;

-- Before the rules start: no real profile claims a license it does not have (also in an older short address that
-- still leads to it), and every checked company has a number (on 17 Dec 2026 the live site had none of either; demo
-- profiles are marked as demo and not counted).
do $$
begin
  if exists (select 1 from public.pros p where not p.is_demo
               and (public.license_claim(p.display_name) or public.license_claim(p.slug)
                    or exists (select 1 from public.pro_handles h where h.pro_id = p.id and public.license_claim(h.handle))
                    or public.pro_license_no(p.id) is null
                       and (public.license_claim(p.business_name) or public.license_claim(p.custom_trade)
                            or public.license_claim_text(p.bio) or public.license_claim_text(p.experience)
                            or exists (select 1 from unnest(p.skills) as k(x) where public.license_claim_text(k.x))
                            or public.license_claim_text(p.area)))) then
    raise exception 'a real profile already claims a license: look at it before this migration';
  end if;
  if exists (select 1 from public.companies c where c.status = 'verified' and not public.company_license_ok(c.id)) then
    raise exception 'a checked company has no license number: look at it before this migration';
  end if;
end $$;
