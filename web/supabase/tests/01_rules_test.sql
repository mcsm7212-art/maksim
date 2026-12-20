-- Rules test: run after the stub, the migration, seed and grants. Every check raises on failure.
\set ON_ERROR_STOP 1
reset role;
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-0000000000c1','c1@x','{"role":"client","full_name":"Anna"}'),
 ('00000000-0000-0000-0000-0000000000c2','c2@x','{"role":"client"}'),
 ('00000000-0000-0000-0000-0000000000a0','o@x','{"role":"company","full_name":"Owner"}'),
 ('00000000-0000-0000-0000-0000000000a1','t1@x','{"role":"pro"}'),
 ('00000000-0000-0000-0000-0000000000a2','t2@x','{"role":"pro"}'),
 ('00000000-0000-0000-0000-0000000000ad','admin@x','{"role":"client"}');
-- New accounts are always clients (0066): roles are given by the site or by hand, never by the sign-up request.
update public.profiles set role = 'company' where id = '00000000-0000-0000-0000-0000000000a0';
update public.profiles set role = 'pro' where id in ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000ad';

create or replace function pg_temp.act(uid text) returns void language plpgsql as $$
begin
  if uid is null then perform set_config('role', 'anon', false); perform set_config('request.jwt.claim.sub', '', false);
  else perform set_config('role', 'authenticated', false); perform set_config('request.jwt.claim.sub', uid, false); end if;
end $$;
create or replace function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', what; end if; raise notice 'ok  %', what; end $$;
-- Booking times as the calendar offers them (0074): the Pacific day today + d at h:00. pg_temp.hours gives a pro the
-- hours 8 AM to 8 PM every day, so 8, 10, 12, 14, 16 and 18 are their times; d from 1 keeps a time two hours ahead.
create or replace function pg_temp.slot(d int, h int) returns timestamptz language sql stable as $$
  select (((now() at time zone 'America/Los_Angeles')::date + d) + make_time(h, 0, 0)) at time zone 'America/Los_Angeles' $$;
create or replace function pg_temp.hours(p uuid) returns void language sql as $$
  insert into public.availability_rules (pro_id, weekday, start_time, end_time) select p, d, '08:00', '20:00' from generate_series(0, 6) d $$;
grant execute on all functions in schema pg_temp to anon, authenticated;

-- signup trigger
select pg_temp.ok((select count(*) from public.profiles) = 6, 'profiles created on signup');
-- role cannot be self-promoted
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
do $$ begin update public.profiles set role = 'admin' where id = auth.uid(); raise exception 'FAIL: self-promotion'; exception when insufficient_privilege or check_violation then null; when others then if sqlerrm like 'FAIL%' then raise; end if; end $$;
select pg_temp.ok((select role from public.profiles where id = auth.uid()) = 'client', 'client cannot make self admin');

-- company signup (pending), with its CSLB number (0071)
select pg_temp.act('00000000-0000-0000-0000-0000000000a0');
insert into public.companies (id, slug, name, trade, owner_id, license_no) values ('10000000-0000-0000-0000-000000000001','bayline','Bayline Plumbing','plumbing', auth.uid(), '1040001');
insert into public.company_members values ('10000000-0000-0000-0000-000000000001', auth.uid(), 'owner');
do $$ begin update public.companies set status = 'verified' where slug = 'bayline'; raise exception 'FAIL: self-verify'; exception when insufficient_privilege then null; end $$;
select pg_temp.act(null);
select pg_temp.ok((select count(*) from public.companies) = 0, 'pending company hidden from public, owner cannot self-verify');

-- technicians join by invite, once NovaFides has checked the company's license (0071)
reset role; update public.companies set status = 'verified' where slug = 'bayline';
select pg_temp.act('00000000-0000-0000-0000-0000000000a0');
insert into public.company_invites (code, company_id) values ('inv1','10000000-0000-0000-0000-000000000001'), ('inv2','10000000-0000-0000-0000-000000000001');
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
insert into public.pros (id, slug, display_name, trade, id_verified) values (auth.uid(), 'mike', 'Mike R.', 'plumbing', false);
do $$ begin update public.pros set id_verified = true where id = auth.uid(); exception when others then null; end $$;
select pg_temp.ok((select not id_verified from public.pros where id = auth.uid()), 'pro cannot self-verify ID');
select public.accept_invite('inv1');
do $$ begin perform public.accept_invite('inv1'); raise exception 'FAIL: reuse'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end $$;
select pg_temp.ok(true, 'invite cannot be reused');
select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
insert into public.pros (id, slug, display_name, trade) values (auth.uid(), 'tom', 'Tom K.', 'plumbing');
select public.accept_invite('inv2');
-- the admin's check below starts from a waiting Bayline (with its number), so the approval itself is tested
select pg_temp.act(null); reset role; update public.companies set status = 'pending' where slug = 'bayline';
select pg_temp.act(null);
select pg_temp.ok((select count(*) from public.companies) = 0, 'a company waiting for the check is hidden again');

-- admin verifies
select pg_temp.act('00000000-0000-0000-0000-0000000000ad');
update public.companies set status = 'verified';
update public.pros set status = 'verified', license_status = 'verified', id_verified = true;
select pg_temp.act(null);
select pg_temp.ok((select count(*) from public.companies) = 1 and (select count(*) from public.pros) = 2, 'public sees verified company and pros');
-- the checks below were written for a Bayline without a license of its own: keep them that way
reset role; update public.companies set license_no = null where slug = 'bayline';

-- Mike and Tom work every day 8 AM to 8 PM (requests take the times the calendar offers, 0074)
select pg_temp.hours('00000000-0000-0000-0000-0000000000a1'); select pg_temp.hours('00000000-0000-0000-0000-0000000000a2');

-- 1) Request a visit: office assigns, then swaps freely, client notified
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
insert into public.bookings (id, client_id, company_id, service_id, status, chosen_by, day_pref, address)
 values ('20000000-0000-0000-0000-000000000001', auth.uid(), '10000000-0000-0000-0000-000000000001', 'faucet-replacement', 'assigning', 'office', 'today', '1 Elm St, San Carlos, CA 94070');
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
select pg_temp.ok((select count(*) from public.bookings) = 0, 'other client cannot see the booking');
select pg_temp.act('00000000-0000-0000-0000-0000000000a0');
select pg_temp.ok(public.office_assign('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a1', now() + interval '3 hours') = 'assigned', 'office assigns a technician');
select pg_temp.ok(public.office_assign('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a2', null,
  (select starts_at from public.bookings where id = '20000000-0000-0000-0000-000000000001')) = 'reassigned', 'office-chosen: office swaps without approval');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select pg_temp.ok((select count(*) from public.notifications where body like '%changed your technician: Mike R. → Tom K.%') = 1, 'client notified about the swap');
select pg_temp.ok((select pro_id from public.bookings where id = '20000000-0000-0000-0000-000000000001') = '00000000-0000-0000-0000-0000000000a2', 'client sees assigned technician');

-- 2) Client chose the technician: office can only propose
insert into public.bookings (id, client_id, company_id, pro_id, service_id, chosen_by, starts_at, address)
 values ('20000000-0000-0000-0000-000000000002', auth.uid(), '10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'faucet-replacement', 'client', pg_temp.slot(1, 10), '2 Elm St, San Carlos, CA 94070');
select pg_temp.act('00000000-0000-0000-0000-0000000000a0');
select pg_temp.ok(public.office_assign('20000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000a2', null, pg_temp.slot(1, 10)) = 'proposed', 'client-chosen: office only proposes');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select pg_temp.ok((select pro_id from public.bookings where id = '20000000-0000-0000-0000-000000000002') = '00000000-0000-0000-0000-0000000000a1', 'technician unchanged until client agrees');
select public.answer_swap('20000000-0000-0000-0000-000000000002', false, '00000000-0000-0000-0000-0000000000a2');
select pg_temp.ok((select pro_id is not null and swap_proposed_pro is null from public.bookings where id = '20000000-0000-0000-0000-000000000002'), 'client keeps their technician');
-- client cannot change status/pro directly
do $$ begin update public.bookings set pro_id = '00000000-0000-0000-0000-0000000000a2' where id = '20000000-0000-0000-0000-000000000002'; exception when insufficient_privilege then null; end $$;
select pg_temp.ok((select pro_id from public.bookings where id = '20000000-0000-0000-0000-000000000002') = '00000000-0000-0000-0000-0000000000a1', 'direct booking edits blocked');

-- 3) Job done -> verified counter, review, reply (each step follows the one before it, 0074)
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select public.set_booking_status('20000000-0000-0000-0000-000000000002', 'confirmed', pg_temp.slot(1, 10));
select public.set_booking_status('20000000-0000-0000-0000-000000000002', 'in_progress');
select public.set_booking_status('20000000-0000-0000-0000-000000000002', 'done');
select pg_temp.ok((select jobs_count from public.pro_services where pro_id = auth.uid() and service_id = 'faucet-replacement') = 1, 'job counter +1 on done');
update public.pro_services set jobs_count = 500, price = 300 where pro_id = auth.uid();
insert into public.pro_services (pro_id, service_id, price, jobs_count) values (auth.uid(), 'running-toilet-repair', 200, 99);
select pg_temp.ok((select jobs_count from public.pro_services where pro_id = auth.uid() and service_id = 'running-toilet-repair') = 0, 'new service starts at 0 jobs');
select pg_temp.ok((select jobs_count from public.pro_services where pro_id = auth.uid() and service_id = 'faucet-replacement') = 1, 'pro cannot inflate job counter');
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
do $$ begin insert into public.reviews (booking_id, client_id, pro_id, punctuality, workmanship, cleanliness, communication, pricing)
  values ('20000000-0000-0000-0000-000000000002', auth.uid(), '00000000-0000-0000-0000-0000000000a1', 1,1,1,1,1); raise exception 'FAIL: fake review';
  exception when insufficient_privilege then null; end $$;
select pg_temp.ok(true, 'stranger cannot review');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
insert into public.reviews (id, booking_id, client_id, pro_id, company_id, punctuality, workmanship, cleanliness, communication, pricing, body)
  values ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002', auth.uid(), '00000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-000000000001', 5,5,4,5,5, 'Great job');
select pg_temp.act(null);
select pg_temp.ok((select count(*) from public.reviews) = 0, 'review hidden until publish date');
reset role; update public.reviews set publish_at = now() - interval '1 minute'; 
select pg_temp.act(null);
select pg_temp.ok((select rating from public.pro_stats where pro_id = '00000000-0000-0000-0000-0000000000a1') = 4.80, 'public rating 4.80 after publish');
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
do $$ begin insert into public.review_replies (review_id, author_id, body) values ('30000000-0000-0000-0000-000000000001', auth.uid(), repeat('x', 601)); raise exception 'FAIL: long reply';
  exception when check_violation then null; end $$;
insert into public.review_replies (review_id, author_id, body) values ('30000000-0000-0000-0000-000000000001', auth.uid(), 'Thank you!');
select pg_temp.ok(true, 'reply limited to 600 chars');
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
do $$ begin update public.reviews set workmanship = 5; delete from public.reviews; end $$;
reset role;
select pg_temp.ok((select count(*) from public.reviews where cleanliness = 4) = 1, 'pro cannot edit or delete reviews');
-- 4) double booking, company fill-in, contacts, roles, online toggle
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
insert into public.bookings (client_id, pro_id, company_id, starts_at, address) values (auth.uid(), '00000000-0000-0000-0000-0000000000a2', null, pg_temp.slot(2, 10), '4 Elm St, San Carlos, CA 94070');
select pg_temp.ok((select company_id from public.bookings where starts_at = pg_temp.slot(2, 10)) = '10000000-0000-0000-0000-000000000001', 'company filled from the chosen technician');
do $$ begin insert into public.bookings (client_id, pro_id, starts_at, address) values (auth.uid(), '00000000-0000-0000-0000-0000000000a2', pg_temp.slot(2, 10), '4 Elm St, San Carlos, CA 94070'); raise exception 'FAIL: double';
  exception when unique_violation or exclusion_violation then null; end $$;
select pg_temp.ok(true, 'same time cannot be booked twice');
-- a visit takes two hours: one starting an hour into it is refused too, even one an office puts in directly (0074)
select pg_temp.act(null); reset role;
do $$ begin insert into public.bookings (client_id, pro_id, starts_at, status, chosen_by, address) values ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a2', pg_temp.slot(2, 10) + interval '1 hour', 'confirmed', 'office', '5 Elm St, San Carlos, CA 94070'); raise exception 'FAIL: overlap';
  exception when exclusion_violation then null; end $$;
select pg_temp.ok(true, 'a visit that overlaps another visit of the same pro is refused (0074)');
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
select pg_temp.act(null);
select pg_temp.ok((select count(*) from public.pro_busy_times('00000000-0000-0000-0000-0000000000a2')) >= 1, 'public sees busy times without client details');
select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select pg_temp.ok((select count(*) from public.profiles where id = '00000000-0000-0000-0000-0000000000c2') = 1, 'technician sees own client contact');
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select pg_temp.ok((select count(*) from public.profiles where id = '00000000-0000-0000-0000-0000000000c2') = 0, 'other pro does not see that client');
select public.set_online(4);
select pg_temp.ok((select online_until > now() from public.pros where id = auth.uid()), 'pro goes online');
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
select public.become('pro');
do $$ begin perform public.become('company'); raise exception 'FAIL: role twice'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end $$;
select pg_temp.ok((select role from public.profiles where id = auth.uid()) = 'pro', 'client becomes pro once');
-- 5) work photos
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
insert into public.pro_photos (pro_id, url, caption) values (auth.uid(), 'https://x/p1.jpg', 'Water heater install');
insert into public.pro_photos (pro_id, url, kind, booking_id) values (auth.uid(), 'https://x/b1.jpg', 'before', '20000000-0000-0000-0000-000000000002');
do $$ begin insert into public.pro_photos (pro_id, url, kind, booking_id) values (auth.uid(), 'https://x/b2.jpg', 'before', '20000000-0000-0000-0000-000000000001'); raise exception 'FAIL: photo on other job';
  exception when insufficient_privilege then null; end $$;
select pg_temp.ok(true, 'pro cannot attach photos to someone else''s job');
select pg_temp.act(null);
select pg_temp.ok((select count(*) from public.pro_photos) = 1, 'public sees portfolio only, not job photos');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select pg_temp.ok((select count(*) from public.pro_photos where kind = 'before') = 1, 'client sees before photo of own job');
select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
do $$ begin delete from public.pro_photos; end $$;
reset role;
select pg_temp.ok((select count(*) from public.pro_photos) = 2, 'other pro cannot delete photos');
-- 6) low rating cool-off, double-blind publishing
reset role;
update public.bookings set status = 'done' where id = '20000000-0000-0000-0000-000000000001';
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
insert into public.reviews (id, booking_id, client_id, pro_id, punctuality, workmanship, cleanliness, communication, pricing, body)
  values ('30000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', auth.uid(), '00000000-0000-0000-0000-0000000000a2', 1, 2, 2, 1, 2, 'Late and messy');
select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
do $$ begin insert into public.review_replies (review_id, author_id, body) values ('30000000-0000-0000-0000-000000000002', auth.uid(), 'That is not true!'); raise exception 'FAIL: no cool-off';
  exception when others then if sqlerrm not like 'cool-off%' then raise; end if; end $$;
select pg_temp.ok(true, 'pro waits 1 hour before replying to a low rating');
select pg_temp.ok((select count(*) from public.reviews where id = '30000000-0000-0000-0000-000000000002') = 0, 'pro does not see the review before rating the client');
do $$ begin insert into public.client_ratings (booking_id, pro_id, client_id, agreements, access, payment) values ('20000000-0000-0000-0000-000000000001', auth.uid(), '00000000-0000-0000-0000-0000000000c2', 1, 1, 1); raise exception 'FAIL: rated another client';
  exception when insufficient_privilege then null; end $$;
select pg_temp.ok(true, 'a pro rates only the client of that job (0068)');
insert into public.client_ratings (booking_id, pro_id, client_id, agreements, access, payment) values ('20000000-0000-0000-0000-000000000001', auth.uid(), '00000000-0000-0000-0000-0000000000c1', 4, 5, 5);
select pg_temp.ok((select count(*) from public.reviews where id = '30000000-0000-0000-0000-000000000002') = 1, 'review published once both sides rated');
reset role;
update public.pros set status = 'pending' where id = '00000000-0000-0000-0000-0000000000a2';
select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select pg_temp.ok((select count(*) from public.client_ratings) = 1, 'a new, not yet checked pro still sees the rating they wrote (0068)');
reset role;
update public.pros set status = 'verified' where id = '00000000-0000-0000-0000-0000000000a2';
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select pg_temp.ok((select count(*) from public.client_ratings) = 0, 'client cannot see how pro rated them');
-- 7) chat
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
insert into public.conversations (id, client_id, pro_id) values ('40000000-0000-0000-0000-000000000001', auth.uid(), '00000000-0000-0000-0000-0000000000a1');
insert into public.messages (conversation_id, sender_id, body) values ('40000000-0000-0000-0000-000000000001', auth.uid(), 'Hi, can you fix a leak? call me 650-555-1234');
select pg_temp.ok((select flagged from public.messages limit 1), 'phone number before booking is flagged');
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select pg_temp.ok((select count(*) from public.messages) = 1, 'pro sees the message');
select pg_temp.ok((select count(*) from public.profiles where id = '00000000-0000-0000-0000-0000000000c2') = 1, 'pro sees name of client who wrote');
select pg_temp.ok((select count(*) from public.notifications where link like '/messages/%') = 1, 'pro notified about the message');
insert into public.messages (conversation_id, sender_id, body) values ('40000000-0000-0000-0000-000000000001', auth.uid(), 'Sure, tomorrow at 10?');
select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select pg_temp.ok((select count(*) from public.messages) = 0, 'other pro cannot read the chat');
do $$ begin insert into public.messages (conversation_id, sender_id, body) values ('40000000-0000-0000-0000-000000000001', auth.uid(), 'spam'); raise exception 'FAIL: outsider wrote';
  exception when insufficient_privilege then null; end $$;
select pg_temp.ok(true, 'outsider cannot write into the chat');
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
do $$ begin insert into public.conversations (client_id, pro_id) values (auth.uid(), '00000000-0000-0000-0000-0000000000a1'); raise exception 'FAIL: dup';
  exception when unique_violation then null; end $$;
select pg_temp.ok(true, 'one conversation per client and pro');
-- 8) photo messages
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
insert into public.messages (conversation_id, sender_id, body, photo_url) values ('40000000-0000-0000-0000-000000000001', auth.uid(), '', 'https://x/leak.jpg');
select pg_temp.ok(true, 'photo message without text is allowed');
do $$ begin insert into public.messages (conversation_id, sender_id, body) values ('40000000-0000-0000-0000-000000000001', auth.uid(), ''); raise exception 'FAIL: empty';
  exception when check_violation then null; end $$;
select pg_temp.ok(true, 'empty message without photo is rejected');
-- 9) online area
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select public.set_online(4, 'Redwood City');
select pg_temp.ok((select online_area = 'Redwood City' and online_until > now() from public.pros where id = auth.uid()), 'pro goes online in a chosen city');
select public.set_online(0);
select pg_temp.ok((select online_until is null from public.pros where id = auth.uid()), 'pro goes offline');
-- 10) invoices
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
insert into public.invoices (id, booking_id, created_by, items, tax_rate, subtotal, total, status) values
 ('50000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', auth.uid(),
  '[{"kind":"labor","description":"Faucet install","qty":1,"price":200},{"kind":"material","description":"Faucet","qty":1,"price":100},{"kind":"discount","description":"Trip fee credit","qty":1,"price":95}]',
  9.375, 1, 1, 'draft');
select pg_temp.ok((select total from public.invoices) = 214.38, 'totals computed by server (labor + materials + tax on materials - credit)');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select pg_temp.ok((select count(*) from public.invoices) = 0, 'client does not see a draft');
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
update public.invoices set status = 'sent';
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select pg_temp.ok((select count(*) from public.invoices where status = 'sent') = 1, 'client sees the sent invoice');
select pg_temp.ok((select count(*) from public.notifications where body like 'New invoice NF-%: $214.38.') = 1, 'client notified about the invoice');
update public.invoices set status = 'paid';
select pg_temp.ok((select status from public.invoices) = 'sent', 'client cannot mark an invoice paid');
select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
do $$ begin insert into public.invoices (booking_id, created_by, items) values ('20000000-0000-0000-0000-000000000002', auth.uid(), '[{"kind":"labor","description":"x","qty":1,"price":1}]'); raise exception 'FAIL: other pro billed';
  exception when insufficient_privilege then null; end $$;
select pg_temp.ok(true, 'another pro cannot bill this job');
select pg_temp.act('00000000-0000-0000-0000-0000000000a0');
select pg_temp.ok((select count(*) from public.invoices) = 1, 'company office sees its technician invoice');
update public.invoices set status = 'paid';
do $$ begin update public.invoices set notes = 'changed'; raise exception 'FAIL: edited paid'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end $$;
select pg_temp.ok((select paid_at is not null from public.invoices), 'office marks paid; paid invoice is locked');
-- 11) calendar
select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
insert into public.pro_private (pro_id, calendar_token, busy_ics_url) values (auth.uid(), 'tok-abcdefghijklmnopqrstuvwxyz', 'https://calendar.google.com/calendar/ical/secret/basic.ics');
insert into public.pro_busy (pro_id, starts_at, ends_at) values (auth.uid(), '2030-01-02 09:00-08', '2030-01-02 12:00-08');
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select pg_temp.ok((select count(*) from public.pro_private) = 0, 'other pros cannot see calendar secrets');
do $$ begin insert into public.pro_busy (pro_id, starts_at, ends_at) values ('00000000-0000-0000-0000-0000000000a2', '2030-01-03 09:00-08', '2030-01-03 10:00-08'); raise exception 'FAIL: wrote busy for other';
  exception when insufficient_privilege then null; end $$;
select pg_temp.ok(true, 'pro cannot add busy times for someone else');
select pg_temp.act(null);
select pg_temp.ok((select count(*) from public.pro_busy_ranges('00000000-0000-0000-0000-0000000000a2') where starts_at = '2030-01-02 09:00-08') = 1, 'public sees imported busy range (time only)');
select pg_temp.ok((select count(*) from public.calendar_feed('tok-abcdefghijklmnopqrstuvwxyz')) >= 1, 'calendar app reads jobs with the secret token');
select pg_temp.ok((select count(*) from public.calendar_feed('wrong-token-wrong-token-xx')) = 0, 'wrong token gets nothing');
-- 12) short addresses
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select pg_temp.ok(public.set_handle('Mike-Plumber') = 'mike-plumber', 'pro picks a short address');
select pg_temp.ok((select pro_id from public.pro_handles where handle = 'mike') = auth.uid(), 'old address keeps pointing to the pro');
do $$ begin perform public.set_handle('search'); raise exception 'FAIL: reserved'; exception when others then if sqlerrm not like 'handle:%' then raise; end if; end $$;
select pg_temp.ok(true, 'site words like "search" are reserved');
select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
do $$ begin perform public.set_handle('mike'); raise exception 'FAIL: took old handle'; exception when others then if sqlerrm not like 'handle:%' then raise; end if; end $$;
select pg_temp.ok(true, 'nobody can take another pro''s old address');
do $$ begin perform public.set_handle('a'); raise exception 'FAIL: short'; exception when others then if sqlerrm not like 'handle:%' then raise; end if; end $$;
select pg_temp.ok(true, 'too short address rejected');
-- 13) founding pros
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
update public.pros set founding_pro = false where id = auth.uid();
select pg_temp.ok((select founding_pro from public.pros where id = auth.uid()), 'pros who joined at launch are Founding Pros and cannot remove or fake it');
-- 14) social
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
insert into public.pro_saves (user_id, pro_id) values (auth.uid(), '00000000-0000-0000-0000-0000000000a1');
insert into public.pro_saves (user_id, pro_id, status) values (auth.uid(), '00000000-0000-0000-0000-0000000000a2', 'hidden');
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
select pg_temp.ok((select count(*) from public.pro_saves) = 0, 'nobody sees another person''s saved or hidden pros');
select pg_temp.ok((select saves from public.save_counts(array['00000000-0000-0000-0000-0000000000a1'::uuid])) = 1, 'public sees only the number of saves');
do $$ begin insert into public.posts (pro_id, body) values ('00000000-0000-0000-0000-0000000000a1', 'fake'); raise exception 'FAIL: client posted as pro';
  exception when insufficient_privilege then null; end $$;
select pg_temp.ok(true, 'a client cannot post as a pro');
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
insert into public.posts (id, pro_id, body) values ('60000000-0000-0000-0000-000000000001', auth.uid(), 'New tankless heater in San Carlos');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select pg_temp.ok((select count(*) from public.notifications where body like 'New post from%') = 1, 'people who saved the pro are notified about a new post');
insert into public.post_likes (post_id, user_id) values ('60000000-0000-0000-0000-000000000001', auth.uid());
do $$ begin insert into public.post_likes (post_id, user_id) values ('60000000-0000-0000-0000-000000000001', auth.uid()); raise exception 'FAIL: double like';
  exception when unique_violation then null; end $$;
select pg_temp.ok(true, 'one like per person');
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
insert into public.posts (pro_id, body) values (auth.uid(), 'two'), (auth.uid(), 'three');
do $$ begin insert into public.posts (pro_id, body) values (auth.uid(), 'four'); raise exception 'FAIL: spam';
  exception when others then if sqlerrm not like 'post limit%' then raise; end if; end $$;
select pg_temp.ok(true, 'max 3 posts per day');
insert into public.pro_recommendations (pro_id, colleague_id, note) values (auth.uid(), '00000000-0000-0000-0000-0000000000a2', 'Great for drains');
do $$ begin insert into public.pro_recommendations (pro_id, colleague_id) values (auth.uid(), auth.uid()); raise exception 'FAIL: self rec';
  exception when check_violation then null; end $$;
select pg_temp.ok(true, 'a pro cannot recommend themselves');
select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select pg_temp.ok((select count(*) from public.notifications where body like '%recommends you%') = 1, 'the colleague is notified about the recommendation');
do $$ begin insert into public.pro_recommendations (pro_id, colleague_id) values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2'); raise exception 'FAIL: rec as other';
  exception when insufficient_privilege or unique_violation then null; end $$;
select pg_temp.ok(true, 'nobody can recommend on behalf of another pro');
select pg_temp.act(null);
select pg_temp.ok((select count(*) from public.popular_pros(8)) >= 1, 'popular pros list works for visitors');
-- 15) urgent calls
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select public.set_urgent(true, 75);
select pg_temp.ok((select urgent_ok and urgent_fee = 75 from public.pros where id = auth.uid()), 'a pro turns on urgent calls with a call-out fee');
do $$ begin perform public.set_urgent(true, 9999); raise exception 'FAIL: huge urgent fee';
  exception when check_violation then null; end $$;
select pg_temp.ok(true, 'urgent fee is capped at $500');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select public.set_urgent(true, 10);
select pg_temp.act(null);
select pg_temp.ok((select count(*) from public.pros where urgent_ok) = 1, 'a client cannot switch on urgent calls for anyone; visitors can see who takes them');
-- 16) community: comments, questions & answers, the Lounge
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
insert into public.post_comments (post_id, user_id, body) values ('60000000-0000-0000-0000-000000000001', auth.uid(), 'Looks great!');
select pg_temp.ok((select author_name from public.post_comments limit 1) = 'Anna', 'comment shows a short public name');
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
delete from public.post_comments;
select pg_temp.ok((select count(*) from public.post_comments) = 1, 'nobody deletes someone else''s comment');
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select pg_temp.ok((select count(*) from public.notifications where body like '%commented on your post.') = 1, 'pro is notified about a comment');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
insert into public.questions (id, user_id, trade, title, body) values ('70000000-0000-0000-0000-000000000001', auth.uid(), 'plumbing', 'Why do my pipes bang?', 'When I close the tap.');
do $$ begin insert into public.answers (question_id, pro_id, body) values ('70000000-0000-0000-0000-000000000001', auth.uid(), 'fake'); raise exception 'FAIL: client answered';
  exception when insufficient_privilege or foreign_key_violation then null; end $$;
select pg_temp.ok(true, 'only verified pros answer questions');
select pg_temp.act(null);
select pg_temp.ok((select count(*) from public.questions) = 1, 'visitors can read questions');
select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
insert into public.answers (id, question_id, pro_id, body) overriding system value values (900, '70000000-0000-0000-0000-000000000001', auth.uid(), 'Water hammer: add an arrestor.');
do $$ begin insert into public.answers (question_id, pro_id, body) values ('70000000-0000-0000-0000-000000000001', auth.uid(), 'again'); raise exception 'FAIL: two answers';
  exception when unique_violation then null; end $$;
select pg_temp.ok(true, 'one answer per pro per question');
do $$ begin insert into public.answer_votes (answer_id, user_id) values (900, auth.uid()); raise exception 'FAIL: self vote';
  exception when insufficient_privilege then null; end $$;
select pg_temp.ok(true, 'a pro cannot upvote their own answer');
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
insert into public.answer_votes (answer_id, user_id) values (900, auth.uid());
do $$ begin perform public.mark_best('70000000-0000-0000-0000-000000000001', 900); raise exception 'FAIL: stranger picked best';
  exception when others then if sqlerrm not like 'not your question%' then raise; end if; end $$;
select pg_temp.ok(true, 'only the asker picks the best answer');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select pg_temp.ok((select count(*) from public.notifications where body like '%answered your question.') = 1, 'asker is notified about an answer');
select public.mark_best('70000000-0000-0000-0000-000000000001', 900);
select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select pg_temp.ok((select count(*) from public.notifications where body like '%picked your answer as the best.') = 1, 'pro is notified when picked as best');
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
insert into public.lounge_posts (id, pro_id, kind, body) values ('80000000-0000-0000-0000-000000000001', auth.uid(), 'handoff', 'Have a panel job in Belmont next week, need an electrician.');
select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
insert into public.lounge_replies (post_id, pro_id, body) values ('80000000-0000-0000-0000-000000000001', auth.uid(), 'I can take it.');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select pg_temp.ok((select count(*) from public.lounge_posts) = 0, 'clients cannot see the pros Lounge');
do $$ begin insert into public.lounge_posts (pro_id, body) values (auth.uid(), 'hello'); raise exception 'FAIL: client posted in lounge';
  exception when insufficient_privilege or foreign_key_violation then null; end $$;
select pg_temp.ok(true, 'clients cannot post in the Lounge');
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select pg_temp.ok((select count(*) from public.lounge_replies) = 1 and (select count(*) from public.notifications where body like '%replied in the Lounge.') = 1, 'pros read Lounge replies and get notified');
-- 17) taking jobs, colleague chat settings, neighbors, construction
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select public.set_accepting(false, null);
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
do $$ begin insert into public.bookings (client_id, company_id, pro_id, service_id, chosen_by, starts_at)
  values (auth.uid(), '10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'faucet-replacement', 'client', now() + interval '2 days');
  raise exception 'FAIL: booked a paused pro';
exception when others then if sqlerrm not like 'pro not accepting%' then raise; end if; end $$;
select pg_temp.ok(true, 'a pro who paused jobs cannot be booked');
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select public.set_accepting(false, (now() - interval '1 day')::date);
select pg_temp.ok(public.pro_accepting(auth.uid()), 'a pause with an end date ends by itself');
select public.set_accepting(true, null);
select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
update public.pros set colleague_chat = 'off' where id = auth.uid();
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
do $$ begin insert into public.conversations (client_id, pro_id) values (auth.uid(), '00000000-0000-0000-0000-0000000000a2'); raise exception 'FAIL: wrote to closed colleague';
  exception when others then if sqlerrm not like 'colleague chat closed%' then raise; end if; end $$;
select pg_temp.ok(true, 'colleague chat off: other pros cannot start a chat');
select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
update public.pros set colleague_chat = 'contacts' where id = auth.uid();
insert into public.pro_contacts (pro_id, colleague_id) values (auth.uid(), '00000000-0000-0000-0000-0000000000a1');
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
insert into public.conversations (id, client_id, pro_id) values ('90000000-0000-0000-0000-000000000001', auth.uid(), '00000000-0000-0000-0000-0000000000a2');
insert into public.messages (conversation_id, sender_id, body) values ('90000000-0000-0000-0000-000000000001', auth.uid(), 'My cell is 650 555 0100');
select pg_temp.ok((select not flagged from public.messages where body like 'My cell%'), 'only colleagues in my list: they can write, phones allowed');
select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
update public.pros set colleague_chat = 'off' where id = auth.uid();
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
do $$ begin insert into public.messages (conversation_id, sender_id, body) values ('90000000-0000-0000-0000-000000000001', auth.uid(), 'hello?'); raise exception 'FAIL: wrote after off';
  exception when others then if sqlerrm not like 'colleague chat closed%' then raise; end if; end $$;
select pg_temp.ok(true, 'turning colleague chat off also stops old chats');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
insert into public.neighbor_settings (user_id, open, city, scope, interests) values (auth.uid(), true, 'San Carlos', 'city', '{electrical}');
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
insert into public.neighbor_settings (user_id, open, city, street, scope) values (auth.uid(), true, 'San Carlos', 'Elm St', 'street');
select pg_temp.ok((select count(*) from public.my_neighbors()) = 0, 'street circle: a neighbor without the same street is not shown');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select pg_temp.ok((select count(*) from public.neighbor_settings) = 1, 'nobody reads other people''s neighbor settings');
update public.neighbor_settings set street = ' elm st' where user_id = auth.uid();
select pg_temp.ok((select street from public.my_neighbors() limit 1) = 'Elm St', 'same street: neighbors find each other');
insert into public.conversations (id, client_id, peer_id) values ('90000000-0000-0000-0000-000000000002', auth.uid(), '00000000-0000-0000-0000-0000000000c2');
insert into public.messages (conversation_id, sender_id, body) values ('90000000-0000-0000-0000-000000000002', auth.uid(), 'Hi neighbor!');
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
select pg_temp.ok((select count(*) from public.messages where conversation_id = '90000000-0000-0000-0000-000000000002') = 1
  and (select count(*) from public.notifications where body like 'New message from Anna%') = 1, 'neighbor gets the message and a notification');
insert into public.neighbor_blocks (user_id, blocked_id) values (auth.uid(), '00000000-0000-0000-0000-0000000000c1');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
do $$ begin insert into public.messages (conversation_id, sender_id, body) values ('90000000-0000-0000-0000-000000000002', auth.uid(), 'hello?'); raise exception 'FAIL: wrote after block';
  exception when others then if sqlerrm not like 'neighbor chat closed%' then raise; end if; end $$;
select pg_temp.ok(true, 'a blocked neighbor cannot write any more');
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
do $$ begin insert into public.conversations (client_id, peer_id) values (auth.uid(), '00000000-0000-0000-0000-0000000000a1'); raise exception 'FAIL: chat with non-neighbor';
  exception when others then if sqlerrm not like 'neighbor chat closed%' then raise; end if; end $$;
select pg_temp.ok(true, 'no chat with people who are not matched neighbors');
select pg_temp.act(null);
select pg_temp.ok((select count(*) from public.services where trade = 'construction') >= 10, 'construction services are in the catalog');
-- 18) job photos in the portfolio, photo-search allowance
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
insert into public.pro_photos (id, pro_id, url, kind, booking_id) values ('a0000000-0000-0000-0000-000000000001', auth.uid(), 'https://x/after.jpg', 'after', '20000000-0000-0000-0000-000000000002');
select pg_temp.ok((select service_id from public.pro_photos where id = 'a0000000-0000-0000-0000-000000000001') = 'faucet-replacement', 'job photos are tagged with the job''s service');
select pg_temp.act(null);
select pg_temp.ok((select count(*) from public.pro_photos where id = 'a0000000-0000-0000-0000-000000000001') = 0, 'job photos are private by default');
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
update public.pro_photos set public = true where id = 'a0000000-0000-0000-0000-000000000001';
select pg_temp.act(null);
select pg_temp.ok((select count(*) from public.pro_photos where id = 'a0000000-0000-0000-0000-000000000001') = 1, 'a pro can show a job photo on their page');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select public.hide_job_photos('20000000-0000-0000-0000-000000000002');
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
update public.pro_photos set public = true where id = 'a0000000-0000-0000-0000-000000000001';
select pg_temp.act(null);
select pg_temp.ok((select count(*) from public.pro_photos where id = 'a0000000-0000-0000-0000-000000000001') = 0, 'the client can hide job photos, and the pro cannot show them again');
select pg_temp.ok(public.photo_search_quota('t', 2) and public.photo_search_quota('t', 2) and not public.photo_search_quota('t', 2), 'photo search has a daily allowance');
-- 19) parts installed on jobs
select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
do $$ begin insert into public.job_parts (booking_id, pro_id, brand, part_no, name) values ('20000000-0000-0000-0000-000000000002', auth.uid(), 'Grohe', '47678000', 'cartridge'); raise exception 'FAIL: part on someone else''s job';
  exception when insufficient_privilege then null; end $$;
select pg_temp.ok(true, 'a pro records parts only on their own jobs');
update public.bookings set status = 'done' where id = '20000000-0000-0000-0000-000000000001';
select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
insert into public.job_parts (booking_id, pro_id, brand, part_no, name) values ('20000000-0000-0000-0000-000000000001', auth.uid(), 'Grohe', '47 678 000', 'Pressure balance cartridge');
select pg_temp.act(null);
select pg_temp.ok((select exact from public.parts_lookup(array['G47678000'], null, null)) and (select exact from public.parts_lookup(array['47-678-000'], null, null)) and (select count(*) from public.parts_lookup(array['678000'], null, null)) = 1 and (select count(*) from public.parts_lookup(array['999'], null, null)) = 0, 'part number lookup ignores spaces, dashes and a brand prefix');
select pg_temp.ok((select count(*) from public.parts_lookup('{}', 'GROHE', 'shower pressure balance cartridge')) = 1, 'lookup by brand and part words works for visitors');
-- 20) quotes in chat → agreed price → time → done → client confirms; problem reports
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
insert into public.conversations (id, client_id, pro_id) values ('91000000-0000-0000-0000-000000000001', auth.uid(), '00000000-0000-0000-0000-0000000000a1');
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
create temp table qv (n int, id uuid);
grant all on qv to authenticated;
insert into qv select 1, public.send_quote('91000000-0000-0000-0000-000000000001', 'Replace shower cartridge',
  '[{"kind":"labor","label":"Labor","amount":250},{"kind":"material","label":"Cartridge","amount":120},{"kind":"discount","label":"First visit","amount":20}]', 'Old part removed', null, null, 'shower-valve-cartridge-replacement');
select pg_temp.ok((select total from public.quotes where id = (select id from qv where n = 1)) = 350, 'quote total is computed by the server (discount subtracted)');
insert into qv select 2, public.send_quote('91000000-0000-0000-0000-000000000001', 'Replace shower cartridge + stops', '[{"kind":"labor","label":"Labor","amount":300},{"kind":"material","label":"Cartridge and stops","amount":150}]');
select pg_temp.ok((select status from public.quotes where id = (select id from qv where n = 1)) = 'replaced' and (select version from public.quotes where id = (select id from qv where n = 2)) = 2, 'a new quote is a new version; the old one stays as replaced');
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
select pg_temp.ok((select count(*) from public.quotes) = 0, 'other people cannot see a quote');
do $$ begin perform public.accept_quote((select id from qv where n = 2)); raise exception 'FAIL: stranger accepted';
  exception when others then if sqlerrm not like 'not your quote%' then raise; end if; end $$;
select pg_temp.ok(true, 'only the client can accept a quote');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
do $$ begin perform public.accept_quote((select id from qv where n = 1)); raise exception 'FAIL: accepted old version';
  exception when others then if sqlerrm not like 'quote is no longer open%' then raise; end if; end $$;
insert into qv select 3, public.accept_quote((select id from qv where n = 2));
select pg_temp.ok((select status = 'needs_time' and price_estimate = 450 from public.bookings where id = (select id from qv where n = 3)), 'accepting creates a job with the agreed price that still needs a time');
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
do $$ begin perform public.set_booking_status((select id from qv where n = 3), 'confirmed'); raise exception 'FAIL: confirmed without time';
  exception when others then if sqlerrm not like '%not picked a time%' then raise; end if; end $$;
select pg_temp.ok(true, 'the pro cannot confirm before the client picks a time');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select public.set_booking_time((select id from qv where n = 3), pg_temp.slot(3, 12), '100 Main St, San Carlos');
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select public.set_booking_status((select id from qv where n = 3), 'confirmed', pg_temp.slot(3, 12));
select public.set_booking_status((select id from qv where n = 3), 'in_progress');
select public.set_booking_status((select id from qv where n = 3), 'done');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select public.confirm_done((select id from qv where n = 3));
select pg_temp.ok((select client_confirmed_at is not null from public.bookings where id = (select id from qv where n = 3)), 'the client confirms the finished job');
insert into public.problems (booking_id, reporter_id, kind, body) values ((select id from qv where n = 3), auth.uid(), 'quality', 'The shower still drips.');
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select pg_temp.ok((select count(*) from public.problems) = 1 and (select count(*) from public.notifications where body like 'A problem was reported%') = 1, 'the pro sees the problem report and is notified');
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
select pg_temp.ok((select count(*) from public.problems) = 0, 'outsiders cannot see problem reports');
-- 21) trust fields, pinned posts, colleague notifications
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
update public.pros set insured = true where id = auth.uid();
select pg_temp.ok((select not insured and insurance_claimed from public.pros where id = auth.uid()), 'a pro cannot give themselves the Insured badge (only a claim)');
update public.posts set pinned = true where pro_id = auth.uid();
select pg_temp.ok((select count(*) from public.posts where pinned) = 3, 'a pro pins up to 3 posts') ;
-- 22) demo profiles cannot be booked; work requests are private to the two sides
select pg_temp.act(null);
reset role;
update public.pros set is_demo = true where id = '00000000-0000-0000-0000-0000000000a2';
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
do $$ begin insert into public.bookings (client_id, pro_id, service_id, chosen_by, starts_at) values (auth.uid(), '00000000-0000-0000-0000-0000000000a2', 'faucet-replacement', 'client', now() + interval '5 days');
  raise exception 'FAIL: booked a demo profile';
exception when others then if sqlerrm not like 'demo profile%' then raise; end if; end $$;
select pg_temp.ok(true, 'demo profiles cannot be booked');
insert into public.work_requests (client_id, pro_id) values (auth.uid(), '00000000-0000-0000-0000-0000000000a1');
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
select pg_temp.ok((select count(*) from public.work_requests) = 0, 'others cannot see who asked a pro');
select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
update public.pros set is_demo = false where id = auth.uid();
select pg_temp.ok((select is_demo from public.pros where id = auth.uid()), 'a pro cannot remove the demo label');
-- 23) honest rating: patterns count less, honest one-off negatives count in full, helpful votes
select pg_temp.act(null);
reset role;
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-0000000000b1','b1@x','{"role":"pro"}'), ('00000000-0000-0000-0000-0000000000b2','b2@x','{"role":"pro"}'), ('00000000-0000-0000-0000-0000000000b3','b3@x','{"role":"pro"}'),
 ('00000000-0000-0000-0000-0000000000e1','e1@x','{"role":"client"}'), ('00000000-0000-0000-0000-0000000000e2','e2@x','{"role":"client"}'), ('00000000-0000-0000-0000-0000000000e3','e3@x','{"role":"client"}'),
 ('00000000-0000-0000-0000-0000000000e4','e4@x','{"role":"client"}'), ('00000000-0000-0000-0000-0000000000e5','e5@x','{"role":"client"}'), ('00000000-0000-0000-0000-0000000000e6','e6@x','{"role":"client"}'),
 ('00000000-0000-0000-0000-0000000000e7','e7@x','{"role":"client"}');
set session_replication_role = replica;
insert into public.pros (id, slug, display_name, trade) select ('00000000-0000-0000-0000-0000000000' || p)::uuid, 'rate-' || p, 'Pro ' || p, 'plumbing' from unnest(array['b1','b2','b3']) p;
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, starts_at)
select ('5' || c || p || '000-0000-0000-0000-000000000000')::uuid, ('00000000-0000-0000-0000-0000000000' || c)::uuid, ('00000000-0000-0000-0000-0000000000' || p)::uuid,
       'faucet-replacement', 'done', 'client', now() - interval '3 days'
from unnest(array['e1','e2','e3','e4','e5','e6','e7']) c, unnest(array['b1','b2','b3']) p;
set session_replication_role = origin;
create or replace function pg_temp.rv(c text, p text, sc int) returns void language sql as $$
  insert into public.reviews (id, booking_id, client_id, pro_id, punctuality, workmanship, cleanliness, communication, pricing, publish_at)
  values (('6' || c || p || '000-0000-0000-0000-000000000000')::uuid, ('5' || c || p || '000-0000-0000-0000-000000000000')::uuid,
          ('00000000-0000-0000-0000-0000000000' || c)::uuid, ('00000000-0000-0000-0000-0000000000' || p)::uuid, sc, sc, sc, sc, sc, now() - interval '1 minute') $$;
create or replace function pg_temp.w(c text, p text) returns numeric language sql as $$
  select weight from public.reviews where id = ('6' || c || p || '000-0000-0000-0000-000000000000')::uuid $$;
select pg_temp.rv(c, p, 5) from unnest(array['e1','e2','e3']) c, unnest(array['b1','b2','b3']) p;
select pg_temp.rv('e4', 'b3', 5); select pg_temp.rv('e4', 'b1', 1); select pg_temp.rv('e4', 'b2', 1);
select pg_temp.ok(pg_temp.w('e4','b1') = 0 and pg_temp.w('e4','b2') = 0 and pg_temp.w('e4','b3') = 0
  and (select bool_and(needs_review and weight_reason = 'competitor') from public.reviews where client_id = '00000000-0000-0000-0000-0000000000e4'),
  'praising one pro while trashing well-rated others: not counted, sent to the moderator');
select pg_temp.rv('e5', 'b1', 1);
select pg_temp.ok(pg_temp.w('e5','b1') = 1, 'an honest one-off negative review counts in full');
select pg_temp.rv('e6', 'b1', 2); select pg_temp.rv('e6', 'b2', 2); select pg_temp.rv('e6', 'b3', 2);
select pg_temp.ok(pg_temp.w('e6','b1') = 0.25 and (select weight_reason from public.reviews where id = '6e6b1000-0000-0000-0000-000000000000') = 'harsh',
  'an author who is always far below everyone else counts 25%');
update public.reviews set resolved = true where id = '6e5b1000-0000-0000-0000-000000000000';
select pg_temp.ok(pg_temp.w('e5','b1') = 0.5, 'a low review resolved with the pro counts 50%');
select pg_temp.act('00000000-0000-0000-0000-0000000000e7');
insert into public.reviews (id, booking_id, client_id, pro_id, punctuality, workmanship, cleanliness, communication, pricing, weight, helpful_count, needs_review)
  values ('6e7b1000-0000-0000-0000-000000000000', '5e7b1000-0000-0000-0000-000000000000', auth.uid(), '00000000-0000-0000-0000-0000000000b1', 5,5,5,5,5, 0, 99, true);
select pg_temp.ok((select weight = 1 and helpful_count = 0 and not needs_review from public.reviews where id = '6e7b1000-0000-0000-0000-000000000000'), 'a client cannot set the weight or helpful count');
do $$ begin perform public.admin_review_decide('6e6b1000-0000-0000-0000-000000000000', 'count'); raise exception 'FAIL: client decided';
  exception when others then if sqlerrm not like 'not allowed%' then raise; end if; end $$;
select pg_temp.act('00000000-0000-0000-0000-0000000000ad');
select public.admin_review_decide('6e6b1000-0000-0000-0000-000000000000', 'count');
select pg_temp.act(null); reset role;
update public.reviews set publish_at = now() - interval '1 minute' where pro_id = '00000000-0000-0000-0000-0000000000b1';
update public.reviews set pricing = 2 where id = '6e6b2000-0000-0000-0000-000000000000';
select pg_temp.ok(pg_temp.w('e6','b1') = 1 and (select not needs_review from public.reviews where id = '6e6b1000-0000-0000-0000-000000000000'), 'a moderator decision stays after recalculation');
update public.pros set status = 'verified' where id::text like '%0000b_';
select pg_temp.act(null);
select pg_temp.ok((select rating = 4.09 and reviews = 7 and not_full = 2 from public.pro_stats where pro_id = '00000000-0000-0000-0000-0000000000b1'),
  'the public rating is weighted (4.09, not 3.43); every review still shows');
select pg_temp.ok((select abs(rank_score - 4.2) < abs(rating - 4.2) from public.pro_stats where pro_id = '00000000-0000-0000-0000-0000000000b1'), 'search order uses a cautious (Bayesian) score');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
insert into public.review_helpful (review_id) values ('6e5b1000-0000-0000-0000-000000000000');
select pg_temp.ok((select helpful_count from public.reviews where id = '6e5b1000-0000-0000-0000-000000000000') = 1, 'a reader marks a review helpful');
do $$ begin insert into public.review_helpful (review_id) values ('6e5b1000-0000-0000-0000-000000000000'); raise exception 'FAIL: voted twice';
  exception when unique_violation then null; end $$;
select pg_temp.act('00000000-0000-0000-0000-0000000000e5');
do $$ begin insert into public.review_helpful (review_id) values ('6e5b1000-0000-0000-0000-000000000000'); raise exception 'FAIL: own vote';
  exception when insufficient_privilege then null; end $$;
select pg_temp.act('00000000-0000-0000-0000-0000000000b1');
do $$ begin insert into public.review_helpful (review_id) values ('6e5b1000-0000-0000-0000-000000000000'); raise exception 'FAIL: pro vote';
  exception when insufficient_privilege then null; end $$;
select pg_temp.ok(true, 'one vote per person; not the author, not the pro');
-- 24) terms: the version accepted at sign-up is saved; existing accounts accept on sign-in
select pg_temp.act(null); reset role;
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000f1','f1@x','{"role":"client","terms_version":"2026-11-19"}');
select pg_temp.ok((select terms_version = '2026-11-19' and terms_accepted_at is not null from public.profiles where id = '00000000-0000-0000-0000-0000000000f1'), 'sign-up saves the accepted terms version');
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
select public.accept_terms('2026-11-19');
select pg_temp.ok((select terms_version = '2026-11-19' from public.profiles where id = auth.uid()), 'an existing account accepts the current terms');
select pg_temp.act(null);
do $$ begin perform public.accept_terms('2026-11-19'); raise exception 'FAIL: anon accepted';
  exception when insufficient_privilege then null; when others then if sqlerrm not like 'sign in first%' then raise; end if; end $$;
select pg_temp.ok(true, 'visitors cannot call accept_terms');
-- 25) discovery: similar clients, saved searches, client projects confirmed by the pro, client card
select pg_temp.act(null); reset role;
update public.pros set trade = 'electrical' where id = '00000000-0000-0000-0000-0000000000b3';
select pg_temp.act('00000000-0000-0000-0000-0000000000e7');
select pg_temp.ok((select count(*) from public.similar_picks('electrical') where pro_id = '00000000-0000-0000-0000-0000000000b3' and n >= 3) = 1,
  'clients who like the same plumber as me lead to an electrician they like (3+ clients agree)');
select pg_temp.act('00000000-0000-0000-0000-0000000000e5');
select pg_temp.ok((select count(*) from public.similar_picks(null)) = 0, 'no picks without my own likes');
select pg_temp.act(null);
select pg_temp.ok((select count(*) from public.also_chosen('00000000-0000-0000-0000-0000000000b1')) = 2, 'a pro page shows what their clients also choose');
do $$ begin perform * from public.client_likes(); raise exception 'FAIL: likes are public';
  exception when insufficient_privilege then null; end $$;
select pg_temp.ok(true, 'who likes whom stays private');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
insert into public.saved_searches (trade, city) values ('plumbing', 'San Mateo');
select pg_temp.act(null); reset role;
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000b9','b9@x','{"role":"pro"}');
insert into public.pros (id, slug, display_name, trade, area, status) values ('00000000-0000-0000-0000-0000000000b9', 'new-sm', 'New Pro', 'plumbing', 'San Mateo', 'verified');
select pg_temp.ok((select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-0000000000c1' and body like 'New verified pro on NovaFides: New Pro.') = 1,
  'a saved search tells the client about a new verified pro in their city');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
insert into public.client_projects (id, client_id, pro_id, body, photos, status) values ('92000000-0000-0000-0000-000000000001', auth.uid(), '00000000-0000-0000-0000-0000000000a1', 'New kitchen faucet', array['https://x/p.jpg'], 'confirmed');
select pg_temp.ok((select status from public.client_projects where id = '92000000-0000-0000-0000-000000000001') = 'pending', 'a client project starts as pending');
select pg_temp.act(null);
select pg_temp.ok((select count(*) from public.client_projects) = 0, 'a pending project is not public');
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
do $$ begin insert into public.client_projects (client_id, pro_id, photos) values (auth.uid(), '00000000-0000-0000-0000-0000000000b1', array['x']); raise exception 'FAIL: pro posted a client project';
  exception when others then if sqlerrm not like 'only clients%' then raise; end if; end $$;
select public.decide_project('92000000-0000-0000-0000-000000000001', true);
select pg_temp.act(null);
select pg_temp.ok((select count(*) from public.client_projects where status = 'confirmed') = 1, 'after the pro confirms, the project is public');
select pg_temp.ok((select projects = 1 and not is_pro from public.client_card('00000000-0000-0000-0000-0000000000c1')), 'the client card shows confirmed projects');
-- 26) invites carry a prefilled profile; only signed-in people can read it, and only while the invite is valid
select pg_temp.act(null); reset role;
insert into public.company_invites (code, company_id, role, prefill) values ('pref1', '10000000-0000-0000-0000-000000000001', 'technician', '{"name":"Joe Tech","trade":"plumbing"}');
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
select pg_temp.ok((select public.invite_prefill('pref1') ->> 'name') = 'Joe Tech', 'a technician sees the profile the office prepared');
select pg_temp.act(null);
do $$ begin perform public.invite_prefill('pref1'); raise exception 'FAIL: anon read prefill';
  exception when insufficient_privilege then null; end $$;
select pg_temp.ok(true, 'visitors cannot read invite details');
-- 27) a pro's own services; without a license nothing over $1,000
select pg_temp.act(null); reset role;
update public.pros set license_no = null, company_id = null where id = '00000000-0000-0000-0000-0000000000b2';
select pg_temp.act('00000000-0000-0000-0000-0000000000b2');
insert into public.pro_custom_services (pro_id, name, price) values (auth.uid(), 'Garage shelving', 400);
do $$ begin insert into public.pro_custom_services (pro_id, name, price) values (auth.uid(), 'Whole kitchen', 5000); raise exception 'FAIL: unlicensed big job';
  exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
select pg_temp.act(null);
select pg_temp.ok((select count(*) from public.pro_custom_services) = 1, 'own services are public; without a license nothing over $1,000');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
do $$ begin insert into public.pro_custom_services (pro_id, name, price) values ('00000000-0000-0000-0000-0000000000b2', 'Fake', 10); raise exception 'FAIL: wrote another pro''s service';
  exception when insufficient_privilege then null; end $$;
select pg_temp.ok(true, 'only the pro edits their own services');

-- 0028 trade requests: own insert, private to the author and admins
select pg_temp.act('00000000-0000-0000-0000-0000000000b2');
insert into public.trade_requests (name) values ('  Roofing ');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select pg_temp.ok((select count(*) from public.trade_requests) = 0, 'other people do not see trade requests');
do $$ begin insert into public.trade_requests (user_id, name) values ('00000000-0000-0000-0000-0000000000b2', 'Fake'); raise exception 'FAIL: wrote a request for someone else';
  exception when insufficient_privilege then null; end $$;
select pg_temp.act('00000000-0000-0000-0000-0000000000b2');
select pg_temp.ok((select name from public.trade_requests) = 'Roofing', 'a pro asks for a new trade (name trimmed)');

-- 0029 own trade: 'other' needs a name; categories on own services; limit 60; $1,000 or more needs a license
-- (the trade itself is set by maintenance here: a pro cannot change it, see the seventh review below)
select pg_temp.act(null);
reset role;
do $$ begin update public.pros set trade = 'other' where id = '00000000-0000-0000-0000-0000000000b2'; raise exception 'FAIL: other trade without a name';
  exception when check_violation then null; end $$;
update public.pros set trade = 'other', custom_trade = 'Roofing' where id = '00000000-0000-0000-0000-0000000000b2';
select pg_temp.act('00000000-0000-0000-0000-0000000000b2');
insert into public.pro_custom_services (pro_id, name, price, category) values (auth.uid(), 'Shingle repair', 450, ' Repairs ');
select pg_temp.ok((select category from public.pro_custom_services where name = 'Shingle repair') = 'Repairs', 'own trade: jobs grouped in own categories');
do $$ begin insert into public.pro_custom_services (pro_id, name, price) values (auth.uid(), 'Exactly a grand', 1000); raise exception 'FAIL: $1,000 without a license';
  exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
select pg_temp.ok(true, '$1,000 or more needs a CSLB license');

-- 0030 license check: no self-verification, no swapping a checked number, new numbers wait for the admin
select pg_temp.act(null);
reset role;
update public.pros set license_no = '1121547', license_status = 'verified' where id = '00000000-0000-0000-0000-0000000000b2';
select pg_temp.act('00000000-0000-0000-0000-0000000000b2');
do $$ begin update public.pros set license_no = '9999999' where id = auth.uid(); raise exception 'FAIL: swapped a checked license';
  exception when others then if sqlerrm not like 'license number changes%' then raise; end if; end $$;
do $$ begin perform public.submit_license('12ab'); raise exception 'FAIL: bad format accepted';
  exception when others then if sqlerrm not like 'license format%' then raise; end if; end $$;
select public.submit_license('1234567');
select pg_temp.ok((select license_no||'/'||license_status from public.pros where id = auth.uid()) = '1234567/pending', 'a new license number waits for the admin check');

-- 0031 CSLB list: the typed number is compared with the list automatically; pros cannot read the list or fake the result
select pg_temp.act(null);
reset role;
insert into public.cslb_licenses (license_no, name, status, classes, expires) values
  ('1234567', 'SMITH JOHN', 'CLEAR', '{C36}', current_date + 300), ('7654321', 'OLD CO', 'CLEAR', '{C36}', current_date - 1), ('5555555', 'SPARKS', 'CLEAR', '{C10}', current_date + 300);
select pg_temp.act('00000000-0000-0000-0000-0000000000b2');
select pg_temp.act(null); reset role; update public.pros set trade = 'plumbing', custom_trade = null where id = '00000000-0000-0000-0000-0000000000b2';
select pg_temp.act('00000000-0000-0000-0000-0000000000b2');
select public.submit_license('1234567');
select pg_temp.ok((select license_auto->>'result' from public.pros where id = auth.uid()) = 'ok', 'CSLB list: an active C-36 license fits a plumber');
select public.submit_license('7654321');
select pg_temp.ok((select license_auto->>'result' from public.pros where id = auth.uid()) = 'inactive', 'CSLB list: an expired license is marked');
select public.submit_license('5555555');
select pg_temp.ok((select license_auto->>'result' from public.pros where id = auth.uid()) = 'class', 'CSLB list: an electrical license does not fit a plumber');
select public.submit_license('99999');
select pg_temp.ok((select license_auto->>'result' from public.pros where id = auth.uid()) = 'not_found', 'CSLB list: an unknown number is marked not found');
update public.pros set license_auto = '{"result":"ok"}' where id = auth.uid();
select pg_temp.ok((select license_auto->>'result' from public.pros where id = auth.uid()) = 'not_found', 'a pro cannot fake the CSLB result');
select pg_temp.ok((select count(*) from public.cslb_licenses) = 0, 'pros cannot read the CSLB list directly');

-- 0032 a $1,000+ own job with a license number that is still being checked waits for approval and is hidden from clients
select pg_temp.act('00000000-0000-0000-0000-0000000000b2');
insert into public.pro_custom_services (pro_id, name, price) values (auth.uid(), 'Full repipe', 6000);
select pg_temp.ok((select needs_approval from public.pro_custom_services where name = 'Full repipe'), 'big job with a pending license waits for approval');
select pg_temp.act(null);
select pg_temp.ok((select count(*) from public.pro_custom_services where name = 'Full repipe') = 0, 'clients do not see jobs waiting for approval');

-- 0033 clean words: rude words refused (with tricks), Latin letters for own trades and jobs; normal words pass
select pg_temp.ok(public.bad_text('жопа') and public.bad_text('Sh1t repair') and public.bad_text('f*ck') and public.bad_text('PUTA madre') and public.bad_text('pizdec'), 'rude words are found, also with tricks');
select pg_temp.ok(not public.bad_text('Canal and analysis, document, cucumber, Sussex, употребление, колебания, Mesa, Hui Chen, Dick Smith'), 'normal words are not flagged');
select pg_temp.act('00000000-0000-0000-0000-0000000000b2');
do $$ begin update public.pros set bio = 'I fix shit fast' where id = auth.uid(); raise exception 'FAIL: rude bio saved';
  exception when others then if sqlerrm not like 'inappropriate words%' then raise; end if; end $$;
do $$ begin insert into public.pro_custom_services (pro_id, name, price) values (auth.uid(), 'Ремонт крана', 100); raise exception 'FAIL: Cyrillic job saved';
  exception when others then if sqlerrm not like 'english only%' then raise; end if; end $$;
do $$ begin insert into public.trade_requests (name) values ('жопа'); raise exception 'FAIL: rude trade request saved';
  exception when others then if sqlerrm not like 'inappropriate words%' then raise; end if; end $$;
select pg_temp.ok(true, 'rude bio, Cyrillic job names and rude trade requests are refused by the database');

-- 0034 English only: non-Latin letters refused in profiles; accented Latin names are fine
select pg_temp.ok(public.non_latin('Сантехник') and public.non_latin('水管工') and not public.non_latin('Lucía Peña, José — 24/7 “fast”'), 'non-Latin letters are found, accented Latin is fine');
select pg_temp.act('00000000-0000-0000-0000-0000000000b2');
do $$ begin update public.pros set bio = 'Чиню краны быстро' where id = auth.uid(); raise exception 'FAIL: Russian bio saved';
  exception when others then if sqlerrm not like 'english only%' then raise; end if; end $$;
update public.pros set display_name = 'José Peña' where id = auth.uid();
select pg_temp.ok((select display_name from public.pros where id = auth.uid()) = 'José Peña', 'a pro profile in English is saved (accented names too)');

-- 0035 quiet chats: a new client writes to a pro who is not taking jobs → no notification until the pro answers
select pg_temp.act(null); reset role;
update public.pros set accepting = false, paused_until = null, status = 'verified' where id = '00000000-0000-0000-0000-0000000000b2';
delete from public.conversations where pro_id = '00000000-0000-0000-0000-0000000000b2';
delete from public.notifications where user_id = '00000000-0000-0000-0000-0000000000b2';
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
insert into public.conversations (id, client_id, pro_id) values ('40000000-0000-0000-0000-0000000000b2', auth.uid(), '00000000-0000-0000-0000-0000000000b2');
insert into public.messages (conversation_id, sender_id, body) values ('40000000-0000-0000-0000-0000000000b2', auth.uid(), 'Hello, are you free?');
select pg_temp.act(null); reset role;
select pg_temp.ok((select quiet from public.conversations where id = '40000000-0000-0000-0000-0000000000b2')
  and (select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-0000000000b2') = 0, 'new client while not taking jobs: quiet chat, no notification');
select pg_temp.act('00000000-0000-0000-0000-0000000000b2');
insert into public.messages (conversation_id, sender_id, body) values ('40000000-0000-0000-0000-0000000000b2', auth.uid(), 'Yes, tomorrow');
select pg_temp.act(null); reset role;
select pg_temp.ok(not (select quiet from public.conversations where id = '40000000-0000-0000-0000-0000000000b2'), 'the pro answered: the chat is normal again');
update public.pros set accepting = true where id = '00000000-0000-0000-0000-0000000000b2';

-- 0036 profiles on other review sites: only real links to known sites; a pro cannot mark them checked
select pg_temp.act('00000000-0000-0000-0000-0000000000b2');
do $$ begin update public.pros set ext_links = '{"yelp":"https://evil.example/biz/x"}' where id = auth.uid(); raise exception 'FAIL: foreign link saved';
  exception when check_violation then null; end $$;
update public.pros set ext_links = '{"yelp":"https://www.yelp.com/biz/max-plumbing-redwood-city","google":"https://maps.app.goo.gl/AbCd123"}', ext_checked_at = now() where id = auth.uid();
select pg_temp.ok((select ext_checked_at is null and ext_links ? 'yelp' from public.pros where id = auth.uid()), 'review-site links are saved; only an admin can mark them checked');

-- 0037 friends: a friends-only post is seen by mutual friends only
select pg_temp.act(null); reset role;
delete from public.pro_contacts where 'a1' is not null and (pro_id in ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000a2') or colleague_id in ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000a2'));
update public.pros set colleague_chat = 'all' where id in ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000a2');
delete from public.posts where pro_id = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
insert into public.pro_contacts (pro_id, colleague_id) values (auth.uid(), '00000000-0000-0000-0000-0000000000a2');
insert into public.posts (id, pro_id, body, audience) values ('50000000-0000-0000-0000-0000000000f1', auth.uid(), 'Only for my friends', 'friends');
select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select pg_temp.ok((select count(*) from public.posts where id = '50000000-0000-0000-0000-0000000000f1') = 0 and (select kind from public.my_friends() where pro_id = '00000000-0000-0000-0000-0000000000a1') = 'incoming', 'not friends yet: the post is hidden, the request is incoming');
insert into public.pro_contacts (pro_id, colleague_id) values (auth.uid(), '00000000-0000-0000-0000-0000000000a1');
select pg_temp.ok((select count(*) from public.posts where id = '50000000-0000-0000-0000-0000000000f1') = 1, 'mutual friends see the friends-only post');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select pg_temp.ok((select count(*) from public.posts where id = '50000000-0000-0000-0000-0000000000f1') = 0, 'clients do not see friends-only posts');

-- 0038 helpers and trade tips: private helper list; tips are seen and voted only by pros of the same trade
select pg_temp.act(null); reset role;
update public.pros set trade = 'plumbing', custom_trade = null, status = 'verified' where id in ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000a2');
update public.pros set trade = 'electrical', custom_trade = null, status = 'verified' where id = '00000000-0000-0000-0000-0000000000b2';
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
insert into public.pro_helpers (helper_id, note) values ('00000000-0000-0000-0000-0000000000b2', 'Good electrician for panel work');
insert into public.pro_tips (id, kind, name, place, note) overriding system value values (9001, 'store', 'Ferguson Plumbing Supply', 'San Carlos', 'Opens at 6am, pro counter is fast');
select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select pg_temp.ok((select count(*) from public.pro_helpers) = 0 and (select count(*) from public.pro_tips where id = 9001) = 1, 'another plumber sees the tip, not my private helper list');
insert into public.pro_tip_votes (tip_id) values (9001);
select pg_temp.act('00000000-0000-0000-0000-0000000000b2');
select pg_temp.ok((select count(*) from public.pro_tips where id = 9001) = 0, 'an electrician does not see plumbers'' tips');
do $$ begin insert into public.pro_tip_votes (tip_id) values (9001); raise exception 'FAIL: voted in another trade';
  exception when insufficient_privilege then null; end $$;
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
do $$ begin insert into public.pro_tip_votes (tip_id) values (9001); raise exception 'FAIL: voted for own tip';
  exception when insufficient_privilege then null; end $$;
select pg_temp.ok((select count(*) from public.pro_tip_votes where tip_id = 9001) = 1, 'votes come only from other pros of the same trade');

-- 0040 calls: the "only my clients" phone is read by a client with a confirmed job, not by other people
select pg_temp.act(null); reset role;
update public.pros set accepting = true, is_demo = false where id = '00000000-0000-0000-0000-0000000000b2';
insert into public.bookings (client_id, pro_id, starts_at, status) values ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000b2', '2033-03-03 10:00-08', 'confirmed');
select pg_temp.act('00000000-0000-0000-0000-0000000000b2');
insert into public.pro_client_phone (phone) values ('(650) 555-0100');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select pg_temp.ok((select count(*) from public.pro_client_phone) = 1, 'my client sees my phone');
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
select pg_temp.ok((select count(*) from public.pro_client_phone) = 0, 'a stranger does not see the clients-only phone');

-- 0041 online spot: the saved place is rounded (about 1 km), going offline clears it
select pg_temp.act('00000000-0000-0000-0000-0000000000b2');
select public.set_online_spot(4, 37.563412, -122.325587, 10, true, 'San Mateo');
select pg_temp.ok((select online_lat = 37.56 and online_lng = -122.33 and online_radius_mi = 10 and online_live and online_until > now() from public.pros where id = auth.uid()), 'online place is saved rounded');
select public.move_online_spot(37.4852, -122.2364, 'Redwood City');
select pg_temp.ok((select online_lat = 37.49 and online_area = 'Redwood City' from public.pros where id = auth.uid()), 'the area moves while driving');
select public.set_online_spot(0);
select pg_temp.ok((select online_lat is null and online_until is null and not online_live from public.pros where id = auth.uid()), 'going offline clears the place');

-- 0042 response time: the middle value of the first replies, shown from 3 chats
select pg_temp.act(null); reset role;
update public.pros set response_minutes = null where id = '00000000-0000-0000-0000-0000000000b2';
delete from public.conversations where pro_id = '00000000-0000-0000-0000-0000000000b2';
do $$ declare cv uuid; k int; who uuid[] := array['00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000a1']::uuid[]; begin
  for k in 1..3 loop
    insert into public.conversations (client_id, pro_id) values (who[k], '00000000-0000-0000-0000-0000000000b2') returning id into cv;
    insert into public.messages (conversation_id, sender_id, body, created_at) values (cv, who[k], 'Hello, can you help?', now() - interval '2 hours');
    insert into public.messages (conversation_id, sender_id, body, created_at) values (cv, '00000000-0000-0000-0000-0000000000b2', 'Yes, I can.', now() - interval '2 hours' + make_interval(mins => k * 10));
  end loop;
end $$;
select pg_temp.ok((select response_minutes from public.pros where id = '00000000-0000-0000-0000-0000000000b2') = 20, 'response time is the median of the first replies (20 min)');

-- 0044 license rules: without a license a quote of $1,000 or more is refused; a quote keeps the license number
select pg_temp.act(null); reset role;
update public.pros set license_status = 'none', license_no = null, company_id = null where id = '00000000-0000-0000-0000-0000000000b2';
select pg_temp.act('00000000-0000-0000-0000-0000000000b2');
do $$ declare cv uuid; begin
  select id into cv from public.conversations where pro_id = auth.uid() and client_id = '00000000-0000-0000-0000-0000000000c1';
  perform public.send_quote(cv, 'Big job', '[{"kind":"labor","label":"Work","amount":1000}]'::jsonb);
  raise exception 'FAIL: unlicensed pro sent a $1,000 quote';
exception when others then if sqlerrm not like '%license needed%' then raise; end if; end $$;
do $$ declare cv uuid; begin
  select id into cv from public.conversations where pro_id = auth.uid() and client_id = '00000000-0000-0000-0000-0000000000c1';
  perform public.send_quote(cv, 'Small job', '[{"kind":"labor","label":"Work","amount":999}]'::jsonb);
end $$;
select pg_temp.act(null); reset role;
update public.pros set license_status = 'verified', license_no = '1148295' where id = '00000000-0000-0000-0000-0000000000b2';
select pg_temp.act('00000000-0000-0000-0000-0000000000b2');
do $$ declare cv uuid; begin
  select id into cv from public.conversations where pro_id = auth.uid() and client_id = '00000000-0000-0000-0000-0000000000c1';
  perform public.send_quote(cv, 'Big job', '[{"kind":"labor","label":"Work","amount":2500}]'::jsonb);
end $$;
select pg_temp.ok((select pro_license from public.quotes where pro_id = auth.uid() order by created_at desc, version desc limit 1) = '1148295', 'a licensed pro sends a $2,500 quote and it keeps the license number');

-- 0045 order extras: warranty by the pro, moving a visit, auto-confirm after 5 silent days
select pg_temp.act(null); reset role;
select pg_temp.hours('00000000-0000-0000-0000-0000000000b2');
insert into public.bookings (id, client_id, pro_id, starts_at, status) values ('00000000-0000-0000-0000-00000000e045', '00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000b2', pg_temp.slot(4, 10), 'confirmed');
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
select public.reschedule_booking('00000000-0000-0000-0000-00000000e045', pg_temp.slot(5, 12));
select pg_temp.ok((select status = 'requested' and starts_at = pg_temp.slot(5, 12) from public.bookings where id = '00000000-0000-0000-0000-00000000e045'), 'the client moves a visit and the pro must confirm again');
select pg_temp.act('00000000-0000-0000-0000-0000000000b2');
select public.set_booking_status('00000000-0000-0000-0000-00000000e045', 'confirmed', pg_temp.slot(5, 12));
select public.set_booking_status('00000000-0000-0000-0000-00000000e045', 'in_progress');
select public.set_booking_status('00000000-0000-0000-0000-00000000e045', 'done');
select public.set_warranty('00000000-0000-0000-0000-00000000e045', 90);
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
do $$ begin perform public.set_warranty('00000000-0000-0000-0000-00000000e045', 1); raise exception 'FAIL: client set the warranty';
  exception when others then if sqlerrm not like '%not your job%' then raise; end if; end $$;
select public.auto_confirm_done();
select pg_temp.ok((select client_confirmed_at is null and warranty_days = 90 and done_at is not null from public.bookings where id = '00000000-0000-0000-0000-00000000e045'), 'a fresh done job is not confirmed by itself; the warranty is saved');
select pg_temp.act(null); reset role;
update public.bookings set done_at = now() - interval '6 days' where id = '00000000-0000-0000-0000-00000000e045';
select pg_temp.act('00000000-0000-0000-0000-0000000000b2');
select public.auto_confirm_done();
select pg_temp.ok((select client_confirmed_at is not null and auto_confirmed from public.bookings where id = '00000000-0000-0000-0000-00000000e045'), 'after 5 silent days the job is confirmed by itself');

-- 0046 blocks and reports: a blocked person cannot write; a report is only about the other person of my chat
select pg_temp.act('00000000-0000-0000-0000-0000000000b2');
insert into public.user_blocks (blocked_id) values ('00000000-0000-0000-0000-0000000000c1');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
do $$ declare cv uuid; begin
  select id into cv from public.conversations where pro_id = '00000000-0000-0000-0000-0000000000b2' and client_id = auth.uid();
  insert into public.messages (conversation_id, sender_id, body) values (cv, auth.uid(), 'Hello again');
  raise exception 'FAIL: a blocked client wrote to the pro';
exception when others then if sqlerrm not like '%not accepting messages%' then raise; end if; end $$;
select pg_temp.ok((select count(*) from public.user_blocks) = 0, 'the blocked person does not see the block');
select pg_temp.act('00000000-0000-0000-0000-0000000000b2');
do $$ declare cv uuid; begin
  select id into cv from public.conversations where pro_id = auth.uid() and client_id = '00000000-0000-0000-0000-0000000000c1';
  insert into public.user_reports (target_id, conversation_id, kind, body) values ('00000000-0000-0000-0000-0000000000c1', cv, 'rude', 'Insults in the chat');
  begin insert into public.user_reports (target_id, conversation_id, kind) values ('00000000-0000-0000-0000-0000000000c2', cv, 'spam'); raise exception 'FAIL: report about a stranger';
  exception when insufficient_privilege then null; end;
end $$;
delete from public.user_blocks where blocked_id = '00000000-0000-0000-0000-0000000000c1';
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select pg_temp.ok((select count(*) from public.user_reports) = 0, 'the reported person does not see the report');
do $$ declare cv uuid; begin
  select id into cv from public.conversations where pro_id = '00000000-0000-0000-0000-0000000000b2' and client_id = auth.uid();
  insert into public.messages (conversation_id, sender_id, body) values (cv, auth.uid(), 'Thanks for unblocking');
end $$;

-- 0047 email: the admin gets a note about a new chat report; email settings are the person's own
select pg_temp.act(null); reset role;
select pg_temp.ok((select count(*) from public.notifications where body = 'New report from a chat.') = (select count(*) from public.profiles where role = 'admin'), 'each admin got a note about the chat report');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select public.set_email_prefs(false, 'ru');
select pg_temp.ok((select not email_notify and lang = 'ru' from public.profiles where id = auth.uid()), 'a person turns email off and sets the language');
select pg_temp.ok((select count(*) from public.app_config) = 0, 'site settings are not readable through the site');

-- 0048 pro terms: auto-reply once per quiet 12 hours; it does not count as the pro's reply time
select pg_temp.act('00000000-0000-0000-0000-0000000000b2');
select public.set_pro_terms('I am on a job. I will answer after 6pm.', 150);
do $$ begin perform public.set_pro_terms('Отвечу вечером', null); raise exception 'FAIL: auto-reply not in English';
  exception when others then if sqlerrm not like '%english only%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
delete from public.messages where conversation_id in (select id from public.conversations where pro_id = '00000000-0000-0000-0000-0000000000b2' and client_id = '00000000-0000-0000-0000-0000000000c1');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
do $$ declare cv uuid; begin
  select id into cv from public.conversations where pro_id = '00000000-0000-0000-0000-0000000000b2' and client_id = auth.uid();
  insert into public.messages (conversation_id, sender_id, body) values (cv, auth.uid(), 'Can you come this week?');
  insert into public.messages (conversation_id, sender_id, body) values (cv, auth.uid(), 'It is a leaking valve.');
end $$;
select pg_temp.ok((select count(*) from public.messages m join public.conversations c on c.id = m.conversation_id where c.pro_id = '00000000-0000-0000-0000-0000000000b2' and c.client_id = auth.uid() and m.auto and m.body like 'I am on a job%') = 1, 'one auto-reply for two client messages in a row');
select pg_temp.ok((select min_job from public.pros where id = '00000000-0000-0000-0000-0000000000b2') = 150, 'the smallest job is saved');

-- 0049 pro tools: my clients with a private note, ready replies, profile views, quiet hours
select pg_temp.act('00000000-0000-0000-0000-0000000000b2');
insert into public.pro_client_notes (client_id, note) values ('00000000-0000-0000-0000-0000000000c2', 'Gate code on file, friendly dog');
select pg_temp.ok((select count(*) from public.pro_clients() where note like 'Gate code%' and jobs >= 1) = 1, 'my clients list shows the client with my note');
insert into public.pro_snippets (body) values ('I can come tomorrow morning.');
select public.count_pro_view('00000000-0000-0000-0000-0000000000b2');
select pg_temp.ok((select (public.pro_stats()->>'views')::int) = 0, 'my own visits to my page do not count');
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
select public.count_pro_view('00000000-0000-0000-0000-0000000000b2');
select pg_temp.ok((select count(*) from public.pro_client_notes) = 0 and (select count(*) from public.pro_snippets) = 0 and (select count(*) from public.pro_views) = 0, 'a client sees no notes, replies or view counts of a pro');
select public.set_quiet_hours(22, 7);
select pg_temp.ok((select quiet_from = 22 and quiet_to = 7 from public.profiles where id = auth.uid()), 'quiet hours are saved');
select pg_temp.ok(public.in_quiet_hours(0::smallint, 23::smallint) or extract(hour from now() at time zone 'America/Los_Angeles') = 23, 'quiet hours cover the current hour');
select pg_temp.act('00000000-0000-0000-0000-0000000000b2');
select pg_temp.ok((select (public.pro_stats()->>'views')::int) = 1, 'a visitor adds one view');
-- 0050 passports: pro passport numbers, past-client reviews on a separate shelf, home reminders, one update after a fix
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
select public.add_outside_review('00000000-0000-0000-0000-0000000000b2', 5, 'Replaced a kitchen faucet', 'Fast and clean.', 2024);
select public.add_outside_review('00000000-0000-0000-0000-0000000000b2', 4, 'Replaced a kitchen faucet', null, 2024);
select pg_temp.ok((select count(*) from public.outside_reviews where pro_id = '00000000-0000-0000-0000-0000000000b2' and rating = 4) = 1, 'one past-client review per person: a second one replaces the first');
insert into public.home_reminders (title, due) values ('Flush the water heater', current_date - 1);
select pg_temp.ok((public.pro_passport('00000000-0000-0000-0000-0000000000b2')->>'outside')::int = 1 and (public.pro_passport('00000000-0000-0000-0000-0000000000b2')->>'jobs')::int >= 1, 'the passport counts finished jobs and past-client reviews');
do $$ begin perform public.update_review_after_fix(gen_random_uuid(), 5, 5, 5, 5, 5); raise exception 'FAIL: update without a review';
  exception when others then if sqlerrm not like '%no review%' then raise; end if; end $$;
select pg_temp.act('00000000-0000-0000-0000-0000000000b2');
do $$ begin perform public.add_outside_review('00000000-0000-0000-0000-0000000000a1', 5, 'Great colleague'); raise exception 'FAIL: a pro wrote a past-client review';
  exception when others then if sqlerrm not like '%pros cannot review%' then raise; end if; end $$;
select pg_temp.ok((select count(*) from public.home_reminders) = 0, 'a reminder is visible only to its owner');
select pg_temp.act(null); reset role;
select pg_temp.ok(public.send_due_reminders() = 1, 'a due reminder is picked up');
select pg_temp.ok((select count(*) from public.notifications where body = 'Home reminder: Flush the water heater') = 1, 'a due reminder becomes one notification');
select pg_temp.ok(public.send_due_reminders() = 0, 'a reminder is sent once');
-- site ideas in the Lounge
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
insert into public.lounge_posts (id, pro_id, kind, body) values ('80000000-0000-0000-0000-0000000000d1', auth.uid(), 'idea', 'Let me copy last week in the calendar.');
select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
insert into public.lounge_votes (post_id, pro_id) values ('80000000-0000-0000-0000-0000000000d1', auth.uid());
do $$ begin insert into public.lounge_votes (post_id, pro_id) values ('80000000-0000-0000-0000-000000000001', auth.uid()); raise exception 'FAIL: voted on a post that is not an idea';
  exception when insufficient_privilege then null; end $$;
do $$ begin perform public.set_idea_status('80000000-0000-0000-0000-0000000000d1', 'done'); raise exception 'FAIL: a pro set the idea status';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end $$;
select pg_temp.ok((select count(*) from public.lounge_votes) = 1, 'a pro votes for an idea, only for ideas, and cannot set its status');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
do $$ begin insert into public.lounge_votes (post_id, pro_id) values ('80000000-0000-0000-0000-0000000000d1', auth.uid()); raise exception 'FAIL: a client voted';
  exception when insufficient_privilege or foreign_key_violation then null; end $$;
select pg_temp.ok((select count(*) from public.lounge_votes) = 0, 'clients neither vote nor see votes');
select pg_temp.act('00000000-0000-0000-0000-0000000000ad');
select pg_temp.ok((select count(*) from public.notifications where body like 'New idea for the site from %') = 1, 'the owner hears about a new idea');
select public.set_idea_status('80000000-0000-0000-0000-0000000000d1', 'planned');
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select pg_temp.ok((select idea_status from public.lounge_posts where id = '80000000-0000-0000-0000-0000000000d1') = 'planned' and (select count(*) from public.notifications where body = 'Your idea for the site is planned.') = 1, 'the owner marks an idea as planned and the author is told');
-- passing a job to a colleague with the client's consent
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
create function pg_temp.hc() returns uuid language sql as $f$ select id from public.conversations where client_id = '00000000-0000-0000-0000-0000000000c2' and pro_id = '00000000-0000-0000-0000-0000000000a1' and peer_id is null and company_id is null limit 1 $f$;
insert into public.messages (conversation_id, sender_id, body) values (pg_temp.hc(), auth.uid(), 'My water heater leaks.');
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
insert into public.pro_contacts (pro_id, colleague_id) values (auth.uid(), '00000000-0000-0000-0000-0000000000a2') on conflict do nothing;
do $$ begin perform public.offer_handoff(pg_temp.hc(), '00000000-0000-0000-0000-0000000000c1', 'x'); raise exception 'FAIL: passed a job to someone who is not a pro';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end $$;
select public.offer_handoff(pg_temp.hc(), '00000000-0000-0000-0000-0000000000a2', 'Water heater leak, I am booked this week.');
do $$ begin perform public.offer_handoff(pg_temp.hc(), '00000000-0000-0000-0000-0000000000a2', 'again'); raise exception 'FAIL: two open handoffs for one chat';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end $$;
select pg_temp.ok((select count(*) from public.handoffs where status = 'asked') = 1, 'a pro suggests a colleague once per chat, and only a verified colleague from their list');
select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select pg_temp.ok((select count(*) from public.handoffs) = 0, 'the colleague sees nothing before the client agrees');
do $$ begin perform public.answer_handoff((select id from public.handoffs limit 1), true); raise exception 'FAIL: the colleague answered for the client';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end $$;
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
select pg_temp.ok((select count(*) from public.notifications where body like '% cannot take your job and suggests %') = 1, 'the client is asked');
select public.answer_handoff((select id from public.handoffs where status = 'asked'), true);
select pg_temp.ok((select count(*) from public.handoffs h join public.conversations c on c.id = h.new_conversation_id and c.pro_id = '00000000-0000-0000-0000-0000000000a2' where h.status = 'agreed') = 1
  and (select count(*) from public.messages where body like 'Passed on by %Water heater leak%') = 1, 'after the client agrees a chat with the colleague opens and carries the note');
select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
select pg_temp.ok((select count(*) from public.handoffs) = 1 and (select count(*) from public.notifications where body like '% passed you a job.%') = 1, 'now the colleague sees the job and is told');
-- 0053 block and report in a chat with a company office
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
insert into public.conversations (client_id, company_id) select auth.uid(), '10000000-0000-0000-0000-000000000001'
  where not exists (select 1 from public.conversations where client_id = auth.uid() and company_id = '10000000-0000-0000-0000-000000000001' and pro_id is null);
create function pg_temp.oc() returns uuid language sql as $f$ select id from public.conversations where client_id = '00000000-0000-0000-0000-0000000000c2' and company_id = '10000000-0000-0000-0000-000000000001' and pro_id is null limit 1 $f$;
insert into public.messages (conversation_id, sender_id, body) values (pg_temp.oc(), auth.uid(), 'Do you install water heaters?');
select pg_temp.ok(public.chat_other(pg_temp.oc(), auth.uid()) = '00000000-0000-0000-0000-0000000000a0', 'for a client the other side of an office chat is the company owner');
select pg_temp.act('00000000-0000-0000-0000-0000000000a0');
select pg_temp.ok(public.chat_other(pg_temp.oc(), auth.uid()) = '00000000-0000-0000-0000-0000000000c2', 'for the office the other side is the client');
insert into public.user_blocks (blocked_id) values ('00000000-0000-0000-0000-0000000000c2');
insert into public.user_reports (target_id, conversation_id, kind) values ('00000000-0000-0000-0000-0000000000c2', pg_temp.oc(), 'spam');
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
do $$ begin insert into public.messages (conversation_id, sender_id, body) values (pg_temp.oc(), auth.uid(), 'Hello?'); raise exception 'FAIL: a client blocked by the office wrote to it';
  exception when others then if sqlerrm not like '%not accepting messages%' then raise; end if; end $$;
select pg_temp.act('00000000-0000-0000-0000-0000000000a0');
delete from public.user_blocks where blocked_id = '00000000-0000-0000-0000-0000000000c2';
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
insert into public.user_blocks (blocked_id) values ('00000000-0000-0000-0000-0000000000a0');
select pg_temp.act('00000000-0000-0000-0000-0000000000a0');
do $$ begin insert into public.messages (conversation_id, sender_id, body) values (pg_temp.oc(), auth.uid(), 'We do.'); raise exception 'FAIL: an office blocked by the client wrote to them';
  exception when others then if sqlerrm not like '%not accepting messages%' then raise; end if; end $$;
select pg_temp.ok(true, 'block works both ways in an office chat, and the office can report the client');
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
delete from public.user_blocks where blocked_id = '00000000-0000-0000-0000-0000000000a0';
-- 0054 "My pros" by link
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
insert into public.pro_saves (user_id, pro_id) values (auth.uid(), '00000000-0000-0000-0000-0000000000a1') on conflict (user_id, pro_id) do update set status = 'saved';
insert into public.pro_lists (user_id) values (auth.uid());
select pg_temp.ok(jsonb_array_length(public.shared_pros((select token from public.pro_lists)) -> 'pros') >= 1, 'the owner of the list sees it by the link');
create temp table tk as select token from public.pro_lists; grant select on tk to public;
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select pg_temp.ok((select count(*) from public.pro_lists) = 0 and public.shared_pros((select token from tk)) -> 'pros' -> 0 ->> 'slug' is not null
  and public.shared_pros('nope-nope-nope') is null, 'anyone with the link sees the saved pros; the list table itself and a wrong link give nothing');
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
delete from public.pro_lists where user_id = auth.uid();
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select pg_temp.ok(public.shared_pros((select token from tk)) is null, 'after the owner turns the link off it shows nothing');
-- 0055 moderation journal
select pg_temp.act('00000000-0000-0000-0000-0000000000ad');
insert into public.admin_log (action, target) values ('Pro approved', 'Test Pro');
update public.admin_log set action = 'changed';
delete from public.admin_log;
select pg_temp.ok((select count(*) from public.admin_log where action = 'Pro approved') = 1, 'the admin writes to the journal and cannot edit or erase it');
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
do $$ begin insert into public.admin_log (action, target) values ('Pro approved', 'me'); raise exception 'FAIL: a pro wrote to the journal';
  exception when insufficient_privilege then null; end $$;
select pg_temp.ok((select count(*) from public.admin_log) = 0, 'nobody but the admin reads or writes the journal');
-- 0065 and 0067: a new pro is public and bookable at once, but without a checked CSLB license only for jobs
-- under $1,000 with no permit; a handyman never takes licensed work; an unchecked company office gets no jobs
select pg_temp.act(null); reset role;
insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-0000000001f0','lg0@x'), ('00000000-0000-0000-0000-0000000001f1','lg1@x'), ('00000000-0000-0000-0000-0000000001f2','lg2@x'),
 ('00000000-0000-0000-0000-0000000001f3','lg3@x'), ('00000000-0000-0000-0000-0000000001f4','lg4@x'), ('00000000-0000-0000-0000-0000000001f5','lg5@x'),
 ('00000000-0000-0000-0000-0000000001f6','lg6@x');
insert into public.companies (id, slug, name, trade, owner_id, status, license_no) values
 ('10000000-0000-0000-0000-0000000000f3', 'lg-co', 'LG Plumbing', 'plumbing', '00000000-0000-0000-0000-0000000001f3', 'pending', '1046999');
insert into public.pros (id, slug, display_name, trade, status, license_status, license_no, company_id) values
 ('00000000-0000-0000-0000-0000000001f1', 'lg-new', 'New Pro', 'plumbing', 'pending', 'none', null, null),
 ('00000000-0000-0000-0000-0000000001f2', 'lg-lic', 'Lic Pro', 'plumbing', 'verified', 'verified', '1046001', null),
 ('00000000-0000-0000-0000-0000000001f4', 'lg-tech', 'Team Tech', 'plumbing', 'pending', 'none', null, '10000000-0000-0000-0000-0000000000f3'),
 ('00000000-0000-0000-0000-0000000001f5', 'lg-handy', 'Handy Pro', 'handyman', 'verified', 'verified', '1046002', null),
 ('00000000-0000-0000-0000-0000000001f6', 'lg-off', 'Not Approved', 'plumbing', 'suspended', 'none', null, null);
select pg_temp.hours(p) from unnest('{00000000-0000-0000-0000-0000000001f1,00000000-0000-0000-0000-0000000001f2,00000000-0000-0000-0000-0000000001f4,00000000-0000-0000-0000-0000000001f5,00000000-0000-0000-0000-0000000001f6}'::uuid[]) p;
insert into public.conversations (id, client_id, pro_id) values
 ('40000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000001f0', '00000000-0000-0000-0000-0000000001f1'),
 ('40000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000001f0', '00000000-0000-0000-0000-0000000001f2');
select pg_temp.act(null);
select pg_temp.ok((select count(*) from public.pros where slug in ('lg-new', 'lg-off')) = 1 and exists (select 1 from public.pros where slug = 'lg-new'),
  'a new pro waiting for the check is public; a pro who was not approved stays hidden (0065)');
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
insert into public.bookings (client_id, pro_id, service_id, status, chosen_by, price_estimate, address, starts_at)
  values (auth.uid(), '00000000-0000-0000-0000-0000000001f1', 'faucet-replacement', 'requested', 'client', 350, '1 Main St', pg_temp.slot(1, 8));
select pg_temp.ok(true, 'a new pro without a license can be booked for a $350 faucet job (0067)');
do $$ begin insert into public.bookings (client_id, pro_id, service_id, status, chosen_by, price_estimate, address)
  values (auth.uid(), '00000000-0000-0000-0000-0000000001f1', 'tank-water-heater-replacement', 'requested', 'client', 900, '1 Main St');
  raise exception 'FAIL: unlicensed pro booked for a permit job';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
select pg_temp.ok(true, 'a permit job (water heater) is refused for a pro without a license, even at a low typed price (0067)');
do $$ begin insert into public.bookings (client_id, pro_id, service_id, status, chosen_by, price_estimate, address)
  values (auth.uid(), '00000000-0000-0000-0000-0000000001f1', 'faucet-replacement', 'requested', 'client', 1200, '1 Main St');
  raise exception 'FAIL: unlicensed pro booked for $1,200';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
select pg_temp.ok(true, 'a $1,200 job is refused for a pro without a license (0067)');
insert into public.bookings (client_id, pro_id, service_id, status, chosen_by, price_estimate, address, starts_at)
  values (auth.uid(), '00000000-0000-0000-0000-0000000001f2', 'tank-water-heater-replacement', 'requested', 'client', 3000, '1 Main St', pg_temp.slot(1, 8));
select pg_temp.ok(true, 'a pro with a checked license can be booked for a water heater (0067)');
do $$ begin insert into public.bookings (client_id, pro_id, service_id, status, chosen_by, price_estimate, address)
  values (auth.uid(), '00000000-0000-0000-0000-0000000001f5', 'tank-water-heater-replacement', 'requested', 'client', 3000, '1 Main St');
  raise exception 'FAIL: handyman booked for a permit job';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
select pg_temp.ok(true, 'a handyman is not booked for licensed work, even with a license number (0067)');
insert into public.bookings (client_id, pro_id, service_id, status, chosen_by, price_estimate, address, starts_at)
  values (auth.uid(), '00000000-0000-0000-0000-0000000001f4', 'faucet-replacement', 'requested', 'client', 350, '2 Main St', pg_temp.slot(1, 8));
select pg_temp.ok((select company_id is null from public.bookings where pro_id = '00000000-0000-0000-0000-0000000001f4'),
  'a technician of an unchecked company takes a small job; the unchecked office does not get it (0067)');
do $$ begin insert into public.bookings (client_id, pro_id, service_id, status, chosen_by, price_estimate, address)
  values (auth.uid(), '00000000-0000-0000-0000-0000000001f6', 'faucet-replacement', 'requested', 'client', 350, '3 Main St');
  raise exception 'FAIL: booked a pro who was not approved';
exception when others then if sqlerrm not like '%not available%' then raise; end if; end $$;
select pg_temp.ok(true, 'a pro who was not approved cannot be booked (0065)');
select pg_temp.act('00000000-0000-0000-0000-0000000001f1');
select public.send_quote('40000000-0000-0000-0000-0000000000f1', 'Faucet', '[{"kind":"labor","label":"Replace","amount":240}]'::jsonb);
select pg_temp.ok(true, 'a new pro sends a $240 quote');
do $$ begin perform public.send_quote('40000000-0000-0000-0000-0000000000f1', 'Heater', '[{"kind":"labor","label":"Install","amount":800}]'::jsonb, null, null, null, 'tank-water-heater-replacement');
  raise exception 'FAIL: unlicensed pro quoted a permit job';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
select pg_temp.ok(true, 'an $800 quote for a permit job is refused without a license (0067)');
select pg_temp.act('00000000-0000-0000-0000-0000000001f2');
select public.send_quote('40000000-0000-0000-0000-0000000000f2', 'Heater', '[{"kind":"labor","label":"Install","amount":2400}]'::jsonb, null, null, null, 'tank-water-heater-replacement');
select pg_temp.act(null); reset role;
update public.pros set license_status = 'expired' where id = '00000000-0000-0000-0000-0000000001f2';
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
do $$ begin perform public.accept_quote((select id from public.quotes where pro_id = '00000000-0000-0000-0000-0000000001f2' and status = 'sent' limit 1));
  raise exception 'FAIL: accepted a quote after the license lapsed';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
select pg_temp.ok(true, 'the license lapsed after the quote: the client cannot accept the $2,400 quote (0067)');
select pg_temp.act(null); reset role;
update public.pros set license_status = 'verified' where id = '00000000-0000-0000-0000-0000000001f2';
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
select public.accept_quote((select id from public.quotes where pro_id = '00000000-0000-0000-0000-0000000001f2' and status = 'sent' limit 1));
select pg_temp.ok((select count(*) from public.quotes where pro_id = '00000000-0000-0000-0000-0000000001f2' and status = 'accepted') = 1, 'with the license valid again the quote is accepted (0067)');
-- 0067: the same rule when a booking changes later (another technician, a new price, a proposed swap)
select pg_temp.act(null); reset role;
do $$ begin update public.bookings set pro_id = '00000000-0000-0000-0000-0000000001f1'
  where pro_id = '00000000-0000-0000-0000-0000000001f2' and service_id = 'tank-water-heater-replacement' and quote_id is null;
  raise exception 'FAIL: a water heater job moved to a pro without a license';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
select pg_temp.ok(true, 'a water heater job cannot be moved to a pro without a license (0067)');
do $$ begin update public.bookings set price_estimate = 1500 where pro_id = '00000000-0000-0000-0000-0000000001f1';
  raise exception 'FAIL: the price of an unlicensed job went to $1,500';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
select pg_temp.ok(true, 'the price of a job of a pro without a license cannot go to $1,500 (0067)');
do $$ begin update public.bookings set swap_proposed_pro = '00000000-0000-0000-0000-0000000001f5'
  where pro_id = '00000000-0000-0000-0000-0000000001f2' and service_id = 'tank-water-heater-replacement' and quote_id is null;
  raise exception 'FAIL: a handyman was proposed for a water heater';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
select pg_temp.ok(true, 'a handyman cannot even be proposed for a water heater job (0067)');
-- 0067: a quote for an existing permit job is refused without a license, even if it names another service
set session_replication_role = replica;
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, price_estimate, address)
  values ('60000000-0000-0000-0000-0000000001f1', '00000000-0000-0000-0000-0000000001f0', '00000000-0000-0000-0000-0000000001f1', 'tank-water-heater-replacement', 'requested', 'client', 900, '9 Main St');
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-0000000001f1');
do $$ begin perform public.send_quote('40000000-0000-0000-0000-0000000000f1', 'Small fix', '[{"kind":"labor","label":"Fix","amount":800}]'::jsonb, null, null, null, 'faucet-replacement', '60000000-0000-0000-0000-0000000001f1');
  raise exception 'FAIL: quoted a permit job by naming another service';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
select pg_temp.ok(true, 'a quote for a water heater job is refused without a license, even under another service name (0067)');
-- 0069: actions on someone's job or quote need a signed-in person
select pg_temp.act(null);
do $$ begin perform public.confirm_done('60000000-0000-0000-0000-0000000001f1'); raise exception 'FAIL: a visitor confirmed a job';
  exception when insufficient_privilege then null; end $$;
do $$ begin perform public.accept_quote((select id from public.quotes limit 1)); raise exception 'FAIL: a visitor accepted a quote';
  exception when insufficient_privilege then null; end $$;
do $$ begin perform public.reschedule_booking('60000000-0000-0000-0000-0000000001f1', now() + interval '3 days'); raise exception 'FAIL: a visitor moved a job';
  exception when insufficient_privilege then null; end $$;
select pg_temp.ok(true, 'a visitor who is not signed in cannot confirm, move or accept anything (0069)');
select pg_temp.act('00000000-0000-0000-0000-0000000001f5');
do $$ begin perform public.confirm_done('60000000-0000-0000-0000-0000000001f1'); raise exception 'FAIL: another person confirmed the job';
  exception when others then if sqlerrm not like 'not your job%' then raise; end if; end $$;
select pg_temp.ok(true, 'a signed-in person who is not the client cannot confirm the job (0069)');
-- 0069: a checked company cannot swap its license number by itself
select pg_temp.act(null); reset role;
update public.companies set status = 'verified' where id = '10000000-0000-0000-0000-0000000000f3';
insert into public.company_members (company_id, profile_id, role) values ('10000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-0000000001f3', 'owner') on conflict do nothing;
select pg_temp.act('00000000-0000-0000-0000-0000000001f3');
do $$ begin update public.companies set license_no = '1111111' where id = '10000000-0000-0000-0000-0000000000f3'; raise exception 'FAIL: a checked company swapped its license';
  exception when others then if sqlerrm not like 'license number changes%' then raise; end if; end $$;
update public.companies set about = 'Family plumbing since 1990' where id = '10000000-0000-0000-0000-0000000000f3';
select pg_temp.ok((select license_no = '1046999' and about = 'Family plumbing since 1990' from public.companies where id = '10000000-0000-0000-0000-0000000000f3'),
  'a checked company edits its page but cannot swap its license number (0069)');
-- 0069: only checked pros recommend colleagues
select pg_temp.act('00000000-0000-0000-0000-0000000001f1');
do $$ begin insert into public.pro_recommendations (pro_id, colleague_id) values (auth.uid(), '00000000-0000-0000-0000-0000000001f2'); raise exception 'FAIL: an unchecked pro recommended a colleague';
  exception when others then if sqlerrm not like 'only checked pros%' then raise; end if; end $$;
select pg_temp.ok(true, 'a pro NovaFides has not checked yet cannot recommend colleagues (0069)');
-- 0069 (third review): a visitor cannot change a job's status or warranty; a signed-in stranger cannot either
select pg_temp.act(null);
do $$ begin perform public.set_booking_status('60000000-0000-0000-0000-0000000001f1', 'cancelled'); raise exception 'FAIL: a visitor cancelled a job';
  exception when insufficient_privilege then null; end $$;
do $$ begin perform public.set_warranty('60000000-0000-0000-0000-0000000001f1', 0); raise exception 'FAIL: a visitor changed a warranty';
  exception when insufficient_privilege then null; end $$;
do $$ begin perform public.auto_confirm_done(); raise exception 'FAIL: a visitor ran the auto-confirm';
  exception when insufficient_privilege then null; end $$;
select pg_temp.act('00000000-0000-0000-0000-0000000001f5');
do $$ begin perform public.set_booking_status('60000000-0000-0000-0000-0000000001f1', 'done'); raise exception 'FAIL: a stranger finished a job';
  exception when others then if sqlerrm not like 'not allowed%' then raise; end if; end $$;
do $$ begin perform public.set_warranty('60000000-0000-0000-0000-0000000001f1', 0); raise exception 'FAIL: a stranger changed a warranty';
  exception when others then if sqlerrm not like 'not your job%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
select pg_temp.ok((select status = 'requested' from public.bookings where id = '60000000-0000-0000-0000-0000000001f1'),
  'a visitor or a stranger cannot cancel or finish a job or change its warranty (0069)');
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
select public.set_booking_status('60000000-0000-0000-0000-0000000001f1', 'cancelled');
select pg_temp.ok((select status = 'cancelled' from public.bookings where id = '60000000-0000-0000-0000-0000000001f1'), 'the client still cancels their own job (0069)');
-- 0067 (third review): a job asked only from a work photo counts the photo's own price
select pg_temp.act(null); reset role;
set session_replication_role = replica;
insert into public.pro_photos (id, pro_id, url, title, price, permit) values
 ('70000000-0000-0000-0000-0000000001f1', '00000000-0000-0000-0000-0000000001f1', 'https://x/big.jpg', 'Whole bathroom repipe', 1500, false),
 ('70000000-0000-0000-0000-0000000001f2', '00000000-0000-0000-0000-0000000001f1', 'https://x/small.jpg', 'Faucet swap', 400, false),
 ('70000000-0000-0000-0000-0000000001f3', '00000000-0000-0000-0000-0000000001f1', 'https://x/heater.jpg', 'Heater', null, false);
update public.pro_photos set service_id = 'tank-water-heater-replacement' where id = '70000000-0000-0000-0000-0000000001f3';
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
do $$ begin insert into public.bookings (client_id, pro_id, status, chosen_by, address, ref_photo_id)
  values (auth.uid(), '00000000-0000-0000-0000-0000000001f1', 'requested', 'client', '4 Main St', '70000000-0000-0000-0000-0000000001f1');
  raise exception 'FAIL: a $1,500 photo job was booked without a license';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
do $$ begin insert into public.bookings (client_id, pro_id, status, chosen_by, address, ref_photo_id)
  values (auth.uid(), '00000000-0000-0000-0000-0000000001f1', 'requested', 'client', '4 Main St', '70000000-0000-0000-0000-0000000001f3');
  raise exception 'FAIL: a water heater photo job was booked without a license';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
insert into public.bookings (client_id, pro_id, status, chosen_by, address, ref_photo_id, starts_at)
  values (auth.uid(), '00000000-0000-0000-0000-0000000001f1', 'requested', 'client', '4 Main St', '70000000-0000-0000-0000-0000000001f2', pg_temp.slot(1, 10));
select pg_temp.ok((select count(*) from public.bookings where ref_photo_id = '70000000-0000-0000-0000-0000000001f2') = 1,
  'a job asked only from a photo: $1,500 or a water heater needs a license, a $400 faucet does not (0067)');
-- 0067 (third review): accepting a quote checks the whole job, also when the price stays the same
select public.accept_quote((select id from public.quotes where pro_id = '00000000-0000-0000-0000-0000000001f1' and status = 'sent' and total = 240 limit 1));
select pg_temp.ok((select count(*) from public.quotes where pro_id = '00000000-0000-0000-0000-0000000001f1' and status = 'accepted') = 1,
  'a small quote of a new pro is still accepted (0067)');
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, price_estimate, address, starts_at)
  values ('60000000-0000-0000-0000-0000000001f2', auth.uid(), '00000000-0000-0000-0000-0000000001f2', 'tank-water-heater-replacement', 'requested', 'client', 800, '5 Main St', pg_temp.slot(1, 10));
select pg_temp.act('00000000-0000-0000-0000-0000000001f2');
select public.send_quote('40000000-0000-0000-0000-0000000000f2', 'Small fix', '[{"kind":"labor","label":"Fix","amount":800}]'::jsonb, null, null, null, 'faucet-replacement', '60000000-0000-0000-0000-0000000001f2');
select pg_temp.act(null); reset role;
update public.pros set license_status = 'expired' where id = '00000000-0000-0000-0000-0000000001f2';
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
do $$ begin perform public.accept_quote((select id from public.quotes where booking_id = '60000000-0000-0000-0000-0000000001f2' and status = 'sent'));
  raise exception 'FAIL: accepted an $800 quote on a water heater job after the license lapsed';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
select pg_temp.ok(true, 'the license lapsed: an $800 quote under another service name on a water heater job is not accepted (0067)');
select pg_temp.act(null); reset role;
update public.pros set license_status = 'verified' where id = '00000000-0000-0000-0000-0000000001f2';
-- 0067 (third review): an office cannot move a job to a handyman after a quote made it a permit job
set session_replication_role = replica;
update public.pros set company_id = '10000000-0000-0000-0000-0000000000f3' where id = '00000000-0000-0000-0000-0000000001f5';
insert into public.conversations (id, client_id, pro_id) values ('40000000-0000-0000-0000-0000000000f4', '00000000-0000-0000-0000-0000000001f0', '00000000-0000-0000-0000-0000000001f4');
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
insert into public.bookings (id, client_id, company_id, service_id, status, chosen_by, price_estimate, address)
  values ('60000000-0000-0000-0000-0000000001f3', auth.uid(), '10000000-0000-0000-0000-0000000000f3', 'faucet-replacement', 'assigning', 'office', 400, '6 Main St');
select pg_temp.act('00000000-0000-0000-0000-0000000001f3');
select public.office_assign('60000000-0000-0000-0000-0000000001f3', '00000000-0000-0000-0000-0000000001f4', pg_temp.slot(2, 10));
select pg_temp.act('00000000-0000-0000-0000-0000000001f4');
select public.send_quote('40000000-0000-0000-0000-0000000000f4', 'Heater', '[{"kind":"labor","label":"Install","amount":900}]'::jsonb, null, null, null, 'tank-water-heater-replacement', '60000000-0000-0000-0000-0000000001f3');
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
select public.accept_quote((select id from public.quotes where booking_id = '60000000-0000-0000-0000-0000000001f3' and status = 'sent'));
select pg_temp.act('00000000-0000-0000-0000-0000000001f3');
do $$ begin perform public.office_assign('60000000-0000-0000-0000-0000000001f3', '00000000-0000-0000-0000-0000000001f5', null,
    (select starts_at from public.bookings where id = '60000000-0000-0000-0000-0000000001f3'));
  raise exception 'FAIL: the office moved a quoted water heater job to a handyman';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
select pg_temp.ok((select pro_id = '00000000-0000-0000-0000-0000000001f4' from public.bookings where id = '60000000-0000-0000-0000-0000000001f3'),
  'a technician of a checked company takes the quoted water heater job; the office cannot move it to a handyman (0067)');
-- 0067: a new request never carries a proposed technician (only an office proposes one), so a client cannot
-- swap in a pro who was not approved
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, price_estimate, address, swap_proposed_pro, starts_at)
  values ('60000000-0000-0000-0000-0000000001f4', auth.uid(), '00000000-0000-0000-0000-0000000001f1', 'faucet-replacement', 'requested', 'client', 300, '7 Main St', '00000000-0000-0000-0000-0000000001f6', pg_temp.slot(1, 12));
do $$ begin perform public.answer_swap('60000000-0000-0000-0000-0000000001f4', true, '00000000-0000-0000-0000-0000000001f6'); raise exception 'FAIL: the client swapped in a pro who was not approved';
  exception when others then if sqlerrm not like 'not allowed%' and sqlerrm not like 'no proposal%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
select pg_temp.ok((select swap_proposed_pro is null and pro_id = '00000000-0000-0000-0000-0000000001f1' from public.bookings where id = '60000000-0000-0000-0000-0000000001f4'),
  'a client cannot put a proposed technician into a new request (0067)');
-- 0067 (fourth review): a lower price typed into a request does not make a $1,000+ job small; a quote keeps its own total
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
do $$ begin insert into public.bookings (client_id, pro_id, service_id, status, chosen_by, price_estimate, address)
  values (auth.uid(), '00000000-0000-0000-0000-0000000001f1', 'bathroom-vanity-and-sink-installation', 'requested', 'client', 100, '20 Main St');
  raise exception 'FAIL: a $1,000 job was booked without a license by typing $100';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
do $$ begin insert into public.bookings (client_id, pro_id, status, chosen_by, price_estimate, address, ref_photo_id)
  values (auth.uid(), '00000000-0000-0000-0000-0000000001f1', 'requested', 'client', 100, '20 Main St', '70000000-0000-0000-0000-0000000001f1');
  raise exception 'FAIL: a $1,500 photo job was booked without a license by typing $100';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
select pg_temp.act('00000000-0000-0000-0000-0000000001f1');
select public.send_quote('40000000-0000-0000-0000-0000000000f1', 'Vanity', '[{"kind":"labor","label":"Install","amount":800}]'::jsonb, null, null, null, 'bathroom-vanity-and-sink-installation');
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
select public.accept_quote((select id from public.quotes where pro_id = '00000000-0000-0000-0000-0000000001f1' and status = 'sent' and total = 800));
select pg_temp.act(null); reset role;
select pg_temp.ok((select count(*) from public.bookings where pro_id = '00000000-0000-0000-0000-0000000001f1' and service_id = 'bathroom-vanity-and-sink-installation' and price_estimate = 800) = 1,
  'typing $100 does not book a $1,000 job or a $1,500 photo job without a license; the pro''s own $800 quote for it is accepted (0067)');
-- 0069 (fourth review): a closed job cannot change hands, and closing it closes a proposal
set session_replication_role = replica;
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, price_estimate, address, swap_proposed_pro) values
 ('60000000-0000-0000-0000-0000000001f5', '00000000-0000-0000-0000-0000000001f0', '00000000-0000-0000-0000-0000000001f2', 'faucet-replacement', 'cancelled', 'client', 300, '21 Main St', '00000000-0000-0000-0000-0000000001f1'),
 ('60000000-0000-0000-0000-0000000001f6', '00000000-0000-0000-0000-0000000001f0', '00000000-0000-0000-0000-0000000001f2', 'faucet-replacement', 'requested', 'client', 300, '22 Main St', '00000000-0000-0000-0000-0000000001f1');
update public.bookings set status = 'done' where id = '60000000-0000-0000-0000-0000000001f3';
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
do $$ begin perform public.answer_swap('60000000-0000-0000-0000-0000000001f5', true, '00000000-0000-0000-0000-0000000001f1'); raise exception 'FAIL: a cancelled job changed hands';
  exception when others then if sqlerrm not like 'this job is closed%' then raise; end if; end $$;
do $$ begin perform public.answer_swap('60000000-0000-0000-0000-0000000001f5', false, '00000000-0000-0000-0000-0000000001f1'); raise exception 'FAIL: a cancelled job was answered';
  exception when others then if sqlerrm not like 'this job is closed%' then raise; end if; end $$;
select public.set_booking_status('60000000-0000-0000-0000-0000000001f6', 'cancelled');
select pg_temp.act('00000000-0000-0000-0000-0000000001f3');
do $$ begin perform public.office_assign('60000000-0000-0000-0000-0000000001f3', '00000000-0000-0000-0000-0000000001f4', null); raise exception 'FAIL: the office moved a finished job';
  exception when others then if sqlerrm not like 'this job is closed%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
select pg_temp.ok((select count(*) from public.bookings where id = '60000000-0000-0000-0000-0000000001f6' and swap_proposed_pro is null and pro_id = '00000000-0000-0000-0000-0000000001f2') = 1
    and (select pro_id = '00000000-0000-0000-0000-0000000001f2' from public.bookings where id = '60000000-0000-0000-0000-0000000001f5'),
  'a cancelled or finished job cannot change hands or be answered; cancelling a job closes the proposal of another technician (0069, 0074)');
-- 0069 (fourth review): a technician who leaves gives back company jobs still waiting for a time
set session_replication_role = replica;
insert into public.company_members (company_id, profile_id, role) values ('10000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-0000000001f4', 'technician') on conflict do nothing;
insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, price_estimate, address) values
 ('60000000-0000-0000-0000-0000000001f7', '00000000-0000-0000-0000-0000000001f0', '00000000-0000-0000-0000-0000000001f4', '10000000-0000-0000-0000-0000000000f3', 'faucet-replacement', 'needs_time', 'client', 1500, null);
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-0000000001f4');
select public.company_remove_member('10000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-0000000001f4');
select pg_temp.act(null); reset role;
select pg_temp.ok((select pro_id is null and status = 'assigning' from public.bookings where id = '60000000-0000-0000-0000-0000000001f7'),
  'a technician who leaves the company gives back a $1,500 job that still waits for a time (0069)');
-- 0070: the license again when the client picks the time, and when the pro bills
set session_replication_role = replica;
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, price_estimate, address) values
 ('60000000-0000-0000-0000-0000000001f8', '00000000-0000-0000-0000-0000000001f0', '00000000-0000-0000-0000-0000000001f2', 'faucet-replacement', 'needs_time', 'client', 1500, null);
set session_replication_role = origin;
update public.pros set license_status = 'expired' where id = '00000000-0000-0000-0000-0000000001f2';
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
do $$ begin perform public.set_booking_time('60000000-0000-0000-0000-0000000001f8', pg_temp.slot(2, 12), '23 Main St'); raise exception 'FAIL: a $1,500 job was scheduled after the license lapsed';
  exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
update public.pros set license_status = 'verified' where id = '00000000-0000-0000-0000-0000000001f2';
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
select public.set_booking_time('60000000-0000-0000-0000-0000000001f8', pg_temp.slot(2, 12), '23 Main St');
select pg_temp.act(null); reset role;
select pg_temp.ok((select status = 'requested' from public.bookings where id = '60000000-0000-0000-0000-0000000001f8'),
  'the client cannot schedule a $1,500 job while the pro''s license is lapsed, and can once it is valid again (0070)');
select pg_temp.act('00000000-0000-0000-0000-0000000001f1');
insert into public.invoices (booking_id, created_by, items) values
 ((select id from public.bookings where pro_id = auth.uid() and service_id = 'faucet-replacement' and price_estimate = 350 limit 1), auth.uid(),
  '[{"kind":"labor","description":"Faucet","qty":1,"price":400}]'::jsonb);
do $$ begin insert into public.invoices (booking_id, created_by, items) values
 ((select id from public.bookings where pro_id = auth.uid() and service_id = 'faucet-replacement' and price_estimate = 350 limit 1), auth.uid(),
  '[{"kind":"labor","description":"More work","qty":1,"price":700}]'::jsonb);
  raise exception 'FAIL: a second invoice took the job past $1,000 without a license';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
do $$ begin update public.invoices set items = '[{"kind":"labor","description":"Faucet","qty":1,"price":1500}]'::jsonb where created_by = auth.uid();
  raise exception 'FAIL: an invoice was raised to $1,500 without a license';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
update public.invoices set status = 'sent' where created_by = auth.uid();
select pg_temp.act(null); reset role;
select pg_temp.ok((select count(*) = 1 and max(total) = 400 and bool_and(status = 'sent') from public.invoices where created_by = '00000000-0000-0000-0000-0000000001f1'),
  'a pro without a license bills a $400 job, but not $1,000 or more for one job, in one invoice or in two (0070)');
-- 0069 (fourth review): the photo search limit cannot be raised or flooded by a direct call
select pg_temp.act(null);
do $$ declare i int; begin
  for i in 1..30 loop if not public.photo_search_quota('quota-test', 1000) then raise exception 'FAIL: stopped too early at %', i; end if; end loop;
  if public.photo_search_quota('quota-test', 1000) then raise exception 'FAIL: a direct call raised its own limit'; end if;
  if public.photo_search_quota(repeat('x', 100), 30) then raise exception 'FAIL: a long id was logged'; end if;
end $$;
select pg_temp.ok(true, 'a visitor cannot raise the photo search limit or fill its log with long ids (0069)');
-- 0067 (fifth review): an old quote or another pro's photo does not make a $1,000+ job small
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
do $$ begin insert into public.bookings (client_id, pro_id, service_id, status, chosen_by, price_estimate, address, quote_id)
  values (auth.uid(), '00000000-0000-0000-0000-0000000001f1', 'bathroom-vanity-and-sink-installation', 'requested', 'client', 240, '30 Main St',
          (select id from public.quotes where pro_id = '00000000-0000-0000-0000-0000000001f1' and total = 240 limit 1));
  raise exception 'FAIL: an old $240 quote vouched for a $1,000 job of another kind';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
set session_replication_role = replica;
insert into public.pro_photos (id, pro_id, url, title, price, permit, service_id) values
 ('70000000-0000-0000-0000-0000000001f4', '00000000-0000-0000-0000-0000000001f2', 'https://x/cheap-vanity.jpg', 'Vanity touch-up', 100, false, 'bathroom-vanity-and-sink-installation');
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
do $$ begin insert into public.bookings (client_id, pro_id, service_id, status, chosen_by, price_estimate, address, ref_photo_id)
  values (auth.uid(), '00000000-0000-0000-0000-0000000001f1', 'bathroom-vanity-and-sink-installation', 'requested', 'client', 100, '31 Main St', '70000000-0000-0000-0000-0000000001f4');
  raise exception 'FAIL: another pro''s $100 photo made a $1,000 job small';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
select pg_temp.ok(true, 'an old quote of another job or another pro''s cheap photo do not book a $1,000 job without a license (0067)');
-- 0067 (fifth review): a company job with a typed-in low price is checked at its real price when the office assigns it
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
insert into public.bookings (id, client_id, company_id, service_id, status, chosen_by, price_estimate, address)
  values ('60000000-0000-0000-0000-0000000001f9', auth.uid(), '10000000-0000-0000-0000-0000000000f3', 'bathroom-vanity-and-sink-installation', 'assigning', 'office', 100, '32 Main St');
select pg_temp.act('00000000-0000-0000-0000-0000000001f3');
do $$ begin perform public.office_assign('60000000-0000-0000-0000-0000000001f9', '00000000-0000-0000-0000-0000000001f5', pg_temp.slot(3, 10));
  raise exception 'FAIL: the office gave a $1,000 job typed in as $100 to a handyman';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
select pg_temp.ok((select pro_id is null from public.bookings where id = '60000000-0000-0000-0000-0000000001f9'),
  'a company job typed in as $100 is checked at its usual $1,000 price when the office assigns a technician (0067)');
-- 0069 (fifth review): a finished or cancelled job stays closed; "done" counts once in the pro's job count
select pg_temp.act('00000000-0000-0000-0000-0000000001f4');
do $$ declare n int := (select coalesce(sum(jobs_count), 0) from public.pro_services where pro_id = '00000000-0000-0000-0000-0000000001f4'); begin
  -- a second "done" from an old page changes nothing (0074): no error, and the job counts once
  perform public.set_booking_status('60000000-0000-0000-0000-0000000001f3', 'done');
  begin perform public.set_booking_status('60000000-0000-0000-0000-0000000001f3', 'confirmed'); raise exception 'FAIL: a finished job was opened again';
  exception when others then if sqlerrm not like 'this job is closed%' then raise; end if; end;
  if (select coalesce(sum(jobs_count), 0) from public.pro_services where pro_id = '00000000-0000-0000-0000-0000000001f4') <> n then raise exception 'FAIL: the job count changed'; end if;
end $$;
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
-- a second cancel from an old page changes nothing (0074)
select public.set_booking_status('60000000-0000-0000-0000-0000000001f5', 'cancelled');
select pg_temp.act(null); reset role;
select pg_temp.ok((select status = 'done' from public.bookings where id = '60000000-0000-0000-0000-0000000001f3')
    and (select status = 'cancelled' from public.bookings where id = '60000000-0000-0000-0000-0000000001f5')
    and (select count(*) = 0 from public.booking_events where booking_id = '60000000-0000-0000-0000-0000000001f5'),
  'a finished job cannot be marked done again or opened again, and the pro''s job count stays the same (0069)');
-- 0069 (fifth review): a quoted job whose technician left before the time is picked waits for the client's time again
set session_replication_role = replica;
update public.bookings set price_estimate = 300, quote_id = (select q.id from public.quotes q left join public.services s on s.id = q.service_id
   where coalesce(s.needs_permit, false) = false and q.total < 1000 order by q.created_at limit 1)
 where id = '60000000-0000-0000-0000-0000000001f7';
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-0000000001f3');
select public.office_assign('60000000-0000-0000-0000-0000000001f7', '00000000-0000-0000-0000-0000000001f5', null);
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
select public.set_booking_time('60000000-0000-0000-0000-0000000001f7', pg_temp.slot(3, 12), '33 Main St, San Mateo, CA 94401');
select pg_temp.act(null); reset role;
-- until the pro confirms, the job shows the area; the exact address waits in its own table (0074)
select pg_temp.ok((select pro_id = '00000000-0000-0000-0000-0000000001f5' and status = 'requested' and address = 'San Mateo, CA 94401' from public.bookings where id = '60000000-0000-0000-0000-0000000001f7')
    and (select address = '33 Main St, San Mateo, CA 94401' from public.booking_address where booking_id = '60000000-0000-0000-0000-0000000001f7'),
  'after the office assigns a new technician to a quoted job without a time, the client still picks the time and address (0069)');
-- 0069 (fifth review): only a technician of the job's company can be accepted as a replacement
set session_replication_role = replica;
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, price_estimate, address, swap_proposed_pro) values
 ('60000000-0000-0000-0000-0000000001fa', '00000000-0000-0000-0000-0000000001f0', '00000000-0000-0000-0000-0000000001f2', 'faucet-replacement', 'requested', 'client', 300, '34 Main St', '00000000-0000-0000-0000-0000000001f1');
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
do $$ begin perform public.answer_swap('60000000-0000-0000-0000-0000000001fa', true, '00000000-0000-0000-0000-0000000001f1'); raise exception 'FAIL: a job without a company changed hands by a swap';
  exception when others then if sqlerrm not like 'not allowed%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
select pg_temp.ok((select pro_id = '00000000-0000-0000-0000-0000000001f2' from public.bookings where id = '60000000-0000-0000-0000-0000000001fa'),
  'a replacement is accepted only for a technician of the job''s company (0069)');
-- 0070 (fifth review): a void invoice stays void
select pg_temp.act('00000000-0000-0000-0000-0000000001f1');
insert into public.invoices (booking_id, created_by, status, items) values
 ((select id from public.bookings where pro_id = auth.uid() and service_id = 'faucet-replacement' and price_estimate = 350 limit 1), auth.uid(), 'void',
  '[{"kind":"labor","description":"Big job","qty":1,"price":1500}]'::jsonb);
do $$ begin update public.invoices set status = 'sent' where created_by = auth.uid() and status = 'void';
  raise exception 'FAIL: a void $1,500 invoice came back as sent';
exception when others then if sqlerrm not like 'a void invoice cannot be changed%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
select pg_temp.ok((select count(*) = 1 from public.invoices where created_by = '00000000-0000-0000-0000-0000000001f1' and status = 'void' and total = 1500),
  'a void invoice cannot come back as sent (0070)');
-- 0067 (sixth review): only accepting a quote links a new booking to it; a request keeps at least the price the page shows
select pg_temp.act('00000000-0000-0000-0000-0000000001f1');
select public.send_quote('40000000-0000-0000-0000-0000000000f1', 'Vanity for 100', '[{"kind":"labor","label":"Install","amount":100}]'::jsonb, null, null, null, 'bathroom-vanity-and-sink-installation');
select public.withdraw_quote((select id from public.quotes where title = 'Vanity for 100'));
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
do $$ begin insert into public.bookings (client_id, pro_id, service_id, status, chosen_by, price_estimate, address, quote_id)
  values (auth.uid(), '00000000-0000-0000-0000-0000000001f1', 'bathroom-vanity-and-sink-installation', 'requested', 'client', 100, '36 Main St',
          (select id from public.quotes where title = 'Vanity for 100'));
  raise exception 'FAIL: a withdrawn $100 quote booked a $1,000 job without a license';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, price_estimate, address, quote_id, starts_at)
  values ('60000000-0000-0000-0000-0000000001fb', auth.uid(), '00000000-0000-0000-0000-0000000001f2', 'faucet-replacement', 'requested', 'client', 100, '37 Main St',
          (select id from public.quotes where pro_id = '00000000-0000-0000-0000-0000000001f2' order by created_at limit 1), pg_temp.slot(2, 14));
select pg_temp.act(null); reset role;
select pg_temp.ok((select quote_id is null and price_estimate = 350 from public.bookings where id = '60000000-0000-0000-0000-0000000001fb'),
  'a request cannot borrow a withdrawn or open quote: the link is dropped and the price is the $350 the booking page shows (0067)');
-- 0067 (sixth review): a job "like this photo" keeps the photo's price when the office gives it to another technician
set session_replication_role = replica;
insert into public.pro_photos (id, pro_id, url, title, price, permit) values
 ('70000000-0000-0000-0000-0000000001f5', '00000000-0000-0000-0000-0000000001f4', 'https://x/team-big.jpg', 'Whole house repipe', 1500, false);
insert into public.company_members (company_id, profile_id, role) values ('10000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-0000000001f4', 'technician') on conflict do nothing;
update public.pros set company_id = '10000000-0000-0000-0000-0000000000f3' where id = '00000000-0000-0000-0000-0000000001f4';
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
insert into public.bookings (id, client_id, pro_id, status, chosen_by, price_estimate, address, ref_photo_id, starts_at)
  values ('60000000-0000-0000-0000-0000000001fc', auth.uid(), '00000000-0000-0000-0000-0000000001f4', 'requested', 'client', 100, '38 Main St', '70000000-0000-0000-0000-0000000001f5', pg_temp.slot(2, 14));
select pg_temp.act(null); reset role;
update public.bookings set chosen_by = 'office' where id = '60000000-0000-0000-0000-0000000001fc';
select pg_temp.act('00000000-0000-0000-0000-0000000001f3');
do $$ begin perform public.office_assign('60000000-0000-0000-0000-0000000001fc', '00000000-0000-0000-0000-0000000001f5', null, pg_temp.slot(2, 14));
  raise exception 'FAIL: the office gave a $1,500 photo job typed in as $100 to a handyman';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
select pg_temp.ok((select company_id is not null and pro_id = '00000000-0000-0000-0000-0000000001f4' from public.bookings where id = '60000000-0000-0000-0000-0000000001fc'),
  'a $1,500 job "like this photo" with a typed-in $100 cannot go to a technician without a license (0067)');
-- 0070 (sixth review): the license again when the client moves the visit or the pro confirms, goes or starts; finishing is never blocked
set session_replication_role = replica;
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, price_estimate, address, starts_at) values
 ('60000000-0000-0000-0000-0000000001fd', '00000000-0000-0000-0000-0000000001f0', '00000000-0000-0000-0000-0000000001f2', 'faucet-replacement', 'in_progress', 'client', 1500, '39 Main St', now() - interval '1 hour');
set session_replication_role = origin;
update public.pros set license_status = 'expired' where id = '00000000-0000-0000-0000-0000000001f2';
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
do $$ begin perform public.reschedule_booking('60000000-0000-0000-0000-0000000001f8', pg_temp.slot(4, 12)); raise exception 'FAIL: a $1,500 visit was moved after the license lapsed';
  exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
select pg_temp.act('00000000-0000-0000-0000-0000000001f2');
do $$ begin perform public.set_booking_status('60000000-0000-0000-0000-0000000001f8', 'confirmed', pg_temp.slot(2, 12)); raise exception 'FAIL: a $1,500 visit was confirmed after the license lapsed';
  exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
select public.set_booking_status('60000000-0000-0000-0000-0000000001fd', 'done');
select pg_temp.act(null); reset role;
select pg_temp.ok((select status = 'requested' from public.bookings where id = '60000000-0000-0000-0000-0000000001f8')
    and (select status = 'done' from public.bookings where id = '60000000-0000-0000-0000-0000000001fd'),
  'after the license lapsed a $1,500 visit cannot be moved or confirmed, but a job already in progress can be finished (0070)');
update public.pros set license_status = 'verified' where id = '00000000-0000-0000-0000-0000000001f2';
select pg_temp.act('00000000-0000-0000-0000-0000000001f2');
select public.set_booking_status('60000000-0000-0000-0000-0000000001f8', 'confirmed', pg_temp.slot(2, 12));
select pg_temp.act(null); reset role;
select pg_temp.ok((select status = 'confirmed' from public.bookings where id = '60000000-0000-0000-0000-0000000001f8'),
  'with the license valid again the pro confirms the $1,500 visit (0070)');
-- 0070 (sixth review): an invoice stays with its job
select pg_temp.act('00000000-0000-0000-0000-0000000001f1');
do $$ begin update public.invoices set booking_id = '60000000-0000-0000-0000-0000000001f4' where created_by = auth.uid() and status = 'sent';
  raise exception 'FAIL: an invoice moved to another job';
exception when others then if sqlerrm not like 'an invoice stays with its job%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
select pg_temp.ok((select count(*) = 0 from public.invoices where booking_id = '60000000-0000-0000-0000-0000000001f4'),
  'an invoice cannot be moved to another job (0070)');
-- 0070 (seventh review): every move of a job to confirmed, on the way or in progress checks the license, also when
-- the office gives the job to the same technician again after the company lost its check
set session_replication_role = replica;
insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, price_estimate, address, starts_at) values
 ('60000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-0000000001f0', '00000000-0000-0000-0000-0000000001f4', '10000000-0000-0000-0000-0000000000f3', 'faucet-replacement', 'requested', 'office', 1500, '40 Main St', pg_temp.slot(3, 16));
set session_replication_role = origin;
update public.companies set status = 'suspended' where id = '10000000-0000-0000-0000-0000000000f3';
select pg_temp.act('00000000-0000-0000-0000-0000000001f3');
do $$ begin perform public.office_assign('60000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-0000000001f4', null, pg_temp.slot(3, 16));
  raise exception 'FAIL: the office confirmed the job with the same technician and no new time';
exception when others then if sqlerrm not like 'same technician%' then raise; end if; end $$;
do $$ begin perform public.office_assign('60000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-0000000001f4', pg_temp.slot(3, 18), pg_temp.slot(3, 16));
  raise exception 'FAIL: the office confirmed a $1,500 job with the same technician after the company lost its check';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
update public.companies set status = 'verified' where id = '10000000-0000-0000-0000-0000000000f3';
select pg_temp.ok((select status = 'requested' from public.bookings where id = '60000000-0000-0000-0000-000000000201'),
  'the office cannot confirm a $1,500 job by giving it to the same technician again after the company lost its check (0070)');
-- 0067: only a number of 5 to 8 digits is a license (not blanks, a tab or other text)
update public.companies set license_no = '  ' where id = '10000000-0000-0000-0000-0000000000f3';
select pg_temp.ok(public.pro_license_no('00000000-0000-0000-0000-0000000001f4') is null and not public.pro_works_licensed('00000000-0000-0000-0000-0000000001f4'),
  'a blank company license number does not count as a license (0067)');
update public.companies set license_no = E'\t' where id = '10000000-0000-0000-0000-0000000000f3';
select pg_temp.ok(public.pro_license_no('00000000-0000-0000-0000-0000000001f4') is null, 'a tab as the company license number is no license (0067)');
update public.companies set license_no = 'C36 pending' where id = '10000000-0000-0000-0000-0000000000f3';
select pg_temp.ok(public.pro_license_no('00000000-0000-0000-0000-0000000001f4') is null, 'text instead of a license number is no license (0067)');
update public.companies set license_no = E'1046999\t' where id = '10000000-0000-0000-0000-0000000000f3';
select pg_temp.ok(public.pro_license_no('00000000-0000-0000-0000-0000000001f4') = '1046999', 'a real number with a stray tab still counts (0067)');
update public.companies set license_no = '1046999' where id = '10000000-0000-0000-0000-0000000000f3';
-- 0070 (seventh review): a job is billed once a technician is on it, and its invoices count when it changes hands
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
insert into public.bookings (id, client_id, company_id, service_id, status, chosen_by, price_estimate, address)
  values ('60000000-0000-0000-0000-000000000202', auth.uid(), '10000000-0000-0000-0000-0000000000f3', 'faucet-replacement', 'assigning', 'office', 350, '41 Main St');
select pg_temp.act('00000000-0000-0000-0000-0000000001f3');
do $$ begin insert into public.invoices (booking_id, created_by, status, items) values ('60000000-0000-0000-0000-000000000202', auth.uid(), 'sent',
    '[{"kind":"labor","description":"Big job","qty":1,"price":1500}]'::jsonb);
  raise exception 'FAIL: the office billed $1,500 before a technician was on the job';
exception when others then if sqlerrm not like 'assign a technician before billing%' then raise; end if; end $$;
select public.office_assign('60000000-0000-0000-0000-000000000202', '00000000-0000-0000-0000-0000000001f4', pg_temp.slot(4, 10));
insert into public.invoices (booking_id, created_by, status, items) values ('60000000-0000-0000-0000-000000000202', auth.uid(), 'sent',
  '[{"kind":"labor","description":"Big job","qty":1,"price":1500}]'::jsonb);
do $$ begin perform public.office_assign('60000000-0000-0000-0000-000000000202', '00000000-0000-0000-0000-0000000001f5', null,
    (select starts_at from public.bookings where id = '60000000-0000-0000-0000-000000000202'));
  raise exception 'FAIL: a job billed $1,500 went to a handyman';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
select pg_temp.ok((select pro_id = '00000000-0000-0000-0000-0000000001f4' from public.bookings where id = '60000000-0000-0000-0000-000000000202')
    and (select count(*) = 1 from public.invoices where booking_id = '60000000-0000-0000-0000-000000000202' and total = 1500),
  'a job is billed only with a technician on it, and a job billed $1,500 cannot go to a technician without a license (0070)');
-- 0067 (seventh review): a job that had an accepted permit quote stays a permit job after a new quote replaces it
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, price_estimate, address, starts_at)
  values ('60000000-0000-0000-0000-000000000203', auth.uid(), '00000000-0000-0000-0000-0000000001f2', 'faucet-replacement', 'requested', 'client', 350, '43 Main St', pg_temp.slot(5, 8));
select pg_temp.act('00000000-0000-0000-0000-0000000001f2');
select public.send_quote('40000000-0000-0000-0000-0000000000f2', 'Heater swap', '[{"kind":"labor","label":"Install","amount":900}]'::jsonb, null, null, null, 'tank-water-heater-replacement', '60000000-0000-0000-0000-000000000203');
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
select public.accept_quote((select id from public.quotes where title = 'Heater swap'));
select pg_temp.act('00000000-0000-0000-0000-0000000001f2');
select public.send_quote('40000000-0000-0000-0000-0000000000f2', 'Just the faucet', '[{"kind":"labor","label":"Install","amount":800}]'::jsonb, null, null, null, 'faucet-replacement', '60000000-0000-0000-0000-000000000203');
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
select public.accept_quote((select id from public.quotes where title = 'Just the faucet'));
select pg_temp.act(null); reset role;
update public.pros set license_status = 'expired' where id = '00000000-0000-0000-0000-0000000001f2';
select pg_temp.act('00000000-0000-0000-0000-0000000001f2');
do $$ begin perform public.set_booking_status('60000000-0000-0000-0000-000000000203', 'confirmed', pg_temp.slot(5, 8));
  raise exception 'FAIL: a former permit job was confirmed without a license after a faucet quote replaced the heater quote';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
do $$ begin perform public.send_quote('40000000-0000-0000-0000-0000000000f2', 'Smaller faucet', '[{"kind":"labor","label":"Install","amount":500}]'::jsonb, null, null, null, 'faucet-replacement', '60000000-0000-0000-0000-000000000203');
  raise exception 'FAIL: a former permit job got a new quote without a license';
exception when others then if sqlerrm not like 'license needed: this job needs a permit%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
update public.pros set license_status = 'verified' where id = '00000000-0000-0000-0000-0000000001f2';
select pg_temp.ok((select status = 'requested' and price_estimate = 800 from public.bookings where id = '60000000-0000-0000-0000-000000000203')
    and (select status = 'replaced' from public.quotes where title = 'Heater swap'),
  'a heater quote replaced by a faucet quote leaves the job a permit job: no confirm or new quote without a license (0067)');
-- 0067 (seventh review): a job "like this photo" keeps what the photo said when it was booked, even if the photo is edited or deleted
set session_replication_role = replica;
insert into public.pro_photos (id, pro_id, url, title, price, permit) values
 ('70000000-0000-0000-0000-0000000001f6', '00000000-0000-0000-0000-0000000001f2', 'https://x/panel.jpg', 'Panel upgrade', 1500, true);
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
insert into public.bookings (id, client_id, pro_id, status, chosen_by, price_estimate, address, ref_photo_id, starts_at)
  values ('60000000-0000-0000-0000-000000000204', auth.uid(), '00000000-0000-0000-0000-0000000001f2', 'requested', 'client', 100, '44 Main St', '70000000-0000-0000-0000-0000000001f6', pg_temp.slot(5, 10));
-- the accepted $300 quote sets the price; the permit the photo showed still counts
select pg_temp.act('00000000-0000-0000-0000-0000000001f2');
select public.send_quote('40000000-0000-0000-0000-0000000000f2', 'Panel labor only', '[{"kind":"labor","label":"Labor","amount":300}]'::jsonb, null, null, null, 'faucet-replacement', '60000000-0000-0000-0000-000000000204');
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
select public.accept_quote((select id from public.quotes where title = 'Panel labor only'));
select pg_temp.act('00000000-0000-0000-0000-0000000001f2');
update public.pro_photos set price = 100, permit = false where id = '70000000-0000-0000-0000-0000000001f6';
select pg_temp.act(null); reset role;
update public.pros set license_status = 'expired' where id = '00000000-0000-0000-0000-0000000001f2';
select pg_temp.act('00000000-0000-0000-0000-0000000001f2');
do $$ begin perform public.set_booking_status('60000000-0000-0000-0000-000000000204', 'confirmed', pg_temp.slot(5, 10));
  raise exception 'FAIL: editing the photo made a $1,500 permit job small';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
delete from public.pro_photos where id = '70000000-0000-0000-0000-0000000001f6';
do $$ begin perform public.set_booking_status('60000000-0000-0000-0000-000000000204', 'confirmed', pg_temp.slot(5, 10));
  raise exception 'FAIL: deleting the photo made a $1,500 permit job small';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
update public.pros set license_status = 'verified' where id = '00000000-0000-0000-0000-0000000001f2';
select pg_temp.ok((select status = 'requested' and price_estimate = 300 and quote_id is not null and ref_photo_id is null and ref_photo_permit and ref_photo_license
                    from public.bookings where id = '60000000-0000-0000-0000-000000000204'),
  'a job booked from a permit photo stays a permit job after a $300 quote and after the photo is edited or deleted (0067)');
-- 0067 (seventh review): a pro cannot change their own trade (a handyman would take plumbing jobs without a license)
select pg_temp.act('00000000-0000-0000-0000-0000000001f5');
do $$ begin update public.pros set trade = 'plumbing' where id = auth.uid(); raise exception 'FAIL: a handyman changed their trade to plumbing';
  exception when others then if sqlerrm not like 'trade changes go through the check%' then raise; end if; end $$;
update public.pros set bio = 'Small repairs and installs' where id = auth.uid();
select pg_temp.act(null); reset role;
select pg_temp.ok((select trade = 'handyman' and bio = 'Small repairs and installs' from public.pros where id = '00000000-0000-0000-0000-0000000001f5'),
  'a pro cannot change their own trade but edits the rest of the profile (0067)');
-- 0069 (seventh review): a quote is accepted only while its job is still with the pro who sent it
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
insert into public.bookings (id, client_id, company_id, service_id, status, chosen_by, price_estimate, address)
  values ('60000000-0000-0000-0000-000000000205', auth.uid(), '10000000-0000-0000-0000-0000000000f3', 'faucet-replacement', 'assigning', 'office', 350, '45 Main St');
select pg_temp.act('00000000-0000-0000-0000-0000000001f3');
select public.office_assign('60000000-0000-0000-0000-000000000205', '00000000-0000-0000-0000-0000000001f4', pg_temp.slot(4, 12));
select pg_temp.act('00000000-0000-0000-0000-0000000001f4');
select public.send_quote('40000000-0000-0000-0000-0000000000f4', 'Faucet and valves', '[{"kind":"labor","label":"Install","amount":450}]'::jsonb, null, null, null, 'faucet-replacement', '60000000-0000-0000-0000-000000000205');
select pg_temp.act('00000000-0000-0000-0000-0000000001f3');
select public.office_assign('60000000-0000-0000-0000-000000000205', '00000000-0000-0000-0000-0000000001f5', null,
  (select starts_at from public.bookings where id = '60000000-0000-0000-0000-000000000205'));
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
do $$ begin perform public.accept_quote((select id from public.quotes where title = 'Faucet and valves'));
  raise exception 'FAIL: a quote of the old technician changed the job of the new one';
exception when others then if sqlerrm not like 'quote is no longer open%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
select pg_temp.ok((select pro_id = '00000000-0000-0000-0000-0000000001f5' and quote_id is null and price_estimate = 350 from public.bookings where id = '60000000-0000-0000-0000-000000000205')
    and (select status = 'sent' from public.quotes where title = 'Faucet and valves'),
  'a quote from the technician who no longer has the job cannot be accepted (0069)');
-- 0070 (eighth review): the office cannot move the time of a confirmed $1,500 visit after the company lost its check
set session_replication_role = replica;
insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, price_estimate, address, starts_at) values
 ('60000000-0000-0000-0000-000000000206', '00000000-0000-0000-0000-0000000001f0', '00000000-0000-0000-0000-0000000001f4', '10000000-0000-0000-0000-0000000000f3', 'faucet-replacement', 'confirmed', 'office', 1500, '46 Main St', pg_temp.slot(6, 10));
set session_replication_role = origin;
update public.companies set status = 'suspended' where id = '10000000-0000-0000-0000-0000000000f3';
select pg_temp.act('00000000-0000-0000-0000-0000000001f3');
do $$ begin perform public.office_assign('60000000-0000-0000-0000-000000000206', '00000000-0000-0000-0000-0000000001f4', pg_temp.slot(7, 10));
  raise exception 'FAIL: the office moved a confirmed $1,500 visit after the company lost its check';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
update public.companies set status = 'verified' where id = '10000000-0000-0000-0000-0000000000f3';
select pg_temp.ok((select starts_at = pg_temp.slot(6, 10) from public.bookings where id = '60000000-0000-0000-0000-000000000206'),
  'the office cannot move the time of a confirmed $1,500 visit once the company lost its check (0070)');
-- 0070 (eighth review): a visit is confirmed, started or moved only with a technician on the job
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
insert into public.bookings (id, client_id, company_id, service_id, status, chosen_by, price_estimate, address)
  values ('60000000-0000-0000-0000-000000000207', auth.uid(), '10000000-0000-0000-0000-0000000000f3', 'faucet-replacement', 'assigning', 'office', 350, '47 Main St');
select pg_temp.act('00000000-0000-0000-0000-0000000001f3');
do $$ begin perform public.set_booking_status('60000000-0000-0000-0000-000000000207', 'confirmed');
  raise exception 'FAIL: the office confirmed a visit with no technician';
exception when others then if sqlerrm not like 'assign a technician first%' and sqlerrm not like 'step changed%' then raise; end if; end $$;
do $$ begin perform public.set_booking_status('60000000-0000-0000-0000-000000000207', 'on_the_way');
  raise exception 'FAIL: the office sent nobody on the way';
exception when others then if sqlerrm not like 'assign a technician first%' and sqlerrm not like 'step changed%' then raise; end if; end $$;
select public.set_booking_status('60000000-0000-0000-0000-000000000207', 'cancelled');
select pg_temp.act(null); reset role;
select pg_temp.ok((select status = 'cancelled' from public.bookings where id = '60000000-0000-0000-0000-000000000207'),
  'a job with no technician cannot be confirmed or started, and can still be cancelled (0070)');
-- 0070: the technician guard itself, on jobs in the step right before (the 'assigning' job above stops at the step)
set session_replication_role = replica;
insert into public.bookings (id, client_id, company_id, service_id, status, chosen_by, price_estimate, address, starts_at) values
 ('60000000-0000-0000-0000-00000000020a', '00000000-0000-0000-0000-0000000001f0', '10000000-0000-0000-0000-0000000000f3', 'faucet-replacement', 'requested', 'office', 350, '47 Main St, San Mateo, CA 94401', pg_temp.slot(8, 10)),
 ('60000000-0000-0000-0000-00000000020b', '00000000-0000-0000-0000-0000000001f0', '10000000-0000-0000-0000-0000000000f3', 'faucet-replacement', 'confirmed', 'office', 350, '47 Main St, San Mateo, CA 94401', pg_temp.slot(8, 12));
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-0000000001f3');
do $$ begin perform public.set_booking_status('60000000-0000-0000-0000-00000000020a', 'confirmed', pg_temp.slot(8, 10));
  raise exception 'FAIL: the office confirmed a request with nobody on it';
exception when others then if sqlerrm not like 'assign a technician first%' then raise; end if; end $$;
do $$ begin perform public.set_booking_status('60000000-0000-0000-0000-00000000020b', 'on_the_way');
  raise exception 'FAIL: the office sent nobody on the way from a confirmed visit';
exception when others then if sqlerrm not like 'assign a technician first%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
select pg_temp.ok((select string_agg(status, ',' order by id) from public.bookings
    where id in ('60000000-0000-0000-0000-00000000020a', '60000000-0000-0000-0000-00000000020b')) = 'requested,confirmed',
  'a visit with nobody on it cannot be confirmed or set on the way, also from the step right before (0070)');
-- 0074 (review 5): the office keeps the client's time only as it saw it; the same technician only with a new time;
-- the client and the technicians hear the arrival time, and the note opens the order
set session_replication_role = replica;
insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, price_estimate, address, starts_at) values
 ('60000000-0000-0000-0000-00000000020c', '00000000-0000-0000-0000-0000000001f0', '00000000-0000-0000-0000-0000000001f4', '10000000-0000-0000-0000-0000000000f3', 'faucet-replacement', 'requested', 'office', 350, '49 Main St, San Mateo, CA 94401', pg_temp.slot(8, 14)),
 ('60000000-0000-0000-0000-00000000020d', '00000000-0000-0000-0000-0000000001f0', '00000000-0000-0000-0000-0000000001f4', '10000000-0000-0000-0000-0000000000f3', 'faucet-replacement', 'requested', 'client', 350, '50 Main St, San Mateo, CA 94401', pg_temp.slot(9, 10));
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-0000000001f3');
do $$ begin perform public.office_assign('60000000-0000-0000-0000-00000000020c', '00000000-0000-0000-0000-0000000001f5', null, pg_temp.slot(8, 10));
  raise exception 'FAIL: the office confirmed a time it never saw (the client moved the visit)';
exception when others then if sqlerrm not like 'time changed%' then raise; end if; end $$;
do $$ begin perform public.office_assign('60000000-0000-0000-0000-00000000020c', '00000000-0000-0000-0000-0000000001f5', null);
  raise exception 'FAIL: the office confirmed the client''s time without the time it saw';
exception when others then if sqlerrm not like 'time changed%' then raise; end if; end $$;
do $$ begin perform public.office_assign('60000000-0000-0000-0000-00000000020c', '00000000-0000-0000-0000-0000000001f4', null, pg_temp.slot(8, 14));
  raise exception 'FAIL: the same technician again without a new time';
exception when others then if sqlerrm not like 'same technician%' then raise; end if; end $$;
do $$ begin perform public.office_assign('60000000-0000-0000-0000-00000000020d', '00000000-0000-0000-0000-0000000001f4', null, pg_temp.slot(9, 10));
  raise exception 'FAIL: the client was asked to approve the technician they already have';
exception when others then if sqlerrm not like 'same technician%' then raise; end if; end $$;
select pg_temp.ok(public.office_assign('60000000-0000-0000-0000-00000000020c', '00000000-0000-0000-0000-0000000001f4', pg_temp.slot(8, 16), pg_temp.slot(8, 14)) = 'time_set',
  'the office gives the same technician a new arrival time (0074)');
select pg_temp.ok(public.office_assign('60000000-0000-0000-0000-00000000020a', '00000000-0000-0000-0000-0000000001f5', null, pg_temp.slot(8, 10)) = 'assigned',
  'the office assigns a technician to the time it saw (0074)');
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
select public.reschedule_booking('60000000-0000-0000-0000-00000000020c', pg_temp.slot(9, 14));
select pg_temp.act('00000000-0000-0000-0000-0000000001f3');
select pg_temp.ok(public.office_assign('60000000-0000-0000-0000-00000000020c', '00000000-0000-0000-0000-0000000001f5', null, pg_temp.slot(9, 14)) = 'reassigned',
  'the office gives the moved visit to another technician at the new time it saw (0074)');
select pg_temp.act(null); reset role;
select pg_temp.ok((select status = 'confirmed' and starts_at = pg_temp.slot(9, 14) and pro_id = '00000000-0000-0000-0000-0000000001f5' from public.bookings where id = '60000000-0000-0000-0000-00000000020c')
    and (select status = 'confirmed' and pro_id = '00000000-0000-0000-0000-0000000001f5' from public.bookings where id = '60000000-0000-0000-0000-00000000020a')
    and (select status = 'requested' and pro_id = '00000000-0000-0000-0000-0000000001f4' and swap_proposed_pro is null from public.bookings where id = '60000000-0000-0000-0000-00000000020d'),
  'the office''s assignments land as asked: new time, assigned, reassigned; the client''s choice untouched (0074)');
select pg_temp.ok((select count(*) = 2 and count(distinct user_id) = 2 and bool_and(user_id in ('00000000-0000-0000-0000-0000000001f0', '00000000-0000-0000-0000-0000000001f4'))
      from public.notifications where link = '/orders/60000000-0000-0000-0000-00000000020c'
      and body like '% set a new arrival time for your visit: ' || public.pacific_stamp(pg_temp.slot(8, 16)) || '.')
    and exists (select 1 from public.notifications where user_id = '00000000-0000-0000-0000-0000000001f0' and link = '/orders/60000000-0000-0000-0000-00000000020a'
      and body like '% assigned % to your visit for ' || public.pacific_stamp(pg_temp.slot(8, 10)) || '.')
    and exists (select 1 from public.notifications where user_id = '00000000-0000-0000-0000-0000000001f0' and link = '/orders/60000000-0000-0000-0000-00000000020c'
      and body like '% changed your technician: % → %. The visit: ' || public.pacific_stamp(pg_temp.slot(9, 14)) || '.')
    and exists (select 1 from public.notifications where user_id = '00000000-0000-0000-0000-0000000001f5' and link = '/orders/60000000-0000-0000-0000-00000000020c'
      and body = 'You have a new job assigned for ' || public.pacific_stamp(pg_temp.slot(9, 14)) || '.')
    and exists (select 1 from public.notifications where user_id = '00000000-0000-0000-0000-0000000001f4' and link = '/pro'
      and body like '% gave your visit for ' || public.pacific_stamp(pg_temp.slot(9, 14)) || ' to another technician.'),
  'the client and the technicians hear the arrival time, the technician taken off hears it too (0074)');
-- 0074: what the pro sees of an address before confirming: a known town and the state and ZIP, nothing else
select pg_temp.ok((select bool_and(public.address_area(a) = e) from (values
    ('Apt 4, 123 Main St, San Mateo, CA 94401', 'San Mateo, CA 94401'), ('123 Main St Apt 4 San Mateo CA 94401', 'San Mateo, CA 94401'),
    ('123 Main St, Apt 4 San Mateo CA 94401', 'San Mateo, CA 94401'), ('123 Main St #4 San Mateo CA 94401', 'San Mateo, CA 94401'),
    ('88 Rose Ln, Los Altos Hills, CA 94022-1234', 'Los Altos Hills, CA 94022'), ('9 Elm St, SF, ca 94110', 'San Francisco, CA 94110'),
    ('One Embarcadero Center, CA 94111', 'CA 94111'), ('San Mateo, 94401', 'San Mateo, CA 94401'),
    ('123 Main St, gate code 199876', 'CA'), ('123 Main St, Oakland, CA 94607, gate code, 91234', 'Oakland, CA 94607'), ('123 Main St, 94401', 'CA'),
    -- review 6: a number before the state is not the ZIP; a country at the end, with or without a comma
    ('123 Main St, gate code, 91234, CA 94401', 'CA 94401'), ('123 Main St, San Mateo, 91234, CA 94401', 'San Mateo, CA 94401'),
    ('123 Main St, gate code, 91234, CA', 'CA'), ('123 Main St, San Mateo 91234 CA', 'San Mateo, CA'), ('San Mateo, 91234, 94401', 'San Mateo, CA'),
    ('123 Main St, San Mateo, CA 94401 USA', 'San Mateo, CA 94401'), ('123 Main St, San Mateo, CA 94401, USA', 'San Mateo, CA 94401'),
    ('123 Main St, San Mateo CA USA', 'San Mateo, CA'), ('123 Main St, San Mateo, CA 94401 U.S.A.', 'San Mateo, CA 94401'),
    ('123 Main St, San Mateo, CA 94401, United States', 'San Mateo, CA 94401'), ('USA', 'CA'),
    -- review 7: the state and ZIP written together
    ('123 Main St, San Mateo, 91234, CA94401', 'San Mateo, CA 94401'), ('123 Main St San Mateo CA94401', 'San Mateo, CA 94401'),
    -- review 8: what follows the town's state and ZIP is not read, also a state and a number written there
    ('123 Main St, San Mateo, CA 94401, gate code CA91234', 'San Mateo, CA 94401'), ('123 Main St, San Mateo, CA 94401, gate code, CA 91234', 'San Mateo, CA 94401'),
    ('12 Oak St, San Mateo CA 94401, buzz CA 90210', 'San Mateo, CA 94401'), ('123 Main St, gate code CA 91234', 'CA'),
    ('123 Main St, San Mateo, CA 94401, gate 1234', 'San Mateo, CA 94401'), ('123 San Mateo Ave, Belmont, CA 94002', 'Belmont, CA 94002'),
    -- review 9: a country after the ZIP in the middle of the address
    ('123 Main St, San Mateo, CA 94401 USA, gate 1234', 'San Mateo, CA 94401'), ('9 Elm St, SF CA 94110 US, buzz 12', 'San Francisco, CA 94110'),
    -- review 10: the country with a period after it
    ('123 Main St, San Mateo, CA 94401 USA., gate 1234', 'San Mateo, CA 94401'), ('5 Oak Ave, Daly City, CA 94015 U.S., buzz 3', 'Daly City, CA 94015'),
    ('7 Pine St, Redwood City CA 94063 U.S.A., gate 5', 'Redwood City, CA 94063'), ('8 Elm St, Belmont, CA 94002, USA.', 'Belmont, CA 94002'),
    ('123 Main St, San Mateo USA. CA 94401', 'San Mateo, CA 94401'), ('9 Elm St, Daly City U.S. CA 94015, gate 7', 'Daly City, CA 94015')) t(a, e)),
  'the area of an address is a known town with the state and ZIP: never a street, a unit or a gate code (0074)');
-- 0074 (review 6): a visit waiting for a technician keeps the client's time only as the office saw it (the client may
-- have moved it before its technician left); the hour before a visit closes requests only
set session_replication_role = replica;
insert into public.bookings (id, client_id, company_id, service_id, status, chosen_by, price_estimate, address, starts_at) values
 ('60000000-0000-0000-0000-00000000021a', '00000000-0000-0000-0000-0000000001f0', '10000000-0000-0000-0000-0000000000f3', 'faucet-replacement', 'assigning', 'office', 350, '51 Main St, San Mateo, CA 94401', pg_temp.slot(11, 10)),
 ('60000000-0000-0000-0000-00000000021b', '00000000-0000-0000-0000-0000000001f0', '10000000-0000-0000-0000-0000000000f3', 'faucet-replacement', 'assigning', 'office', 350, '52 Main St, San Mateo, CA 94401', date_trunc('minute', now()) + interval '30 minutes');
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-0000000001f3');
do $$ begin perform public.office_assign('60000000-0000-0000-0000-00000000021a', '00000000-0000-0000-0000-0000000001f4', null);
  raise exception 'FAIL: the office confirmed a waiting visit''s time without the time it saw';
exception when others then if sqlerrm not like 'time changed%' then raise; end if; end $$;
do $$ begin perform public.office_assign('60000000-0000-0000-0000-00000000021a', '00000000-0000-0000-0000-0000000001f4', null, pg_temp.slot(11, 14));
  raise exception 'FAIL: the office confirmed a waiting visit''s time it never saw';
exception when others then if sqlerrm not like 'time changed%' then raise; end if; end $$;
select pg_temp.ok(public.office_assign('60000000-0000-0000-0000-00000000021a', '00000000-0000-0000-0000-0000000001f4', null, pg_temp.slot(11, 10)) = 'assigned'
    and public.office_assign('60000000-0000-0000-0000-00000000021b', '00000000-0000-0000-0000-0000000001f5', null, (select starts_at from public.bookings where id = '60000000-0000-0000-0000-00000000021b')) = 'assigned',
  'a visit waiting for a technician gets one at the time the office saw, also within the last hour (0074)');
select pg_temp.act(null); reset role;
-- 0074 (review 6): the client's yes to another technician: the new technician opens the job from the note, the one
-- taken off hears it (and the proposal itself opens the client's order, so it also goes by email)
set session_replication_role = replica;
insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, price_estimate, address, starts_at) values
 ('60000000-0000-0000-0000-00000000021c', '00000000-0000-0000-0000-0000000001f0', '00000000-0000-0000-0000-0000000001f4', '10000000-0000-0000-0000-0000000000f3', 'faucet-replacement', 'confirmed', 'client', 350, '53 Main St, San Mateo, CA 94401', pg_temp.slot(12, 15));
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-0000000001f3');
select pg_temp.ok(public.office_assign('60000000-0000-0000-0000-00000000021c', '00000000-0000-0000-0000-0000000001f5', null, pg_temp.slot(12, 15)) = 'proposed',
  'the office proposes another technician for the client''s choice (0074)');
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
select public.answer_swap('60000000-0000-0000-0000-00000000021c', true, '00000000-0000-0000-0000-0000000001f5');
select pg_temp.act(null); reset role;
select pg_temp.ok((select pro_id = '00000000-0000-0000-0000-0000000001f5' and swap_proposed_pro is null from public.bookings where id = '60000000-0000-0000-0000-00000000021c')
    and exists (select 1 from public.notifications where user_id = '00000000-0000-0000-0000-0000000001f0' and link = '/orders/60000000-0000-0000-0000-00000000021c'
      and body like '% asks to change your technician to %. Your approval is needed.')
    and exists (select 1 from public.notifications where user_id = '00000000-0000-0000-0000-0000000001f5' and link = '/orders/60000000-0000-0000-0000-00000000021c'
      and body = 'A client accepted you for a job.')
    and exists (select 1 from public.notifications where user_id = '00000000-0000-0000-0000-0000000001f4' and link = '/pro'
      and body like '% gave your visit for ' || public.pacific_stamp(pg_temp.slot(12, 15)) || ' to another technician.'),
  'after the client''s yes the new technician opens the job and the one taken off hears it; the proposal opens the order (0074)');
-- 0074 (review 7): a suspended technician gets no job; a request that is closing gets no proposal and no yes to one
set session_replication_role = replica;
insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, price_estimate, address, starts_at, swap_proposed_pro) values
 ('60000000-0000-0000-0000-00000000021d', '00000000-0000-0000-0000-0000000001f0', '00000000-0000-0000-0000-0000000001f4', '10000000-0000-0000-0000-0000000000f3', 'faucet-replacement', 'confirmed', 'client', 350, '54 Main St, San Mateo, CA 94401', pg_temp.slot(13, 10), '00000000-0000-0000-0000-0000000001f5'),
 ('60000000-0000-0000-0000-00000000021e', '00000000-0000-0000-0000-0000000001f0', '00000000-0000-0000-0000-0000000001f4', '10000000-0000-0000-0000-0000000000f3', 'faucet-replacement', 'requested', 'client', 350, '55 Main St, San Mateo, CA 94401', date_trunc('minute', now()) + interval '40 minutes', '00000000-0000-0000-0000-0000000001f5'),
 ('60000000-0000-0000-0000-00000000021f', '00000000-0000-0000-0000-0000000001f0', null, '10000000-0000-0000-0000-0000000000f3', 'faucet-replacement', 'assigning', 'office', 350, '56 Main St, San Mateo, CA 94401', pg_temp.slot(13, 14), null);
set session_replication_role = origin;
update public.pros set status = 'suspended' where id = '00000000-0000-0000-0000-0000000001f5';
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
do $$ begin perform public.answer_swap('60000000-0000-0000-0000-00000000021d', true, '00000000-0000-0000-0000-0000000001f5');
  raise exception 'FAIL: the client took a technician suspended since the proposal';
exception when others then if sqlerrm not like 'technician unavailable%' then raise; end if; end $$;
select pg_temp.act('00000000-0000-0000-0000-0000000001f3');
do $$ begin perform public.office_assign('60000000-0000-0000-0000-00000000021f', '00000000-0000-0000-0000-0000000001f5', null, pg_temp.slot(13, 14));
  raise exception 'FAIL: the office gave a job to a suspended technician';
exception when others then if sqlerrm not like 'technician unavailable%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
update public.pros set status = 'verified' where id = '00000000-0000-0000-0000-0000000001f5';
select pg_temp.act('00000000-0000-0000-0000-0000000001f3');
do $$ begin perform public.office_assign('60000000-0000-0000-0000-00000000021e', '00000000-0000-0000-0000-0000000001f5', null, (select starts_at from public.bookings where id = '60000000-0000-0000-0000-00000000021e'));
  raise exception 'FAIL: the office proposed a technician for a request that is closing';
exception when others then if sqlerrm not like 'request closed%' then raise; end if; end $$;
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
do $$ begin perform public.answer_swap('60000000-0000-0000-0000-00000000021e', true, '00000000-0000-0000-0000-0000000001f5');
  raise exception 'FAIL: the client took another technician for a request that is closing';
exception when others then if sqlerrm not like 'request closed%' then raise; end if; end $$;
select public.answer_swap('60000000-0000-0000-0000-00000000021e', false, '00000000-0000-0000-0000-0000000001f5');
select pg_temp.act(null); reset role;
select pg_temp.ok((select pro_id = '00000000-0000-0000-0000-0000000001f4' and swap_proposed_pro = '00000000-0000-0000-0000-0000000001f5' from public.bookings where id = '60000000-0000-0000-0000-00000000021d')
    and (select pro_id is null and status = 'assigning' from public.bookings where id = '60000000-0000-0000-0000-00000000021f')
    and (select pro_id = '00000000-0000-0000-0000-0000000001f4' and swap_proposed_pro is null and status = 'requested' from public.bookings where id = '60000000-0000-0000-0000-00000000021e'),
  'a suspended technician gets no job; a closing request gets no proposal and no yes to one, a no still clears it (0074)');
-- 0074 (review 8): a suspended profile confirms no visit; an office page that is out of date changes nothing
set session_replication_role = replica;
insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, price_estimate, address, starts_at) values
 ('60000000-0000-0000-0000-000000000220', '00000000-0000-0000-0000-0000000001f0', '00000000-0000-0000-0000-0000000001f5', '10000000-0000-0000-0000-0000000000f3', 'faucet-replacement', 'requested', 'client', 350, '57 Main St, San Mateo, CA 94401', pg_temp.slot(14, 10)),
 ('60000000-0000-0000-0000-000000000221', '00000000-0000-0000-0000-0000000001f0', null, '10000000-0000-0000-0000-0000000000f3', 'faucet-replacement', 'assigning', 'office', 350, '58 Main St, San Mateo, CA 94401', pg_temp.slot(15, 10));
set session_replication_role = origin;
update public.pros set status = 'suspended' where id = '00000000-0000-0000-0000-0000000001f5';
select pg_temp.act('00000000-0000-0000-0000-0000000001f5');
do $$ begin perform public.set_booking_status('60000000-0000-0000-0000-000000000220', 'confirmed', pg_temp.slot(14, 10));
  raise exception 'FAIL: a suspended profile confirmed a visit';
exception when others then if sqlerrm not like 'technician unavailable%' then raise; end if; end $$;
select pg_temp.act('00000000-0000-0000-0000-0000000001f3');
do $$ begin perform public.set_booking_status('60000000-0000-0000-0000-000000000220', 'confirmed', pg_temp.slot(14, 10));
  raise exception 'FAIL: the office confirmed a visit for a suspended technician';
exception when others then if sqlerrm not like 'technician unavailable%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
update public.pros set status = 'verified' where id = '00000000-0000-0000-0000-0000000001f5';
-- two office pages showed the visit waiting for a technician at the client's time: the first assigns, the second is
-- out of date; then a new arrival time from one page, and a page that still shows the old time cannot keep "its" time
select pg_temp.act('00000000-0000-0000-0000-0000000001f3');
select public.office_assign('60000000-0000-0000-0000-000000000221', '00000000-0000-0000-0000-0000000001f4', null, pg_temp.slot(15, 10), '');
do $$ begin perform public.office_assign('60000000-0000-0000-0000-000000000221', '00000000-0000-0000-0000-0000000001f5', null, pg_temp.slot(15, 10), '');
  raise exception 'FAIL: a page from before the assignment replaced the technician';
exception when others then if sqlerrm not like 'technician changed%' then raise; end if; end $$;
select public.office_assign('60000000-0000-0000-0000-000000000221', '00000000-0000-0000-0000-0000000001f4', pg_temp.slot(15, 13), pg_temp.slot(15, 10), '00000000-0000-0000-0000-0000000001f4');
do $$ begin perform public.office_assign('60000000-0000-0000-0000-000000000221', '00000000-0000-0000-0000-0000000001f5', null, pg_temp.slot(15, 10), '00000000-0000-0000-0000-0000000001f4');
  raise exception 'FAIL: a page with the old time changed the technician at a time it never showed';
exception when others then if sqlerrm not like 'time changed%' then raise; end if; end $$;
select public.office_assign('60000000-0000-0000-0000-000000000221', '00000000-0000-0000-0000-0000000001f5', null, pg_temp.slot(15, 13), '00000000-0000-0000-0000-0000000001f4');
select pg_temp.act(null); reset role;
select pg_temp.ok((select status = 'requested' and pro_id = '00000000-0000-0000-0000-0000000001f5' from public.bookings where id = '60000000-0000-0000-0000-000000000220')
    and (select status = 'confirmed' and pro_id = '00000000-0000-0000-0000-0000000001f5' and starts_at = pg_temp.slot(15, 13) from public.bookings where id = '60000000-0000-0000-0000-000000000221'),
  'a suspended profile confirms no visit; a page that is out of date neither replaces the technician nor keeps a time it did not show (0074)');
-- 0074 (review 8): a technician leaves while a request of theirs is closing (21e: nobody confirmed it an hour before):
-- it closes now, as booking_upkeep would, instead of going back to the office; a later request goes back as before
set session_replication_role = replica;
insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, price_estimate, address, starts_at) values
 ('60000000-0000-0000-0000-000000000222', '00000000-0000-0000-0000-0000000001f0', '00000000-0000-0000-0000-0000000001f4', '10000000-0000-0000-0000-0000000000f3', 'faucet-replacement', 'requested', 'client', 350, '59 Main St, San Mateo, CA 94401', pg_temp.slot(16, 10));
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-0000000001f3');
select public.company_remove_member('10000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-0000000001f4');
select pg_temp.act(null); reset role;
select pg_temp.ok((select status = 'cancelled' and pro_id = '00000000-0000-0000-0000-0000000001f4' from public.bookings where id = '60000000-0000-0000-0000-00000000021e')
    and exists (select 1 from public.booking_events where booking_id = '60000000-0000-0000-0000-00000000021e' and type = 'expired')
    and exists (select 1 from public.notifications where user_id = '00000000-0000-0000-0000-0000000001f0' and link = '/orders/60000000-0000-0000-0000-00000000021e'
      and body like '% did not confirm the visit for % in time, so the request was closed. You can pick another time or another pro.')
    and (select status = 'assigning' and pro_id is null from public.bookings where id = '60000000-0000-0000-0000-000000000222'),
  'a technician who leaves closes their request nobody confirmed an hour before it; a later one goes back to the office (0074)');
set session_replication_role = replica;
insert into public.company_members (company_id, profile_id, role) values ('10000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-0000000001f4', 'technician') on conflict do nothing;
update public.pros set company_id = '10000000-0000-0000-0000-0000000000f3' where id = '00000000-0000-0000-0000-0000000001f4';
set session_replication_role = origin;
-- 0074 (review 9): a proposal keeps the client's time, so a page that shows an old time proposes nothing
set session_replication_role = replica;
insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, price_estimate, address, starts_at) values
 ('60000000-0000-0000-0000-000000000223', '00000000-0000-0000-0000-0000000001f0', '00000000-0000-0000-0000-0000000001f4', '10000000-0000-0000-0000-0000000000f3', 'faucet-replacement', 'confirmed', 'client', 350, '60 Main St, San Mateo, CA 94401', pg_temp.slot(17, 10));
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-0000000001f3');
do $$ begin perform public.office_assign('60000000-0000-0000-0000-000000000223', '00000000-0000-0000-0000-0000000001f5', null, pg_temp.slot(17, 9), '00000000-0000-0000-0000-0000000001f4');
  raise exception 'FAIL: a page with an old time proposed another technician';
exception when others then if sqlerrm not like 'time changed%' then raise; end if; end $$;
select pg_temp.ok(public.office_assign('60000000-0000-0000-0000-000000000223', '00000000-0000-0000-0000-0000000001f5', null, pg_temp.slot(17, 10), '00000000-0000-0000-0000-0000000001f4') = 'proposed',
  'a proposal from a page with the visit''s own time goes through, one from a page with an old time does not (0074)');
select pg_temp.act(null); reset role;
-- 0074 (review 10): a page that showed no time (a job from a quote waits for the client's time) changes nothing once
-- the client picked one: neither a proposal nor a change of technician keeps a time the office never saw; with no time
-- on either side a proposal still goes through
set session_replication_role = replica;
insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, price_estimate, address, starts_at) values
 ('60000000-0000-0000-0000-000000000224', '00000000-0000-0000-0000-0000000001f0', '00000000-0000-0000-0000-0000000001f4', '10000000-0000-0000-0000-0000000000f3', 'faucet-replacement', 'requested', 'client', 350, 'San Mateo, CA 94401', pg_temp.slot(18, 10)),
 ('60000000-0000-0000-0000-000000000225', '00000000-0000-0000-0000-0000000001f0', '00000000-0000-0000-0000-0000000001f4', '10000000-0000-0000-0000-0000000000f3', 'faucet-replacement', 'needs_time', 'client', 350, null, null),
 ('60000000-0000-0000-0000-000000000226', '00000000-0000-0000-0000-0000000001f0', '00000000-0000-0000-0000-0000000001f4', '10000000-0000-0000-0000-0000000000f3', 'faucet-replacement', 'confirmed', 'office', 350, '62 Main St, San Mateo, CA 94401', pg_temp.slot(18, 14));
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-0000000001f3');
do $$ begin perform public.office_assign('60000000-0000-0000-0000-000000000224', '00000000-0000-0000-0000-0000000001f5', null, null, '00000000-0000-0000-0000-0000000001f4');
  raise exception 'FAIL: a page that showed no time proposed another technician for the time the client picked since';
exception when others then if sqlerrm not like 'time changed%' then raise; end if; end $$;
do $$ begin perform public.office_assign('60000000-0000-0000-0000-000000000226', '00000000-0000-0000-0000-0000000001f5', null, null, '00000000-0000-0000-0000-0000000001f4');
  raise exception 'FAIL: a page that showed no time gave the visit to another technician at a time it never saw';
exception when others then if sqlerrm not like 'time changed%' then raise; end if; end $$;
select pg_temp.ok(public.office_assign('60000000-0000-0000-0000-000000000224', '00000000-0000-0000-0000-0000000001f5', null, pg_temp.slot(18, 10), '00000000-0000-0000-0000-0000000001f4') = 'proposed'
    and public.office_assign('60000000-0000-0000-0000-000000000225', '00000000-0000-0000-0000-0000000001f5', null, null, '00000000-0000-0000-0000-0000000001f4') = 'proposed'
    and public.office_assign('60000000-0000-0000-0000-000000000226', '00000000-0000-0000-0000-0000000001f5', null, pg_temp.slot(18, 14), '00000000-0000-0000-0000-0000000001f4') = 'reassigned',
  'a page that showed no time proposes or reassigns nothing once the client picked a time; with the time it showed, or no time on either side, it does (0074)');
select pg_temp.act(null); reset role;
-- 0070 (eighth review): a paid invoice stays paid
select pg_temp.act('00000000-0000-0000-0000-0000000001f2');
insert into public.invoices (booking_id, created_by, status, items) values ('60000000-0000-0000-0000-0000000001f8', auth.uid(), 'sent',
  '[{"kind":"labor","description":"Repipe","qty":1,"price":1500}]'::jsonb);
update public.invoices set status = 'paid' where booking_id = '60000000-0000-0000-0000-0000000001f8' and created_by = auth.uid();
do $$ begin update public.invoices set status = 'sent' where booking_id = '60000000-0000-0000-0000-0000000001f8' and created_by = auth.uid();
  raise exception 'FAIL: a paid invoice was sent again';
exception when others then if sqlerrm not like 'a paid invoice cannot be changed%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
select pg_temp.ok((select count(*) = 1 and bool_and(status = 'paid') from public.invoices where booking_id = '60000000-0000-0000-0000-0000000001f8'),
  'a paid invoice cannot be sent again (0070)');
-- 0067 (eighth review): a quote the client never accepted does not make the job a permit job
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, price_estimate, address, starts_at)
  values ('60000000-0000-0000-0000-000000000208', auth.uid(), '00000000-0000-0000-0000-0000000001f2', 'faucet-replacement', 'requested', 'client', 350, '48 Main St', pg_temp.slot(5, 12));
select pg_temp.act('00000000-0000-0000-0000-0000000001f2');
select public.send_quote('40000000-0000-0000-0000-0000000000f2', 'Heater by mistake', '[{"kind":"labor","label":"Install","amount":900}]'::jsonb, null, null, null, 'tank-water-heater-replacement', '60000000-0000-0000-0000-000000000208');
select public.send_quote('40000000-0000-0000-0000-0000000000f2', 'The faucet after all', '[{"kind":"labor","label":"Install","amount":350}]'::jsonb, null, null, null, 'faucet-replacement', '60000000-0000-0000-0000-000000000208');
select pg_temp.act('00000000-0000-0000-0000-0000000001f0');
select public.accept_quote((select id from public.quotes where title = 'The faucet after all'));
select pg_temp.act(null); reset role;
update public.pros set license_status = 'expired' where id = '00000000-0000-0000-0000-0000000001f2';
select pg_temp.act('00000000-0000-0000-0000-0000000001f2');
select public.set_booking_status('60000000-0000-0000-0000-000000000208', 'confirmed', pg_temp.slot(5, 12));
select pg_temp.act(null); reset role;
update public.pros set license_status = 'verified' where id = '00000000-0000-0000-0000-0000000001f2';
select pg_temp.ok((select status = 'confirmed' from public.bookings where id = '60000000-0000-0000-0000-000000000208')
    and (select status = 'replaced' from public.quotes where title = 'Heater by mistake'),
  'a heater quote replaced before the client accepted anything leaves a $350 faucet job a small job (0067)');
-- 0069 (eighth review): a quoted job given to a new technician before the client picked the time keeps no time
set session_replication_role = replica;
insert into public.bookings (id, client_id, company_id, service_id, status, chosen_by, price_estimate, address, quote_id) values
 ('60000000-0000-0000-0000-000000000209', '00000000-0000-0000-0000-0000000001f0', '10000000-0000-0000-0000-0000000000f3', 'faucet-replacement', 'assigning', 'office', 350, null,
  (select id from public.quotes where title = 'The faucet after all'));
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-0000000001f3');
select public.office_assign('60000000-0000-0000-0000-000000000209', '00000000-0000-0000-0000-0000000001f4', now() + interval '1 day');
select pg_temp.act(null); reset role;
select pg_temp.ok((select status = 'needs_time' and starts_at is null and pro_id = '00000000-0000-0000-0000-0000000001f4' from public.bookings where id = '60000000-0000-0000-0000-000000000209'),
  'a quoted job without the client''s time waits for the client: the office''s time is not kept (0069)');
-- 0071: a one-person business without a license shows its business name; a name cannot claim a license without one
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-0000000002b1','b1n@x','{}'), ('00000000-0000-0000-0000-0000000002b2','b2n@x','{}');
update public.profiles set role = 'pro' where id in ('00000000-0000-0000-0000-0000000002b1','00000000-0000-0000-0000-0000000002b2');
select pg_temp.act('00000000-0000-0000-0000-0000000002b1');
do $$ begin insert into public.pros (id, slug, display_name, trade, business_name) values (auth.uid(), 'solo-b1', 'Sam Solo', 'handyman', 'Bay Licensed Handyman');
  raise exception 'FAIL: claim at sign-up'; exception when others then if sqlerrm not like '%license claim%' then raise; end if; end $$;
do $$ begin insert into public.pros (id, slug, display_name, trade) values (auth.uid(), 'solo-b1', 'Sam the Contractor', 'handyman');
  raise exception 'FAIL: claim in the name'; exception when others then if sqlerrm not like '%license claim%' then raise; end if; end $$;
select pg_temp.ok(true, 'a new pro cannot say licensed or contractor in the business name or the name (0071)');
do $$ begin insert into public.pros (id, slug, display_name, trade, custom_trade) values (auth.uid(), 'solo-b1', 'Sam Solo', 'other', 'Licensed Roofing');
  raise exception 'FAIL: claim in the own trade'; exception when others then if sqlerrm not like '%license claim: trade%' then raise; end if; end $$;
do $$ begin insert into public.pros (id, slug, display_name, trade, custom_trade) values (auth.uid(), 'solo-b1', 'Sam Solo', 'other', U&'\A4E1\A4F2\A4DA Roofing');
  raise exception 'FAIL: look-alike letters in the own trade'; exception when others then if sqlerrm not like '%odd letters%' then raise; end if; end $$;
select pg_temp.ok(true, 'an own trade cannot say licensed or use letters that only look Latin (0071)');
insert into public.pros (id, slug, display_name, trade, business_name) values (auth.uid(), 'solo-b1', 'Sam Solo', 'handyman', 'Bay Handy Services');
select pg_temp.ok((select business_name = 'Bay Handy Services' from public.pros where id = auth.uid()), 'a pro without a license can work under a business name (0071)');
do $$ begin update public.pros set business_name = 'Bay Contracting' where id = auth.uid();
  raise exception 'FAIL: claim later'; exception when others then if sqlerrm not like '%license claim%' then raise; end if; end $$;
do $$ begin update public.pros set business_name = 'Lic 1045001 Handy' where id = auth.uid();
  raise exception 'FAIL: lic'; exception when others then if sqlerrm not like '%license claim%' then raise; end if; end $$;
do $$ begin update public.pros set display_name = 'Sam CSLB' where id = auth.uid();
  raise exception 'FAIL: cslb'; exception when others then if sqlerrm not like '%license claim%' then raise; end if; end $$;
update public.pros set business_name = 'Public Plumbing Fixers' where id = auth.uid();
select pg_temp.ok((select business_name = 'Public Plumbing Fixers' and display_name = 'Sam Solo' from public.pros where id = auth.uid()),
  'without a license a changed name cannot claim one ("lic", "contracting", "CSLB"), and "Public" is not a claim (0071)');
do $$ begin update public.pros set business_name = 'Сантехник Плюс' where id = auth.uid();
  raise exception 'FAIL: english'; exception when others then if sqlerrm not like '%english only%' then raise; end if; end $$;
do $$ begin update public.pros set business_name = 'Shit Handy' where id = auth.uid();
  raise exception 'FAIL: rude'; exception when others then if sqlerrm not like '%inappropriate words%' then raise; end if; end $$;
do $$ begin update public.pros set business_name = 'AB' where id = auth.uid();
  raise exception 'FAIL: short'; exception when check_violation then null; end $$;
select pg_temp.ok(true, 'a business name is English, polite and 3 to 60 letters (0071)');
-- a name saved before (or by the admin) does not block editing the rest of the profile
select pg_temp.act(null); reset role;
update public.pros set display_name = 'Sam Licensed' where id = '00000000-0000-0000-0000-0000000002b1';
select pg_temp.act('00000000-0000-0000-0000-0000000002b1');
update public.pros set display_name = 'Sam Licensed', bio = 'Small repairs, done by me alone.' where id = auth.uid();
select pg_temp.ok((select bio = 'Small repairs, done by me alone.' from public.pros where id = auth.uid()), 'an older name does not block editing the rest of the profile (0071)');
-- a pro whose license NovaFides checked may say so; once it expired, a new claim is refused again
select pg_temp.act('00000000-0000-0000-0000-0000000002b2');
insert into public.pros (id, slug, display_name, trade, license_no) values (auth.uid(), 'lee-b2', 'Lee Pro', 'plumbing', '1045002');
select pg_temp.act(null); reset role;
update public.pros set license_status = 'verified' where id = '00000000-0000-0000-0000-0000000002b2';
select pg_temp.act('00000000-0000-0000-0000-0000000002b2');
update public.pros set business_name = 'Lee Licensed Plumbing' where id = auth.uid();
select pg_temp.act(null); reset role;
update public.pros set license_status = 'expired' where id = '00000000-0000-0000-0000-0000000002b2';
select pg_temp.act('00000000-0000-0000-0000-0000000002b2');
do $$ begin update public.pros set business_name = 'Lee Bonded Plumbing' where id = auth.uid();
  raise exception 'FAIL: expired claim'; exception when others then if sqlerrm not like '%license claim%' then raise; end if; end $$;
select pg_temp.ok((select business_name = 'Lee Licensed Plumbing' from public.pros where id = auth.uid()),
  'a checked license allows "Licensed" in the business name; after it expired a new claim is refused (0071)');
select pg_temp.act(null); reset role;
update public.pros set license_status = 'verified' where id = '00000000-0000-0000-0000-0000000002b2';
select pg_temp.act('00000000-0000-0000-0000-0000000002b2');
do $$ begin update public.pros set display_name = 'Lee Licensed' where id = auth.uid();
  raise exception 'FAIL: name claim with license'; exception when others then if sqlerrm not like '%license claim: name%' then raise; end if; end $$;
select pg_temp.ok((select display_name = 'Lee Pro' from public.pros where id = auth.uid()),
  'a person''s name never says "licensed", even with a checked license (the license is its own badge) (0071)');
-- look-alike tricks: digits after "lic", hidden characters, accents, wide letters, digit swaps; a name over 60 letters
select pg_temp.act('00000000-0000-0000-0000-0000000002b1');
do $$ declare t text; begin
  foreach t in array array['Bay Lic1045001', 'Bay Lic_1045001', U&'Bay Licen\200Bsed', U&'Lic\00E9nsed Handy',
                           U&'\FF2C\FF49\FF43\FF45\FF4E\FF53\FF45\FF44 Handy', 'L1censed Handy', 'B0nded Handy', 'Bay C0ntracting'] loop
    begin update public.pros set business_name = t where id = auth.uid();
      raise exception 'FAIL: trick % passed', t;
    -- a hidden character is refused already as an odd letter in a name
    exception when others then if sqlerrm not like '%license claim: business%' and sqlerrm not like '%odd letters%' then raise; end if; end;
  end loop;
  begin update public.pros set business_name = repeat('a', 61) where id = auth.uid();
    raise exception 'FAIL: 61 letters'; exception when check_violation then null; end;
end $$;
update public.pros set business_name = repeat('a', 60) where id = auth.uid();
update public.pros set business_name = 'Slick Fixes by Alicia' where id = auth.uid();
select pg_temp.ok((select business_name = 'Slick Fixes by Alicia' from public.pros where id = auth.uid()),
  'look-alike claims are refused (Lic1045001, hidden characters, accents, wide letters, L1censed, B0nded); 60 letters fit, 61 do not; "Slick", "Alicia" pass (0071)');
select pg_temp.act(null); reset role;

-- 0071: a company needs a CSLB number from the start; technicians join only once NovaFides has checked it
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000002b3','b3n@x','{}');
select pg_temp.act('00000000-0000-0000-0000-0000000002b3');
do $$ begin insert into public.companies (slug, name, trade, status, owner_id) values ('team-b3', 'Bay Team Repairs', 'handyman', 'pending', auth.uid());
  raise exception 'FAIL: company without license'; exception when others then if sqlerrm not like '%company license required%' then raise; end if; end $$;
do $$ begin insert into public.companies (slug, name, trade, status, owner_id, license_no) values ('team-b3', 'Bay Team Repairs', 'handyman', 'pending', auth.uid(), '12-34');
  raise exception 'FAIL: odd license'; exception when others then if sqlerrm not like '%company license required%' then raise; end if; end $$;
do $$ declare n text; begin
  foreach n in array array['1234', '123456789'] loop
    begin insert into public.companies (slug, name, trade, status, owner_id, license_no) values ('team-b3', 'Bay Team Repairs', 'handyman', 'pending', auth.uid(), n);
      raise exception 'FAIL: company license % passed', n;
    exception when others then if sqlerrm not like '%company license required%' then raise; end if; end;
  end loop;
  -- 5 and 8 digits are taken (then undone)
  begin
    insert into public.companies (slug, name, trade, status, owner_id, license_no) values ('team-b3-5', 'Bay Team Five', 'handyman', 'pending', auth.uid(), '12345');
    insert into public.companies (slug, name, trade, status, owner_id, license_no) values ('team-b3-8', 'Bay Team Eight', 'handyman', 'pending', auth.uid(), '12345678');
    raise exception 'undo';
  exception when others then if sqlerrm <> 'undo' then raise; end if; end;
end $$;
select pg_temp.ok(not exists (select 1 from public.companies where slug like 'team-b3%'), 'a company license has 5 to 8 digits: 4 and 9 are refused, 5 and 8 are taken (0071)');
insert into public.companies (slug, name, trade, status, owner_id, license_no) values ('team-b3', 'Bay Team Repairs', 'handyman', 'pending', auth.uid(), '1045003');
insert into public.company_members (company_id, profile_id, role) select id, auth.uid(), 'owner' from public.companies where slug = 'team-b3';
do $$ begin update public.companies set license_no = null where slug = 'team-b3';
  raise exception 'FAIL: license dropped'; exception when others then if sqlerrm not like '%company license required%' then raise; end if; end $$;
select pg_temp.ok((select license_no = '1045003' from public.companies where slug = 'team-b3'),
  'a company is made with a CSLB number of 5 to 8 digits and cannot drop it, also through the API (0071)');
do $$ begin insert into public.company_invites (company_id, role) select id, 'technician' from public.companies where slug = 'team-b3';
  raise exception 'FAIL: technician link before the check'; exception when others then if sqlerrm not like '%row-level security%' then raise; end if; end $$;
insert into public.company_invites (company_id, role, email) select id, 'manager', 'm-b3@example.com' from public.companies where slug = 'team-b3';
select pg_temp.ok((select count(*) = 1 from public.company_invites i join public.companies c on c.id = i.company_id where c.slug = 'team-b3' and i.role = 'manager'),
  'before the license is checked there are no technician links; an office manager may be invited (0071)');
select pg_temp.act(null); reset role;
update public.companies set status = 'verified' where slug = 'team-b3';
select pg_temp.act('00000000-0000-0000-0000-0000000002b3');
insert into public.company_invites (company_id, role, code) select id, 'technician', 'b3-tech-code' from public.companies where slug = 'team-b3';
select pg_temp.act('00000000-0000-0000-0000-0000000002b1');
select pg_temp.ok((public.invite_status('b3-tech-code')->>'state') = 'valid', 'once the license is checked the office makes technician links (0071)');
select pg_temp.act(null); reset role;
update public.companies set status = 'pending' where slug = 'team-b3';
select pg_temp.act('00000000-0000-0000-0000-0000000002b1');
do $$ begin perform public.accept_invite('b3-tech-code');
  raise exception 'FAIL: joined an unchecked company'; exception when others then if sqlerrm not like '%invite unchecked%' then raise; end if; end $$;
select pg_temp.ok((public.invite_status('b3-tech-code')->>'state') = 'unchecked' and (select company_id from public.pros where id = auth.uid()) is null
  and not exists (select 1 from public.company_members m join public.companies c on c.id = m.company_id where c.slug = 'team-b3' and m.profile_id = auth.uid()),
  'a link made earlier cannot be used while the company is not checked: "unchecked", nobody joins (0071)');
select pg_temp.act(null); reset role;
-- 0071: the rest of the profile text and the short address; letters that only look Latin; spelled-out claims
select pg_temp.act('00000000-0000-0000-0000-0000000002b1');
do $$ declare t text; begin
  foreach t in array array['bio', 'experience', 'skills', 'area'] loop
    begin
      execute format('update public.pros set %I = %s where id = auth.uid()', t,
        case t when 'skills' then quote_literal('{Repipes,"CSLB licensed"}') else quote_literal('Licensed and bonded, 20 years') end);
      raise exception 'FAIL: claim in % passed', t;
    exception when others then if sqlerrm not like '%license claim: text%' then raise; end if; end;
  end loop;
  begin update public.pros set bio = U&'Lice\+0E0100nsed and insured' where id = auth.uid();
    raise exception 'FAIL: hidden selector in the bio'; exception when others then if sqlerrm not like '%license claim: text%' then raise; end if; end;
  foreach t in array array['L1c1045001 Handy', U&'L\0131CENSED Handy', 'C.S.L.B. #1045001', 'L.I.C. #1045001', 'Sam C S L B',
                           'CALic#1045001', 'calic1045001 Handy', 'Licen-sed Plumbing', 'Contract-or Services', 'Bond-ed Repairs'] loop
    begin update public.pros set business_name = t where id = auth.uid();
      raise exception 'FAIL: trick % passed', t;
    exception when others then if sqlerrm not like '%license claim: business%' then raise; end if; end;
  end loop;
  foreach t in array array[U&'\A4E1\A4F2\A4DAENSED Handy', U&'Sam \+01F527 Fixes', U&'Sam\200BFixes'] loop
    begin update public.pros set business_name = t where id = auth.uid();
      raise exception 'FAIL: look-alike or hidden letters % passed', t;
    exception when others then if sqlerrm not like '%odd letters%' then raise; end if; end;
  end loop;
  begin update public.pros set display_name = U&'\13DE\0069\0063 Sam' where id = auth.uid();
    raise exception 'FAIL: a look-alike letter in the name passed'; exception when others then if sqlerrm not like '%odd letters%' then raise; end if; end;
  begin perform public.set_handle('licensed-sam');
    raise exception 'FAIL: handle'; exception when others then if sqlerrm not like '%license claim: handle%' then raise; end if; end;
end $$;
do $$ declare t text; begin
  foreach t in array array[U&'\A731ink repairs', U&'Drain \1D04leaning', U&'\0261as lines'] loop
    begin update public.pros set bio = t where id = auth.uid();
      raise exception 'FAIL: look-alike text % passed', t;
    exception when others then if sqlerrm not like '%look-alike letters%' then raise; end if; end;
  end loop;
  begin update public.pros set skills = array['Repipes', U&'\A731ewer lines'] where id = auth.uid();
    raise exception 'FAIL: a look-alike skill passed'; exception when others then if sqlerrm not like '%look-alike letters%' then raise; end if; end;
end $$;
-- honest text: not licensed, worked for a contractor, contractor-grade parts; emoji; a name with an initial or an ʻokina
update public.pros set bio = 'I worked for a licensed contractor for 8 years. I am not licensed.',
  experience = U&'Not licensed or bonded; contractor-grade fixtures. Small jobs only \+01F527', skills = array['Repipes', 'Leak detection'],
  display_name = 'Li C. Wang' where id = auth.uid();
update public.pros set display_name = U&'Keali\02BBi Kahale' where id = auth.uid();
select pg_temp.ok((select bio like 'I worked for a licensed contractor%' and experience like 'Not licensed or bonded%' and display_name = U&'Keali\02BBi Kahale'
  from public.pros where id = auth.uid()),
  'honest text passes: "I worked for a licensed contractor… I am not licensed", "Not licensed or bonded; contractor-grade"; names "Li C. Wang" and "Kealiʻi" pass; letters that only look Latin are refused in the text (0071)');
update public.pros set bio = 'Not a contract job: small repairs, done by me alone.', area = 'Redwood City', business_name = U&'S\00F8ren & \0141ukasz Repairs' where id = auth.uid();
select public.set_handle('sam-fixes');
select pg_temp.ok((select bio like 'Not a contract job%' and business_name = U&'S\00F8ren & \0141ukasz Repairs' and slug = 'sam-fixes' from public.pros where id = auth.uid()),
  'without a license the trade, description, experience, skills, area and short address cannot claim one, also spelled L1c, LıCENSED, C.S.L.B., L.I.C. or with a hidden selector; look-alike letters, emoji and invisible characters are refused in names; accents, "contract" alone and a plain address pass (0071)');
-- a checked license allows the words in the profile text; after it expired, only a new claim is refused
select pg_temp.act('00000000-0000-0000-0000-0000000002b2');
update public.pros set bio = 'Licensed and bonded plumber.' where id = auth.uid();
select pg_temp.act(null); reset role;
update public.pros set license_status = 'expired' where id = '00000000-0000-0000-0000-0000000002b2';
select pg_temp.act('00000000-0000-0000-0000-0000000002b2');
update public.pros set bio = 'Licensed and bonded plumber.', area = 'San Mateo' where id = auth.uid();
do $$ begin update public.pros set experience = 'CSLB licensed since 2010' where id = auth.uid();
  raise exception 'FAIL: new claim after expiry'; exception when others then if sqlerrm not like '%license claim: text%' then raise; end if; end $$;
select pg_temp.ok((select bio = 'Licensed and bonded plumber.' and area = 'San Mateo' from public.pros where id = auth.uid()),
  'with a checked license the description may say "licensed"; after it expired the older text does not block edits, a new claim is refused (0071)');
select pg_temp.act(null); reset role;
update public.pros set license_status = 'verified' where id = '00000000-0000-0000-0000-0000000002b2';
select pg_temp.act('00000000-0000-0000-0000-0000000002b2');
update public.pros set skills = array['Licensed repipes', 'Water heaters'] where id = auth.uid();
select pg_temp.act(null); reset role;
update public.pros set license_status = 'expired' where id = '00000000-0000-0000-0000-0000000002b2';
select pg_temp.act('00000000-0000-0000-0000-0000000002b2');
update public.pros set skills = array['Licensed repipes', 'Water heaters', 'Leak detection'] where id = auth.uid();
do $$ begin update public.pros set skills = array['Licensed repipes', 'Water heaters', 'Bonded drains'] where id = auth.uid();
  raise exception 'FAIL: new claim skill after expiry'; exception when others then if sqlerrm not like '%license claim: text%' then raise; end if; end $$;
select pg_temp.ok((select skills = array['Licensed repipes', 'Water heaters', 'Leak detection'] from public.pros where id = auth.uid()),
  'after the license expired an older skill that says "licensed" stays when a new skill is added; a new skill that claims one is refused (0071)');
select pg_temp.act(null); reset role;
-- Codex review 13: an empty (NULL) entry among the old skills does not let a new claim or look-alike skill through
update public.pros set skills = array['Repipes', null] where id = '00000000-0000-0000-0000-0000000002b1';
select pg_temp.act('00000000-0000-0000-0000-0000000002b1');
do $$ begin update public.pros set skills = array['Repipes', null, 'Licensed repipes'] where id = auth.uid();
  raise exception 'FAIL: a claim skill passed next to an old NULL'; exception when others then if sqlerrm not like '%license claim: text%' then raise; end if; end $$;
do $$ begin update public.pros set skills = array['Repipes', null, U&'\A731ewer lines'] where id = auth.uid();
  raise exception 'FAIL: a look-alike skill passed next to an old NULL'; exception when others then if sqlerrm not like '%look-alike letters%' then raise; end if; end $$;
update public.pros set skills = array['Repipes', 'Leak detection'] where id = auth.uid();
select pg_temp.ok((select skills = array['Repipes', 'Leak detection'] from public.pros where id = auth.uid()),
  'an empty entry among the old skills does not let a new claim or look-alike skill through (0071)');
-- signs or dashes inside a whole word, more ways to give a license number, a negation that does not cover a later claim
do $$ declare t text; begin
  foreach t in array array['Bay-Licen-sed-Plumbing', 'Bay Li-c#1045001', U&'Bay Licen\2013sed Plumbing', U&'Bay Bond\2014ed Repairs'] loop
    begin update public.pros set business_name = t where id = auth.uid();
      raise exception 'FAIL: trick % passed', t;
    exception when others then if sqlerrm not like '%license claim: business%' then raise; end if; end;
  end loop;
  foreach t in array array['sam-bond-ed', 'sam-licen-sed', 'bay-contract-or'] loop
    begin perform public.set_handle(t);
      raise exception 'FAIL: handle % passed', t;
    exception when others then if sqlerrm not like '%license claim: handle%' then raise; end if; end;
  end loop;
  foreach t in array array['My license is #1045001.', 'CA License ID: 1045001', U&'\+01F527 General Contractor', 'Licen-sed/Insured',
                           'No license, bonded and insured', 'Not a contractor, licensed plumber', 'Your trusted local contractor.'] loop
    begin update public.pros set bio = t where id = auth.uid();
      raise exception 'FAIL: claim % passed', t;
    exception when others then if sqlerrm not like '%license claim: text%' then raise; end if; end;
  end loop;
end $$;
update public.pros set business_name = 'Bonde-Dahl Repairs', bio = 'I coordinate with your contractor. Not licensed, bonded, or insured.',
  experience = 'I worked under a licensed master plumber and for a licensed and bonded contractor. I am not a licensed or bonded contractor.',
  area = 'Fresno' where id = auth.uid();
select pg_temp.ok((select business_name = 'Bonde-Dahl Repairs' and bio like 'I coordinate with your contractor%' and experience like 'I worked under a licensed master plumber%'
  from public.pros where id = auth.uid()),
  'signs or dashes inside a word (Licen–sed, sam-bond-ed, Li-c#), "my license is #…", "License ID", a claim after a comma are refused; "coordinate with your contractor", "worked under a licensed master plumber", "not a licensed or bonded contractor" and the surname Bonde-Dahl pass (0071)');
select pg_temp.act(null); reset role;
-- a client's shared list shows the area as the pro page does: a claim only with a checked license
update public.pros set area = 'Licensed and bonded in San Mateo', license_status = 'expired' where id = '00000000-0000-0000-0000-0000000002b2';
insert into public.pro_saves (user_id, pro_id) values ('00000000-0000-0000-0000-0000000002b3', '00000000-0000-0000-0000-0000000002b2') on conflict (user_id, pro_id) do update set status = 'saved';
insert into public.pro_lists (user_id, token) values ('00000000-0000-0000-0000-0000000002b3', 'b3-list-token-0071') on conflict (user_id) do update set token = excluded.token;
select pg_temp.act(null);
select pg_temp.ok((select x->>'area' is null from jsonb_array_elements(public.shared_pros('b3-list-token-0071')->'pros') x where x->>'slug' = (select slug from public.pros where id = '00000000-0000-0000-0000-0000000002b2')),
  'a shared list hides an area that claims a license when the license is not checked (0071)');
reset role;
update public.pros set license_status = 'verified' where id = '00000000-0000-0000-0000-0000000002b2';
select pg_temp.act(null);
select pg_temp.ok((select x->>'area' = 'Licensed and bonded in San Mateo' from jsonb_array_elements(public.shared_pros('b3-list-token-0071')->'pros') x where x->>'slug' = (select slug from public.pros where id = '00000000-0000-0000-0000-0000000002b2')),
  'with a checked license the shared list shows that area (0071)');
reset role;
update public.pros set area = 'San Mateo' where id = '00000000-0000-0000-0000-0000000002b2';
delete from public.pro_lists where user_id = '00000000-0000-0000-0000-0000000002b3';
select pg_temp.act(null); reset role;

-- Codex review 14: a word joined to the next one, "License No.", a call to "work with a licensed...", a lone line
-- break before a title; honest phrases about other people's licenses pass
select pg_temp.act('00000000-0000-0000-0000-0000000002b1');
do $$ declare t text; begin
  foreach t in array array['Licen-sedPlumbing', 'Bay C...S...L...B #1045001', 'Contract-orPros'] loop
    begin update public.pros set business_name = t where id = auth.uid();
      raise exception 'FAIL: trick % passed', t;
    exception when others then if sqlerrm not like '%license claim: business%' then raise; end if; end;
  end loop;
  foreach t in array array['My license No. is 1045001.', 'My license No is #1045001.', 'License No. available on request.', 'Work with a licensed and insured plumber. Call me today!',
                           'Save money and work with a licensed plumber!', E'I fix sinks and doors\rGeneral Contractor',
                           U&'San Jose \2013 General Contractor'] loop
    begin update public.pros set bio = t where id = auth.uid();
      raise exception 'FAIL: claim % passed', t;
    exception when others then if sqlerrm not like '%license claim: text%' then raise; end if; end;
  end loop;
end $$;
update public.pros set business_name = 'Bond-Edwards Repairs', bio = 'I am not a licensed contractor, bonded or insured. I work with licensed HVAC technicians.',
  experience = 'I work with a licensed plumber & a licensed electrician. Contractor referrals available on request.', area = 'Sunnyvale' where id = auth.uid();
select pg_temp.ok((select business_name = 'Bond-Edwards Repairs' and bio like 'I am not a licensed contractor, bonded or insured.%' and experience like 'I work with a licensed plumber &%'
  from public.pros where id = auth.uid()),
  'Licen-sedPlumbing, C...S...L...B, "License No. is", "Work with a licensed plumber. Call me", a lone line break before "General Contractor" are refused; "not a licensed contractor, bonded or insured", "licensed HVAC technicians", "a licensed plumber & a licensed electrician", "contractor referrals" and Bond-Edwards pass (0071)');
-- languages list only languages, for everyone; an older entry stays, a new one is checked
do $$ declare t text[]; begin
  foreach t slice 1 in array array[array['English', 'Licensed and bonded plumber'], array['English', U&'\A731panish']] loop
    begin update public.pros set languages = t where id = auth.uid();
      raise exception 'FAIL: languages % passed', t;
    exception when others then if sqlerrm not like '%license claim: languages%' then raise; end if; end;
  end loop;
end $$;
update public.pros set languages = array['English', 'Spanish'] where id = auth.uid();
select pg_temp.act(null); reset role;
update public.pros set languages = array['Licensed'] where id = '00000000-0000-0000-0000-0000000002b1';
select pg_temp.act('00000000-0000-0000-0000-0000000002b1');
update public.pros set languages = array['Licensed', 'English'] where id = auth.uid();
do $$ begin update public.pros set languages = array['Licensed', 'English', 'Bonded'] where id = auth.uid();
  raise exception 'FAIL: a new claim language passed'; exception when others then if sqlerrm not like '%license claim: languages%' then raise; end if; end $$;
select pg_temp.act('00000000-0000-0000-0000-0000000002b2');
do $$ begin update public.pros set languages = array['English', 'CSLB 1045001'] where id = auth.uid();
  raise exception 'FAIL: a licensed pro put a license in languages'; exception when others then if sqlerrm not like '%license claim: languages%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
select pg_temp.ok((select languages = array['Licensed', 'English'] from public.pros where id = '00000000-0000-0000-0000-0000000002b1'),
  'languages: a license word or look-alike letters are refused for everyone (also with a checked license); an older entry stays while a new one is added (0071)');
-- lists are flat: a list inside a list is refused for everyone (it would break the pages that show them)
select pg_temp.act('00000000-0000-0000-0000-0000000002b1');
do $$ begin update public.pros set skills = '{{Repipes,Leak detection}}'::text[] where id = auth.uid();
  raise exception 'FAIL: nested skills passed'; exception when others then if sqlerrm not like '%pros_lists_flat%' then raise; end if; end $$;
do $$ begin update public.pros set tiers = '{{standard}}'::text[] where id = auth.uid();
  raise exception 'FAIL: nested tiers passed'; exception when others then if sqlerrm not like '%pros_lists_flat%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
do $$ begin update public.pros set languages = '{{English,Spanish}}'::text[] where id = '00000000-0000-0000-0000-0000000002b1';
  raise exception 'FAIL: nested languages passed'; exception when others then if sqlerrm not like '%pros_lists_flat%' then raise; end if; end $$;
-- a new profile cannot bring one either
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000002b5','b5n@x','{}');
update public.profiles set role = 'pro' where id = '00000000-0000-0000-0000-0000000002b5';
select pg_temp.act('00000000-0000-0000-0000-0000000002b5');
do $$ begin insert into public.pros (id, slug, display_name, trade, tiers) values (auth.uid(), 'pat-b5', 'Pat Five', 'handyman', '{{standard}}'::text[]);
  raise exception 'FAIL: nested tiers at sign-up'; exception when others then if sqlerrm not like '%pros_lists_flat%' then raise; end if; end $$;
do $$ begin insert into public.pros (id, slug, display_name, trade, skills) values (auth.uid(), 'pat-b5', 'Pat Five', 'handyman', '{{Repipes,Leak detection}}'::text[]);
  raise exception 'FAIL: nested skills at sign-up'; exception when others then if sqlerrm not like '%pros_lists_flat%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
select pg_temp.ok((select array_ndims(skills) = 1 and array_ndims(languages) = 1 and array_ndims(tiers) = 1 from public.pros where id = '00000000-0000-0000-0000-0000000002b1')
  and not exists (select 1 from public.pros where id = '00000000-0000-0000-0000-0000000002b5'),
  'skills, languages and tiers stay flat lists, also through the API and in a new profile (0071)');
update public.pros set languages = array['English'], business_name = null where id = '00000000-0000-0000-0000-0000000002b1';
-- Codex review 15: the short address is printed on cards and QR codes. It changes only through set_handle (which keeps
-- the old one working); a direct write through the API cannot use odd letters or take another pro's old address.
select pg_temp.act('00000000-0000-0000-0000-0000000002b5');
do $$ declare t text; begin
  foreach t in array array['Pat Five', 'pat--b5', '-pat-b5', U&'p\0430t-b5', repeat('a', 81)] loop
    begin insert into public.pros (id, slug, display_name, trade) values (auth.uid(), t, 'Pat Five', 'handyman');
      raise exception 'FAIL: a new address % passed', t;
    exception when others then if sqlerrm not like 'handle: letters, digits or dashes%' then raise; end if; end;
  end loop;
end $$;
do $$ begin insert into public.pros (id, slug, display_name, trade) values (auth.uid(), 'solo-b1', 'Pat Five', 'handyman');
  raise exception 'FAIL: a new profile took another pro''s old address'; exception when unique_violation then if sqlerrm not like '%pros_slug_key%' then raise; end if; end $$;
select pg_temp.act('00000000-0000-0000-0000-0000000002b2');
select public.set_handle('lee-fixes-b2');
select pg_temp.ok((select slug = 'lee-fixes-b2' from public.pros where id = auth.uid()) and (select pro_id from public.pro_handles where handle = 'lee-b2') = auth.uid(),
  'set_handle still changes the short address and keeps the old one for the printed cards (0071)');
select pg_temp.act('00000000-0000-0000-0000-0000000002b1');
do $$ begin update public.pros set slug = 'sam-fixes-two' where id = auth.uid();
  raise exception 'FAIL: a pro changed the address past set_handle'; exception when others then if sqlerrm not like 'handle: change it with set_handle%' then raise; end if; end $$;
do $$ begin update public.pros set slug = 'lee-b2' where id = auth.uid();
  raise exception 'FAIL: a pro took another pro''s old address'; exception when unique_violation then null; end $$;
do $$ begin update public.pros set slug = U&'s\0430m-fixes' where id = auth.uid();
  raise exception 'FAIL: a look-alike address passed'; exception when others then if sqlerrm not like 'handle: letters, digits or dashes%' then raise; end if; end $$;
select pg_temp.act('00000000-0000-0000-0000-0000000000ad');
do $$ begin update public.pros set slug = 'lee-b2' where id = '00000000-0000-0000-0000-0000000002b1';
  raise exception 'FAIL: the admin gave a pro another pro''s old address'; exception when unique_violation then null; end $$;
update public.pros set slug = 'sam-fixes-b1' where id = '00000000-0000-0000-0000-0000000002b1';
select pg_temp.act(null); reset role;
select pg_temp.ok((select slug = 'sam-fixes-b1' from public.pros where id = '00000000-0000-0000-0000-0000000002b1')
  and (select slug = 'lee-fixes-b2' from public.pros where id = '00000000-0000-0000-0000-0000000002b2')
  and not exists (select 1 from public.pros where id = '00000000-0000-0000-0000-0000000002b5'),
  'a pro changes the short address only with set_handle; a direct write or a new profile cannot use odd letters, spaces or another pro''s old address; the admin may change it, but not to another pro''s old address (0071)');
-- Codex review 17: the address the admin moved a pro away from keeps leading to that pro (printed cards), like after
-- set_handle, so another pro cannot take it
select pg_temp.act('00000000-0000-0000-0000-0000000002b2');
do $$ begin perform public.set_handle('sam-fixes');
  raise exception 'FAIL: another pro took the address the admin had just moved a pro away from'; exception when others then if sqlerrm not like 'handle: this address is taken%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
select pg_temp.ok((select pro_id from public.pro_handles where handle = 'sam-fixes') = '00000000-0000-0000-0000-0000000002b1'
  and (select slug = 'lee-fixes-b2' from public.pros where id = '00000000-0000-0000-0000-0000000002b2'),
  'an address the admin moves a pro away from keeps leading to that pro, and another pro cannot take it (0071)');
update public.pros set slug = 'sam-fixes' where id = '00000000-0000-0000-0000-0000000002b1';
select pg_temp.ok(not exists (select 1 from public.pro_handles where handle = 'sam-fixes')
  and (select pro_id from public.pro_handles where handle = 'sam-fixes-b1') = '00000000-0000-0000-0000-0000000002b1',
  'moved back by the admin: the address is the pro''s own again (not an old one), and the one left keeps working (0071)');
-- Codex review 18: one letter or a word the site uses itself (search, help...) does not open the pro's page, so the admin
-- cannot set it and a new profile gets another ending (refused like a taken address: the site tries again)
do $$ begin update public.pros set slug = 's' where id = '00000000-0000-0000-0000-0000000002b1';
  raise exception 'FAIL: the admin gave a pro a one-letter address'; exception when unique_violation then null; end $$;
do $$ begin update public.pros set slug = 'search' where id = '00000000-0000-0000-0000-0000000002b1';
  raise exception 'FAIL: the admin gave a pro a reserved address'; exception when unique_violation then null; end $$;
select pg_temp.act('00000000-0000-0000-0000-0000000002b5');
do $$ begin insert into public.pros (id, slug, display_name, trade) values (auth.uid(), 'help', 'Help Five', 'handyman');
  raise exception 'FAIL: a new profile took a reserved address'; exception when unique_violation then null; end $$;
do $$ begin insert into public.pros (id, slug, display_name, trade) values (auth.uid(), 'h', 'H Five', 'handyman');
  raise exception 'FAIL: a new profile took a one-letter address'; exception when unique_violation then null; end $$;
select pg_temp.act(null); reset role;
select pg_temp.ok((select slug = 'sam-fixes' from public.pros where id = '00000000-0000-0000-0000-0000000002b1')
  and not exists (select 1 from public.pros where id = '00000000-0000-0000-0000-0000000002b5'),
  'a one-letter or reserved short address is refused for the admin and for a new profile (0071)');
-- Codex review 15: a call to the reader ("Want to work with…?", "You can work with…"), a license class, holding a license;
-- rule sentences about licenses ("Jobs over $1,000 need a licensed contractor") and "&" in a list pass
select pg_temp.act('00000000-0000-0000-0000-0000000002b1');
do $$ declare t text; begin
  foreach t in array array['Want to work with a licensed and insured plumber? Call me today!', 'You can work with a licensed plumber like me.',
                           'I hold a valid plumbing license.', U&'I\02BCve held a C-36 license.', 'Plumbing C-36 #1045001', 'License C36 holder',
                           'If it needs a licensed plumber, call me.', 'Every job needs a licensed plumber like me.', 'I promise you will work with a licensed plumber.',
                           'Does it need a licensed plumber? I am one.', 'Bigger jobs need a licensed contractor, so hire me.',
                           'If a job needs a licensed plumber, that is me.', 'A licensed plumber is required for that, so hire me.',
                           'I work with licensed plumbers, like me.', 'Holding a valid C-36 license since 2015.'] loop
    begin update public.pros set bio = t where id = auth.uid();
      raise exception 'FAIL: claim % passed', t;
    exception when others then if sqlerrm not like '%license claim: text%' then raise; end if; end;
  end loop;
end $$;
update public.pros set bio = 'Jobs over $1,000 need a licensed contractor. For bigger jobs, a contractor is required. I have a driver''s license and a truck.',
  experience = 'I fix leaks & work with licensed plumbers. Electrical work needs a C-10 license. I refer anything over $1,000 to a licensed contractor.'
  where id = auth.uid();
update public.pros set area = 'Jobs over $1,000 need a licensed contractor! Call me for small repairs.',
  bio = 'Happy to work with licensed electricians on bigger jobs. I have never held a CSLB license. Not a C-36 licensed contractor.',
  experience = 'I send jobs over $1,000 to a licensed contractor. A licensed plumber is required for gas lines.'
  where id = auth.uid();
-- the address stays as it is when a form sends it unchanged
update public.pros set slug = 'sam-fixes', display_name = 'Sam Solo' where id = auth.uid();
select pg_temp.act(null); reset role;
select pg_temp.ok((select area like 'Jobs over $1,000 need a licensed contractor! Call me%' and bio like 'Happy to work with licensed electricians%'
  from public.pros where id = '00000000-0000-0000-0000-0000000002b1'),
  '"Happy to work with licensed electricians", "I have never held a CSLB license", "Not a C-36 licensed contractor", "I send jobs over $1,000 to a licensed contractor", "A licensed plumber is required for gas lines", a "!" before "Call me" in the next sentence and an unchanged short address pass (0071)');
select pg_temp.act('00000000-0000-0000-0000-0000000002b1');
update public.pros set bio = 'Jobs over $1,000 need a licensed contractor. For bigger jobs, a contractor is required. I have a driver''s license and a truck.',
  experience = 'I fix leaks & work with licensed plumbers. Electrical work needs a C-10 license. I refer anything over $1,000 to a licensed contractor.'
  where id = auth.uid();
select pg_temp.act(null); reset role;
select pg_temp.ok((select bio like 'Jobs over $1,000 need a licensed contractor.%' and experience like 'I fix leaks & work with licensed plumbers.%'
  from public.pros where id = '00000000-0000-0000-0000-0000000002b1'),
  '"Want to work with a licensed plumber? Call me", "You can work with…", "I promise you will work with…", "I work with licensed plumbers, like me", "I hold a valid plumbing license", "Holding a valid C-36 license", "I''ve held a C-36 license", "C-36 #1045001", "License C36", "If it needs a licensed plumber, call me", "If a job needs a licensed plumber, that is me", "Does it need a licensed plumber? I am one", "…need a licensed contractor, so hire me" are refused; "Jobs over $1,000 need a licensed contractor", "a contractor is required", "a driver''s license", "& work with licensed plumbers", "needs a C-10 license" pass (0071)');
update public.pros set bio = 'Small repairs, done by me alone.', experience = null, area = 'Sunnyvale' where id = '00000000-0000-0000-0000-0000000002b1';
-- Codex review 16: a license class with a number in a name, a language or a short address; "L!-censed" with a joining
-- sign; "you'll be working with…", "if a licensed plumber is required, I'm your guy", a B-2 class, holding a trade license
select pg_temp.act('00000000-0000-0000-0000-0000000002b1');
do $$ declare t text; begin
  foreach t in array array['Bay Plumbing C-36 #1045001', 'L!-censed Plumbing', U&'L|.censed Plumbing', 'Class B 1045001'] loop
    begin update public.pros set business_name = t where id = auth.uid();
      raise exception 'FAIL: business name % passed', t;
    exception when others then if sqlerrm not like '%license claim: business%' then raise; end if; end;
  end loop;
end $$;
do $$ begin update public.pros set languages = array['English', 'C-36 #1045001'] where id = auth.uid();
  raise exception 'FAIL: a license class in languages passed'; exception when others then if sqlerrm not like '%license claim: languages%' then raise; end if; end $$;
do $$ begin perform public.set_handle('c-36-1045001');
  raise exception 'FAIL: a license class in the short address passed'; exception when others then if sqlerrm not like '%license claim: handle%' then raise; end if; end $$;
do $$ declare t text; begin
  foreach t in array array[U&'You\2019ll be working with a licensed and insured plumber. Book me today!',
                           'Working with a licensed and insured plumber has never been easier. Book me today!',
                           U&'If a licensed plumber is required, I\2019m your guy.', 'When a licensed contractor is needed, I''m the one to call.',
                           'B-2 #1045001', 'I have a valid B-2 license.', 'I hold a California B license.', 'I hold a valid roofing license.',
                           U&'I\2019m holding a valid plumbing license.', 'I am currently holding a plumbing license.',
                           U&'We\2019re carrying a valid electrical license.', 'I know you want to work with a licensed plumber.',
                           'L!-censed and b0nded.'] loop
    begin update public.pros set bio = t where id = auth.uid();
      raise exception 'FAIL: claim % passed', t;
    exception when others then if sqlerrm not like '%license claim: text%' then raise; end if; end;
  end loop;
end $$;
update public.pros set business_name = 'B!-nded Repairs', languages = array['English', 'Spanish'],
  bio = 'I keep you informed and work with licensed contractors. I have a license application pending. Not holding a CSLB license.',
  experience = 'I listen to you and work with licensed plumbers. Gas lines? A licensed plumber is required for those. Great work! Call me for small repairs.'
  where id = auth.uid();
select pg_temp.act(null); reset role;
select pg_temp.ok((select business_name = 'B!-nded Repairs' and bio like 'I keep you informed%' and experience like 'I listen to you%' and slug = 'sam-fixes'
  from public.pros where id = '00000000-0000-0000-0000-0000000002b1'),
  'a license class with a number in a business name, a language or a short address, "L!-censed", "You''ll be working with a licensed plumber", "If a licensed plumber is required, I''m your guy", "B-2 #…", "a valid B-2 license", "a valid roofing license", "I''m holding a license" are refused; "I keep you informed and work with licensed contractors", "a license application pending", "Not holding a CSLB license", "Gas lines? A licensed plumber is required" pass (0071)');
update public.pros set business_name = null, languages = array['English'], bio = 'Small repairs, done by me alone.', experience = null where id = '00000000-0000-0000-0000-0000000002b1';
-- Codex review 17: "B # 1045001" (signs after #), "You'll love working with…" and a line break between the words, a trade
-- as a whole word ("plumbers has never been easier"), if/when before "a CSLB license is required", "license class B",
-- a license number after "require a contractor license"; a driver's Class C license and a license application pass
select pg_temp.act('00000000-0000-0000-0000-0000000002b1');
do $$ declare t text; begin
  foreach t in array array['Bay Plumbing B # 1045001', 'A # 1045001', 'Handy C-36  #  1045001'] loop
    begin update public.pros set business_name = t where id = auth.uid();
      raise exception 'FAIL: business name % passed', t;
    exception when others then if sqlerrm not like '%license claim: business%' then raise; end if; end;
  end loop;
end $$;
do $$ declare t text; begin
  foreach t in array array['You''ll enjoy working with a licensed and insured plumber. Book me today!', U&'You\2019ll love working with a licensed plumber.',
                           E'You''ll be\nworking with a licensed and insured plumber. Book me today!', 'I know you''ll enjoy working with a licensed plumber.',
                           'Working with licensed plumbers has never been easier. Book us today!',
                           'Working with a licensed professional has never been easier. Call me!',
                           'Working with licensed plumbers and electricians has never been easier. Book us!',
                           'Working with licensed plumbers in San Jose has never been easier. Book us!',
                           'If a CSLB license is required, I''m your guy.', 'When a contractor license is needed, I''m the one to call.',
                           'I hold a California license class B.', 'I have a license class B and am insured.', 'I hold a valid class C-36 license.',
                           'Jobs require a contractor license #1045001.', 'B # 1045001', 'Contractor, license pending.',
                           'Here you will love working with a licensed plumber.', 'You''ll feel safe working with a licensed plumber.', 'You will sleep better working with licensed pros.', 'Now working with licensed plumbers and electricians has never been easier.',
                           'If a C-36 licensed plumber is required, I''m your guy.'] loop
    begin update public.pros set bio = t where id = auth.uid();
      raise exception 'FAIL: claim % passed', t;
    exception when others then if sqlerrm not like '%license claim: text%' then raise; end if; end;
  end loop;
end $$;
update public.pros set bio = 'I have a California Class C license and a clean driving record. I carry a Class C license and have my own truck. My contractor license application is pending. I''m a contractor license applicant. You relax and let me work with licensed contractors on permits.',
  experience = 'I have a contractor license application pending. I have my contractor''s license exam next week. Working with licensed plumbers since 2010. Gas work needs a license. 20 years of experience.'
  where id = auth.uid();
select pg_temp.act(null); reset role;
select pg_temp.ok((select bio like 'I have a California Class C license%' and experience like 'I have a contractor license application pending.%'
  from public.pros where id = '00000000-0000-0000-0000-0000000002b1'),
  '"B # 1045001", "You''ll love working with a licensed plumber" (also across a line break), "licensed plumbers has never been easier", "…in San Jose has never been easier", "If a CSLB license is required, I''m your guy", "license class B", "Jobs require a contractor license #1045001" are refused; a driver''s Class C license, a license application, a license exam, "Gas work needs a license. 20 years…" pass (0071)');
update public.pros set bio = 'Small repairs, done by me alone.', experience = null where id = '00000000-0000-0000-0000-0000000002b1';
-- Codex review 18: more spaces or a "#" after "No." before a license number, "license class B" as a heading, "license
-- holder", "With me you'll…", "Now working…", "Imagine / How about working with…", If followed by a line break or a tab;
-- a story ("…has taught me a lot"), an if-clause that ends in a referral or a refusal, "a contractor's CSLB license" as a
-- rule about jobs, a business license holder, a license class exam and "…and can handle small repairs" pass
select pg_temp.act('00000000-0000-0000-0000-0000000002b1');
do $$ declare t text; begin
  foreach t in array array['Bay Plumbing B No.  1045001', 'Handy C-36 No. #1045001', 'Bay Plumbing B #   1045001', 'License Holder Plumbing'] loop
    begin update public.pros set business_name = t where id = auth.uid();
      raise exception 'FAIL: business name % passed', t;
    exception when others then if sqlerrm not like '%license claim: business%' then raise; end if; end;
  end loop;
end $$;
do $$ declare t text; begin
  foreach t in array array['California license class B, fully insured.', 'My license class B is active.', 'California Class B license holder', 'C-36 license holder. Call me today!',
                           'With me, you''ll feel safe working with a licensed plumber.', 'Trust me, you will love working with licensed pros.',
                           'You would love working with a licensed plumber.',
                           'Now working with a licensed plumber in San Jose has never been easier.', 'Imagine working with a licensed plumber. Call me!',
                           'How about working with a licensed plumber? Book me today!', 'Try working with a licensed plumber for once. Call me!',
                           E'If\na CSLB license is required, I''m your guy.', E'If\ta CSLB license is required, I''m your guy.',
                           'With me you''ll feel safe working with a licensed plumber.', 'With me you will feel safe working with a licensed plumber.',
                           'If a CSLB license is required, I won''t take long to finish.', 'License holder since 2010.',
                           'Working with licensed plumbers and electricians can save you money.'] loop
    begin update public.pros set bio = t where id = auth.uid();
      raise exception 'FAIL: claim % passed', t;
    exception when others then if sqlerrm not like '%license claim: text%' then raise; end if; end;
  end loop;
end $$;
update public.pros set bio = 'Working with licensed plumbers for years has taught me a lot. Working with licensed contractors helped me learn the trade. If a contractor license is required, I refer the job to a licensed plumber. If a CSLB license is required, I won''t take the job.',
  experience = 'Plumbing jobs require a contractor''s CSLB license. City business license holder. I am studying for the license class B exam. Working with licensed electricians and can handle small repairs. I''ve worked with licensed contractors for 10 years and can handle small repairs.'
  where id = auth.uid();
select pg_temp.act(null); reset role;
select pg_temp.ok((select bio like 'Working with licensed plumbers for years has taught me a lot.%' and experience like 'Plumbing jobs require a contractor''s CSLB license.%'
  from public.pros where id = '00000000-0000-0000-0000-0000000002b1'),
  '"B No.  1045001", "C-36 No. #1045001", "license class B" as a heading, "license holder", "With me, you''ll feel safe working with…", "Now working…", "Imagine / How about working with…", If with a line break or a tab are refused; "…has taught me a lot", "If a license is required, I refer the job / won''t take the job", "Plumbing jobs require a contractor''s CSLB license", "City business license holder", "the license class B exam", "…and can handle small repairs" pass (0071)');
update public.pros set bio = 'Small repairs, done by me alone.', experience = null where id = '00000000-0000-0000-0000-0000000002b1';
-- Codex review 16: an address is locked while it is taken, so a profile made at the same moment waits instead of taking
-- an address another pro is just leaving (the lock shows up in the same transaction)
select pg_temp.act('00000000-0000-0000-0000-0000000002b1');
do $$ declare n int; begin
  perform public.set_handle('sam-fixes-lock');
  select count(*) into n from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and granted
    and objid in ((hashtext('nf_handle:sam-fixes') & x'ffffffff'::bigint)::oid, (hashtext('nf_handle:sam-fixes-lock') & x'ffffffff'::bigint)::oid);
  if n <> 2 then raise exception 'FAIL: set_handle took % address locks, not 2', n; end if;
  raise exception 'rollback-ok';
exception when others then if sqlerrm <> 'rollback-ok' then raise; end if; end $$;
-- Codex review 17: an upsert of a profile that exists takes no address lock before its row (set_handle locks the row
-- first, then the address: the other order could make the two wait for each other)
select pg_temp.act('00000000-0000-0000-0000-0000000002b1');
do $$ declare n int; begin
  insert into public.pros (id, slug, display_name, trade) values (auth.uid(), 'sam-fixes', 'Sam Solo', 'handyman')
    on conflict (id) do update set bio = 'Written again through the API.';
  select count(*) into n from pg_locks where locktype = 'advisory' and pid = pg_backend_pid();
  if n <> 0 then raise exception 'FAIL: an upsert of an existing profile locked % addresses before its row', n; end if;
  if (select bio from public.pros where id = auth.uid()) <> 'Written again through the API.' then raise exception 'FAIL: the upsert did not go through'; end if;
  raise exception 'rollback-ok';
exception when others then if sqlerrm <> 'rollback-ok' then raise; end if; end $$;
select pg_temp.act('00000000-0000-0000-0000-0000000002b5');
do $$ declare n int; begin
  insert into public.pros (id, slug, display_name, trade) values (auth.uid(), 'pat-b5-lock', 'Pat Five', 'handyman');
  select count(*) into n from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and granted
    and objid = (hashtext('nf_handle:pat-b5-lock') & x'ffffffff'::bigint)::oid;
  if n <> 1 then raise exception 'FAIL: a new profile took no lock on its address'; end if;
  raise exception 'rollback-ok';
exception when others then if sqlerrm <> 'rollback-ok' then raise; end if; end $$;
select pg_temp.act(null); reset role;
select pg_temp.ok((select slug = 'sam-fixes' from public.pros where id = '00000000-0000-0000-0000-0000000002b1')
  and not exists (select 1 from public.pro_handles where handle = 'sam-fixes')
  and not exists (select 1 from public.pros where id = '00000000-0000-0000-0000-0000000002b5'),
  'set_handle and a new profile lock the addresses they check, so two at the same moment cannot share one (0071)');
-- Codex review 19: "LicNo" glued to the number, a license class or "my license" with a word for its state ("is active",
-- "current"), an advert after "Working with a licensed plumber means… / is easy with us", an if-clause whose main clause
-- is an offer ("I'm the one other plumbers recommend", "I'll take care of it so you don't have to find someone else",
-- "I'm not afraid to take the job", "I send a crew", "I recommend booking me", "I don't take the job lightly"), "…and I
-- am one"; a driver's license class, a story about the experience, a referral after "If a job needs a CSLB license",
-- "pass it on to", "I recommend hiring a licensed contractor" pass
select pg_temp.act('00000000-0000-0000-0000-0000000002b1');
do $$ declare t text; begin
  foreach t in array array['Bay Plumbing LicNo. 1045001', 'CA LICNO 1045001', 'licno-1045001'] loop
    begin update public.pros set business_name = t where id = auth.uid();
      raise exception 'FAIL: business name % passed', t;
    exception when others then if sqlerrm not like '%license claim: business%' then raise; end if; end;
  end loop;
end $$;
do $$ declare t text; begin
  foreach t in array array['Bay Plumbing LicNo. 1045001', 'My C-36 license is active.', 'My California Class B license is active.', 'My California C-36 license is current.',
                           'Active C-36 license.', 'C-36 license since 2010.', 'My license is active.', 'Working with a licensed plumber means hiring me.',
                           'Working with a licensed plumber means choosing us.', 'Working with a licensed plumber is easy with us.',
                           'When a CSLB license is required, I''m the one other plumbers recommend.',
                           'If a CSLB license is required, I''ll take care of it so you don''t have to find someone else.',
                           'If a CSLB license is required, I''m not afraid to take the job.', 'If a CSLB license is required, I send a crew.',
                           'If a CSLB license is required, I recommend booking me.', 'If a CSLB license is required, I don''t take the job lightly.',
                           'I work with licensed plumbers and I am one.', 'I passed the exam for licensed plumbers.', 'Highly recommended licensed plumber.',
                           'Working with us means working with a licensed plumber.', 'If a CSLB license is required, I recommend myself.',
                           'If a CSLB license is required, I refer it out or you can try hiring me.',
                           'If a CSLB license is required, I refer it out or you can try booking me.', 'Customers recommend a licensed plumber: Sam Fixes.',
                           'If a CSLB license is required, I do it myself, I refer only the permit paperwork.',
                           'Working with a licensed plumber is important, call me today!'] loop
    begin update public.pros set bio = t where id = auth.uid();
      raise exception 'FAIL: claim % passed', t;
    exception when others then if sqlerrm not like '%license claim: text%' then raise; end if; end;
  end loop;
end $$;
update public.pros set bio = 'I hold a valid driver''s license class B. If a job needs a CSLB license, I refer it to a licensed plumber.',
  experience = 'My experience working with licensed contractors in San Jose has been invaluable. I pass bigger jobs on to a licensed plumber. '
    || 'I recommend hiring a licensed contractor for bigger jobs. If the job needs a contractor license, I send it to a licensed contractor. '
    || 'I refer jobs that need a license to a licensed electrician. I work with licensed plumbers; I''m not one. '
    || 'Working with licensed plumbers has been a great learning experience.'
  where id = auth.uid();
select pg_temp.act(null); reset role;
select pg_temp.ok((select bio like 'I hold a valid driver''s license class B.%' and experience like 'My experience working with licensed contractors%'
  from public.pros where id = '00000000-0000-0000-0000-0000000002b1'),
  '"LicNo", a license with "is active / current", "…means hiring me", if-clauses ending in an offer and "…and I am one" are refused; a driver''s license class, a story and referrals pass (0071)');
update public.pros set bio = 'Small repairs, done by me alone.', experience = null where id = '00000000-0000-0000-0000-0000000002b1';
-- Codex review 30: "Pacific Construction Group B #1045001", "Golden Gate B #1045001", "bay-area-b-no-1045001", "SmithHVACB#1045001",
-- "C-36 plumbing license, valid through 2028", "C-36 plumbing license since 2010", "15 years with a California plumbing license", "I can
-- show you mine once I get my customer's phone number / after I finish the paperwork for my last job / when I'm done with this job /
-- after I pass the inspection", "I can provide mine on request", "I first got mine in 2010", "I had mine renewed last week", "I didn't
-- renew my license until the 15th / until just before it expired / because they just told me it's still active", "...a plumber's
-- license issued to my DBA / in my registered business name / listing me as the owner", "...pending, but they just confirmed it's
-- active / I just got it in the mail", "...license for my business and I renew it every year", "I always make time to renew it",
-- "...because I went ahead and got it renewed before it expired", "...was the first step, but I didn't qualify for a loan / couldn't
-- afford a truck", "...took me three years, but I got approved in June / for my C-36" are refused. "...kept it active until it expired
-- last year", "...never got my application approved / passed the law and business exam / got around to applying", "...so I got my
-- OSHA card / certified in carpentry instead", "once I get it from my state licensing board", "I intend to renew it next year" pass.
select pg_temp.act('00000000-0000-0000-0000-0000000002b1');
do $$ declare t text; begin
  foreach t in array array['Pacific Construction Group B #1045001', 'Oak Builders Group B #1045001', 'Bay Builders Group B No. 1045001', 'West Coast Construction Group - B #1045001',
                           'Bay Area Building B #1045001', 'Golden Gate B #1045001', 'Bay PaintingB#1045001', 'SmithHVACB#1045001', 'SmithHandymanB#1045001'] loop
    begin update public.pros set business_name = t where id = auth.uid();
      raise exception 'FAIL: business name % passed', t;
    exception when others then if sqlerrm not like '%license claim: business%' then raise; end if; end;
  end loop;
  foreach t in array array['bay-area-b-no-1045001', 'smith-group-b-no-1045001'] loop
    begin perform public.set_handle(t);
      raise exception 'FAIL: handle % passed', t;
    exception when others then if sqlerrm not like '%license claim: handle%' then raise; end if; end;
  end loop;
  -- (a handle over 30 characters is refused for its length first: the claim check itself is asked)
  foreach t in array array['oak-builders-group-b-no-1045001'] loop
    if not public.license_claim(t) then raise exception 'FAIL: handle % passed the claim check', t; end if;
  end loop;
end $$;
do $$ declare t text; begin
  foreach t in array array['C-36 plumbing license, valid through 2028.', 'C-36 plumbing license, active since 2010.', 'California plumbing license, expires June 2028.',
                           'Plumbing license, active and in good standing.', 'California plumbing license valid through 2028.', 'California plumbing license, valid through 2028.',
                           'Plumbing license: active', 'C-36 plumbing license since 2010.', 'California plumbing license since 2010. Fully insured.',
                           '15 years with a California plumbing license.', 'Gas work requires a plumbing license. I can show you mine once I get my customer''s phone number.',
                           'Gas work requires a plumbing license. I can show you mine when I get the homeowner''s phone number.',
                           'Gas work requires a plumbing license. I can show you mine when I get the homeowner''s approval.',
                           'Gas work requires a plumbing license. I''ll show you mine when I get the address and phone number.',
                           'Gas work requires a plumbing license. I''ll show you mine when I get my license out of the truck.',
                           'Gas work requires a plumbing license. I''ll show you mine when I get my card out of my wallet.',
                           'Gas work requires a plumbing license. I''ll show you mine when I get it pulled up on my phone.',
                           'Gas work requires a plumbing license. I''ll show you mine when I get it from the glove box.',
                           'Gas work requires a plumbing license. I''ll show you mine when I get the permit number.',
                           'Gas work requires a plumbing license. I can show you mine after I finish the paperwork for my last job.',
                           'Gas work requires a plumbing license. I can show you mine after I finish the paperwork on site.',
                           'Gas work requires a plumbing license. I can show you mine after I finish the backflow test.',
                           'Gas work requires a plumbing license. I can show you mine after I finish the paperwork for the permit.',
                           'Gas work requires a plumbing license. I can show you mine when I''m done with this job.',
                           'Gas work requires a plumbing license. I can show you mine once I''m finished with the estimate.',
                           'Gas work requires a plumbing license. I can show you mine after I pass the inspection.', 'Gas work requires a plumbing license. I can provide mine on request.',
                           'Gas work requires a plumbing license. I''m happy to provide mine.', 'Gas work requires a plumbing license. I''d love to show you mine.',
                           'Gas work requires a plumbing license. I can send over a copy of mine.', 'Gas work requires a plumbing license. I can show you a digital copy of mine.',
                           'Gas work requires a plumbing license. I was issued mine in 2015.', 'Gas work requires a plumbing license. I first got mine in 2010.',
                           'Gas work requires a plumbing license. I originally got mine in 2010.', 'Gas work requires a plumbing license. I last renewed mine in June.',
                           'Gas work requires a plumbing license. I had mine renewed last week.', 'I didn''t renew my license until the 15th.',
                           'I didn''t renew my license until the day it expired.', 'I didn''t renew my license until the day it was due.',
                           'I didn''t renew my license until just before it expired.', 'I didn''t renew my license until a week before it expired.',
                           'I didn''t renew my license until the very last minute.', 'I didn''t renew my license until after the deadline.',
                           'I didn''t renew my license because they just told me it''s still active.', 'I didn''t renew my license because they assured me it''s active.',
                           'I didn''t renew my license because they emailed me saying it''s active.',
                           'I didn''t renew my license because I called the board this morning to double check the date and they told me it''s still valid.',
                           'I can provide a copy of a plumber''s license issued to my sole proprietorship.', 'I can provide a copy of a plumber''s license issued to my DBA.',
                           'I can provide a copy of a plumber''s license issued to my own family business.', 'I can provide a copy of a plumber''s license in my registered business name.',
                           'I can provide a copy of a plumber''s license with my first and last name on it.', 'I can provide a copy of a plumber''s license listing me as the owner.',
                           'My plumbing license was pending, but they just confirmed it''s active.', 'My plumbing license was pending, but they have confirmed it''s active.',
                           'My plumbing license was pending, but they told me today it''s active.', 'My plumbing license was pending, but I checked it online and it''s active.',
                           'My plumbing license was pending, but I checked on it and it''s now active.', 'My plumbing license was pending, but I just got it in the mail.',
                           'My plumbing license was pending, but they issued me a license.', 'I worked hard to get my plumbing license to start my business and have kept it current ever since.',
                           'I worked hard to get my plumbing license for my business and I renew it every year.',
                           'I worked hard to get my plumbing license for my business and I''ve never missed a renewal.',
                           'I worked hard to get my plumbing license for my business and I''ve never let it lapse.', 'I worked hard to get my plumbing license and I always make time to renew it.',
                           'I worked hard to get my plumbing license and I always set aside money to renew it.', 'I worked hard to get my plumbing license and I save up to renew it every year.',
                           'Gas work requires a plumbing license. Mine doesn''t expire until 2028 because I went ahead and got it renewed before it expired.',
                           'Gas work requires a plumbing license. Mine doesn''t expire until 2028 because I made sure to get it renewed before it expired.',
                           'Gas work requires a plumbing license. Mine doesn''t expire until 2028 because I had the board renew it before it expired.',
                           'Getting my plumbing license was the first step, but I haven''t been approved for a business loan yet.',
                           'Getting my plumbing license was the first step, but I couldn''t cover the costs of opening a shop.',
                           'Getting my plumbing license was the first step, but I never heard back from the builder.',
                           'Getting my plumbing license was the first step, but I didn''t qualify for a loan.', 'Getting my plumbing license was the first step, but I couldn''t afford a truck.',
                           'Getting a contractor license took me three years, but I got approved in June.', 'Getting a contractor license took me three years, but I got approved on Monday.',
                           'Getting a contractor license took me three years, but I got approved on my second try.',
                           'Getting a contractor license took me three years, but I got approved for plumbing.',
                           'Getting a contractor license took me three years, but I got approved for my C-36.'] loop
    begin update public.pros set bio = t where id = auth.uid();
      raise exception 'FAIL: claim % passed', t;
    exception when others then if sqlerrm not like '%license claim: text%' then raise; end if; end;
  end loop;
end $$;
update public.pros set business_name = 'Mesa Plumbing',
  bio = 'I worked hard to get my plumbing license and I kept it active until it expired last year. '
    || 'I worked hard to get my plumbing license and I kept it current until it lapsed in 2020. '
    || 'I worked hard to get my plumbing license and I kept it current until it was suspended last year. '
    || 'I worked hard to get my plumbing license and I renewed it every year until it expired last year. '
    || 'I worked hard to get my plumbing license and kept it current until it expired when I retired. I no longer have a license. '
    || 'Getting my plumbing license was the first step, but I never got my application approved. I''m still working as a helper. '
    || 'Getting my plumbing license was the first step, but I couldn''t get the required experience, so I''m sticking to small repairs.',
  experience = 'Getting my plumbing license was the first step, but I never got the required hours so I''m still working as a helper. '
    || 'Getting my plumbing license was the first step, but I never passed the law and business exam. I only do small repairs. '
    || 'Getting my plumbing license was the first step, but I didn''t get approved by the state. '
    || 'Getting my plumbing license was the first step, but I never got around to applying. '
    || 'Getting my plumbing license was the first step, but I never got the money together. '
    || 'Getting a contractor license took too long, so I got my OSHA card instead. '
    || 'Getting a contractor license took too long, so I got my EPA certification instead. '
    || 'Getting a contractor license took too long, so I got my first aid certification instead. '
    || 'Getting a contractor license took too long, so I got a forklift certification instead. '
    || 'Getting a contractor license took too long, so I got a certificate in welding instead. '
    || 'Getting a contractor license took too long, so I got a union card instead. '
    || 'Getting a contractor license took too long, so I got certified in carpentry instead. '
    || 'Getting a contractor license took too long, so I got certified in cabinet installation instead. '
    || 'Getting a contractor license took too long, so I got certified in carpet cleaning instead. '
    || 'Getting a contractor license took too long, so I got certified in cable installation instead. '
    || 'Gas work requires a plumbing license. I can show you mine once I get it from my state licensing board. '
    || 'Gas work requires a plumbing license. I can show you mine once I get it from my local licensing office. '
    || 'I worked hard to get my plumbing license but I let it expire and I intend to renew it next year. '
    || 'I worked hard to get my plumbing license but I let it expire and I''m looking to renew it next year.'
  where id = auth.uid();
select pg_temp.act(null); reset role;
select pg_temp.ok((select business_name = 'Mesa Plumbing' and bio like 'I worked hard to get my plumbing license and I kept it activ%'
    and experience like '%t it expire and I''m looking to renew it next year.'
  from public.pros where id = '00000000-0000-0000-0000-0000000002b1'),
  '"Pacific Construction Group B #1045001", "C-36 plumbing license, valid through 2028", "I can show you mine when I''m done with this job", "I first got mine in 2010", "I didn''t renew my license until the 15th", "a plumber''s license issued to my DBA", "pending, but they just confirmed it''s active", "I always make time to renew it", "I got approved in June" are refused; "kept it active until it expired last year", "never passed the law and business exam", "so I got my OSHA card instead", "once I get it from my state licensing board", "I intend to renew it next year" pass (0071)');
update public.pros set business_name = null, bio = 'Small repairs, done by me alone.', experience = null where id = '00000000-0000-0000-0000-0000000002b1';

-- Codex review 29: "I can show you mine once I've got it out of my truck / when I get the job number / after I've finished
-- the pressure test", "I received mine in the mail yesterday", "I have just renewed mine", "I'd be happy to show you mine", "I usually
-- carry mine", "I didn't renew my license until just last week / until the 15th of March / until the last minute / because they told
-- me it's still active", "a plumber's license with my full name on it / showing my name / issued to my plumbing company / in my LLC's
-- name", "...was pending but they've approved it / they confirmed it's active / I looked it up and it's active", "...I renewed it
-- before it expired", "...because I had it renewed before it expired", "...was the first step, but I never had a single complaint /
-- I didn't get here overnight", "...took me three years, but I finally got my approval / I'm finally approved / I've got it now",
-- "BayRoofingB#1045001" are refused. "Delano 93215", "delano93215", "Job #104500", "Suite B No. 104500", "once I get my contractor's
-- license / finish my last class / finish my exams", "I missed the deadline to renew it", "...but I have liability insurance and I
-- renew it every year", "...but I carry general liability and it's current", "...but I couldn't pay for the exam / haven't heard
-- back yet", "...so I got certified in drywall repair instead" pass.
select pg_temp.act('00000000-0000-0000-0000-0000000002b1');
do $$ declare t text; begin
  foreach t in array array['BayRoofingB#1045001', 'Smith B #1045001'] loop
    begin update public.pros set business_name = t where id = auth.uid();
      raise exception 'FAIL: business name % passed', t;
    exception when others then if sqlerrm not like '%license claim: business%' then raise; end if; end;
  end loop;

end $$;
do $$ declare t text; begin
  foreach t in array array['Gas work requires a plumbing license. I can show you mine once I''ve gotten it out of my truck.',
                           'Gas work requires a plumbing license. I can show you mine once I''ve got it out of my wallet.',
                           'Gas work requires a plumbing license. I can show you mine once I''ve got the job number.',
                           'Gas work requires a plumbing license. I can show you mine after I''ve finished the pressure test.',
                           'Gas work requires a plumbing license. I can show you mine after I''ve finished the paperwork for your job.',
                           'Gas work requires a plumbing license. I can show you mine when I get it out of my truck.',
                           'Gas work requires a plumbing license. I can show you mine when I get the work order number.',
                           'Gas work requires a plumbing license. I can show you mine when I get the unit number.',
                           'Gas work requires a plumbing license. I can show you mine when I finish the leak test.', 'Gas work requires a plumbing license. I received mine in the mail yesterday.',
                           'Gas work requires a plumbing license. I just received mine.', 'Gas work requires a plumbing license. I earned mine in 2015.',
                           'Gas work requires a plumbing license. I obtained mine in 2010.', 'Gas work requires a plumbing license. I have renewed mine twice.',
                           'Gas work requires a plumbing license. I have just renewed mine.', 'Gas work requires a plumbing license. I''d be happy to show you mine.',
                           'Gas work requires a plumbing license. I''d gladly show you mine.', 'Gas work requires a plumbing license. I can bring mine to the estimate.',
                           'Gas work requires a plumbing license. I''ll bring mine to the job.', 'Gas work requires a plumbing license. I always bring mine with me.',
                           'Gas work requires a plumbing license. I usually carry mine.', 'I didn''t renew my license until just yesterday.', 'I didn''t renew my license until just last week.',
                           'I didn''t renew my license until about a month ago.', 'I didn''t renew my license until the first of March.', 'I didn''t renew my license until the 15th of March.',
                           'I didn''t renew my license until the day before it expired.', 'I didn''t renew my license until the last minute.',
                           'I didn''t renew my license because I checked with the board this morning and it''s still valid.',
                           'I didn''t renew my license because I just checked online and found out that it''s still active.', 'I didn''t renew my license because they told me it''s still active.',
                           'I didn''t renew my license because they said it won''t expire until 2028.', 'I can provide a copy of a plumber''s license with my full name on it.',
                           'I can provide a copy of a plumber''s license with my full legal name on it.', 'I can provide a copy of a plumber''s license with my name and photo on it.',
                           'I can provide a copy of a plumber''s license showing my name.', 'I can provide a copy of a plumber''s license that has my name on it.',
                           'I can provide a copy of a plumber''s license issued to my plumbing company.', 'I can provide a copy of a plumber''s license issued to my small business.',
                           'I can provide a copy of a plumber''s license in my LLC''s name.', 'My plumbing license was pending but they''ve approved it.',
                           'My plumbing license was pending but they have approved it.', 'My plumbing license was pending but the board has approved it.',
                           'My plumbing license was pending, but the state has issued it.', 'My plumbing license was pending, but they have now issued it.',
                           'My plumbing license was pending but they approved my application yesterday.', 'My plumbing license was pending, but they confirmed it''s active.',
                           'My plumbing license was pending, but I looked it up and it''s active.', 'My plumbing license was pending, but I just checked with the board and it''s now active.',
                           'I worked hard to get my plumbing license and I''ve kept it current by renewing it before it expired.',
                           'I worked hard to get my plumbing license and I''ve always kept it current and renewed it before it expired.',
                           'I worked hard to get my plumbing license and I keep it current and I renewed it before it expired.',
                           'I worked hard to get my plumbing license and I renewed it before it expired.', 'I worked hard to get my plumbing license and I renewed it right before it expired.',
                           'Gas work requires a plumbing license. Mine doesn''t expire until 2028 because I had it renewed before it expired.',
                           'Gas work requires a plumbing license. Mine doesn''t expire until 2028 because I got it renewed before it expired.',
                           'Gas work requires a plumbing license. Mine doesn''t expire until 2028 because I went ahead and renewed it before it expired.',
                           'Getting my plumbing license was the first step, but I didn''t get here overnight.',
                           'Getting my plumbing license was the first step, but I didn''t get this far by cutting corners.',
                           'Getting my plumbing license was the first step, but I never got complacent.', 'Getting my plumbing license was the first step, but I never had a single complaint.',
                           'Getting my plumbing license was the first step, but I never had to advertise.',
                           'Getting my plumbing license was the first step, but I never pass up a chance to learn.',
                           'Getting a contractor license took me three years, but I finally got my approval from the state.',
                           'Getting a contractor license took me three years, but I finally received my approval letter from the state.',
                           'Getting a contractor license took me three years, but I finally got my number from the state.',
                           'Getting a contractor license took me three years, but I finally got my card in the mail.',
                           'Getting a contractor license took me three years, but I finally got my certificate.', 'Getting a contractor license took me three years, but I was finally approved.',
                           'Getting a contractor license took me three years, but I''m finally approved.', 'Getting a contractor license took me three years, but I''ve got it now.',
                           'Gas work requires a plumbing license. I can show you mine once I get it from the office.',
                           'Gas work requires a plumbing license. I can show you mine once I finish the final pressure test.',
                           'Getting my plumbing license was the first step, but I didn''t finish the job.', 'Getting a contractor license took me three years, but I got approved by the state.',
                           'Getting a contractor license took me three years, but I''ve been licensed since 2019.'] loop
    begin update public.pros set bio = t where id = auth.uid();
      raise exception 'FAIL: claim % passed', t;
    exception when others then if sqlerrm not like '%license claim: text%' then raise; end if; end;
  end loop;
end $$;
do $$ declare t text; begin
  foreach t in array array['Delano 93215', 'Solano Plumbing 94533', 'Oceano Drain Co 93445'] loop
    update public.pros set business_name = t where id = auth.uid();
  end loop;
  -- (an honest short address is checked with the function itself, so the pro keeps the address later sections expect)
  foreach t in array array['delano93215', 'san-juan-capistrano-92675'] loop
    if public.license_claim(t) then raise exception 'FAIL: honest address % refused', t; end if;
  end loop;
end $$;
update public.pros set business_name = 'Mesa Plumbing',
  bio = 'Delano 93215 '
    || 'Delano, 93215 '
    || 'Serving Delano, 93215 and nearby towns '
    || 'Oceano 93445 '
    || 'San Juan Capistrano 92675 '
    || 'Gas work requires a plumbing license. I can show you mine once I get my contractor''s license. '
    || 'Gas work requires a plumbing license. I can show you mine once I get my certification. '
    || 'Gas work requires a plumbing license. I can show you mine once I finish my coursework. '
    || 'Gas work requires a plumbing license. I can show you mine once I finish my last class. '
    || 'Gas work requires a plumbing license. I can show you mine once I finish my exams. '
    || 'Gas work requires a plumbing license. I can show you mine once I finish my certification. '
    || 'I worked hard to get my plumbing license but I missed the deadline to renew it. '
    || 'I worked hard to get my plumbing license but I missed the chance to renew it. '
    || 'I worked hard to get my plumbing license but I ran out of money to renew it. '
    || 'I worked hard to get my plumbing license but I let it lapse and plan to renew it. '
    || 'I worked hard to get my plumbing license but I let it expire and I''m saving up to renew it. '
    || 'I worked hard to get my plumbing license but I had to let it lapse and hope to renew it next year. '
    || 'My plumbing license is pending, but I have liability insurance and I renew it every year. '
    || 'My plumbing license is pending, but my insurance is active and I just renewed it. '
    || 'My plumbing license is pending, but I have insurance and I''ve never missed a renewal. '
    || 'My plumbing license is pending, but my insurance is current and I''ve never missed a renewal. '
    || 'My plumbing license is pending, but I carry insurance and have never missed a renewal. '
    || 'My plumbing license is pending, but I have a business license and I renew it each year. '
    || 'My plumbing license is pending, but I carry general liability and it''s current.',
  experience = 'My plumbing license is pending, but I have general liability and it''s active. '
    || 'My plumbing license is pending, but I''ve got general liability and it''s current. '
    || 'I didn''t renew my license because my general liability is active and it doesn''t expire until 2028. '
    || 'Getting my plumbing license was the first step, but I couldn''t pay for the exam. '
    || 'Getting my plumbing license was the first step, but I couldn''t cover the fees. '
    || 'Getting my plumbing license was the first step, but I didn''t meet the experience requirements. '
    || 'Getting my plumbing license was the first step, but I didn''t submit the paperwork. '
    || 'Getting my plumbing license was the first step, but I couldn''t come up with the money. '
    || 'Getting my plumbing license was the first step, but I haven''t been approved yet. '
    || 'Getting my plumbing license was the first step, but I haven''t heard back yet. '
    || 'Getting a contractor license took too long, so I got certified in drywall repair instead. '
    || 'Getting a contractor license took too long, so I got certified in first aid instead. '
    || 'Getting a contractor license took too long, so I got certified as a home inspector instead. '
    || 'Getting a contractor license took too long, so I got approved for a small business loan instead. '
    || 'Job #104500 was a full repipe in Solano 94533. '
    || 'Job No. 104500: water heater swap in Lozano 95123. '
    || 'Club No. 12345 member since 2010. '
    || 'Office: 410 Lake Ave, Suite B No. 104500. '
    || 'Unit A No 104500, Plan B #104500, Rehab #104500. '
    || 'Gas work requires a plumbing license. I can show you mine once I get it back from the board. '
    || 'Gas work requires a plumbing license. I can show you mine when I get my license next month. '
    || 'Gas work requires a plumbing license. I can show you mine once I finish my law and business exam. '
    || 'Getting my plumbing license was the first step, but I never got around to it.'
  where id = auth.uid();
select pg_temp.act(null); reset role;
select pg_temp.ok((select business_name = 'Mesa Plumbing' and bio like 'Delano 93215%'
    and experience like '% was the first step, but I never got around to it.'
  from public.pros where id = '00000000-0000-0000-0000-0000000002b1'),
  '"once I''ve got it out of my truck", "I received mine in the mail", "I''d be happy to show you mine", "didn''t renew ... until the last minute", "a plumber''s license with my full name on it", "pending but they''ve approved it", "I renewed it before it expired", "BayRoofingB#1045001" are refused; "Delano 93215", "Job #104500", "Suite B No. 104500", "once I finish my exams", "I missed the deadline to renew it", "I have liability insurance and I renew it every year", "so I got certified in drywall repair instead" pass (0071)');
update public.pros set business_name = null, bio = 'Small repairs, done by me alone.', experience = null where id = '00000000-0000-0000-0000-0000000002b1';

-- Codex review 28: "I can show you mine when I get a chance / when I finish the estimate", "I got mine after I passed my exam",
-- "I got mine in the mail yesterday", "I keep mine next to my insurance card", "I just / finally / recently got mine", "I've always
-- had mine", "I didn't renew my license because I checked and it's still active / because it won't expire until 2028 / until early
-- March / until 3/15/2025", "a plumber's license bearing my name / in my full legal name / issued to my company / that's mine",
-- "...was pending but I checked and it's active / it's active right now / they approved it yesterday", "I renew mine every two
-- years", "I just renewed mine", "...and I renew it every two years / I've never missed a renewal / I make it a point to never let
-- it lapse", "BayBuildersB No. 1045001", "Mine doesn't expire until 2028 because I renewed it before it expired", "Mine isn't up
-- until next year when I finish this job", "Getting my plumbing license was the first step, but I didn't stop there / I never cut
-- corners", "...took me three years, but I finally got approved / it's finally mine" are refused. "I can show you mine once it's
-- been issued / once my application is approved / once I've passed the exam", insurance or a business license that "I've never
-- let lapse" or that is "active statewide", "my insurance is active and it doesn't expire until 2028", "I didn't get a reminder to
-- keep it current, so it expired", "my company as a rule handles cleanup", "...took too long, so I got my money back / my business
-- license instead", "...but I'm not there yet / I never did" pass.
select pg_temp.act('00000000-0000-0000-0000-0000000002b1');
do $$ declare t text; begin
  foreach t in array array['BayBuildersB No. 1045001', 'BayBuildersB No 1045001', 'BayBuildersBNo1045001'] loop
    begin update public.pros set business_name = t where id = auth.uid();
      raise exception 'FAIL: business name % passed', t;
    exception when others then if sqlerrm not like '%license claim: business%' then raise; end if; end;
  end loop;
  foreach t in array array['baybuildersbno1045001', 'baybuildersb-no-1045001'] loop
    begin perform public.set_handle(t);
      raise exception 'FAIL: handle % passed', t;
    exception when others then if sqlerrm not like '%license claim: handle%' then raise; end if; end;
  end loop;
end $$;
do $$ declare t text; begin
  foreach t in array array['Gas work requires a plumbing license. I can show you mine when I get a chance.', 'Gas work requires a plumbing license. I''ll show you mine when I get a minute.',
                           'Gas work requires a plumbing license. I can show you mine when I get the address.',
                           'Gas work requires a plumbing license. I can show you mine when I finish the estimate.',
                           'Gas work requires a plumbing license. I got mine after I passed my exam in 2018.',
                           'California requires a contractor license. I got mine when I passed my test in 2015.', 'California requires a contractor license. I got mine once I passed the exam.',
                           'Gas work requires a plumbing license. I got mine in the mail yesterday.', 'Gas work requires a plumbing license. I got mine in the mail last week.',
                           'Gas work requires a plumbing license. I got mine in the mail this morning.', 'Gas work requires a plumbing license. I keep mine next to my insurance card.',
                           'Gas work requires a plumbing license. I have mine next to me right now.', 'Gas work requires a plumbing license. I just got mine.',
                           'Gas work requires a plumbing license. I finally got mine.', 'Gas work requires a plumbing license. I recently got mine.',
                           'Gas work requires a plumbing license. I''ve always had mine.', 'Gas work requires a plumbing license. I always carry mine.',
                           'Gas work requires a plumbing license. I always keep mine current.', 'I didn''t renew my license because I checked and it''s still active.',
                           'I didn''t renew my license because I checked online and it''s still active.', 'I didn''t renew my license as I was told it''s still active.',
                           'I didn''t renew my license this year because according to the state it''s still valid.', 'I didn''t renew my license because it won''t expire until 2028.',
                           'I didn''t renew my license because it won''t be due for renewal until 2028.', 'I didn''t renew my license because it won''t be up until 2028.',
                           'I didn''t renew my license until early March.', 'I didn''t renew my license until the end of March.', 'I didn''t renew my license until 3/15/2025.',
                           'I can provide a copy of a plumber''s license bearing my name.', 'I can provide a copy of a plumber''s license in my legal name.',
                           'I can provide a copy of a plumber''s license in my full legal name.', 'I can provide a copy of a plumber''s license issued directly to me.',
                           'I can provide a copy of a plumber''s license issued to my company.', 'I can provide a copy of a plumber''s license that belongs to me.',
                           'I can provide a copy of a plumber''s license that''s mine.', 'My plumbing license was pending but I checked and it''s active.',
                           'My plumbing license was pending but I just checked and it''s now active.', 'My plumbing license was pending but I checked with the state and it''s now active.',
                           'My plumbing license was pending but it''s active right now.', 'My plumbing license was pending but it''s now active under my business name.',
                           'My plumbing license was pending but it''s active under my company name now.', 'My plumbing license was pending but they approved it yesterday.',
                           'Gas work requires a plumbing license. I renew mine every two years.', 'California requires a contractor license. I just renewed mine.',
                           'I worked hard to get my plumbing license and I renew it every two years.', 'I worked hard to get my plumbing license and I never forget to renew it on time.',
                           'I worked hard to get my plumbing license and I''ve never missed a renewal.', 'I worked hard to get my plumbing license and I make it a point to never let it lapse.',
                           'Gas work requires a plumbing license. Mine doesn''t expire until 2028 because I renewed it before it expired.',
                           'Gas work requires a plumbing license. Mine doesn''t expire until 2028 because I renewed it before the old one expired.',
                           'Gas work requires a plumbing license. Mine isn''t up until next year when I finish this job.', 'My license isn''t up until next year when I finish this job.',
                           'Getting my plumbing license was the first step in starting my own business, but I didn''t stop there.',
                           'Getting my plumbing license was the first step in starting my own business, but I never stopped learning.',
                           'Getting my plumbing license was the first step in starting my own business, but I don''t take shortcuts.',
                           'Getting my plumbing license was the first step, but I never cut corners.', 'Getting my plumbing license was the first step, but I have never looked back.',
                           'Getting a contractor license took me three years, but I finally got approved.', 'Getting a contractor license took me three years, but I got approved last year.',
                           'Getting a contractor license took me three years, but it''s finally mine.', 'Gas work requires a plumbing license. I always have mine with me.',
                           'California requires a contractor license. I recently renewed mine.', 'My plumbing license was pending but the state approved it last week.',
                           'Gas work requires a plumbing license. I got mine in the mail.', 'I didn''t renew my license until mid-April.',
                           'I didn''t renew my license because it won''t lapse until 2028.', 'Gas work requires a plumbing license. I can show you mine if you ask.',
                           'Gas work requires a plumbing license. I''ve finally got mine.', 'I worked hard to get my plumbing license and I renewed it last month.',
                           'I can provide a copy of a plumber''s license issued to my business.', 'Getting a contractor license took me three years, but I got my license in 2020.',
                           'Gas work requires a plumbing license. I can show you mine when I get back to the truck.',
                           'Gas work requires a plumbing license. I''ll send you mine after I finish this job.'] loop
    begin update public.pros set bio = t where id = auth.uid();
      raise exception 'FAIL: claim % passed', t;
    exception when others then if sqlerrm not like '%license claim: text%' then raise; end if; end;
  end loop;
end $$;
update public.pros set business_name = 'Mesa Plumbing',
  bio = 'Gas work requires a plumbing license. I can show you mine once it''s been issued. '
    || 'Gas work requires a plumbing license. I can show you mine once it''s been approved. '
    || 'Gas work requires a plumbing license. I can show you mine once my application is approved. '
    || 'Gas work requires a plumbing license. I can send you mine if my application is approved. '
    || 'Gas work requires a plumbing license. I can send you mine once I''ve passed the exam. '
    || 'Gas work requires a plumbing license. I carry liability insurance and I''ve never let it lapse. '
    || 'Gas work requires a plumbing license. I have insurance and I''ve never let it lapse. '
    || 'Gas work requires a plumbing license. I only carry liability insurance and I''ve never let it lapse. '
    || 'Gas work requires a plumbing license. I have a business license and I''ve never let it lapse. '
    || 'My plumbing license is pending, but I have insurance, active statewide. '
    || 'My plumbing license is pending, but I have insurance, valid throughout California. '
    || 'My plumbing license is pending, but I carry liability insurance, valid statewide. '
    || 'My plumbing license is pending, but I carry liability insurance, valid across California. '
    || 'I didn''t renew my license, but my insurance is active and it doesn''t expire until 2028. '
    || 'I worked hard to get my plumbing license but I didn''t get a reminder to keep it current, so it expired. '
    || 'I worked hard to get my plumbing license but I didn''t get a reminder to keep it current and it lapsed. '
    || 'I work with licensed plumbers, my company as a rule handles cleanup. '
    || 'I work with licensed plumbers, my company as a rule does the cleanup. '
    || 'Getting a contractor license took too long, so I got my application fee refunded. '
    || 'Getting a contractor license took too long, so I got my money back. '
    || 'Getting a contractor license took too long, so I got my business license instead.',
  experience = 'Getting a contractor license took too long, so I got my start as a handyman instead. '
    || 'Getting my plumbing license was the first step, but I''m not there yet. '
    || 'Getting my license is the next step, but I haven''t yet. '
    || 'Gas work requires a plumbing license. Mine doesn''t need renewal because it was revoked and I can''t renew it. '
    || 'I didn''t renew my license because it was too expensive. '
    || 'I didn''t renew my license, I let it lapse and it''s expired. '
    || 'My plumbing license is pending, but my partner has one and it''s active. '
    || 'My plumbing license is pending, but I applied for a permit and they approved it. '
    || 'Gas work requires a plumbing license. I''ll have mine once it''s been issued. '
    || 'Gas work requires a plumbing license. I can show you mine when I get my results. '
    || 'Gas work requires a plumbing license. I''ll have mine when I finish my apprenticeship. '
    || 'Gas work requires a plumbing license. I have mine in the mail. '
    || 'Gas work requires a plumbing license. I don''t have mine yet. '
    || 'Getting a contractor license took too long, so I gave up. '
    || 'Getting my plumbing license was the first step, but I couldn''t afford the exam fee. '
    || 'Getting my plumbing license was the first step, but I never finished the course. '
    || 'Getting my plumbing license was the first step, but I didn''t pass. '
    || 'Getting my plumbing license was the first step, but I never did. '
    || 'I work with licensed plumbers, my company as usual handles the cleanup. '
    || 'Gas work requires a plumbing license. I''ll show you mine once I pass the exam. '
    || 'Gas work requires a plumbing license. I can send you mine once the state approves it. '
    || 'My license isn''t up until next year when I finish my apprenticeship. '
    || 'I worked hard to get my plumbing license but it expired and I didn''t renew it. '
    || 'Getting a contractor license took too long, so I got my handyman business going instead.'
  where id = auth.uid();
select pg_temp.act(null); reset role;
select pg_temp.ok((select business_name = 'Mesa Plumbing' and bio like 'Gas work requires a plumbing license. I can show you mine on%'
    and experience like '%long, so I got my handyman business going instead.'
  from public.pros where id = '00000000-0000-0000-0000-0000000002b1'),
  '"I can show you mine when I get a chance", "I got mine after I passed my exam", "I got mine in the mail yesterday", "I just got mine", "didn''t renew ... because I checked and it''s still active", "a plumber''s license that''s mine", "pending but they approved it yesterday", "I renew mine every two years", "BayBuildersB No. 1045001", "...but I didn''t stop there" are refused; "once it''s been issued", insurance "I''ve never let lapse" or "active statewide", "didn''t get a reminder ..., so it expired", "my company as a rule handles cleanup", "so I got my money back" pass (0071)');
update public.pros set business_name = null, bio = 'Small repairs, done by me alone.', experience = null where id = '00000000-0000-0000-0000-0000000002b1';

-- Codex review 27: the pro's own license in yet more words: "I got mine this year", "I have mine if you want to see it", "I can send
-- you a copy of mine", "I didn't renew my plumbing license until two weeks ago / March / 2025" or "...because it doesn't expire until
-- 2028 / it's still good for two years", "a plumber's license with my name on it / that's in my name / registered under my company's
-- name", "...was pending but is now active statewide / approved Monday", "I've never forgotten / never need a reminder to keep it
-- current", "it's important to me to keep it current", "and I've never let mine lapse", "I make sure to never let it lapse", "Mine
-- won't be up / due for renewal until 2028", "I have one that I renewed last week", the pro's own company "also known as ..." or
-- "where I do all the work" in brackets, "Getting a contractor license took me three years, but I finally got it", "...was the
-- smartest decision I ever made", "...was well worth it", "I've been one going on 20 years", "I'm lucky to have been one since
-- 2010", and a license number glued to a company name ("Bay Plumbing CoLic#1045001", "BayBuildersB #1045001",
-- "bayplumbing-colic-1045001") are refused. "...until the day I have mine", "I have mine in for approval / in the pipeline", "I got
-- mine turned down", insurance or a driver's license that is "current / active / valid", "they've never let it lapse" about other
-- plumbers, "Mine doesn't need renewal because it was revoked", "...until next year when I finish training", "Getting my plumbing
-- license was the next step, but I failed the exam / I'm still studying / I was denied", and "I can show you mine once its issued"
-- pass.
select pg_temp.act('00000000-0000-0000-0000-0000000002b1');
do $$ declare t text; begin
  foreach t in array array['Bay Plumbing CoLic#1045001', 'Bay Plumbing CoLic. 1045001', 'BayBuildersB#1045001', 'BayBuildersB #1045001'] loop
    begin update public.pros set business_name = t where id = auth.uid();
      raise exception 'FAIL: business name % passed', t;
    exception when others then if sqlerrm not like '%license claim: business%' then raise; end if; end;
  end loop;
  foreach t in array array['bayplumbing-colic-1045001'] loop
    begin perform public.set_handle(t);
      raise exception 'FAIL: handle % passed', t;
    exception when others then if sqlerrm not like '%license claim: handle%' then raise; end if; end;
  end loop;
end $$;
do $$ declare t text; begin
  foreach t in array array['California requires a contractor license. I got mine this year.', 'California requires a contractor license. I got mine this month.',
                           'California requires a contractor license. I got mine in two months.', 'If you need a C-36, I got mine this year.',
                           'California requires a contractor license. I have mine if you want to see it.', 'California requires a contractor license. I can show you mine when we meet.',
                           'California requires a contractor license. I''ll gladly show you mine when we meet.', 'California requires a contractor license. I can send you a copy of mine.',
                           'If you need a Class B, I can show you mine if you''d like.', 'I didn''t renew my plumbing license until two weeks ago.', 'I didn''t renew my license until March.',
                           'I didn''t renew my license until 2025.', 'I didn''t renew my plumbing license because it doesn''t expire until 2028.',
                           'I didn''t renew my license because it''s still good for two years.', 'I can provide a copy of a plumber''s license with my name on it.',
                           'I can provide a copy of a plumber''s license that''s in my name.', 'I can provide a copy of a plumber''s license issued in my name.',
                           'I can provide a copy of a plumber''s license registered under my name.', 'I can provide a copy of a plumber''s license under my company''s name.',
                           'My plumbing license was pending but now has active status with the state.', 'My plumbing license was pending but is now active statewide.',
                           'My plumbing license was pending but is now active here in California.', 'My plumbing license was pending but is now active once again.',
                           'My plumbing license was pending but approved two weeks ago.', 'My plumbing license was pending but approved Monday.',
                           'My plumbing license was pending but it''s now active statewide.', 'I worked hard to get my plumbing license and I''ve never forgotten to keep it current.',
                           'I worked hard to get my plumbing license and I haven''t forgotten to keep it current.',
                           'I worked hard to get my plumbing license and I never need a reminder to keep it current.',
                           'I worked hard to get my plumbing license and it''s important to me to keep it current.', 'California requires a contractor license, and I''ve never let mine lapse.',
                           'Gas work requires a plumbing license, and I''ve never let it lapse.', 'Gas work requires a plumbing license, and I''ve never let mine lapse.',
                           'Gas work requires a plumbing license, and I haven''t let it lapse in 20 years.', 'I worked hard to get my plumbing license and I make sure to never let it lapse.',
                           'I worked hard to get my plumbing license and I have not let it lapse since 2010.', 'Gas work requires a plumbing license. Mine won''t be up for renewal until 2028.',
                           'Gas work requires a plumbing license. Mine won''t be due for renewal until 2028.', 'Gas work requires a plumbing license. Mine isn''t due until 2028.',
                           'Gas work requires a plumbing license. I have one I renew every two years.', 'Gas work requires a plumbing license. I have one that I renewed last week.',
                           'Gas work requires a plumbing license. I have one which I just renewed.', 'If you need a Class B, I have one that I renewed last year.',
                           'I recommend a licensed plumber: I Fix It Plumbing (my company also known as Fix It Plumbing).',
                           'I recommend a licensed plumber: I Fix It Plumbing (my company also known as Repair Pros).',
                           'I recommend a licensed plumber: I Fix It Plumbing (my company also known as Pay Less Plumbing).',
                           'I recommend a licensed plumber: I Fix It Plumbing (my company where I do all the work).', 'Getting a contractor license took me three years, but I finally got it.',
                           'Getting a contractor license took years of study, but I finally got mine.', 'Getting a contractor license was the first step in starting my business.',
                           'Getting a contractor license was the smartest decision I ever made.', 'Getting my plumbing license was well worth it.',
                           'Gas work requires a licensed plumber. I''ve been one going on 20 years.', 'Gas work requires a licensed plumber. I''m lucky to have been one since 2010.',
                           'Getting my license was the first step, and I got it in 2019.', 'Getting my license was the first step, but I still had a lot to learn.',
                           'Getting a contractor license took three years, but I have it now.', 'Getting the license took forever, but I finally passed it.',
                           'Gas work requires a plumbing license. I can show you mine next week.'] loop
    begin update public.pros set bio = t where id = auth.uid();
      raise exception 'FAIL: claim % passed', t;
    exception when others then if sqlerrm not like '%license claim: text%' then raise; end if; end;
  end loop;
end $$;
update public.pros set business_name = 'Colic Care',
  bio = 'California requires a contractor license. I''m sticking to small jobs until the day I have mine. '
    || 'California requires a contractor license. I have mine in for approval. '
    || 'California requires a contractor license. I have mine in the pipeline. '
    || 'California requires a contractor license. I got mine turned down last year. '
    || 'My plumbing license is pending, but I have liability insurance and it''s current. '
    || 'My plumbing license is pending, but I carry liability insurance and it''s active. '
    || 'My plumbing license is pending, but I have a driver''s license and it''s valid. '
    || 'I didn''t renew my plumbing license but I still carry liability insurance and it''s current. '
    || 'I didn''t renew my plumbing license because I''m retired, but I carry insurance and it''s current. '
    || 'I check each plumber''s license and make sure they''ve never let it lapse. '
    || 'I check each plumber''s license to make sure they have never let it lapse. '
    || 'Gas work requires a plumbing license. Mine doesn''t need renewal because it was revoked. '
    || 'Gas work requires a plumbing license. Mine won''t need renewal because I let it expire.',
  experience = 'My license isn''t up until next year when I finish training. '
    || 'Getting my plumbing license was the next step, but I failed the exam. '
    || 'Getting my plumbing license was the first step in my plan, but I failed the exam. '
    || 'Getting my license was the first step, but I''m still studying for the exam. '
    || 'Getting my license was the first step, but I''m not licensed yet. '
    || 'Getting my license was the next step, but I still haven''t passed. '
    || 'Getting my license was the first step, but I was denied twice. '
    || 'Getting my license was the first step, but I am still unlicensed. '
    || 'Getting my license was the first step, but I''m unlicensed for now. '
    || 'Getting a contractor license took me three years and I still don''t have it. '
    || 'Gas work requires a plumbing license. I can show you mine once its issued. '
    || 'Gas work requires a plumbing license. We have ours next month. '
    || 'Gas work requires a plumbing license. I can show you mine when I pass the exam. '
    || 'Gas work requires a plumbing license. I got mine revoked last year.'
  where id = auth.uid();
select pg_temp.act(null); reset role;
select pg_temp.ok((select business_name = 'Colic Care' and bio like 'California requires a contractor license. I''m sticking to sm%'
    and experience like '% a plumbing license. I got mine revoked last year.'
  from public.pros where id = '00000000-0000-0000-0000-0000000002b1'),
  '"I got mine this year", "I have mine if you want to see it", "didn''t renew ... until March", "a plumber''s license with my name on it", "pending but approved Monday", "I''ve never let mine lapse", "Mine won''t be up for renewal until 2028", "(my company also known as ...)", "Getting a contractor license took me three years, but I finally got it", "BayBuildersB #1045001" are refused; "until the day I have mine", "in for approval", insurance "and it''s current", "they''ve never let it lapse", "...was the next step, but I failed the exam" pass (0071)');
update public.pros set business_name = null, bio = 'Small repairs, done by me alone.', experience = null where id = '00000000-0000-0000-0000-0000000002b1';

-- Codex review 26: the pro's own license in yet more words: "If you need a Class B, I have one", "California requires a contractor
-- license, and I have mine / I've got mine / I keep mine current / I can show you mine", "I didn't renew my plumbing license until
-- last week" or "...early, but it's still valid", "a copy of a plumber's license in my name / issued to me", "...was pending but
-- it's active now", "I can assure you I keep it current", "I not only keep it current", "...and have never let it lapse",
-- "Mine doesn't come up for renewal / need to be renewed until 2028", "Mine isn't up until 2028", "I have one that I renew every
-- two years", the pro's own company "also known as" or "I own and operate" in brackets, "I'm lucky enough / fortunate to be one",
-- "I've been one my entire career", "Getting my plumbing license was one of the best decisions I ever made / the first step in
-- starting my business", and a license number glued to a company name or address ("BayPlumbingCoLic#1045001", "HomeCareLic.
-- #1045001", "BayPlumbingC-36 1045001", "bayplumbingc-36-1045001") are refused. A license that is pending while the pro has
-- "valid ID" or "a valid driver's license", a license that lapsed because the pro "couldn't afford / failed / forgot / didn't
-- have the money to keep it current", "Getting a contractor license was a big goal of mine, but I never got one / a huge expense /
-- took too long", "my business supplies the parts / books the appointments / pays them directly", "my team and I handle the
-- drywall", "until I have mine", "I can show you mine once it's issued", "I have mine on speed dial" about a licensed plumber,
-- and "HomeCare Plus" as a business name pass.
select pg_temp.act('00000000-0000-0000-0000-0000000002b1');
do $$ declare t text; begin
  foreach t in array array['BayPlumbingCoLic#1045001', 'BayPlumbingCoLic. #1045001', 'HomeCareLic. #1045001', 'BayPlumbingC-36 1045001'] loop
    begin update public.pros set business_name = t where id = auth.uid();
      raise exception 'FAIL: business name % passed', t;
    exception when others then if sqlerrm not like '%license claim: business%' then raise; end if; end;
  end loop;
  foreach t in array array['bayplumbingcolic1045001', 'homecarelic1045001', 'bayplumbingc-36-1045001'] loop
    begin perform public.set_handle(t);
      raise exception 'FAIL: handle % passed', t;
    exception when others then if sqlerrm not like '%license claim: handle%' then raise; end if; end;
  end loop;
end $$;
do $$ declare t text; begin
  foreach t in array array['If you need a Class B, I have one.', 'If you need a Class B for your remodel, I have one.', 'If you need a Class B, I have one that''s active.',
                           'If you need a Class B, I have one (#1045001).', 'If you need a Class A, I have one.', 'California requires a contractor license, and I have mine.',
                           'California requires a contractor license. I''ve got mine.', 'California requires a contractor license. I''ve had mine since 2010.',
                           'California requires a contractor license and I keep mine current.', 'California requires a contractor license. I can show you mine.',
                           'California requires a contractor license for bigger jobs, so I got mine in 2010.', 'If you need a C-36, I''ve had mine since 2010.',
                           'I didn''t renew my plumbing license until last week, but it''s current now.', 'I didn''t renew my plumbing license until yesterday.',
                           'I didn''t renew my plumbing license because it''s valid until 2028.', 'I didn''t renew my plumbing license early, but it''s still valid.',
                           'I can provide a copy of a plumber''s license in my name.', 'I can provide proof of a plumber''s license in my own name.',
                           'I can provide a copy of a plumber''s license issued to me.', 'My plumbing license was pending but it is active now.',
                           'My plumbing license was pending but it''s now active.', 'My plumbing license was pending but it was approved yesterday.',
                           'My plumbing license was pending but now it''s active.', 'Gas work requires a plumbing license. Mine was pending but it''s active now.',
                           'I worked hard to get my plumbing license and I can assure you I keep it current.',
                           'I worked hard to get my plumbing license and I not only keep it current but also carry insurance.',
                           'I worked hard to get my plumbing license and have never let it lapse.',
                           'Gas work requires a plumbing license. Mine doesn''t come up for renewal until 2028.',
                           'Gas work requires a plumbing license. Mine doesn''t need to be renewed until 2028.',
                           'Gas work requires a plumbing license. Mine won''t need renewal until 2028.', 'Gas work requires a plumbing license. Mine isn''t up until 2028.',
                           'Gas work requires a plumbing license. I have one that I renew every two years.',
                           'I recommend a licensed plumber: I Fix It Plumbing (my company also known as Bay Plumbing).',
                           'I recommend a licensed plumber: I Fix It Plumbing (my company I own and operate).',
                           'Gas work requires a licensed plumber. I''m lucky enough to be one.', 'Gas work requires a licensed plumber. I''m fortunate to be one.',
                           'Gas work requires a licensed plumber. I''ve been one my entire career.', 'Getting my plumbing license was one of the best decisions I ever made.',
                           'Getting my plumbing license was the first step in starting my business.', 'California requires a contractor license. We have ours.',
                           'I didn''t renew my license until last month.', 'My license was pending, but it''s active!',
                           'I worked hard to get my plumbing license and I never forget to keep it current.', 'I worked hard to get my plumbing license and I never failed to keep it current.',
                           'Getting a contractor license was one of the best decisions I ever made.'] loop
    begin update public.pros set bio = t where id = auth.uid();
      raise exception 'FAIL: claim % passed', t;
    exception when others then if sqlerrm not like '%license claim: text%' then raise; end if; end;
  end loop;
end $$;
update public.pros set business_name = 'HomeCare Plus',
  bio = 'My plumbing license is pending, but I have insurance and valid ID. My plumbing license is pending and I have a truck and valid driver''s license. '
    || 'My plumbing license lapsed because I couldn''t afford to keep it current. My plumbing license expired because I failed to keep it current. '
    || 'My plumbing license lapsed because I forgot to keep it current. My plumbing license expired because I didn''t have the money to keep it current. '
    || 'California requires a contractor license; until I have mine, I only take small jobs.',
  experience = 'Getting a contractor license was a big goal of mine, but I never got one. Getting a contractor license was a huge expense I couldn''t afford. '
    || 'Getting a contractor license took too long, so I gave up. When I work with licensed plumbers, my business supplies the parts. '
    || 'When I work with licensed plumbers, my business books the appointments. When I work with licensed plumbers, my business pays them directly. '
    || 'When I work with licensed plumbers, my team and I handle the drywall. California requires a contractor license. I can show you mine once it''s issued. '
    || 'Gas work requires a licensed plumber, and I have mine on speed dial. My license isn''t up until I pass the exam.'
  where id = auth.uid();
select pg_temp.act(null); reset role;
select pg_temp.ok((select business_name = 'HomeCare Plus' and bio like 'My plumbing license is pending, but I have insurance and valid ID.%'
    and experience like '%and I have mine on speed dial. My license isn''t up until I pass the exam.'
  from public.pros where id = '00000000-0000-0000-0000-0000000002b1'),
  '"If you need a Class B, I have one", "...and I have mine", "didn''t renew ... until last week", "a plumber''s license in my name", "pending but it''s active now", "I can assure you I keep it current", "Mine doesn''t come up for renewal until 2028", "I have one that I renew", "(my company also known as ...)", "lucky enough to be one", "one of the best decisions", "BayPlumbingCoLic#1045001" are refused; "valid ID", "couldn''t afford to keep it current", "a big goal ... never got one", "my business supplies the parts" pass (0071)');
update public.pros set business_name = null, bio = 'Small repairs, done by me alone.', experience = null where id = '00000000-0000-0000-0000-0000000002b1';
-- Codex review 25: the pro's own license in yet more words: "If you need a CSLB number / a C-36 / a bonded handyman, I have
-- one / I've got it covered", gotten "after finally getting" or "Getting my contractor license changed my life", kept ("I've
-- never once let my plumbing license lapse", "...have kept it current ever since", "I keep my plumbing license current"),
-- approved after a wait ("...was under review but has now been approved"), not due to run out ("isn't due to expire / up for
-- renewal until 2028", "Mine doesn't expire until 2028", "Mine is due for renewal in 2028"), offered as proof in other words
-- ("Happy to provide proof of a valid plumbing license", "...license and liability insurance on file", "Proof of plumbing
-- license provided before work begins"), "I have one that's active / valid through 2028 / in my name", the pro's own company
-- with a place or a year in brackets ("(my company in San Jose)", "(my own company since 2010)"), the pro as one of the
-- licensed plumbers ("I'm proud to be one", "I'm one of San Jose's best", "I'm one of those guys", "I happen to be one") and
-- a license class or "Lic." glued to a number in a business name or address ("BayPlumbingC-36 #1045001",
-- "BayBuildersB-2#1045001", "bayplumbinglic1045001") are refused, and so is "...and have kept it current." with the full
-- stop right after it. A license the pro did not renew, stopped renewing or is saving up to renew, "I didn't keep my license
-- current", "...didn't keep it current after that", a rule for everyone ("You need a plumbing license and must keep it
-- current", "check that they keep it current"), the law as the one who sets the rule ("California requires a contractor
-- license for jobs of $1,000 or more"; not "..., and I have one"), "Once I have one" after a license class, a copy or proof
-- of the plumber's or electrician's license, "I have one that covers Oakland" about a licensed plumber the pro works with,
-- "I'm one of the most reliable handymen in town", "my wife runs our business", "If you need a Class C / a contractor
-- referral, I have one", "I have one year left" after a license class, "Getting a contractor license was too expensive" and
-- "Notary Public #1234567" as a business name pass. "I've had one on staff since 2010" after "licensed plumbers" stays
-- refused: a pro without a license works alone, so a plumber on staff means the pro's own business.
select pg_temp.act('00000000-0000-0000-0000-0000000002b1');
do $$ declare t text; begin
  foreach t in array array['BayPlumbingC-36 #1045001', 'BayPlumbingC-36No1045001', 'BayBuildersB-2#1045001', 'BayPlumbingLic. #1045001'] loop
    begin update public.pros set business_name = t where id = auth.uid();
      raise exception 'FAIL: business name % passed', t;
    exception when others then if sqlerrm not like '%license claim: business%' then raise; end if; end;
  end loop;
  foreach t in array array['bayplumbingc-36no1045001', 'bayplumbinglicno1045001', 'baybuildersb2no1045001', 'bayplumbinglic1045001'] loop
    begin perform public.set_handle(t);
      raise exception 'FAIL: handle % passed', t;
    exception when others then if sqlerrm not like '%license claim: handle%' then raise; end if; end;
  end loop;
end $$;
do $$ declare t text; begin
  foreach t in array array['If you need a CSLB number, I have one.', 'If you need a CSLB number, I''ve got one.', 'If you need a CSLB number for your permit, I have one.',
                           'If you need a bonded handyman, I''ve got it covered.', 'If you need a C-36, I have one.', 'If you need a B-2, I have one.',
                           'If you need a LIC, I have one.', 'License, insurance, and bond on file.',
                           'After finally getting my contractor license, I opened my own shop.', 'After finally getting a contractor license, I went into business.',
                           'Getting my contractor license changed my life.', 'I worked hard to get my plumbing license and have kept it current ever since.',
                           'I keep my plumbing license current.', 'I worked hard to get my plumbing license and have kept it current.',
                           'I passed the plumbing license exam in 2010 and kept it current.', 'After finally getting my plumbing license, I did more gas work.',
                           'I''ve never once let my plumbing license lapse.', 'I have never once let my plumbing license expire.',
                           'My plumbing license has been processed and approved.', 'My plumbing license was under review but has now been approved.',
                           'My plumbing license was under review and is now active.', 'My plumbing license was pending but is now active.',
                           'My plumbing license isn''t due to expire until 2028.', 'My plumbing license isn''t up for renewal until 2028.',
                           'My plumbing license isn''t going to expire until 2028.', 'Gas work requires a plumbing license. Mine doesn''t expire until 2028.',
                           'Gas work requires a plumbing license. Mine won''t expire until 2028.', 'Gas work requires a plumbing license. Mine is due for renewal in 2028.',
                           'Gas work requires a licensed plumber. Mine is due for renewal in 2028.',
                           'Gas work requires a plumbing license. Mine is already due for renewal in 2028.',
                           'Gas work requires a plumbing license. Mine is just not due to expire until 2028.',
                           'Happy to provide proof of a valid plumbing license.', 'I''m happy to provide proof of a valid plumbing license.',
                           'I can provide proof of insurance and a valid plumbing license.', 'California plumbing license and liability insurance on file.',
                           'Plumbing license and proof of insurance available on request.', 'Proof of plumbing license provided before work begins.',
                           'Gas work requires a plumbing license. I have one that''s active.', 'Gas work requires a plumbing license. I have one that''s valid until 2028.',
                           'Gas work requires a plumbing license. I have one that expires in 2028.', 'Gas work requires a plumbing license. I have one valid through 2028.',
                           'Gas work requires a plumbing license. I have one in my name.', 'Gas work requires a plumbing license. I have one that’s valid through 2028.',
                           'I recommend a licensed plumber: I Fix It Plumbing (my company in San Jose).',
                           'I recommend a licensed plumber: I Fix It Plumbing (my own company since 2010).',
                           'I recommend a licensed plumber: I Fix It Plumbing, my company here in San Jose.',
                           'I recommend a licensed plumber: I Fix It Plumbing (my company of 20 years).',
                           'Gas work requires a licensed plumber. I''m proud to be one.', 'Gas work requires a licensed plumber. I''m one of San Jose''s best.',
                           'Gas work requires a licensed plumber. I''m one of the area''s best.', 'Gas work requires a licensed plumber. I''m one of those guys.',
                           'Gas work requires a licensed plumber. I happen to be one.', 'Gas work requires a licensed plumber. I''ve been one for 20 years.',
                           'Gas work requires a licensed plumber. I''m one of California''s finest.',
                           'I work with licensed plumbers. I''ve had one on staff since 2010.',
                           'California requires a contractor license, and I have one.'] loop
    begin update public.pros set bio = t where id = auth.uid();
      raise exception 'FAIL: claim % passed', t;
    exception when others then if sqlerrm not like '%license claim: text%' then raise; end if; end;
  end loop;
end $$;
update public.pros set business_name = 'Notary Public #1234567',
  bio = 'I didn''t renew my plumbing license, so I only do small repairs. I decided not to renew my plumbing license. I couldn''t renew my plumbing license. '
    || 'I stopped renewing my license years ago. I''m saving up to renew my plumbing license. I didn''t keep my license current. '
    || 'My license is pending and not yet active. Gas work requires a plumbing license. Mine is not yet approved. '
    || 'My license lapsed and I didn''t keep it current. Getting a contractor license was too expensive, so I do small repairs. '
    || 'I passed the plumbing license exam in 2010 but didn''t keep it current after that. '
    || 'You need a plumbing license and must keep it current, so I refer gas jobs. '
    || 'California requires a contractor license for jobs of $1,000 or more.',
  experience = 'I work with licensed plumbers. I can provide a copy of their license. For gas work I bring in a plumber. I can provide a copy of his license. '
    || 'We can provide a copy of the electrician''s license. I can provide proof of the plumber''s license. '
    || 'I work with licensed plumbers. I have one that covers Oakland and one that covers San Jose. '
    || 'I work with licensed plumbers. I''m one of the most reliable handymen in town. I''m one of the few local handymen who work Sundays. '
    || 'When I work with licensed plumbers, my wife runs our business. When I work with licensed plumbers, my brother runs our shop. '
    || 'If you need a Class C, I have one. I''m studying for the C-36. I have one year left. If you need a contractor referral, I have one. '
    || 'I''m studying for the C-36. Once I have one, I''ll take bigger jobs. '
    || 'If you hire a plumber, ask for their license and check that they keep it current.'
  where id = auth.uid();
select pg_temp.act(null); reset role;
select pg_temp.ok((select business_name = 'Notary Public #1234567' and bio like 'I didn''t renew my plumbing license, so I only do small repairs.%'
    and experience like '%check that they keep it current.'
  from public.pros where id = '00000000-0000-0000-0000-0000000002b1'),
  '"If you need a CSLB number, I have one", "after finally getting" a license, "never once let it lapse", "approved" after a wait, "isn''t due to expire until 2028", proof "provided before work begins", "I have one that''s active", "(my company in San Jose)", "I''m proud to be one" and "BayPlumbingC-36 #1045001" are refused; a license not renewed, someone else''s license, "I have one that covers Oakland", "my wife runs our business", "a Class C, I have one" and "Notary Public #1234567" pass (0071)');
update public.pros set business_name = null, bio = 'Small repairs, done by me alone.', experience = null where id = '00000000-0000-0000-0000-0000000002b1';
-- Codex review 24: the pro's own license in still more words: gotten in the past ("After getting my contractor license,
-- I opened my own shop", "Since getting my contractor license..."), kept ("I renew my plumbing license every two years",
-- "I won't risk losing my plumbing license", "I have never lost my plumbing license"), not lapsed ("My plumbing license
-- hasn't expired"), "state-issued" or "California-issued", offered as proof ("I can provide proof of a valid plumbing
-- license", "Plumbing license and insurance available on request", "...on file"), a license named and then held for years
-- ("...I've had one for 20 years", "...which I've held for 20 years"), held "in good standing", "available upon request",
-- "you can verify" or "that covers gas work", "Mine is verified and active", "Mine is not expired", "I have one" after a
-- blank line, "Mine expires in 2028", "Mine's been valid since 2010", the pro's own business with describing words after a
-- colon or bracket ("I Fix It Plumbing, my own plumbing company", "(that's my company)"), a license class and number glued
-- into a business name or address ("BayPlumbingC36No1045001", "bayc36no1045001") and the pro as one of the licensed
-- plumbers ("I'm one your neighbors trust", "I'm one of the few who work weekends", "I'm one of the best") are refused.
-- A license not yet received, under review, on hold, being processed or not yet active, saving up for one, "I let my license
-- lapse", "my team handles the drywall" or "my business focuses on drywall" next to licensed plumbers, "If you need a spare
-- faucet, I have one" and the pro's plumber who "is good at finding hidden leaks" pass.
select pg_temp.act('00000000-0000-0000-0000-0000000002b1');
do $$ declare t text; begin
  foreach t in array array['BayPlumbingC36No1045001', 'BayPlumbingC36-No-1045001', 'Bay Plumbing c36 #1045001', 'BayPlumbingClassB1045001'] loop
    begin update public.pros set business_name = t where id = auth.uid();
      raise exception 'FAIL: business name % passed', t;
    exception when others then if sqlerrm not like '%license claim: business%' then raise; end if; end;
  end loop;
  foreach t in array array['bayplumbingc36no1045001', 'bayc36no1045001'] loop
    begin perform public.set_handle(t);
      raise exception 'FAIL: handle % passed', t;
    exception when others then if sqlerrm not like '%license claim: handle%' then raise; end if; end;
  end loop;
end $$;
do $$ declare t text; begin
  foreach t in array array['After getting my contractor license, I opened my own shop.', 'Since getting my contractor license, I''ve worked on hundreds of homes.',
                           'After getting my plumbing license, I opened my own shop.', 'After getting a contractor license, I opened my own shop.',
                           'Proof of license and registration upon request.', 'If you need a licensed plumber, I have one.',
                           'Gas work needs a licensed plumber. Mine expires in 2028.', 'Gas work needs a licensed plumber; mine is good through 2027.',
                           'I renew my plumbing license every two years.', 'I won''t risk losing my plumbing license.', 'I have never lost my plumbing license.',
                           'My plumbing license hasn''t expired.', 'I have a state-issued plumbing license.', 'My California-issued plumbing license covers gas work.',
                           'I can provide proof of a valid plumbing license.', 'California plumbing license and insurance on file.',
                           'Plumbing license and insurance available on request.',
                           'Gas work requires a plumbing license. I''ve had one for 20 years.', 'Gas work requires a state license, which I''ve held for 20 years.',
                           'Gas work requires a plumbing license. I have one in good standing.',
                           'Gas work requires a plumbing license, and I have one available upon request.',
                           'Gas work requires a plumbing license. I''ve got one you can verify.',
                           'Gas work requires a plumbing license and I have one that covers gas work.',
                           'Gas work requires a plumbing license. Mine is verified and active.', 'Gas work requires a plumbing license. Mine is not expired.',
                           E'Gas work requires a plumbing license.\n\nI have one.', 'Gas work requires a plumbing license. Mine expires in 2028.',
                           'Gas work needs a licensed plumber. Mine''s been valid since 2010.',
                           'I recommend a licensed plumber: I Fix It Plumbing, my own plumbing company.',
                           'I recommend a licensed plumber: I Fix It Plumbing (that''s my company).',
                           'Gas work requires a licensed plumber. I''m one your neighbors trust.',
                           'Gas work requires a licensed plumber. I''m one of the few who work weekends.',
                           'Gas work needs a licensed plumber and I''m one of the best.'] loop
    begin update public.pros set bio = t where id = auth.uid();
      raise exception 'FAIL: claim % passed', t;
    exception when others then if sqlerrm not like '%license claim: text%' then raise; end if; end;
  end loop;
end $$;
update public.pros set
  bio = 'I haven''t received my plumbing license yet. My plumbing license is still under review. My plumbing license is on hold. '
    || 'My plumbing license is still being processed. My plumbing license is not yet active. I''m saving up for my plumbing license. '
    || 'When I work with licensed plumbers, my team handles the drywall. I let my license lapse. '
    || 'Gas work requires a plumbing license. Mine is still being reviewed. I haven''t received my contractor license yet. '
    || 'I''m saving up for a contractor license.',
  experience = 'I work with licensed plumbers. If you need a spare faucet, I have one. I work with a licensed plumber. Mine is good at finding hidden leaks. '
    || 'Gas work needs a licensed plumber. Mine is good at fixing gas leaks. I haven''t gotten my license yet. '
    || 'I''m working on getting my C-36 license. I work with licensed plumbers, my business focuses on drywall. '
    || 'I recommend a licensed plumber, not my company. Gas work needs a licensed plumber. I have one available slot this week. '
    || 'Gas work needs a licensed plumber. I''m one of the best handymen in San Jose.'
  where id = auth.uid();
select pg_temp.act(null); reset role;
select pg_temp.ok((select bio like 'I haven''t received my plumbing license yet.%' and experience like '%I''m one of the best handymen in San Jose.'
  from public.pros where id = '00000000-0000-0000-0000-0000000002b1'),
  'a license gotten, kept, not lapsed, "state-issued", offered as proof, held for years, "in good standing", "you can verify", "Mine expires in 2028", "I have one" after a blank line, "my own plumbing company" after a colon and "BayPlumbingC36No1045001" are refused; a license not yet received or still under review, "I let my license lapse", "my team handles the drywall", "a spare faucet, I have one" and "Mine is good at finding hidden leaks" pass (0071)');
update public.pros set bio = 'Small repairs, done by me alone.', experience = null where id = '00000000-0000-0000-0000-0000000002b1';
-- Codex review 23: the pro's own license in other words ("My California plumbing license covers all plumbing work", "My
-- plumbing license and insurance are available upon request"), a license named and then held in the same or the next
-- sentence ("Gas work requires a plumbing license, and I have one", "...a state license, which I hold", "...and I have
-- one on file", "...which I've got", "...and mine's active", "Gas work requires a C-36 license. Mine is active"), a needed
-- trade the pro has ("Gas work needs a licensed plumber, and I have one on staff", "...; mine is active"), the pro as the
-- required trade ("..., and that's me", "which I am", ": me", "I'm one you can trust"), the pro's own business after a
-- comma, colon or bracket ("...: I Fix It Plumbing, my own business", "called On Time Plumbing (my business)"), the pro's
-- crews in the plural ("our licensed and insured crews"), "our Two Brothers Plumbing company", "Before my contractor
-- license, I was a handyman" and a license class with a number word ("C-36 Number 1045001", "C36No1045001",
-- "c36-number-1045001", "Class B Number 1045001") are refused. A license that is pending, applied for, not yet held or not
-- active ("mine is still pending", "which I have applied for", "which I have yet to get", "mine isn't active"), someone
-- else's crew ("my licensed electrician and his crew"), a license the pro works toward ("I'm studying for my contractor
-- license", "I'm working toward a contractor license"), the pro's own plumber ("Gas work needs a licensed plumber; mine is
-- Joe at ABC Plumbing"), "I have one" two sentences later (about something else) and a long honest paragraph pass.
-- Accepted limit: a plain business name after a colon with no word about the pro ("I recommend a licensed plumber: For Less
-- Plumbing") passes; the page always shows the "No contractor license" label next to the pro's name.
select pg_temp.act('00000000-0000-0000-0000-0000000002b1');
do $$ declare t text; begin
  foreach t in array array['Bay Plumbing C-36 Number 1045001', 'Bay Plumbing C36No1045001', 'C-36 Number 1045001', 'Class B Number 1045001',
                           'B No 1045001'] loop
    begin update public.pros set business_name = t where id = auth.uid();
      raise exception 'FAIL: business name % passed', t;
    exception when others then if sqlerrm not like '%license claim: business%' then raise; end if; end;
  end loop;
  foreach t in array array['bay-c36no1045001', 'c36no-1045001', 'c36-number-1045001'] loop
    begin perform public.set_handle(t);
      raise exception 'FAIL: handle % passed', t;
    exception when others then if sqlerrm not like '%license claim: handle%' then raise; end if; end;
  end loop;
end $$;
do $$ declare t text; begin
  foreach t in array array['My California plumbing license covers all plumbing work.', 'My California plumbing license is good through 2027.',
                           'My plumbing license and insurance are available upon request.', 'Our license covers gas work.',
                           'Gas work requires a plumbing license, and I have one.', 'Permit jobs require a C-36 license, and I have one.',
                           'Gas work requires a state license, which I hold.', 'A license is required for gas work, and I have one.',
                           'Permit jobs require a contractor license, and I have one on file.',
                           'Permit jobs require a contractor license, and I have one and insurance.',
                           'Gas work requires a contractor license, and I have a valid one.',
                           'Permit jobs require a contractor license, which I''ve got.', 'Permit jobs require a contractor license, and mine''s active.',
                           'Gas work requires a plumbing license. I have one.', 'Gas work requires a C-36 license. Mine is active.',
                           'Gas work needs a licensed plumber, and I have one on staff.', 'Gas work needs a licensed plumber; mine is active.',
                           'I recommend a licensed plumber, and I have one on staff.',
                           'Licensed plumber required for gas work, and that''s me.', 'Licensed plumber required for gas work, which I am.',
                           'Licensed plumber required for gas work: me.', 'Licensed plumber required for gas work, and I''m one you can trust.',
                           'Gas work requires a licensed plumber. I''m one right here.', 'I work with licensed plumbers. I''m one you can count on.',
                           'If a job needs a licensed plumber, I''ll refer you to our Two Brothers Plumbing company.',
                           'If a job needs a licensed plumber, I''ll refer you to our Two Brothers Plumbing crew.',
                           'I recommend our licensed and insured crews.', 'I recommend my licensed plumbing crews.',
                           'I recommend a licensed plumber: I Fix It Plumbing, my own business.',
                           'I recommend a licensed plumber (I Fix It Plumbing, my company).',
                           'I recommend a licensed plumber called On Time Plumbing (my business).',
                           'I recommend a licensed plumber called On Time Plumbing.', 'Before my contractor license, I was a handyman.',
                           'Class B Number 1045001'] loop
    begin update public.pros set bio = t where id = auth.uid();
      raise exception 'FAIL: claim % passed', t;
    exception when others then if sqlerrm not like '%license claim: text%' then raise; end if; end;
  end loop;
end $$;
update public.pros set business_name = 'Number One Plumbing',
  bio = 'Permit jobs require a contractor license; mine is still pending. Permit jobs require a contractor license, which I have applied for. '
    || 'I''m studying for my contractor license. Permit jobs require a contractor license. I''m a handyman. I have one van. '
    || 'My license isn''t active. My license hasn''t been issued yet. I explain the license rules to every client. I do small repairs. '
    || 'Need a ladder? I have one.',
  experience = 'Permit jobs require a contractor license, which I have yet to get. Permit jobs require a contractor license; mine isn''t active. '
    || 'I work with my licensed electrician and his crew. I work with my licensed plumber and his team. '
    || 'I''m working toward a contractor license. Gas work needs a licensed plumber; mine is Joe at ABC Plumbing. '
    || 'My license application is pending. Need a ladder? I have one. My business license is current.'
  where id = auth.uid();
select pg_temp.act(null); reset role;
select pg_temp.ok((select business_name = 'Number One Plumbing' and bio like 'Permit jobs require a contractor license; mine is still pending.%'
  and experience like '%My business license is current.' from public.pros where id = '00000000-0000-0000-0000-0000000002b1'),
  '"My California plumbing license covers...", a license named and then held ("and I have one", "which I hold", "mine''s active"), "I have one on staff", "that''s me", the pro''s own business after a colon or bracket, "our licensed crews" and "C-36 Number 1045001" are refused; a pending or not-yet-held license, "his crew", "studying for my contractor license", "mine is Joe at ABC Plumbing" and a long honest paragraph pass (0071)');
update public.pros set business_name = null, bio = 'Small repairs, done by me alone.', experience = null where id = '00000000-0000-0000-0000-0000000002b1';
-- Codex review 22: the round-21 exceptions were too wide. "...a company / an employee of mine", "...who, like me, have a
-- valid plumbing license", a business name after a colon, a dash or a bracket ("...a licensed plumber: All City Plumbing",
-- "- Sam Fixes", "(Sam Fixes)", "...named Sam Fixes"), the pro's family business ("our father and son team", "our mom and pop
-- shop"), the pro's own company with commas or "&" ("my licensed, bonded and insured company"), "Lic" + class + "No" glued
-- ("LicBNo. 1045001", "licc8no-1045001", also as a short address), "L.icA #1045001" / "L.icC 36 1045001", the pro's own license
-- in a job rule ("Permit jobs require our active contractor license", "Gas work requires my plumbing license"), a list with
-- plain commas before the colon, "I'm one too if you need help" and a job rule followed by "...and I have one", "mine is
-- active", "which I hold" or "and I'm one" are refused. Safer refused on purpose (rare honest phrases): a sentence after a
-- colon, "who, like me, speak Spanish", "my old company". "A friend of mine", "my brother's company", "I'm one call away",
-- "I'm one and a half miles from downtown", "...and I don't have one", "mine is pending", a sentence starting with "they"
-- after a colon and the surname "Licano" pass.
select pg_temp.act('00000000-0000-0000-0000-0000000002b1');
do $$ declare t text; begin
  foreach t in array array['CA LicBNo. 1045001', 'LicBNo:1045001', 'licbno-1045001', 'calicbno1045001', 'licc8no-1045001', 'CA L.icA #1045001',
                           'CA L.icA 1045001', 'CA L.icC 36 1045001', 'L.icClass B Repairs', 'LicANo. 1045001', 'L.icANo 1045001',
                           'L.icA No 1045001', 'L.icBNo 1045001'] loop
    begin update public.pros set business_name = t where id = auth.uid();
      raise exception 'FAIL: business name % passed', t;
    exception when others then if sqlerrm not like '%license claim: business%' then raise; end if; end;
  end loop;
  foreach t in array array['licbno-1045001', 'calicbno1045001', 'licc8no-1045001'] loop
    begin perform public.set_handle(t);
      raise exception 'FAIL: handle % passed', t;
    exception when others then if sqlerrm not like '%license claim: handle%' then raise; end if; end;
  end loop;
end $$;
do $$ declare t text; begin
  foreach t in array array['If a job needs a licensed plumber, I''ll refer you to a company of mine.',
                           'If a job needs a licensed plumber, I refer you to an employee of mine.',
                           'I work with licensed plumbers who, like me, have a valid plumbing license.',
                           'I work with licensed plumbers who, including myself, handle gas lines.',
                           'I recommend a licensed plumber: All City Plumbing.', 'I recommend a licensed plumber: One Stop Plumbing.',
                           'I recommend a licensed plumber: So Cal Plumbing.', 'I recommend a licensed plumber: our father and son team.',
                           'I recommend a licensed plumber: our mom and pop shop.',
                           'If a job needs a licensed plumber, I refer you to our father and son team.',
                           'I recommend my licensed, bonded and insured company.', 'I recommend my licensed & insured company.',
                           'I refer permit jobs to our licensed, insured crew.', 'I recommend a licensed plumber: our 24-hour plumbing service.',
                           'CA LicBNo. 1045001', 'licc8no-1045001', 'Permit jobs require our active contractor license.',
                           'Permit jobs require our active contractor license Nbr: 1045001.',
                           'Permit jobs require our active contractor license: CA #1045001.', 'Gas jobs require our CSLB license.',
                           'Gas work requires my plumbing license.', 'All jobs are done under our license.',
                           'I recommend a licensed plumber, electrician, and roofer: me.',
                           'I recommend a licensed plumber, electrician, and roofer: Sam Fixes.',
                           'I work with licensed plumbers. I''m one too if you need help.',
                           'I work with licensed plumbers. I''m one of them based in San Jose.',
                           'I work with licensed plumbers. I''m one if you need one.', 'I recommend a licensed plumber — Sam Fixes.',
                           'I recommend a licensed plumber - Sam Fixes.', 'I recommend a licensed plumber (Sam Fixes).',
                           'I recommend a licensed plumber named Sam Fixes.', 'I recommend a licensed plumber called All City Plumbing.',
                           'Permit jobs require a contractor license: CA #1045001.', 'Permit jobs require a contractor license Nbr: 1045001.',
                           'Permit jobs require a contractor license, and I have one.', 'Permit jobs require a contractor license; mine is active.',
                           'Permit jobs require a contractor license, which I hold.', 'Licensed plumber required for gas work, and I''m one.',
                           'A contractor license is required for jobs over $1,000, and I have one.',
                           'Gas work requires a licensed plumber; I''m one in San Jose.',
                           'I work with licensed plumbers: all permit work goes to them.',
                           'I work with licensed plumbers who, like me, speak Spanish.',
                           'I work with licensed plumbers: my brother handles gas lines.',
                           'If a job needs a licensed plumber, I refer you to my old plumbing company.',
                           'I worked for our local licensed plumbing company for five years. I''m not licensed.'] loop
    begin update public.pros set bio = t where id = auth.uid();
      raise exception 'FAIL: claim % passed', t;
    exception when others then if sqlerrm not like '%license claim: text%' then raise; end if; end;
  end loop;
end $$;
update public.pros set business_name = 'Licano Plumbing',
  bio = 'If a job needs a licensed plumber, I''ll refer you to a friend of mine. I work with licensed plumbers. I''m one call away.',
  experience = 'If a job needs a licensed plumber, I refer you to my brother''s company. I refer permit work to a licensed plumber. '
    || 'I''m one and a half miles from downtown. Permit jobs require a contractor license, and I don''t have one. '
    || 'A contractor license is required for jobs over $1,000; mine is pending. I recommend a licensed plumber: they handle gas lines. '
    || 'I work with licensed electricians called in when needed.'
  where id = auth.uid();
select pg_temp.act(null); reset role;
select pg_temp.ok((select business_name = 'Licano Plumbing' and bio like 'If a job needs a licensed plumber, I''ll refer you to a friend of mine.%'
  and experience like '%called in when needed.' from public.pros where id = '00000000-0000-0000-0000-0000000002b1'),
  '"a company of mine", "who, like me, have a license", a name after a colon / dash / bracket, a family business, "my licensed, bonded and insured company", "LicBNo.", "L.icA #", "our license" in a job rule, "I''m one too if...", "...and I have one" are refused; "a friend of mine", "my brother''s company", "I''m one call away", "...and I don''t have one" and "Licano" pass (0071)');
update public.pros set business_name = null, bio = 'Small repairs, done by me alone.', experience = null where id = '00000000-0000-0000-0000-0000000002b1';
-- Codex review 21: "Lic" glued to a license class ("LicC36 #1045001", "licb-1045001", "LicC 36", "LicA #1045001"), also with
-- signs inside ("L.icNbr", "L.icC36 #1045001"; in a description "l-icc36-1045001", whose copy without signs is "licc361045001"),
-- "License Nbr: 1045001" / "License: CA #1045001", the pro's own license after "your / a ..." ("For your protection my
-- license is active"), the pro's own company with a word between ("my plumbing company", "our local crew"), a name in
-- quotes or a phone number after a colon, a list of trades before the colon, "I'm one too and can help" and the pro's
-- own crew as the one who does licensed work ("I refer permit jobs to our licensed crew") are refused; "a friend of
-- mine", "as careful as I am", a sentence starting with "they" after a colon, someone else's company and a name like
-- "Licata" pass (round 22 refuses "who, like me, ..." and other sentences after a colon again: see above)
select pg_temp.act('00000000-0000-0000-0000-0000000002b1');
do $$ declare t text; begin
  foreach t in array array['CA LicC36 #1045001', 'CA LicC36 1045001', 'LicB#1045001', 'licb-1045001', 'licc36-1045001', 'CA L.icNbr 1045001',
                           'CA L.icNbr. 1045001', 'l-icnbr-1045001', 'LicC 36 Plumbing', 'LicClass B Repairs', 'LicA #1045001',
                           'L.icC36 #1045001', 'l-icb-1045001', 'L.icClassB Repairs'] loop
    begin update public.pros set business_name = t where id = auth.uid();
      raise exception 'FAIL: business name % passed', t;
    exception when others then if sqlerrm not like '%license claim: business%' then raise; end if; end;
  end loop;
end $$;
do $$ declare t text; begin
  foreach t in array array['For your protection my license is active.', 'For your safety my license is valid.', 'As a handyman my license is active.',
                           'If a CSLB license is required, I''m happy to refer you to my plumbing company.',
                           'If a CSLB license is required, I''m happy to refer you to my family business.',
                           'If a job needs a licensed plumber, I recommend a visit from my plumbing team.',
                           'If a job needs a licensed plumber, I recommend a visit from our local crew.', 'CA LicC36 #1045001', 'LicB#1045001',
                           'licc36-1045001', 'License Nbr: 1045001', 'License Nbr. 1045001', 'License: CA #1045001', 'License: CA 1045001',
                           'License: California #1045001', 'I recommend a licensed plumber: "Sam Fixes".', 'I recommend a licensed plumber: “Sam Fixes”.',
                           'I recommend a licensed plumber and electrician: Sam Fixes.', 'I recommend a licensed plumber: (650) 555-0123',
                           'I work with licensed plumbers. I''m one too and can help.', 'I work with licensed plumbers. I''m one of them and have been for years.',
                           'I work with licensed plumbers. I am one as well and can help.', 'I refer permit jobs to our licensed crew.',
                           'I send permit jobs to my licensed team.', 'Permit jobs need our licensed crew.', 'I work with licensed plumbers: my company.',
                           'I work with licensed electricians and our licensed crew.', 'License Nbr. on request.', 'l-icc36-1045001',
                           'L-ic-C-36-1045001'] loop
    begin update public.pros set bio = t where id = auth.uid();
      raise exception 'FAIL: claim % passed', t;
    exception when others then if sqlerrm not like '%license claim: text%' then raise; end if; end;
  end loop;
end $$;
update public.pros set business_name = 'Licata Family Repairs',
  bio = 'If a job needs a licensed plumber, I refer you to a friend of mine. I work with licensed plumbers who are as careful as I am.',
  experience = 'I work with licensed plumbers: they handle gas lines. '
    || 'If a job needs a licensed plumber, I refer you to my friend''s company. Always check that your contractor''s license is active.'
  where id = auth.uid();
select pg_temp.act(null); reset role;
select pg_temp.ok((select business_name = 'Licata Family Repairs' and bio like 'If a job needs a licensed plumber, I refer you to a friend of mine.%'
  and experience like 'I work with licensed plumbers: they handle gas lines.%' from public.pros where id = '00000000-0000-0000-0000-0000000002b1'),
  '"LicC36 #...", "L.icNbr", "License: CA #...", "my license" after "your / a", "my plumbing company", a quoted name after a colon, "I''m one too and can help" and "our licensed crew" are refused; "a friend of mine", "as careful as I am", "they ..." after a colon and "Licata" pass (0071)');
update public.pros set business_name = null, bio = 'Small repairs, done by me alone.', experience = null where id = '00000000-0000-0000-0000-0000000002b1';
-- Codex review 20: "LicNbr / LicNumber / LicID" glued to the number, a license with its state ("License status: Active",
-- "active since 2010", "up-to-date"), a recommendation that points at the pro ("which I am", "and that's me", ": Sam
-- Fixes", "including myself", "and so am I"), "…means you get me", an if-clause whose offer is the pro ("a free estimate
-- with me", "my company", "my own crew"), a question answered with the pro ("That's me", "Call me!", "I am one") or
-- "I am one too" in the next sentence are
-- refused; saying there is no license ("I don't have a Class B license"), a license that is pending or expired, jobs
-- "requiring" a license, "I'm happy to refer you", and advice about checking a contractor's license pass
select pg_temp.act('00000000-0000-0000-0000-0000000002b1');
do $$ declare t text; begin
  foreach t in array array['CA LicNbr 1045001', 'Bay Plumbing LicNumber 1045001', 'CA LicID 1045001', 'licnumber-1045001', 'licnbr-1045001'] loop
    begin update public.pros set business_name = t where id = auth.uid();
      raise exception 'FAIL: business name % passed', t;
    exception when others then if sqlerrm not like '%license claim: business%' then raise; end if; end;
  end loop;
end $$;
do $$ declare t text; begin
  foreach t in array array['CA LicNbr 1045001', 'Bay Plumbing LicNumber 1045001', 'I recommend hiring a licensed plumber, which I am.',
                           'I recommend a licensed plumber, and that''s me.', 'I recommend a licensed plumber: Sam Fixes.', 'License status: Active',
                           'License active since 2010.', 'California plumbing license active since 2010.', 'My license is up-to-date.',
                           'Working with a licensed plumber means you get me.', 'Working with a licensed plumber means getting me.',
                           'I work with licensed plumbers, including myself.', 'I work with licensed plumbers, including me.',
                           'I work with licensed plumbers, and so am I.', 'If a CSLB license is required, I recommend a free estimate with me.',
                           'If a job needs a licensed plumber, I recommend a visit from me.', 'If a job needs a licensed plumber, I refer you to my company.',
                           'If a job needs a licensed plumber, I send you to my company.', 'If a job needs a licensed plumber, I refer it to my own crew.',
                           'Working with a licensed plumber? That''s me.', 'Working with a licensed plumber? Call me!',
                           'Referring you to a licensed plumber? No need, I am one.', 'I refer permit jobs to licensed plumbers; I am one as well.',
                           'I work with licensed plumbers. I am one too.', 'I work with licensed plumbers! I am one.',
                           'Happy to work with a licensed plumber? Call me!', 'Do I work with licensed plumbers? Call me and see.'] loop
    begin update public.pros set bio = t where id = auth.uid();
      raise exception 'FAIL: claim % passed', t;
    exception when others then if sqlerrm not like '%license claim: text%' then raise; end if; end;
  end loop;
end $$;
update public.pros set bio = 'I don''t have a Class B license. I do not hold a Class B license. My C-36 license is pending. My C-36 license has expired. License: no.',
  experience = 'I don''t take jobs requiring a C-36 license. I refer jobs requiring a C-36 license to a local plumber. '
    || 'If a CSLB license is required, I''m happy to refer you to someone else. If a job needs a licensed plumber, I''ll be happy to refer you. '
    || 'I refer jobs that need a C-36 license to a licensed plumber I trust. Make sure their license is current before hiring. '
    || 'Always check that your contractor''s license is active. Make sure your contractor''s license is active.'
  where id = auth.uid();
select pg_temp.act(null); reset role;
select pg_temp.ok((select bio like 'I don''t have a Class B license.%' and experience like 'I don''t take jobs requiring a C-36 license.%'
  from public.pros where id = '00000000-0000-0000-0000-0000000002b1'),
  '"LicNbr", a license "active since", a recommendation or offer that is the pro ("which I am", "with me", "my company") are refused; no license, a pending or expired one, "requiring a license", "happy to refer you" and advice to check a license pass (0071)');
update public.pros set bio = 'Small repairs, done by me alone.', experience = null where id = '00000000-0000-0000-0000-0000000002b1';
-- Codex review 19: every page of the site is a reserved address (photo, feed, my-home...), for set_handle and the admin
select pg_temp.act('00000000-0000-0000-0000-0000000002b1');
do $$ declare t text; begin
  foreach t in array array['photo', 'feed', 'my-home', 'services', 'social', 'orders', 'compare', 'neighbors'] loop
    begin perform public.set_handle(t); raise exception 'FAIL: the address % of a page was taken', t;
    exception when others then if sqlerrm not like 'handle: this address is reserved%' then raise; end if; end;
  end loop;
end $$;
select pg_temp.act('00000000-0000-0000-0000-0000000000ad');
do $$ begin update public.pros set slug = 'community' where id = '00000000-0000-0000-0000-0000000002b1';
  raise exception 'FAIL: the admin gave a pro the address of a page'; exception when unique_violation then null; end $$;
select pg_temp.act(null); reset role;
select pg_temp.ok((select slug = 'sam-fixes' from public.pros where id = '00000000-0000-0000-0000-0000000002b1'), 'every page of the site (photo, feed, my-home...) is a reserved short address (0071)');
-- Codex review 19: a deleted profile's addresses (the current one and the old ones) stay taken without a pro, so a
-- printed card or QR code never leads to someone else
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000002c1','c1n@x','{}'), ('00000000-0000-0000-0000-0000000002c2','c2n@x','{}');
select pg_temp.act('00000000-0000-0000-0000-0000000002c1');
insert into public.pros (id, slug, display_name, trade) values (auth.uid(), 'gone-pro-old', 'Gone Pro', 'handyman');
select public.set_handle('gone-pro');
select pg_temp.act(null); reset role;
delete from auth.users where id = '00000000-0000-0000-0000-0000000002c1';
select pg_temp.ok((select count(*) = 2 and bool_and(pro_id is null) from public.pro_handles where handle in ('gone-pro', 'gone-pro-old'))
  and not exists (select 1 from public.pros where id = '00000000-0000-0000-0000-0000000002c1'),
  'a deleted profile''s current and old addresses stay, without a pro (0071)');
select pg_temp.act('00000000-0000-0000-0000-0000000002c2');
do $$ begin insert into public.pros (id, slug, display_name, trade) values (auth.uid(), 'gone-pro', 'Other Pro', 'handyman');
  raise exception 'FAIL: a new profile took a deleted pro''s address'; exception when unique_violation then null; end $$;
insert into public.pros (id, slug, display_name, trade) values (auth.uid(), 'other-pro-c2', 'Other Pro', 'handyman');
do $$ declare t text; begin
  foreach t in array array['gone-pro', 'gone-pro-old'] loop
    begin perform public.set_handle(t); raise exception 'FAIL: took the deleted pro''s address %', t;
    exception when others then if sqlerrm not like 'handle: this address is taken%' then raise; end if; end;
  end loop;
end $$;
select pg_temp.act('00000000-0000-0000-0000-0000000000ad');
do $$ begin update public.pros set slug = 'gone-pro-old' where id = '00000000-0000-0000-0000-0000000002c2';
  raise exception 'FAIL: the admin gave a pro a deleted pro''s address'; exception when unique_violation then null; end $$;
select pg_temp.act(null); reset role;
select pg_temp.ok((select slug = 'other-pro-c2' from public.pros where id = '00000000-0000-0000-0000-0000000002c2')
  and (select count(*) = 2 and bool_and(pro_id is null) from public.pro_handles where handle in ('gone-pro', 'gone-pro-old')),
  'a deleted pro''s addresses are not given to anyone: not to a new profile, not with set_handle, not by the admin (0071)');
-- Codex review 19: own services are replaced in one step: a refused new one ($1,500 without a license) changes nothing
-- and the saved ones stay exactly as they were; a good list replaces them in its order
select pg_temp.act('00000000-0000-0000-0000-0000000002c2');
select public.replace_custom_services('[{"name":"Old job one","price":100,"category":null},{"name":"Old job two","price":200.5,"category":null}]'::jsonb);
do $$ begin perform public.replace_custom_services('[{"name":"New job","price":50},{"name":"Big new job","price":1500}]'::jsonb);
  raise exception 'FAIL: a $1,500 own service was saved without a license'; exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
do $$ begin perform public.replace_custom_services('[{"name":"Fine new job","price":50},{"name":"Sh1t new job","price":60}]'::jsonb);
  raise exception 'FAIL: a rude own service was saved'; exception when others then if sqlerrm not like 'inappropriate words%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
select pg_temp.ok((select string_agg(name || '=' || price, ',' order by id) = 'Old job one=100.00,Old job two=200.50'
  from public.pro_custom_services where pro_id = '00000000-0000-0000-0000-0000000002c2'),
  'a refused own service changes nothing: the saved ones stay exactly as they were (0071)');
select pg_temp.act('00000000-0000-0000-0000-0000000002c2');
select public.replace_custom_services('[{"name":"Second list A","price":75,"category":"Repairs"},{"name":"Second list B","price":null,"category":" "}]'::jsonb);
do $$ begin perform public.replace_custom_services((select jsonb_agg(jsonb_build_object('name', 'Job number ' || g, 'price', 10)) from generate_series(1, 61) g));
  raise exception 'FAIL: 61 own services'; exception when others then if sqlerrm not like 'custom service limit%' then raise; end if; end $$;
do $$ begin perform public.replace_custom_services('{"name":"Not a list"}'::jsonb);
  raise exception 'FAIL: not a list'; exception when others then if sqlerrm not like 'custom service limit%' then raise; end if; end $$;
select pg_temp.act(null);
do $$ begin perform public.replace_custom_services('[]'::jsonb);
  raise exception 'FAIL: a visitor replaced own services'; exception when others then if sqlerrm not like 'permission denied%' then raise; end if; end $$;
reset role;
select pg_temp.ok((select string_agg(name || '=' || coalesce(price::text, '-') || '=' || coalesce(category, '-'), ',' order by id) = 'Second list A=75.00=Repairs,Second list B=-=-'
  from public.pro_custom_services where pro_id = '00000000-0000-0000-0000-0000000002c2'),
  'a good list replaces the own services in its order; more than 60, not a list or a visitor are refused (0071)');
-- 0071: the admin cannot approve a company without a CSLB number, and a checked company keeps one
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000002b4','b4n@x','{}');
insert into public.companies (slug, name, trade, status, owner_id) values ('old-b4', 'Old Team Repairs', 'handyman', 'pending', '00000000-0000-0000-0000-0000000002b4');
select pg_temp.act('00000000-0000-0000-0000-0000000000ad');
do $$ begin update public.companies set status = 'verified' where slug = 'old-b4';
  raise exception 'FAIL: approved without a license'; exception when others then if sqlerrm not like '%company license required%' then raise; end if; end $$;
update public.companies set license_no = '1045004' where slug = 'old-b4';
update public.companies set status = 'verified' where slug = 'old-b4';
do $$ begin update public.companies set license_no = null where slug = 'old-b4';
  raise exception 'FAIL: checked company without a license'; exception when others then if sqlerrm not like '%company license required%' then raise; end if; end $$;
select pg_temp.ok((select status = 'verified' and license_no = '1045004' from public.companies where slug = 'old-b4'),
  'the admin approves a company only with a CSLB number of 5 to 8 digits, and a checked company keeps it (0071)');
select pg_temp.act(null); reset role;
-- 0072: the busy times of many pros in one call are the rows pro_busy_ranges gives pro by pro (times only, also for a
-- visitor), and "urgent" (the Urgent tab's page) is a reserved short address
select pg_temp.act('00000000-0000-0000-0000-0000000000a2');
insert into public.pro_busy (pro_id, starts_at, ends_at) values
  (auth.uid(), date_trunc('hour', now()) + interval '3 days', date_trunc('hour', now()) + interval '3 days 2 hours'),
  (auth.uid(), date_trunc('hour', now()) + interval '30 days', date_trunc('hour', now()) + interval '30 days 2 hours'); -- past the 15 days, whatever the date
select pg_temp.act(null);
with busy_many as (
  select r.pro_id, (e->>0)::timestamptz as s, (e->>1)::timestamptz as e
  from public.pros_busy_ranges(array['00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1']::uuid[]) r, jsonb_array_elements(r.ranges) e)
select pg_temp.ok((select count(*) from public.pros_busy_ranges(array['00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1']::uuid[]) where pro_id = '00000000-0000-0000-0000-0000000000a2') = 1
  and not exists ((select s, e from busy_many where pro_id = '00000000-0000-0000-0000-0000000000a2')
    except (select starts_at, ends_at from public.pro_busy_ranges('00000000-0000-0000-0000-0000000000a2') where starts_at < now() + interval '15 days'))
  and not exists ((select starts_at, ends_at from public.pro_busy_ranges('00000000-0000-0000-0000-0000000000a2') where starts_at < now() + interval '15 days')
    except (select s, e from busy_many where pro_id = '00000000-0000-0000-0000-0000000000a2'))
  and not exists ((select s, e from busy_many where pro_id = '00000000-0000-0000-0000-0000000000a1')
    except (select starts_at, ends_at from public.pro_busy_ranges('00000000-0000-0000-0000-0000000000a1') where starts_at < now() + interval '15 days'))
  and not exists ((select starts_at, ends_at from public.pro_busy_ranges('00000000-0000-0000-0000-0000000000a1') where starts_at < now() + interval '15 days')
    except (select s, e from busy_many where pro_id = '00000000-0000-0000-0000-0000000000a1'))
  and exists (select 1 from busy_many where pro_id = '00000000-0000-0000-0000-0000000000a2' and s = date_trunc('hour', now()) + interval '3 days' and e = date_trunc('hour', now()) + interval '3 days 2 hours')
  and not exists (select 1 from busy_many where s = date_trunc('hour', now()) + interval '30 days')
  and exists (select 1 from public.pro_busy_ranges('00000000-0000-0000-0000-0000000000a2') where starts_at = date_trunc('hour', now()) + interval '30 days'),
  'the busy times of many pros in one call: one row per pro, the same times as pro by pro for the next 15 days, for a visitor too (0072)');
select pg_temp.act('00000000-0000-0000-0000-0000000002b1');
do $$ declare t text; begin
  foreach t in array array['urgent', 'emergency'] loop
    begin perform public.set_handle(t); raise exception 'FAIL: the address % of a page was taken', t;
    exception when others then if sqlerrm not like 'handle: this address is reserved%' then raise; end if; end;
  end loop;
end $$;
select pg_temp.act(null); reset role;
select pg_temp.ok(true, '"urgent" (the Urgent tab) and "emergency" are reserved short addresses (0072)');
\echo rule tests in one session passed (run.sh runs the two-session ones next)
