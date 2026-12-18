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
--    only look Latin. Languages list only languages (no license words, for everyone). Skills, languages and tiers are
--    flat lists. The site keeps the license label next to everything else the pro writes (job names, photos).
--  * The short address on cards changes only through set_handle (plain letters, never another pro's old address).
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
-- same with the usual digit and sign swaps (L1censed, B0nded, L!-censed; a ! or | before a space ends a sentence), and
-- both without the signs inside words (Licen-sed; a full stop or a colon before a space stays: it ends a sentence or a
-- label, so two sentences never join into one).
-- license_claim (names, business names, own trades, languages, short addresses): any of the words counts, and a
-- license class with a number (C-36 #1045001, c-36-1045001, B-2 #1045001); "lic" and "CSLB" also
-- next to digits or signs and with dots or spaces (Lic1045001, CALic#1045001, L.I.C., C.S.L.B.), but not "Li C.";
-- signs or dashes typed inside a whole word count too (Licen–sed, sam-bond-ed, Li-c#), a double surname such as
-- Bonde-Dahl does not. "Contract" alone is a common word: only "contractor" and "contracting" count.
-- license_claim_text (description, experience, one skill, area): claim_strip first takes out honest phrases
-- (negations, someone else's license, "contractor-grade", "a license is not required"), then only a claim counts.
-- lookalike_letters: letters of scripts that only look Latin (ꜱ ʟ Ꮮ ᒪ 🅛), refused in free text.
create or replace function public.claim_copies(t text) returns text[]
language sql immutable set search_path = public as $$
  select array[b.s, b.w, regexp_replace(b.s, '[-_''’‘ʻʼ*~+=/]|[.:](?![ \t\n\r]|$)', '', 'g'), regexp_replace(b.w, '[-_''’‘ʻʼ*~+=/]|[.:](?![ \t\n\r]|$)', '', 'g')]
  from (select a.s, regexp_replace(translate(a.s, '0134@$5', 'oieaass'), '[!|](?=[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*[a-z])', 'i', 'g') as w
        from (select translate(lower(regexp_replace(normalize(coalesce(t, ''), NFKD),
                 '[\u0300-\u036F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u2028-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF0-\uFFF8\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0000-\U000E0FFF]',
                 '', 'g')), 'ıłøđŋŧŁØĐŊŦ', 'ilodntlodnt') as s) a) b;
$$;

create or replace function public.license_claim(t text) returns boolean
language sql immutable set search_path = public as $$
  select x.c[1] ~ x.p or x.c[2] ~ x.p or x.c[1] ~ x.j or x.c[2] ~ x.j
  from (select public.claim_copies(t) as c,
               '(licen[cs]|contract(or|ing)|c[^a-z0-9]*s[^a-z0-9]*l[^a-z0-9]*b|bonded|(^|[^a-z]|ca)(l[i1!|]c|l[^a-z0-9]{1,2}[i1!|][^a-z0-9]{1,2}c)([^a-z]|$)|(^|[^a-z]|ca)l[i1!|]c(no|nr|nbr|num|numb|number|id)s?([^a-z]|$)|((^|[^a-z0-9])(c[^a-z0-9]{0,2}[0-9]{1,2}|b[^a-z0-9]{0,2}2|class[^a-z0-9]{0,3}[a-d]([^a-z0-9]{0,2}[0-9]{1,2})?)[^a-z0-9]{1,6}(no[^a-z0-9]{0,4})?[0-9]{5,8}([^0-9]|$)|(^|[^a-z0-9])[ab][^a-z0-9]{0,3}(#[^a-z0-9]{0,4}|no[^a-z0-9]{0,4})[0-9]{5,8}([^0-9]|$)))'::text as p,
               '(l[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*i[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*c[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*e[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*n[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*[cs]|c[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*o[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*n[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*t[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*r[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*a[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*c[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*t[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*(o[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*r|i[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*n[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*g)|b[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*o[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*n[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*d[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*e[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*d([^a-z]|$)|(^|[^a-z]|ca)l[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*[i1!|][-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*c([^a-z]|$))'::text as j) x;
$$;

create or replace function public.claim_strip(s text) returns text
language sql immutable set search_path = public as $$
  select regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(s,
    '((^|[^a-z])(not|non|nor|no|never|without|dont|doesnt|isnt|arent|cannot|cant|havent|hasnt|un)|n[''’‘ʻʼ]t)([ -]+(have|has|had|held|holds|hold|holding|having|carries|carry|carried|carrying|possess|possessed|possessing|own|owned|owning|got|needs|need|been|be|yet|currently|any|an|a|the|my|our|state|california|ca|cslb|contractor[''’‘ʻʼ]?s?|general|valid|active|current|full|proper|real|official|plumbing|electrical|hvac|specialty|trade|master|journeyman|building|construction|class|b|b[^a-z0-9]{0,2}2|c[^a-z0-9]{0,2}[0-9oieas]{1,2})){0,6}[ -]+(licen[cs]ed|licen[cs]es?|bonded|cslb|contract(ors|or|ing))([ -]+(general[ -]+)?contract(ors|or|ing))?(([ ]*[&/][ ]*|[ -]+(and|or|nor)[ -]+|)(licen[cs]ed|bonded|insured|licen[cs]es?)|([ ]*,[ ]*(licen[cs]ed|bonded|insured))+[ ]*,?[ ]+(or|nor)[ ]+(licen[cs]ed|bonded|insured))?([ -]+(general[ -]+)?contract(ors|or|ing))?', ' x ', 'g'),
    '((?<!(^|[^a-z])(if|when|whenever)((([ \t]*[,&/][ \t]*|[ \t]+)|[ \t]*(\r\n|\n|\r)[ \t]*)[$#]?[a-z0-9''’‘ʻʼ]+([-.,][a-z0-9''’‘ʻʼ]+)*[+]?(([ \t]*[,&/][ \t]*|[ \t]+)[$#]?[a-z0-9''’‘ʻʼ]+([-.,][a-z0-9''’‘ʻʼ]+)*[+]?){0,7}([ \t]*[,&/][ \t]*|[ \t]+)|(([ \t]*[,&/][ \t]*|[ \t]+)|[ \t]*(\r\n|\n|\r)[ \t]*)))|(?=[^.!?;,\n\r]*(,|(required|needed|necessary|licen[cs]es?|contractors?|plumbers?|electricians?|pros?|professionals?|one))[ ]*(then[ ]+|so[ ]+)?(((i|we)([''’‘ʻʼ]?(ll|d))?([ ]+(will|would|always|just|simply|gladly|happily|usually|then|also|can|must|only))*[ ]+|(i|we)([''’‘ʻʼ]?(m|re)|[''’‘ʻʼ]?(ll|d)[ ]+be|[ ]+(am|are|will[ ]+be|would[ ]+be))([ ]+(always|more[ ]+than|very|so|really|also))*[ ]+(happy|glad|willing|pleased)[ ]+to[ ]+)((refer|refers|decline|declines)(?![a-z])|(send|sends|pass|passes)[ ]+(it|them|the[ ]+job|the[ ]+work|those|that|these|such[ ]+jobs|you|clients|customers)[ ]+(on|along|out|over|to)(?![a-z])|(recommend|recommends)[ ]+(a|an|another|one|someone|hiring[ ]+(a|an|another|someone))(?![a-z])|(let|lets)[ ]+you[ ]+know[ ]*(?=[.!;]|$)|(hand|hands)[ ]+(it|them|the[ ]+job|the[ ]+work|those|that|these|such[ ]+jobs)[ ]+(off|over)|(turn|turns)[ ]+(it|them|the[ ]+job|the[ ]+work|those|that|these|such[ ]+jobs)[ ]+down|(bring|brings|call|calls)[ ]+in[ ]+(a|an|another)[ ]|(won[''’‘ʻʼ]?t|wont|can[''’‘ʻʼ]?t|cant|cannot|can[ ]+not|don[''’‘ʻʼ]?t|dont|do[ ]+not|will[ ]+not|never)[ ]+(take|do|accept|handle|perform|bid|quote|touch|offer|work)([ ]+(the|that|this|such|those|these|it|them|on|any|kind|kinds|type|types|of|jobs?|work|projects?|myself|ourselves|at|all|anymore|either|personally|one|ones))+[ ]*(?=[.!;,)]|$))(?![^.!?\n\r]*(^|[^a-z])(me|us|mine|ours|(to|for|with|from|by)[ ]+(myself|ourselves)|(my|our)([ ]+own)?[ ]+(company|business|team|crew|shop|office|staff|people|guys|employees|workers|techs?|technicians?|partners?|firm|outfit|brand|website|site|page|number|line|services?|place))([^a-z]|$))|(i[''’‘ʻʼ]?m|i[ ]+am|we[''’‘ʻʼ]?re|we[ ]+are)[ ]+not[ ]+(your|the[ ]+right|the[ ]+one|licensed|able|allowed|qualified|a[ ]+fit|the[ ]+pro|the[ ]+person|the[ ]+guy|for[ ]+you)(?![a-z])(?![^.!?\n\r]*(^|[^a-z])(me|us|mine|ours|(to|for|with|from|by)[ ]+(myself|ourselves)|(my|our)([ ]+own)?[ ]+(company|business|team|crew|shop|office|staff|people|guys|employees|workers|techs?|technicians?|partners?|firm|outfit|brand|website|site|page|number|line|services?|place))([^a-z]|$))|(please[ ]+)?(hire|call|find|use|choose|contact|ask|get)[ ]+(someone[ ]+else|another[ ]|a[ ]+licensed[ ]|a[ ]+contractor|an[ ]+electrician|a[ ]+plumber)(?![^.!?\n\r]*(^|[^a-z])(me|us|mine|ours|(to|for|with|from|by)[ ]+(myself|ourselves)|(my|our)([ ]+own)?[ ]+(company|business|team|crew|shop|office|staff|people|guys|employees|workers|techs?|technicians?|partners?|firm|outfit|brand|website|site|page|number|line|services?|place))([^a-z]|$))|(you[''’‘ʻʼ]?ll[ ]+|you[ ]+will[ ]+)?need[ ]+(someone[ ]+else|another[ ]+(pro|contractor|plumber|electrician|company|business))(?![^.!?\n\r]*(^|[^a-z])(me|us|mine|ours|(to|for|with|from|by)[ ]+(myself|ourselves)|(my|our)([ ]+own)?[ ]+(company|business|team|crew|shop|office|staff|people|guys|employees|workers|techs?|technicians?|partners?|firm|outfit|brand|website|site|page|number|line|services?|place))([^a-z]|$))))(?![^.!?;\n\r]*(call|text|book|hire|contact|message|email|phone|ring|dm|choose|pick|calling|texting|booking|hiring|contacting|messaging|emailing|phoning|choosing|picking)[ ]+(me|us)([^a-z]|$)))((california|state|ca|cslb|contractor[''’‘ʻʼ]?s?|an|a|the|c[^a-z0-9]{0,2}[0-9]{1,2})[ -]+){0,3}licen[cs]es?[ -]+((is|are)[ -]+((not|isn[''’‘ʻʼ]?t|aren[''’‘ʻʼ]?t)[ -]+)?(required|needed|necessary)|(not|isn[''’‘ʻʼ]?t|aren[''’‘ʻʼ]?t)[ -]+(required|needed|necessary)|(required|necessary)(?=[ ]+(for|by|on|when|if|in|above|over)([^a-z]|$)))(?![^.!?;:\n\r]*[?])', ' x ', 'g'),
    '(?=(needs?|require[sd]?|must|should|go(es)?|gets?|are|is)[ ])(?<!(^|[^a-z])your([ ]+[$#]?[a-z0-9''’‘ʻʼ]+([-.,][a-z0-9''’‘ʻʼ]+)*[+]?){0,4}[ ]+)(?<!(^|[^a-z])(you|you[''’‘ʻʼ]?(ll|re|d|ve))(([ \t]+|[ \t]*(\r\n|\n|\r)[ \t]*)(can|could|will|would|should|may|might|must|shall|get|gets|got|want|wants|need|needs|have|has|had|are|were|be|been|being|to|always|now|today|also|just|really|then|finally|still|truly|actually|easily|safely|directly|only|definitely|certainly|surely|absolutely|gonna|wanna|going|ready|able|free|welcome|lucky|deserve|deserves|love|loves|enjoy|enjoys|like|likes|prefer|prefers|appreciate|adore|start|begin|continue|try|expect|keep|keeps|soon|instantly|immediately|quickly|happily|gladly)){0,4}([ \t]+|[ \t]*(\r\n|\n|\r)[ \t]*))(?<!(((^|[.!?;:,…(\n\r"“”‒–—―−]|[ ][-‐‑]+)[^a-z0-9]*|(^|[^a-z])(and|so|then|but|or|because|cause|if|when|whenever|once|while|that|where|as|since|until|after|before|unless|plus|now|know|knew|promise|bet|guarantee|think|hope|believe|sure|swear)[ \t]+)(you|you[''’‘ʻʼ]?(ll|re|d|ve))|(^|[^a-z])(you[''’‘ʻʼ]?(ll|re|d|ve)|you(?=([ \t]+|[ \t]*(\r\n|\n|\r)[ \t]*)(will|would|can|could|should|may|might|must|shall)([^a-z]|$))))(([ \t]+|[ \t]*(\r\n|\n|\r)[ \t]*)(?!(i|im|ive|we|they|theyre|me|us|my|our)([^a-z]|$))[a-z0-9''’‘ʻʼ]+){0,4}([ \t]+|[ \t]*(\r\n|\n|\r)[ \t]*))((?<!(^|[^a-z])(if|when|whenever)((([ \t]*[,&/][ \t]*|[ \t]+)|[ \t]*(\r\n|\n|\r)[ \t]*)[$#]?[a-z0-9''’‘ʻʼ]+([-.,][a-z0-9''’‘ʻʼ]+)*[+]?(([ \t]*[,&/][ \t]*|[ \t]+)[$#]?[a-z0-9''’‘ʻʼ]+([-.,][a-z0-9''’‘ʻʼ]+)*[+]?){0,7}([ \t]*[,&/][ \t]*|[ \t]+)|(([ \t]*[,&/][ \t]*|[ \t]+)|[ \t]*(\r\n|\n|\r)[ \t]*)))|(?=[^.!?;,\n\r]*(,|(required|needed|necessary|licen[cs]es?|contractors?|plumbers?|electricians?|pros?|professionals?|one))[ ]*(then[ ]+|so[ ]+)?(((i|we)([''’‘ʻʼ]?(ll|d))?([ ]+(will|would|always|just|simply|gladly|happily|usually|then|also|can|must|only))*[ ]+|(i|we)([''’‘ʻʼ]?(m|re)|[''’‘ʻʼ]?(ll|d)[ ]+be|[ ]+(am|are|will[ ]+be|would[ ]+be))([ ]+(always|more[ ]+than|very|so|really|also))*[ ]+(happy|glad|willing|pleased)[ ]+to[ ]+)((refer|refers|decline|declines)(?![a-z])|(send|sends|pass|passes)[ ]+(it|them|the[ ]+job|the[ ]+work|those|that|these|such[ ]+jobs|you|clients|customers)[ ]+(on|along|out|over|to)(?![a-z])|(recommend|recommends)[ ]+(a|an|another|one|someone|hiring[ ]+(a|an|another|someone))(?![a-z])|(let|lets)[ ]+you[ ]+know[ ]*(?=[.!;]|$)|(hand|hands)[ ]+(it|them|the[ ]+job|the[ ]+work|those|that|these|such[ ]+jobs)[ ]+(off|over)|(turn|turns)[ ]+(it|them|the[ ]+job|the[ ]+work|those|that|these|such[ ]+jobs)[ ]+down|(bring|brings|call|calls)[ ]+in[ ]+(a|an|another)[ ]|(won[''’‘ʻʼ]?t|wont|can[''’‘ʻʼ]?t|cant|cannot|can[ ]+not|don[''’‘ʻʼ]?t|dont|do[ ]+not|will[ ]+not|never)[ ]+(take|do|accept|handle|perform|bid|quote|touch|offer|work)([ ]+(the|that|this|such|those|these|it|them|on|any|kind|kinds|type|types|of|jobs?|work|projects?|myself|ourselves|at|all|anymore|either|personally|one|ones))+[ ]*(?=[.!;,)]|$))(?![^.!?\n\r]*(^|[^a-z])(me|us|mine|ours|(to|for|with|from|by)[ ]+(myself|ourselves)|(my|our)([ ]+own)?[ ]+(company|business|team|crew|shop|office|staff|people|guys|employees|workers|techs?|technicians?|partners?|firm|outfit|brand|website|site|page|number|line|services?|place))([^a-z]|$))|(i[''’‘ʻʼ]?m|i[ ]+am|we[''’‘ʻʼ]?re|we[ ]+are)[ ]+not[ ]+(your|the[ ]+right|the[ ]+one|licensed|able|allowed|qualified|a[ ]+fit|the[ ]+pro|the[ ]+person|the[ ]+guy|for[ ]+you)(?![a-z])(?![^.!?\n\r]*(^|[^a-z])(me|us|mine|ours|(to|for|with|from|by)[ ]+(myself|ourselves)|(my|our)([ ]+own)?[ ]+(company|business|team|crew|shop|office|staff|people|guys|employees|workers|techs?|technicians?|partners?|firm|outfit|brand|website|site|page|number|line|services?|place))([^a-z]|$))|(please[ ]+)?(hire|call|find|use|choose|contact|ask|get)[ ]+(someone[ ]+else|another[ ]|a[ ]+licensed[ ]|a[ ]+contractor|an[ ]+electrician|a[ ]+plumber)(?![^.!?\n\r]*(^|[^a-z])(me|us|mine|ours|(to|for|with|from|by)[ ]+(myself|ourselves)|(my|our)([ ]+own)?[ ]+(company|business|team|crew|shop|office|staff|people|guys|employees|workers|techs?|technicians?|partners?|firm|outfit|brand|website|site|page|number|line|services?|place))([^a-z]|$))|(you[''’‘ʻʼ]?ll[ ]+|you[ ]+will[ ]+)?need[ ]+(someone[ ]+else|another[ ]+(pro|contractor|plumber|electrician|company|business))(?![^.!?\n\r]*(^|[^a-z])(me|us|mine|ours|(to|for|with|from|by)[ ]+(myself|ourselves)|(my|our)([ ]+own)?[ ]+(company|business|team|crew|shop|office|staff|people|guys|employees|workers|techs?|technicians?|partners?|firm|outfit|brand|website|site|page|number|line|services?|place))([^a-z]|$))))(?![^.!?;\n\r]*(call|text|book|hire|contact|message|email|phone|ring|dm|choose|pick|calling|texting|booking|hiring|contacting|messaging|emailing|phoning|choosing|picking)[ ]+(me|us)([^a-z]|$)))(?<=(^|[^a-z])(jobs?|work|projects?|repairs?|tasks?|anything|everything|permits?|remodels?|remodeling|installs?|installations?|gas|electrical|plumbing|roofing|hvac|panels?|rewiring|structural|that|which|those|these|it|others?)(([ ]*[,&/][ ]*|[ ]+)([a-z''’‘ʻʼ]+|[$]?[0-9][0-9,]*([.][0-9]+)?k?[+]?)){0,8}([ ]*[,&/][ ]*|[ ]+))(needs?|require[sd]?|must[ ]+be[ ]+(done|handled|installed|performed)[ ]+by|should[ ]+be[ ]+(done|handled)[ ]+by|go(es)?[ ]+to|(gets?|are|is)[ ]+referred[ ]+to)((?![ -]+((a|an|my|our|the|all|any|valid|active|current|full|proper|required|necessary|appropriate|real|official|professional|state|california|ca|cslb|plumbing|plumber[''’‘ʻʼ]?s|electrical|electrician[''’‘ʻʼ]?s|hvac|contractor[''’‘ʻʼ]?s?|contracting|general|specialty|trade|master|journeyman|building|construction|own|roofing|roofer[''’‘ʻʼ]?s|landscaping|landscape|painting|concrete|carpentry|flooring|drywall|solar|pool|fencing|masonry|tile|tiling|glazing|insulation|welding|cabinet|demolition|refrigeration|remodeling|handyman|home|improvement|(class[^a-z0-9]{0,2})?((c[^a-z0-9]{0,2}[0-9]{1,2}|c[^a-z0-9]{0,2}[0-9oieas]{1,2})|b[^a-z0-9]{0,2}2|[ab]))[ ]+){0,4}licen[cs]es?(?![a-z])(?![^a-z0-9.!?;]{0,3}(#|num|no[^a-z]|nr[^a-z]|id[^a-z]|code|is[^a-z0-9]{1,3}[0-9#]|[0-9]{5})))[ -]+((several|various|other|local|large|small|general|licensed|bonded|insured|certified|qualified|experienced|reputable|established|trusted|master|journeyman|building|remodeling|construction|plumbing|electrical|roofing|hvac|home|many|big|and|or|the|your|their|our|an|my|a)([ ]*[,&/][ ]*|[ -]+)){0,6}(contract(ors|or|ing)|subcontract(ors|or)|plumbers?|electricians?|builders?|roofers?|carpenters?|technicians?|techs?|installers?|specialists?|tradesmen|tradespeople|tradespersons?|mechanics?|painters?|engineers?|architects?|inspectors?|landscapers?|welders?|masons?|framers?|(property[ -]+)?managers?|realtors?|agents?|professionals?|pros?|experts?|companies|company|firms?|crews?|teams?|businesses|business)([ -]+(companies|company|firms?|crews?|teams?|businesses|business))?(?![a-z])((([ ]*,)?[ ]+(and|or)[ -]+|[ ]*[&/][ ]*)((alongside|under|with|for|to)[ -]+)?((several|various|other|local|large|small|general|licensed|bonded|insured|certified|qualified|experienced|reputable|established|trusted|master|journeyman|building|remodeling|construction|plumbing|electrical|roofing|hvac|home|many|big|and|or|the|your|their|our|an|my|a)([ ]*[,&/][ ]*|[ -]+)){0,6}(contract(ors|or|ing)|subcontract(ors|or)|plumbers?|electricians?|builders?|roofers?|carpenters?|technicians?|techs?|installers?|specialists?|tradesmen|tradespeople|tradespersons?|mechanics?|painters?|engineers?|architects?|inspectors?|landscapers?|welders?|masons?|framers?|(property[ -]+)?managers?|realtors?|agents?|professionals?|pros?|experts?|companies|company|firms?|crews?|teams?|businesses|business)([ -]+(companies|company|firms?|crews?|teams?|businesses|business))?(?![a-z]))*(?![a-z]*[ ]*([,:(‒–—―−-]+[ ]*)?(like|such[ ]+as|just[ ]+like|that[''’‘ʻʼ]?s|namely)?[ ]*(me|us|myself|ourselves)([^a-z]|$))(?![ ]*[:=][ ]*(?!(i|we|you|they|it|this|that|these|those|please|no|not|so|and|but|or|if|when|for)([^a-z]|$))[a-z0-9])(?![^\n\r]*(^|[^a-z])(i|we)([''’‘ʻʼ]?(m|re)|[ ]+(am|are))([ ]+(also|too|now|myself|ourselves|already))*[ ]+(one|ones|among[ ]+them)([ ]+(too|also|myself|ourselves|of[ ]+them|as[ ]+well|now))*[ ]*([^a-z ]|$))(?![^.!?\n\r]*(^|[^a-z])((including|incl|like|such[ ]+as|namely|especially)[ ]+(me|us|myself|ourselves)([^a-z]|$)|(me|us|myself|ourselves)[ ]+included([^a-z]|$)|(that|this|which|who|what|it)([''’‘ʻʼ]?s|[ ]+is|[ ]+was|[ ]+would[ ]+be|[ ]+will[ ]+be)[ ]+(me|us|myself|ourselves|mine|ours)([^a-z]|$)|(which|what|like|as|that)[ ]+(i|we)([''’‘ʻʼ]?m|[''’‘ʻʼ]?re|[ ]+am|[ ]+are)([ ]+(also|too|myself|ourselves|proudly|now))*[ ]*([^a-z ]|$)|(so|as)[ ]+(am|are)[ ]+(i|we)([^a-z]|$)))(?![^a-z0-9]{0,3}s?[^a-z0-9]{0,3}licen[cs])|[ -]+((a|an|my|our|the|all|any|valid|active|current|full|proper|required|necessary|appropriate|real|official|professional|state|california|ca|cslb|plumbing|plumber[''’‘ʻʼ]?s|electrical|electrician[''’‘ʻʼ]?s|hvac|contractor[''’‘ʻʼ]?s?|contracting|general|specialty|trade|master|journeyman|building|construction|own|roofing|roofer[''’‘ʻʼ]?s|landscaping|landscape|painting|concrete|carpentry|flooring|drywall|solar|pool|fencing|masonry|tile|tiling|glazing|insulation|welding|cabinet|demolition|refrigeration|remodeling|handyman|home|improvement|(class[^a-z0-9]{0,2})?((c[^a-z0-9]{0,2}[0-9]{1,2}|c[^a-z0-9]{0,2}[0-9oieas]{1,2})|b[^a-z0-9]{0,2}2|[ab]))[ ]+){0,4}licen[cs]es?(?![a-z])(?![^a-z0-9.!?;]{0,3}(#|num|no[^a-z]|nr[^a-z]|id[^a-z]|code|is[^a-z0-9]{1,3}[0-9#]|[0-9]{5})))(?![^.!?;:\n\r]*[?])(?![^.!?;\n\r]*(call|text|book|hire|contact|message|email|phone|ring|dm|choose|pick|calling|texting|booking|hiring|contacting|messaging|emailing|phoning|choosing|picking)[ ]+(me|us)([^a-z]|$))', ' x ', 'g'),
    '(^|[^a-z])(?=(work|employ|train|apprentic|helper|assistant|subcontract|partner|coordinat|collaborat|refer|send|sent|hired|recommend|suggest|pass))((?<!(^|[.!?;:•·|(\n\r\t‒–—―−]|[ ][-‐‑]+|[-‐‑]{2,})[^a-z0-9]*)|(?!(working|partnering|collaborating|coordinating|subcontracting|referring|sending)(([ ]*[,&/][ ]*|[ ]+)(?!(i|im|ive|we|they|you|he|she|it|who|which|that|where|when|whenever|while|because|since|so|but|if|as|until|after|before|unless|though|although|once)([^a-z]|$))(?!(and|or|plus|then|also|nor)[ ]+(is|was|has|have|had|makes|made|meant|gives|gave|saves|saved|can|could|will|would|should|must|feels|felt|keeps|kept|helps|helped|ensures|guarantees|brings|lets|beats|gets|got|offers|provides|delivers)(?![a-z]))[$#]?[a-z0-9''’‘ʻʼ]+([-.,][a-z0-9''’‘ʻʼ]+)*[+]?){1,14}[ ]+((is|was|has|have|had|makes|made|meant|gives|gave|saves|saved|can|could|will|would|should|must|feels|felt|keeps|kept|helps|helped|ensures|guarantees|brings|lets|beats|gets|got|offers|provides|delivers)(?![a-z])(?!([ ]+(?!(hiring|hire|hires|choosing|choose|chooses|calling|call|calls|booking|book|books|contacting|contact|picking|pick|using|use|trusting|trust|with|by|easy|easier|simple|simpler|affordable)([^a-z]|$))[$#]?[a-z0-9''’‘ʻʼ]+([-.,][a-z0-9''’‘ʻʼ]+)*[+]?){0,3}[ ]+(me|us|myself|ourselves|invaluable|rewarding|important|educational|eye[ -]?opening|privilege|honou?r|pleasure|humbling|inspiring|valuable|learning|experience)([^a-z]|$)(?![^.!?;\n\r]*(call|text|book|hire|contact|message|email|phone|ring|dm|choose|pick|calling|texting|booking|hiring|contacting|messaging|emailing|phoning|choosing|picking)[ ]+(me|us)([^a-z]|$)))|(means|mean|equals|equal)(?![a-z]))))(?<!(^|[^a-z])(you|you[''’‘ʻʼ]?(ll|re|d|ve))(([ \t]+|[ \t]*(\r\n|\n|\r)[ \t]*)(can|could|will|would|should|may|might|must|shall|get|gets|got|want|wants|need|needs|have|has|had|are|were|be|been|being|to|always|now|today|also|just|really|then|finally|still|truly|actually|easily|safely|directly|only|definitely|certainly|surely|absolutely|gonna|wanna|going|ready|able|free|welcome|lucky|deserve|deserves|love|loves|enjoy|enjoys|like|likes|prefer|prefers|appreciate|adore|start|begin|continue|try|expect|keep|keeps|soon|instantly|immediately|quickly|happily|gladly)){0,4}([ \t]+|[ \t]*(\r\n|\n|\r)[ \t]*))(?<!(((^|[.!?;:,…(\n\r"“”‒–—―−]|[ ][-‐‑]+)[^a-z0-9]*|(^|[^a-z])(and|so|then|but|or|because|cause|if|when|whenever|once|while|that|where|as|since|until|after|before|unless|plus|now|know|knew|promise|bet|guarantee|think|hope|believe|sure|swear)[ \t]+)(you|you[''’‘ʻʼ]?(ll|re|d|ve))|(^|[^a-z])(you[''’‘ʻʼ]?(ll|re|d|ve)|you(?=([ \t]+|[ \t]*(\r\n|\n|\r)[ \t]*)(will|would|can|could|should|may|might|must|shall)([^a-z]|$))))(([ \t]+|[ \t]*(\r\n|\n|\r)[ \t]*)(?!(i|im|ive|we|they|theyre|me|us|my|our)([^a-z]|$))[a-z0-9''’‘ʻʼ]+){0,4}([ \t]+|[ \t]*(\r\n|\n|\r)[ \t]*))(?<!(^|[^a-z])(imagine|picture|how[ ]+about|what[ ]+about|consider|try|means|mean|meant|meaning|equals)[ ]+)((working|worked|works|employed|trained|apprenticed|apprentice|helper|assistant|subcontracting|subcontracted|subcontractor|partnering|partnered|partners|coordinating|coordinated|coordinates|collaborating|collaborated|collaborates|referring|referred|refers|refer|sending|sends|sent)([ -]+(?!(done|performed|completed|installed|is|are|was|were)([^a-z]|$))[$]?[a-z0-9''’‘ʻʼ]+([,.][a-z0-9''’‘ʻʼ]+)*[+]?){0,4}[ -]+(alongside|under|with|for|to)|(hired|employed|trained|referred|recommended)[ -]+by|(pass|passes|passed|passing)([ -]+[$]?[a-z0-9''’‘ʻʼ]+([,.][a-z0-9''’‘ʻʼ]+)*[+]?){0,4}[ -]+(on|along|over)[ -]+to|(?<=(^|[^a-z])(i|we)([''’‘ʻʼ]?(d|ll))?([ ]+(always|usually|strongly|highly|would|will|can|also|then|just|only|gladly|happily|often|typically|generally))*[ ]+)(recommend|suggest)([ -]+(hiring|calling|using|finding|getting|contacting|choosing|consulting|going[ ]+with|working[ ]+with))?)[ -]+((several|various|other|local|large|small|general|licensed|bonded|insured|certified|qualified|experienced|reputable|established|trusted|master|journeyman|building|remodeling|construction|plumbing|electrical|roofing|hvac|home|many|big|and|or|the|your|their|our|an|my|a)([ ]*[,&/][ ]*|[ -]+)){0,6}(contract(ors|or|ing)|subcontract(ors|or)|plumbers?|electricians?|builders?|roofers?|carpenters?|technicians?|techs?|installers?|specialists?|tradesmen|tradespeople|tradespersons?|mechanics?|painters?|engineers?|architects?|inspectors?|landscapers?|welders?|masons?|framers?|(property[ -]+)?managers?|realtors?|agents?|professionals?|pros?|experts?|companies|company|firms?|crews?|teams?|businesses|business)([ -]+(companies|company|firms?|crews?|teams?|businesses|business))?(?![a-z])((([ ]*,)?[ ]+(and|or)[ -]+|[ ]*[&/][ ]*)((alongside|under|with|for|to)[ -]+)?((several|various|other|local|large|small|general|licensed|bonded|insured|certified|qualified|experienced|reputable|established|trusted|master|journeyman|building|remodeling|construction|plumbing|electrical|roofing|hvac|home|many|big|and|or|the|your|their|our|an|my|a)([ ]*[,&/][ ]*|[ -]+)){0,6}(contract(ors|or|ing)|subcontract(ors|or)|plumbers?|electricians?|builders?|roofers?|carpenters?|technicians?|techs?|installers?|specialists?|tradesmen|tradespeople|tradespersons?|mechanics?|painters?|engineers?|architects?|inspectors?|landscapers?|welders?|masons?|framers?|(property[ -]+)?managers?|realtors?|agents?|professionals?|pros?|experts?|companies|company|firms?|crews?|teams?|businesses|business)([ -]+(companies|company|firms?|crews?|teams?|businesses|business))?(?![a-z]))*(?![a-z]*[ ]*([,:(‒–—―−-]+[ ]*)?(like|such[ ]+as|just[ ]+like|that[''’‘ʻʼ]?s|namely)?[ ]*(me|us|myself|ourselves)([^a-z]|$))(?![ ]*[:=][ ]*(?!(i|we|you|they|it|this|that|these|those|please|no|not|so|and|but|or|if|when|for)([^a-z]|$))[a-z0-9])(?![^\n\r]*(^|[^a-z])(i|we)([''’‘ʻʼ]?(m|re)|[ ]+(am|are))([ ]+(also|too|now|myself|ourselves|already))*[ ]+(one|ones|among[ ]+them)([ ]+(too|also|myself|ourselves|of[ ]+them|as[ ]+well|now))*[ ]*([^a-z ]|$))(?![^.!?\n\r]*(^|[^a-z])((including|incl|like|such[ ]+as|namely|especially)[ ]+(me|us|myself|ourselves)([^a-z]|$)|(me|us|myself|ourselves)[ ]+included([^a-z]|$)|(that|this|which|who|what|it)([''’‘ʻʼ]?s|[ ]+is|[ ]+was|[ ]+would[ ]+be|[ ]+will[ ]+be)[ ]+(me|us|myself|ourselves|mine|ours)([^a-z]|$)|(which|what|like|as|that)[ ]+(i|we)([''’‘ʻʼ]?m|[''’‘ʻʼ]?re|[ ]+am|[ ]+are)([ ]+(also|too|myself|ourselves|proudly|now))*[ ]*([^a-z ]|$)|(so|as)[ ]+(am|are)[ ]+(i|we)([^a-z]|$)))(?!(([ ]*,[ ]*|[ ]*,?[ ]+(and|or|plus)[ -]+|[ ]*[&/][ ]*)((alongside|under|with|for|to)[ -]+)?((several|various|other|local|large|small|general|licensed|bonded|insured|certified|qualified|experienced|reputable|established|trusted|master|journeyman|building|remodeling|construction|plumbing|electrical|roofing|hvac|home|many|big|and|or|the|your|their|our|an|my|a)([ ]*[,&/][ ]*|[ -]+)){0,6}(contract(ors|or|ing)|subcontract(ors|or)|plumbers?|electricians?|builders?|roofers?|carpenters?|technicians?|techs?|installers?|specialists?|tradesmen|tradespeople|tradespersons?|mechanics?|painters?|engineers?|architects?|inspectors?|landscapers?|welders?|masons?|framers?|(property[ -]+)?managers?|realtors?|agents?|professionals?|pros?|experts?|companies|company|firms?|crews?|teams?|businesses|business)([ -]+(companies|company|firms?|crews?|teams?|businesses|business))?(?![a-z]))*([ ]+(?!(and|or|plus|then|also|nor|but|so|i|im|ive|we|they|you|he|she|it|who|which|that|where|when|whenever|while|because|since|if|as|until|after|before|unless|though|although|once)([^a-z]|$))[$#]?[a-z0-9''’‘ʻʼ]+([-.,][a-z0-9''’‘ʻʼ]+)*[+]?){0,6}[ ]+((is|was|has|have|had|makes|made|meant|gives|gave|saves|saved|can|could|will|would|should|must|feels|felt|keeps|kept|helps|helped|ensures|guarantees|brings|lets|beats|gets|got|offers|provides|delivers)(?![a-z])(?!([ ]+(?!(hiring|hire|hires|choosing|choose|chooses|calling|call|calls|booking|book|books|contacting|contact|picking|pick|using|use|trusting|trust|with|by|easy|easier|simple|simpler|affordable)([^a-z]|$))[$#]?[a-z0-9''’‘ʻʼ]+([-.,][a-z0-9''’‘ʻʼ]+)*[+]?){0,3}[ ]+(me|us|myself|ourselves|invaluable|rewarding|important|educational|eye[ -]?opening|privilege|honou?r|pleasure|humbling|inspiring|valuable|learning|experience)([^a-z]|$)(?![^.!?;\n\r]*(call|text|book|hire|contact|message|email|phone|ring|dm|choose|pick|calling|texting|booking|hiring|contacting|messaging|emailing|phoning|choosing|picking)[ ]+(me|us)([^a-z]|$)))|(means|mean|equals|equal)(?![a-z])))(?![^.!?;:\n\r]*[?])', ' x ', 'g'),
    '((?=(work|partner|coordinate|collaborate|subcontract)[ -])(?<!(^|[^a-z])(you|you[''’‘ʻʼ]?(ll|re|d|ve))(([ \t]+|[ \t]*(\r\n|\n|\r)[ \t]*)(can|could|will|would|should|may|might|must|shall|get|gets|got|want|wants|need|needs|have|has|had|are|were|be|been|being|to|always|now|today|also|just|really|then|finally|still|truly|actually|easily|safely|directly|only|definitely|certainly|surely|absolutely|gonna|wanna|going|ready|able|free|welcome|lucky|deserve|deserves|love|loves|enjoy|enjoys|like|likes|prefer|prefers|appreciate|adore|start|begin|continue|try|expect|keep|keeps|soon|instantly|immediately|quickly|happily|gladly)){0,4}([ \t]+|[ \t]*(\r\n|\n|\r)[ \t]*))(?<!(((^|[.!?;:,…(\n\r"“”‒–—―−]|[ ][-‐‑]+)[^a-z0-9]*|(^|[^a-z])(and|so|then|but|or|because|cause|if|when|whenever|once|while|that|where|as|since|until|after|before|unless|plus|now|know|knew|promise|bet|guarantee|think|hope|believe|sure|swear)[ \t]+)(you|you[''’‘ʻʼ]?(ll|re|d|ve))|(^|[^a-z])(you[''’‘ʻʼ]?(ll|re|d|ve)|you(?=([ \t]+|[ \t]*(\r\n|\n|\r)[ \t]*)(will|would|can|could|should|may|might|must|shall)([^a-z]|$))))(([ \t]+|[ \t]*(\r\n|\n|\r)[ \t]*)(?!(i|im|ive|we|they|theyre|me|us|my|our)([^a-z]|$))[a-z0-9''’‘ʻʼ]+){0,4}([ \t]+|[ \t]*(\r\n|\n|\r)[ \t]*))((?<=(^|[^a-z])(i|we|they)([''’‘ʻʼ]?(ll|d|ve|re|m))?(([ ]*[,&/][ ]*|[ ]+)[a-z0-9''’‘ʻʼ]+){0,12}([ ]*[,&/][ ]*|[ ]+))|(?<=(^|[^a-z])((happy|glad|willing|able|pleased|proud|eager)[ ]+to|let[ ]+(me|us))[ ]+))(work|partner|coordinate|collaborate|subcontract)|(?=send[ -])(?<=[a-z0-9''’‘ʻʼ,][ ]+)(?<!(^|[^a-z])(and|or)[ ]+)(?<!(^|[.!?;:•·|(\n\r\t‒–—―−]|[ ][-‐‑]+|[-‐‑]{2,})[^a-z0-9]*(please|always|just|simply|then|now|today|only)[ ]+)send)([ -]+(?!(done|performed|completed|installed|is|are|was|were)([^a-z]|$))[$]?[a-z0-9''’‘ʻʼ]+([,.][a-z0-9''’‘ʻʼ]+)*[+]?){0,4}[ -]+(alongside|under|with|for|to)[ -]+((several|various|other|local|large|small|general|licensed|bonded|insured|certified|qualified|experienced|reputable|established|trusted|master|journeyman|building|remodeling|construction|plumbing|electrical|roofing|hvac|home|many|big|and|or|the|your|their|our|an|my|a)([ ]*[,&/][ ]*|[ -]+)){0,6}(contract(ors|or|ing)|subcontract(ors|or)|plumbers?|electricians?|builders?|roofers?|carpenters?|technicians?|techs?|installers?|specialists?|tradesmen|tradespeople|tradespersons?|mechanics?|painters?|engineers?|architects?|inspectors?|landscapers?|welders?|masons?|framers?|(property[ -]+)?managers?|realtors?|agents?|professionals?|pros?|experts?|companies|company|firms?|crews?|teams?|businesses|business)([ -]+(companies|company|firms?|crews?|teams?|businesses|business))?(?![a-z])((([ ]*,)?[ ]+(and|or)[ -]+|[ ]*[&/][ ]*)((alongside|under|with|for|to)[ -]+)?((several|various|other|local|large|small|general|licensed|bonded|insured|certified|qualified|experienced|reputable|established|trusted|master|journeyman|building|remodeling|construction|plumbing|electrical|roofing|hvac|home|many|big|and|or|the|your|their|our|an|my|a)([ ]*[,&/][ ]*|[ -]+)){0,6}(contract(ors|or|ing)|subcontract(ors|or)|plumbers?|electricians?|builders?|roofers?|carpenters?|technicians?|techs?|installers?|specialists?|tradesmen|tradespeople|tradespersons?|mechanics?|painters?|engineers?|architects?|inspectors?|landscapers?|welders?|masons?|framers?|(property[ -]+)?managers?|realtors?|agents?|professionals?|pros?|experts?|companies|company|firms?|crews?|teams?|businesses|business)([ -]+(companies|company|firms?|crews?|teams?|businesses|business))?(?![a-z]))*(?![a-z]*[ ]*([,:(‒–—―−-]+[ ]*)?(like|such[ ]+as|just[ ]+like|that[''’‘ʻʼ]?s|namely)?[ ]*(me|us|myself|ourselves)([^a-z]|$))(?![ ]*[:=][ ]*(?!(i|we|you|they|it|this|that|these|those|please|no|not|so|and|but|or|if|when|for)([^a-z]|$))[a-z0-9])(?![^\n\r]*(^|[^a-z])(i|we)([''’‘ʻʼ]?(m|re)|[ ]+(am|are))([ ]+(also|too|now|myself|ourselves|already))*[ ]+(one|ones|among[ ]+them)([ ]+(too|also|myself|ourselves|of[ ]+them|as[ ]+well|now))*[ ]*([^a-z ]|$))(?![^.!?\n\r]*(^|[^a-z])((including|incl|like|such[ ]+as|namely|especially)[ ]+(me|us|myself|ourselves)([^a-z]|$)|(me|us|myself|ourselves)[ ]+included([^a-z]|$)|(that|this|which|who|what|it)([''’‘ʻʼ]?s|[ ]+is|[ ]+was|[ ]+would[ ]+be|[ ]+will[ ]+be)[ ]+(me|us|myself|ourselves|mine|ours)([^a-z]|$)|(which|what|like|as|that)[ ]+(i|we)([''’‘ʻʼ]?m|[''’‘ʻʼ]?re|[ ]+am|[ ]+are)([ ]+(also|too|myself|ourselves|proudly|now))*[ ]*([^a-z ]|$)|(so|as)[ ]+(am|are)[ ]+(i|we)([^a-z]|$)))(?![^.!?;:\n\r]*[?])', ' x ', 'g'),
    '(^|[^a-z])((?<!(^|[^a-z])(if|when|whenever)((([ \t]*[,&/][ \t]*|[ \t]+)|[ \t]*(\r\n|\n|\r)[ \t]*)[$#]?[a-z0-9''’‘ʻʼ]+([-.,][a-z0-9''’‘ʻʼ]+)*[+]?(([ \t]*[,&/][ \t]*|[ \t]+)[$#]?[a-z0-9''’‘ʻʼ]+([-.,][a-z0-9''’‘ʻʼ]+)*[+]?){0,7}([ \t]*[,&/][ \t]*|[ \t]+)|(([ \t]*[,&/][ \t]*|[ \t]+)|[ \t]*(\r\n|\n|\r)[ \t]*)))|(?=[^.!?;,\n\r]*(,|(required|needed|necessary|licen[cs]es?|contractors?|plumbers?|electricians?|pros?|professionals?|one))[ ]*(then[ ]+|so[ ]+)?(((i|we)([''’‘ʻʼ]?(ll|d))?([ ]+(will|would|always|just|simply|gladly|happily|usually|then|also|can|must|only))*[ ]+|(i|we)([''’‘ʻʼ]?(m|re)|[''’‘ʻʼ]?(ll|d)[ ]+be|[ ]+(am|are|will[ ]+be|would[ ]+be))([ ]+(always|more[ ]+than|very|so|really|also))*[ ]+(happy|glad|willing|pleased)[ ]+to[ ]+)((refer|refers|decline|declines)(?![a-z])|(send|sends|pass|passes)[ ]+(it|them|the[ ]+job|the[ ]+work|those|that|these|such[ ]+jobs|you|clients|customers)[ ]+(on|along|out|over|to)(?![a-z])|(recommend|recommends)[ ]+(a|an|another|one|someone|hiring[ ]+(a|an|another|someone))(?![a-z])|(let|lets)[ ]+you[ ]+know[ ]*(?=[.!;]|$)|(hand|hands)[ ]+(it|them|the[ ]+job|the[ ]+work|those|that|these|such[ ]+jobs)[ ]+(off|over)|(turn|turns)[ ]+(it|them|the[ ]+job|the[ ]+work|those|that|these|such[ ]+jobs)[ ]+down|(bring|brings|call|calls)[ ]+in[ ]+(a|an|another)[ ]|(won[''’‘ʻʼ]?t|wont|can[''’‘ʻʼ]?t|cant|cannot|can[ ]+not|don[''’‘ʻʼ]?t|dont|do[ ]+not|will[ ]+not|never)[ ]+(take|do|accept|handle|perform|bid|quote|touch|offer|work)([ ]+(the|that|this|such|those|these|it|them|on|any|kind|kinds|type|types|of|jobs?|work|projects?|myself|ourselves|at|all|anymore|either|personally|one|ones))+[ ]*(?=[.!;,)]|$))(?![^.!?\n\r]*(^|[^a-z])(me|us|mine|ours|(to|for|with|from|by)[ ]+(myself|ourselves)|(my|our)([ ]+own)?[ ]+(company|business|team|crew|shop|office|staff|people|guys|employees|workers|techs?|technicians?|partners?|firm|outfit|brand|website|site|page|number|line|services?|place))([^a-z]|$))|(i[''’‘ʻʼ]?m|i[ ]+am|we[''’‘ʻʼ]?re|we[ ]+are)[ ]+not[ ]+(your|the[ ]+right|the[ ]+one|licensed|able|allowed|qualified|a[ ]+fit|the[ ]+pro|the[ ]+person|the[ ]+guy|for[ ]+you)(?![a-z])(?![^.!?\n\r]*(^|[^a-z])(me|us|mine|ours|(to|for|with|from|by)[ ]+(myself|ourselves)|(my|our)([ ]+own)?[ ]+(company|business|team|crew|shop|office|staff|people|guys|employees|workers|techs?|technicians?|partners?|firm|outfit|brand|website|site|page|number|line|services?|place))([^a-z]|$))|(please[ ]+)?(hire|call|find|use|choose|contact|ask|get)[ ]+(someone[ ]+else|another[ ]|a[ ]+licensed[ ]|a[ ]+contractor|an[ ]+electrician|a[ ]+plumber)(?![^.!?\n\r]*(^|[^a-z])(me|us|mine|ours|(to|for|with|from|by)[ ]+(myself|ourselves)|(my|our)([ ]+own)?[ ]+(company|business|team|crew|shop|office|staff|people|guys|employees|workers|techs?|technicians?|partners?|firm|outfit|brand|website|site|page|number|line|services?|place))([^a-z]|$))|(you[''’‘ʻʼ]?ll[ ]+|you[ ]+will[ ]+)?need[ ]+(someone[ ]+else|another[ ]+(pro|contractor|plumber|electrician|company|business))(?![^.!?\n\r]*(^|[^a-z])(me|us|mine|ours|(to|for|with|from|by)[ ]+(myself|ourselves)|(my|our)([ ]+own)?[ ]+(company|business|team|crew|shop|office|staff|people|guys|employees|workers|techs?|technicians?|partners?|firm|outfit|brand|website|site|page|number|line|services?|place))([^a-z]|$))))(?![^.!?;\n\r]*(call|text|book|hire|contact|message|email|phone|ring|dm|choose|pick|calling|texting|booking|hiring|contacting|messaging|emailing|phoning|choosing|picking)[ ]+(me|us)([^a-z]|$)))(an?[ -]+)?((several|various|other|local|large|small|general|licensed|bonded|insured|certified|qualified|experienced|reputable|established|trusted|master|journeyman|building|remodeling|construction|plumbing|electrical|roofing|hvac|home|many|big|and|or|the|your|their|our|an|my|a)([ ]*[,&/][ ]*|[ -]+)){0,4}(contract(ors|or|ing)|subcontract(ors|or)|plumbers?|electricians?|builders?|roofers?|carpenters?|technicians?|techs?|installers?|specialists?|tradesmen|tradespeople|tradespersons?|mechanics?|painters?|engineers?|architects?|inspectors?|landscapers?|welders?|masons?|framers?|(property[ -]+)?managers?|realtors?|agents?|professionals?|pros?|experts?|companies|company|firms?|crews?|teams?|businesses|business)([ -]+(companies|company|firms?|crews?|teams?|businesses|business))?(?![a-z])[ -]+((is|are)[ -]+((not|isn[''’‘ʻʼ]?t|aren[''’‘ʻʼ]?t)[ -]+)?(required|needed|necessary)|(not|isn[''’‘ʻʼ]?t|aren[''’‘ʻʼ]?t)[ -]+(required|needed|necessary)|(required|necessary)(?=[ ]+(for|by|on|when|if|in|above|over)([^a-z]|$)))(?![^.!?;:\n\r]*[?])(?![^.!?;\n\r]*(call|text|book|hire|contact|message|email|phone|ring|dm|choose|pick|calling|texting|booking|hiring|contacting|messaging|emailing|phoning|choosing|picking)[ ]+(me|us)([^a-z]|$))', ' x ', 'g'),
    '(contract(ors|or)([''’]?s)?[ -]?(grade|quality|pricing|prices|price|discounts|discount|rates|rate|packs|pack|bags|bag|welcome|supplies|supply|referrals|referral|recommendations|recommendation)|((licensed|bonded|insured|general|local|trusted|reputable|qualified)([ ]*[,&/][ ]*|[ -]+(and|or)[ -]+|[ -]+)){1,3}contract(ors|or)([''’]?s)?[ -]?(referrals|referral|recommendations|recommendation))', ' x ', 'g'),
    '(than|unlike|instead[ -]+of)[ -]+((your|any|big|large|general|licensed|the|an|a)[ -]+){0,3}contract(ors|or|ing)', ' x ', 'g');
$$;

create or replace function public.license_claim_text(t text) returns boolean
language sql immutable set search_path = public as $$
  select coalesce(bool_or(public.claim_strip(x) ~ '((^|[^a-z])l[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*i[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*c[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*e[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*n[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*[cs][-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*e[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*d([^a-z]|$)|(^|[^a-z])b[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*o[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*n[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*d[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*e[-._''’‘ʻʼ*~+=:/‐‑‒–—―−·•‧∙]*d([^a-z]|$)|c[^a-z0-9]*s[^a-z0-9]*l[^a-z0-9]*b|(^|[^a-z]|ca)(l[i1!|]c|l[^a-z0-9]{1,2}[i1!|][^a-z0-9]{1,2}c)([^a-z]|$)|(^|[^a-z]|ca)l[i1!|]c(no|nr|nbr|num|numb|number|id)s?([^a-z]|$)|(?<!(^|[^a-z])(your|their|his|her|whose)[ ]+)contract(ors|or)[^a-z0-9]{0,3}s?[^a-z0-9]{0,3}licen[cs]es?(?![a-z])(?![ -]+((application|applications|applied|applicant|applicants|applying|exam|exams|test|tests|course|courses|classes|pending|soon|in[ ]+progress|in[ ]+process|process|processing|renewal|suspended|revoked|expired|lapsed|inactive)([^a-z]|$)|class(?![^a-z0-9]{0,3}([ab]|c[^a-z0-9]{0,2}[0-9]{1,2})([^a-z0-9]|$))([^a-z]|$)))|licen[cs]e([^a-z0-9]{0,3}((is|id|no|number|nr|code)[^a-z0-9]{0,3}){0,2}(#|num|[0-9])|[ ]+no[.#])|(?<!(business|drivers?|driver[''’‘ʻʼ]s|commercial|cdl|truck|trucking|motorcycle|chauffeur|city|county|sellers?|seller[''’‘ʻʼ]s|resale|pet|fishing|hunting|marriage|liquor|cosmetology|estate|food|vendors?|boat)[ -]+)licen[cs]e[^a-z0-9]{0,3}(class[^a-z0-9]{0,3})?(c[^a-z0-9]{0,2}[0-9]{1,2}|b[^a-z0-9]{0,2}2|[ab](?=[^a-z0-9]{0,4}(#|no|num|[0-9])))(?![a-z0-9])(?![^a-z0-9]{1,3}((is|are|was|were|has|have|had|been|being|got|gets|still|now|currently|recently|just)[ ]+){0,3}(application|applications|applied|applicant|applicants|applying|exam|exams|test|tests|course|courses|class|classes|pending|soon|in[ ]+progress|in[ ]+process|process|processing|renewal|suspended|revoked|expired|lapsed|inactive|cancell?ed|canceled|denied|invalid|(not|no[ ]+longer|never)([ ]+been)?[ ]+(active|current|valid|renewed|issued))([^a-z]|$))|(?<!(business|drivers?|driver[''’‘ʻʼ]s|commercial|cdl|truck|trucking|motorcycle|chauffeur|city|county|sellers?|seller[''’‘ʻʼ]s|resale|pet|fishing|hunting|marriage|liquor|cosmetology|estate|food|vendors?|boat)[ -]+)licen[cs]e[^a-z0-9]{0,3}class[^a-z0-9]{0,3}(b|a(?=[^a-z0-9]*([.,;!:)]|$)))(?![a-z0-9])(?![^a-z0-9]{1,3}((is|are|was|were|has|have|had|been|being|got|gets|still|now|currently|recently|just)[ ]+){0,3}(application|applications|applied|applicant|applicants|applying|exam|exams|test|tests|course|courses|class|classes|pending|soon|in[ ]+progress|in[ ]+process|process|processing|renewal|suspended|revoked|expired|lapsed|inactive|cancell?ed|canceled|denied|invalid|(not|no[ ]+longer|never)([ ]+been)?[ ]+(active|current|valid|renewed|issued))([^a-z]|$))|(^|[^a-z])(?<!(business|drivers?|driver[''’‘ʻʼ]s|commercial|cdl|truck|trucking|motorcycle|chauffeur|city|county|sellers?|seller[''’‘ʻʼ]s|resale|pet|fishing|hunting|marriage|liquor|cosmetology|estate|food|vendors?|boat)[ -]+)licen[cs]e[ -]?holders?([^a-z]|$)|(^|[^a-z0-9])(?<!((^|[^a-z])(for|toward|towards|get|getting|obtain|obtaining|earn|earning|pursue|pursuing|apply|applying|study|studying|without|need|needs|needed|needing|require|requires|required|requiring|lack|lacks|lacking|no|not|never|until|once|after|before|on|about|whether)([ ]+(a|an|the|my|our|your|their|his|her))?([ ]+(california|ca|state|valid|proper|separate|new|own))?|(business|drivers?|driver[''’‘ʻʼ]s|commercial|cdl|truck|trucking|motorcycle|chauffeur|city|county|sellers?|seller[''’‘ʻʼ]s|resale|pet|fishing|hunting|marriage|liquor|cosmetology|estate|food|vendors?|boat))[ -]+)(class[^a-z0-9]{0,3}(c[^a-z0-9]{0,2}[0-9]{1,2}|b[^a-z0-9]{0,2}2|[ab])|c[^a-z0-9]{0,2}[0-9]{1,2}|b[^a-z0-9]{0,2}2)[^a-z0-9]{0,3}licen[cs]es?(?![a-z])(?![^a-z0-9]{1,3}((is|are|was|were|has|have|had|been|being|got|gets|still|now|currently|recently|just)[ ]+){0,3}(application|applications|applied|applicant|applicants|applying|exam|exams|test|tests|course|courses|class|classes|pending|soon|in[ ]+progress|in[ ]+process|process|processing|renewal|suspended|revoked|expired|lapsed|inactive|cancell?ed|canceled|denied|invalid|(not|no[ ]+longer|never)([ ]+been)?[ ]+(active|current|valid|renewed|issued))([^a-z]|$))|(^|[^a-z])(?<!(business|drivers?|driver[''’‘ʻʼ]s|commercial|cdl|truck|trucking|motorcycle|chauffeur|city|county|sellers?|seller[''’‘ʻʼ]s|resale|pet|fishing|hunting|marriage|liquor|cosmetology|estate|food|vendors?|boat)[ -]+)(?<!(^|[^a-z])(your|their|his|her|its|whose|someone[''’‘ʻʼ]?s|anyone[''’‘ʻʼ]?s|any|every|each|the|a|an)([ ]+[a-z0-9''’‘ʻʼ-]+){0,2}[ ]+)licen[cs]es?([^a-z0-9]{1,3}(class[^a-z0-9]{0,3})?(c[^a-z0-9]{0,2}[0-9]{1,2}|b[^a-z0-9]{0,2}2|[ab]))?([ ]+(status|standing))?([ ]+(is|are|was|remains|stays|has[ ]+been|have[ ]+been|shows|reads)[ ]+|[ ]*[:‒–—―−-][ ]*|[ ]+)((still|fully|always|currently|now)[ ]+)?(active|current|valid|in[ -]+good[ -]+standing|up[ -]+to[ -]+date|renewed|clear|clean|verified)([^a-z]|$)|(^|[.!?;:•·|/,(\n\r\t‒–—―−]|[ ][-‐‑]+|[-‐‑]{2,})[^a-z0-9]*(active|current|valid)[ ]+((a|an|my|our|the|all|any|valid|active|current|full|proper|required|necessary|appropriate|real|official|professional|state|california|ca|cslb|plumbing|plumber[''’‘ʻʼ]?s|electrical|electrician[''’‘ʻʼ]?s|hvac|contractor[''’‘ʻʼ]?s?|contracting|general|specialty|trade|master|journeyman|building|construction|own|roofing|roofer[''’‘ʻʼ]?s|landscaping|landscape|painting|concrete|carpentry|flooring|drywall|solar|pool|fencing|masonry|tile|tiling|glazing|insulation|welding|cabinet|demolition|refrigeration|remodeling|handyman|home|improvement|(class[^a-z0-9]{0,2})?(c[^a-z0-9]{0,2}[0-9]{1,2}|b[^a-z0-9]{0,2}2|[ab]))[ ]+){0,4}licen[cs]es?(?![a-z])(?![ -]+((application|applications|applied|applicant|applicants|applying|exam|exams|test|tests|course|courses|classes|pending|soon|in[ ]+progress|in[ ]+process|process|processing|renewal|suspended|revoked|expired|lapsed|inactive)([^a-z]|$)|class(?![^a-z0-9]{0,3}([ab]|c[^a-z0-9]{0,2}[0-9]{1,2})([^a-z0-9]|$))([^a-z]|$)))|((^|[^a-z0-9])(c[^a-z0-9]{0,2}[0-9]{1,2}|b[^a-z0-9]{0,2}2|class[^a-z0-9]{0,3}[a-d]([^a-z0-9]{0,2}[0-9]{1,2})?)[^a-z0-9]{1,6}(no[^a-z0-9]{0,4})?[0-9]{5,8}([^0-9]|$)|(^|[^a-z0-9])[ab][^a-z0-9]{0,3}(#[^a-z0-9]{0,4}|no[^a-z0-9]{0,4})[0-9]{5,8}([^0-9]|$))|((^|[^a-z])(i|we)([''’‘ʻʼ]?(ve|d|ll|m|re))?([ ]+(also|already|currently|still|now|do|really|actually|fully|proudly|always|personally|each|am|are))*[ ]+(have[ ]+(got|earned|obtained|held|had)|have|hold|held|had|holding|carry|carried|carrying|possess|possessing|own|owning|got|earned|obtained|maintain|keep)|(^|[.!?;:•·|(\n\r\t‒–—―−]|[ ][-‐‑]+|[-‐‑]{2,})[^a-z0-9]*(have|hold|holding|having|carry|carrying|possess|possessing|own|owning))[ ]+((a|an|my|our|the|all|any|valid|active|current|full|proper|required|necessary|appropriate|real|official|professional|state|california|ca|cslb|plumbing|plumber[''’‘ʻʼ]?s|electrical|electrician[''’‘ʻʼ]?s|hvac|contractor[''’‘ʻʼ]?s?|contracting|general|specialty|trade|master|journeyman|building|construction|own|roofing|roofer[''’‘ʻʼ]?s|landscaping|landscape|painting|concrete|carpentry|flooring|drywall|solar|pool|fencing|masonry|tile|tiling|glazing|insulation|welding|cabinet|demolition|refrigeration|remodeling|handyman|home|improvement|(class[^a-z0-9]{0,2})?(c[^a-z0-9]{0,2}[0-9]{1,2}|b[^a-z0-9]{0,2}2|[ab]))[ ]+){0,6}licen[cs]es?(?![a-z])(?![ -]+((application|applications|applied|applicant|applicants|applying|exam|exams|test|tests|course|courses|classes|pending|soon|in[ ]+progress|in[ ]+process|process|processing|renewal|suspended|revoked|expired|lapsed|inactive)([^a-z]|$)|class(?![^a-z0-9]{0,3}([ab]|c[^a-z0-9]{0,2}[0-9]{1,2})([^a-z0-9]|$))([^a-z]|$)))|(^|[.!?;:•·|/,(\n\r\t‒–—―−]|[ ][-‐‑]+|[-‐‑]{2,})[^a-z0-9]*((a|an|the|my|our|their|his|her|any|another|each|every|one)[ ]+)?(contract(ors|or)(?!([''’‘ʻʼ]?s)?[ -]licen[cs])(?![ ]+(is|are|was|were|will|would|can|could|should|must|may|might|handles|handle|does|do|did|takes|take|gets|get|needs|need|pulls|pull|has|have|had|comes|come|helps|help|steps|step|deals|deal|manages|manage|oversees|oversee|covers|cover|performs|perform|signs|sign|holds|hold)([^a-z]|$))|contracting)([^a-z]|$)|(^|[.!?;:•·|/,(\n\r\t‒–—―−]|[ ][-‐‑]+|[-‐‑]{2,})[^a-z0-9]*(?!(a|an|the|my|our|their|his|her|any|another|each|every|one)[ ]+contract)([a-z''’-]+[ ]+){1,2}(contract(ors|or)(?!([''’‘ʻʼ]?s)?[ -]licen[cs])|contracting)([^a-z]|$)|(^|[^a-z])(i[''’]?m|i[ ]+am|we[''’]?re|we[ ]+are|i[''’]?ve[ ]+been|we[''’]?ve[ ]+been|i[ ]+have[ ]+been|we[ ]+have[ ]+been|your|as[ ]+an?|work[ ]+as[ ]+an?|working[ ]+as[ ]+an?)[ ]+((an?|the|your)[ ]+)?([a-z0-9''’-]+[ ]+){0,3}(contract(ors|or)(?!([''’‘ʻʼ]?s)?[ -]licen[cs])|contracting|licen[cs]e[ -]?holders?)([^a-z]|$))'), false)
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
                    where (ins or not coalesce(k.x = any (old.skills), false)) and public.lookalike_letters(k.x))
     or (ins or new.area is distinct from old.area) and public.lookalike_letters(new.area) then
    raise exception 'look-alike letters';
  end if;
  if (ins or new.display_name is distinct from old.display_name) and public.license_claim(new.display_name) then
    raise exception 'license claim: name';
  end if;
  if (ins or new.slug is distinct from old.slug) and public.license_claim(new.slug) then
    raise exception 'license claim: handle';
  end if;
  -- Languages list only languages, licensed or not: no license words and no letters that only look Latin (only new
  -- entries are checked, like skills).
  if (ins or new.languages is distinct from old.languages)
     and exists (select 1 from unnest(new.languages) as k(x)
                 where (ins or not coalesce(k.x = any (old.languages), false))
                   and (public.license_claim(k.x) or public.lookalike_letters(k.x))) then
    raise exception 'license claim: languages';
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
  -- Only skills that are new are checked (an older one stays, like an older description); coalesce keeps a new
  -- skill checked when the old list has an empty (NULL) entry.
  if (ins or new.bio is distinct from old.bio) and public.license_claim_text(new.bio)
     or (ins or new.experience is distinct from old.experience) and public.license_claim_text(new.experience)
     or (ins or new.skills is distinct from old.skills)
        and exists (select 1 from unnest(new.skills) as k(x)
                    where (ins or not coalesce(k.x = any (old.skills), false)) and public.license_claim_text(k.x))
     or (ins or new.area is distinct from old.area) and public.license_claim_text(new.area) then
    raise exception 'license claim: text';
  end if;
  return new;
end;
$$;
drop trigger if exists pros_claim_guard on public.pros;
create trigger pros_claim_guard
  before insert or update of display_name, business_name, slug, custom_trade, bio, experience, skills, area, languages on public.pros
  for each row execute function public.pros_claim_guard();

-- The short address (pros.slug) is printed on business cards and QR codes. A pro changes it only with set_handle,
-- which keeps the old address working and checks that the new one is free, not reserved and in plain letters; a direct
-- write through the API skipped all that (an address with letters that only look Latin on the card, or another pro's
-- old address, which then led their printed cards to someone else). A new profile gets an address made from the name:
-- plain letters, digits and dashes, and never another pro's old address (the site then tries another ending).
-- An address is locked while it is checked and taken (here and in set_handle), so a profile made at the same moment
-- cannot take an address another pro is just leaving (it would not see the old address yet). A change locks both
-- addresses, the new one and the one left (it becomes an old address), in the same fixed order as set_handle: also when
-- the admin writes the column directly.
-- An insert for a profile that already exists (an upsert through the API) is not a new profile: its row is locked first
-- (the order set_handle uses: row, then addresses), and it becomes an update (checked as one) or fails. If the row is
-- being deleted at that moment, this waits; once it is gone, the insert is checked as a new profile.
-- One letter or a word the site uses itself (search, help...) does not work as a short address: refused like a taken
-- address, so a new profile gets another ending (the site tries again).
create or replace function public.is_reserved_handle(h text) returns boolean language sql immutable as $$
  select h = any (array['search','companies','company','pro','online','ask','login','join','account','business','admin','messages',
    'invoice','book','rules','api','auth','lang','invite','about','help','support','privacy','terms','contact','blog','pros','novafides',
    'www','app','static','assets','public','settings','signup','signin','logout','dashboard','map','card','cards','qr','new','edit',
    -- every page of the site (also the newer ones) and a few it may get, so no short address hides one
    'callback','client','clients','community','compare','demo','feed','friends','lounge','mode','my-home','my-pros','near','neighbors',
    'orders','photo','photos','projects','questions','services','social','geo','error','not-found','sitemap','robots','manifest','favicon',
    'home','jobs','job','pricing','faq','explore','notifications','inbox','profile','profiles','user','users','team','teams','pay',
    'payments','billing','checkout','invoices','quote','quotes','reviews','review','verify','report','reports','safety','security',
    'legal','cookies','status','careers','press','partners','webhook','webhooks','oauth','sso','mail','email','media','images','img',
    'uploads','files','cdn','office','tech','techs','technicians','booking','bookings','calendar','schedule','license','licenses','cslb']);
$$;

-- A deleted profile's short addresses stay taken without a pro (retired): printed cards and QR codes with them must not
-- lead to someone else later. They lead nowhere (the page says it was not found). The address is locked like in the
-- checks of a new or changed address (pros_slug_guard, set_handle): a new profile taking it at the same moment waits
-- until the delete is done and then finds it retired.
alter table public.pro_handles alter column pro_id drop not null;
alter table public.pro_handles drop constraint if exists pro_handles_pro_id_fkey;
alter table public.pro_handles add constraint pro_handles_pro_id_fkey foreign key (pro_id) references public.pros (id) on delete set null;
create or replace function public.pros_retire_handle() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('nf_handle:' || old.slug));
  insert into public.pro_handles (handle, pro_id) values (old.slug, old.id) on conflict (handle) do nothing;
  return old;
end;
$$;
drop trigger if exists pros_retire_handle on public.pros;
create trigger pros_retire_handle before delete on public.pros for each row execute function public.pros_retire_handle();

create or replace function public.pros_slug_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.slug is not distinct from old.slug then return new; end if;
  if tg_op = 'INSERT' then
    perform 1 from public.pros where id = new.id for update;
    if found then return new; end if;
  end if;
  if new.slug is null or new.slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(new.slug) > 80 then
    raise exception 'handle: letters, digits or dashes';
  end if;
  if char_length(new.slug) < 2 or public.is_reserved_handle(new.slug) then
    raise exception using errcode = 'unique_violation',
      message = 'duplicate key value violates unique constraint "pros_slug_key" (a reserved or too short address)';
  end if;
  if tg_op = 'UPDATE' then
    perform pg_advisory_xact_lock(least(hashtext('nf_handle:' || new.slug), hashtext('nf_handle:' || old.slug)));
    perform pg_advisory_xact_lock(greatest(hashtext('nf_handle:' || new.slug), hashtext('nf_handle:' || old.slug)));
  else
    perform pg_advisory_xact_lock(hashtext('nf_handle:' || new.slug));
  end if;
  if exists (select 1 from public.pro_handles h where h.handle = new.slug and h.pro_id is distinct from new.id) then
    raise exception using errcode = 'unique_violation',
      message = 'duplicate key value violates unique constraint "pros_slug_key" (an old short address of another pro)';
  end if;
  -- set_handle runs as its owner; a signed-in pro writing the column directly is refused (the admin may).
  if tg_op = 'UPDATE' and current_user in ('authenticated', 'anon') and not public.is_admin() then
    raise exception 'handle: change it with set_handle';
  end if;
  return new;
end;
$$;
drop trigger if exists pros_slug_guard on public.pros;
create trigger pros_slug_guard before insert or update of slug on public.pros
  for each row execute function public.pros_slug_guard();

-- An address changed another way than set_handle (the admin may write it directly): the address the pro leaves keeps
-- leading to them, like with set_handle, so nobody else can take it (their printed cards and QR codes use it).
create or replace function public.pros_slug_keep_old() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.pro_handles (handle, pro_id) values (old.slug, new.id) on conflict (handle) do nothing;
  delete from public.pro_handles where handle = new.slug and pro_id = new.id;
  return null;
end;
$$;
drop trigger if exists pros_slug_keep_old on public.pros;
create trigger pros_slug_keep_old after update of slug on public.pros
  for each row when (old.slug is distinct from new.slug) execute function public.pros_slug_keep_old();

-- set_handle (0009) as before, with the pro's row and both addresses locked first (in a fixed order, so two changes
-- never wait for each other): the one the pro leaves (it becomes an old address) and the new one.
create or replace function public.set_handle(new_handle text) returns text
language plpgsql security definer set search_path = public as $$
declare h text := lower(trim(new_handle)); cur text;
begin
  if h !~ '^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$' or h like '%--%' then raise exception 'handle: 3-30 letters, digits or dashes'; end if;
  if public.is_reserved_handle(h) then raise exception 'handle: this address is reserved'; end if;
  select slug into cur from public.pros where id = auth.uid() for update;
  if cur is null then raise exception 'not a pro'; end if;
  if h = cur then return h; end if;
  perform pg_advisory_xact_lock(least(hashtext('nf_handle:' || h), hashtext('nf_handle:' || cur)));
  perform pg_advisory_xact_lock(greatest(hashtext('nf_handle:' || h), hashtext('nf_handle:' || cur)));
  if exists (select 1 from public.pros where slug = h) or exists (select 1 from public.companies where slug = h)
     or exists (select 1 from public.pro_handles where handle = h and pro_id is distinct from auth.uid()) then
    raise exception 'handle: this address is taken';
  end if;
  insert into public.pro_handles (handle, pro_id) values (cur, auth.uid()) on conflict (handle) do nothing;
  delete from public.pro_handles where handle = h and pro_id = auth.uid();
  update public.pros set slug = h where id = auth.uid();
  return h;
end;
$$;

-- A pro's own services are replaced in one step: when a new one is refused (a rude word, $1,000 or more without a
-- license that counts...), nothing changes and the saved ones stay exactly as they were (the site used to delete them,
-- add the new ones and put the old ones back, and a put-back that failed lost them). As the pro (row rules apply).
-- Two saves of the same pro at the same moment (two tabs) run one after the other, so the list is one of the two,
-- never both mixed (the second save's delete would not see the first one's new rows).
create or replace function public.replace_custom_services(items jsonb) returns void
language plpgsql security invoker set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) > 60 then
    raise exception 'custom service limit: 60';
  end if;
  perform pg_advisory_xact_lock(hashtext('nf_custom:' || auth.uid()::text));
  delete from public.pro_custom_services where pro_id = auth.uid();
  insert into public.pro_custom_services (pro_id, name, price, category)
    select auth.uid(), x.e->>'name', (x.e->>'price')::numeric, nullif(btrim(x.e->>'category'), '')
    from jsonb_array_elements(items) with ordinality as x(e, o) order by x.o;
end;
$$;
revoke all on function public.replace_custom_services(jsonb) from public, anon;
grant execute on function public.replace_custom_services(jsonb) to authenticated;

-- Lists are flat: a list inside a list (possible through the API) would break the pages that show them.
alter table public.pros drop constraint if exists pros_lists_flat;
alter table public.pros add constraint pros_lists_flat
  check (coalesce(array_ndims(skills), 1) = 1 and coalesce(array_ndims(languages), 1) = 1 and coalesce(array_ndims(tiers), 1) = 1);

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

-- A client's shared list of saved pros (copy of 0065) shows the area as the pro page does: text that claims a
-- license only with a license NovaFides checked (the site hides it the same way: mapPro and clientArea in lib/data.ts).
create or replace function public.shared_pros(t text)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select jsonb_build_object(
    'owner', split_part(public.public_name(l.user_id), ' ', 1),
    'pros', coalesce((
      select jsonb_agg(jsonb_build_object(
        'slug', p.slug, 'name', p.display_name, 'trade', p.trade,
        'area', case when public.pro_license_no(p.id) is not null or not public.license_claim_text(p.area) then p.area end,
        'photo', p.photo_url, 'accent', p.accent,
        'hired', exists (select 1 from public.bookings b where b.client_id = l.user_id and b.pro_id = p.id and b.status = 'done')
      ) order by p.trade, p.display_name)
      from public.pro_saves s join public.pros p on p.id = s.pro_id
      where s.user_id = l.user_id and s.status = 'saved' and p.status in ('verified', 'pending')), '[]'::jsonb))
  from public.pro_lists l where l.token = t and char_length(t) >= 12;
$function$;

-- Before the rules start: no real profile claims a license it does not have (also in an older short address that
-- still leads to it) or has letters that only look Latin, and every checked company has a number (on 17 Dec 2026 the
-- live site had none of these; demo profiles are marked as demo and not counted).
do $$
begin
  if exists (select 1 from public.pros p where not p.is_demo
               and (public.license_claim(p.display_name) or public.license_claim(p.slug)
                    or exists (select 1 from public.pro_handles h where h.pro_id = p.id and public.license_claim(h.handle))
                    or exists (select 1 from unnest(p.languages) as k(x) where public.license_claim(k.x) or public.lookalike_letters(k.x))
                    or public.lookalike_letters(concat_ws(' ', p.bio, p.experience, p.area, p.online_area, array_to_string(p.skills, ' ')))
                    or public.pro_license_no(p.id) is null
                       and (public.license_claim(p.business_name) or public.license_claim(p.custom_trade)
                            or public.license_claim_text(p.bio) or public.license_claim_text(p.experience)
                            or exists (select 1 from unnest(p.skills) as k(x) where public.license_claim_text(k.x))
                            or public.license_claim_text(p.area)))) then
    raise exception 'a real profile already claims a license: look at it before this migration';
  end if;
  if exists (select 1 from public.pros p where p.slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(p.slug) > 80
             or exists (select 1 from public.pro_handles h where h.handle = p.slug and h.pro_id is distinct from p.id)
             or char_length(p.slug) < 2 or public.is_reserved_handle(p.slug)) then
    raise exception 'a short address is not plain, is another pro''s old address or is a word the site uses: look at it before this migration';
  end if;
  if exists (select 1 from public.companies c where c.status = 'verified' and not public.company_license_ok(c.id)) then
    raise exception 'a checked company has no license number: look at it before this migration';
  end if;
end $$;
