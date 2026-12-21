-- Part 6, package 4: law and safety (test copy first; live only after the owner's yes).
--  1. Deals for reviews (FTC rule on consumer reviews, 16 CFR 465; Consumer Review Fairness Act; California Civil Code
--     1670.8): a quote, an invoice, a reply to a review, the auto-reply, ready replies and a business's chat message to a
--     client are refused when they offer something for a review, limit or charge for reviews, ask to remove a review for
--     something or under pressure, or threaten over a review ("review deal: <code>"). The site checks the same patterns
--     first (lib/text-rules.ts); scripts/check-text-rules.mts compares the two lists and the answers.
--  2. Scam requests (gift cards and their codes, "send back the difference", wire transfers and crypto, a code sent to
--     your phone, paying a stranger in advance by an instant app) do not block a message: it gets messages.scam, and the
--     person who receives it sees a safety tip with a Report link.
--  3. Chat photos become private: new ones go to the "chat" storage bucket (0079, Supabase only), and only the people of
--     the chat (and moderators) can open them. chat_photo_visible() answers that for the storage rule. A message can
--     carry only a chat photo from its sender's own folder, and only the auto-reply itself is marked automatic.
--  4. A quote without a service says whether the job needs a city building permit (quotes.permit). Without a license a
--     permit job is refused, as for a permit service, and a booking whose agreed quote said "permit" stays a permit job.
--  5. Row order when a technician changes teams: accept_invite, company_remove_member and a new booking take the pro's
--     row before anything else of theirs, so two of these at once wait for each other instead of deadlocking, and a job
--     booked during the move goes to the team the pro is in when it is written.

-- 1 + 2. The shared check: the first rule a text breaks. A match whose sentence says the opposite in the 40 letters before
-- it ("We never give discounts for reviews") does not count, and the rule is tried again after it. "press" rules carry
-- their own "not" and skip that check.
create or replace function public.text_rule(t text, rules text[]) returns text
language plpgsql immutable set search_path = public as $$
declare
  r text[]; pos int; pre text; s int; k int;
  neg constant text := '(^|[^a-z0-9])(no(?!\s+(problem|problems|worries|worry|rush|pressure|matter|doubt))|not|never|without|cannot|nobody|none|neither|nor|(dont|doesnt|didnt|wont|cant|isnt|arent|wouldnt|shouldnt)(?!\s+(forget|miss|hesitate|wait)))([^a-z0-9]|$)|n[''’]t(?!\s+(forget|miss|hesitate|wait))([^a-z0-9]|$)';
  win constant int := 40;
begin
  if t is null or btrim(t) = '' then return null; end if;
  foreach r slice 1 in array rules loop
    pos := 0;
    -- a match that says the opposite is skipped: look again one letter later (as the site does, up to 50 times)
    for k in 1..50 loop
      pos := regexp_instr(t, r[2], pos + 1, 1, 0, 'i');
      exit when pos = 0;
      if r[1] = 'press' then return r[1]; end if;
      s := greatest(1, pos - win);
      pre := regexp_replace(substr(t, s, pos - s), '^.*[.!?;\n]', '');
      if pre !~* neg then return r[1]; end if;
    end loop;
  end loop;
  return null;
end;
$$;

create or replace function public.review_deal(t text) returns text
language sql immutable set search_path = public as $$
  select public.text_rule(t, array[
    ['deal', '(discount(s|ed)?|\d+\s?%\s?(off|discount|back|rebate)|\$\s?\d+(\.\d\d)?\s?(off|back|discount|credit|rebate|refund|gift|cash|bonus|amazon|visa|starbucks)|\d+\s+(dollars|bucks)\s+(off|back)|gift\s?cards?|coupons?|rebates?|cash\s?back|free\s+(service|visit|inspection|cleaning|labor|parts?|filter|tune-?up|check-?up|maintenance|month|job|repair|install|installation|trip|call|upgrade|consultation|estimate|gift)|bonus|rewards?|refund|money\s+back)[^.!?;\n]{0,40}(^|[^a-z0-9])(for|if|when|once|after|in\s+exchange\s+for|in\s+return\s+for)([^a-z0-9]|$)[^.!?;\n]{0,25}(((\d|one|two|three|four|five)[- ]?stars?|(\d|five)[- ]?star\s+(reviews?|ratings?))|(good|great|positive|nice|glowing|perfect|excellent|top|honest|google|yelp|5[- ]?star|five[- ]?star)\s+(reviews?|ratings?|stars|feedback|testimonials?)([^a-z0-9]|$)|(leave|leaving|left|post|posting|write|writing|give|giving|send|sending|submit|submitting|put|putting|drop|dropping)(\s+(us|me|him|her|them|my\s+company|our\s+company))?(\s+(a|an|the|your|one|some))?(\s+(good|great|positive|nice|glowing|perfect|excellent|top|honest|google|yelp|5[- ]?star|five[- ]?star))?\s+(reviews?|ratings?|stars|feedback|testimonials?)([^a-z0-9]|$)|(rate|review)\s+(us|me|my\s+work|our\s+work)([^a-z0-9]|$))'],
    ['deal', '(discount(s|ed)?|\d+\s?%\s?(off|discount|back|rebate)|\$\s?\d+(\.\d\d)?\s?(off|back|discount|credit|rebate|refund|gift|cash|bonus|amazon|visa|starbucks)|\d+\s+(dollars|bucks)\s+(off|back)|gift\s?cards?|coupons?|rebates?|cash\s?back|free\s+(service|visit|inspection|cleaning|labor|parts?|filter|tune-?up|check-?up|maintenance|month|job|repair|install|installation|trip|call|upgrade|consultation|estimate|gift)|bonus|rewards?|refund|money\s+back)[^.!?;\n]{0,40}(^|[^a-z0-9])for\s+((a|every|each|any|one)\s+)?(reviews?|ratings?|stars|feedback|testimonials?)([^a-z0-9]|$)'],
    ['deal', '(((\d|one|two|three|four|five)[- ]?stars?|(\d|five)[- ]?star\s+(reviews?|ratings?))|(good|great|positive|nice|glowing|perfect|excellent|top|honest|google|yelp|5[- ]?star|five[- ]?star)\s+(reviews?|ratings?|stars|feedback|testimonials?)([^a-z0-9]|$)|(leave|leaving|left|post|posting|write|writing|give|giving|send|sending|submit|submitting|put|putting|drop|dropping)(\s+(us|me|him|her|them|my\s+company|our\s+company))?(\s+(a|an|the|your|one|some))?(\s+(good|great|positive|nice|glowing|perfect|excellent|top|honest|google|yelp|5[- ]?star|five[- ]?star))?\s+(reviews?|ratings?|stars|feedback|testimonials?)([^a-z0-9]|$)|(rate|review)\s+(us|me|my\s+work|our\s+work)([^a-z0-9]|$))([^.!?;\n]{0,30}[^a-z0-9])?\s*(and|then|so|to|for|&|=)([^a-z0-9]|$)\s*(((i|we|you)([''’]ll|[''’]d|\s+will|\s+would|\s+can)?\s+)?(get|receive|earn|save|win|claim)|(i|we)([''’]ll|[''’]d|\s+will|\s+would|\s+can)?\s+(take|knock|give|send|pay|drop|waive|refund|credit|deduct|throw\s+in))([^a-z0-9]|$)[^.!?;\n]{0,25}(discount(s|ed)?|\d+\s?%\s?(off|discount|back|rebate)|\$\s?\d+(\.\d\d)?\s?(off|back|discount|credit|rebate|refund|gift|cash|bonus|amazon|visa|starbucks)|\d+\s+(dollars|bucks)\s+(off|back)|gift\s?cards?|coupons?|rebates?|cash\s?back|free\s+(service|visit|inspection|cleaning|labor|parts?|filter|tune-?up|check-?up|maintenance|month|job|repair|install|installation|trip|call|upgrade|consultation|estimate|gift)|bonus|rewards?|refund|money\s+back)'],
    ['deal', '(((\d|one|two|three|four|five)[- ]?stars?|(\d|five)[- ]?star\s+(reviews?|ratings?))|(good|great|positive|nice|glowing|perfect|excellent|top|honest|google|yelp|5[- ]?star|five[- ]?star)\s+(reviews?|ratings?|stars|feedback|testimonials?)([^a-z0-9]|$)|(leave|leaving|left|post|posting|write|writing|give|giving|send|sending|submit|submitting|put|putting|drop|dropping)(\s+(us|me|him|her|them|my\s+company|our\s+company))?(\s+(a|an|the|your|one|some))?(\s+(good|great|positive|nice|glowing|perfect|excellent|top|honest|google|yelp|5[- ]?star|five[- ]?star))?\s+(reviews?|ratings?|stars|feedback|testimonials?)([^a-z0-9]|$)|(rate|review)\s+(us|me|my\s+work|our\s+work)([^a-z0-9]|$))([^.!?;\n]{0,20}[^a-z0-9])?\s*(for|in\s+exchange\s+for|in\s+return\s+for)([^a-z0-9]|$)[^.!?;\n]{0,20}(discount(s|ed)?|\d+\s?%\s?(off|discount|back|rebate)|\$\s?\d+(\.\d\d)?\s?(off|back|discount|credit|rebate|refund|gift|cash|bonus|amazon|visa|starbucks)|\d+\s+(dollars|bucks)\s+(off|back)|gift\s?cards?|coupons?|rebates?|cash\s?back|free\s+(service|visit|inspection|cleaning|labor|parts?|filter|tune-?up|check-?up|maintenance|month|job|repair|install|installation|trip|call|upgrade|consultation|estimate|gift)|bonus|rewards?|refund|money\s+back)'],
    ['gag', '(agree|agrees|agreed|promise|promises|promised|consent|consents|undertake|undertakes)\s+(not|never)\s+to\s+(post|write|leave|publish|share|give|submit|make|put|review|rate|complain|comment|disparage)([^a-z0-9]|$)'],
    ['gag', '(^|[^a-z0-9])(may\s+not|shall\s+not|must\s+not|will\s+not|cannot|can[''’]?t|won[''’]?t|mustn[''’]?t|(is|are)\s+not\s+allowed\s+to|not\s+permitted\s+to|prohibited\s+from|forbidden\s+to)\s+(post|write|leave|publish|share|give|submit)(ing)?([^a-z0-9]|$)[^.!?;\n]{0,15}(negative|bad|poor|low|1[- ]?star|one[- ]?star|online|public)\s+(reviews?|ratings?|stars|feedback|testimonials?)([^a-z0-9]|$)'],
    ['gag', '(^|[^a-z0-9])(no|zero)\s+(negative|bad|poor|low|1[- ]?star|one[- ]?star|online|public)\s+(reviews?|ratings?)\s+(allowed|permitted|policy|clause|please|accepted|tolerated)'],
    ['gag', '(negative|bad|poor|low|1[- ]?star|one[- ]?star|online|public)\s+(reviews?|ratings?)\s+(are|is|will\s+be)\s+(not\s+allowed|not\s+permitted|prohibited|forbidden|banned|charged|billed|subject\s+to|penali[sz]ed|fined)'],
    ['gag', '(negative|bad|poor|low|1[- ]?star|one[- ]?star|online|public)\s+(review|rating)\s+(fees?|penalty|penalties|charges?|fines?)'],
    ['gag', '(fees?|penalty|charges?|fines?)(\s+of\s+\$\s?\d+(\.\d\d)?)?\s+(for|per)\s+((each|every|any|a|an)\s+)?(negative|bad|poor|low|1[- ]?star|one[- ]?star|online|public)\s+(reviews?|ratings?)'],
    ['gag', 'non-?disparagement'],
    ['gag', 'waive(s|d)?\s+((the|any|all|your|their|his|her)\s+)?rights?\s+to\s+(review|post|publish|comment|rate|complain)'],
    ['remove', '(^|[^a-z0-9])(remove|delete|take\s+down|edit|change|update|withdraw|revise)([^a-z0-9]|$)[^.!?;\n]{0,20}(reviews?|ratings?|stars|feedback|testimonials?)([^a-z0-9]|$)[^.!?;\n]{0,40}((discount(s|ed)?|\d+\s?%\s?(off|discount|back|rebate)|\$\s?\d+(\.\d\d)?\s?(off|back|discount|credit|rebate|refund|gift|cash|bonus|amazon|visa|starbucks)|\d+\s+(dollars|bucks)\s+(off|back)|gift\s?cards?|coupons?|rebates?|cash\s?back|free\s+(service|visit|inspection|cleaning|labor|parts?|filter|tune-?up|check-?up|maintenance|month|job|repair|install|installation|trip|call|upgrade|consultation|estimate|gift)|bonus|rewards?|refund|money\s+back)|\$\s?\d+(\.\d\d)?|money|pay|paid|free|credit|off)([^a-z0-9]|$)'],
    ['remove', '((discount(s|ed)?|\d+\s?%\s?(off|discount|back|rebate)|\$\s?\d+(\.\d\d)?\s?(off|back|discount|credit|rebate|refund|gift|cash|bonus|amazon|visa|starbucks)|\d+\s+(dollars|bucks)\s+(off|back)|gift\s?cards?|coupons?|rebates?|cash\s?back|free\s+(service|visit|inspection|cleaning|labor|parts?|filter|tune-?up|check-?up|maintenance|month|job|repair|install|installation|trip|call|upgrade|consultation|estimate|gift)|bonus|rewards?|refund|money\s+back)|\$\s?\d+(\.\d\d)?|money|pay\s+you)[^.!?;\n]{0,40}(^|[^a-z0-9])(if|when|once|to|for|after)([^a-z0-9]|$)[^.!?;\n]{0,20}(remove|delete|take\s+down|edit|change|update|withdraw|revise)([^a-z0-9]|$)[^.!?;\n]{0,15}(reviews?|ratings?|stars|feedback|testimonials?)([^a-z0-9]|$)'],
    ['press', '(^|[^a-z0-9])unless\s+(you\s+)?(remove|delete|take\s+down|edit|change|update|withdraw|revise)([^a-z0-9]|$)[^.!?;\n]{0,15}(reviews?|ratings?|stars|feedback|testimonials?)([^a-z0-9]|$)'],
    ['press', '(^|[^a-z0-9])if\s+you\s+(don[''’]?t|do\s+not|won[''’]?t|will\s+not)\s+(remove|delete|take\s+down|edit|change|update|withdraw|revise)([^a-z0-9]|$)[^.!?;\n]{0,15}(reviews?|ratings?|stars|feedback|testimonials?)([^a-z0-9]|$)'],
    ['threat', '(^|[^a-z0-9])(sue|suing|sued|lawsuit|lawyer|attorney|legal\s+action|court|small\s+claims|defamation|libel|slander)([^a-z0-9]|$)[^.!?;\n]{0,40}(^|[^a-z0-9])(reviews?|ratings?|stars|feedback|testimonials?)([^a-z0-9]|$)'],
    ['threat', '(^|[^a-z0-9])(reviews?|ratings?|stars|feedback|testimonials?)([^a-z0-9]|$)[^.!?;\n]{0,40}(^|[^a-z0-9])(sue|suing|sued|lawsuit|lawyer|attorney|legal\s+action|court|small\s+claims|defamation|libel|slander)([^a-z0-9]|$)'],
    ['threat', '(^|[^a-z0-9])(rate|review)\s+you\s+(badly|low|lower|poorly|negatively|1[- ]?star|one[- ]?star)']
  ]);
$$;

create or replace function public.scam_text(t text) returns boolean
language sql immutable set search_path = public as $$
  select public.text_rule(t, array[
    ['scam', '(^|[^a-z0-9])(buy|buying|purchase|purchasing|pick\s+up|grab|get\s+me|send|sending|pay(ing)?(\s+(me|us))?\s+(with|in|by|using|via)|payment\s+(in|by|with|via))([^a-z0-9]|$)[^.!?;\n]{0,30}(gift\s?cards?|itunes|google\s+play|steam\s+cards?|vanilla\s+(visa|gift)|prepaid\s+(visa|mastercard|debit|cards?))'],
    ['scam', '(gift\s?cards?|itunes|google\s+play|steam\s+cards?|vanilla\s+(visa|gift)|prepaid\s+(visa|mastercard|debit|cards?))[^.!?;\n]{0,40}(^|[^a-z0-9])(codes?|pins?|card\s+numbers?|numbers?\s+on\s+the\s+back|back\s+of\s+the\s+cards?|scratch|redeem)([^a-z0-9]|$)'],
    ['scam', '(over\s?paid|over-?payment|overpay(ing)?|paid\s+(you\s+)?too\s+much|sent\s+(you\s+)?too\s+much|(check|cheque|money\s+order)\s+for\s+more\s+than)[^.!?;\n]{0,60}(^|[^a-z0-9])((send|wire|transfer|refund|return|zelle|venmo)|give\s+back|pay\s+back)([^a-z0-9]|$)'],
    ['scam', '(^|[^a-z0-9])(send|wire|transfer|refund|return|zelle|venmo)([^a-z0-9]|$)[^.!?;\n]{0,30}(over-?payment|overpaid\s+amount)([^a-z0-9]|$)'],
    ['scam', '(^|[^a-z0-9])(send|wire|transfer|forward|pay|give|zelle|venmo)\s+(the\s+)?(rest|remaining|remainder|difference|extra|leftover|balance)(\s+(of\s+the\s+)?(money|funds|amount|check|payment))?\s+to\s+(my|our|the|his|her|their)\s+(mover|movers|moving\s+company|driver|agent|assistant|shipper|courier|freight\s+company|secretary|friend|brother|sister|son|daughter|wife|husband|cousin|uncle|aunt|partner|lawyer|attorney|designer|decorator|supplier|vendor)([^a-z0-9]|$)'],
    ['scam', '(check|cheque|money\s+order)[^.!?;\n]{0,80}(^|[^a-z0-9])(keep|deduct|take\s+out|take\s+your)([^a-z0-9]|$)[^.!?;\n]{0,60}(^|[^a-z0-9])(send|wire|transfer|return|forward|give|pay|zelle|venmo)([^a-z0-9]|$)'],
    ['scam', '(^|[^a-z0-9])(western\s+union|moneygram|money\s+gram|wire\s+transfer|bank\s+wire|wire\s+(me|us|the\s+(money|funds|payment|deposit)|money|funds|payment)|bitcoin|btc|crypto|cryptocurrency|usdt|tether)([^a-z0-9]|$)'],
    ['scam', '(^|[^a-z0-9])(send|tell|give|share|read|forward|text|type|say|provide|what\s+is|what[''’]s|whats)([^a-z0-9]|$)[^.!?;\n]{0,30}(verification|confirmation|security|log-?in|sign-?in|google\s+voice|one-?time|otp|2fa|two-?factor|(6|six)[- ]?digit)\s+(code|passcode|pin|number)s?([^a-z0-9]|$)'],
    ['scam', '(^|[^a-z0-9])(send|tell|give|share|read|forward|text|type|say|provide|what\s+is|what[''’]s|whats)([^a-z0-9]|$)[^.!?;\n]{0,20}(code|passcode|pin)\s+((that|which)\s+)?((you|u)\s+(just\s+)?(got|get|received|receive|will\s+(get|receive))|(i|we|google|they)\s+(just\s+)?(sent|texted))([^a-z0-9]|$)'],
    ['scam', '(zelle|venmo|cash\s?app|paypal|apple\s+pay|google\s+pay)[^.!?;\n]{0,50}(^|[^a-z0-9])(up\s?front|in\s+advance|ahead\s+of\s+time|before\s+(i|we)\s+(come|start|arrive|head\s+out|drive|leave|schedule|book|order|buy|can)|to\s+(hold|secure|reserve|book|lock\s+in|confirm)\s+(the|your|a|my|our|this)\s+(spot|slot|date|time|day|appointment|booking|place|visit)|deposit|down\s?payment|booking\s+fee|reservation\s+fee|holding\s+fee)([^a-z0-9]|$)'],
    ['scam', '(^|[^a-z0-9])(up\s?front|in\s+advance|ahead\s+of\s+time|before\s+(i|we)\s+(come|start|arrive|head\s+out|drive|leave|schedule|book|order|buy|can)|to\s+(hold|secure|reserve|book|lock\s+in|confirm)\s+(the|your|a|my|our|this)\s+(spot|slot|date|time|day|appointment|booking|place|visit)|deposit|down\s?payment|booking\s+fee|reservation\s+fee|holding\s+fee)([^a-z0-9]|$)[^.!?;\n]{0,50}(zelle|venmo|cash\s?app|paypal|apple\s+pay|google\s+pay)']
  ]) is not null;
$$;
revoke execute on function public.text_rule(text, text[]) from public, anon;
revoke execute on function public.review_deal(text) from public, anon;
revoke execute on function public.scam_text(text) from public, anon;
grant execute on function public.text_rule(text, text[]) to authenticated, service_role;
grant execute on function public.review_deal(text) to authenticated, service_role;
grant execute on function public.scam_text(text) to authenticated, service_role;

-- Quotes: the title, the lines, what is included, the notes and the job length.
create or replace function public.quotes_review_deal() returns trigger
language plpgsql set search_path = public as $$
declare d text;
begin
  if tg_op = 'UPDATE' and new.title is not distinct from old.title and new.lines is not distinct from old.lines
     and new.includes is not distinct from old.includes and new.notes is not distinct from old.notes
     and new.duration is not distinct from old.duration then
    return new;
  end if;
  d := public.review_deal(concat_ws(E'\n', new.title, new.includes, new.notes, new.duration,
         (select string_agg(coalesce(l->>'label', ''), E'\n')
            from jsonb_array_elements(case when jsonb_typeof(new.lines) = 'array' then new.lines else '[]'::jsonb end) l)));
  if d is not null then raise exception 'review deal: %', d using errcode = '23514'; end if;
  return new;
end;
$$;
drop trigger if exists quotes_review_deal on public.quotes;
create trigger quotes_review_deal before insert or update of title, lines, includes, notes, duration on public.quotes
  for each row execute function public.quotes_review_deal();

-- Invoices: the line descriptions, the notes and the payment instructions.
create or replace function public.invoices_review_deal() returns trigger
language plpgsql set search_path = public as $$
declare d text;
begin
  if tg_op = 'UPDATE' and new.items is not distinct from old.items and new.notes is not distinct from old.notes
     and new.payment_instructions is not distinct from old.payment_instructions then
    return new;
  end if;
  d := public.review_deal(concat_ws(E'\n', new.notes, new.payment_instructions,
         (select string_agg(coalesce(i->>'description', ''), E'\n')
            from jsonb_array_elements(case when jsonb_typeof(new.items) = 'array' then new.items else '[]'::jsonb end) i)));
  if d is not null then raise exception 'review deal: %', d using errcode = '23514'; end if;
  return new;
end;
$$;
drop trigger if exists invoices_review_deal on public.invoices;
create trigger invoices_review_deal before insert or update of items, notes, payment_instructions on public.invoices
  for each row execute function public.invoices_review_deal();

-- Replies to reviews (by the pro or the company office).
create or replace function public.review_replies_deal() returns trigger
language plpgsql set search_path = public as $$
declare d text;
begin
  if tg_op = 'UPDATE' and new.body is not distinct from old.body then return new; end if;
  d := public.review_deal(new.body);
  if d is not null then raise exception 'review deal: %', d using errcode = '23514'; end if;
  return new;
end;
$$;
drop trigger if exists review_replies_deal on public.review_replies;
create trigger review_replies_deal before insert or update of body on public.review_replies
  for each row execute function public.review_replies_deal();

-- Ready replies for the chat (0049) and the auto-reply (0048).
create or replace function public.pro_snippets_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare d text;
begin
  if (select count(*) from public.pro_snippets where pro_id = new.pro_id) >= 10 then raise exception 'reply limit: 10'; end if;
  if public.bad_text(new.body) then raise exception 'inappropriate words'; end if;
  d := public.review_deal(new.body);
  if d is not null then raise exception 'review deal: %', d using errcode = '23514'; end if;
  new.body := btrim(new.body);
  return new;
end;
$$;

create or replace function public.set_pro_terms(reply text, smallest int) returns void
language plpgsql security definer set search_path = public as $$
declare r text := nullif(btrim(coalesce(reply, '')), ''); d text := public.review_deal(r);
begin
  if r is not null and (public.bad_text(r) or public.non_latin(r)) then raise exception 'english only: auto-reply'; end if;
  if r is not null and char_length(r) > 300 then raise exception 'auto-reply is too long'; end if;
  if d is not null then raise exception 'review deal: %', d using errcode = '23514'; end if;
  update public.pros set auto_reply = r, min_job = case when smallest between 1 and 100000 then smallest else null end where id = auth.uid();
end;
$$;

-- Chat messages: a business's message to a client is checked for deals; every message is checked for scam requests
-- (it is still sent, with a mark). The rest is as in 0061.
alter table public.messages add column if not exists scam boolean not null default false;
create or replace function public.message_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare c public.conversations; other uuid; d text;
begin
  select * into c from public.conversations where id = new.conversation_id;
  -- only the auto-reply (0048, sent from inside the trigger of the client's message) is automatic: a message written
  -- through the site or the API cannot call itself automatic to skip the checks below
  if coalesce(new.auto, false) and pg_trigger_depth() < 2 then new.auto := false; end if;
  -- a private chat photo (0079) is sent from the sender's own folder
  if new.photo_url like '/chat-photo/%' and split_part(substr(new.photo_url, 13), '/', 1) is distinct from new.sender_id::text then
    raise exception 'not your photo';
  end if;
  if c.peer_id is not null then
    if not public.neighbors_match(c.client_id, c.peer_id) then raise exception 'neighbor chat closed: you are no longer matched as neighbors'; end if;
  elsif public.is_colleague_chat(c) then
    other := case when new.sender_id = c.client_id then c.pro_id else c.client_id end;
    if not public.pro_chat_allowed(new.sender_id, other) then raise exception 'colleague chat closed: this pro does not take messages from colleagues'; end if;
  elsif not coalesce(new.auto, false) and new.sender_id is distinct from c.client_id then
    -- the pro or the company office writing to a client (the auto-reply is checked when it is saved)
    d := public.review_deal(new.body);
    if d is not null then raise exception 'review deal: %', d using errcode = '23514'; end if;
  end if;
  new.flagged := regexp_replace(new.body, 'https://(www\.)?novafides\.pro(/[^[:space:]]*)?(?=[[:space:]]|$)', '', 'gi')
      ~* '(\d{3}[\s.)-]*\d{3}[\s.-]*\d{4})|([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})|(https?://|www\.)'
    and not public.is_colleague_chat(c)
    and not exists (select 1 from public.bookings b where b.client_id = c.client_id
      and (b.pro_id = c.pro_id or b.company_id = c.company_id) and b.status in ('confirmed', 'on_the_way', 'in_progress', 'done'));
  new.scam := public.scam_text(new.body);
  return new;
end;
$$;

-- 3. Who may open a chat photo: its sender (own folder), the people of the chat it was sent in, and moderators. The
-- storage rule of the "chat" bucket (0079) asks this; the site keeps the photo's address as "/chat-photo/<path>".
create index if not exists messages_photo_url on public.messages (photo_url) where photo_url is not null;
create or replace function public.chat_photo_visible(object_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    split_part(object_name, '/', 1) = auth.uid()::text
    or public.is_admin()
    or exists (select 1 from public.messages m
               where m.photo_url = '/chat-photo/' || object_name and public.in_conversation(m.conversation_id)));
$$;
revoke execute on function public.chat_photo_visible(text) from public, anon;
grant execute on function public.chat_photo_visible(text) to authenticated, service_role;

-- 4. "Does this job need a city building permit?" for a quote without a service: true, false, or null (not asked or
-- "not sure"). send_quote keeps the answer; the license guard and the permit-job test read it.
alter table public.quotes add column if not exists permit boolean;
-- Each "Send quote" on the site has its own key, kept with the quote (as a booking request's and an invoice's, 0074 and
-- 0076): the same send reaching the database again (a page reloaded, or a second tab, while the first was on its way, or
-- an answer lost on the way back) gets back the quote it already made, not a second one the client could accept as well
-- (Codex Part 6 review 31).
alter table public.quotes add column if not exists submit_key uuid;
create unique index if not exists quotes_submit_key on public.quotes (pro_id, submit_key) where submit_key is not null;

drop function if exists public.send_quote(uuid, text, jsonb, text, text, date, text, uuid, text, uuid, boolean);
drop function if exists public.send_quote(uuid, text, jsonb, text, text, date, text, uuid, text, uuid, boolean, boolean);
create or replace function public.send_quote(conv uuid, title text, lines jsonb, includes text default null, notes text default null,
  valid_until date default null, service text default null, booking uuid default null,
  dur text default null, replace_id uuid default null, separate boolean default false, permit boolean default null,
  submit_key uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare c public.conversations; b public.bookings; prev public.quotes; q_id uuid; tot numeric := 0; l jsonb; v int := 1;
  amt numeric; clean jsonb := '[]'::jsonb; d text := nullif(btrim(left(coalesce(dur, ''), 60)), '');
  t text := btrim(coalesce(send_quote.title, '')); asked boolean;
begin
  -- one quote at a time in a chat: the second of two quick sends waits here and then sees the first one
  select * into c from public.conversations where id = conv for update;
  if c.id is null or auth.uid() is null or c.pro_id is distinct from auth.uid() or c.peer_id is not null then raise exception 'not your chat'; end if;
  -- the same send again (its key): the quote it made, whatever happened in the chat since (Codex Part 6 review 31)
  if submit_key is not null then
    select q.id into q_id from public.quotes q where q.pro_id = auth.uid() and q.conversation_id = conv and q.submit_key = send_quote.submit_key;
    if q_id is not null then return q_id; end if;
  end if;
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
  -- The site asks "does this job need a city building permit?" for a new job without a service from a pro whose license
  -- does not cover it (web/app/orders/actions.ts): there "Not sure" (null) is an answer, not a missing one.
  asked := booking is null and service is null and not public.pro_works_licensed(auth.uid());
  if booking is not null then
    -- The job's row before its quotes, the order every other step takes (marking a job done locks the job and then
    -- closes its open quotes, 0075; accept_quote locks the job and then the quote): never two steps waiting on each other.
    select * into b from public.bookings where id = booking for update;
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
  -- A hundred versions at most: the rules that look back over the versions (quote_chain_permit) and forward over them
  -- (quote_of_my_job, 0075) then always see all of them.
  if v > 100 then raise exception 'too many versions: a quote has 100 versions at most'; end if;
  -- A new version is the same job: it keeps the service of the version it replaces when none is chosen, and a job that
  -- was said to need a permit still needs one (the quote's license check and accept_quote read both). Otherwise the
  -- pro's answer stands as given when they were asked: "Not sure" after an earlier "No" is "Not sure", the card does
  -- not keep saying "No building permit needed, says the pro" (Codex Part 6 review 28); not asked, the answer before.
  insert into public.quotes (conversation_id, booking_id, pro_id, client_id, service_id, title, lines, total, includes, notes, valid_until, version, replaces, duration, permit, submit_key)
    values (conv, booking, auth.uid(), c.client_id, coalesce(service, b.service_id, prev.service_id), t, clean, tot,
            nullif(btrim(send_quote.includes), ''), nullif(btrim(send_quote.notes), ''), send_quote.valid_until, v, prev.id, d,
            case when send_quote.permit or prev.permit then true when asked then send_quote.permit else coalesce(send_quote.permit, prev.permit) end,
            send_quote.submit_key)
    returning id into q_id;
  -- A quote is the pro's answer: a quiet chat (a new client while the pro takes no new jobs, 0035) is a normal chat
  -- from now on, so the client's next message reaches the pro, as after a message of the pro's (Codex Part 6 review 24).
  update public.conversations set last_message_at = now(), quiet = false where id = conv;
  perform public.notify(c.client_id,
    case when prev.id is not null
      then format('Updated quote from %s: $%s (was $%s) — %s.', public.public_name(auth.uid()), to_char(tot, 'FM999G999G990D00'), to_char(prev.total, 'FM999G999G990D00'), t)
      else format('New quote from %s: $%s — %s.', public.public_name(auth.uid()), to_char(tot, 'FM999G999G990D00'), t) end,
    '/messages/' || conv);
  return q_id;
end;
$$;
revoke execute on function public.send_quote(uuid, text, jsonb, text, text, date, text, uuid, text, uuid, boolean, boolean, uuid) from public, anon;
grant execute on function public.send_quote(uuid, text, jsonb, text, text, date, text, uuid, text, uuid, boolean, boolean, uuid) to authenticated, service_role;

-- Did any earlier version of a quote (the one it replaces, and the ones before that) need a permit, by its service or
-- by the pro's "Yes"? A pro without a valid license does not send a new version of such a quote, whatever service it
-- names: losing the license does not turn a permit job into a small one. Once the client accepted a version, the job
-- is what the client agreed to (booking_permit_job): a version replaced before that was never agreed.
create or replace function public.quote_chain_permit(q_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  with recursive chain(id, replaces, service_id, permit, depth) as (
    select q.id, q.replaces, q.service_id, q.permit, 1 from public.quotes q where q.id = q_id
    union all
    select p.id, p.replaces, p.service_id, p.permit, c.depth + 1 from public.quotes p join chain c on p.id = c.replaces where c.depth < 100)
  select exists (select 1 from chain c left join public.services s on s.id = c.service_id
                  where coalesce(s.needs_permit, false) or coalesce(c.permit, false));
$$;
revoke execute on function public.quote_chain_permit(uuid) from public, anon, authenticated;

-- The license a quote is sent under: for a job already booked, the license that covers that job (job_licensed, 0076:
-- the pro's own, or the license of the company whose job it is); for a new job, the pro's license as pro_works_licensed
-- reads it (the job becomes their company's job when NovaFides checked the company). Without a license, a new version
-- of a quote for a permit job (by its service or the pro's "Yes", in any earlier version) is refused too.
create or replace function public.quotes_license_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare b public.bookings; lic boolean;
begin
  if new.booking_id is not null then
    select * into b from public.bookings where id = new.booking_id;
  end if;
  -- A quote names a license only when one covers it: a handyman's names none, also in a licensed company or with a
  -- license number of their own (the license does not cover a handyman's work, and accept_quote reads a named license
  -- as "sent licensed": a handyman's "Not sure" quote could not be accepted, Codex Part 6 review 27).
  if b.id is not null then
    lic := public.job_licensed(new.pro_id, b);
    new.pro_license := case when lic then public.job_license_no(new.pro_id, b) end;
  else
    lic := public.pro_works_licensed(new.pro_id);
    new.pro_license := case when lic then public.new_job_license_no(new.pro_id) end;
  end if;
  if not lic then
    if new.total >= 1000 then
      raise exception 'license needed: a quote of $1,000 or more needs a CSLB license';
    end if;
    if coalesce(new.permit, false)
       or coalesce((select s.needs_permit from public.services s where s.id = new.service_id), false)
       or (b.id is not null and public.booking_permit_job(b))
       or (new.replaces is not null and public.quote_chain_permit(new.replaces)) then
      raise exception 'license needed: this job needs a permit, so it needs a CSLB license';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.booking_permit_job(b public.bookings) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select s.needs_permit from public.services s where s.id = b.service_id), false)
      or coalesce(b.ref_photo_permit, false)
      or exists (select 1 from public.quotes q left join public.services s on s.id = q.service_id
                 where (coalesce(s.needs_permit, false) or coalesce(q.permit, false))
                   and (q.id = b.quote_id
                        or (q.booking_id = b.id and q.status = 'accepted')
                        -- a quote replaced after the client accepted it (a quote replaced before that was never agreed:
                        -- a heater quote sent by mistake and corrected does not make a faucet job a permit job, so the
                        -- office can still give it to a technician without a license, Codex review 8)
                        or (q.booking_id = b.id and q.status = 'replaced'
                            and exists (select 1 from public.booking_events e where e.booking_id = b.id
                                          and e.type = 'quote_accepted' and e.payload->>'quote' = q.id::text))));
$$;
revoke execute on function public.booking_permit_job(public.bookings) from public, anon, authenticated;

-- 5. The client accepts a quote: as 0070, and a quote whose pro answered "Yes, it needs a permit" counts as a permit job
-- too (the license may have lapsed since the quote was sent). A quote sent under a CSLB license that is not valid now
-- (expired, suspended, or the pro left the licensed company) is accepted only when it says the job needs no permit
-- (a service that needs none, or "No" to the permit question): a licensed pro is never asked about the permit, so
-- nothing else tells. The pro sends a new quote then. The job's row is locked before the quote, the order marking a job
-- done takes (it locks the job and then closes its open quotes, 0075): the two never wait on each other; for a new job
-- the pro's row is locked first instead. A quote whose license no longer covers the job (another company's now, or the
-- company's license lapsed and the pro's own covers it) is refused too: the client saw the license the quote names.
CREATE OR REPLACE FUNCTION public.accept_quote(q_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare q public.quotes; b public.bookings; b_id uuid; bk uuid; who uuid; lic boolean; qp uuid;
begin
  select booking_id, client_id, pro_id into bk, who, qp from public.quotes where id = q_id;
  if auth.uid() is null or who is distinct from auth.uid() then raise exception 'not your quote'; end if;
  if bk is not null then
    select * into b from public.bookings where id = bk for update;
  else
    -- A new job takes the pro's team as it is when the job is made (booking_before_insert). The pro's row is held
    -- (for share) until then, before the quote's, so a move to another team (accept_invite takes the pro's row first)
    -- waits for this step, or this step waits for the move and then checks the new team's license.
    perform 1 from public.pros where id = qp for share;
  end if;
  select * into q from public.quotes where id = q_id for update;
  if q.id is null or q.client_id is distinct from auth.uid() then raise exception 'not your quote'; end if;
  -- accepted meanwhile (a new job was made for it): no longer open
  if q.status <> 'sent' or q.booking_id is distinct from bk then raise exception 'quote is no longer open'; end if;
  if q.valid_until is not null and q.valid_until < (now() at time zone 'America/Los_Angeles')::date then raise exception 'quote expired'; end if;
  if q.booking_id is not null then
    if b.id is null or b.client_id is distinct from q.client_id or b.pro_id is distinct from q.pro_id
       or b.status in ('done', 'cancelled') then
      raise exception 'quote is no longer open';
    end if;
  end if;
  -- The license that covers the job: a booked job's (job_licensed, 0076), else the pro's (the new job becomes their
  -- company's job when NovaFides checked the company).
  lic := case when b.id is not null then public.job_licensed(q.pro_id, b) else public.pro_works_licensed(q.pro_id) end;
  if not lic
     and (q.total >= 1000 or coalesce(q.permit, false)
          or coalesce((select s.needs_permit from public.services s where s.id = q.service_id), false)
          or (b.id is not null and public.booking_permit_job(b))) then
    raise exception 'license needed: this pro has no valid CSLB license for this job now';
  end if;
  -- The client saw the license the quote names. When another one covers the job now (the pro moved to another
  -- company before the client accepted, or the company's license lapsed and the pro's own covers the job), the pro
  -- sends a new quote first.
  if q.pro_license is not null and lic
     and q.pro_license is distinct from (case when b.id is not null then public.job_license_no(q.pro_id, b)
                                              else public.new_job_license_no(q.pro_id) end) then
    raise exception 'license lapsed: the CSLB license this quote was sent under does not cover this job now';
  end if;
  if q.pro_license is not null and not lic
     and q.service_id is null and q.permit is distinct from false then
    raise exception 'license lapsed: this quote was sent under a CSLB license that is not valid now';
  end if;
  if q.booking_id is null then
    -- The booking takes the quote's total as its price (booking_before_insert trusts a quote only from here).
    perform set_config('nf.accepting_quote', q.id::text, true);
    insert into public.bookings (client_id, pro_id, service_id, status, chosen_by, price_estimate, quote_id)
      values (q.client_id, q.pro_id, q.service_id, 'needs_time', 'client', q.total, q.id) returning id into b_id;
    perform set_config('nf.accepting_quote', '', true);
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
$function$;

-- 5a. accept_invite (0064) as before, with the pro's row held FOR NO KEY UPDATE instead of FOR UPDATE. That still makes
-- two links accepted at once, a client's accept_quote for a new job (FOR SHARE above), office_assign and answer_swap
-- (FOR SHARE, 0074) wait for the move, or the move for them. But it no longer blocks the key check of a row written
-- with the pro's id (a quote, an invoice, a booking): a pro who sends a change quote or an invoice for a job of the old
-- team at the moment they accept the link held the job's row and then waited for their own row, while the move held
-- their row and waited for the job (company_remove_member locks the jobs it gives back): PostgreSQL cancelled one.
-- Now the send finishes first and the move then gives the job back to the office.
create or replace function public.accept_invite(invite_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare inv public.company_invites; uid uuid := auth.uid(); st text; cname text; who text; old uuid;
begin
  if uid is null then raise exception 'not signed in'; end if;
  select * into inv from public.company_invites where code = invite_code for update;
  st := public.invite_status(invite_code)->>'state';
  if st is distinct from 'valid' then raise exception 'invite %', coalesce(st, 'missing'); end if;
  select name into cname from public.companies where id = inv.company_id;
  select coalesce(p.display_name, nullif(pr.full_name, ''), 'Someone') into who
    from public.profiles pr left join public.pros p on p.id = pr.id where pr.id = uid;

  if inv.role = 'manager' then
    update public.company_invites set used_by = uid, waiting = true where code = invite_code;
    perform public.notify(m.profile_id, format('%s accepted your manager invite to %s. Approve or decline it in the office, under Team.', who, cname), '/business#team')
      from public.company_members m where m.company_id = inv.company_id and m.role = 'owner';
    return inv.company_id;
  end if;

  -- Lock the profile first: two links accepted at the same moment are handled one after the other.
  perform 1 from public.pros where id = uid for no key update;
  if not found then raise exception 'invite needs a pro profile'; end if;
  -- Read again with the profile held: an owner who made them a manager of another company at this very moment (the
  -- check above read the moment before; answer_manager holds the same row) keeps them in that office, and this link
  -- is refused as for anyone in another company office (Codex Part 6 review 9).
  if exists (select 1 from public.company_members where profile_id = uid and role in ('owner', 'manager') and company_id <> inv.company_id) then
    raise exception 'invite other_office';
  end if;
  -- One team at a time for a technician: leave the old one the usual way (open jobs back to its office, office told).
  for old in select company_id from public.company_members where profile_id = uid and role = 'technician' and company_id <> inv.company_id loop
    perform public.company_remove_member(old, uid);
  end loop;
  insert into public.company_members (company_id, profile_id, role) values (inv.company_id, uid, 'technician');
  update public.company_invites set used_by = uid where code = invite_code;
  update public.pros set company_id = inv.company_id where id = uid;
  -- Joining a verified company with a license: jobs that waited for a license are switched on now.
  if public.pro_license_no(uid) is not null then
    update public.pro_services set active = true, needs_approval = false where pro_id = uid and needs_approval;
    update public.pro_custom_services set needs_approval = false where pro_id = uid and needs_approval;
  end if;
  perform public.notify(m.profile_id, format('%s joined the %s team as a technician.', who, cname), '/business#team')
    from public.company_members m where m.company_id = inv.company_id and m.role in ('owner', 'manager');
  return inv.company_id;
end;
$$;
revoke execute on function public.accept_invite(text) from public, anon;
grant execute on function public.accept_invite(text) to authenticated;

-- 5c. company_remove_member (0074) as before, with the technician's row taken first (see accept_invite above), and
-- their team row held while their role is checked (a manager may remove only a technician).
create or replace function public.company_remove_member(cid uuid, member uuid) returns void
language plpgsql security definer set search_path = public as $$
declare my_role text; their_role text; cname text; who text; r record;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  -- The technician's row first, before their membership row (as accept_invite takes it before it calls this): an owner
  -- removing them at the moment they accept another team's link waits for the move, or the move for the removal. In
  -- the other order each held the row the other one needed and PostgreSQL cancelled one of the two.
  perform 1 from public.pros where id = member for no key update;
  -- Their team row is held from here on, so the role checked below is the role removed: an owner making a waiting
  -- technician a manager (answer_manager) at this moment waits for the removal, or the removal reads the new role.
  select role into their_role from public.company_members where company_id = cid and profile_id = member for update;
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

-- 5e. answer_manager (0064) as before, with the person's pro profile held first, as accept_invite and
-- company_remove_member hold it: the owner's yes and the person's own move to another company at the same moment go one
-- after the other. A yes first: the move then reads them as a manager here and is refused (one company office per
-- account). The move first: the yes then reads where they are now (Codex Part 6 review 9).
create or replace function public.answer_manager(invite_code text, yes boolean) returns void
language plpgsql security definer set search_path = public as $$
declare inv public.company_invites; cname text;
begin
  select * into inv from public.company_invites where code = invite_code for update;
  if inv.code is null or not inv.waiting then raise exception 'nothing to answer'; end if;
  if not public.is_company_owner(inv.company_id) then raise exception 'not allowed'; end if;
  update public.company_invites set waiting = false where code = invite_code;
  select name into cname from public.companies where id = inv.company_id;
  if yes then
    perform 1 from public.pros where id = inv.used_by for no key update;
    -- One office per person: they may have been approved by another company in the meantime.
    if exists (select 1 from public.company_members where profile_id = inv.used_by and role in ('owner', 'manager') and company_id <> inv.company_id) then
      raise exception 'already in another office';
    end if;
    -- If they joined as a technician meanwhile, they become the manager (the owner's row is never touched).
    insert into public.company_members (company_id, profile_id, role) values (inv.company_id, inv.used_by, 'manager')
      on conflict (company_id, profile_id) do update set role = 'manager' where public.company_members.role = 'technician';
    if not exists (select 1 from public.company_members where company_id = inv.company_id and profile_id = inv.used_by and role = 'manager') then
      raise exception 'could not make them a manager';
    end if;
    perform public.notify(inv.used_by, format('You are now a manager at %s. The office is open to you.', cname), '/business');
  else
    perform public.notify(inv.used_by, format('The owner of %s declined the manager invite.', cname), '/account');
  end if;
end;
$$;
revoke execute on function public.answer_manager(text, boolean) from public, anon;
grant execute on function public.answer_manager(text, boolean) to authenticated;

-- The quote form's hint for a change quote: whether the license that covers this job now (job_licensed, the one the
-- database checks when the quote is sent) is valid, for the technician's own jobs only.
create or replace function public.my_job_licensed(bid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.job_licensed(b.pro_id, b) from public.bookings b where b.id = bid and b.pro_id = auth.uid();
$$;
revoke execute on function public.my_job_licensed(uuid) from public, anon;
grant execute on function public.my_job_licensed(uuid) to authenticated;

-- 5d. booking_before_insert (0067) as before, with the pro's row held while the job takes the pro's team: a direct
-- booking at the moment the pro joins another team no longer stays with the old team (its office would see a job of a
-- technician who works elsewhere now, and the old office was already told the pro's jobs came back).
create or replace function public.booking_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare co uuid; est numeric;
begin
  -- Only an office proposes another technician (office_assign); a new request never carries one.
  new.swap_proposed_pro := null;
  -- Only accept_quote links a new booking to a quote (the client accepts it there, with its checks): a request
  -- cannot borrow an old, expired or still open quote to set its own price.
  if new.quote_id is not null and new.quote_id::text is distinct from current_setting('nf.accepting_quote', true) then
    new.quote_id := null;
  end if;
  -- What this pro's work photo said when the job was asked: it still counts if the pro edits or deletes the photo.
  if new.pro_id is not null and exists (select 1 from public.pro_photos ph where ph.id = new.ref_photo_id and ph.pro_id = new.pro_id) then
    new.ref_photo_permit := public.photo_needs_permit(new.ref_photo_id);
    new.ref_photo_license := public.photo_needs_license(new.ref_photo_id);
  else
    new.ref_photo_permit := null; new.ref_photo_license := null;
  end if;
  if new.pro_id is not null then
    -- The pro's team as it is now: the row is held (for share) until the job is written, so a move to another team
    -- (accept_invite holds the row from its start) finishes first and the job goes to the new team, or the move waits
    -- for the job and then gives it back to the old team's office with the pro's other open jobs.
    select company_id into co from public.pros where id = new.pro_id and status in ('verified', 'pending') for share;
    if not found then raise exception 'this pro is not available'; end if;
    -- The office sees the job only when NovaFides checked the company.
    new.company_id := (select c.id from public.companies c where c.id = co and c.status = 'verified');
    -- The price of the job: the total of the quote the client is accepting now, else the price the booking page
    -- shows (the price on this pro's photo of this same job, else the pro's own price or else the usual price,
    -- rounded like the page) and never less: a lower price typed into a request is raised to it and kept, so a
    -- $1,500 job stays a $1,500 job later too.
    if new.quote_id is not null and exists (select 1 from public.quotes q where q.id = new.quote_id
         and q.client_id = new.client_id and q.pro_id = new.pro_id and q.total = new.price_estimate) then
      est := new.price_estimate;
    else
      est := greatest(coalesce(new.price_estimate, 0), public.booking_price_floor(new.pro_id, new.service_id, new.ref_photo_id));
      if est > coalesce(new.price_estimate, 0) then new.price_estimate := est; end if;
    end if;
    if not public.pro_works_licensed(new.pro_id)
       and (public.job_needs_license(new.pro_id, new.service_id, est, new.ref_photo_id)
            or public.photo_needs_license(new.ref_photo_id)) then
      raise exception 'license needed: this job needs a CSLB license ($1,000 or more, or a permit)';
    end if;
  elsif not exists (select 1 from public.companies where id = new.company_id and status = 'verified') then
    raise exception 'this company is not available';
  else
    -- A company job: the usual price of the service at least (the booking page shows it), checked again when the
    -- office gives the job to a technician.
    est := public.booking_price_floor(null, new.service_id, null);
    if est > coalesce(new.price_estimate, 0) then new.price_estimate := est; end if;
  end if;
  return new;
end;
$$;

-- 5b. A job runs under the license that covers it (job_licensed, 0076): the pro's own, or the license of the company
-- whose job it is. The older checks on a job (a time picked or moved, a visit confirmed or started, the pro, price,
-- service or accepted quote changed: 0067, 0070, 0074) read the license of the pro's current company, which may be
-- another company's (a pro's own job, or a job of a company the pro left); this one, at the same moments, does not.
create or replace function public.booking_job_license() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.pro_id is not null
     and (new.pro_id is distinct from old.pro_id or new.price_estimate is distinct from old.price_estimate
          or new.service_id is distinct from old.service_id or new.quote_id is distinct from old.quote_id
          or (new.status in ('requested', 'confirmed', 'on_the_way', 'in_progress')
              and (new.status is distinct from old.status or new.starts_at is distinct from old.starts_at)))
     and not public.job_licensed(new.pro_id, new)
     and public.booking_job_needs_license(new.pro_id, new) then
    raise exception 'license needed: this pro has no valid CSLB license for this job now';
  end if;
  return new;
end;
$$;
drop trigger if exists bookings_own_license on public.bookings;
drop function if exists public.booking_own_license();
drop trigger if exists bookings_job_license on public.bookings;
create trigger bookings_job_license before update on public.bookings for each row execute function public.booking_job_license();
-- The older checks no longer judge the job's own pro by the license of the pro's team now: a technician who left the
-- team while its job was under way keeps that job (company_remove_member), under the company's license, and could
-- neither start the work nor have a change quote accepted that the quote form and accept_quote allow (Codex Part 6
-- review 10). booking_job_license above checks that pro at the same moments. They keep what they check besides it: the
-- license of a technician the office proposes to the client (a member of the company whose job it is), and that a
-- visit confirmed, under way or started has a technician.
create or replace function public.booking_license_on_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.swap_proposed_pro is not null and new.swap_proposed_pro is distinct from old.swap_proposed_pro
     and not public.pro_works_licensed(new.swap_proposed_pro)
     and public.booking_job_needs_license(new.swap_proposed_pro, new) then
    raise exception 'license needed: this job needs a CSLB license ($1,000 or more, or a permit)';
  end if;
  return new;
end;
$$;
create or replace function public.booking_license_on_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('confirmed', 'on_the_way', 'in_progress')
     and (new.status is distinct from old.status or new.starts_at is distinct from old.starts_at)
     and new.pro_id is null then
    raise exception 'assign a technician first';
  end if;
  return new;
end;
$$;

-- 6. Upkeep for quotes and invoices, every 15 minutes (pg_cron): a change quote still open on a finished or cancelled
-- job closes (one sent at the very moment the job closed missed the closing in 0075), and unpaid invoices get their
-- gentle reminders (0076).
create or replace function public.deal_upkeep() returns integer
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.quotes q set status = 'closed', decided_at = now()
   where q.status = 'sent' and q.booking_id is not null
     and exists (select 1 from public.bookings b where b.id = q.booking_id and b.status in ('done', 'cancelled'));
  get diagnostics n = row_count;
  return n + public.invoice_reminders();
end;
$$;
revoke execute on function public.deal_upkeep() from public, anon, authenticated;

do $$ begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'deal-upkeep';
  perform cron.schedule('deal-upkeep', '*/15 * * * *', 'select public.deal_upkeep()');
exception when others then raise notice 'pg_cron is not available here: run public.deal_upkeep() by hand';
end $$;
