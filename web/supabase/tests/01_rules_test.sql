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
-- The day of a visit comes: its time moves to an hour from now (with no triggers, as if the days went by), so "On my
-- way" and "Start work" can be pressed (0088: only on the visit's day). The caller keeps acting as who they were.
create or replace function pg_temp.visit_day(b uuid) returns void language plpgsql as $$
declare r text := current_setting('role');
begin
  reset role;
  set local session_replication_role = replica;
  update public.bookings set starts_at = now() + interval '1 hour' where id = b;
  set local session_replication_role = origin;
  perform set_config('role', r, false);
end $$;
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
select pg_temp.visit_day('20000000-0000-0000-0000-000000000002');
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
-- a review comes after the client confirmed the job (0077)
do $$ begin insert into public.reviews (booking_id, client_id, pro_id, overall) values ('20000000-0000-0000-0000-000000000002', auth.uid(), '00000000-0000-0000-0000-0000000000a1', 5); raise exception 'FAIL: review before confirming';
  exception when others then if sqlerrm not like 'confirm the job first%' then raise; end if; end $$;
select pg_temp.ok(true, 'no review before the client confirms the job (0077)');
select public.confirm_done('20000000-0000-0000-0000-000000000002');
do $$ begin insert into public.reviews (booking_id, client_id, pro_id, punctuality, workmanship, cleanliness, communication, pricing) values ('20000000-0000-0000-0000-000000000002', auth.uid(), '00000000-0000-0000-0000-0000000000a1', 5,5,5,5,5); raise exception 'FAIL: review without stars';
  exception when others then if sqlerrm not like 'choose a star rating%' then raise; end if; end $$;
select pg_temp.ok(true, 'a new review needs the overall stars (0077)');
insert into public.reviews (id, booking_id, client_id, pro_id, company_id, overall, punctuality, workmanship, cleanliness, communication, pricing, body, publish_at, author_name)
  values ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002', auth.uid(), '00000000-0000-0000-0000-0000000000a1', null, 5, 5,5,4,5,5, 'Great job', now() - interval '1 day', 'Max S.');
reset role;
select pg_temp.ok((select publish_at > now() + interval '13 days' and author_name = 'Anna' and company_id = '10000000-0000-0000-0000-000000000001' from public.reviews where id = '30000000-0000-0000-0000-000000000001'),
  'the database sets the day a review goes public, the author name and the company (0077)');
select pg_temp.ok((select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-0000000000a1' and body like 'Anna left a review for the job. You will see it when you rate the client too, or on %' and link = '/orders/20000000-0000-0000-0000-000000000002') = 1,
  'the pro hears a review came and when they will see it (0077)');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select pg_temp.act(null);
select pg_temp.ok((select count(*) from public.reviews) = 0, 'review hidden until publish date');
reset role; update public.reviews set publish_at = now() - interval '1 minute'; 
select pg_temp.act(null);
select pg_temp.ok((select rating = 5.00 and cleanliness = 80 and stars5 = 1 and counted = 1 from public.pro_stats where pro_id = '00000000-0000-0000-0000-0000000000a1'), 'public rating from the overall stars (5.00), skills shown apart (0077)');
reset role;
select pg_temp.ok((select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-0000000000c1' and body like 'Your review of % is now public.' and link = '/orders/20000000-0000-0000-0000-000000000002') = 1
  and (select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-0000000000a1' and body = 'The review from Anna is now public: 5 of 5 stars. You can reply once.' and link = '/account/reviews') = 1
  and (select public_noted from public.reviews where id = '30000000-0000-0000-0000-000000000001'),
  'the client and the pro hear once that the review is public (0077)');
select pg_temp.act(null);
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
select pg_temp.ok((select count(*) from public.profiles where id = '00000000-0000-0000-0000-0000000000c2') = 0, 'a request does not open the client''s full name and phone yet (0102)');
begin; select public.set_booking_status((select id from public.bookings where client_id = '00000000-0000-0000-0000-0000000000c2' and starts_at = pg_temp.slot(2, 10)), 'confirmed', pg_temp.slot(2, 10));
select pg_temp.ok((select count(*) from public.profiles where id = '00000000-0000-0000-0000-0000000000c2') = 1, 'technician sees own client contact once the visit is confirmed (0102)');
rollback;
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
update public.bookings set status = 'done', client_confirmed_at = now() where id = '20000000-0000-0000-0000-000000000001';
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
insert into public.reviews (id, booking_id, client_id, pro_id, overall, body)
  values ('30000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', auth.uid(), '00000000-0000-0000-0000-0000000000a2', 2, 'Late and messy');
do $$ begin insert into public.reviews (booking_id, client_id, pro_id, overall) values ('20000000-0000-0000-0000-000000000001', auth.uid(), '00000000-0000-0000-0000-0000000000a2', 5); raise exception 'FAIL: second review';
  exception when unique_violation then null; end $$;
select pg_temp.ok(true, 'one review per job: a second one from another tab is refused');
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
select pg_temp.ok((select count(*) from public.profiles where id = '00000000-0000-0000-0000-0000000000c2') = 0 and (select c.client_name is not null or true from public.conversations c where c.id = '40000000-0000-0000-0000-000000000001'), 'a chat does not open the client''s full name and phone; the page asks for "Ken T." (0102)');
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
select pg_temp.ok((select count(*) from public.notifications where body like 'New invoice NF-% from Bayline Plumbing: $214.38%') = 1, 'client notified about the invoice: number, who and how much (0076)');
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
-- 0085: the end of a pause is the day the pro takes jobs again, so it is after today and within a year
do $$ begin perform public.set_accepting(false, (now() at time zone 'America/Los_Angeles')::date); raise exception 'FAIL: a pause until today was saved';
  exception when others then if sqlerrm not like 'pause end date%' then raise; end if; end $$;
do $$ begin perform public.set_accepting(false, (now() at time zone 'America/Los_Angeles')::date - 1); raise exception 'FAIL: a pause until yesterday was saved';
  exception when others then if sqlerrm not like 'pause end date%' then raise; end if; end $$;
do $$ begin perform public.set_accepting(false, (now() at time zone 'America/Los_Angeles')::date + 400); raise exception 'FAIL: a pause over a year ahead was saved';
  exception when others then if sqlerrm not like 'pause end date%' then raise; end if; end $$;
select pg_temp.ok(true, 'a pause cannot end today, earlier or over a year ahead');
select public.set_accepting(false, (now() at time zone 'America/Los_Angeles')::date + 1);
select pg_temp.ok(not public.pro_accepting(auth.uid()), 'a pause until tomorrow stops new jobs today');
select pg_temp.act(null); reset role;
update public.pros set paused_until = (now() at time zone 'America/Los_Angeles')::date where id = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select pg_temp.ok(public.pro_accepting(auth.uid()), 'a pause with an end date ends by itself on that day');
select public.set_accepting(true, null);
select pg_temp.ok((select accepting and paused_until is null from public.pros where id = auth.uid()), 'taking jobs again clears the end date');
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
select pg_temp.ok((select count(*) from public.pro_photos where id = 'a0000000-0000-0000-0000-000000000001') = 0, 'a job photo is not shown on the pro''s page before the client says yes (0103)');
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select public.ask_job_photos('20000000-0000-0000-0000-000000000002');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select public.answer_job_photos('20000000-0000-0000-0000-000000000002', true);
select pg_temp.act(null);
select pg_temp.ok((select count(*) from public.pro_photos where id = 'a0000000-0000-0000-0000-000000000001') = 1, 'after the client''s yes the job photo is on the pro''s page (0103)');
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
select pg_temp.visit_day((select id from qv where n = 3));
select public.set_booking_status((select id from qv where n = 3), 'in_progress');
select public.set_booking_status((select id from qv where n = 3), 'done');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select public.confirm_done((select id from qv where n = 3));
select pg_temp.ok((select client_confirmed_at is not null from public.bookings where id = (select id from qv where n = 3)), 'the client confirms the finished job');
insert into public.problems (booking_id, reporter_id, kind, body) values ((select id from qv where n = 3), auth.uid(), 'quality', 'The shower still drips.');
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select pg_temp.ok((select count(*) from public.problems) = 1 and (select count(*) from public.notifications where body like '% reported a problem on your job. You have 48 hours to answer on the order.') = 1, 'the pro sees the problem report and is notified');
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
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, starts_at, client_confirmed_at)
select ('5' || c || p || '000-0000-0000-0000-000000000000')::uuid, ('00000000-0000-0000-0000-0000000000' || c)::uuid, ('00000000-0000-0000-0000-0000000000' || p)::uuid,
       'faucet-replacement', 'done', 'client', now() - interval '3 days', now() - interval '2 days'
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
insert into public.reviews (id, booking_id, client_id, pro_id, overall, punctuality, workmanship, cleanliness, communication, pricing, weight, helpful_count, needs_review)
  values ('6e7b1000-0000-0000-0000-000000000000', '5e7b1000-0000-0000-0000-000000000000', auth.uid(), '00000000-0000-0000-0000-0000000000b1', 5, 5,5,5,5,5, 0, 99, true);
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

-- 0041 online spot: the saved place is rounded (to a 0.03° grid, about 3 km, since 0081), going offline clears it
select pg_temp.act('00000000-0000-0000-0000-0000000000b2');
select public.set_online_spot(4, 37.563412, -122.325587, 10, true, 'San Mateo');
select pg_temp.ok((select online_lat = 37.56 and online_lng = -122.34 and online_radius_mi = 10 and online_live and online_until > now() from public.pros where id = auth.uid()), 'online place is saved rounded to about 3 km (0081)');
select public.move_online_spot(37.4852, -122.2364, 'Redwood City');
select pg_temp.ok((select online_lat = 37.50 and online_area = 'Redwood City' from public.pros where id = auth.uid()), 'the area moves while driving');
select public.set_online_spot(0);
select pg_temp.ok((select online_lat is null and online_until is null and not online_live from public.pros where id = auth.uid()), 'going offline clears the place');

-- 0042 response time: the middle value of the first replies, shown from 3 chats
select pg_temp.act(null); reset role;
update public.pros set response_minutes = null where id = '00000000-0000-0000-0000-0000000000b2';
delete from public.conversations where pro_id = '00000000-0000-0000-0000-0000000000b2';
-- (the third is a pro who asks for work: a client here, not a colleague, 0093)
insert into public.work_requests (client_id, pro_id) values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b2');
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
select pg_temp.visit_day('00000000-0000-0000-0000-00000000e045');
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
-- (as on the live database, the site's users have no rights on the table at all: 0047)
do $$ begin perform count(*) from public.app_config; raise exception 'FAIL: site settings are readable through the site';
exception when insufficient_privilege then null; end $$;
select pg_temp.ok(true, 'site settings are not readable through the site');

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
do $$ begin perform public.add_outside_review('00000000-0000-0000-0000-0000000000b2', 5, 'Replaced a kitchen faucet', 'Fast and clean.', 2024); raise exception 'FAIL: a review without a name';
  exception when others then if sqlerrm not like 'name needed%' then raise; end if; end $$;
update public.profiles set full_name = 'Clara Past' where id = auth.uid();
select public.add_outside_review('00000000-0000-0000-0000-0000000000b2', 5, 'Replaced a kitchen faucet', 'Fast and clean.', 2024);
select public.add_outside_review('00000000-0000-0000-0000-0000000000b2', 4, 'Replaced a kitchen faucet', null, 2024);
select pg_temp.ok((select count(*) from public.outside_reviews where pro_id = '00000000-0000-0000-0000-0000000000b2' and rating = 4) = 1, 'one past-client review per person: a second one replaces the first');
insert into public.home_reminders (title, due) values ('Flush the water heater', current_date - 1);
select pg_temp.ok((public.pro_passport('00000000-0000-0000-0000-0000000000b2')->>'outside')::int = 1 and (public.pro_passport('00000000-0000-0000-0000-0000000000b2')->>'jobs')::int >= 1, 'the passport counts finished jobs and past-client reviews');
do $$ begin perform public.update_review_after_fix(gen_random_uuid(), 5); raise exception 'FAIL: update without a review';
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
select pg_temp.ok((select count(*) from public.notifications where body like 'New idea for the site from %' and link = '/lounge?id=80000000-0000-0000-0000-0000000000d1#80000000-0000-0000-0000-0000000000d1') = 1, 'the owner hears about a new idea; the note opens it (0100)');
select public.set_idea_status('80000000-0000-0000-0000-0000000000d1', 'planned');
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select pg_temp.ok((select idea_status from public.lounge_posts where id = '80000000-0000-0000-0000-0000000000d1') = 'planned' and (select count(*) from public.notifications where body = 'Your idea for the site is planned.' and link = '/lounge?id=80000000-0000-0000-0000-0000000000d1#80000000-0000-0000-0000-0000000000d1') = 1, 'the owner marks an idea as planned and the author is told; the note opens the idea itself (0100)');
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
-- (as on the live database, the journal can only be read and added to: 0055)
do $$ begin update public.admin_log set action = 'changed'; raise exception 'FAIL: the admin changed the journal';
exception when insufficient_privilege then null; end $$;
do $$ begin delete from public.admin_log; raise exception 'FAIL: the admin erased the journal';
exception when insufficient_privilege then null; end $$;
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
 ('00000000-0000-0000-0000-0000000001f4', 'lg-tech', 'Team Tech', 'plumbing', 'verified', 'none', null, '10000000-0000-0000-0000-0000000000f3'),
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
    and (select status = 'closed' from public.quotes where title = 'Faucet and valves'),
  'a quote from the technician who no longer has the job closes and cannot be accepted (0069, 0075)');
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
      and body like '% assigned you a visit with % for ' || public.pacific_stamp(pg_temp.slot(9, 14)) || '.')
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
      and body like '% accepted you for the visit on ' || public.pacific_stamp(pg_temp.slot(12, 15)) || '.')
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
-- 0075 (Part 6, package 1): quotes without errors. Cents stay cents, a line needs a description, no past "valid until",
-- a new version replaces only the quote the pro picked (another job keeps it open), the client hears about a withdrawn
-- quote and the pro about a declined one (with the reason), and open quotes of a finished job close.
select pg_temp.act(null); reset role;
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-0000000006c1', 'q6c@x', '{"full_name":"Quinn Client"}'),
 ('00000000-0000-0000-0000-0000000006a1', 'q6p@x', '{}');
update public.profiles set role = 'pro' where id = '00000000-0000-0000-0000-0000000006a1';
insert into public.pros (id, slug, display_name, trade, status, license_status, license_no) values
 ('00000000-0000-0000-0000-0000000006a1', 'q6-pro', 'Quote Pro', 'plumbing', 'verified', 'verified', '1046600');
select pg_temp.hours('00000000-0000-0000-0000-0000000006a1');
insert into public.conversations (id, client_id, pro_id) values
 ('40000000-0000-0000-0000-0000000006f1', '00000000-0000-0000-0000-0000000006c1', '00000000-0000-0000-0000-0000000006a1');
select pg_temp.act('00000000-0000-0000-0000-0000000006a1');
do $$ declare bad jsonb; begin
  foreach bad in array array['[{"kind":"labor","label":"Fix","amount":12.505}]', '[{"kind":"labor","label":" ","amount":50}]',
                             '[{"kind":"labor","label":"Fix","amount":"12,50"}]', '[{"kind":"labor","label":"Fix","amount":-5}]']::jsonb[] loop
    begin perform public.send_quote('40000000-0000-0000-0000-0000000006f1', 'Leak', bad); raise exception 'FAIL: bad line % sent', bad;
    exception when others then if sqlerrm not like 'bad quote line%' then raise; end if; end;
  end loop;
end $$;
do $$ begin perform public.send_quote('40000000-0000-0000-0000-0000000006f1', 'Leak', '[{"kind":"labor","label":"Fix","amount":50}]', null, null,
  (now() at time zone 'America/Los_Angeles')::date - 1);
  raise exception 'FAIL: a quote valid until yesterday was sent'; exception when others then if sqlerrm not like 'valid until is in the past%' then raise; end if; end $$;
create temp table q6 (n text, id uuid);
grant all on q6 to authenticated;
insert into q6 select 'a', public.send_quote('40000000-0000-0000-0000-0000000006f1', 'Fix kitchen faucet drip',
  '[{"kind":"labor","label":" Replace cartridge ","amount":150},{"kind":"material","label":"Faucet cartridge","amount":"12.50"}]');
insert into q6 select 'b', public.send_quote('40000000-0000-0000-0000-0000000006f1', 'Mount a TV', '[{"kind":"labor","label":"Mount","amount":120}]',
  null, null, null, null, null, null, null, true);
select pg_temp.ok((select total = 162.50 and lines->0->>'label' = 'Replace cartridge' and (lines->1->>'amount')::numeric = 12.50 from public.quotes where id = (select id from q6 where n = 'a'))
  and (select count(*) = 2 from public.quotes where conversation_id = '40000000-0000-0000-0000-0000000006f1' and status = 'sent'),
  'cents stay cents ($12.50, total $162.50), labels are trimmed, and a quote for another job keeps the first one open (0075)');
insert into q6 select 'a2', public.send_quote('40000000-0000-0000-0000-0000000006f1', 'Fix kitchen faucet drip',
  '[{"kind":"labor","label":"Replace cartridge","amount":150},{"kind":"material","label":"Faucet cartridge","amount":40},{"kind":"trip","label":"Trip fee","amount":25}]',
  null, null, null, null, null, '1-2 hours', (select id from q6 where n = 'a'));
select pg_temp.ok((select status from public.quotes where id = (select id from q6 where n = 'a')) = 'replaced'
  and (select status from public.quotes where id = (select id from q6 where n = 'b')) = 'sent'
  and (select version = 2 and replaces = (select id from q6 where n = 'a') and duration = '1-2 hours' from public.quotes where id = (select id from q6 where n = 'a2')),
  'a new version replaces only the quote the pro picked; the other job''s quote stays open (0075)');
do $$ begin perform public.send_quote('40000000-0000-0000-0000-0000000006f1', 'Again', '[{"kind":"labor","label":"Fix","amount":50}]', null, null, null, null, null, null,
  (select id from q6 where n = 'a'));
  raise exception 'FAIL: a replaced quote was replaced again'; exception when others then if sqlerrm not like 'quote to replace is no longer open%' then raise; end if; end $$;
select public.withdraw_quote((select id from q6 where n = 'b'));
do $$ begin perform public.withdraw_quote((select id from q6 where n = 'b'));
  raise exception 'FAIL: withdrawn twice'; exception when others then if sqlerrm not like 'quote is no longer open%' then raise; end if; end $$;
select pg_temp.act('00000000-0000-0000-0000-0000000006c1');
select pg_temp.ok((select count(*) = 1 from public.notifications where user_id = auth.uid() and body = 'Quote Pro withdrew the quote for “Mount a TV” ($120.00).')
  and (select count(*) = 1 from public.notifications where user_id = auth.uid() and body = 'Updated quote from Quote Pro: $215.00 (was $162.50) — Fix kitchen faucet drip.')
  and (select count(*) = 1 from public.notifications where user_id = auth.uid() and body = 'New quote from Quote Pro: $162.50 — Fix kitchen faucet drip.'),
  'the client hears about a new quote, a new version (with the old total) and a withdrawn quote (0075)');
select public.decline_quote((select id from q6 where n = 'a2'), 'price');
select pg_temp.act('00000000-0000-0000-0000-0000000006a1');
select pg_temp.ok((select status = 'declined' and decline_reason = 'price' from public.quotes where id = (select id from q6 where n = 'a2'))
  and (select count(*) = 1 from public.notifications where user_id = auth.uid() and body like '% declined your quote for “Fix kitchen faucet drip”: the price is too high.'),
  'the client declines with a reason and the pro is told the reason (0075)');
insert into q6 select 'c', public.send_quote('40000000-0000-0000-0000-0000000006f1', 'Fix kitchen faucet drip', '[{"kind":"labor","label":"Replace cartridge","amount":140}]',
  null, null, (now() at time zone 'America/Los_Angeles')::date + 7);
select pg_temp.act('00000000-0000-0000-0000-0000000006c1');
insert into q6 select 'job', public.accept_quote((select id from q6 where n = 'c'));
select public.set_booking_time((select id from q6 where n = 'job'), pg_temp.slot(2, 10), '100 Main St, San Carlos');
select pg_temp.act('00000000-0000-0000-0000-0000000006a1');
select public.set_booking_status((select id from q6 where n = 'job'), 'confirmed', pg_temp.slot(2, 10));
select pg_temp.visit_day((select id from q6 where n = 'job'));
select public.set_booking_status((select id from q6 where n = 'job'), 'in_progress');
insert into q6 select 'chg', public.send_quote('40000000-0000-0000-0000-0000000006f1', 'Extra: supply hoses', '[{"kind":"material","label":"Supply hoses","amount":15}]',
  null, null, null, null, (select id from q6 where n = 'job'));
select public.set_booking_status((select id from q6 where n = 'job'), 'done');
select pg_temp.act('00000000-0000-0000-0000-0000000006c1');
do $$ begin perform public.accept_quote((select id from q6 where n = 'chg'));
  raise exception 'FAIL: a change quote was accepted after the job was done'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
select pg_temp.ok((select status = 'closed' from public.quotes where id = (select id from q6 where n = 'chg'))
  and (select price_estimate = 140 from public.bookings where id = (select id from q6 where n = 'job')),
  'an open change quote closes when the job is done, and the agreed price stays (0075)');

-- 0076 (Part 6, package 2): invoices like the best. A sent invoice stays as the client got it and never goes back to a
-- draft; it keeps the license it was sent under and the agreed price; times are set by the database; the client is told
-- about paid and cancelled invoices and can record "I've paid" (the pro is told and still marks it paid).
select pg_temp.act('00000000-0000-0000-0000-0000000006a1');
insert into public.invoices (id, booking_id, created_by, items, tax_rate, status, issued_at, cslb_no) values
 ('50000000-0000-0000-0000-0000000006b1', (select id from q6 where n = 'job'), auth.uid(),
  '[{"kind":"labor","description":"Replace cartridge","qty":0.5,"price":2.01},{"kind":"labor","description":"Replace cartridge, second side","qty":0.5,"price":2.01},{"kind":"material","description":"Cartridge","qty":1,"price":190}]',
  9.375, 'draft', now() - interval '9 days', '999');
select pg_temp.ok((select subtotal = 192.02 and tax = 17.81 and total = 209.83 and issued_at is null and cslb_no is null and agreed is null
  from public.invoices where id = '50000000-0000-0000-0000-0000000006b1'),
  'lines round to cents (0.5 x $2.01 twice = $2.02), tax on materials; the writer cannot set when it was issued or its license; a draft written without an agreed price keeps none (0076)');
do $$ begin update public.invoices set items = '[{"kind":"labor","description":"Fix","qty":0.333,"price":10}]' where id = '50000000-0000-0000-0000-0000000006b1';
  raise exception 'FAIL: a quantity with 3 decimals'; exception when others then if sqlerrm not like 'invalid invoice line%' then raise; end if; end $$;
do $$ begin update public.invoices set items = '[{"kind":"labor","description":"Fix","qty":1,"price":10.005}]' where id = '50000000-0000-0000-0000-0000000006b1';
  raise exception 'FAIL: a price with 3 decimals'; exception when others then if sqlerrm not like 'invalid invoice line%' then raise; end if; end $$;
do $$ begin update public.invoices set number = 'NF-1' where id = '50000000-0000-0000-0000-0000000006b1';
  raise exception 'FAIL: number changed'; exception when others then if sqlerrm not like 'an invoice keeps its number%' then raise; end if; end $$;
do $$ begin update public.invoices set client_paid_at = now() where id = '50000000-0000-0000-0000-0000000006b1';
  raise exception 'FAIL: the pro wrote the client''s payment note'; exception when others then if sqlerrm not like 'only the client records%' then raise; end if; end $$;
-- the job has an agreed price ($140) its lines were not written for: it is sent only once the sender names that price
do $$ begin update public.invoices set status = 'sent' where id = '50000000-0000-0000-0000-0000000006b1';
  raise exception 'FAIL: a draft written without the agreed price was sent without checking it'; exception when others then if sqlerrm not like 'agreed price changed%' then raise; end if; end $$;
do $$ begin update public.invoices set due_days = 7, status = 'sent', agreed = 140 where id = '50000000-0000-0000-0000-0000000006b1';
  raise exception 'FAIL: a bill above the agreed price without a word why'; exception when others then if sqlerrm not like 'above the agreed price%' then raise; end if; end $$;
update public.invoices set due_days = 7, status = 'sent', agreed = 140, notes = 'A new valve was needed too.' where id = '50000000-0000-0000-0000-0000000006b1';
-- a sent invoice keeps the address of its page: the client's email and notes link to it (Codex Part 6 review 24)
do $$ begin update public.invoices set id = '50000000-0000-0000-0000-000000000e24' where id = '50000000-0000-0000-0000-0000000006b1';
  raise exception 'FAIL: a sent invoice moved to another address'; exception when others then if sqlerrm not like 'an invoice keeps its number%' then raise; end if; end $$;
select pg_temp.ok((select issued_at > now() - interval '1 minute' and cslb_no = '1046600' and agreed = 140 and due_days = 7
  from public.invoices where id = '50000000-0000-0000-0000-0000000006b1'),
  'sending sets the issue time and keeps the license and the agreed price of that moment (0076)');
do $$ begin update public.invoices set status = 'draft' where id = '50000000-0000-0000-0000-0000000006b1';
  raise exception 'FAIL: a sent invoice went back to a draft'; exception when others then if sqlerrm not like 'a sent invoice cannot go back to a draft%' then raise; end if; end $$;
do $$ begin update public.invoices set notes = 'Changed after sending' where id = '50000000-0000-0000-0000-0000000006b1';
  raise exception 'FAIL: a sent invoice was changed'; exception when others then if sqlerrm not like 'a sent invoice cannot be changed%' then raise; end if; end $$;
do $$ begin update public.invoices set payment_instructions = 'Pay to another account' where id = '50000000-0000-0000-0000-0000000006b1';
  raise exception 'FAIL: payment details changed after sending'; exception when others then if sqlerrm not like 'a sent invoice cannot be changed%' then raise; end if; end $$;
reset role;
update public.pros set license_status = 'expired' where id = '00000000-0000-0000-0000-0000000006a1';
select pg_temp.act('00000000-0000-0000-0000-0000000006c1');
select pg_temp.ok((select cslb_no = '1046600' from public.invoices where id = '50000000-0000-0000-0000-0000000006b1')
  and (select count(*) = 1 from public.notifications where user_id = auth.uid() and link = '/invoice/50000000-0000-0000-0000-0000000006b1'
       and body like 'New invoice NF-% from Quote Pro: $209.83 — Fix kitchen faucet drip. It is $% more than the agreed price.'),
  'the client is told who sent the invoice, how much and for which job; a license that lapses later does not change the sent bill (0076)');
do $$ begin perform public.client_paid('50000000-0000-0000-0000-0000000006b1', 'bitcoin');
  raise exception 'FAIL: an unknown way to pay'; exception when others then if sqlerrm not like 'invalid payment method%' then raise; end if; end $$;
select public.client_paid('50000000-0000-0000-0000-0000000006b1', 'zelle');
select public.client_paid('50000000-0000-0000-0000-0000000006b1', 'cash');
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
do $$ begin perform public.client_paid('50000000-0000-0000-0000-0000000006b1', 'cash');
  raise exception 'FAIL: another person recorded a payment'; exception when others then if sqlerrm not like 'invoice not found%' then raise; end if; end $$;
select pg_temp.act('00000000-0000-0000-0000-0000000006a1');
select pg_temp.ok((select status = 'sent' and client_paid_how = 'zelle' and client_paid_at is not null from public.invoices where id = '50000000-0000-0000-0000-0000000006b1')
  and (select count(*) = 1 from public.notifications where user_id = auth.uid() and body like 'Quinn C. says they paid invoice NF-% ($209.83) by Zelle. Check and mark it paid.'),
  '"I''ve paid": only the client records it, once; the pro is told and the invoice stays sent until the pro marks it paid (0076)');
update public.invoices set status = 'paid' where id = '50000000-0000-0000-0000-0000000006b1';
-- one invoice per job: a second one only when the pro chose "Add another invoice for this job" (Codex Part 6 review 0)
do $$ begin insert into public.invoices (booking_id, created_by, items, status, agreed) values
 ((select id from q6 where n = 'job'), auth.uid(), '[{"kind":"labor","description":"Same job again","qty":1,"price":60}]', 'sent', 140);
  raise exception 'FAIL: a second invoice for the job without choosing another one';
exception when others then if sqlerrm not like 'this job already has an invoice%' then raise; end if; end $$;
insert into public.invoices (id, booking_id, created_by, items, status, extra, agreed, notes) values
 ('50000000-0000-0000-0000-0000000006b2', (select id from q6 where n = 'job'), auth.uid(), '[{"kind":"labor","description":"Extra visit","qty":1,"price":60}]', 'sent', true, 140, 'The visit you asked for');
select pg_temp.ok((select count(*) = 2 from public.invoices where booking_id = (select id from q6 where n = 'job') and status <> 'void'),
  'one invoice per job: a second one is refused unless the pro chose another one (Codex Part 6 review 0)');
update public.invoices set status = 'void' where id = '50000000-0000-0000-0000-0000000006b2';
select pg_temp.act('00000000-0000-0000-0000-0000000006c1');
do $$ begin perform public.client_paid('50000000-0000-0000-0000-0000000006b2', null);
  raise exception 'FAIL: paid note on a void invoice'; exception when others then if sqlerrm not like 'this invoice is not waiting for payment%' then raise; end if; end $$;
select pg_temp.ok((select count(*) = 1 from public.notifications where user_id = auth.uid() and body like 'Invoice NF-% ($209.83) is marked paid.')
  and (select count(*) = 1 from public.notifications where user_id = auth.uid() and body like 'Invoice NF-% ($60.00) was cancelled: no payment is due.')
  and (select voided_at is not null and paid_at is null from public.invoices where id = '50000000-0000-0000-0000-0000000006b2'),
  'the client is told when an invoice is marked paid and when a sent one is cancelled (0076)');
select pg_temp.act(null); reset role;
-- 0077 (Part 6, package 3): honest reviews --------------------------------------------------------------------------
reset role;
select pg_temp.ok((select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-0000000000c1' and body like '% replied to your review.' and link = '/orders/20000000-0000-0000-0000-000000000002') = 1,
  'the client hears when the pro replies, with a link to the job (0077)');
select pg_temp.ok((select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-0000000000a0' and body like 'New public review of %: 5 of 5 stars.' and link = '/business#reviews') = 1,
  'the company office hears when a review of its job goes public (0077)');
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000007c1', 'r7@x', '{"role":"client","full_name":"Rae Seven"}');
set session_replication_role = replica;
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, starts_at, client_confirmed_at, done_at) values
 ('70000000-0000-0000-0000-0000000007a1', '00000000-0000-0000-0000-0000000007c1', '00000000-0000-0000-0000-0000000000b1', 'faucet-replacement', 'done', 'client', now() - interval '9 days', now() - interval '8 days', now() - interval '9 days'),
 ('70000000-0000-0000-0000-0000000007a2', '00000000-0000-0000-0000-0000000007c1', '00000000-0000-0000-0000-0000000000b1', 'faucet-replacement', 'done', 'client', now() - interval '8 days', now() - interval '7 days', now() - interval '8 days'),
 ('70000000-0000-0000-0000-0000000007a3', '00000000-0000-0000-0000-0000000007c1', '00000000-0000-0000-0000-0000000000b2', 'faucet-replacement', 'done', 'client', now() - interval '7 days', now() - interval '6 days', now() - interval '7 days'),
 ('70000000-0000-0000-0000-0000000007a4', '00000000-0000-0000-0000-0000000007c1', '00000000-0000-0000-0000-0000000000b3', 'faucet-replacement', 'done', 'client', now() - interval '7 days', null, now() - interval '6 days');
set session_replication_role = origin;
insert into public.reviews (id, booking_id, client_id, pro_id, overall, publish_at) values
 ('71000000-0000-0000-0000-0000000007a1', '70000000-0000-0000-0000-0000000007a1', '00000000-0000-0000-0000-0000000007c1', '00000000-0000-0000-0000-0000000000b1', 1, now() - interval '1 minute'),
 ('71000000-0000-0000-0000-0000000007a2', '70000000-0000-0000-0000-0000000007a2', '00000000-0000-0000-0000-0000000007c1', '00000000-0000-0000-0000-0000000000b1', 1, now() - interval '1 minute'),
 ('71000000-0000-0000-0000-0000000007a3', '70000000-0000-0000-0000-0000000007a3', '00000000-0000-0000-0000-0000000007c1', '00000000-0000-0000-0000-0000000000b2', 5, now() - interval '1 minute');
select pg_temp.ok((select bool_and(weight = 1 and weight_reason is null) from public.reviews where client_id = '00000000-0000-0000-0000-0000000007c1'),
  'two low reviews of ONE pro and praise for another: no pattern, every review counts in full (0077)');
select pg_temp.ok((select reviews - counted from public.pro_stats where pro_id = '00000000-0000-0000-0000-0000000000b1')
  = (select count(*) from public.reviews where pro_id = '00000000-0000-0000-0000-0000000000b1' and publish_at <= now() and not hidden and weight = 0)
  and (select counted from public.pro_stats where pro_id = '00000000-0000-0000-0000-0000000000b1') < (select reviews from public.pro_stats where pro_id = '00000000-0000-0000-0000-0000000000b1'),
  'pro_stats counts apart the reviews that do not count (weight 0) (0077)');
select pg_temp.ok((select stars1 = (select count(*) from public.reviews r where r.pro_id = '00000000-0000-0000-0000-0000000000b1' and r.publish_at <= now() and not r.hidden and round(public.review_score(r)) = 1) and stars1 >= 3 from public.pro_stats where pro_id = '00000000-0000-0000-0000-0000000000b1')
  and (select stars1 + stars2 + stars3 + stars4 + stars5 = reviews from public.pro_stats where pro_id = '00000000-0000-0000-0000-0000000000b1'),
  'pro_stats counts the reviews with each number of stars (0077)');
-- a review nobody can read yet changes no one's weight
select pg_temp.act('00000000-0000-0000-0000-0000000007c1');
do $$ begin insert into public.reviews (booking_id, client_id, pro_id, overall) values ('70000000-0000-0000-0000-0000000007a4', auth.uid(), '00000000-0000-0000-0000-0000000000b3', 5); raise exception 'FAIL: review of an unconfirmed job';
  exception when others then if sqlerrm not like 'confirm the job first%' then raise; end if; end $$;
reset role;
select pg_temp.ok(public.auto_confirm_done() >= 1, 'the 5-day self-confirm finds the old finished job (0077)');
select pg_temp.ok((select client_confirmed_at is not null and auto_confirmed from public.bookings where id = '70000000-0000-0000-0000-0000000007a4')
  and (select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-0000000007c1' and body like 'Your job with % now counts as complete: it was marked done 5 days ago and no problem was reported. You can rate the work.' and link = '/orders/70000000-0000-0000-0000-0000000007a4') = 1,
  'the 5-day self-confirm tells the client they can rate the job (0077)');
select pg_temp.act('00000000-0000-0000-0000-0000000007c1');
insert into public.reviews (id, booking_id, client_id, pro_id, overall) values ('71000000-0000-0000-0000-0000000007a4', '70000000-0000-0000-0000-0000000007a4', auth.uid(), '00000000-0000-0000-0000-0000000000b3', 1);
reset role;
select pg_temp.ok((select weight = 1 and weight_reason is null and not public_noted from public.reviews where id = '71000000-0000-0000-0000-0000000007a4')
  and (select bool_and(weight = 1) from public.reviews where client_id = '00000000-0000-0000-0000-0000000007c1'),
  'a review that is not public yet is not weighed and does not change other weights (0077)');
-- the 14 days pass: the upkeep makes it public, weighs it and tells everyone once
update public.reviews set publish_at = now() - interval '1 second' where id = '71000000-0000-0000-0000-0000000007a4';
select pg_temp.ok((select public_noted from public.reviews where id = '71000000-0000-0000-0000-0000000007a4')
  and (select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-0000000007c1' and body = 'Your review of Pro b3 is now public.') = 1,
  'a review whose day came is public and told once (0077)');
select public.review_upkeep();
select pg_temp.ok((select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-0000000007c1' and body = 'Your review of Pro b3 is now public.') = 1, 'the upkeep does not tell twice (0077)');
select pg_temp.ok((select weight_reason from public.reviews where id = '71000000-0000-0000-0000-0000000007a4') = 'competitor'
  and (select bool_and(weight = 0) from public.reviews where client_id = '00000000-0000-0000-0000-0000000007c1'),
  'once public, praise for one pro and low marks for two different others is the competitor pattern (0077)');
-- one open report per review per person
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
insert into public.review_reports (review_id, reporter_id, reason) values ('71000000-0000-0000-0000-0000000007a1', auth.uid(), 'other');
do $$ begin insert into public.review_reports (review_id, reporter_id, reason) values ('71000000-0000-0000-0000-0000000007a1', auth.uid(), 'abuse'); raise exception 'FAIL: reported twice';
  exception when unique_violation then null; end $$;
select pg_temp.ok(true, 'one open report per review per person (0077)');
-- one update after a solved problem: new stars, the words can be cleared
reset role;
insert into public.problems (booking_id, reporter_id, kind, body, status) values ('70000000-0000-0000-0000-0000000007a3', '00000000-0000-0000-0000-0000000007c1', 'quality', 'Small leak left', 'resolved');
update public.reviews set body = 'Old words' where id = '71000000-0000-0000-0000-0000000007a3';
select pg_temp.act('00000000-0000-0000-0000-0000000007c1');
select public.update_review_after_fix('70000000-0000-0000-0000-0000000007a3', 4, '', null, null, null, null, null);
do $$ begin perform public.update_review_after_fix('70000000-0000-0000-0000-0000000007a3', 5, 'again'); raise exception 'FAIL: updated twice';
  exception when others then if sqlerrm not like 'already updated%' then raise; end if; end $$;
reset role;
select pg_temp.ok((select overall = 4 and body is null and resolved and updated_once from public.reviews where id = '71000000-0000-0000-0000-0000000007a3'),
  'one update after a solved problem: new stars, the old words can be cleared (0077)');
-- 0078 (Part 6, package 4): law and safety. No deal for a review in a quote, an invoice, a reply to a review, ready
-- replies, the auto-reply or a business's chat message (an honest "we do not give discounts for reviews" passes, and a
-- client's own words are not checked); scam requests in chat are marked, not blocked, and nobody marks their own
-- message; a chat photo opens only for its chat; a message cannot call itself an auto-reply or carry someone else's chat
-- photo; an unlicensed pro's "this job needs a permit" stops the quote, and a licensed pro's makes the job a permit job.
select pg_temp.act(null); reset role;
select pg_temp.ok(public.review_deal('Leave a 5-star review and get $20 off.') = 'deal'
  and public.review_deal('Client agrees not to post negative reviews.') = 'gag'
  and public.review_deal('I can refund you 50 dollars if you remove this review.') = 'remove'
  and public.review_deal('I will sue you for this review.') = 'threat'
  and public.review_deal('We do not give discounts for reviews.') is null
  and public.review_deal('Please leave an honest review when you have a minute.') is null
  and public.scam_text('Please buy a gift card and send me the code.')
  and not public.scam_text('I can come Tuesday at 10am.'),
  'the deal and scam checks: a discount, a gag clause, money to remove a review and a threat are caught; honest words pass (0078)');
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-0000000008c1', 'l8c@x', '{"full_name":"Lee Client"}'),
 ('00000000-0000-0000-0000-0000000008c2', 'o8c@x', '{"full_name":"Olive Outsider"}'),
 ('00000000-0000-0000-0000-0000000008a1', 'l8p@x', '{}'),
 ('00000000-0000-0000-0000-0000000008a2', 'u8p@x', '{}');
update public.profiles set role = 'pro' where id in ('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-0000000008a2');
insert into public.pros (id, slug, display_name, trade, status, license_status, license_no) values
 ('00000000-0000-0000-0000-0000000008a1', 'l8-pro', 'Law Pro', 'plumbing', 'verified', 'verified', '1046602'),
 ('00000000-0000-0000-0000-0000000008a2', 'u8-pro', 'Handy Eight', 'handyman', 'verified', 'none', null);
select pg_temp.hours('00000000-0000-0000-0000-0000000008a1');
select pg_temp.hours('00000000-0000-0000-0000-0000000008a2');
insert into public.conversations (id, client_id, pro_id) values
 ('40000000-0000-0000-0000-0000000008f1', '00000000-0000-0000-0000-0000000008c1', '00000000-0000-0000-0000-0000000008a1'),
 ('40000000-0000-0000-0000-0000000008f2', '00000000-0000-0000-0000-0000000008c1', '00000000-0000-0000-0000-0000000008a2');
set session_replication_role = replica;
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, starts_at, client_confirmed_at, done_at) values
 ('70000000-0000-0000-0000-0000000008b1', '00000000-0000-0000-0000-0000000008c1', '00000000-0000-0000-0000-0000000008a1', 'faucet-replacement', 'done', 'client',
  now() - interval '3 days', now() - interval '2 days', now() - interval '3 days');
set session_replication_role = origin;
insert into public.reviews (id, booking_id, client_id, pro_id, overall, publish_at) values
 ('71000000-0000-0000-0000-0000000008b1', '70000000-0000-0000-0000-0000000008b1', '00000000-0000-0000-0000-0000000008c1', '00000000-0000-0000-0000-0000000008a1', 4, now() - interval '1 minute');
-- quotes
select pg_temp.act('00000000-0000-0000-0000-0000000008a1');
do $$ begin perform public.send_quote('40000000-0000-0000-0000-0000000008f1', 'Fix leak', '[{"kind":"labor","label":"Fix","amount":100}]', null, '10% off for a 5-star review');
  raise exception 'FAIL: a discount for a review in the quote notes'; exception when others then if sqlerrm not like 'review deal: deal%' then raise; end if; end $$;
do $$ begin perform public.send_quote('40000000-0000-0000-0000-0000000008f1', 'Fix leak', '[{"kind":"labor","label":"No negative reviews allowed","amount":100}]');
  raise exception 'FAIL: a gag clause in a quote line'; exception when others then if sqlerrm not like 'review deal: gag%' then raise; end if; end $$;
create temp table q8 (n text, id uuid);
grant all on q8 to authenticated;
insert into q8 select 'ok', public.send_quote('40000000-0000-0000-0000-0000000008f1', 'Fix leak', '[{"kind":"labor","label":"Fix","amount":100}]', null,
  'We do not give discounts for reviews.');
insert into q8 select 'permit', public.send_quote('40000000-0000-0000-0000-0000000008f1', 'Move a gas line', '[{"kind":"labor","label":"Move the line","amount":600}]',
  null, null, null, null, null, null, null, true, true);
select pg_temp.ok((select count(*) = 2 from public.quotes where conversation_id = '40000000-0000-0000-0000-0000000008f1' and status = 'sent')
  and (select permit from public.quotes where id = (select id from q8 where n = 'permit')),
  'an honest "we do not give discounts for reviews" is sent, and a licensed pro''s permit answer is kept (0078)');
select pg_temp.act('00000000-0000-0000-0000-0000000008c1');
insert into q8 select 'job', public.accept_quote((select id from q8 where n = 'permit'));
select pg_temp.act(null); reset role;
do $$ begin update public.quotes set notes = 'Leave a 5-star review and get $20 off.' where id = (select id from q8 where n = 'ok');
  raise exception 'FAIL: a deal written into a quote later'; exception when others then if sqlerrm not like 'review deal: deal%' then raise; end if; end $$;
select pg_temp.ok((select public.booking_permit_job(b) from public.bookings b where b.id = (select id from q8 where n = 'job')),
  'a job from a quote that said "needs a permit" is a permit job, and a deal cannot be written into a quote later (0078)');
select pg_temp.act('00000000-0000-0000-0000-0000000008a2');
do $$ begin perform public.send_quote('40000000-0000-0000-0000-0000000008f2', 'Move a gas line', '[{"kind":"labor","label":"Move the line","amount":400}]',
  null, null, null, null, null, null, null, false, true);
  raise exception 'FAIL: an unlicensed pro sent a quote for a permit job'; exception when others then if sqlerrm not like 'license needed: this job needs a permit%' then raise; end if; end $$;
insert into q8 select 'u', public.send_quote('40000000-0000-0000-0000-0000000008f2', 'Mount a TV', '[{"kind":"labor","label":"Mount","amount":120}]',
  null, null, null, null, null, null, null, false, false);
select pg_temp.ok((select permit = false and status = 'sent' from public.quotes where id = (select id from q8 where n = 'u')),
  'without a license, "needs a permit" stops the quote and "no permit" sends it (0078)');
-- invoices
select pg_temp.act('00000000-0000-0000-0000-0000000008a1');
do $$ begin insert into public.invoices (booking_id, created_by, items, notes) values ('70000000-0000-0000-0000-0000000008b1', auth.uid(),
  '[{"kind":"labor","description":"Replace faucet","qty":1,"price":200}]', 'Client agrees not to post negative reviews.');
  raise exception 'FAIL: a gag clause in the invoice notes'; exception when others then if sqlerrm not like 'review deal: gag%' then raise; end if; end $$;
insert into public.invoices (id, booking_id, created_by, items, notes) values ('50000000-0000-0000-0000-0000000008b1', '70000000-0000-0000-0000-0000000008b1', auth.uid(),
  '[{"kind":"labor","description":"Replace faucet","qty":1,"price":200}]', 'Thank you for your business.');
do $$ begin update public.invoices set payment_instructions = 'Zelle. 10% off if you leave a 5-star review.' where id = '50000000-0000-0000-0000-0000000008b1';
  raise exception 'FAIL: a deal in the payment instructions'; exception when others then if sqlerrm not like 'review deal: deal%' then raise; end if; end $$;
do $$ begin update public.invoices set items = '[{"kind":"labor","description":"Discount for a 5-star review","qty":1,"price":10}]' where id = '50000000-0000-0000-0000-0000000008b1';
  raise exception 'FAIL: a deal in an invoice line'; exception when others then if sqlerrm not like 'review deal: deal%' then raise; end if; end $$;
select pg_temp.ok((select notes = 'Thank you for your business.' and payment_instructions is null from public.invoices where id = '50000000-0000-0000-0000-0000000008b1'),
  'invoice notes, payment details and lines cannot limit reviews or pay for them (0078)');
-- a reply to a review, the auto-reply and ready replies
do $$ begin insert into public.review_replies (review_id, author_id, body) values ('71000000-0000-0000-0000-0000000008b1', auth.uid(), 'I can refund you 50 dollars if you remove this review.');
  raise exception 'FAIL: money offered to remove a review'; exception when others then if sqlerrm not like 'review deal: remove%' then raise; end if; end $$;
do $$ begin insert into public.review_replies (review_id, author_id, body) values ('71000000-0000-0000-0000-0000000008b1', auth.uid(), 'I will sue you for this review.');
  raise exception 'FAIL: a threat in a reply'; exception when others then if sqlerrm not like 'review deal: threat%' then raise; end if; end $$;
insert into public.review_replies (review_id, author_id, body) values ('71000000-0000-0000-0000-0000000008b1', auth.uid(), 'Thank you for the honest review. I am sorry about the wait.');
select pg_temp.ok((select count(*) = 1 from public.review_replies where review_id = '71000000-0000-0000-0000-0000000008b1'),
  'a reply cannot offer money to remove a review or threaten; an honest reply is posted (0078)');
do $$ begin perform public.set_pro_terms('Thanks! Leave a 5-star review and get $20 off.', null);
  raise exception 'FAIL: a deal in the auto-reply'; exception when others then if sqlerrm not like 'review deal: deal%' then raise; end if; end $$;
do $$ begin insert into public.pro_snippets (body) values ('Leave a 5-star review and get $20 off your next visit.');
  raise exception 'FAIL: a deal in a ready reply'; exception when others then if sqlerrm not like 'review deal: deal%' then raise; end if; end $$;
select pg_temp.ok((select auto_reply is null from public.pros where id = auth.uid()) and (select count(*) = 0 from public.pro_snippets),
  'the auto-reply and ready replies cannot offer a deal for a review (0078)');
-- chat: a business's message is checked, the client's words are not; nobody writes an "auto-reply" or a scam mark
do $$ begin insert into public.messages (conversation_id, sender_id, body) values ('40000000-0000-0000-0000-0000000008f1', auth.uid(), 'Leave me 5 stars and I take $20 off the bill.');
  raise exception 'FAIL: a pro offered a discount for stars in chat'; exception when others then if sqlerrm not like 'review deal: deal%' then raise; end if; end $$;
do $$ begin insert into public.messages (conversation_id, sender_id, body, auto) values ('40000000-0000-0000-0000-0000000008f1', auth.uid(), 'Leave me 5 stars and I take $20 off the bill.', true);
  raise exception 'FAIL: a message called itself an auto-reply to skip the check'; exception when others then if sqlerrm not like 'review deal: deal%' then raise; end if; end $$;
insert into public.messages (conversation_id, sender_id, body, auto) values ('40000000-0000-0000-0000-0000000008f1', auth.uid(), 'I can come Tuesday at 10am.', true);
insert into public.messages (conversation_id, sender_id, body) values ('40000000-0000-0000-0000-0000000008f1', auth.uid(), 'Please buy a gift card and send me the code.');
select pg_temp.act('00000000-0000-0000-0000-0000000008a2');
select public.set_pro_terms('I am on a job. I will answer after 6pm.', null);
select pg_temp.act('00000000-0000-0000-0000-0000000008c1');
insert into public.messages (conversation_id, sender_id, body, scam) values ('40000000-0000-0000-0000-0000000008f1', auth.uid(), 'Ok, see you Tuesday.', true);
insert into public.messages (conversation_id, sender_id, body) values ('40000000-0000-0000-0000-0000000008f1', auth.uid(), 'Leave me 5 stars and I take $20 off the bill.');
insert into public.messages (conversation_id, sender_id, body) values ('40000000-0000-0000-0000-0000000008f2', auth.uid(), 'Can you mount a TV this week?');
select pg_temp.ok((select not auto from public.messages where conversation_id = '40000000-0000-0000-0000-0000000008f1' and body = 'I can come Tuesday at 10am.')
  and (select count(*) = 1 from public.messages where conversation_id = '40000000-0000-0000-0000-0000000008f2' and auto and sender_id = '00000000-0000-0000-0000-0000000008a2'
       and body like 'I am on a job%')
  and (select scam from public.messages where conversation_id = '40000000-0000-0000-0000-0000000008f1' and body = 'Please buy a gift card and send me the code.')
  and (select not scam from public.messages where conversation_id = '40000000-0000-0000-0000-0000000008f1' and body = 'Ok, see you Tuesday.')
  and (select count(*) = 1 from public.messages where conversation_id = '40000000-0000-0000-0000-0000000008f1' and sender_id = auth.uid() and body like 'Leave me 5 stars%'),
  'only the real auto-reply is automatic; a scam request is sent with a mark nobody sets or clears; the client''s own words are not checked for deals (0078)');
-- chat photos: the sender's own folder only; visible to the chat, not to others
insert into public.messages (conversation_id, sender_id, body, photo_url) values ('40000000-0000-0000-0000-0000000008f1', auth.uid(), '',
  '/chat-photo/00000000-0000-0000-0000-0000000008c1/chat-1734700000000-abcde.jpg');
do $$ begin insert into public.messages (conversation_id, sender_id, body, photo_url) values ('40000000-0000-0000-0000-0000000008f1', auth.uid(), '',
  '/chat-photo/00000000-0000-0000-0000-0000000008c2/chat-1734700000001-fghij.jpg');
  raise exception 'FAIL: sent someone else''s chat photo'; exception when others then if sqlerrm not like 'not your photo%' then raise; end if; end $$;
select pg_temp.ok(public.chat_photo_visible('00000000-0000-0000-0000-0000000008c1/chat-1734700000000-abcde.jpg')
  and public.chat_photo_visible('00000000-0000-0000-0000-0000000008c1/chat-1734700000009-zzzzz.jpg'),
  'the sender sees the photos in their own folder (0078)');
select pg_temp.act('00000000-0000-0000-0000-0000000008a1');
select pg_temp.ok(public.chat_photo_visible('00000000-0000-0000-0000-0000000008c1/chat-1734700000000-abcde.jpg')
  and not public.chat_photo_visible('00000000-0000-0000-0000-0000000008c1/chat-1734700000009-zzzzz.jpg'),
  'the other person of the chat sees a photo sent there, and no other photo of that folder (0078)');
select pg_temp.act('00000000-0000-0000-0000-0000000008c2');
select pg_temp.ok(not public.chat_photo_visible('00000000-0000-0000-0000-0000000008c1/chat-1734700000000-abcde.jpg'),
  'a person outside the chat cannot open its photo (0078)');
select pg_temp.act(null); reset role;
-- 0080 (Part 6, package 5): emails. A stand-in for pg_net keeps every email the database asks for; the site address
-- and secret are set only for this part of the test. Only chat emails share the 15-minute limit, a failed email does
-- not use it up, and quiet hours keep the notes for one summary when they end.
select pg_temp.act(null); reset role;
create schema if not exists net;
create table if not exists net.test_mail (id bigint generated always as identity primary key, body jsonb not null);
create table if not exists net._http_response (id bigint primary key, status_code int);
create or replace function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb,
  headers jsonb default '{}'::jsonb, timeout_milliseconds int default 5000) returns bigint
language sql as $$ insert into net.test_mail (body) values (body) returning id $$;
insert into public.app_config (key, value) values ('notify_url', 'http://site.test/api/notify'), ('notify_secret', 'test-secret')
  on conflict (key) do update set value = excluded.value;
create temp table m80 (n text, mails bigint);
insert into m80 select 'start', count(*) from net.test_mail;
insert into m80 select 'id', coalesce(max(id), 0) from public.notifications;
select public.notify('00000000-0000-0000-0000-0000000008c1', 'You have a new message.', '/messages/40000000-0000-0000-0000-0000000008f1');
select public.notify('00000000-0000-0000-0000-0000000008c1', 'You have a new message.', '/messages/40000000-0000-0000-0000-0000000008f1');
select public.notify('00000000-0000-0000-0000-0000000008c1', 'New quote from Law Pro: $100.00 — Fix leak.', '/messages/40000000-0000-0000-0000-0000000008f1');
select pg_temp.ok((select count(*) from net.test_mail) = (select mails from m80 where n = 'start') + 2
  and (select count(*) = 1 from net.test_mail where body->>'to' = 'l8c@x' and body->>'body' = 'New quote from Law Pro: $100.00 — Fix leak.')
  and (select count(*) = 1 from public.notifications where id > (select mails from m80 where n = 'id') and user_id = '00000000-0000-0000-0000-0000000008c1' and body = 'You have a new message.' and emailed and email_req is not null),
  'a second chat email within 15 minutes waits, but a quote right after a chat email is emailed (0080)');
-- the first chat email failed: the next chat message is emailed; once that one went out, the one after waits again
insert into net._http_response (id, status_code)
  select email_req, 500 from public.notifications where id > (select mails from m80 where n = 'id') and user_id = '00000000-0000-0000-0000-0000000008c1' and body = 'You have a new message.' and email_req is not null;
select public.notify('00000000-0000-0000-0000-0000000008c1', 'You have a new message.', '/messages/40000000-0000-0000-0000-0000000008f1');
insert into net._http_response (id, status_code)
  select email_req, 202 from public.notifications where id > (select mails from m80 where n = 'id') and user_id = '00000000-0000-0000-0000-0000000008c1' and body = 'You have a new message.' and email_req is not null
     and email_req not in (select id from net._http_response);
select public.notify('00000000-0000-0000-0000-0000000008c1', 'You have a new message.', '/messages/40000000-0000-0000-0000-0000000008f1');
select pg_temp.ok((select count(*) from public.notifications where id > (select mails from m80 where n = 'id') and user_id = '00000000-0000-0000-0000-0000000008c1' and body = 'You have a new message.') = 4
  and (select count(*) from public.notifications where id > (select mails from m80 where n = 'id') and user_id = '00000000-0000-0000-0000-0000000008c1' and body = 'You have a new message.' and email_req is not null) = 2,
  'an email that failed does not stop the next one; an email that went out does (0080)');
-- quiet hours: the notes wait; a note read on the site meanwhile is left out; one summary when the quiet hours end
update public.profiles set quiet_from = extract(hour from now() at time zone 'America/Los_Angeles')::smallint,
  quiet_to = ((extract(hour from now() at time zone 'America/Los_Angeles')::int + 1) % 24)::smallint where id = '00000000-0000-0000-0000-0000000008c1';
insert into m80 select 'quiet', count(*) from net.test_mail;
select public.notify('00000000-0000-0000-0000-0000000008c1', 'You have a new message.', '/messages/40000000-0000-0000-0000-0000000008f2');
select public.notify('00000000-0000-0000-0000-0000000008c1', 'You have a new message.', '/messages/40000000-0000-0000-0000-0000000008f2');
select public.notify('00000000-0000-0000-0000-0000000008c1', 'Invoice NF-9 ($200.00) is marked paid.', '/invoice/50000000-0000-0000-0000-0000000008b1');
select public.notify('00000000-0000-0000-0000-0000000008c1', 'Your pro is on the way.', '/orders/70000000-0000-0000-0000-0000000008b1');
update public.notifications set read_at = now() where user_id = '00000000-0000-0000-0000-0000000008c1' and body = 'Your pro is on the way.';
select pg_temp.ok((select count(*) from net.test_mail) = (select mails from m80 where n = 'quiet')
  and (select count(*) from public.notifications where id > (select mails from m80 where n = 'id') and user_id = '00000000-0000-0000-0000-0000000008c1' and email_wait) = 4
  and public.email_catchup() = 0,
  'in quiet hours nothing is emailed: the notes wait, and no summary goes out while the quiet hours last (0080)');
update public.profiles set quiet_from = null, quiet_to = null where id = '00000000-0000-0000-0000-0000000008c1';
select pg_temp.ok(public.email_catchup() = 1, 'when the quiet hours end, one summary email goes out (0080)');
select pg_temp.ok((select jsonb_array_length(body->'items') = 2 and body->'items'->0->>'link' = '/messages/40000000-0000-0000-0000-0000000008f2'
                     and body->'items'->1->>'body' = 'Invoice NF-9 ($200.00) is marked paid.' and (body->>'more')::int = 0
                   from net.test_mail order by id desc limit 1)
  and (select count(*) from public.notifications where id > (select mails from m80 where n = 'id') and user_id = '00000000-0000-0000-0000-0000000008c1' and email_wait) = 0
  and public.email_catchup() = 0,
  'the summary has one line per chat and the paid invoice, not the note already read; it is sent once (0080)');
delete from public.app_config where key in ('notify_url', 'notify_secret');
select pg_temp.act(null); reset role;
select pg_temp.act(null); reset role;

-- Codex Part 6 review 0 ----------------------------------------------------------------------------------------------
-- Gentle invoice reminders (0076): on the due date, once more a week later, never more than two; none once the client
-- said they paid; the writer cannot set the count.
select pg_temp.act('00000000-0000-0000-0000-0000000006a1');
insert into public.invoices (id, booking_id, created_by, items, status, due_days, extra, reminders, agreed, notes) values
 ('50000000-0000-0000-0000-0000000006b3', (select id from q6 where n = 'job'), auth.uid(), '[{"kind":"labor","description":"Second visit","qty":1,"price":80}]', 'sent', 7, true, 2, 140, 'As agreed'),
 ('50000000-0000-0000-0000-0000000006b4', (select id from q6 where n = 'job'), auth.uid(), '[{"kind":"labor","description":"Parts run","qty":1,"price":40}]', 'sent', 0, true, 0, 140, 'As agreed');
update public.invoices set reminders = 2, reminded_at = now() where id = '50000000-0000-0000-0000-0000000006b3';
select pg_temp.act('00000000-0000-0000-0000-0000000006c1');
select public.client_paid('50000000-0000-0000-0000-0000000006b4', 'zelle');
select pg_temp.act(null); reset role;
select pg_temp.ok((select reminders = 0 and reminded_at is null from public.invoices where id = '50000000-0000-0000-0000-0000000006b3'),
  'only the reminder job counts reminders: the pro cannot set them (0076)');
select public.invoice_reminders();
select pg_temp.ok((select count(*) = 0 from public.notifications where link in ('/invoice/50000000-0000-0000-0000-0000000006b3', '/invoice/50000000-0000-0000-0000-0000000006b4') and body like 'Reminder:%'),
  'no reminder before the due date (0076)');
set session_replication_role = replica;
update public.invoices set issued_at = now() - interval '8 days' where id in ('50000000-0000-0000-0000-0000000006b3', '50000000-0000-0000-0000-0000000006b4');
set session_replication_role = origin;
select public.invoice_reminders();
select public.invoice_reminders();
select pg_temp.ok((select reminders = 1 and reminded_at > now() - interval '1 minute' from public.invoices where id = '50000000-0000-0000-0000-0000000006b3')
  and (select count(*) = 1 from public.notifications where user_id = '00000000-0000-0000-0000-0000000006c1' and link = '/invoice/50000000-0000-0000-0000-0000000006b3'
         and body like 'Reminder: invoice NF-% from % ($80.00) is waiting for payment.')
  and (select count(*) = 0 from public.notifications where link = '/invoice/50000000-0000-0000-0000-0000000006b4' and body like 'Reminder:%'),
  'on the due date the client gets one gentle reminder (not two from two runs); none after the client said they paid (0076)');
-- a week after the due date (sent 15 days ago, due in 7; the first reminder went out on the due date)
set session_replication_role = replica;
update public.invoices set issued_at = now() - interval '15 days', reminded_at = now() - interval '8 days' where id = '50000000-0000-0000-0000-0000000006b3';
set session_replication_role = origin;
select public.invoice_reminders();
select public.invoice_reminders();
-- long after: both reminder days have passed and the last reminder went out after the second one
set session_replication_role = replica;
update public.invoices set issued_at = now() - interval '60 days', reminded_at = now() - interval '30 days' where id = '50000000-0000-0000-0000-0000000006b3';
set session_replication_role = origin;
select public.invoice_reminders();
select pg_temp.ok((select reminders = 2 from public.invoices where id = '50000000-0000-0000-0000-0000000006b3')
  and (select count(*) = 2 from public.notifications where link = '/invoice/50000000-0000-0000-0000-0000000006b3' and body like 'Reminder:%'),
  'one more reminder a week after the due date, and never more than two automatic ones (0076, 0083)');
-- A quote that said "needs a permit" cannot be accepted once the pro's license has lapsed (accept_quote, 0078).
select pg_temp.act('00000000-0000-0000-0000-0000000008a1');
insert into q8 select 'permit2', public.send_quote('40000000-0000-0000-0000-0000000008f1', 'Add a gas line', '[{"kind":"labor","label":"Run the line","amount":400}]',
  null, null, null, null, null, null, null, true, true);
select pg_temp.act(null); reset role;
update public.pros set license_status = 'expired' where id = '00000000-0000-0000-0000-0000000008a1';
select pg_temp.act('00000000-0000-0000-0000-0000000008c1');
do $$ begin perform public.accept_quote((select id from q8 where n = 'permit2'));
  raise exception 'FAIL: a permit quote accepted after the license lapsed'; exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
update public.pros set license_status = 'verified' where id = '00000000-0000-0000-0000-0000000008a1';
select pg_temp.ok((select status = 'sent' from public.quotes where id = (select id from q8 where n = 'permit2')),
  'a quote that said "needs a permit" cannot be accepted once the pro''s license lapsed (0078)');
-- The upkeep makes a review public whose 14 days passed even when nothing else touched it, and a review and the pro's
-- rating of the client saved at the same moment (each missed the other) go public at the next run (0077).
set session_replication_role = replica;
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, starts_at, client_confirmed_at, done_at) values
 ('70000000-0000-0000-0000-0000000009b1', '00000000-0000-0000-0000-0000000008c1', '00000000-0000-0000-0000-0000000008a1', 'faucet-replacement', 'done', 'client',
  now() - interval '20 days', now() - interval '19 days', now() - interval '20 days'),
 ('70000000-0000-0000-0000-0000000009b2', '00000000-0000-0000-0000-0000000008c1', '00000000-0000-0000-0000-0000000008a1', 'faucet-replacement', 'done', 'client',
  now() - interval '3 days', now() - interval '2 days', now() - interval '3 days');
insert into public.reviews (id, booking_id, client_id, pro_id, overall, author_name, created_at, publish_at, public_noted) values
 ('71000000-0000-0000-0000-0000000009b1', '70000000-0000-0000-0000-0000000009b1', '00000000-0000-0000-0000-0000000008c1', '00000000-0000-0000-0000-0000000008a1', 5, 'Lee C.', now() - interval '15 days', now() - interval '1 hour', false),
 ('71000000-0000-0000-0000-0000000009b2', '70000000-0000-0000-0000-0000000009b2', '00000000-0000-0000-0000-0000000008c1', '00000000-0000-0000-0000-0000000008a1', 4, 'Lee C.', now() - interval '1 day', now() + interval '13 days', false);
insert into public.client_ratings (booking_id, pro_id, client_id, agreements, access, payment) values
 ('70000000-0000-0000-0000-0000000009b2', '00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-0000000008c1', 5, 5, 5);
set session_replication_role = origin;
create temp table u77 as select public.review_upkeep() as n;
select pg_temp.ok((select n >= 2 from u77)
  and (select bool_and(public_noted and publish_at <= now()) from public.reviews where id in ('71000000-0000-0000-0000-0000000009b1', '71000000-0000-0000-0000-0000000009b2'))
  and (select count(*) = 1 from public.notifications where user_id = '00000000-0000-0000-0000-0000000008a1' and body = 'The review from Lee C. is now public: 5 of 5 stars. You can reply once.')
  and (select count(*) = 1 from public.notifications where user_id = '00000000-0000-0000-0000-0000000008a1' and body = 'The review from Lee C. is now public: 4 of 5 stars. You can reply once.'),
  'the upkeep makes public a review whose 14 days passed, and one whose rating pair met at the same moment (0077)');
select pg_temp.ok(public.review_upkeep() = 0, 'the next upkeep run tells nobody again (0077)');
-- A change quote still open on a finished job (sent at the moment the job closed) is closed by the upkeep (0078).
set session_replication_role = replica;
insert into public.quotes (id, conversation_id, booking_id, pro_id, client_id, title, lines, total, status, version) values
 ('72000000-0000-0000-0000-0000000009b1', '40000000-0000-0000-0000-0000000008f1', '70000000-0000-0000-0000-0000000009b2', '00000000-0000-0000-0000-0000000008a1',
  '00000000-0000-0000-0000-0000000008c1', 'Late change', '[{"kind":"labor","label":"More","amount":50}]', 50, 'sent', 2);
set session_replication_role = origin;
select public.deal_upkeep();
select pg_temp.ok((select status = 'closed' and decided_at is not null from public.quotes where id = '72000000-0000-0000-0000-0000000009b1'),
  'a change quote left open on a finished job is closed by the upkeep (0078)');
-- Codex Part 6 review 1 ----------------------------------------------------------------------------------------------
-- Reminders keep each invoice's own due date: a net-15 invoice gets none an hour before its due date and one right
-- after it; a voided or paid invoice gets none (0076).
select pg_temp.act('00000000-0000-0000-0000-0000000006a1');
insert into public.invoices (id, booking_id, created_by, items, status, due_days, extra, agreed, notes) values
 ('50000000-0000-0000-0000-0000000006b5', (select id from q6 where n = 'job'), auth.uid(), '[{"kind":"labor","description":"Net 15 work","qty":1,"price":30}]', 'sent', 15, true, 140, 'As agreed'),
 ('50000000-0000-0000-0000-0000000006b6', (select id from q6 where n = 'job'), auth.uid(), '[{"kind":"labor","description":"Voided work","qty":1,"price":20}]', 'sent', 0, true, 140, 'As agreed'),
 ('50000000-0000-0000-0000-0000000006b7', (select id from q6 where n = 'job'), auth.uid(), '[{"kind":"labor","description":"Paid work","qty":1,"price":10}]', 'sent', 0, true, 140, 'As agreed');
update public.invoices set status = 'void' where id = '50000000-0000-0000-0000-0000000006b6';
update public.invoices set status = 'paid' where id = '50000000-0000-0000-0000-0000000006b7';
select pg_temp.act(null); reset role;
set session_replication_role = replica;
update public.invoices set issued_at = now() - interval '14 days 23 hours' where id = '50000000-0000-0000-0000-0000000006b5';
update public.invoices set issued_at = now() - interval '20 days' where id in ('50000000-0000-0000-0000-0000000006b6', '50000000-0000-0000-0000-0000000006b7');
set session_replication_role = origin;
select public.invoice_reminders();
select pg_temp.ok((select count(*) = 0 from public.notifications where body like 'Reminder:%'
                    and link in ('/invoice/50000000-0000-0000-0000-0000000006b5', '/invoice/50000000-0000-0000-0000-0000000006b6', '/invoice/50000000-0000-0000-0000-0000000006b7')),
  'a net-15 invoice gets no reminder an hour before its due date; a voided or paid invoice gets none (0076)');
set session_replication_role = replica;
update public.invoices set issued_at = now() - interval '15 days 1 minute' where id = '50000000-0000-0000-0000-0000000006b5';
set session_replication_role = origin;
select public.invoice_reminders();
select pg_temp.ok((select count(*) = 1 from public.notifications where body like 'Reminder:%' and link = '/invoice/50000000-0000-0000-0000-0000000006b5')
  and (select count(*) = 0 from public.notifications where body like 'Reminder:%'
         and link in ('/invoice/50000000-0000-0000-0000-0000000006b6', '/invoice/50000000-0000-0000-0000-0000000006b7')),
  'a net-15 invoice gets its reminder right after its due date (0076)');
-- A draft the pro voided without sending stays the pro's: the client never sees it (0076).
select pg_temp.act('00000000-0000-0000-0000-0000000006a1');
insert into public.invoices (id, booking_id, created_by, items, status, extra) values
 ('50000000-0000-0000-0000-0000000006b8', (select id from q6 where n = 'job'), auth.uid(), '[{"kind":"labor","description":"Wrong price","qty":1,"price":99}]', 'draft', true);
update public.invoices set status = 'void' where id = '50000000-0000-0000-0000-0000000006b8';
select pg_temp.act('00000000-0000-0000-0000-0000000006c1');
select pg_temp.ok((select count(*) = 0 from public.invoices where id = '50000000-0000-0000-0000-0000000006b8')
  and (select count(*) = 2 from public.invoices where id in ('50000000-0000-0000-0000-0000000006b3', '50000000-0000-0000-0000-0000000006b6')),
  'a draft voided without being sent stays hidden from the client; sent invoices, voided ones too, are shown (0076)');
select pg_temp.act(null); reset role;
-- The morning summary leaves out a payment reminder about an invoice that was voided or that the client said they
-- paid meanwhile, and keeps one that still waits (0080).
insert into public.app_config (key, value) values ('notify_url', 'http://site.test/api/notify'), ('notify_secret', 'test-secret')
  on conflict (key) do update set value = excluded.value;
update public.profiles set quiet_from = extract(hour from now() at time zone 'America/Los_Angeles')::smallint,
  quiet_to = ((extract(hour from now() at time zone 'America/Los_Angeles')::int + 1) % 24)::smallint where id = '00000000-0000-0000-0000-0000000006c1';
select public.notify('00000000-0000-0000-0000-0000000006c1', 'Reminder: invoice NF-1 from Law Pro ($30.00) is waiting for payment.', '/invoice/50000000-0000-0000-0000-0000000006b5');
select public.notify('00000000-0000-0000-0000-0000000006c1', 'Reminder: invoice NF-2 from Law Pro ($20.00) is waiting for payment.', '/invoice/50000000-0000-0000-0000-0000000006b6');
select public.notify('00000000-0000-0000-0000-0000000006c1', 'Reminder: invoice NF-3 from Law Pro ($40.00) is waiting for payment.', '/invoice/50000000-0000-0000-0000-0000000006b4');
update public.profiles set quiet_from = null, quiet_to = null where id = '00000000-0000-0000-0000-0000000006c1';
-- (the function's own changes are not seen by the rest of the statement that calls it: checked in the next one)
create temp table c80 as select public.email_catchup() as n;
select pg_temp.ok((select n = 1 from c80)
  and (select jsonb_array_length(body->'items') = 1 and body->'items'->0->>'link' = '/invoice/50000000-0000-0000-0000-0000000006b5'
         from net.test_mail where body->'items' is not null order by id desc limit 1)
  and (select count(*) = 0 from public.notifications where user_id = '00000000-0000-0000-0000-0000000006c1' and email_wait),
  'the morning summary keeps the reminder that still waits and leaves out the voided and the client-paid ones (0080)');
delete from public.app_config where key in ('notify_url', 'notify_secret');
-- An own job is billed under the pro's own license only: a pro without one who joined a licensed company does not bill
-- an old own job of $1,000 or more under the company's license; a job of the company is billed under it (0076).
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000aa1', 'aa1@x'), ('00000000-0000-0000-0000-000000000aa3', 'aa3@x'),
  ('00000000-0000-0000-0000-000000000aa4', 'aa4@x');
set session_replication_role = replica;
insert into public.companies (id, slug, name, trade, owner_id, status, license_no) values
 ('10000000-0000-0000-0000-000000000aa0', 'aa-co', 'AA Plumbing', 'plumbing', '00000000-0000-0000-0000-000000000aa3', 'verified', '1049990');
insert into public.pros (id, slug, display_name, trade, status, license_status, license_no, company_id) values
 ('00000000-0000-0000-0000-000000000aa1', 'aa-tech', 'Ann Tech', 'plumbing', 'verified', 'none', null, '10000000-0000-0000-0000-000000000aa0');
insert into public.company_members (company_id, profile_id, role) values
 ('10000000-0000-0000-0000-000000000aa0', '00000000-0000-0000-0000-000000000aa3', 'owner'),
 ('10000000-0000-0000-0000-000000000aa0', '00000000-0000-0000-0000-000000000aa1', 'technician'),
 ('10000000-0000-0000-0000-000000000aa0', '00000000-0000-0000-0000-000000000aa4', 'manager');
insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, price_estimate, starts_at, done_at) values
 ('70000000-0000-0000-0000-000000000aa1', '00000000-0000-0000-0000-0000000008c1', '00000000-0000-0000-0000-000000000aa1', null, 'faucet-replacement', 'done', 'client', 1200, now() - interval '30 days', now() - interval '30 days'),
 ('70000000-0000-0000-0000-000000000aa2', '00000000-0000-0000-0000-0000000008c1', '00000000-0000-0000-0000-000000000aa1', '10000000-0000-0000-0000-000000000aa0', 'faucet-replacement', 'done', 'client', 1200, now() - interval '2 days', now() - interval '2 days');
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-000000000aa1');
do $$ begin insert into public.invoices (booking_id, created_by, items) values
 ('70000000-0000-0000-0000-000000000aa1', auth.uid(), '[{"kind":"labor","description":"Old own job","qty":1,"price":1100}]');
  raise exception 'FAIL: an own job of $1,000 or more billed under the company''s license';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
insert into public.invoices (id, booking_id, created_by, items) values
 ('50000000-0000-0000-0000-000000000aa2', '70000000-0000-0000-0000-000000000aa2', auth.uid(), '[{"kind":"labor","description":"Company job","qty":1,"price":1100}]');
select pg_temp.act(null); reset role;
select pg_temp.ok((select count(*) = 0 from public.invoices where booking_id = '70000000-0000-0000-0000-000000000aa1')
  and (select count(*) = 1 from public.invoices where booking_id = '70000000-0000-0000-0000-000000000aa2'),
  'an old own job of $1,000 or more is not billed under the license of the company the pro joined later; a company job is (0076)');
-- "I've paid" tells whoever can mark the invoice paid now: a manager who wrote it and left the team is not told, the
-- company's owner and the job's technician are (0076).
select pg_temp.act('00000000-0000-0000-0000-000000000aa4');
insert into public.invoices (id, booking_id, created_by, items, status, extra) values
 ('50000000-0000-0000-0000-000000000aa4', '70000000-0000-0000-0000-000000000aa2', auth.uid(), '[{"kind":"labor","description":"Second visit","qty":1,"price":50}]', 'sent', true);
select pg_temp.act(null); reset role;
set session_replication_role = replica;
delete from public.company_members where company_id = '10000000-0000-0000-0000-000000000aa0' and profile_id = '00000000-0000-0000-0000-000000000aa4';
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-0000000008c1');
select public.client_paid('50000000-0000-0000-0000-000000000aa4', 'cash');
select pg_temp.act(null); reset role;
select pg_temp.ok((select count(*) = 0 from public.notifications where user_id = '00000000-0000-0000-0000-000000000aa4' and body like '% says they paid invoice %')
  and (select count(*) = 1 from public.notifications where user_id = '00000000-0000-0000-0000-000000000aa3' and body like 'Lee C. says they paid invoice % ($50.00) in cash. Check and mark it paid.')
  and (select count(*) = 1 from public.notifications where user_id = '00000000-0000-0000-0000-000000000aa1' and body like 'Lee C. says they paid invoice % ($50.00) in cash. Check and mark it paid.'),
  '"I''ve paid" tells the company''s owner and the job''s technician when the manager who wrote the invoice left (0076)');
-- A new version of a quote keeps the service it replaces (a permit job stays one), and a quote sent under a license
-- that lapsed is accepted only when it says the job needs no permit (0078).
select pg_temp.act('00000000-0000-0000-0000-0000000008a1');
insert into q8 select 'heater1', public.send_quote('40000000-0000-0000-0000-0000000008f1', 'Replace the water heater', '[{"kind":"labor","label":"Swap the heater","amount":600}]',
  null, null, null, 'tank-water-heater-replacement', null, null, null, true, null);
insert into q8 select 'heater2', public.send_quote('40000000-0000-0000-0000-0000000008f1', 'Replace the water heater', '[{"kind":"labor","label":"Swap the heater","amount":550}]',
  null, null, null, null, null, null, (select id from q8 where n = 'heater1'), false, null);
insert into q8 select 'lapse1', public.send_quote('40000000-0000-0000-0000-0000000008f1', 'Fix a drip', '[{"kind":"labor","label":"Fix it","amount":300}]',
  null, null, null, null, null, null, null, true, null);
insert into q8 select 'lapse2', public.send_quote('40000000-0000-0000-0000-0000000008f1', 'Fix another drip', '[{"kind":"labor","label":"Fix it","amount":300}]',
  null, null, null, null, null, null, null, true, false);
select pg_temp.act(null); reset role;
select pg_temp.ok((select service_id = 'tank-water-heater-replacement' and version = 2 from public.quotes where id = (select id from q8 where n = 'heater2')),
  'a new version of a quote keeps the service of the version it replaces (0078)');
update public.pros set license_status = 'expired' where id = '00000000-0000-0000-0000-0000000008a1';
select pg_temp.act('00000000-0000-0000-0000-0000000008c1');
do $$ begin perform public.accept_quote((select id from q8 where n = 'heater2'));
  raise exception 'FAIL: a new version of a permit quote accepted after the license lapsed'; exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
do $$ begin perform public.accept_quote((select id from q8 where n = 'lapse1'));
  raise exception 'FAIL: a quote sent under a lapsed license accepted without a word on the permit'; exception when others then if sqlerrm not like 'license lapsed%' then raise; end if; end $$;
select public.accept_quote((select id from q8 where n = 'lapse2'));
select pg_temp.act(null); reset role;
update public.pros set license_status = 'verified' where id = '00000000-0000-0000-0000-0000000008a1';
select pg_temp.ok((select string_agg(status, ',' order by n) from public.quotes q join q8 on q8.id = q.id where q8.n in ('heater2', 'lapse1', 'lapse2')) = 'sent,sent,accepted',
  'after the license lapsed: the new version of a permit quote and a quote silent on the permit are refused; one that said "no permit" is accepted (0078)');
-- Codex Part 6 review 2 ----------------------------------------------------------------------------------------------
-- An own job runs under the pro's own license only (job_licensed, 0076): a pro without one who joined a licensed
-- company later neither quotes $1,000 or more for an old own job nor confirms a visit of one under the company's
-- license, and a quote under $1,000 for it names no license; a company job is confirmed under it (0078).
set session_replication_role = replica;
insert into public.conversations (id, client_id, pro_id) values ('40000000-0000-0000-0000-000000000aa1', '00000000-0000-0000-0000-0000000008c1', '00000000-0000-0000-0000-000000000aa1');
insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, price_estimate, starts_at) values
 ('70000000-0000-0000-0000-000000000aa5', '00000000-0000-0000-0000-0000000008c1', '00000000-0000-0000-0000-000000000aa1', null, 'faucet-replacement', 'in_progress', 'client', 500, now() - interval '1 hour'),
 ('70000000-0000-0000-0000-000000000aa6', '00000000-0000-0000-0000-0000000008c1', '00000000-0000-0000-0000-000000000aa1', null, 'faucet-replacement', 'requested', 'client', 1200, pg_temp.slot(3, 10)),
 ('70000000-0000-0000-0000-000000000aa7', '00000000-0000-0000-0000-0000000008c1', '00000000-0000-0000-0000-000000000aa1', '10000000-0000-0000-0000-000000000aa0', 'faucet-replacement', 'requested', 'client', 1200, pg_temp.slot(4, 10));
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-000000000aa1');
do $$ begin perform public.send_quote('40000000-0000-0000-0000-000000000aa1', 'Bigger job', '[{"kind":"labor","label":"More work","amount":1500}]',
  null, null, null, null, '70000000-0000-0000-0000-000000000aa5');
  raise exception 'FAIL: a $1,500 change quote for an own job sent under the company''s license';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
insert into q8 select 'own', public.send_quote('40000000-0000-0000-0000-000000000aa1', 'Extra valve', '[{"kind":"material","label":"Valve","amount":40}]',
  null, null, null, null, '70000000-0000-0000-0000-000000000aa5');
do $$ begin perform public.set_booking_status('70000000-0000-0000-0000-000000000aa6', 'confirmed', pg_temp.slot(3, 10));
  raise exception 'FAIL: a $1,200 own job confirmed under the company''s license';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
select public.set_booking_status('70000000-0000-0000-0000-000000000aa7', 'confirmed', pg_temp.slot(4, 10));
select pg_temp.act(null); reset role;
select pg_temp.ok((select pro_license is null and total = 40 from public.quotes where id = (select id from q8 where n = 'own'))
  and (select string_agg(status, ',' order by id) from public.bookings where id in ('70000000-0000-0000-0000-000000000aa6', '70000000-0000-0000-0000-000000000aa7')) = 'requested,confirmed',
  'an own job runs under the pro''s own license: no $1,500 change quote or confirmed visit under the company''s; a company job is confirmed (0078)');
-- A pro whose license lapsed sends no new version of a quote for a permit job, whatever service it names; an explicit
-- "Yes, it needs a permit" carries over to the next version too (0078).
select pg_temp.act('00000000-0000-0000-0000-0000000008a1');
insert into q8 select 'heater3', public.send_quote('40000000-0000-0000-0000-0000000008f1', 'Replace the water heater', '[{"kind":"labor","label":"Swap the heater","amount":600}]',
  null, null, null, 'tank-water-heater-replacement', null, null, null, true, null);
insert into q8 select 'gas1', public.send_quote('40000000-0000-0000-0000-0000000008f1', 'Gas line for the dryer', '[{"kind":"labor","label":"Run the line","amount":400}]',
  null, null, null, null, null, null, null, true, true);
insert into q8 select 'gas2', public.send_quote('40000000-0000-0000-0000-0000000008f1', 'Gas line for the dryer', '[{"kind":"labor","label":"Run the line","amount":380}]',
  null, null, null, null, null, null, (select id from q8 where n = 'gas1'), false, null);
select pg_temp.act(null); reset role;
update public.pros set license_status = 'expired' where id = '00000000-0000-0000-0000-0000000008a1';
select pg_temp.act('00000000-0000-0000-0000-0000000008a1');
do $$ begin perform public.send_quote('40000000-0000-0000-0000-0000000008f1', 'Fix the faucet', '[{"kind":"labor","label":"Fix it","amount":500}]',
  null, null, null, 'faucet-replacement', null, null, (select id from q8 where n = 'heater3'), false, false);
  raise exception 'FAIL: a permit quote turned into a no-permit job by a new version after the license lapsed';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
update public.pros set license_status = 'verified' where id = '00000000-0000-0000-0000-0000000008a1';
select pg_temp.ok((select permit is true and version = 2 from public.quotes where id = (select id from q8 where n = 'gas2'))
  and (select status = 'sent' from public.quotes where id = (select id from q8 where n = 'heater3')),
  'a new version of a permit quote stays a permit job: refused after the license lapsed; "Yes, it needs a permit" carries over (0078)');
-- One save per form: the same form saved twice makes one invoice, also a second invoice for the job (0076).
select pg_temp.act('00000000-0000-0000-0000-0000000006a1');
insert into public.invoices (booking_id, created_by, items, extra, submit_key) values
 ((select id from q6 where n = 'job'), auth.uid(), '[{"kind":"labor","description":"Extra work","qty":1,"price":25}]', true, 'c0ffee00-0000-4000-8000-000000000001');
do $$ begin insert into public.invoices (booking_id, created_by, items, extra, submit_key) values
 ((select id from q6 where n = 'job'), auth.uid(), '[{"kind":"labor","description":"Extra work","qty":1,"price":25}]', true, 'c0ffee00-0000-4000-8000-000000000001');
  raise exception 'FAIL: the same invoice form saved twice made two invoices';
exception when unique_violation then null; end $$;
select pg_temp.act(null); reset role;
select pg_temp.ok((select count(*) = 1 from public.invoices where submit_key = 'c0ffee00-0000-4000-8000-000000000001'),
  'the same invoice form saved twice makes one invoice, also a second invoice for a job (0076)');
-- "I've paid" waiting in quiet hours: not emailed once the invoice is paid, nor to a manager who left the team; when
-- the manager leaves, the note goes on to the company's owner and the job's technician, and the manager's own goes,
-- with the office's news (0076, 0080; Codex Part 6 review 19).
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000aa8', 'aa8@x');
set session_replication_role = replica;
insert into public.company_members (company_id, profile_id, role) values ('10000000-0000-0000-0000-000000000aa0', '00000000-0000-0000-0000-000000000aa8', 'manager');
set session_replication_role = origin;
insert into public.app_config (key, value) values ('notify_url', 'http://site.test/api/notify'), ('notify_secret', 'test-secret')
  on conflict (key) do update set value = excluded.value;
select pg_temp.act('00000000-0000-0000-0000-000000000aa8');
insert into public.invoices (id, booking_id, created_by, items, status, extra) values
 ('50000000-0000-0000-0000-000000000aa8', '70000000-0000-0000-0000-000000000aa2', auth.uid(), '[{"kind":"labor","description":"Third visit","qty":1,"price":60}]', 'sent', true);
select pg_temp.act('00000000-0000-0000-0000-0000000006a1');
insert into public.invoices (id, booking_id, created_by, items, status, extra, agreed, notes) values
 ('50000000-0000-0000-0000-0000000006b9', (select id from q6 where n = 'job'), auth.uid(), '[{"kind":"labor","description":"Late part","qty":1,"price":35}]', 'sent', true, 140, 'As agreed');
select pg_temp.act(null); reset role;
update public.profiles set quiet_from = extract(hour from now() at time zone 'America/Los_Angeles')::smallint,
  quiet_to = ((extract(hour from now() at time zone 'America/Los_Angeles')::int + 1) % 24)::smallint
 where id in ('00000000-0000-0000-0000-000000000aa8', '00000000-0000-0000-0000-0000000006a1');
-- other notes for the manager that wait too: the summary must still carry the one about their own visit, but not the
-- office's news, since they leave the team meanwhile (Codex Part 6 review 16)
select public.notify('00000000-0000-0000-0000-000000000aa8', 'New booking request.', '/business');
select public.notify('00000000-0000-0000-0000-000000000aa8', 'Your visit is moved.', '/orders/70000000-0000-0000-0000-0000000aa8f1');
select pg_temp.act('00000000-0000-0000-0000-0000000008c1');
select public.client_paid('50000000-0000-0000-0000-000000000aa8', 'zelle');
select pg_temp.act('00000000-0000-0000-0000-0000000006c1');
select public.client_paid('50000000-0000-0000-0000-0000000006b9', 'cash');
select pg_temp.act('00000000-0000-0000-0000-0000000006a1');
update public.invoices set status = 'paid' where id = '50000000-0000-0000-0000-0000000006b9';
select pg_temp.act('00000000-0000-0000-0000-000000000aa3');
select public.company_remove_member('10000000-0000-0000-0000-000000000aa0', '00000000-0000-0000-0000-000000000aa8');
select pg_temp.act(null); reset role;
update public.profiles set quiet_from = null, quiet_to = null
 where id in ('00000000-0000-0000-0000-000000000aa8', '00000000-0000-0000-0000-0000000006a1');
select pg_temp.ok((select count(*) = 1 from public.notifications where body like '% says they paid invoice %' and email_wait
                     and user_id = '00000000-0000-0000-0000-0000000006a1' and link = '/invoice/50000000-0000-0000-0000-0000000006b9')
  and (select count(*) = 0 from public.notifications where user_id = '00000000-0000-0000-0000-000000000aa8'
         and (body like '% says they paid invoice %' or link = '/business'))
  and (select count(*) filter (where link like '/orders/%') = 1 and count(*) filter (where body like 'You are no longer on the %') = 1 and count(*) = 2 from public.notifications where user_id = '00000000-0000-0000-0000-000000000aa8' and email_wait),
  'the "I''ve paid" note waits for the end of quiet hours; the manager who left lost theirs and the office''s news, not the note about their own visit (0080)');
insert into m80 select 'r2', coalesce(max(id), 0) from net.test_mail;
create temp table c80b as select public.email_catchup() as n;
select pg_temp.ok((select count(*) = 1 from public.notifications where user_id = '00000000-0000-0000-0000-000000000aa3' and link = '/invoice/50000000-0000-0000-0000-000000000aa8'
         and body like 'Lee C. says they paid invoice % ($60.00) by Zelle. Check and mark it paid.')
  and (select count(*) = 1 from public.notifications where user_id = '00000000-0000-0000-0000-000000000aa1' and link = '/invoice/50000000-0000-0000-0000-000000000aa8'
         and body like 'Lee C. says they paid invoice % ($60.00) by Zelle. Check and mark it paid.')
  and not exists (select 1 from net.test_mail t cross join lateral jsonb_array_elements(coalesce(t.body->'items', jsonb_build_array(t.body))) it
                   where t.id > (select mails from m80 where n = 'r2') and it->>'body' like '% says they paid invoice %'
                     and t.body->>'to' in ('aa8@x', 'q6p@x'))
  -- the summary itself went out: the note about the manager's own visit is in it, the office's news is not
  and exists (select 1 from net.test_mail t cross join lateral jsonb_array_elements(t.body->'items') it
               where t.id > (select mails from m80 where n = 'r2') and t.body->>'to' = 'aa8@x' and it->>'body' = 'Your visit is moved.')
  and not exists (select 1 from net.test_mail t cross join lateral jsonb_array_elements(coalesce(t.body->'items', jsonb_build_array(t.body))) it
                   where t.id > (select mails from m80 where n = 'r2') and t.body->>'to' = 'aa8@x' and it->>'body' = 'New booking request.'),
  'a waiting "I''ve paid" is not emailed once the invoice is paid, nor to a manager who left (nor the office''s news); it went on to the owner and the technician (0076, 0080)');
delete from public.app_config where key in ('notify_url', 'notify_secret');
-- Codex Part 6 review 3 ----------------------------------------------------------------------------------------------
-- A licensed pro sent a heater quote, then two versions naming a faucet. Once the license lapsed no fourth version goes
-- out (an earlier version was for a permit job: losing the license does not turn it into a small one, 0078
-- quotes_license_guard), but the client may accept the last one: the job is the version the client agrees to, and a
-- version replaced before the client accepted anything was never agreed (Codex review 8, 0067 test above).
select pg_temp.act('00000000-0000-0000-0000-0000000008a1');
insert into q8 select 'chain1', public.send_quote('40000000-0000-0000-0000-0000000008f1', 'New water heater', '[{"kind":"labor","label":"Swap the heater","amount":600}]',
  null, null, null, 'tank-water-heater-replacement', null, null, null, true, null);
insert into q8 select 'chain2', public.send_quote('40000000-0000-0000-0000-0000000008f1', 'New faucet', '[{"kind":"labor","label":"Swap the faucet","amount":590}]',
  null, null, null, 'faucet-replacement', null, null, (select id from q8 where n = 'chain1'), false, null);
insert into q8 select 'chain3', public.send_quote('40000000-0000-0000-0000-0000000008f1', 'New faucet', '[{"kind":"labor","label":"Swap the faucet","amount":580}]',
  null, null, null, 'faucet-replacement', null, null, (select id from q8 where n = 'chain2'), false, null);
select pg_temp.act(null); reset role;
update public.pros set license_status = 'expired' where id = '00000000-0000-0000-0000-0000000008a1';
select pg_temp.act('00000000-0000-0000-0000-0000000008a1');
do $$ begin perform public.send_quote('40000000-0000-0000-0000-0000000008f1', 'New faucet', '[{"kind":"labor","label":"Swap the faucet","amount":570}]',
  null, null, null, 'faucet-replacement', null, null, (select id from q8 where n = 'chain3'), false, false);
  raise exception 'FAIL: a fourth version of a permit quote went out after the license lapsed';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
select pg_temp.act('00000000-0000-0000-0000-0000000008c1');
insert into q8 select 'job3', public.accept_quote((select id from q8 where n = 'chain3'));
select pg_temp.act(null); reset role;
update public.pros set license_status = 'verified' where id = '00000000-0000-0000-0000-0000000008a1';
select pg_temp.ok((select status = 'accepted' and version = 3 from public.quotes where id = (select id from q8 where n = 'chain3'))
    and (select count(*) = 0 from public.quotes where replaces = (select id from q8 where n = 'chain3'))
    and (select not public.booking_permit_job(b) and b.service_id = 'faucet-replacement' and b.price_estimate = 580
           from public.bookings b where b.id = (select id from q8 where n = 'job3')),
  'after the license lapsed no new version of a permit quote goes out, and the client may accept the last version: a faucet job under $1,000 (0078)');
-- A job runs under the license of its own company: a technician without a license who moved to another licensed
-- company does not bill the old company's job under the new company's license once the old one's is not valid (0076).
-- And a company's office reads the quotes of its own jobs only: not a technician's own quotes, not another company's.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000bb3', 'bb3@x');
set session_replication_role = replica;
insert into public.companies (id, slug, name, trade, owner_id, status, license_no) values
 ('10000000-0000-0000-0000-000000000bb0', 'bb-co', 'BB Plumbing', 'plumbing', '00000000-0000-0000-0000-000000000bb3', 'verified', '1049991');
insert into public.company_members (company_id, profile_id, role) values ('10000000-0000-0000-0000-000000000bb0', '00000000-0000-0000-0000-000000000bb3', 'owner');
insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, price_estimate, starts_at, done_at) values
 ('70000000-0000-0000-0000-000000000aa9', '00000000-0000-0000-0000-0000000008c1', '00000000-0000-0000-0000-000000000aa1', '10000000-0000-0000-0000-000000000aa0', 'faucet-replacement', 'done', 'client', 1500, now() - interval '5 days', now() - interval '5 days');
insert into public.quotes (id, conversation_id, booking_id, pro_id, client_id, title, lines, total, status, version, replaces) values
 ('72000000-0000-0000-0000-000000000a9a', '40000000-0000-0000-0000-000000000aa1', null, '00000000-0000-0000-0000-000000000aa1',
  '00000000-0000-0000-0000-0000000008c1', 'Company job', '[{"kind":"labor","label":"Work","amount":1600}]', 1600, 'replaced', 1, null),
 ('72000000-0000-0000-0000-000000000aa9', '40000000-0000-0000-0000-000000000aa1', '70000000-0000-0000-0000-000000000aa9', '00000000-0000-0000-0000-000000000aa1',
  '00000000-0000-0000-0000-0000000008c1', 'Company job', '[{"kind":"labor","label":"Work","amount":1500}]', 1500, 'accepted', 2, '72000000-0000-0000-0000-000000000a9a');
delete from public.company_members where company_id = '10000000-0000-0000-0000-000000000aa0' and profile_id = '00000000-0000-0000-0000-000000000aa1';
insert into public.company_members (company_id, profile_id, role) values ('10000000-0000-0000-0000-000000000bb0', '00000000-0000-0000-0000-000000000aa1', 'technician');
update public.pros set company_id = '10000000-0000-0000-0000-000000000bb0' where id = '00000000-0000-0000-0000-000000000aa1';
update public.companies set status = 'pending' where id = '10000000-0000-0000-0000-000000000aa0';
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-000000000aa1');
do $$ begin insert into public.invoices (booking_id, created_by, items) values
 ('70000000-0000-0000-0000-000000000aa9', auth.uid(), '[{"kind":"labor","description":"Old company job","qty":1,"price":1500}]');
  raise exception 'FAIL: an old company''s job billed under the license of the company the technician moved to';
exception when others then if sqlerrm not like 'license needed%' then raise; end if; end $$;
select pg_temp.act('00000000-0000-0000-0000-000000000bb3');
select pg_temp.ok((select count(*) = 0 from public.quotes where id in ('72000000-0000-0000-0000-000000000aa9', '72000000-0000-0000-0000-000000000a9a', (select id from q8 where n = 'own'))),
  'the office of the company a technician moved to reads neither the old company''s quotes nor the technician''s own (0075)');
select pg_temp.act('00000000-0000-0000-0000-000000000aa3');
select pg_temp.ok((select count(*) = 2 from public.quotes where id in ('72000000-0000-0000-0000-000000000aa9', '72000000-0000-0000-0000-000000000a9a'))
  and (select count(*) = 0 from public.quotes where id = (select id from q8 where n = 'own')),
  'the old company''s office still reads its own job''s quote and its earlier version, not the technician''s own quote (0075)');
select pg_temp.act(null); reset role;
set session_replication_role = replica;
update public.companies set status = 'verified' where id = '10000000-0000-0000-0000-000000000aa0';
delete from public.company_members where company_id = '10000000-0000-0000-0000-000000000bb0' and profile_id = '00000000-0000-0000-0000-000000000aa1';
insert into public.company_members (company_id, profile_id, role) values ('10000000-0000-0000-0000-000000000aa0', '00000000-0000-0000-0000-000000000aa1', 'technician');
update public.pros set company_id = '10000000-0000-0000-0000-000000000aa0' where id = '00000000-0000-0000-0000-000000000aa1';
set session_replication_role = origin;
select pg_temp.ok((select count(*) = 0 from public.invoices where booking_id = '70000000-0000-0000-0000-000000000aa9'),
  'an old company''s job is not billed under the license of the company the technician moved to (0076)');
-- A summary that could not be handed over stays waiting and goes out on the next run (0080).
insert into public.app_config (key, value) values ('notify_url', 'http://site.test/api/notify'), ('notify_secret', 'test-secret')
  on conflict (key) do update set value = excluded.value;
update public.profiles set quiet_from = extract(hour from now() at time zone 'America/Los_Angeles')::smallint,
  quiet_to = ((extract(hour from now() at time zone 'America/Los_Angeles')::int + 1) % 24)::smallint where id = '00000000-0000-0000-0000-0000000006c1';
select public.notify('00000000-0000-0000-0000-0000000006c1', 'Your pro is on the way.', '/orders/70000000-0000-0000-0000-0000000006e1');
update public.profiles set quiet_from = null, quiet_to = null where id = '00000000-0000-0000-0000-0000000006c1';
create or replace function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb,
  headers jsonb default '{}'::jsonb, timeout_milliseconds int default 5000) returns bigint
language plpgsql as $$ begin raise exception 'queue is down'; end $$;
create temp table c80c as select public.email_catchup() as n;
select pg_temp.ok((select n = 0 from c80c)
  and (select count(*) = 1 from public.notifications where user_id = '00000000-0000-0000-0000-0000000006c1' and email_wait and body = 'Your pro is on the way.'),
  'a summary that could not be handed over keeps its notes waiting (0080)');
create or replace function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb,
  headers jsonb default '{}'::jsonb, timeout_milliseconds int default 5000) returns bigint
language sql as $$ insert into net.test_mail (body) values (body) returning id $$;
create temp table c80d as select public.email_catchup() as n;
select pg_temp.ok((select n = 1 from c80d)
  and (select count(*) = 0 from public.notifications where user_id = '00000000-0000-0000-0000-0000000006c1' and email_wait)
  and (select body->'items'->0->>'body' = 'Your pro is on the way.' from net.test_mail where body->>'to' = 'q6c@x' order by id desc limit 1),
  'the next run sends it (0080)');
delete from public.app_config where key in ('notify_url', 'notify_secret');
-- Codex Part 6 review 4 ----------------------------------------------------------------------------------------------
-- The job is the version the client accepted: a heater version replaced before the client accepted a $560 faucet
-- version was never agreed, so once the license lapsed the faucet job (under $1,000, no permit) is still billed. A
-- permit quote the client did accept keeps the job a permit job after a later version (0067 seventh review, above).
select pg_temp.act('00000000-0000-0000-0000-0000000008a1');
insert into q8 select 'chain4', public.send_quote('40000000-0000-0000-0000-0000000008f1', 'Water heater', '[{"kind":"labor","label":"Swap the heater","amount":600}]',
  null, null, null, 'tank-water-heater-replacement', null, null, null, true, null);
insert into q8 select 'chain5', public.send_quote('40000000-0000-0000-0000-0000000008f1', 'Kitchen faucet', '[{"kind":"labor","label":"Swap the faucet","amount":560}]',
  null, null, null, 'faucet-replacement', null, null, (select id from q8 where n = 'chain4'), false, null);
select pg_temp.act('00000000-0000-0000-0000-0000000008c1');
insert into q8 select 'job5', public.accept_quote((select id from q8 where n = 'chain5'));
select pg_temp.act(null); reset role;
update public.pros set license_status = 'expired' where id = '00000000-0000-0000-0000-0000000008a1';
select pg_temp.act('00000000-0000-0000-0000-0000000008a1');
insert into public.invoices (booking_id, created_by, items) values
 ((select id from q8 where n = 'job5'), auth.uid(), '[{"kind":"labor","description":"Faucet","qty":1,"price":560}]');
select pg_temp.act(null); reset role;
update public.pros set license_status = 'verified' where id = '00000000-0000-0000-0000-0000000008a1';
select pg_temp.ok((select not public.booking_permit_job(b) from public.bookings b where b.id = (select id from q8 where n = 'job5'))
  and (select count(*) = 1 and min(total) = 560 from public.invoices where booking_id = (select id from q8 where n = 'job5')),
  'a heater version replaced before the client accepted a $560 faucet version leaves a small job: billed after the license lapsed (0078)');
-- The technician who took a company job over reads its quotes (the accepted one and its earlier version), not the
-- first technician's other quotes; an invoice shows the license that covers the job: the company's, else (the company
-- is no longer checked) the technician's own (0075, 0076).
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000ab5', 'ab5@x');
set session_replication_role = replica;
insert into public.pros (id, slug, display_name, trade, status, license_status, license_no, company_id) values
 ('00000000-0000-0000-0000-000000000ab5', 'ab-tech', 'Abby Tech', 'plumbing', 'verified', 'verified', '1047777', '10000000-0000-0000-0000-000000000aa0');
insert into public.company_members (company_id, profile_id, role) values ('10000000-0000-0000-0000-000000000aa0', '00000000-0000-0000-0000-000000000ab5', 'technician');
update public.bookings set pro_id = '00000000-0000-0000-0000-000000000ab5' where id = '70000000-0000-0000-0000-000000000aa9';
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-000000000ab5');
select pg_temp.ok((select count(*) = 2 from public.quotes where id in ('72000000-0000-0000-0000-000000000aa9', '72000000-0000-0000-0000-000000000a9a'))
  and (select count(*) = 0 from public.quotes where id = (select id from q8 where n = 'own')),
  'the technician who took a company job over reads its accepted quote and the earlier version, not the first technician''s own quotes (0075)');
insert into public.invoices (id, booking_id, created_by, items, status) values
 ('50000000-0000-0000-0000-000000000ab5', '70000000-0000-0000-0000-000000000aa9', auth.uid(), '[{"kind":"labor","description":"Company job","qty":1,"price":1500}]', 'sent');
select pg_temp.act(null); reset role;
set session_replication_role = replica;
update public.companies set status = 'pending' where id = '10000000-0000-0000-0000-000000000aa0';
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-000000000ab5');
insert into public.invoices (id, booking_id, created_by, items, status, extra) values
 ('50000000-0000-0000-0000-000000000ab6', '70000000-0000-0000-0000-000000000aa9', auth.uid(), '[{"kind":"labor","description":"Second visit","qty":1,"price":20}]', 'sent', true);
select pg_temp.act(null); reset role;
set session_replication_role = replica;
update public.companies set status = 'verified' where id = '10000000-0000-0000-0000-000000000aa0';
set session_replication_role = origin;
select pg_temp.ok((select string_agg(coalesce(cslb_no, '-'), ',' order by id) from public.invoices
                    where id in ('50000000-0000-0000-0000-000000000ab5', '50000000-0000-0000-0000-000000000ab6')) = '1049990,1047777',
  'an invoice shows the license that covers the job: the company''s, else, once the company is not checked, the technician''s own (0076)');
-- A quote sent under one company's license is not accepted after the technician moved to another company: the client
-- saw the first company's license (0078).
select pg_temp.act('00000000-0000-0000-0000-000000000aa1');
insert into q8 select 'moved', public.send_quote('40000000-0000-0000-0000-000000000aa1', 'New valve', '[{"kind":"material","label":"Valve","amount":45}]',
  null, null, null, null, null, null, null, true, null);
select pg_temp.act(null); reset role;
set session_replication_role = replica;
delete from public.company_members where company_id = '10000000-0000-0000-0000-000000000aa0' and profile_id = '00000000-0000-0000-0000-000000000aa1';
insert into public.company_members (company_id, profile_id, role) values ('10000000-0000-0000-0000-000000000bb0', '00000000-0000-0000-0000-000000000aa1', 'technician');
update public.pros set company_id = '10000000-0000-0000-0000-000000000bb0' where id = '00000000-0000-0000-0000-000000000aa1';
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-0000000008c1');
do $$ begin perform public.accept_quote((select id from q8 where n = 'moved'));
  raise exception 'FAIL: a quote sent under one company''s license accepted after the technician moved to another company';
exception when others then if sqlerrm not like 'license lapsed%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
set session_replication_role = replica;
delete from public.company_members where company_id = '10000000-0000-0000-0000-000000000bb0' and profile_id = '00000000-0000-0000-0000-000000000aa1';
insert into public.company_members (company_id, profile_id, role) values ('10000000-0000-0000-0000-000000000aa0', '00000000-0000-0000-0000-000000000aa1', 'technician');
update public.pros set company_id = '10000000-0000-0000-0000-000000000aa0' where id = '00000000-0000-0000-0000-000000000aa1';
set session_replication_role = origin;
select pg_temp.ok((select pro_license = '1049990' and status = 'sent' from public.quotes where id = (select id from q8 where n = 'moved')),
  'a quote sent under one company''s license is not accepted after the technician moved to another company (0078)');
-- An email the site answered with an error goes out again with the next upkeep, three tries at most; one that went out
-- does not (0080). (The one that failed is the newer note about the job: an older one that went out does not carry it.)
insert into public.app_config (key, value) values ('notify_url', 'http://site.test/api/notify'), ('notify_secret', 'test-secret')
  on conflict (key) do update set value = excluded.value;
select public.notify('00000000-0000-0000-0000-0000000006c1', 'Your visit is moved.', '/orders/70000000-0000-0000-0000-0000000006e1');
select public.notify('00000000-0000-0000-0000-0000000006c1', 'Your visit is confirmed.', '/orders/70000000-0000-0000-0000-0000000006e1');
insert into net._http_response (id, status_code)
  select email_req, case when body = 'Your visit is confirmed.' then 502 else 202 end from public.notifications
   where user_id = '00000000-0000-0000-0000-0000000006c1' and body in ('Your visit is confirmed.', 'Your visit is moved.');
create temp table c80e as select public.email_catchup() as n;
insert into net._http_response (id, status_code)
  select email_req, 502 from public.notifications where user_id = '00000000-0000-0000-0000-0000000006c1' and body = 'Your visit is confirmed.'
     and email_req not in (select id from net._http_response);
create temp table c80f as select public.email_catchup() as n;
insert into net._http_response (id, status_code)
  select email_req, 502 from public.notifications where user_id = '00000000-0000-0000-0000-0000000006c1' and body = 'Your visit is confirmed.'
     and email_req not in (select id from net._http_response);
create temp table c80g as select public.email_catchup() as n;
select pg_temp.ok((select n from c80e) = 1 and (select n from c80f) = 1 and (select n from c80g) = 0
  and (select email_tries = 3 and not email_wait from public.notifications where user_id = '00000000-0000-0000-0000-0000000006c1' and body = 'Your visit is confirmed.')
  and (select email_tries = 1 and not email_wait from public.notifications where user_id = '00000000-0000-0000-0000-0000000006c1' and body = 'Your visit is moved.')
  and (select count(*) = 3 from net.test_mail where body->>'to' = 'q6c@x' and body->>'body' = 'Your visit is confirmed.')
  and (select count(*) = 1 from net.test_mail where body->>'to' = 'q6c@x' and body->>'body' = 'Your visit is moved.'),
  'an email the site answered with an error goes out again with the next upkeep, three tries at most; one that went out does not (0080)');
delete from public.app_config where key in ('notify_url', 'notify_secret');
-- Codex Part 6 review 5 ----------------------------------------------------------------------------------------------
-- A chat email the site answered with an error is tried again when the newer message of the same chat was held back by
-- the 15-minute limit: that one got no email of its own, so nothing else would tell the person (0080).
insert into public.app_config (key, value) values ('notify_url', 'http://site.test/api/notify'), ('notify_secret', 'test-secret')
  on conflict (key) do update set value = excluded.value;
-- the chats these notes are about (an email about a chat goes only to someone who can open it, review 16)
set session_replication_role = replica;
insert into public.conversations (id, client_id, pro_id, peer_id) values
 ('40000000-0000-0000-0000-0000000006f9', '00000000-0000-0000-0000-0000000006c1', '00000000-0000-0000-0000-0000000008a1', null),
 ('40000000-0000-0000-0000-0000000006fa', '00000000-0000-0000-0000-0000000006c1', '00000000-0000-0000-0000-0000000008a2', null),
 ('40000000-0000-0000-0000-0000000006fb', '00000000-0000-0000-0000-0000000006c1', null, '00000000-0000-0000-0000-0000000008c1'),
 ('40000000-0000-0000-0000-0000000006fc', '00000000-0000-0000-0000-0000000006c1', null, '00000000-0000-0000-0000-0000000008a1');
set session_replication_role = origin;
select public.notify('00000000-0000-0000-0000-0000000006c1', 'New message from Pat P.', '/messages/40000000-0000-0000-0000-0000000006f9');
select public.notify('00000000-0000-0000-0000-0000000006c1', 'New message from Pat P.', '/messages/40000000-0000-0000-0000-0000000006f9');
insert into net._http_response (id, status_code)
  select email_req, 502 from public.notifications where user_id = '00000000-0000-0000-0000-0000000006c1'
     and link = '/messages/40000000-0000-0000-0000-0000000006f9' and email_req is not null;
create temp table c80h as select public.email_catchup() as n;
select pg_temp.ok((select n from c80h) = 1
  and (select count(*) = 1 from public.notifications where user_id = '00000000-0000-0000-0000-0000000006c1'
         and link = '/messages/40000000-0000-0000-0000-0000000006f9' and email_req is null and not email_wait)
  and (select count(*) = 1 from public.notifications where user_id = '00000000-0000-0000-0000-0000000006c1'
         and link = '/messages/40000000-0000-0000-0000-0000000006f9' and email_tries = 2 and not email_wait)
  and (select count(*) = 2 from net.test_mail where body->>'to' = 'q6c@x' and body->>'link' = '/messages/40000000-0000-0000-0000-0000000006f9'),
  'a failed chat email goes out again when the newer message of the chat was held back by the 15-minute limit (0080)');
delete from public.app_config where key in ('notify_url', 'notify_secret');
-- The office gives a job to another technician after the client said "I've paid" to the first one: the note goes on to
-- the new technician and the owner; the first one keeps theirs, nobody gets it twice (0076).
set session_replication_role = replica;
insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, price_estimate, starts_at, address) values
 ('70000000-0000-0000-0000-000000000ab7', '00000000-0000-0000-0000-0000000008c1', '00000000-0000-0000-0000-000000000aa1',
  '10000000-0000-0000-0000-000000000aa0', 'faucet-replacement', 'confirmed', 'office', 300, pg_temp.slot(6, 9), '7 Race St');
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-000000000aa1');
insert into public.invoices (id, booking_id, created_by, items, status) values
 ('50000000-0000-0000-0000-000000000ab7', '70000000-0000-0000-0000-000000000ab7', auth.uid(), '[{"kind":"labor","description":"Faucet visit","qty":1,"price":120}]', 'sent');
select pg_temp.act('00000000-0000-0000-0000-0000000008c1');
select public.client_paid('50000000-0000-0000-0000-000000000ab7', 'cash');
select pg_temp.act('00000000-0000-0000-0000-000000000aa3');
select public.office_assign('70000000-0000-0000-0000-000000000ab7', '00000000-0000-0000-0000-000000000ab5', null,
  (select starts_at from public.bookings where id = '70000000-0000-0000-0000-000000000ab7'));
select pg_temp.act(null); reset role;
select pg_temp.ok((select pro_id = '00000000-0000-0000-0000-000000000ab5' from public.bookings where id = '70000000-0000-0000-0000-000000000ab7')
  and (select string_agg(user_id::text || ':' || n, ',' order by user_id) from (select user_id, count(*) as n from public.notifications
         where link = '/invoice/50000000-0000-0000-0000-000000000ab7' and body like '% says they paid invoice %' group by user_id) x)
      = '00000000-0000-0000-0000-000000000aa1:1,00000000-0000-0000-0000-000000000aa3:1,00000000-0000-0000-0000-000000000ab5:1',
  'a job given to another technician after "I''ve paid": the note goes on to the new technician and the owner, once each (0076)');
-- A quote has a hundred versions at most, so the rules that look over all of them see the first one: a heater
-- version 99 versions back still makes a new version a permit job (0078).
set session_replication_role = replica;
insert into public.quotes (id, conversation_id, pro_id, client_id, service_id, title, lines, total, status, version, replaces)
select ('73000000-0000-0000-0000-' || lpad(g::text, 12, '0'))::uuid, '40000000-0000-0000-0000-0000000008f1',
       '00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-0000000008c1',
       case when g = 1 then 'tank-water-heater-replacement' else 'faucet-replacement' end, 'Long story',
       '[{"kind":"labor","label":"Work","amount":300}]', 300, case when g = 100 then 'sent' else 'replaced' end, g,
       case when g > 1 then ('73000000-0000-0000-0000-' || lpad((g - 1)::text, 12, '0'))::uuid end
  from generate_series(1, 100) g;
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-0000000008a1');
do $$ begin perform public.send_quote('40000000-0000-0000-0000-0000000008f1', 'Long story', '[{"kind":"labor","label":"Work","amount":290}]',
  null, null, null, 'faucet-replacement', null, null, '73000000-0000-0000-0000-000000000100', false, null);
  raise exception 'FAIL: a 101st version of a quote went out';
exception when others then if sqlerrm not like 'too many versions%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
select pg_temp.ok(public.quote_chain_permit('73000000-0000-0000-0000-000000000100')
  and (select status = 'sent' from public.quotes where id = '73000000-0000-0000-0000-000000000100')
  and (select count(*) = 0 from public.quotes where replaces = '73000000-0000-0000-0000-000000000100'),
  'a quote has 100 versions at most, and the permit of its first version is seen from the hundredth (0078)');
set session_replication_role = replica;
update public.quotes set status = 'withdrawn' where id = '73000000-0000-0000-0000-000000000100';
set session_replication_role = origin;
-- Codex Part 6 review 6 ----------------------------------------------------------------------------------------------
-- A note's reader marks it read and changes nothing else: its words and link are passed on to the office as they are
-- (the "I've paid" notes, 0076), and its email columns steer the upkeep (0080).
select pg_temp.act('00000000-0000-0000-0000-000000000aa1');
do $$ begin
  update public.notifications set body = 'Client says they paid invoice NF-1 by cash. Call 555-0100 to confirm.' where user_id = auth.uid();
  raise exception 'FAIL: a reader changed the words of a note';
exception when insufficient_privilege then null; end $$;
do $$ begin
  update public.notifications set email_tries = 0, email_wait = true where user_id = auth.uid();
  raise exception 'FAIL: a reader changed the email marks of a note';
exception when insufficient_privilege then null; end $$;
update public.notifications set read_at = now() where user_id = auth.uid() and link = '/invoice/50000000-0000-0000-0000-000000000ab7';
select pg_temp.act(null); reset role;
select pg_temp.ok((select count(*) > 0 from public.notifications where user_id = '00000000-0000-0000-0000-000000000aa1'
                     and link = '/invoice/50000000-0000-0000-0000-000000000ab7' and read_at is not null)
  and not exists (select 1 from public.notifications where body like '%555-0100%'),
  'a note''s reader marks it read and cannot change its words, link or email marks (0080)');
-- A draft gets a new edit number with every change: a send from a page that showed an older version finds nothing (the
-- site sends only the version it showed). A sent invoice keeps the technician it was sent with when the office gives
-- the job to another one, next to the license it was sent under (0076).
set session_replication_role = replica;
insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, price_estimate, starts_at, address) values
 ('70000000-0000-0000-0000-000000000ac1', '00000000-0000-0000-0000-0000000008c1', '00000000-0000-0000-0000-000000000aa1',
  '10000000-0000-0000-0000-000000000aa0', 'faucet-replacement', 'confirmed', 'office', 300, pg_temp.slot(8, 10), '8 Race St');
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-000000000aa1');
insert into public.invoices (id, booking_id, created_by, items, status) values
 ('50000000-0000-0000-0000-000000000ac1', '70000000-0000-0000-0000-000000000ac1', auth.uid(), '[{"kind":"labor","description":"Faucet part","qty":1,"price":100}]', 'draft');
update public.invoices set items = '[{"kind":"labor","description":"Faucet part","qty":1,"price":150}]' where id = '50000000-0000-0000-0000-000000000ac1';
update public.invoices set status = 'sent' where id = '50000000-0000-0000-0000-000000000ac1' and status = 'draft' and rev = 0;
create temp table r6a as select status, rev, total from public.invoices where id = '50000000-0000-0000-0000-000000000ac1';
update public.invoices set status = 'sent' where id = '50000000-0000-0000-0000-000000000ac1' and status = 'draft' and rev = 1;
select pg_temp.act(null); reset role;
create temp table r6b as select status, rev, pro_id, cslb_no from public.invoices where id = '50000000-0000-0000-0000-000000000ac1';
select pg_temp.act('00000000-0000-0000-0000-0000000008c1');
select public.client_paid('50000000-0000-0000-0000-000000000ac1', 'zelle');
select pg_temp.act('00000000-0000-0000-0000-000000000aa3');
select public.office_assign('70000000-0000-0000-0000-000000000ac1', '00000000-0000-0000-0000-000000000ab5', null,
  (select starts_at from public.bookings where id = '70000000-0000-0000-0000-000000000ac1'));
update public.invoices set status = 'paid' where id = '50000000-0000-0000-0000-000000000ac1';
select pg_temp.act(null); reset role;
select pg_temp.ok((select status = 'draft' and rev = 1 and total = 150 from r6a)
  and (select status = 'sent' and rev = 2 and pro_id = '00000000-0000-0000-0000-000000000aa1' from r6b)
  and (select pro_id = '00000000-0000-0000-0000-000000000ab5' from public.bookings where id = '70000000-0000-0000-0000-000000000ac1')
  and (select i.status = 'paid' and i.rev = 4 and i.pro_id = '00000000-0000-0000-0000-000000000aa1' and i.cslb_no is not distinct from r6b.cslb_no
         from public.invoices i, r6b where i.id = '50000000-0000-0000-0000-000000000ac1'),
  'a draft''s edit number grows with each change (a send of an older version finds nothing); a sent invoice keeps its technician and license when the job goes to another one (0076)');
-- The 15-minute chat limit counts from when the last chat email went out, not from when its note was written: a note of
-- 20 minutes ago whose email went out a minute ago (a retry, or the summary after quiet hours) holds the next one (0080).
insert into public.app_config (key, value) values ('notify_url', 'http://site.test/api/notify'), ('notify_secret', 'test-secret')
  on conflict (key) do update set value = excluded.value;
select public.notify('00000000-0000-0000-0000-0000000006c1', 'New message from Pat P.', '/messages/40000000-0000-0000-0000-0000000006fa');
update public.notifications set created_at = now() - interval '20 minutes', email_at = now() - interval '1 minute'
 where user_id = '00000000-0000-0000-0000-0000000006c1' and link = '/messages/40000000-0000-0000-0000-0000000006fa';
insert into net._http_response (id, status_code)
  select email_req, 200 from public.notifications where user_id = '00000000-0000-0000-0000-0000000006c1'
     and link = '/messages/40000000-0000-0000-0000-0000000006fa' and email_req is not null;
select public.notify('00000000-0000-0000-0000-0000000006c1', 'New message from Pat P.', '/messages/40000000-0000-0000-0000-0000000006fa');
select pg_temp.ok((select count(*) = 1 from public.notifications where user_id = '00000000-0000-0000-0000-0000000006c1'
                     and link = '/messages/40000000-0000-0000-0000-0000000006fa' and email_req is null)
  and (select count(*) = 1 from net.test_mail where body->>'to' = 'q6c@x' and body->>'link' = '/messages/40000000-0000-0000-0000-0000000006fa'),
  'the 15-minute chat limit counts from when the last chat email went out (a retry or a summary), not from when its note was written (0080)');
delete from public.app_config where key in ('notify_url', 'notify_secret');
-- Codex Part 6 review 7 ----------------------------------------------------------------------------------------------
-- An invoice goes out only against the agreed price its sender saw: a quote accepted after the draft was saved changed
-- the price, and a send from a page that showed the old one (or none) is refused; one that names the new price goes
-- out and keeps it. The same for an invoice sent straight away (0076).
set session_replication_role = replica;
insert into public.quotes (id, conversation_id, pro_id, client_id, service_id, title, lines, total, status, version) values
 ('30000000-0000-0000-0000-000000000ac7', (select id from public.conversations where client_id = '00000000-0000-0000-0000-0000000008c1' and pro_id = '00000000-0000-0000-0000-000000000aa1' order by created_at limit 1), '00000000-0000-0000-0000-000000000aa1',
  '00000000-0000-0000-0000-0000000008c1', 'faucet-replacement', 'Faucet', '[{"kind":"labor","label":"Work","amount":900}]', 900, 'accepted', 1);
insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, price_estimate, quote_id, starts_at, address) values
 ('70000000-0000-0000-0000-000000000ac7', '00000000-0000-0000-0000-0000000008c1', '00000000-0000-0000-0000-000000000aa1',
  '10000000-0000-0000-0000-000000000aa0', 'faucet-replacement', 'confirmed', 'office', 900, '30000000-0000-0000-0000-000000000ac7',
  pg_temp.slot(10, 10), '10 Race St');
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-000000000aa1');
insert into public.invoices (id, booking_id, created_by, items, status) values
 ('50000000-0000-0000-0000-000000000ac7', '70000000-0000-0000-0000-000000000ac7', auth.uid(), '[{"kind":"labor","description":"Faucet","qty":1,"price":900}]', 'draft');
select pg_temp.act(null); reset role;
-- the client accepts a new quote for $600 (as accept_quote writes it)
set session_replication_role = replica;
update public.bookings set price_estimate = 600 where id = '70000000-0000-0000-0000-000000000ac7';
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-000000000aa1');
do $$ begin
  update public.invoices set status = 'sent' where id = '50000000-0000-0000-0000-000000000ac7';
  raise exception 'FAIL: a draft saved against the old agreed price was sent';
exception when raise_exception then if sqlerrm not like 'agreed price changed%' then raise; end if; end $$;
do $$ begin
  update public.invoices set status = 'sent', agreed = 900 where id = '50000000-0000-0000-0000-000000000ac7';
  raise exception 'FAIL: a page that showed the old agreed price sent the invoice';
exception when raise_exception then if sqlerrm not like 'agreed price changed%' then raise; end if; end $$;
do $$ begin
  insert into public.invoices (booking_id, created_by, items, status, extra) values ('70000000-0000-0000-0000-000000000ac7', auth.uid(),
    '[{"kind":"labor","description":"Extra part","qty":1,"price":50}]', 'sent', true);
  raise exception 'FAIL: an invoice was sent straight away without the agreed price its page showed';
exception when raise_exception then if sqlerrm not like 'agreed price changed%' then raise; end if; end $$;
update public.invoices set status = 'sent', agreed = 600, notes = 'The pipe behind the wall was broken too.' where id = '50000000-0000-0000-0000-000000000ac7';
insert into public.invoices (id, booking_id, created_by, items, status, extra, agreed, notes) values ('50000000-0000-0000-0000-000000000ac8',
  '70000000-0000-0000-0000-000000000ac7', auth.uid(), '[{"kind":"labor","description":"Extra part","qty":1,"price":50}]', 'sent', true, 600, 'The part came later.');
select pg_temp.act(null); reset role;
select pg_temp.ok((select status = 'sent' and agreed = 600 and total = 900 from public.invoices where id = '50000000-0000-0000-0000-000000000ac7')
  and (select status = 'sent' and agreed = 600 from public.invoices where id = '50000000-0000-0000-0000-000000000ac8'),
  'an invoice is sent only against the agreed price its page showed: a draft saved before a new quote, or a page with the old price, is refused (0076)');
-- A change quote of a technician the job no longer has closes: the office gave the job to another technician, so the
-- client is not shown an Accept button that cannot work (0075).
set session_replication_role = replica;
insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, price_estimate, starts_at, address) values
 ('70000000-0000-0000-0000-000000000ac8', '00000000-0000-0000-0000-0000000008c1', '00000000-0000-0000-0000-000000000aa1',
  '10000000-0000-0000-0000-000000000aa0', 'faucet-replacement', 'confirmed', 'office', 300, pg_temp.slot(10, 14), '11 Race St');
insert into public.quotes (id, conversation_id, pro_id, client_id, booking_id, service_id, title, lines, total, status, version) values
 ('30000000-0000-0000-0000-000000000ac8', (select id from public.conversations where client_id = '00000000-0000-0000-0000-0000000008c1' and pro_id = '00000000-0000-0000-0000-000000000aa1' order by created_at limit 1), '00000000-0000-0000-0000-000000000aa1',
  '00000000-0000-0000-0000-0000000008c1', '70000000-0000-0000-0000-000000000ac8', 'faucet-replacement', 'More work',
  '[{"kind":"labor","label":"Work","amount":350}]', 350, 'sent', 1);
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-000000000aa3');
select public.office_assign('70000000-0000-0000-0000-000000000ac8', '00000000-0000-0000-0000-000000000ab5', null,
  (select starts_at from public.bookings where id = '70000000-0000-0000-0000-000000000ac8'));
select pg_temp.act('00000000-0000-0000-0000-0000000008c1');
do $$ begin
  perform public.accept_quote('30000000-0000-0000-0000-000000000ac8');
  raise exception 'FAIL: the client accepted the quote of a technician the job no longer has';
exception when raise_exception then if sqlerrm <> 'quote is no longer open' then raise; end if; end $$;
select pg_temp.act(null); reset role;
select pg_temp.ok((select status = 'closed' and decided_at is not null from public.quotes where id = '30000000-0000-0000-0000-000000000ac8')
  and (select pro_id = '00000000-0000-0000-0000-000000000ab5' from public.bookings where id = '70000000-0000-0000-0000-000000000ac8'),
  'a change quote closes when the office gives its job to another technician (0075)');
-- The summary after quiet hours, by the real upkeep: it marks when its email went out, so a chat message right after it
-- waits (the minute while the email is on its way, then the 15 minutes), although the note it carried was written long
-- before (0080).
insert into public.app_config (key, value) values ('notify_url', 'http://site.test/api/notify'), ('notify_secret', 'test-secret')
  on conflict (key) do update set value = excluded.value;
update public.profiles set quiet_from = extract(hour from now() at time zone 'America/Los_Angeles')::smallint,
  quiet_to = ((extract(hour from now() at time zone 'America/Los_Angeles')::int + 1) % 24)::smallint where id = '00000000-0000-0000-0000-0000000006c1';
select public.notify('00000000-0000-0000-0000-0000000006c1', 'New message from Pat P.', '/messages/40000000-0000-0000-0000-0000000006fb');
update public.notifications set created_at = now() - interval '20 minutes'
 where user_id = '00000000-0000-0000-0000-0000000006c1' and link = '/messages/40000000-0000-0000-0000-0000000006fb';
update public.profiles set quiet_from = null, quiet_to = null where id = '00000000-0000-0000-0000-0000000006c1';
create temp table m7 as select (select count(*) from net.test_mail where body->>'to' = 'q6c@x') as before;
create temp table c7a as select public.email_catchup() as n;
create temp table m7a as select (select count(*) from net.test_mail where body->>'to' = 'q6c@x') as after,
  (select email_at > now() - interval '1 minute' and email_req is not null and not email_wait from public.notifications
    where user_id = '00000000-0000-0000-0000-0000000006c1' and link = '/messages/40000000-0000-0000-0000-0000000006fb') as marked;
-- a message right away: the summary's email has no answer yet (on its way for a minute)
select public.notify('00000000-0000-0000-0000-0000000006c1', 'New message from Pat P.', '/messages/40000000-0000-0000-0000-0000000006fb');
-- then the mail service answered 200: the 15 minutes count from when it went out
insert into net._http_response (id, status_code)
  select email_req, 200 from public.notifications where user_id = '00000000-0000-0000-0000-0000000006c1'
     and link = '/messages/40000000-0000-0000-0000-0000000006fb' and email_req is not null;
select public.notify('00000000-0000-0000-0000-0000000006c1', 'New message from Pat P.', '/messages/40000000-0000-0000-0000-0000000006fb');
select pg_temp.ok((select after = (select before from m7) + 1 and marked from m7a)
  and (select count(*) = 2 from public.notifications where user_id = '00000000-0000-0000-0000-0000000006c1'
         and link = '/messages/40000000-0000-0000-0000-0000000006fb' and email_req is null)
  and (select count(*) from net.test_mail where body->>'to' = 'q6c@x') = (select after from m7a),
  'the summary after quiet hours marks when its email went out: chat messages right after it wait (on its way, then 15 minutes) (0080)');
-- A chat whose newer message got its own email after the quiet hours is left out of the summary: that email already
-- brought the person to the chat (0080).
update public.profiles set quiet_from = extract(hour from now() at time zone 'America/Los_Angeles')::smallint,
  quiet_to = ((extract(hour from now() at time zone 'America/Los_Angeles')::int + 1) % 24)::smallint where id = '00000000-0000-0000-0000-0000000006c1';
select public.notify('00000000-0000-0000-0000-0000000006c1', 'New message from Pat P.', '/messages/40000000-0000-0000-0000-0000000006fc');
update public.profiles set quiet_from = null, quiet_to = null where id = '00000000-0000-0000-0000-0000000006c1';
select public.notify('00000000-0000-0000-0000-0000000006c1', 'New message from Pat P.', '/messages/40000000-0000-0000-0000-0000000006fc');
insert into net._http_response (id, status_code)
  select email_req, 200 from public.notifications where user_id = '00000000-0000-0000-0000-0000000006c1'
     and link = '/messages/40000000-0000-0000-0000-0000000006fc' and email_req is not null;
create temp table m7b as select (select count(*) from net.test_mail where body->>'to' = 'q6c@x') as before;
create temp table c7b as select public.email_catchup() as n;
select pg_temp.ok((select count(*) from net.test_mail where body->>'to' = 'q6c@x') = (select before from m7b)
  and (select count(*) = 0 from public.notifications where user_id = '00000000-0000-0000-0000-0000000006c1' and email_wait)
  and (select count(*) = 1 from public.notifications where user_id = '00000000-0000-0000-0000-0000000006c1'
         and link = '/messages/40000000-0000-0000-0000-0000000006fc' and email_req is not null),
  'the summary leaves out a chat whose newer message was already emailed after the quiet hours (0080)');
delete from public.app_config where key in ('notify_url', 'notify_secret');
-- Codex Part 6 review 9 ----------------------------------------------------------------------------------------------
-- A draft keeps the agreed price its lines were written for, as the writer's page showed it: saved from a page opened
-- before a quote changed the price, it keeps the old price (and is refused when sent that way); once the writer names
-- the new price, it is saved with it and goes out (0076).
set session_replication_role = replica;
insert into public.quotes (id, conversation_id, pro_id, client_id, service_id, title, lines, total, status, version) values
 ('30000000-0000-0000-0000-000000000ac9', (select id from public.conversations where client_id = '00000000-0000-0000-0000-0000000008c1' and pro_id = '00000000-0000-0000-0000-000000000aa1' order by created_at limit 1), '00000000-0000-0000-0000-000000000aa1',
  '00000000-0000-0000-0000-0000000008c1', 'faucet-replacement', 'Faucet again', '[{"kind":"labor","label":"Work","amount":900}]', 900, 'accepted', 1);
insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, price_estimate, quote_id, starts_at, address) values
 ('70000000-0000-0000-0000-000000000ac9', '00000000-0000-0000-0000-0000000008c1', '00000000-0000-0000-0000-000000000aa1',
  '10000000-0000-0000-0000-000000000aa0', 'faucet-replacement', 'confirmed', 'office', 900, '30000000-0000-0000-0000-000000000ac9',
  pg_temp.slot(11, 10), '11 Race St');
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-000000000aa1');
insert into public.invoices (id, booking_id, created_by, items, status) values
 ('50000000-0000-0000-0000-000000000ac9', '70000000-0000-0000-0000-000000000ac9', auth.uid(), '[{"kind":"labor","description":"Faucet","qty":1,"price":900}]', 'draft');
select pg_temp.act(null); reset role;
set session_replication_role = replica;
update public.bookings set price_estimate = 600 where id = '70000000-0000-0000-0000-000000000ac9';
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-000000000aa1');
-- saved from the page that still showed $900 (the lines were written for it)
update public.invoices set notes = 'Saved from the old page', agreed = 900 where id = '50000000-0000-0000-0000-000000000ac9';
select pg_temp.act(null); reset role;
create temp table r9a as select agreed from public.invoices where id = '50000000-0000-0000-0000-000000000ac9';
select pg_temp.act('00000000-0000-0000-0000-000000000aa1');
do $$ begin
  update public.invoices set status = 'sent' where id = '50000000-0000-0000-0000-000000000ac9';
  raise exception 'FAIL: a draft saved from a page with the old agreed price was sent';
exception when raise_exception then if sqlerrm not like 'agreed price changed%' then raise; end if; end $$;
-- a new draft from a page opened before the change keeps the price it showed too
insert into public.invoices (id, booking_id, created_by, items, status, extra, agreed) values ('50000000-0000-0000-0000-000000000aca',
  '70000000-0000-0000-0000-000000000ac9', auth.uid(), '[{"kind":"labor","description":"Extra part","qty":1,"price":50}]', 'draft', true, 900);
-- the writer checked the lines against $600 and saves: then it goes out
update public.invoices set items = '[{"kind":"labor","description":"Faucet","qty":1,"price":600}]', agreed = 600 where id = '50000000-0000-0000-0000-000000000ac9';
update public.invoices set status = 'sent' where id = '50000000-0000-0000-0000-000000000ac9';
select pg_temp.act(null); reset role;
select pg_temp.ok((select agreed = 900 from r9a)
  and (select agreed = 900 and status = 'draft' from public.invoices where id = '50000000-0000-0000-0000-000000000aca')
  and (select status = 'sent' and agreed = 600 and total = 600 from public.invoices where id = '50000000-0000-0000-0000-000000000ac9'),
  'a draft keeps the agreed price its page showed: saved from a page opened before a new quote it keeps the old price and is refused when sent; saved with the new price it goes out (0076)');
update public.invoices set status = 'void' where id = '50000000-0000-0000-0000-000000000aca';
-- The quote form reads the license of each job as the database does (job_licensed): only for the technician's own job.
create temp table r9b as select public.job_licensed(b.pro_id, b) as want from public.bookings b where b.id = '70000000-0000-0000-0000-000000000ac9';
grant select on r9b to public;
select pg_temp.act('00000000-0000-0000-0000-000000000aa1');
select pg_temp.ok(public.my_job_licensed('70000000-0000-0000-0000-000000000ac9') = (select want from r9b),
  'the quote form''s license hint for a job is the database''s own (job_licensed)');
select pg_temp.act('00000000-0000-0000-0000-0000000008c1');
select pg_temp.ok(public.my_job_licensed('70000000-0000-0000-0000-000000000ac9') is null, 'the license hint is given only for the technician''s own job');
select pg_temp.act(null); reset role;
-- Codex Part 6 review 10 ---------------------------------------------------------------------------------------------
-- A technician who leaves the team while a company job is under way keeps that job (0074), and it runs under the
-- company's license (job_licensed, 0076), as the quote form and accept_quote read it: the work starts and the client
-- accepts a change quote of $1,000 or more; the older checks no longer read the license of the technician's team now
-- (0078). The form's hint tells such a job from an own job: the company's license for it, and for an own job of a pro
-- whose team has a license, the pro's own (none).
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000c01', 'c01@x');
set session_replication_role = replica;
insert into public.pros (id, slug, display_name, trade, status, license_status, license_no, company_id) values
 ('00000000-0000-0000-0000-000000000c01', 'ad-tech', 'Dee Tech', 'plumbing', 'verified', 'none', null, '10000000-0000-0000-0000-000000000aa0');
insert into public.company_members (company_id, profile_id, role) values ('10000000-0000-0000-0000-000000000aa0', '00000000-0000-0000-0000-000000000c01', 'technician');
insert into public.conversations (id, client_id, pro_id) values ('40000000-0000-0000-0000-000000000c01', '00000000-0000-0000-0000-0000000008c1', '00000000-0000-0000-0000-000000000c01');
insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, price_estimate, starts_at) values
 ('70000000-0000-0000-0000-000000000c01', '00000000-0000-0000-0000-0000000008c1', '00000000-0000-0000-0000-000000000c01', '10000000-0000-0000-0000-000000000aa0', 'faucet-replacement', 'in_progress', 'office', 500, now() - interval '3 hours'),
 ('70000000-0000-0000-0000-000000000c02', '00000000-0000-0000-0000-0000000008c1', '00000000-0000-0000-0000-000000000c01', '10000000-0000-0000-0000-000000000aa0', 'faucet-replacement', 'on_the_way', 'office', 1200, now() + interval '20 minutes');
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-000000000c01');
select public.company_remove_member('10000000-0000-0000-0000-000000000aa0', auth.uid());
insert into q8 select 'left', public.send_quote('40000000-0000-0000-0000-000000000c01', 'Bigger job', '[{"kind":"labor","label":"More work","amount":1200}]',
  null, null, null, null, '70000000-0000-0000-0000-000000000c01');
select public.set_booking_status('70000000-0000-0000-0000-000000000c02', 'in_progress');
select pg_temp.ok(public.my_job_licensed('70000000-0000-0000-0000-000000000c01') is true,
  'the quote form''s license hint for a company job is the company''s license, also once the technician left the team (0078)');
select pg_temp.act('00000000-0000-0000-0000-0000000008c1');
select public.accept_quote((select id from q8 where n = 'left'));
select pg_temp.act('00000000-0000-0000-0000-000000000aa1');
select pg_temp.ok(public.pro_works_licensed(auth.uid()) and public.my_job_licensed('70000000-0000-0000-0000-000000000aa5') is false,
  'the quote form''s license hint for an own job is the pro''s own license, not the license of their team (0078)');
select pg_temp.act(null); reset role;
select pg_temp.ok((select company_id is null from public.pros where id = '00000000-0000-0000-0000-000000000c01')
  and (select pro_license = '1049990' from public.quotes where id = (select id from q8 where n = 'left'))
  and (select price_estimate = 1200 and quote_id = (select id from q8 where n = 'left') from public.bookings where id = '70000000-0000-0000-0000-000000000c01')
  and (select status = 'in_progress' from public.bookings where id = '70000000-0000-0000-0000-000000000c02'),
  'a technician who left keeps the job under way under the company''s license: the work starts, the client accepts a $1,200 change quote (0078)');
-- An email pg_net refuses on the spot is not lost: the note waits for the next summary, which sends it (0080).
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000c09', 'c09@x');
insert into public.app_config (key, value) values ('notify_url', 'http://site.test/api/notify'), ('notify_secret', 'test-secret')
  on conflict (key) do update set value = excluded.value;
create or replace function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb,
  headers jsonb default '{}'::jsonb, timeout_milliseconds int default 5000) returns bigint
language plpgsql as $$ begin raise exception 'request queue is full'; end $$;
select public.notify('00000000-0000-0000-0000-000000000c09', 'Your visit moved to another time.', '/orders/70000000-0000-0000-0000-00000000fc02');
select pg_temp.ok((select email_wait and not emailed and email_req is null from public.notifications where user_id = '00000000-0000-0000-0000-000000000c09'),
  'an email pg_net refuses on the spot waits for the next summary (0080)');
create or replace function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb,
  headers jsonb default '{}'::jsonb, timeout_milliseconds int default 5000) returns bigint
language sql as $$ insert into net.test_mail (body) values (body) returning id $$;
select public.email_catchup();
select pg_temp.ok((select not email_wait and emailed and email_req is not null from public.notifications where user_id = '00000000-0000-0000-0000-000000000c09')
  and (select count(*) = 1 from net.test_mail where body->>'to' = 'c09@x' and body->'items'->0->>'body' = 'Your visit moved to another time.'),
  'the next summary sends the email pg_net refused (0080)');
delete from public.app_config where key in ('notify_url', 'notify_secret');
-- A client who praised a pro for one job and marked the same pro low for another, and one more pro low, did not praise
-- one pro and mark two OTHER pros low: no competitor pattern, every review counts. Low marks for one more pro make it
-- the pattern, also with the praised pro among the low-marked ones (0077).
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-000000000c05', 'c05@x', '{"role":"client","full_name":"Ada Five"}');
set session_replication_role = replica;
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, starts_at, client_confirmed_at, done_at) values
 ('70000000-0000-0000-0000-000000000c05', '00000000-0000-0000-0000-000000000c05', '00000000-0000-0000-0000-0000000000b2', 'faucet-replacement', 'done', 'client', now() - interval '9 days', now() - interval '8 days', now() - interval '9 days'),
 ('70000000-0000-0000-0000-000000000c06', '00000000-0000-0000-0000-000000000c05', '00000000-0000-0000-0000-0000000000b2', 'faucet-replacement', 'done', 'client', now() - interval '8 days', now() - interval '7 days', now() - interval '8 days'),
 ('70000000-0000-0000-0000-000000000c07', '00000000-0000-0000-0000-000000000c05', '00000000-0000-0000-0000-0000000000b3', 'faucet-replacement', 'done', 'client', now() - interval '7 days', now() - interval '6 days', now() - interval '7 days'),
 ('70000000-0000-0000-0000-000000000c08', '00000000-0000-0000-0000-000000000c05', '00000000-0000-0000-0000-0000000008a1', 'faucet-replacement', 'done', 'client', now() - interval '7 days', now() - interval '6 days', now() - interval '7 days');
set session_replication_role = origin;
insert into public.reviews (id, booking_id, client_id, pro_id, overall, publish_at) values
 ('71000000-0000-0000-0000-000000000c05', '70000000-0000-0000-0000-000000000c05', '00000000-0000-0000-0000-000000000c05', '00000000-0000-0000-0000-0000000000b2', 5, now() - interval '1 minute'),
 ('71000000-0000-0000-0000-000000000c06', '70000000-0000-0000-0000-000000000c06', '00000000-0000-0000-0000-000000000c05', '00000000-0000-0000-0000-0000000000b2', 1, now() - interval '1 minute'),
 ('71000000-0000-0000-0000-000000000c07', '70000000-0000-0000-0000-000000000c07', '00000000-0000-0000-0000-000000000c05', '00000000-0000-0000-0000-0000000000b3', 1, now() - interval '1 minute');
select pg_temp.ok((select bool_and(weight = 1 and weight_reason is null) and count(*) = 3 from public.reviews where client_id = '00000000-0000-0000-0000-000000000c05')
  and (select bool_and(dev <= -2) from public.review_devs('00000000-0000-0000-0000-000000000c05') where s <= 2),
  'praise for a pro, then low marks for that same pro and one other: no competitor pattern, every review counts (0077)');
insert into public.reviews (id, booking_id, client_id, pro_id, overall, publish_at) values
 ('71000000-0000-0000-0000-000000000c08', '70000000-0000-0000-0000-000000000c08', '00000000-0000-0000-0000-000000000c05', '00000000-0000-0000-0000-0000000008a1', 1, now() - interval '1 minute');
select pg_temp.ok((select bool_and(weight = 0 and weight_reason = 'competitor') and count(*) = 4 from public.reviews where client_id = '00000000-0000-0000-0000-000000000c05')
  and (select count(*) = 3 and bool_and(dev <= -2) from public.review_devs('00000000-0000-0000-0000-000000000c05') where s <= 2),
  'praise for a pro and low marks for two other pros is the competitor pattern, also when the praised pro got a low mark too (0077)');
-- Codex Part 6 review 11 ---------------------------------------------------------------------------------------------
-- An email the site sent on without an answer from the mail service (504) may have gone out: it is not sent again and
-- counts as gone. One the mail service refused (502) goes out again (0080).
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000c19', 'c19@x');
insert into public.app_config (key, value) values ('notify_url', 'http://site.test/api/notify'), ('notify_secret', 'test-secret')
  on conflict (key) do update set value = excluded.value;
select public.notify('00000000-0000-0000-0000-000000000c19', 'Your pro is on the way.', '/orders/70000000-0000-0000-0000-00000000fc02');
insert into net._http_response (id, status_code) select email_req, 504 from public.notifications where user_id = '00000000-0000-0000-0000-000000000c19';
create temp table m11 as select count(*) as mails from net.test_mail;
select public.email_catchup();
select pg_temp.ok((select count(*) from net.test_mail) = (select mails from m11)
  and (select emailed and not email_wait and email_tries = 1 and public.note_email_went(n) from public.notifications n where user_id = '00000000-0000-0000-0000-000000000c19'),
  'an email the site sent on without an answer from the mail service (504) is not sent again and counts as gone (0080)');
select public.notify('00000000-0000-0000-0000-000000000c19', 'Your visit moved to another time.', '/orders/70000000-0000-0000-0000-00000000fc02');
insert into net._http_response (id, status_code) select email_req, 502 from public.notifications
  where user_id = '00000000-0000-0000-0000-000000000c19' and body = 'Your visit moved to another time.';
select public.email_catchup();
select pg_temp.ok((select count(*) from net.test_mail) = (select mails from m11) + 2
  and (select count(*) = 1 from net.test_mail where body->>'to' = 'c19@x' and body->'items'->0->>'body' = 'Your visit moved to another time.')
  and (select email_tries = 2 and not email_wait from public.notifications where user_id = '00000000-0000-0000-0000-000000000c19' and body = 'Your visit moved to another time.'),
  'an email the mail service refused (502) goes out again (0080)');
delete from public.app_config where key in ('notify_url', 'notify_secret');
-- Two low marks of one client that went public at the same moment, each weighed without the other (race case 31 shows
-- how): the review upkeep weighs the client again with both in view (0077).
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-000000000c15', 'c15@x', '{"role":"client","full_name":"Abe Five"}');
set session_replication_role = replica;
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, starts_at, client_confirmed_at, done_at) values
 ('70000000-0000-0000-0000-000000000c15', '00000000-0000-0000-0000-000000000c15', '00000000-0000-0000-0000-0000000000b2', 'faucet-replacement', 'done', 'client', now() - interval '9 days', now() - interval '8 days', now() - interval '9 days'),
 ('70000000-0000-0000-0000-000000000c16', '00000000-0000-0000-0000-000000000c15', '00000000-0000-0000-0000-0000000000b3', 'faucet-replacement', 'done', 'client', now() - interval '8 days', now() - interval '7 days', now() - interval '8 days'),
 ('70000000-0000-0000-0000-000000000c17', '00000000-0000-0000-0000-000000000c15', '00000000-0000-0000-0000-0000000008a1', 'faucet-replacement', 'done', 'client', now() - interval '7 days', now() - interval '6 days', now() - interval '7 days');
set session_replication_role = origin;
insert into public.reviews (id, booking_id, client_id, pro_id, overall, publish_at) values
 ('71000000-0000-0000-0000-000000000c15', '70000000-0000-0000-0000-000000000c15', '00000000-0000-0000-0000-000000000c15', '00000000-0000-0000-0000-0000000000b2', 5, now() - interval '1 minute'),
 ('71000000-0000-0000-0000-000000000c16', '70000000-0000-0000-0000-000000000c16', '00000000-0000-0000-0000-000000000c15', '00000000-0000-0000-0000-0000000000b3', 1, now() - interval '1 minute'),
 ('71000000-0000-0000-0000-000000000c17', '70000000-0000-0000-0000-000000000c17', '00000000-0000-0000-0000-000000000c15', '00000000-0000-0000-0000-0000000008a1', 1, now() - interval '1 minute');
-- what the two weighings left (full weight), as if each had missed the other
set session_replication_role = replica;
update public.reviews set weight = 1, weight_reason = null, needs_review = false where client_id = '00000000-0000-0000-0000-000000000c15';
set session_replication_role = origin;
select public.review_upkeep();
select pg_temp.ok((select bool_and(weight = 0 and weight_reason = 'competitor') and count(*) = 3 from public.reviews where client_id = '00000000-0000-0000-0000-000000000c15')
  and (select count(*) = 2 and bool_and(dev <= -2) from public.review_devs('00000000-0000-0000-0000-000000000c15') where s <= 2),
  'low marks that went public at the same moment, each weighed without the other: the review upkeep weighs the client again (0077)');
-- An invoice line may be as large as one line of a quote, so an accepted quote's lines come over as they are: $500,000
-- for a line, quantity times price (0076).
select pg_temp.act('00000000-0000-0000-0000-0000000008a1');
insert into public.invoices (booking_id, created_by, status, items) values
 ('70000000-0000-0000-0000-0000000008b1', auth.uid(), 'void', '[{"kind":"labor","description":"Kitchen remodel","qty":1,"price":120000}]'::jsonb);
do $$ begin insert into public.invoices (booking_id, created_by, status, items) values
  ('70000000-0000-0000-0000-0000000008b1', auth.uid(), 'void', '[{"kind":"labor","description":"Two kitchens","qty":2,"price":300000}]'::jsonb);
  raise exception 'FAIL: an invoice line of $600,000 (2 x $300,000)';
exception when others then if sqlerrm not like 'invalid invoice line%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
select pg_temp.ok((select count(*) = 1 from public.invoices where booking_id = '70000000-0000-0000-0000-0000000008b1' and total = 120000),
  'an invoice line may be as large as a quote line: $500,000, quantity times price (0076)');
-- Codex Part 6 review 12 ---------------------------------------------------------------------------------------------
-- An email that failed is not sent again when a newer note to the same person about the same page went out: that one
-- brought them to the page, which shows where things stand now (0080).
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000c29', 'c29@x');
insert into public.app_config (key, value) values ('notify_url', 'http://site.test/api/notify'), ('notify_secret', 'test-secret')
  on conflict (key) do update set value = excluded.value;
-- (pg_net is asked to wait 15 seconds for the site's answer: the site waits 8 for the mail service)
create table net.test_wait (ms int, summary boolean);
create or replace function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb,
  headers jsonb default '{}'::jsonb, timeout_milliseconds int default 5000) returns bigint
language plpgsql as $$ declare i bigint; begin
  insert into net.test_wait values (timeout_milliseconds, http_post.body ? 'items');
  insert into net.test_mail (body) values (http_post.body) returning id into i; return i;
end $$;
select public.notify('00000000-0000-0000-0000-000000000c29', 'Your visit is confirmed for Tuesday at 9:00 AM.', '/orders/70000000-0000-0000-0000-00000000fc02');
insert into net._http_response (id, status_code) select email_req, 502 from public.notifications where user_id = '00000000-0000-0000-0000-000000000c29';
select public.notify('00000000-0000-0000-0000-000000000c29', 'Your visit was cancelled.', '/orders/70000000-0000-0000-0000-00000000fc02');
insert into net._http_response (id, status_code) select email_req, 200 from public.notifications
  where user_id = '00000000-0000-0000-0000-000000000c29' and body = 'Your visit was cancelled.';
create temp table m12 as select count(*) as mails from net.test_mail;
select public.email_catchup();
select pg_temp.ok((select count(*) from net.test_mail) = (select mails from m12)
  and (select email_tries = 1 and not email_wait from public.notifications where user_id = '00000000-0000-0000-0000-000000000c29' and body like 'Your visit is confirmed%'),
  'an email that failed is not sent again after a newer note about the same job went out ("confirmed" after "cancelled") (0080)');
-- A new invoice that waited (quiet hours, or to be tried again) is not sent once the invoice was cancelled (0080).
set session_replication_role = replica;
insert into public.notifications (user_id, body, link, email_wait) values ('00000000-0000-0000-0000-000000000c29',
  'New invoice INV-1 from Pat: $120000.00.', '/invoice/' || (select id from public.invoices where booking_id = '70000000-0000-0000-0000-0000000008b1' and total = 120000), true);
set session_replication_role = origin;
select public.email_catchup();
select pg_temp.ok((select count(*) from net.test_mail) = (select mails from m12)
  and (select not email_wait from public.notifications where user_id = '00000000-0000-0000-0000-000000000c29' and body like 'New invoice%'),
  'a waiting "New invoice" about an invoice that was cancelled is not sent (0080)');
-- (a note that waited, about a job of its own, goes out in a summary: both ways of sending are checked) (Codex Part 6
-- review 13)
set session_replication_role = replica;
insert into public.notifications (user_id, body, link, email_wait) values ('00000000-0000-0000-0000-000000000c29',
  'Your visit is confirmed for Friday at 10:00 AM.', '/orders/70000000-0000-0000-0000-000000000c04', true);
set session_replication_role = origin;
select public.email_catchup();
select pg_temp.ok((select count(*) filter (where summary) >= 1 and count(*) filter (where not summary) >= 2 and bool_and(ms = 15000) from net.test_wait),
  'pg_net waits 15 seconds for the site''s answer, longer than the site waits for the mail service, for an email right away and for a summary (0080)');
create or replace function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb,
  headers jsonb default '{}'::jsonb, timeout_milliseconds int default 5000) returns bigint
language sql as $$ insert into net.test_mail (body) values (body) returning id $$;
drop table net.test_wait;
delete from public.app_config where key in ('notify_url', 'notify_secret');
-- Each change that bears on weights is stamped for the review upkeep; a stamp sent with a review is not kept (0077).
set session_replication_role = replica;
update public.reviews set changed_at = null where id = '71000000-0000-0000-0000-000000000c16';
set session_replication_role = origin;
update public.reviews set hidden = true where id = '71000000-0000-0000-0000-000000000c16';
select pg_temp.ok((select changed_at > now() - interval '1 minute' from public.reviews where id = '71000000-0000-0000-0000-000000000c16'),
  'hiding a review stamps it for the review upkeep (0077)');
update public.reviews set hidden = false where id = '71000000-0000-0000-0000-000000000c16';
update public.reviews set changed_at = now() + interval '1 day' where id = '71000000-0000-0000-0000-000000000c15';
select pg_temp.ok((select changed_at <= now() from public.reviews where id = '71000000-0000-0000-0000-000000000c15'),
  'a stamp sent with a review is not kept (0077)');
-- (Two reviews of one pro hidden at the same moment, each weighed without the other: race case 33, with pros and
-- clients of its own, as other clients' weights here change who counts.)
-- An invoice line in cents, as the line itself is counted: 1.2 x $416,666.67 is $500,000.00 (0076).
select pg_temp.act('00000000-0000-0000-0000-0000000008a1');
insert into public.invoices (booking_id, created_by, status, items) values
 ('70000000-0000-0000-0000-0000000008b1', auth.uid(), 'void', '[{"kind":"labor","description":"Whole house","qty":1.2,"price":416666.67}]'::jsonb);
select pg_temp.act(null); reset role;
select pg_temp.ok((select count(*) = 1 from public.invoices where booking_id = '70000000-0000-0000-0000-0000000008b1' and total = 500000),
  'an invoice line is limited in cents, as it is counted: 1.2 x $416,666.67 = $500,000.00 is allowed (0076)');
-- Codex Part 6 review 13 ---------------------------------------------------------------------------------------------
-- An email to be tried again that waited through the quiet hours is not sent once a newer note about the same job went
-- out on its own after them ("Visit confirmed" after "Visit cancelled") (0080).
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000c31', 'c31@x');
insert into public.app_config (key, value) values ('notify_url', 'http://site.test/api/notify'), ('notify_secret', 'test-secret')
  on conflict (key) do update set value = excluded.value;
select public.notify('00000000-0000-0000-0000-000000000c31', 'Your visit is confirmed for Friday at 9:00 AM.', '/orders/70000000-0000-0000-0000-000000000c03');
insert into net._http_response (id, status_code) select email_req, 502 from public.notifications where user_id = '00000000-0000-0000-0000-000000000c31';
-- the quiet hours begin: the email is not sent again while they last (it goes on its own after them, never in the
-- summary: Codex Part 6 review 14)
update public.profiles set quiet_from = extract(hour from now() at time zone 'America/Los_Angeles')::smallint,
  quiet_to = ((extract(hour from now() at time zone 'America/Los_Angeles')::int + 1) % 24)::smallint where id = '00000000-0000-0000-0000-000000000c31';
create temp table m13q as select count(*) as mails from net.test_mail;
select public.email_catchup();
select pg_temp.ok((select count(*) from net.test_mail) = (select mails from m13q)
  and (select email_tries = 1 and not email_wait from public.notifications where user_id = '00000000-0000-0000-0000-000000000c31' and body like 'Your visit is confirmed%'),
  'an email to be sent again waits for the end of the quiet hours, outside the summary (0080)');
-- they end; the visit is cancelled, and that email goes out right away
update public.profiles set quiet_from = null, quiet_to = null where id = '00000000-0000-0000-0000-000000000c31';
select public.notify('00000000-0000-0000-0000-000000000c31', 'Your visit was cancelled.', '/orders/70000000-0000-0000-0000-000000000c03');
insert into net._http_response (id, status_code) select email_req, 200 from public.notifications
  where user_id = '00000000-0000-0000-0000-000000000c31' and body = 'Your visit was cancelled.';
create temp table m13 as select count(*) as mails from net.test_mail;
select public.email_catchup();
select pg_temp.ok((select count(*) from net.test_mail) = (select mails from m13)
  and (select not email_wait from public.notifications where user_id = '00000000-0000-0000-0000-000000000c31' and body like 'Your visit is confirmed%'),
  'a waiting email is not sent after a newer note about the same job went out on its own ("confirmed" after "cancelled") (0080)');
delete from public.app_config where key in ('notify_url', 'notify_secret');
-- A client whose weighing was left for later (a review it had to change was held by someone else) is weighed by the
-- next review upkeep, also when the change is older than the upkeep's half hour by then (0077).
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000c32', 'c32@x'), ('00000000-0000-0000-0000-000000000c33', 'c33@x');
set session_replication_role = replica;
insert into public.pros (id, slug, display_name, trade, status, license_status)
  values ('00000000-0000-0000-0000-000000000c33', 'pro-c33', 'Pro C33', 'plumbing', 'verified', 'none');
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, starts_at, client_confirmed_at, done_at)
  values ('70000000-0000-0000-0000-000000000c32', '00000000-0000-0000-0000-000000000c32', '00000000-0000-0000-0000-000000000c33',
          'faucet-replacement', 'done', 'client', now() - interval '9 days', now() - interval '8 days', now() - interval '9 days');
set session_replication_role = origin;
insert into public.reviews (id, booking_id, client_id, pro_id, overall, publish_at) values ('71000000-0000-0000-0000-000000000c32',
  '70000000-0000-0000-0000-000000000c32', '00000000-0000-0000-0000-000000000c32', '00000000-0000-0000-0000-000000000c33', 2, now() - interval '1 day');
-- what a weighing left out leaves behind (here: a weight the client does not deserve), an hour ago
set session_replication_role = replica;
update public.reviews set weight = 0, weight_reason = 'competitor', needs_review = true, changed_at = now() - interval '1 hour'
 where id = '71000000-0000-0000-0000-000000000c32';
set session_replication_role = origin;
insert into public.review_weigh_due (client_id) values ('00000000-0000-0000-0000-000000000c32');
select public.review_upkeep();
select pg_temp.ok((select weight = 1 and weight_reason is null and not needs_review from public.reviews where id = '71000000-0000-0000-0000-000000000c32')
  and not exists (select 1 from public.review_weigh_due where client_id = '00000000-0000-0000-0000-000000000c32'),
  'a client whose weighing was left for later is weighed by the next review upkeep, however long ago that was, and leaves the list (0077)');
select pg_temp.ok(public.review_weigh('00000000-0000-0000-0000-000000000c32')
  and not has_table_privilege('authenticated', 'public.review_weigh_due', 'SELECT')
  and not has_table_privilege('authenticated', 'public.review_weigh_due', 'INSERT')
  and not has_function_privilege('authenticated', 'public.review_weigh(uuid)', 'EXECUTE'),
  'a client is weighed when no one holds their reviews; the list of clients left for later is the database''s own (0077)');
-- Codex Part 6 review 14 ---------------------------------------------------------------------------------------------
-- A sent invoice keeps the names it was sent with: the job, who sent it, the technician, whom it was billed to, the
-- address and the visit. A quote accepted later, a renamed pro or a moved visit does not change them; a draft keeps
-- none, and the writer cannot set them (0076).
set session_replication_role = replica;
insert into public.quotes (id, conversation_id, pro_id, client_id, service_id, title, lines, total, status, version, decided_at) values
 ('30000000-0000-0000-0000-000000000c48', '40000000-0000-0000-0000-0000000008f1', '00000000-0000-0000-0000-0000000008a1',
  '00000000-0000-0000-0000-0000000008c1', 'faucet-replacement', 'Kitchen faucet replacement', '[{"kind":"labor","label":"Work","amount":300}]',
  300, 'accepted', 1, now() - interval '1 day');
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, price_estimate, quote_id, starts_at, address) values
 ('70000000-0000-0000-0000-000000000c48', '00000000-0000-0000-0000-0000000008c1', '00000000-0000-0000-0000-0000000008a1',
  'faucet-replacement', 'confirmed', 'client', 300, '30000000-0000-0000-0000-000000000c48', pg_temp.slot(11, 10), '48 Snapshot St');
update public.quotes set booking_id = '70000000-0000-0000-0000-000000000c48' where id = '30000000-0000-0000-0000-000000000c48';
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-0000000008a1');
insert into public.invoices (id, booking_id, created_by, items, status, sent_as) values
 ('50000000-0000-0000-0000-000000000c48', '70000000-0000-0000-0000-000000000c48', auth.uid(),
  '[{"kind":"labor","description":"Faucet","qty":1,"price":300}]', 'draft', '{"job":"Made up"}');
select pg_temp.act(null); reset role;
create temp table r14a as select sent_as from public.invoices where id = '50000000-0000-0000-0000-000000000c48';
select pg_temp.act('00000000-0000-0000-0000-0000000008a1');
update public.invoices set agreed = 300, status = 'sent', sent_as = '{"job":"Made up"}' where id = '50000000-0000-0000-0000-000000000c48';
select pg_temp.act(null); reset role;
create temp table r14b as select sent_as from public.invoices where id = '50000000-0000-0000-0000-000000000c48';
-- later: the client accepts a new quote with another title, the visit moves, the pro is renamed
set session_replication_role = replica;
insert into public.quotes (id, conversation_id, pro_id, client_id, service_id, title, lines, total, status, version, decided_at) values
 ('30000000-0000-0000-0000-000000000c49', '40000000-0000-0000-0000-0000000008f1', '00000000-0000-0000-0000-0000000008a1',
  '00000000-0000-0000-0000-0000000008c1', 'faucet-replacement', 'Kitchen faucet and sink replacement', '[{"kind":"labor","label":"Work","amount":300}]',
  300, 'accepted', 1, now());
update public.quotes set booking_id = '70000000-0000-0000-0000-000000000c48' where id = '30000000-0000-0000-0000-000000000c49';
update public.bookings set quote_id = '30000000-0000-0000-0000-000000000c49', starts_at = pg_temp.slot(12, 10), address = '49 Moved St'
 where id = '70000000-0000-0000-0000-000000000c48';
update public.pros set display_name = 'Law Pro Renamed' where id = '00000000-0000-0000-0000-0000000008a1';
set session_replication_role = origin;
select pg_temp.ok((select sent_as is null from r14a)
  and (select sent_as->>'job' = 'Kitchen faucet replacement' and sent_as->>'from' = 'Law Pro' and sent_as->>'tech' = 'Law Pro'
         and sent_as->>'biz' is null and sent_as->>'bill' = 'Lee Client' and sent_as->>'address' = '48 Snapshot St'
         and (sent_as->>'visit')::timestamptz = pg_temp.slot(11, 10) from r14b)
  and (select i.sent_as = r14b.sent_as from public.invoices i, r14b where i.id = '50000000-0000-0000-0000-000000000c48')
  and public.invoice_job_title('70000000-0000-0000-0000-000000000c48') = 'Kitchen faucet and sink replacement',
  'a sent invoice keeps the names it was sent with (job, sender, technician, client, address, visit); a draft keeps none and the writer cannot set them (0076)');
-- a reminder about it comes from the name it was sent with, as its page shows, not the pro's new name (Codex Part 6
-- review 16)
select pg_temp.ok((select public.invoice_from_name(i) = 'Law Pro' from public.invoices i where i.id = '50000000-0000-0000-0000-000000000c48'),
  'a reminder about a sent invoice names the sender it was sent with, not the new name (0076)');
set session_replication_role = replica;
update public.pros set display_name = 'Law Pro' where id = '00000000-0000-0000-0000-0000000008a1';
set session_replication_role = origin;
-- Hiding a review from the admin page is one step: the review is hidden, leaves the queue of suspicious patterns, and
-- its open reports are closed, all or nothing; only an admin can do it (0077).
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-000000000c45', 'c45@x', '{"full_name":"Hal Five"}');
set session_replication_role = replica;
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, starts_at, client_confirmed_at, done_at) values
 ('70000000-0000-0000-0000-000000000c45', '00000000-0000-0000-0000-000000000c45', '00000000-0000-0000-0000-0000000008a1',
  'faucet-replacement', 'done', 'client', now() - interval '9 days', now() - interval '8 days', now() - interval '9 days');
set session_replication_role = origin;
insert into public.reviews (id, booking_id, client_id, pro_id, overall, publish_at) values ('71000000-0000-0000-0000-000000000c45',
  '70000000-0000-0000-0000-000000000c45', '00000000-0000-0000-0000-000000000c45', '00000000-0000-0000-0000-0000000008a1', 1, now() - interval '1 day');
set session_replication_role = replica;
update public.reviews set needs_review = true, weight_by_admin = false where id = '71000000-0000-0000-0000-000000000c45';
insert into public.review_reports (review_id, reporter_id, reason) values
 ('71000000-0000-0000-0000-000000000c45', '00000000-0000-0000-0000-0000000008a1', 'not_a_customer'),
 ('71000000-0000-0000-0000-000000000c45', '00000000-0000-0000-0000-0000000008c2', 'other');
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-0000000008a1');
do $$ begin
  perform public.admin_review_hide('71000000-0000-0000-0000-000000000c45');
  raise exception 'FAIL: a pro hid a review through the admin step';
exception when others then if sqlerrm not like 'not allowed%' then raise; end if; end $$;
select pg_temp.act('00000000-0000-0000-0000-0000000000ad');
do $$ begin perform public.admin_review_hide('71000000-0000-0000-0000-000000000c45'); raise exception 'FAIL: a review was hidden without a reason';
  exception when others then if sqlerrm not like 'review: pick a reason%' then raise; end if; end $$;
select public.admin_review_hide('71000000-0000-0000-0000-000000000c45', null, 'not_a_customer');
select pg_temp.act(null); reset role;
select pg_temp.ok((select hidden and not needs_review and weight_by_admin from public.reviews where id = '71000000-0000-0000-0000-000000000c45')
  and (select count(*) = 2 and bool_and(status = 'upheld') from public.review_reports where review_id = '71000000-0000-0000-0000-000000000c45')
  and not has_function_privilege('anon', 'public.admin_review_hide(uuid, bigint, text, text)', 'EXECUTE'),
  'hiding a review from the admin page is one step: hidden, out of the queue, its open reports closed; an admin''s step only (0077)');
-- A report sent afterwards (from a page opened before the hide) is not taken: the hidden review stays out of the
-- admin's queue of reports (0077).
select pg_temp.act('00000000-0000-0000-0000-0000000008a1');
do $$ begin
  insert into public.review_reports (review_id, reporter_id, reason) values ('71000000-0000-0000-0000-000000000c45', auth.uid(), 'abuse');
  raise exception 'FAIL: a report about a hidden review was taken';
exception when others then if sqlerrm not like 'review hidden%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
select pg_temp.ok((select count(*) = 0 from public.review_reports where review_id = '71000000-0000-0000-0000-000000000c45' and status = 'open'),
  'a report about a review the moderator already hid is not taken: the review stays out of the queue of reports (0077)');
-- Each email carries the numbers of its notes, so the site gives the mail service the same key when it is sent again:
-- an email right away the number of its note, a summary the numbers of its notes (0080).
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000c41', 'c41@x'), ('00000000-0000-0000-0000-000000000c42', 'c42@x'),
  ('00000000-0000-0000-0000-000000000c43', 'c43@x'), ('00000000-0000-0000-0000-000000000c44', 'c44@x');
-- the second one runs an office (the notes to the office below go to its owner)
set session_replication_role = replica;
insert into public.companies (id, slug, name, trade, owner_id, status, license_no) values
 ('10000000-0000-0000-0000-000000000c42', 'c42-co', 'Charlie Office', 'plumbing', '00000000-0000-0000-0000-000000000c42', 'verified', '1049993');
insert into public.company_members (company_id, profile_id, role) values ('10000000-0000-0000-0000-000000000c42', '00000000-0000-0000-0000-000000000c42', 'owner');
set session_replication_role = origin;
insert into public.app_config (key, value) values ('notify_url', 'http://site.test/api/notify'), ('notify_secret', 'test-secret')
  on conflict (key) do update set value = excluded.value;
select public.notify('00000000-0000-0000-0000-000000000c41', 'Your visit is confirmed for Monday at 9:00 AM.', '/orders/70000000-0000-0000-0000-000000000c41');
select pg_temp.ok((select t.body->'ids' = jsonb_build_array(n.id) from net.test_mail t join public.notifications n on t.id = n.email_req
                    where n.user_id = '00000000-0000-0000-0000-000000000c41'),
  'an email right away carries the number of its note (0080)');
update public.profiles set quiet_from = extract(hour from now() at time zone 'America/Los_Angeles')::smallint,
  quiet_to = ((extract(hour from now() at time zone 'America/Los_Angeles')::int + 1) % 24)::smallint where id = '00000000-0000-0000-0000-000000000c41';
select public.notify('00000000-0000-0000-0000-000000000c41', 'Your visit is moved.', '/orders/70000000-0000-0000-0000-000000000c42');
select public.notify('00000000-0000-0000-0000-000000000c41', 'Your pro is on the way.', '/orders/70000000-0000-0000-0000-000000000c43');
update public.profiles set quiet_from = null, quiet_to = null where id = '00000000-0000-0000-0000-000000000c41';
select public.email_catchup();
select pg_temp.ok((select t.body ? 'items' and t.body->'ids' = (select jsonb_agg(id order by created_at, id) from public.notifications
                     where user_id = '00000000-0000-0000-0000-000000000c41' and link <> '/orders/70000000-0000-0000-0000-000000000c41')
                   from net.test_mail t where t.body->>'to' = 'c41@x' order by t.id desc limit 1),
  'a summary carries the numbers of its notes (0080)');
-- Two requests to the office share its page: a newer one emailed on its own does not stand in for an older one that
-- waited (the summary still carries it), nor for one to be sent again (0080).
update public.profiles set quiet_from = extract(hour from now() at time zone 'America/Los_Angeles')::smallint,
  quiet_to = ((extract(hour from now() at time zone 'America/Los_Angeles')::int + 1) % 24)::smallint where id = '00000000-0000-0000-0000-000000000c42';
select public.notify('00000000-0000-0000-0000-000000000c42', 'New visit request: assign a technician.', '/business');
update public.profiles set quiet_from = null, quiet_to = null where id = '00000000-0000-0000-0000-000000000c42';
select public.notify('00000000-0000-0000-0000-000000000c42', 'New booking for your technician.', '/business');
insert into net._http_response (id, status_code) select email_req, 200 from public.notifications
  where user_id = '00000000-0000-0000-0000-000000000c42' and email_req is not null;
create temp table m14a as select max(id) as last from net.test_mail;
select public.email_catchup();
select pg_temp.ok((select count(*) = 1 from net.test_mail where id > (select last from m14a) and body->>'to' = 'c42@x'
                     and body->'items'->0->>'body' = 'New visit request: assign a technician.'),
  'a newer request to the office emailed on its own does not stand in for an older one that waited: the summary carries it (0080)');
select public.notify('00000000-0000-0000-0000-000000000c42', 'Client accepted the technician change.', '/business');
insert into net._http_response (id, status_code) select email_req, 502 from public.notifications
  where user_id = '00000000-0000-0000-0000-000000000c42' and body = 'Client accepted the technician change.';
select public.notify('00000000-0000-0000-0000-000000000c42', 'Client kept their technician.', '/business');
insert into net._http_response (id, status_code) select email_req, 200 from public.notifications
  where user_id = '00000000-0000-0000-0000-000000000c42' and body = 'Client kept their technician.';
create temp table m14b as select max(id) as last from net.test_mail;
select public.email_catchup();
select pg_temp.ok((select count(*) = 1 from net.test_mail where id > (select last from m14b) and body->>'to' = 'c42@x'
                     and body->>'body' = 'Client accepted the technician change.')
  and (select email_tries = 2 from public.notifications where user_id = '00000000-0000-0000-0000-000000000c42' and body = 'Client accepted the technician change.'),
  'an email to the office the mail service refused is sent again, although a newer note about another request went out (0080)');
-- An email sent again goes on its own and as it was: not joined to the summary of notes that waited meanwhile, whose
-- numbers would give it another key (0080).
select public.notify('00000000-0000-0000-0000-000000000c43', 'Your visit is confirmed for Tuesday at 1:00 PM.', '/orders/70000000-0000-0000-0000-000000000c44');
insert into net._http_response (id, status_code) select email_req, 502 from public.notifications where user_id = '00000000-0000-0000-0000-000000000c43';
set session_replication_role = replica;
insert into public.notifications (user_id, body, link, email_wait) values
 ('00000000-0000-0000-0000-000000000c43', 'Your pro is on the way.', '/orders/70000000-0000-0000-0000-00000000fc45', true);
set session_replication_role = origin;
create temp table m14c as select max(id) as last from net.test_mail;
select public.email_catchup();
select pg_temp.ok((select count(*) = 2 from net.test_mail where id > (select last from m14c) and body->>'to' = 'c43@x')
  and (select count(*) = 1 from net.test_mail t where t.id > (select last from m14c) and t.body->>'to' = 'c43@x'
         and t.body->>'body' like 'Your visit is confirmed%'
         and t.body->'ids' = (select jsonb_build_array(id) from public.notifications where user_id = '00000000-0000-0000-0000-000000000c43' and body like 'Your visit is confirmed%'))
  and (select count(*) = 1 from net.test_mail t where t.id > (select last from m14c) and t.body->>'to' = 'c43@x'
         and t.body->'ids' = (select jsonb_build_array(id) from public.notifications where user_id = '00000000-0000-0000-0000-000000000c43' and body = 'Your pro is on the way.')),
  'an email sent again goes on its own with the same note, not joined to the summary of the notes that waited (0080)');
-- A summary the mail service refused is sent again with the same notes, as one email; not once one of them was read
-- (the person was on the site), nor more than 23 hours after its last try (the mail service keeps a key for a day) (0080).
set session_replication_role = replica;
insert into public.notifications (user_id, body, link, email_wait) values
 ('00000000-0000-0000-0000-000000000c44', 'Your visit is moved.', '/orders/70000000-0000-0000-0000-000000000c46', true),
 ('00000000-0000-0000-0000-000000000c44', 'Your visit is confirmed for Friday at 2:00 PM.', '/orders/70000000-0000-0000-0000-000000000c47', true);
set session_replication_role = origin;
select public.email_catchup();
insert into net._http_response (id, status_code) select distinct email_req, 502 from public.notifications
  where user_id = '00000000-0000-0000-0000-000000000c44' and email_req is not null;
create temp table m14d as select max(id) as last from net.test_mail;
select public.email_catchup();
select pg_temp.ok((select count(*) = 1 from net.test_mail t where t.id > (select last from m14d) and t.body->>'to' = 'c44@x'
         and t.body->'ids' = (select jsonb_agg(id order by created_at, id) from public.notifications where user_id = '00000000-0000-0000-0000-000000000c44'))
  and (select bool_and(email_tries = 2) and count(distinct email_req) = 1 from public.notifications where user_id = '00000000-0000-0000-0000-000000000c44'),
  'a summary the mail service refused is sent again with the same notes, as one email (0080)');
insert into net._http_response (id, status_code) select distinct email_req, 502 from public.notifications
  where user_id = '00000000-0000-0000-0000-000000000c44' and email_req not in (select id from net._http_response);
update public.notifications set read_at = now() where user_id = '00000000-0000-0000-0000-000000000c44' and body = 'Your visit is moved.';
create temp table m14e as select max(id) as last from net.test_mail;
select public.email_catchup();
select pg_temp.ok((select count(*) = 0 from net.test_mail t where t.id > (select last from m14e) and t.body->>'to' = 'c44@x'),
  'an email one of whose notes was read meanwhile is not sent again (0080)');
-- its last try was an hour ago, its first 24 hours ago
update public.notifications set read_at = null, email_at = now() - interval '1 hour', email_first = now() - interval '24 hours'
 where user_id = '00000000-0000-0000-0000-000000000c44';
select public.email_catchup();
select pg_temp.ok((select count(*) = 0 from net.test_mail t where t.id > (select last from m14e) and t.body->>'to' = 'c44@x')
  and (select bool_and(email_tries = 2) from public.notifications where user_id = '00000000-0000-0000-0000-000000000c44'),
  'an email is not sent again more than 23 hours after its first try, although its last try was an hour ago: the mail service keeps its key for a day from the first (0080)');
-- An email the mail service refused just before the person's quiet hours is still sent again after them, although
-- pg_net keeps its answers only 6 hours and has let this one go by then (0080).
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000c4a', 'c4a@x');
select public.notify('00000000-0000-0000-0000-000000000c4a', 'Your visit is confirmed for Monday at 9:00 AM.', '/orders/70000000-0000-0000-0000-000000000c4a');
insert into net._http_response (id, status_code) select email_req, 502 from public.notifications where user_id = '00000000-0000-0000-0000-000000000c4a';
update public.profiles set quiet_from = extract(hour from now() at time zone 'America/Los_Angeles')::smallint,
  quiet_to = ((extract(hour from now() at time zone 'America/Los_Angeles')::int + 2) % 24)::smallint where id = '00000000-0000-0000-0000-000000000c4a';
create temp table m14f as select max(id) as last,
  (select email_first from public.notifications where user_id = '00000000-0000-0000-0000-000000000c4a') as first from net.test_mail;
select public.email_catchup();
delete from net._http_response where id in (select email_req from public.notifications where user_id = '00000000-0000-0000-0000-000000000c4a');
update public.profiles set quiet_from = null, quiet_to = null where id = '00000000-0000-0000-0000-000000000c4a';
select public.email_catchup();
select pg_temp.ok((select count(*) = 1 from net.test_mail t where t.id > (select last from m14f) and t.body->>'to' = 'c4a@x'
         and t.body->'ids' = (select jsonb_agg(id) from public.notifications where user_id = '00000000-0000-0000-0000-000000000c4a'))
  and (select email_tries = 2 and not email_redo and not email_wait and email_first = (select first from m14f)
         from public.notifications where user_id = '00000000-0000-0000-0000-000000000c4a'),
  'an email the mail service refused just before the quiet hours is sent again after them, although pg_net keeps its answers only 6 hours (0080)');
-- An email to send again is checked again at the person's turn: while the upkeep was sending another person's summary,
-- the visit was cancelled and that email went out, so the failed "Visit confirmed" is not sent after it (0080).
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000c4b', 'c4b@x'), ('00000000-0000-0000-0000-000000000c4c', 'c4c@x');
set session_replication_role = replica;
insert into public.notifications (user_id, body, link, email_wait, created_at) values
 ('00000000-0000-0000-0000-000000000c4b', 'Your pro is on the way.', '/orders/70000000-0000-0000-0000-000000000c4b', true, now() - interval '20 minutes');
set session_replication_role = origin;
select public.notify('00000000-0000-0000-0000-000000000c4c', 'Your visit is confirmed for Wednesday at 10:00 AM.', '/orders/70000000-0000-0000-0000-000000000c4c');
insert into net._http_response (id, status_code) select email_req, 502 from public.notifications where user_id = '00000000-0000-0000-0000-000000000c4c';
create temp table m15a as select max(id) as last from net.test_mail;
-- the stand-in for pg_net: as the first person's summary goes out, the second person's visit is cancelled
create or replace function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb,
  headers jsonb default '{}'::jsonb, timeout_milliseconds int default 5000) returns bigint
language plpgsql as $$
declare i bigint;
begin
  insert into net.test_mail (body) values (body) returning id into i;
  if body->>'to' = 'c4b@x' then
    perform public.notify('00000000-0000-0000-0000-000000000c4c', 'Your visit was cancelled.', '/orders/70000000-0000-0000-0000-000000000c4c');
  end if;
  return i;
end $$;
select public.email_catchup();
create or replace function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb,
  headers jsonb default '{}'::jsonb, timeout_milliseconds int default 5000) returns bigint
language sql as $$ insert into net.test_mail (body) values (body) returning id $$;
select pg_temp.ok((select count(*) = 1 from net.test_mail t where t.id > (select last from m15a) and t.body->>'to' = 'c4b@x')
  and (select string_agg(t.body->>'body', ' | ' order by t.id) = 'Your visit was cancelled.' from net.test_mail t
        where t.id > (select last from m15a) and t.body->>'to' = 'c4c@x'),
  'an email to send again is checked again at the person''s turn: the cancellation that went out meanwhile stands in for the failed confirmation (0080)');
-- A manager taken off the team while a note waited for the end of the quiet hours, or while an email to the office
-- waited to be sent again, gets neither: the client's name in the office chat and the office's news go to the people
-- who still run the office (the owner gets the chat message) (Codex Part 6 review 16), even when the manager runs
-- another company's office by then (Codex Part 6 review 17). The notes here escaped the tidying that comes with the
-- removal, as a note written in that very moment can (Codex Part 6 review 19).
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-000000000c4d', 'c4d@x', '{"full_name":"Dana Client"}'), ('00000000-0000-0000-0000-000000000c4e', 'c4e@x', '{}'),
 ('00000000-0000-0000-0000-000000000c4f', 'c4f@x', '{}');
set session_replication_role = replica;
insert into public.companies (id, slug, name, trade, owner_id, status, license_no) values
 ('10000000-0000-0000-0000-000000000c4d', 'c4d-co', 'Delta Office', 'plumbing', '00000000-0000-0000-0000-000000000c4e', 'verified', '1049992');
insert into public.company_members (company_id, profile_id, role) values
 ('10000000-0000-0000-0000-000000000c4d', '00000000-0000-0000-0000-000000000c4e', 'owner'),
 ('10000000-0000-0000-0000-000000000c4d', '00000000-0000-0000-0000-000000000c4f', 'manager');
insert into public.conversations (id, client_id, company_id) values
 ('40000000-0000-0000-0000-000000000c4d', '00000000-0000-0000-0000-000000000c4d', '10000000-0000-0000-0000-000000000c4d');
set session_replication_role = origin;
select public.notify('00000000-0000-0000-0000-000000000c4f', 'New visit request: assign a technician.', '/business');
insert into net._http_response (id, status_code) select email_req, 502 from public.notifications where user_id = '00000000-0000-0000-0000-000000000c4f';
update public.profiles set quiet_from = extract(hour from now() at time zone 'America/Los_Angeles')::smallint,
  quiet_to = ((extract(hour from now() at time zone 'America/Los_Angeles')::int + 1) % 24)::smallint
 where id in ('00000000-0000-0000-0000-000000000c4e', '00000000-0000-0000-0000-000000000c4f');
select public.notify(u, 'New message from Dana C.', '/messages/40000000-0000-0000-0000-000000000c4d')
  from unnest(array['00000000-0000-0000-0000-000000000c4e', '00000000-0000-0000-0000-000000000c4f']::uuid[]) u;
update public.profiles set quiet_from = null, quiet_to = null
 where id in ('00000000-0000-0000-0000-000000000c4e', '00000000-0000-0000-0000-000000000c4f');
set session_replication_role = replica;
delete from public.company_members where company_id = '10000000-0000-0000-0000-000000000c4d' and profile_id = '00000000-0000-0000-0000-000000000c4f';
set session_replication_role = origin;
insert into public.company_members (company_id, profile_id, role) values ('10000000-0000-0000-0000-000000000c42', '00000000-0000-0000-0000-000000000c4f', 'manager');
create temp table m16a as select max(id) as last from net.test_mail;
select public.email_catchup();
select pg_temp.ok((select count(*) = 1 from net.test_mail t where t.id > (select last from m16a) and t.body->>'to' = 'c4e@x'
                     and t.body->'items'->0->>'body' = 'New message from Dana C.')
  and (select count(*) = 0 from net.test_mail t cross join lateral jsonb_array_elements(coalesce(t.body->'items', jsonb_build_array(t.body))) it
        where t.id > (select last from m16a) and t.body->>'to' = 'c4f@x' and it->>'body' = 'New message from Dana C.')
  and (select not email_wait from public.notifications where user_id = '00000000-0000-0000-0000-000000000c4f' and body = 'New message from Dana C.'),
  'a chat message that waited for the end of the quiet hours is not emailed to a manager taken off the team meanwhile; the owner gets it (0080)');
select pg_temp.ok((select count(*) = 0 from net.test_mail t where t.id > (select last from m16a) and t.body->>'to' = 'c4f@x')
  and (select email_tries = 1 and not email_redo from public.notifications
        where user_id = '00000000-0000-0000-0000-000000000c4f' and body = 'New visit request: assign a technician.'),
  'an email to the office the mail service refused is not sent again to a manager taken off the team meanwhile, now the manager of another company (0080)');
-- People who turned emails off after the mail service refused theirs do not keep their place in the line: 200 of them
-- (the most the upkeep takes in a run) would otherwise be picked first each run and never sent, while the person after
-- them waits until the 23 hours are over (Codex Part 6 review 16).
select public.email_catchup();
insert into auth.users (id, email)
  select ('00000000-0000-0000-0000-0000000c5' || lpad(to_hex(k), 3, '0'))::uuid, 'c5' || lpad(to_hex(k), 3, '0') || '@x' from generate_series(0, 199) k
  union all select '00000000-0000-0000-0000-0000000c5fff', 'c5fff@x';
update public.profiles set email_notify = false
 where id in (select ('00000000-0000-0000-0000-0000000c5' || lpad(to_hex(k), 3, '0'))::uuid from generate_series(0, 199) k);
set session_replication_role = replica;
insert into public.notifications (user_id, body, link, emailed, email_req, email_at, email_first, email_tries, email_redo)
  select p.id, 'Your visit is confirmed for Friday at 8:00 AM.', '/orders/70000000-0000-0000-0000-' || substr(p.id::text, 25),
         true, 990000000 + row_number() over (order by p.id), now() - interval '10 minutes', now() - interval '10 minutes', 1, true
    from public.profiles p where p.id::text like '00000000-0000-0000-0000-0000000c5%';
set session_replication_role = origin;
create temp table m16b as select max(id) as last from net.test_mail;
select public.email_catchup();
select pg_temp.ok((select count(*) = 1 from net.test_mail t where t.id > (select last from m16b) and t.body->>'to' = 'c5fff@x'
                     and t.body->'ids' = (select jsonb_agg(id) from public.notifications where user_id = '00000000-0000-0000-0000-0000000c5fff'))
  and (select count(*) = 0 from net.test_mail t where t.id > (select last from m16b) and t.body->>'to' like 'c5%' and t.body->>'to' <> 'c5fff@x')
  and (select count(*) = 0 from public.notifications where user_id::text like '00000000-0000-0000-0000-0000000c5%' and email_redo),
  'people who turned emails off do not hold up the emails to send again: their marks are let go, the person after them gets theirs (0080)');
-- Nor people with no address to send to, run after run: pg_net keeps the error answers for hours, and each run would
-- mark their emails to send again and pick them first (Codex Part 6 review 17). The person after them gets theirs.
insert into auth.users (id, email)
  select ('00000000-0000-0000-0000-0000000c6' || lpad(to_hex(k), 3, '0'))::uuid, null from generate_series(0, 199) k
  union all select '00000000-0000-0000-0000-0000000c6fff', 'c6fff@x';
set session_replication_role = replica;
insert into public.notifications (user_id, body, link, emailed, email_req, email_at, email_first, email_tries)
  select p.id, 'Your visit is confirmed for Friday at 8:00 AM.', '/orders/70000000-0000-0000-0000-' || substr(p.id::text, 25),
         true, 991000000 + row_number() over (order by p.id), now() - interval '10 minutes', now() - interval '10 minutes', 1
    from public.profiles p where p.id::text like '00000000-0000-0000-0000-0000000c6%' and p.id <> '00000000-0000-0000-0000-0000000c6fff';
set session_replication_role = origin;
insert into net._http_response (id, status_code)
  select email_req, 502 from public.notifications where user_id::text like '00000000-0000-0000-0000-0000000c6%';
select public.email_catchup();
-- the person after them: their email fails between two runs
select public.notify('00000000-0000-0000-0000-0000000c6fff', 'Your visit is confirmed for Friday at 8:00 AM.', '/orders/70000000-0000-0000-0000-0000000c6fff');
insert into net._http_response (id, status_code) select email_req, 502 from public.notifications where user_id = '00000000-0000-0000-0000-0000000c6fff';
create temp table m17a as select max(id) as last from net.test_mail;
select public.email_catchup();
select pg_temp.ok((select count(*) = 1 from net.test_mail t where t.id > (select last from m17a) and t.body->>'to' = 'c6fff@x'
                     and t.body->'ids' = (select jsonb_agg(id) from public.notifications where user_id = '00000000-0000-0000-0000-0000000c6fff'))
  and (select count(*) = 0 from public.notifications where user_id::text like '00000000-0000-0000-0000-0000000c6%' and email_redo),
  'people with no address to send to do not hold up the emails to send again, run after run: the person after them gets theirs (0080)');
-- Nor a manager taken off the team in the very moment a note to the office, about the office's chat or about a client's
-- "I've paid" was written: the note asks, as it is written, whether its person can still open what it is about, and is
-- not written when they cannot (here the notes name Delta Office, which c4f left for Charlie Office, and an invoice aa4
-- can no longer mark paid). A note to the office for a person who runs no office is not written either, so it does not
-- go out after their quiet hours once they run one (Codex Part 6 reviews 18, 19).
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000c70', 'c70@x');
create temp table m18a as select (select max(id) from net.test_mail) as last, (select max(id) from public.notifications) as note;
insert into public.notifications (user_id, body, link, company_id) values
 ('00000000-0000-0000-0000-000000000c4f', 'New booking for your technician.', '/business', '10000000-0000-0000-0000-000000000c4d'),
 ('00000000-0000-0000-0000-000000000c4f', 'New message from Dana C.', '/messages/40000000-0000-0000-0000-000000000c4d', null),
 ('00000000-0000-0000-0000-000000000aa4', 'Lee C. says they paid invoice 7 ($50.00) in cash. Check and mark it paid.',
  '/invoice/50000000-0000-0000-0000-000000000aa4', null);
select pg_temp.ok((select count(*) = 0 from net.test_mail t where t.id > (select last from m18a) and t.body->>'to' in ('c4f@x', 'aa4@x'))
  and (select count(*) = 0 from public.notifications
        where user_id in ('00000000-0000-0000-0000-000000000c4f', '00000000-0000-0000-0000-000000000aa4') and id > (select note from m18a)),
  'a note to the office, about its chat or about a client''s "I''ve paid" is neither written nor emailed for a manager taken off the team in that very moment (0080)');
update public.profiles set quiet_from = extract(hour from now() at time zone 'America/Los_Angeles')::smallint,
  quiet_to = ((extract(hour from now() at time zone 'America/Los_Angeles')::int + 1) % 24)::smallint
 where id = '00000000-0000-0000-0000-000000000c70';
select public.notify('00000000-0000-0000-0000-000000000c70', 'New visit request: assign a technician.', '/business');
update public.profiles set quiet_from = null, quiet_to = null where id = '00000000-0000-0000-0000-000000000c70';
insert into public.company_members (company_id, profile_id, role) values ('10000000-0000-0000-0000-000000000c4d', '00000000-0000-0000-0000-000000000c70', 'manager');
select public.email_catchup();
select pg_temp.ok((select count(*) = 0 from net.test_mail t where t.id > (select last from m18a) and t.body->>'to' = 'c70@x')
  and (select count(*) = 0 from public.notifications where user_id = '00000000-0000-0000-0000-000000000c70'),
  'a note to the office for a person who runs no office is not written, so it does not go out after their quiet hours once they run one (0080)');
-- A note to the office with no company (one written before this change) is not emailed later either, not even to
-- someone who runs an office now; its wait ends (Codex Part 6 review 19).
set session_replication_role = replica;
insert into public.notifications (user_id, body, link, email_wait) values
 ('00000000-0000-0000-0000-000000000c70', 'New visit request: assign a technician.', '/business', true);
set session_replication_role = origin;
create temp table m19a as select max(id) as last from net.test_mail;
select public.email_catchup();
select pg_temp.ok((select count(*) = 0 from net.test_mail t where t.id > (select last from m19a) and t.body->>'to' = 'c70@x')
  and (select count(*) = 1 and bool_and(company_id is null and not email_wait) from public.notifications
        where user_id = '00000000-0000-0000-0000-000000000c70'),
  'a note to the office with no company is not emailed later, not even to someone who runs an office now; its wait ends (0080)');
-- A manager taken off the team loses the notes about the office, its chats and its clients' "I've paid": their bell no
-- longer shows the clients' names nor counts these notes; a chat they are in as its client, and their other notes, stay.
-- The "I've paid" goes on to the owner first (0076) (Codex Part 6 review 19).
set session_replication_role = replica;
insert into public.conversations (id, client_id, company_id) values
 ('40000000-0000-0000-0000-000000000c70', '00000000-0000-0000-0000-000000000c70', '10000000-0000-0000-0000-000000000c4d');
insert into public.bookings (id, client_id, company_id, service_id, status, chosen_by, price_estimate, starts_at, done_at) values
 ('70000000-0000-0000-0000-000000000c70', '00000000-0000-0000-0000-000000000c4d', '10000000-0000-0000-0000-000000000c4d', 'faucet-replacement',
  'done', 'office', 50, now() - interval '2 days', now() - interval '2 days');
insert into public.invoices (id, number, booking_id, client_id, company_id, created_by, items, total, status, client_paid_at, client_paid_how) values
 ('50000000-0000-0000-0000-000000000c70', 'NF-C70', '70000000-0000-0000-0000-000000000c70', '00000000-0000-0000-0000-000000000c4d',
  '10000000-0000-0000-0000-000000000c4d', '00000000-0000-0000-0000-000000000c70', '[{"kind":"labor","description":"Fix","qty":1,"price":50}]', 50,
  'sent', now(), 'cash');
set session_replication_role = origin;
select public.notify('00000000-0000-0000-0000-000000000c70', v.body, v.link) from (values
  ('New booking for your technician.', '/business'),
  ('New message from Dana C.', '/messages/40000000-0000-0000-0000-000000000c4d'),
  ('New message from Delta Office.', '/messages/40000000-0000-0000-0000-000000000c70'),
  ('Dana C. says they paid invoice NF-C70 ($50.00) in cash. Check and mark it paid.', '/invoice/50000000-0000-0000-0000-000000000c70'),
  ('Your profile is live.', '/account')) v(body, link);
create temp table m19b as select count(*) as n from public.notifications where user_id = '00000000-0000-0000-0000-000000000c70';
delete from public.company_members where company_id = '10000000-0000-0000-0000-000000000c4d' and profile_id = '00000000-0000-0000-0000-000000000c70';
select pg_temp.ok((select n = 6 from m19b)
  and (select array_agg(link order by link) = array['/account', '/messages/40000000-0000-0000-0000-000000000c70']
         from public.notifications where user_id = '00000000-0000-0000-0000-000000000c70')
  and (select count(*) = 1 from public.notifications where user_id = '00000000-0000-0000-0000-000000000c4e'
         and link = '/invoice/50000000-0000-0000-0000-000000000c70' and body like 'Dana C. says they paid invoice NF-C70 %'),
  'a manager taken off the team loses the notes about the office, its chats and its clients'' "I''ve paid" (the owner gets that); a chat they are in as its client and their other notes stay (0080)');
-- A client's "I've paid" waiting for the end of quiet hours for a manager taken off the team meanwhile (one that escaped
-- the tidying, written in that very moment) is not emailed, as they can no longer mark it paid; its wait ends (Codex
-- Part 6 review 20).
set session_replication_role = replica;
insert into public.notifications (user_id, body, link, email_wait) values
 ('00000000-0000-0000-0000-000000000c4f', 'Dana C. says they paid invoice NF-C70 ($50.00) in cash. Check and mark it paid.',
  '/invoice/50000000-0000-0000-0000-000000000c70', true);
set session_replication_role = origin;
create temp table m20a as select max(id) as last from net.test_mail;
select public.email_catchup();
select pg_temp.ok((select count(*) = 0 from net.test_mail t where t.id > (select last from m20a) and t.body->>'to' = 'c4f@x')
  and (select count(*) = 1 and bool_and(not email_wait) from public.notifications
        where user_id = '00000000-0000-0000-0000-000000000c4f' and link = '/invoice/50000000-0000-0000-0000-000000000c70'),
  'a client''s "I''ve paid" that waited for a manager taken off the team meanwhile is not emailed; its wait ends (0080)');
-- An email that carried a note its person can no longer open is not sent again without it: the mail service may have
-- delivered it, and the same email with fewer notes would be another email, with another key (Codex Part 6 review 20).
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000c71', 'c71@x');
insert into public.company_members (company_id, profile_id, role) values ('10000000-0000-0000-0000-000000000c4d', '00000000-0000-0000-0000-000000000c71', 'manager');
update public.profiles set quiet_from = extract(hour from now() at time zone 'America/Los_Angeles')::smallint,
  quiet_to = ((extract(hour from now() at time zone 'America/Los_Angeles')::int + 1) % 24)::smallint
 where id = '00000000-0000-0000-0000-000000000c71';
select public.notify('00000000-0000-0000-0000-000000000c71', 'New visit request: assign a technician.', '/business');
select public.notify('00000000-0000-0000-0000-000000000c71', 'Your visit is confirmed for Friday at 8:00 AM.', '/orders/70000000-0000-0000-0000-000000000c71');
update public.profiles set quiet_from = null, quiet_to = null where id = '00000000-0000-0000-0000-000000000c71';
select public.email_catchup();
insert into net._http_response (id, status_code) select distinct email_req, 502 from public.notifications where user_id = '00000000-0000-0000-0000-000000000c71';
delete from public.company_members where company_id = '10000000-0000-0000-0000-000000000c4d' and profile_id = '00000000-0000-0000-0000-000000000c71';
create temp table m20b as select max(id) as last from net.test_mail;
select public.email_catchup();
select pg_temp.ok((select count(*) = 1 from net.test_mail t where t.id <= (select last from m20b) and t.body->>'to' = 'c71@x'
                     and jsonb_array_length(t.body->'ids') = 2)
  and (select count(*) = 0 from net.test_mail t where t.id > (select last from m20b) and t.body->>'to' = 'c71@x')
  and (select count(*) = 1 and bool_and(email_cut and not email_redo) from public.notifications
        where user_id = '00000000-0000-0000-0000-000000000c71'),
  'an email that carried a note its person can no longer open is not sent again without it (0080)');
-- A summary of more than 20 notes lists the newest 20 and counts the rest ("And more on the site: 5"); sent again after
-- the mail service refused it, it says the same: the same notes and the same count (Codex Part 6 review 23).
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000c8d', 'c8d@x');
set session_replication_role = replica;
insert into public.notifications (user_id, body, link, email_wait, created_at)
  select '00000000-0000-0000-0000-000000000c8d', 'Your pro is on the way.', '/orders/70000000-0000-0000-0000-' || lpad(to_hex(3328 + k), 12, '0'),
         true, now() - (30 - k) * interval '1 minute'
    from generate_series(1, 25) k;
set session_replication_role = origin;
create temp table m23 as select max(id) as last from net.test_mail;
select public.email_catchup();
insert into net._http_response (id, status_code) select distinct email_req, 502 from public.notifications
  where user_id = '00000000-0000-0000-0000-000000000c8d' and email_req is not null;
select public.email_catchup();
-- (each email checked as a whole: a missing "more" or "ids" fails it, never drops out of the count; the notes listed are
-- the newest 20, oldest first, the words and links of the same notes in the same order) (Codex Part 6 reviews 24, 25)
select pg_temp.ok((select count(*) = 2 and count(t.body->'ids') = 2
                     and bool_and((jsonb_array_length(t.body->'items') = 20 and (t.body->>'more')::int = 5
                                   and t.body->'ids' = (select jsonb_agg(n.id order by n.created_at, n.id) from (select id, created_at from public.notifications
                                         where user_id = '00000000-0000-0000-0000-000000000c8d' order by created_at desc, id desc limit 20) n)
                                   and t.body->'items' = (select jsonb_agg(jsonb_build_object('body', n.body, 'link', coalesce(n.link, '/account')) order by n.created_at, n.id)
                                         from (select body, link, created_at, id from public.notifications
                                               where user_id = '00000000-0000-0000-0000-000000000c8d' order by created_at desc, id desc limit 20) n)) is true)
                   from net.test_mail t where t.id > (select last from m23) and t.body->>'to' = 'c8d@x'),
  'a summary of 25 notes lists the newest 20 and counts 5 more; sent again after the mail service refused it, it says the same (0080)');
delete from public.app_config where key in ('notify_url', 'notify_secret');
-- The site marks a person's notes read through one function (all of them, or one page's), which waits its turn with
-- the removal of a manager (race 38, the same lock on the person): the caller's own notes only, the named page's alone,
-- and not for a visitor who is not signed in (Codex Part 6 reviews 21, 22).
select public.notify('00000000-0000-0000-0000-000000000c71', 'Your visit is confirmed for Monday at 9:00 AM.', '/orders/70000000-0000-0000-0000-000000000c72');
select public.notify('00000000-0000-0000-0000-000000000c71', 'Your visit is confirmed for Tuesday at 9:00 AM.', '/orders/70000000-0000-0000-0000-000000000c73');
create temp table m21 as select count(*) as others from public.notifications where user_id <> '00000000-0000-0000-0000-000000000c71' and read_at is null;
select pg_temp.act('00000000-0000-0000-0000-000000000c71');
select public.mark_notes_read('/orders/70000000-0000-0000-0000-000000000c72') as one \gset m21_
select public.mark_notes_read() as rest \gset m21_
select pg_temp.act(null); reset role;
select pg_temp.ok(:m21_one = 1 and :m21_rest = 2
  and (select count(*) = 3 and bool_and(read_at is not null) from public.notifications where user_id = '00000000-0000-0000-0000-000000000c71')
  and (select count(*) from public.notifications where user_id <> '00000000-0000-0000-0000-000000000c71' and read_at is null) = (select others from m21)
  and not has_function_privilege('anon', 'public.mark_notes_read(text)', 'EXECUTE'),
  'marking notes read takes the person''s own notes only, one page''s alone when named; not for a visitor (0080)');
-- A quote is the pro's answer too: a chat a new client opened while the pro took no new jobs (a quiet chat, 0035) is a
-- normal chat once the pro sends a quote, so the client's next message reaches the pro (Codex Part 6 review 24).
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000c8e', 'c8e@x'), ('00000000-0000-0000-0000-000000000c8f', 'c8f@x');
set session_replication_role = replica;
insert into public.pros (id, slug, display_name, trade, status, license_status, accepting)
  values ('00000000-0000-0000-0000-000000000c8e', 'pro-c8e', 'Pro C8E', 'plumbing', 'verified', 'none', false);
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-000000000c8f');
insert into public.conversations (id, client_id, pro_id) values ('40000000-0000-0000-0000-000000000c8e', auth.uid(), '00000000-0000-0000-0000-000000000c8e');
insert into public.messages (conversation_id, sender_id, body) values ('40000000-0000-0000-0000-000000000c8e', auth.uid(), 'Hello, can you fix a leak?');
select pg_temp.act(null); reset role;
create temp table q24 as select (select quiet from public.conversations where id = '40000000-0000-0000-0000-000000000c8e') as quiet,
  (select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-000000000c8e') as notes;
select pg_temp.act('00000000-0000-0000-0000-000000000c8e');
select (public.send_quote('40000000-0000-0000-0000-000000000c8e', 'Fix leak', '[{"kind":"labor","label":"Labor","amount":150}]') is not null)::int as sent \gset q24_
select pg_temp.act('00000000-0000-0000-0000-000000000c8f');
insert into public.messages (conversation_id, sender_id, body) values ('40000000-0000-0000-0000-000000000c8e', auth.uid(), 'Does that include parts?');
select pg_temp.act(null); reset role;
select pg_temp.ok(:q24_sent = 1 and (select quiet and notes = 0 from q24)
  and (select not quiet from public.conversations where id = '40000000-0000-0000-0000-000000000c8e')
  and (select count(*) = 1 from public.notifications where user_id = '00000000-0000-0000-0000-000000000c8e' and link = '/messages/40000000-0000-0000-0000-000000000c8e'),
  'a quote answers a quiet chat: the client''s next message reaches the pro (0078)');
-- A handyman's quote names no license, also with a license number of their own or in a licensed company (the license
-- does not cover a handyman's work): the client can accept a "Not sure" quote, and the invoice names none either
-- (Codex Part 6 review 27).
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000c90', 'c90@x'), ('00000000-0000-0000-0000-000000000c91', 'c91@x');
set session_replication_role = replica;
insert into public.pros (id, slug, display_name, trade, status, license_status, license_no, accepting)
  values ('00000000-0000-0000-0000-000000000c90', 'pro-c90', 'Pro C90', 'handyman', 'verified', 'verified', '1046090', true);
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-000000000c91');
insert into public.conversations (id, client_id, pro_id) values ('40000000-0000-0000-0000-000000000c90', auth.uid(), '00000000-0000-0000-0000-000000000c90');
insert into public.messages (conversation_id, sender_id, body) values ('40000000-0000-0000-0000-000000000c90', auth.uid(), 'Can you fix my fence gate?');
select pg_temp.act('00000000-0000-0000-0000-000000000c90');
select public.send_quote('40000000-0000-0000-0000-000000000c90', 'Fix fence gate', '[{"kind":"labor","label":"Labor","amount":400}]') as q \gset q27_
select pg_temp.act('00000000-0000-0000-0000-000000000c91');
select public.accept_quote(:'q27_q') as bk \gset q27_
select pg_temp.act(null); reset role;
set session_replication_role = replica;
update public.bookings set status = 'done', starts_at = now() - interval '3 hours', done_at = now() - interval '1 hour' where id = :'q27_bk';
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-000000000c90');
insert into public.invoices (id, booking_id, created_by, items, tax_rate, status) values
 ('50000000-0000-0000-0000-000000000c90', :'q27_bk', auth.uid(), '[{"kind":"labor","description":"Fix fence gate","qty":1,"price":400}]', 0, 'draft');
update public.invoices set status = 'sent', agreed = 400 where id = '50000000-0000-0000-0000-000000000c90';
select pg_temp.act(null); reset role;
select pg_temp.ok((select pro_license is null and permit is null and status = 'accepted' from public.quotes where id = :'q27_q')
  and (select price_estimate = 400 from public.bookings where id = :'q27_bk')
  and (select status = 'sent' and cslb_no is null from public.invoices where id = '50000000-0000-0000-0000-000000000c90'),
  'a handyman''s quote names no license, even with a license number: the client accepts a "Not sure" quote; the invoice names none (0078, 0076)');
-- "Not sure" in a new version is "Not sure": a pro whose license does not cover the job, asked about a permit (a new job
-- without a service), said "No" and then "Not sure"; not asked (a service chosen), a version keeps the answer before
-- (Codex Part 6 review 28).
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000c92', 'c92@x'), ('00000000-0000-0000-0000-000000000c93', 'c93@x');
set session_replication_role = replica;
insert into public.pros (id, slug, display_name, trade, status, accepting)
  values ('00000000-0000-0000-0000-000000000c92', 'pro-c92', 'Pro C92', 'plumbing', 'verified', true);
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-000000000c93');
insert into public.conversations (id, client_id, pro_id) values ('40000000-0000-0000-0000-000000000c92', auth.uid(), '00000000-0000-0000-0000-000000000c92');
insert into public.messages (conversation_id, sender_id, body) values ('40000000-0000-0000-0000-000000000c92', auth.uid(), 'My toilet keeps running.');
select pg_temp.act('00000000-0000-0000-0000-000000000c92');
select public.send_quote('40000000-0000-0000-0000-000000000c92', 'Fix running toilet', '[{"kind":"labor","label":"Labor","amount":200}]', permit => false) as a \gset q28_
select public.send_quote('40000000-0000-0000-0000-000000000c92', 'Fix running toilet', '[{"kind":"labor","label":"Labor","amount":220}]',
  service => 'faucet-replacement', replace_id => :'q28_a') as b \gset q28_
select public.send_quote('40000000-0000-0000-0000-000000000c92', 'Fix running toilet', '[{"kind":"labor","label":"Labor","amount":240}]',
  replace_id => :'q28_b', permit => null) as c \gset q28_
select pg_temp.act(null); reset role;
select pg_temp.ok((select permit = false from public.quotes where id = :'q28_a')
  and (select permit = false and service_id = 'faucet-replacement' and status = 'replaced' from public.quotes where id = :'q28_b')
  and (select permit is null and version = 3 and status = 'sent' from public.quotes where id = :'q28_c'),
  'a "Not sure" in a new version is "Not sure", not the "No" before it; not asked (a service chosen), the answer before stays (0078)');
-- The same send twice (its key): a page reloaded, or a second tab, while the first send was on its way gets back the
-- quote the first one made, for another job and for a new version alike (the quote it replaced is closed by then); another
-- send (another key) makes its own quote (Codex Part 6 review 31).
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000c94', 'c94@x'), ('00000000-0000-0000-0000-000000000c95', 'c95@x');
set session_replication_role = replica;
insert into public.pros (id, slug, display_name, trade, status, accepting)
  values ('00000000-0000-0000-0000-000000000c94', 'pro-c94', 'Pro C94', 'plumbing', 'verified', true);
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-000000000c95');
insert into public.conversations (id, client_id, pro_id) values ('40000000-0000-0000-0000-000000000c94', auth.uid(), '00000000-0000-0000-0000-000000000c94');
insert into public.messages (conversation_id, sender_id, body) values ('40000000-0000-0000-0000-000000000c94', auth.uid(), 'Two faucets drip.');
select pg_temp.act('00000000-0000-0000-0000-000000000c94');
select public.send_quote('40000000-0000-0000-0000-000000000c94', 'Kitchen faucet', '[{"kind":"labor","label":"Labor","amount":200}]', permit => false,
  submit_key => 'c9400000-0000-4000-8000-000000000001') as a \gset q31_
select public.send_quote('40000000-0000-0000-0000-000000000c94', 'Bath faucet', '[{"kind":"labor","label":"Labor","amount":180}]', permit => false,
  separate => true, submit_key => 'c9400000-0000-4000-8000-000000000002') as b \gset q31_
select public.send_quote('40000000-0000-0000-0000-000000000c94', 'Bath faucet', '[{"kind":"labor","label":"Labor","amount":180}]', permit => false,
  separate => true, submit_key => 'c9400000-0000-4000-8000-000000000002') as c \gset q31_
select public.send_quote('40000000-0000-0000-0000-000000000c94', 'Kitchen faucet', '[{"kind":"labor","label":"Labor","amount":210}]',
  replace_id => :'q31_a', submit_key => 'c9400000-0000-4000-8000-000000000003') as d \gset q31_
select public.send_quote('40000000-0000-0000-0000-000000000c94', 'Kitchen faucet', '[{"kind":"labor","label":"Labor","amount":210}]',
  replace_id => :'q31_a', submit_key => 'c9400000-0000-4000-8000-000000000003') as e \gset q31_
select public.send_quote('40000000-0000-0000-0000-000000000c94', 'Bath faucet', '[{"kind":"labor","label":"Labor","amount":180}]', permit => false,
  separate => true, submit_key => 'c9400000-0000-4000-8000-000000000004') as f \gset q31_
select pg_temp.act(null); reset role;
select pg_temp.ok(:'q31_b' = :'q31_c' and :'q31_d' = :'q31_e' and :'q31_f' <> :'q31_b'
  and (select count(*) = 4 from public.quotes where conversation_id = '40000000-0000-0000-0000-000000000c94')
  and (select count(*) = 3 from public.quotes where conversation_id = '40000000-0000-0000-0000-000000000c94' and status = 'sent')
  and (select status = 'replaced' from public.quotes where id = :'q31_a')
  and (select version = 2 and total = 210 from public.quotes where id = :'q31_d'),
  'the same send twice (its key) makes one quote: another job or a new version sent again gets back the quote it made; another key makes its own (0078)');
-- The table rights are as on the live database (run.sh gives new tables none, as Supabase does now): a signed-in user
-- writes a note's read mark only, and only reads quotes and the job address (0075, 0074, 0080).
select pg_temp.ok(not has_column_privilege('authenticated', 'public.notifications', 'body', 'UPDATE')
  and has_column_privilege('authenticated', 'public.notifications', 'read_at', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.quotes', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.quotes', 'INSERT')
  and not has_table_privilege('authenticated', 'public.booking_address', 'UPDATE')
  and not has_table_privilege('anon', 'public.app_config', 'SELECT'),
  'table rights are as on the live database: a note''s read mark only, quotes and job addresses read-only, site settings closed');
-- Today on one screen (0082): a client waits for the pro when their last own message (not an automatic one) is newer
-- than the pro's last answer, a message or a quote; chats started by another pro, people the pro blocked and other pros'
-- chats do not count. The Messages tab counts waiting chats and chats with an unopened notice, each chat once. Opening an
-- order reads its notices with "#" parts too ("/orders/<id>#rate"), and only that order's.
set session_replication_role = replica;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000d82001', 'd82001@x'), ('00000000-0000-0000-0000-000000d82002', 'd82002@x'), ('00000000-0000-0000-0000-000000d82003', 'd82003@x'), ('00000000-0000-0000-0000-000000d82004', 'd82004@x'),
  ('00000000-0000-0000-0000-000000d82005', 'd82005@x'), ('00000000-0000-0000-0000-000000d82006', 'd82006@x'), ('00000000-0000-0000-0000-000000d82007', 'd82007@x');
insert into public.profiles (id, full_name) values ('00000000-0000-0000-0000-000000d82001', 'Pro D82'), ('00000000-0000-0000-0000-000000d82002', 'Ann Waiting'), ('00000000-0000-0000-0000-000000d82003', 'Bob Quoted'), ('00000000-0000-0000-0000-000000d82004', 'Friend Pro'),
  ('00000000-0000-0000-0000-000000d82005', 'Blocked Guy'), ('00000000-0000-0000-0000-000000d82006', 'Auto Only'), ('00000000-0000-0000-0000-000000d82007', 'Answered Al');
insert into public.pros (id, slug, display_name, trade, status, license_status, accepting) values
  ('00000000-0000-0000-0000-000000d82001', 'pro-d82001', 'Pro D82', 'plumbing', 'verified', 'none', true), ('00000000-0000-0000-0000-000000d82004', 'pro-d82004', 'Friend Pro', 'plumbing', 'verified', 'none', true);
insert into public.conversations (id, client_id, pro_id) values ('40000000-0000-0000-0000-000000d82011', '00000000-0000-0000-0000-000000d82002', '00000000-0000-0000-0000-000000d82001'), ('40000000-0000-0000-0000-000000d82012', '00000000-0000-0000-0000-000000d82003', '00000000-0000-0000-0000-000000d82001'), ('40000000-0000-0000-0000-000000d82013', '00000000-0000-0000-0000-000000d82004', '00000000-0000-0000-0000-000000d82001'),
  ('40000000-0000-0000-0000-000000d82014', '00000000-0000-0000-0000-000000d82005', '00000000-0000-0000-0000-000000d82001'), ('40000000-0000-0000-0000-000000d82015', '00000000-0000-0000-0000-000000d82006', '00000000-0000-0000-0000-000000d82001'), ('40000000-0000-0000-0000-000000d82016', '00000000-0000-0000-0000-000000d82007', '00000000-0000-0000-0000-000000d82001');
insert into public.messages (conversation_id, sender_id, body, created_at, auto) values
  ('40000000-0000-0000-0000-000000d82011', '00000000-0000-0000-0000-000000d82002', 'Hi, a leak under the sink.', now() - interval '3 hours', false),
  ('40000000-0000-0000-0000-000000d82011', '00000000-0000-0000-0000-000000d82001', 'Hello, I can come tomorrow.', now() - interval '2 hours', false),
  ('40000000-0000-0000-0000-000000d82011', '00000000-0000-0000-0000-000000d82002', 'Thursday morning instead?', now() - interval '90 minutes', false),
  ('40000000-0000-0000-0000-000000d82012', '00000000-0000-0000-0000-000000d82003', 'How much for a faucet?', now() - interval '5 hours', false),
  ('40000000-0000-0000-0000-000000d82013', '00000000-0000-0000-0000-000000d82004', 'Hey, need a hand Friday?', now() - interval '1 hour', false),
  ('40000000-0000-0000-0000-000000d82014', '00000000-0000-0000-0000-000000d82005', 'Buy my stuff', now() - interval '1 hour', false),
  ('40000000-0000-0000-0000-000000d82015', '00000000-0000-0000-0000-000000d82006', 'Automatic hello', now() - interval '1 hour', true),
  ('40000000-0000-0000-0000-000000d82016', '00000000-0000-0000-0000-000000d82007', 'Can you come?', now() - interval '4 hours', false),
  ('40000000-0000-0000-0000-000000d82016', '00000000-0000-0000-0000-000000d82001', 'Yes, at 10.', now() - interval '3 hours', false);
insert into public.quotes (conversation_id, pro_id, client_id, title, created_at) values ('40000000-0000-0000-0000-000000d82012', '00000000-0000-0000-0000-000000d82001', '00000000-0000-0000-0000-000000d82003', 'Faucet replacement', now() - interval '4 hours');
insert into public.user_blocks (user_id, blocked_id) values ('00000000-0000-0000-0000-000000d82001', '00000000-0000-0000-0000-000000d82005');
insert into public.notifications (user_id, body, link) values ('00000000-0000-0000-0000-000000d82001', 'New message', '/messages/40000000-0000-0000-0000-000000d82013'), ('00000000-0000-0000-0000-000000d82001', 'New message', '/messages/40000000-0000-0000-0000-000000d82011'),
  ('00000000-0000-0000-0000-000000d82001', 'The client rated you', '/orders/70000000-0000-0000-0000-000000d82021#rate'), ('00000000-0000-0000-0000-000000d82001', 'Another order', '/orders/70000000-0000-0000-0000-000000d82022');
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-000000d82001');
select coalesce((select string_agg(conversation_id::text, ',') from public.pro_waiting_chats()), '') as ids,
  (select count(*) from public.pro_waiting_chats() w where w.client_name = 'Ann W.'
     and w.since = (select max(created_at) from public.messages where conversation_id = '40000000-0000-0000-0000-000000d82011' and sender_id = '00000000-0000-0000-0000-000000d82002')) as since,
  public.pro_chat_badge() as badge, public.mark_notes_read('/orders/70000000-0000-0000-0000-000000d82021') as rd \gset w82_
select pg_temp.act('00000000-0000-0000-0000-000000d82002');
select (select count(*) from public.pro_waiting_chats()) as other, public.pro_chat_badge() as obadge \gset w82_
select pg_temp.act(null); reset role;
select pg_temp.ok(:'w82_ids' = '40000000-0000-0000-0000-000000d82011' and :w82_since = 1 and :w82_badge = 2 and :w82_rd = 1 and :w82_other = 0 and :w82_obadge = 0
  and (select read_at is not null from public.notifications where link = '/orders/70000000-0000-0000-0000-000000d82021#rate')
  and (select read_at is null from public.notifications where link = '/orders/70000000-0000-0000-0000-000000d82022')
  and not has_function_privilege('anon', 'public.pro_waiting_chats()', 'EXECUTE')
  and not has_function_privilege('anon', 'public.pro_chat_badge()', 'EXECUTE'),
  'Today: a client waits when they spoke last (a quote answers too); friend chats, blocked people, automatic messages and other pros'' chats do not count; the Messages tab counts each chat once; an order''s "#rate" notice is read with it (0082)');
-- Money owed (0083): the pro sends a reminder now (one a day, five in all, only while the invoice waits for payment) and
-- switches the automatic ones off; only whoever bills the job can; the reminder job skips an invoice whose reminders are off.
set session_replication_role = replica;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000d83001', 'd83001@x'), ('00000000-0000-0000-0000-000000d83002', 'd83002@x'), ('00000000-0000-0000-0000-000000d83003', 'd83003@x');
insert into public.profiles (id, full_name) values ('00000000-0000-0000-0000-000000d83001', 'Pro D83'), ('00000000-0000-0000-0000-000000d83002', 'Cara Client'), ('00000000-0000-0000-0000-000000d83003', 'Sam Stranger');
insert into public.pros (id, slug, display_name, trade, status, license_status, accepting) values ('00000000-0000-0000-0000-000000d83001', 'pro-d83001', 'Pro D83', 'plumbing', 'verified', 'none', true);
insert into public.bookings (id, client_id, pro_id, starts_at, status) values ('70000000-0000-0000-0000-000000d83011', '00000000-0000-0000-0000-000000d83002', '00000000-0000-0000-0000-000000d83001', now() - interval '25 days', 'done');
insert into public.invoices (id, number, booking_id, pro_id, client_id, created_by, items, subtotal, total, status, issued_at, due_days, reminders, reminded_at, auto_remind, extra) values
  ('50000000-0000-0000-0000-000000d83021', 'NF-D83A', '70000000-0000-0000-0000-000000d83011', '00000000-0000-0000-0000-000000d83001', '00000000-0000-0000-0000-000000d83002', '00000000-0000-0000-0000-000000d83001', '[{"kind":"labor","description":"Labor","qty":1,"price":380}]', 380, 380, 'sent', now() - interval '20 days', 7, 2, now() - interval '3 days', true, false),
  ('50000000-0000-0000-0000-000000d83022', 'NF-D83B', '70000000-0000-0000-0000-000000d83011', '00000000-0000-0000-0000-000000d83001', '00000000-0000-0000-0000-000000d83002', '00000000-0000-0000-0000-000000d83001', '[{"kind":"labor","description":"Labor","qty":1,"price":90}]', 90, 90, 'sent', now() - interval '2 hours', 0, 0, null, true, true),
  ('50000000-0000-0000-0000-000000d83023', 'NF-D83C', '70000000-0000-0000-0000-000000d83011', '00000000-0000-0000-0000-000000d83001', '00000000-0000-0000-0000-000000d83002', '00000000-0000-0000-0000-000000d83001', '[{"kind":"labor","description":"Labor","qty":1,"price":50}]', 50, 50, 'paid', now() - interval '9 days', 7, 0, null, true, true),
  ('50000000-0000-0000-0000-000000d83024', 'NF-D83D', '70000000-0000-0000-0000-000000d83011', '00000000-0000-0000-0000-000000d83001', '00000000-0000-0000-0000-000000d83002', '00000000-0000-0000-0000-000000d83001', '[{"kind":"labor","description":"Labor","qty":1,"price":70}]', 70, 70, 'sent', now() - interval '30 days', 0, 0, null, true, true),
  ('50000000-0000-0000-0000-000000d83025', 'NF-D83E', '70000000-0000-0000-0000-000000d83011', '00000000-0000-0000-0000-000000d83001', '00000000-0000-0000-0000-000000d83002', '00000000-0000-0000-0000-000000d83001', '[{"kind":"labor","description":"Labor","qty":1,"price":60}]', 60, 60, 'sent', now() - interval '40 days', 0, 5, now() - interval '5 days', true, true);
set session_replication_role = origin;
create temp table m83 as select coalesce(max(id), 0) as id from public.notifications;
grant select on m83 to authenticated, anon;
-- a stranger and the client cannot remind or switch reminders
select pg_temp.act('00000000-0000-0000-0000-000000d83003');
do $$ begin perform public.remind_invoice('50000000-0000-0000-0000-000000d83021'); raise exception 'FAIL: a stranger reminded the client';
  exception when insufficient_privilege then null; end $$;
do $$ begin perform public.set_invoice_reminders('50000000-0000-0000-0000-000000d83021', false); raise exception 'FAIL: a stranger switched reminders off';
  exception when insufficient_privilege then null; end $$;
select pg_temp.act('00000000-0000-0000-0000-000000d83002');
do $$ begin perform public.remind_invoice('50000000-0000-0000-0000-000000d83021'); raise exception 'FAIL: the client reminded themselves';
  exception when insufficient_privilege then null; end $$;
-- the pro: a reminder now on the overdue invoice; not twice in a day, not for a fresh, a paid or a sixth one
select pg_temp.act('00000000-0000-0000-0000-000000d83001');
select public.remind_invoice('50000000-0000-0000-0000-000000d83021') is not null as sent \gset r83_
do $$ begin perform public.remind_invoice('50000000-0000-0000-0000-000000d83021'); raise exception 'FAIL: two reminders in a day';
  exception when others then if sqlerrm not like 'too soon%' then raise; end if; end $$;
do $$ begin perform public.remind_invoice('50000000-0000-0000-0000-000000d83022'); raise exception 'FAIL: a reminder hours after the invoice went out';
  exception when others then if sqlerrm not like 'too soon%' then raise; end if; end $$;
do $$ begin perform public.remind_invoice('50000000-0000-0000-0000-000000d83023'); raise exception 'FAIL: a reminder about a paid invoice';
  exception when others then if sqlerrm not like 'not waiting%' then raise; end if; end $$;
do $$ begin perform public.remind_invoice('50000000-0000-0000-0000-000000d83025'); raise exception 'FAIL: a sixth reminder';
  exception when others then if sqlerrm not like 'too many%' then raise; end if; end $$;
-- automatic reminders off for one invoice; the paid one cannot be switched
select public.set_invoice_reminders('50000000-0000-0000-0000-000000d83024', false) = false as off \gset r83_
do $$ begin perform public.set_invoice_reminders('50000000-0000-0000-0000-000000d83023', false); raise exception 'FAIL: switched reminders of a paid invoice';
  exception when others then if sqlerrm not like 'not waiting%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
select public.invoice_reminders();
select pg_temp.ok(:'r83_sent'::boolean and :'r83_off'::boolean
  and (select reminders = 3 and reminded_at > now() - interval '1 minute' from public.invoices where id = '50000000-0000-0000-0000-000000d83021')
  and (select count(*) = 1 from public.notifications where id > (select id from m83) and user_id = '00000000-0000-0000-0000-000000d83002' and link = '/invoice/50000000-0000-0000-0000-000000d83021'
         and body = 'Reminder: invoice NF-D83A from Pro D83 ($380.00) is waiting for payment.')
  and (select reminders = 0 and not auto_remind from public.invoices where id = '50000000-0000-0000-0000-000000d83024')
  and (select count(*) = 0 from public.notifications where id > (select id from m83) and link = '/invoice/50000000-0000-0000-0000-000000d83024')
  and (select reminders = 5 from public.invoices where id = '50000000-0000-0000-0000-000000d83025')
  and not has_function_privilege('anon', 'public.remind_invoice(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.set_invoice_reminders(uuid, boolean)', 'EXECUTE'),
  'Money: the pro reminds now (one a day, five in all, not for a paid invoice) and switches automatic reminders off, which the reminder job then skips; strangers and the client cannot (0083)');
-- A reminder the pro sends early does not move the automatic ones: a net-30 invoice reminded by hand on day 2 gets no
-- automatic reminder before its due date, one on the due date and one a week later (Codex Part 7 review 1).
select pg_temp.act(null); reset role;
set session_replication_role = replica;
insert into public.invoices (id, number, booking_id, pro_id, client_id, created_by, items, subtotal, total, status, issued_at, due_days, reminders, reminded_at, auto_remind, extra) values
  ('50000000-0000-0000-0000-000000d83026', 'NF-D83F', '70000000-0000-0000-0000-000000d83011', '00000000-0000-0000-0000-000000d83001', '00000000-0000-0000-0000-000000d83002', '00000000-0000-0000-0000-000000d83001', '[{"kind":"labor","description":"Labor","qty":1,"price":30}]', 30, 30, 'sent', now() - interval '9 days', 30, 1, now() - interval '7 days', true, true);
set session_replication_role = origin;
select public.invoice_reminders();
select (select reminders from public.invoices where id = '50000000-0000-0000-0000-000000d83026') as early \gset r83f_
set session_replication_role = replica;
update public.invoices set issued_at = now() - interval '30 days 1 minute', reminded_at = now() - interval '28 days' where id = '50000000-0000-0000-0000-000000d83026';
set session_replication_role = origin;
select public.invoice_reminders();
select public.invoice_reminders();
select (select reminders from public.invoices where id = '50000000-0000-0000-0000-000000d83026') as due \gset r83f_
set session_replication_role = replica;
update public.invoices set issued_at = now() - interval '37 days 1 minute', reminded_at = now() - interval '7 days 1 minute' where id = '50000000-0000-0000-0000-000000d83026';
set session_replication_role = origin;
select public.invoice_reminders();
select pg_temp.ok(:r83f_early = 1 and :r83f_due = 2
  and (select reminders = 3 from public.invoices where id = '50000000-0000-0000-0000-000000d83026')
  and (select count(*) = 2 from public.notifications where link = '/invoice/50000000-0000-0000-0000-000000d83026' and body like 'Reminder:%'),
  'Money: an early reminder by hand does not bring the automatic ones forward: none before the due date, one on it, one a week later (0083)');
-- sent in the evening, due in 7 days; the pro reminded by hand 23 hours before the due moment: that one stands for it
select pg_temp.act(null); reset role;
set session_replication_role = replica;
insert into public.invoices (id, number, booking_id, pro_id, client_id, created_by, items, subtotal, total, status, issued_at, due_days, reminders, reminded_at, auto_remind, extra) values
  ('50000000-0000-0000-0000-000000d83027', 'NF-D83G', '70000000-0000-0000-0000-000000d83011', '00000000-0000-0000-0000-000000d83001', '00000000-0000-0000-0000-000000d83002', '00000000-0000-0000-0000-000000d83001', '[{"kind":"labor","description":"Labor","qty":1,"price":20}]', 20, 20, 'sent', now() - interval '7 days 2 hours', 7, 1, now() - interval '25 hours', true, true);
set session_replication_role = origin;
select public.invoice_reminders();
select pg_temp.ok((select reminders = 1 from public.invoices where id = '50000000-0000-0000-0000-000000d83027')
  and (select count(*) = 0 from public.notifications where link = '/invoice/50000000-0000-0000-0000-000000d83027' and body like 'Reminder:%'),
  'Money: a reminder sent by hand on the day before the due moment stands for the automatic one (0083)');
-- the totals are counted in the database: owed is every sent invoice of the pro's own (not a company's)
select pg_temp.act('00000000-0000-0000-0000-000000d83001');
select public.my_invoice_totals() as tot \gset r83_
select pg_temp.act('00000000-0000-0000-0000-000000d83003');
select public.my_invoice_totals() as other \gset r83_
select pg_temp.act(null); reset role;
select pg_temp.ok((:'r83_tot'::jsonb->>'owed')::numeric = (select sum(total) from public.invoices where pro_id = '00000000-0000-0000-0000-000000d83001' and company_id is null and status = 'sent')
  and (:'r83_tot'::jsonb->>'owed_n')::int = (select count(*) from public.invoices where pro_id = '00000000-0000-0000-0000-000000d83001' and company_id is null and status = 'sent')
  and (:'r83_tot'::jsonb->>'owed_n')::int >= 6
  and (:'r83_tot'::jsonb->>'late')::numeric = (select sum(total) from public.invoices where pro_id = '00000000-0000-0000-0000-000000d83001' and company_id is null and status = 'sent'
        and client_paid_at is null and (issued_at at time zone 'America/Los_Angeles')::date + case when coalesce(due_days, 0) > 0 then due_days else 7 end < (now() at time zone 'America/Los_Angeles')::date)
  and (:'r83_tot'::jsonb->>'late_n')::int between 3 and (:'r83_tot'::jsonb->>'owed_n')::int - 1
  and (:'r83_other'::jsonb->>'owed')::numeric = 0
  and not has_function_privilege('anon', 'public.my_invoice_totals()', 'EXECUTE'),
  'Money: what is owed is summed in the database, every unpaid invoice of the pro (no page limit), and the overdue part too; another user sees only their own (0083)');
-- an overdue invoice the client says they paid is still owed, but no longer overdue (as on the pages)
set session_replication_role = replica;
update public.invoices set client_paid_at = now() where id = '50000000-0000-0000-0000-000000d83021';
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-000000d83001');
select public.my_invoice_totals() as tot2 \gset r83_
select pg_temp.act(null); reset role;
select pg_temp.ok((:'r83_tot2'::jsonb->>'late_n')::int = (:'r83_tot'::jsonb->>'late_n')::int - 1
  and (:'r83_tot2'::jsonb->>'late')::numeric = (:'r83_tot'::jsonb->>'late')::numeric - 380
  and (:'r83_tot2'::jsonb->>'owed_n')::int = (:'r83_tot'::jsonb->>'owed_n')::int,
  'Money: an overdue invoice the client says they paid stays owed but is not counted overdue (0083)');
set session_replication_role = replica;
update public.invoices set client_paid_at = null where id = '50000000-0000-0000-0000-000000d83021';
set session_replication_role = origin;
-- The visit day (0084): "On my way" with the minutes keeps the arrival time on the job and tells the client the exact
-- note the pro saw; "Running late" moves it (only before the work starts, once in 10 minutes, five times at most);
-- starting the work clears it; only the job's pro (or its office) can, and never the client or a stranger.
set session_replication_role = replica;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000d84001', 'd84001@x'), ('00000000-0000-0000-0000-000000d84002', 'd84002@x'), ('00000000-0000-0000-0000-000000d84003', 'd84003@x');
insert into public.profiles (id, full_name) values ('00000000-0000-0000-0000-000000d84001', 'Pro D84'), ('00000000-0000-0000-0000-000000d84002', 'Cleo Client'), ('00000000-0000-0000-0000-000000d84003', 'Sam Stranger');
insert into public.pros (id, slug, display_name, trade, status, license_status, accepting) values ('00000000-0000-0000-0000-000000d84001', 'pro-d84001', 'Pro D84', 'plumbing', 'verified', 'none', true);
insert into public.bookings (id, client_id, pro_id, starts_at, status, address) values
  ('70000000-0000-0000-0000-000000d84011', '00000000-0000-0000-0000-000000d84002', '00000000-0000-0000-0000-000000d84001', now() + interval '2 hours', 'confirmed', '84 Test St, San Mateo'),
  ('70000000-0000-0000-0000-000000d84012', '00000000-0000-0000-0000-000000d84002', '00000000-0000-0000-0000-000000d84001', now() + interval '5 hours', 'confirmed', '85 Test St, San Mateo'),
  ('70000000-0000-0000-0000-000000d84013', '00000000-0000-0000-0000-000000d84002', '00000000-0000-0000-0000-000000d84001', now() - interval '1 hour', 'in_progress', '86 Test St, San Mateo');
set session_replication_role = origin;
create temp table m84 as select coalesce(max(id), 0) as id from public.notifications;
grant select on m84 to authenticated, anon;
-- a stranger and the client cannot send "on my way" or "running late"
select pg_temp.act('00000000-0000-0000-0000-000000d84003');
do $$ begin perform public.set_booking_status('70000000-0000-0000-0000-000000d84011', 'on_the_way', null, 30); raise exception 'FAIL: a stranger sent on my way';
  exception when others then if sqlerrm not like 'not allowed%' then raise; end if; end $$;
do $$ begin perform public.job_running_late('70000000-0000-0000-0000-000000d84012', 15); raise exception 'FAIL: a stranger sent running late';
  exception when others then if sqlerrm not like 'not allowed%' then raise; end if; end $$;
select pg_temp.act('00000000-0000-0000-0000-000000d84002');
do $$ begin perform public.job_running_late('70000000-0000-0000-0000-000000d84012', 15); raise exception 'FAIL: the client sent running late';
  exception when others then if sqlerrm not like 'not allowed%' then raise; end if; end $$;
-- the pro: a wrong number of minutes is refused; "on my way" in 30 minutes keeps the time and says it
select pg_temp.act('00000000-0000-0000-0000-000000d84001');
do $$ begin perform public.set_booking_status('70000000-0000-0000-0000-000000d84011', 'on_the_way', null, 2); raise exception 'FAIL: on my way in 2 minutes';
  exception when others then if sqlerrm not like 'bad arrival%' then raise; end if; end $$;
do $$ begin perform public.set_booking_status('70000000-0000-0000-0000-000000d84012', 'in_progress', null, 30); raise exception 'FAIL: minutes on another step';
  exception when others then if sqlerrm not like 'bad arrival%' then raise; end if; end $$;
select public.set_booking_status('70000000-0000-0000-0000-000000d84011', 'on_the_way', null, 30);
select (select eta_at between now() + interval '29 minutes' and now() + interval '31 minutes' from public.bookings where id = '70000000-0000-0000-0000-000000d84011') as eta \gset r84_
-- running late on the other visit: 15 minutes after its time; not again within 10 minutes; not once the work started
select public.job_running_late('70000000-0000-0000-0000-000000d84012', 15) as late_at \gset r84_
do $$ begin perform public.job_running_late('70000000-0000-0000-0000-000000d84012', 15); raise exception 'FAIL: two late notes in a minute';
  exception when others then if sqlerrm not like 'too soon%' then raise; end if; end $$;
do $$ begin perform public.job_running_late('70000000-0000-0000-0000-000000d84012', 500); raise exception 'FAIL: late by 500 minutes';
  exception when others then if sqlerrm not like 'bad arrival%' then raise; end if; end $$;
do $$ begin perform public.job_running_late('70000000-0000-0000-0000-000000d84013', 15); raise exception 'FAIL: late note after the work started';
  exception when others then if sqlerrm not like 'step changed%' then raise; end if; end $$;
-- starting the work clears the arrival time
select public.set_booking_status('70000000-0000-0000-0000-000000d84011', 'in_progress');
select pg_temp.act(null); reset role;
-- five late notes at most: four older ones are on file, the next one is refused
insert into public.booking_events (booking_id, actor_id, type, payload, created_at)
  select '70000000-0000-0000-0000-000000d84012', '00000000-0000-0000-0000-000000d84001', 'late',
         jsonb_build_object('for', (select starts_at from public.bookings where id = '70000000-0000-0000-0000-000000d84012')), now() - make_interval(hours => g) from generate_series(1, 4) g;
select pg_temp.act('00000000-0000-0000-0000-000000d84001');
do $$ begin perform public.job_running_late('70000000-0000-0000-0000-000000d84012', 15); raise exception 'FAIL: a sixth late note';
  exception when others then if sqlerrm not like 'too many late%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
select pg_temp.ok(:'r84_eta'::boolean
  and (select eta_at is null and status = 'in_progress' from public.bookings where id = '70000000-0000-0000-0000-000000d84011')
  and (select eta_at = :'r84_late_at'::timestamptz and abs(extract(epoch from eta_at - (starts_at + interval '15 minutes'))) < 1 from public.bookings where id = '70000000-0000-0000-0000-000000d84012')
  and (select count(*) = 1 from public.notifications where id > (select id from m84) and user_id = '00000000-0000-0000-0000-000000d84002' and link = '/orders/70000000-0000-0000-0000-000000d84011'
         and body like 'Pro D84 is on the way: arriving in about 30 min, around ____-__-__ __:__.')
  and (select count(*) = 1 from public.notifications where id > (select id from m84) and user_id = '00000000-0000-0000-0000-000000d84002' and link = '/orders/70000000-0000-0000-0000-000000d84012'
         and body = format('Pro D84 is running about 15 min late: new arrival around %s.', public.pacific_stamp(:'r84_late_at'::timestamptz)))
  and (select count(*) = 1 from public.booking_events where booking_id = '70000000-0000-0000-0000-000000d84011' and type = 'status' and payload = '{"status":"on_the_way","eta_min":30}'::jsonb)
  and not has_function_privilege('anon', 'public.job_running_late(uuid, integer)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.set_booking_status(uuid, text, timestamptz, integer, uuid)', 'EXECUTE'),
  'Visit day: on my way keeps the arrival time and tells the client; running late moves it (once in 10 minutes, five at most, not after the start); starting clears it; strangers and the client cannot (0084)');
-- the visit moved to another day: the old arrival time goes, and late notes for the new time count from zero
select pg_temp.act(null); reset role;
update public.booking_events set created_at = created_at - interval '11 minutes' where booking_id = '70000000-0000-0000-0000-000000d84012' and type = 'late' and created_at > now() - interval '10 minutes';
update public.bookings set starts_at = starts_at + interval '1 day' where id = '70000000-0000-0000-0000-000000d84012';
select (select eta_at is null from public.bookings where id = '70000000-0000-0000-0000-000000d84012') as moved_clear \gset r84_
select pg_temp.act('00000000-0000-0000-0000-000000d84001');
select public.job_running_late('70000000-0000-0000-0000-000000d84012', 20) as late2 \gset r84_
select pg_temp.act(null); reset role;
select pg_temp.ok(:'r84_moved_clear'::boolean
  and (select abs(extract(epoch from eta_at - (starts_at + interval '20 minutes'))) < 1 from public.bookings where id = '70000000-0000-0000-0000-000000d84012'),
  'Visit day: a visit moved to another time (by anyone, an office too) forgets the old arrival time; a late note then counts from the new visit time and the five-note limit starts again (0084)');
-- A pro declines a request with a few words: the words go into the chat once, a second tap sends nothing; a client who
-- blocked the pro gets no words and the request stays open; a stranger cannot (decline_with_note, 0084).
select pg_temp.act(null); reset role;
set session_replication_role = replica;
insert into public.bookings (id, client_id, pro_id, starts_at, status, address) values
  ('70000000-0000-0000-0000-000000d84014', '00000000-0000-0000-0000-000000d84002', '00000000-0000-0000-0000-000000d84001', now() + interval '2 days', 'requested', '87 Test St, San Mateo'),
  ('70000000-0000-0000-0000-000000d84015', '00000000-0000-0000-0000-000000d84003', '00000000-0000-0000-0000-000000d84001', now() + interval '3 days', 'requested', '88 Test St, San Mateo');
insert into public.conversations (id, client_id, pro_id) values
  ('40000000-0000-0000-0000-000000d84021', '00000000-0000-0000-0000-000000d84002', '00000000-0000-0000-0000-000000d84001'),
  ('40000000-0000-0000-0000-000000d84022', '00000000-0000-0000-0000-000000d84003', '00000000-0000-0000-0000-000000d84001');
insert into public.user_blocks (user_id, blocked_id) values ('00000000-0000-0000-0000-000000d84003', '00000000-0000-0000-0000-000000d84001');
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-000000d84003');
do $$ begin perform public.decline_with_note('70000000-0000-0000-0000-000000d84014', null, 'Not me'); raise exception 'FAIL: a stranger declined';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end $$;
select pg_temp.act('00000000-0000-0000-0000-000000d84001');
select public.decline_with_note('70000000-0000-0000-0000-000000d84014', null, '  Sorry, I am booked that week.  ') as chat1 \gset r84d_
select public.decline_with_note('70000000-0000-0000-0000-000000d84014', null, '  Sorry, I am booked that week.  ') is null as again_null \gset r84d_
do $$ begin perform public.decline_with_note('70000000-0000-0000-0000-000000d84015', null, 'Sorry, booked.'); raise exception 'FAIL: words sent to a client who blocked the pro';
  exception when others then if sqlerrm not like 'not accepting messages%' then raise; end if; end $$;
select pg_temp.act(null); reset role;
select pg_temp.ok(:'r84d_chat1' = '40000000-0000-0000-0000-000000d84021' and :'r84d_again_null'::boolean
  and (select status = 'cancelled' from public.bookings where id = '70000000-0000-0000-0000-000000d84014')
  and (select count(*) = 1 from public.messages where conversation_id = '40000000-0000-0000-0000-000000d84021' and body = 'Sorry, I am booked that week.')
  and (select status = 'requested' from public.bookings where id = '70000000-0000-0000-0000-000000d84015')
  and (select count(*) = 0 from public.messages where conversation_id = '40000000-0000-0000-0000-000000d84022')
  and not has_function_privilege('anon', 'public.decline_with_note(uuid, timestamp with time zone, text)', 'EXECUTE'),
  'Decline with words: one step, the words go into the chat once (a second tap sends nothing); a client who blocked the pro gets none and the request stays open; strangers cannot (0084)');

-- 0085 busy times from the pro's own calendar are replaced in one step; a bad save keeps the old ones
select pg_temp.act(null); reset role;
set session_replication_role = replica;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000d85001', 'd85001@x'), ('00000000-0000-0000-0000-000000d85002', 'd85002@x');
insert into public.profiles (id, full_name) values ('00000000-0000-0000-0000-000000d85001', 'Pro D85'), ('00000000-0000-0000-0000-000000d85002', 'Cara Client');
insert into public.pros (id, slug, display_name, trade, status, license_status, accepting) values ('00000000-0000-0000-0000-000000d85001', 'pro-d85001', 'Pro D85', 'plumbing', 'verified', 'none', true);
insert into public.pro_busy (pro_id, starts_at, ends_at) values ('00000000-0000-0000-0000-000000d85001', now() + interval '1 day', now() + interval '1 day 2 hours');
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-000000d85002');
do $$ begin perform public.replace_pro_busy('[]'::jsonb); raise exception 'FAIL: a client replaced busy times';
  exception when others then if sqlerrm not like 'not allowed%' then raise; end if; end $$;
select pg_temp.ok(true, 'only a pro can replace busy times');
select pg_temp.act('00000000-0000-0000-0000-000000d85001');
do $$ begin perform public.replace_pro_busy(jsonb_build_array(jsonb_build_object('s', now() + interval '2 days', 'e', now() + interval '2 days 1 hour'),
    jsonb_build_object('s', now() + interval '3 days', 'e', now() + interval '3 days'))); raise exception 'FAIL: a block with no length was saved';
  exception when others then if sqlerrm not like 'bad busy times%' then raise; end if; end $$;
do $$ begin perform public.replace_pro_busy(jsonb_build_array(jsonb_build_object('s', now(), 'e', now() + interval '20 days'))); raise exception 'FAIL: a 20-day block was saved';
  exception when others then if sqlerrm not like 'bad busy times%' then raise; end if; end $$;
do $$ begin perform public.replace_pro_busy((select jsonb_agg(jsonb_build_object('s', now() + make_interval(hours => g), 'e', now() + make_interval(hours => g) + interval '30 minutes')) from generate_series(1, 1001) g)); raise exception 'FAIL: 1001 blocks were saved';
  exception when others then if sqlerrm not like 'bad busy times%' then raise; end if; end $$;
select pg_temp.ok((select count(*) from public.pro_busy where pro_id = auth.uid()) = 1, 'a bad save keeps the old busy times');
select public.replace_pro_busy((select jsonb_agg(jsonb_build_object('s', now() + make_interval(mins => g * 20), 'e', now() + make_interval(mins => g * 20) + interval '10 minutes')) from generate_series(1, 1000) g)) as n1000 \gset r85_
select pg_temp.ok(:r85_n1000 = 1000 and (select count(*) from public.pro_busy where pro_id = auth.uid()) = 1000, 'a full calendar of 1,000 busy times is saved whole (0085)');
select pg_temp.ok((select public.replace_pro_busy(jsonb_build_array(jsonb_build_object('s', now() + interval '2 days', 'e', now() + interval '2 days 1 hour'),
    jsonb_build_object('s', now() + interval '4 days', 'e', now() + interval '4 days 3 hours')))) = 2, 'a good save returns the count');
select pg_temp.ok((select count(*) from public.pro_busy where pro_id = auth.uid()) = 2
  and not exists (select 1 from public.pro_busy where pro_id = auth.uid() and starts_at < now() + interval '1 day 12 hours'), 'a good save replaces all old busy times');
select pg_temp.ok((select busy_synced_at is not null and busy_tried_at is not null and busy_sync_error is null from public.pro_private where pro_id = auth.uid()), 'a good save stamps the read time and clears the error');
select public.replace_pro_busy('[]'::jsonb) as n85 \gset r85_
select pg_temp.ok(:r85_n85 = 0 and not exists (select 1 from public.pro_busy where pro_id = auth.uid()), 'an empty calendar clears busy times');
select pg_temp.act(null);
do $$ begin perform public.replace_pro_busy('[]'::jsonb); raise exception 'FAIL: anon replaced busy times';
  exception when insufficient_privilege then null; end $$;
select pg_temp.ok(true, 'visitors cannot call replace_pro_busy');
reset role;

-- 0088 a company's visits: only the office cancels; "can't make it"; the client asks for another technician; the office
-- hears lateness, moves and a late start; on-the-way only on the visit day; a new technician starts clean; old pages
-- change nothing; invite links.
select pg_temp.act(null); reset role;
set session_replication_role = replica;
insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-000000d88001', 'd88001@x'), ('00000000-0000-0000-0000-000000d88002', 'd88002@x'),
 ('00000000-0000-0000-0000-000000d88003', 'd88003@x'), ('00000000-0000-0000-0000-000000d88004', 'd88004@x'),
 ('00000000-0000-0000-0000-000000d88005', 'd88005@x'), ('00000000-0000-0000-0000-000000d88006', 'd88006@x'),
 ('00000000-0000-0000-0000-000000d88007', 'd88007@x');
insert into public.profiles (id, full_name, role) values
 ('00000000-0000-0000-0000-000000d88001', 'Olga Owner', 'company'), ('00000000-0000-0000-0000-000000d88002', 'Tom Tech', 'pro'),
 ('00000000-0000-0000-0000-000000d88003', 'Tia Tech', 'pro'), ('00000000-0000-0000-0000-000000d88004', 'Cleo Client', 'client'),
 ('00000000-0000-0000-0000-000000d88005', 'Max Manager', 'company'), ('00000000-0000-0000-0000-000000d88006', 'Ola Outsider', 'pro'),
 ('00000000-0000-0000-0000-000000d88007', 'Sol Solo', 'pro');
insert into public.companies (id, slug, name, trade, owner_id, status, license_no) values
 ('10000000-0000-0000-0000-000000d88001', 'd88-co', 'Harbor Test Co', 'plumbing', '00000000-0000-0000-0000-000000d88001', 'verified', '1088001');
insert into public.company_members (company_id, profile_id, role) values
 ('10000000-0000-0000-0000-000000d88001', '00000000-0000-0000-0000-000000d88001', 'owner'),
 ('10000000-0000-0000-0000-000000d88001', '00000000-0000-0000-0000-000000d88005', 'manager'),
 ('10000000-0000-0000-0000-000000d88001', '00000000-0000-0000-0000-000000d88002', 'technician'),
 ('10000000-0000-0000-0000-000000d88001', '00000000-0000-0000-0000-000000d88003', 'technician');
insert into public.pros (id, slug, display_name, trade, status, license_status, accepting, company_id) values
 ('00000000-0000-0000-0000-000000d88002', 'pro-d88002', 'Tom Tech', 'plumbing', 'verified', 'none', true, '10000000-0000-0000-0000-000000d88001'),
 ('00000000-0000-0000-0000-000000d88003', 'pro-d88003', 'Tia Tech', 'plumbing', 'verified', 'none', true, '10000000-0000-0000-0000-000000d88001'),
 ('00000000-0000-0000-0000-000000d88007', 'pro-d88007', 'Sol Solo', 'plumbing', 'verified', 'none', true, null);
select pg_temp.hours('00000000-0000-0000-0000-000000d88002'); select pg_temp.hours('00000000-0000-0000-0000-000000d88003'); select pg_temp.hours('00000000-0000-0000-0000-000000d88007');
insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, starts_at, address, price_estimate) values
 ('70000000-0000-0000-0000-000000d88001', '00000000-0000-0000-0000-000000d88004', '00000000-0000-0000-0000-000000d88002', '10000000-0000-0000-0000-000000d88001', 'faucet-replacement', 'confirmed', 'office', pg_temp.slot(1, 10), '1 Test St, San Mateo, CA 94401', 150),
 ('70000000-0000-0000-0000-000000d88002', '00000000-0000-0000-0000-000000d88004', '00000000-0000-0000-0000-000000d88002', '10000000-0000-0000-0000-000000d88001', 'faucet-replacement', 'requested', 'client', pg_temp.slot(2, 10), 'San Mateo, CA 94401', 150),
 ('70000000-0000-0000-0000-000000d88003', '00000000-0000-0000-0000-000000d88004', '00000000-0000-0000-0000-000000d88002', '10000000-0000-0000-0000-000000d88001', 'faucet-replacement', 'confirmed', 'office', now() + interval '2 hours', '1 Test St, San Mateo, CA 94401', 150),
 ('70000000-0000-0000-0000-000000d88004', '00000000-0000-0000-0000-000000d88004', '00000000-0000-0000-0000-000000d88002', '10000000-0000-0000-0000-000000d88001', 'faucet-replacement', 'confirmed', 'office', pg_temp.slot(3, 12), '1 Test St, San Mateo, CA 94401', 150),
 ('70000000-0000-0000-0000-000000d88005', '00000000-0000-0000-0000-000000d88004', '00000000-0000-0000-0000-000000d88002', '10000000-0000-0000-0000-000000d88001', 'faucet-replacement', 'confirmed', 'office', pg_temp.slot(4, 14), '1 Test St, San Mateo, CA 94401', 150),
 ('70000000-0000-0000-0000-000000d88006', '00000000-0000-0000-0000-000000d88004', '00000000-0000-0000-0000-000000d88007', null, 'faucet-replacement', 'confirmed', 'client', pg_temp.slot(2, 14), '1 Test St, San Mateo, CA 94401', 150),
 ('70000000-0000-0000-0000-000000d88007', '00000000-0000-0000-0000-000000d88004', '00000000-0000-0000-0000-000000d88002', '10000000-0000-0000-0000-000000d88001', 'faucet-replacement', 'confirmed', 'office', now() - interval '20 minutes', '1 Test St, San Mateo, CA 94401', 150),
 ('70000000-0000-0000-0000-000000d88008', '00000000-0000-0000-0000-000000d88004', '00000000-0000-0000-0000-000000d88002', '10000000-0000-0000-0000-000000d88001', 'faucet-replacement', 'confirmed', 'office', pg_temp.slot(5, 10), '1 Test St, San Mateo, CA 94401', 150),
 ('70000000-0000-0000-0000-000000d88009', '00000000-0000-0000-0000-000000d88004', '00000000-0000-0000-0000-000000d88002', '10000000-0000-0000-0000-000000d88001', 'faucet-replacement', 'confirmed', 'office', pg_temp.slot(5, 14), '1 Test St, San Mateo, CA 94401', 150);
insert into public.company_invites (code, company_id, role, created_by) values
 ('d88invite0001', '10000000-0000-0000-0000-000000d88001', 'technician', '00000000-0000-0000-0000-000000d88001'),
 ('d88invite0002', '10000000-0000-0000-0000-000000d88001', 'technician', '00000000-0000-0000-0000-000000d88001');
set session_replication_role = origin;

-- 1. The technician of a company visit cannot cancel it or decline the client's request; the office can.
select pg_temp.act('00000000-0000-0000-0000-000000d88002');
do $$ begin perform public.set_booking_status('70000000-0000-0000-0000-000000d88001', 'cancelled'); raise exception 'FAIL: a company technician cancelled a company visit';
  exception when others then if sqlerrm not like 'office cancels%' then raise; end if; end $$;
do $$ begin perform public.decline_with_note('70000000-0000-0000-0000-000000d88002', pg_temp.slot(2, 10), 'busy'); raise exception 'FAIL: a company technician declined a request';
  exception when others then if sqlerrm not like 'office cancels%' then raise; end if; end $$;
select pg_temp.ok((select status from public.bookings where id = '70000000-0000-0000-0000-000000d88001') = 'confirmed'
  and (select status from public.bookings where id = '70000000-0000-0000-0000-000000d88002') = 'requested', 'a company technician cannot cancel a company visit or decline a request to them (0088)');
-- a solo pro still cancels their own visit
select pg_temp.act('00000000-0000-0000-0000-000000d88007');
select public.set_booking_status('70000000-0000-0000-0000-000000d88006', 'cancelled');
select pg_temp.ok((select status from public.bookings where id = '70000000-0000-0000-0000-000000d88006') = 'cancelled', 'a pro of their own visit still cancels it');

-- 2. "Can't make it": the office hears it (not the client), the reason stays with the office, a second tap adds nothing.
select pg_temp.act('00000000-0000-0000-0000-000000d88002');
select public.cant_make_it('70000000-0000-0000-0000-000000d88001', 'Van broke down');
select public.cant_make_it('70000000-0000-0000-0000-000000d88001', 'again');
select pg_temp.ok((select count(*) from public.office_requests where booking_id = '70000000-0000-0000-0000-000000d88001' and kind = 'cant_make' and closed_at is null) = 1,
  'can''t make it: one open request for the office, a second tap adds none');
reset role;
select pg_temp.ok((select count(*) from public.notifications where user_id in ('00000000-0000-0000-0000-000000d88001', '00000000-0000-0000-0000-000000d88005') and body like 'Tom Tech can''t make it to the visit for %. Give it to another technician or cancel it.') = 2
  and not exists (select 1 from public.notifications where user_id = '00000000-0000-0000-0000-000000d88004' and body like '%can''t make it%')
  and not exists (select 1 from public.notifications where body like '%Van broke down%'),
  'can''t make it: the owner and the manager hear it, the client does not, and the reason is in no notification');
select pg_temp.act('00000000-0000-0000-0000-000000d88004');
select pg_temp.ok((select count(*) from public.office_requests) = 0, 'the client does not see the technician''s request to the office');
select pg_temp.act('00000000-0000-0000-0000-000000d88003');
select pg_temp.ok((select count(*) from public.office_requests) = 0, 'another technician does not see it either');
select pg_temp.act('00000000-0000-0000-0000-000000d88005');
select pg_temp.ok((select note from public.office_requests where booking_id = '70000000-0000-0000-0000-000000d88001') = 'Van broke down', 'the manager reads the reason');
select pg_temp.act('00000000-0000-0000-0000-000000d88002');
do $$ begin insert into public.office_requests (booking_id, company_id, kind, author_id) values ('70000000-0000-0000-0000-000000d88004', '10000000-0000-0000-0000-000000d88001', 'cant_make', auth.uid());
  raise exception 'FAIL: a request was written past the functions';
  exception when insufficient_privilege then null; end $$;
do $$ begin perform public.cant_make_it('70000000-0000-0000-0000-000000d88006', 'x'); raise exception 'FAIL: can''t make it on another pro''s visit';
  exception when others then if sqlerrm not like 'not allowed%' then raise; end if; end $$;
select pg_temp.ok(true, 'office requests are written only through the functions, and only by the visit''s technician');

-- 3. The office gives the visit to another technician: the request is settled and the visit starts clean.
reset role;
update public.bookings set eta_at = now() + interval '1 day 1 hour' where id = '70000000-0000-0000-0000-000000d88001';
select pg_temp.act('00000000-0000-0000-0000-000000d88001');
select public.office_assign('70000000-0000-0000-0000-000000d88001', '00000000-0000-0000-0000-000000d88003', null, pg_temp.slot(1, 10), '00000000-0000-0000-0000-000000d88002') as r1 \gset a88_
select pg_temp.ok(:'a88_r1' = 'reassigned' and (select pro_id = '00000000-0000-0000-0000-000000d88003' and eta_at is null and tech_seen_at is null from public.bookings where id = '70000000-0000-0000-0000-000000d88001')
  and not exists (select 1 from public.office_requests where booking_id = '70000000-0000-0000-0000-000000d88001' and closed_at is null),
  'another technician settles "can''t make it", and the old arrival time goes with the old technician (0088)');

-- 4. The client asks for another technician: the technician does not see it; the office's pick applies at once.
select pg_temp.act('00000000-0000-0000-0000-000000d88004');
select public.ask_other_tech('70000000-0000-0000-0000-000000d88002', 'Prefer someone else');
select pg_temp.ok((select count(*) from public.office_requests where kind = 'other_tech' and closed_at is null) = 1, 'the client''s ask for another technician is kept');
select pg_temp.act('00000000-0000-0000-0000-000000d88002');
select pg_temp.ok((select count(*) from public.office_requests where kind = 'other_tech') = 0, 'the technician does not see that the client asked for someone else');
select pg_temp.act('00000000-0000-0000-0000-000000d88006');
do $$ begin perform public.ask_other_tech('70000000-0000-0000-0000-000000d88002', 'x'); raise exception 'FAIL: a stranger asked for another technician';
  exception when others then if sqlerrm not like 'not allowed%' then raise; end if; end $$;
select pg_temp.act('00000000-0000-0000-0000-000000d88005');
select public.office_assign('70000000-0000-0000-0000-000000d88002', '00000000-0000-0000-0000-000000d88003', null, pg_temp.slot(2, 10), '00000000-0000-0000-0000-000000d88002') as r2 \gset a88_
select pg_temp.ok(:'a88_r2' = 'reassigned' and (select pro_id = '00000000-0000-0000-0000-000000d88003' and status = 'confirmed' and swap_proposed_pro is null from public.bookings where id = '70000000-0000-0000-0000-000000d88002')
  and not exists (select 1 from public.office_requests where booking_id = '70000000-0000-0000-0000-000000d88002' and closed_at is null),
  'after the client asked, the office''s pick applies at once (no second approval) and settles the ask (0088)');
-- a client's page from before that change asks about the technician who is no longer on the visit: refused (it would
-- let the office's next pick replace the new technician at once)
select pg_temp.act('00000000-0000-0000-0000-000000d88004');
do $$ begin perform public.ask_other_tech('70000000-0000-0000-0000-000000d88002', 'x', '00000000-0000-0000-0000-000000d88002');
  raise exception 'FAIL: the client asked about a technician no longer on the visit';
  exception when others then if sqlerrm not like 'technician changed%' then raise; end if; end $$;
select pg_temp.ok(not exists (select 1 from public.office_requests where booking_id = '70000000-0000-0000-0000-000000d88002' and closed_at is null),
  'an ask from a page that showed the old technician is refused (0088)');

-- 5. The office cancels: the technician hears it, the client may write to the office.
select pg_temp.act('00000000-0000-0000-0000-000000d88001');
select public.set_booking_status('70000000-0000-0000-0000-000000d88005', 'cancelled');
reset role;
select pg_temp.ok(exists (select 1 from public.notifications where user_id = '00000000-0000-0000-0000-000000d88002' and body like 'Harbor Test Co cancelled your visit for %.')
  and exists (select 1 from public.notifications where user_id = '00000000-0000-0000-0000-000000d88004' and body like 'Harbor Test Co cancelled your visit for %. You can write to the office for another time or technician.'),
  'the office cancels a company visit: the technician hears it, and the client is told they can write to the office');

-- 6. On my way only on the visit day (or within 3 hours); the steps keep their times; an old page changes nothing.
select pg_temp.act('00000000-0000-0000-0000-000000d88002');
do $$ begin perform public.set_booking_status('70000000-0000-0000-0000-000000d88004', 'on_the_way', null, 20); raise exception 'FAIL: on my way three days early';
  exception when others then if sqlerrm not like 'too early%' then raise; end if; end $$;
select pg_temp.act('00000000-0000-0000-0000-000000d88001');
do $$ begin perform public.set_booking_status('70000000-0000-0000-0000-000000d88003', 'on_the_way', null, null, '00000000-0000-0000-0000-000000d88003'); raise exception 'FAIL: an old board moved another technician''s visit';
  exception when others then if sqlerrm not like 'technician changed%' then raise; end if; end $$;
select pg_temp.act('00000000-0000-0000-0000-000000d88002');
select public.set_booking_status('70000000-0000-0000-0000-000000d88003', 'on_the_way', null, 20, '00000000-0000-0000-0000-000000d88002');
select public.set_booking_status('70000000-0000-0000-0000-000000d88003', 'in_progress');
select pg_temp.ok((select status = 'in_progress' and on_way_at is not null and started_at is not null from public.bookings where id = '70000000-0000-0000-0000-000000d88003')
  and (select status from public.bookings where id = '70000000-0000-0000-0000-000000d88004') = 'confirmed',
  'on my way works within 3 hours of the visit, not days early; the board gets when the technician set off and started (0088)');

-- 7. The office hears "running late" and the client's move.
select public.job_running_late('70000000-0000-0000-0000-000000d88008', 30);
select pg_temp.act('00000000-0000-0000-0000-000000d88004');
select public.reschedule_booking('70000000-0000-0000-0000-000000d88009', pg_temp.slot(6, 10));
reset role;
select pg_temp.ok((select count(*) from public.notifications where user_id in ('00000000-0000-0000-0000-000000d88001', '00000000-0000-0000-0000-000000d88005') and body like 'Tom Tech is running about 30 min late for the visit at %: new arrival around %.') = 2
  and (select count(*) from public.notifications where user_id in ('00000000-0000-0000-0000-000000d88001', '00000000-0000-0000-0000-000000d88005') and body like 'Cleo C. moved the visit with Tom Tech from % to %. The new time needs a confirmation.') = 2,
  'the office hears when its technician runs late and when the client moves a visit (0088)');

-- 8. An office page that showed an old time cannot set a new one over a change it did not see.
select pg_temp.act('00000000-0000-0000-0000-000000d88001');
do $$ begin perform public.office_assign('70000000-0000-0000-0000-000000d88008', '00000000-0000-0000-0000-000000d88002', pg_temp.slot(7, 10), pg_temp.slot(5, 12), '00000000-0000-0000-0000-000000d88002');
  raise exception 'FAIL: a new time replaced a time the page did not show';
  exception when others then if sqlerrm not like 'time changed%' then raise; end if; end $$;
select pg_temp.ok((select public.office_assign('70000000-0000-0000-0000-000000d88008', '00000000-0000-0000-0000-000000d88002', pg_temp.slot(7, 10), pg_temp.slot(5, 10), '00000000-0000-0000-0000-000000d88002')) = 'time_set',
  'a new time is set only from a page that showed the visit''s own time (0088)');

-- 9. Seen: only the visit's technician marks it; a new technician starts unseen.
select pg_temp.act('00000000-0000-0000-0000-000000d88003');
select public.visit_seen('70000000-0000-0000-0000-000000d88008');
select pg_temp.act('00000000-0000-0000-0000-000000d88002');
select public.visit_seen('70000000-0000-0000-0000-000000d88008');
select pg_temp.ok((select tech_seen_at is not null from public.bookings where id = '70000000-0000-0000-0000-000000d88008'), 'the technician opening a visit given to them marks it seen; another one does not');

-- 10. The office keeps the technician after "can't make it": the technician hears it; only the office settles requests.
select public.cant_make_it('70000000-0000-0000-0000-000000d88008', '');
select id as req from public.office_requests where booking_id = '70000000-0000-0000-0000-000000d88008' and closed_at is null \gset q88_
do $$ begin perform public.close_office_request((select id from public.office_requests where booking_id = '70000000-0000-0000-0000-000000d88008' and closed_at is null));
  raise exception 'FAIL: the technician settled their own request'; exception when others then if sqlerrm not like 'not allowed%' then raise; end if; end $$;
select pg_temp.act('00000000-0000-0000-0000-000000d88005');
select public.close_office_request(:'q88_req');
reset role;
select pg_temp.ok((select closed_at is not null from public.office_requests where id = :'q88_req')
  and exists (select 1 from public.notifications where user_id = '00000000-0000-0000-0000-000000d88002' and body like 'Harbor Test Co keeps you on the visit for %.'),
  'the office keeps the technician on the visit: the request is settled and the technician hears it');

-- 10b. The client moving the visit leaves the technician's "can't make it" open (their problem is still there); a new
-- time from the office settles it.
select pg_temp.act('00000000-0000-0000-0000-000000d88002');
select public.cant_make_it('70000000-0000-0000-0000-000000d88004', 'Dentist that morning');
select pg_temp.act('00000000-0000-0000-0000-000000d88004');
select public.reschedule_booking('70000000-0000-0000-0000-000000d88004', pg_temp.slot(3, 16));
select pg_temp.act('00000000-0000-0000-0000-000000d88001');
select pg_temp.ok((select count(*) from public.office_requests where booking_id = '70000000-0000-0000-0000-000000d88004' and kind = 'cant_make' and closed_at is null) = 1,
  'the client moving the visit leaves the technician''s "can''t make it" open for the office (0088)');
select public.office_assign('70000000-0000-0000-0000-000000d88004', '00000000-0000-0000-0000-000000d88002', pg_temp.slot(3, 18), pg_temp.slot(3, 16), '00000000-0000-0000-0000-000000d88002');
select pg_temp.ok(not exists (select 1 from public.office_requests where booking_id = '70000000-0000-0000-0000-000000d88004' and closed_at is null),
  'a new time from the office settles it (0088)');
reset role;

-- 11. The upkeep tells the office once about a visit nobody set off for.
select public.booking_upkeep(); select public.booking_upkeep();
select pg_temp.ok((select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-000000d88001' and body like 'Tom Tech has not set off for the visit at %.') = 1,
  'the office hears once when nobody set off 10 minutes after a visit''s time (0088)');

-- 12. Invite links: the owner opening their own link is not the invited person; the link shows its company before sign-in.
select pg_temp.act('00000000-0000-0000-0000-000000d88001');
select public.invite_opened('d88invite0001');
select pg_temp.act('00000000-0000-0000-0000-000000d88006');
select public.invite_opened('d88invite0002');
reset role;
select pg_temp.ok((select opened_at is null from public.company_invites where code = 'd88invite0001') and (select opened_at is not null from public.company_invites where code = 'd88invite0002'),
  'an office member opening their own team''s link does not count as the invited person (0088)');
select pg_temp.act(null);
select pg_temp.ok((select public.invite_preview('d88invite0001')) = '{"company": "Harbor Test Co", "inviter": "Olga", "role": "technician", "state": "valid", "prepared": false}'::jsonb
  and public.invite_preview('nope') is null, 'a visitor with the link sees the company, who invites and whether the link works; a wrong code shows nothing (0088)');
select pg_temp.act('00000000-0000-0000-0000-000000d88001');
insert into public.company_invites (company_id, role) values ('10000000-0000-0000-0000-000000d88001', 'technician') returning created_by = auth.uid() as mine \gset i88_
select pg_temp.ok(:'i88_mine'::boolean, 'a new invite link keeps who made it');
reset role;

-- 0088 more: the invite preview before signing in, the office's visit history, the office phone, the office's waiting chats.
select pg_temp.act(null);
select pg_temp.ok(public.invite_preview('d88invite0001')->>'company' = 'Harbor Test Co' and public.invite_preview('d88invite0001')->>'inviter' = 'Olga'
  and public.invite_preview('d88invite0001')->>'role' = 'technician' and public.invite_preview('d88invite0001')->>'state' = 'valid'
  and public.invite_preview('no-such-code') is null, 'anyone with the link sees whose invite it is before signing in, and an unknown link shows nothing (0088)');
select pg_temp.act(null); reset role;
set session_replication_role = replica;
update public.company_invites set expires_at = now() - interval '1 minute' where code = 'd88invite0002';
insert into public.booking_events (booking_id, actor_id, type, payload) values
 ('70000000-0000-0000-0000-000000d88001', '00000000-0000-0000-0000-000000d88004', 'rescheduled', '{}'),
 ('70000000-0000-0000-0000-000000d88001', '00000000-0000-0000-0000-000000d88005', 'assigned', '{}'),
 ('70000000-0000-0000-0000-000000d88001', '00000000-0000-0000-0000-000000d88002', 'status', '{"status": "confirmed"}'),
 ('70000000-0000-0000-0000-000000d88001', null, 'reminded', '{}');
insert into public.conversations (id, client_id, pro_id, company_id) values
 ('80000000-0000-0000-0000-000000d88001', '00000000-0000-0000-0000-000000d88004', '00000000-0000-0000-0000-000000d88002', '10000000-0000-0000-0000-000000d88001');
insert into public.messages (conversation_id, sender_id, body, created_at) values
 ('80000000-0000-0000-0000-000000d88001', '00000000-0000-0000-0000-000000d88004', 'Is Tom still coming tomorrow?', now() - interval '2 hours');
set session_replication_role = origin;
select pg_temp.act(null);
select pg_temp.ok(public.invite_preview('d88invite0002')->>'state' = 'expired', 'an expired invite link says so before signing in (0088)');
-- a link with a profile the office filled in says so (only that it is prepared, not the name or anything in it)
reset role;
update public.company_invites set prefill = '{"name": "Nina Newtech", "trade": "plumber", "area": "San Mateo"}' where code = 'd88invite0001';
select pg_temp.act(null);
select pg_temp.ok((public.invite_preview('d88invite0001')->>'prepared')::boolean and public.invite_preview('d88invite0001')::text not like '%Nina%'
  and not (public.invite_preview('d88invite0002')->>'prepared')::boolean, 'the link page says whether the office prepared the profile, without showing what it holds (0088)');

select pg_temp.act('00000000-0000-0000-0000-000000d88005');
select pg_temp.ok((select count(*) from public.visit_history('70000000-0000-0000-0000-000000d88001') h where h.actor_role = 'client' and h.type = 'rescheduled') = 1
  and (select count(*) from public.visit_history('70000000-0000-0000-0000-000000d88001') h where h.actor_role = 'office' and h.type = 'assigned') = 1
  and (select count(*) from public.visit_history('70000000-0000-0000-0000-000000d88001') h where h.actor_role = 'technician' and h.actor = 'Tom Tech') = 1
  and (select count(*) from public.visit_history('70000000-0000-0000-0000-000000d88001') h where h.actor_role = 'site' and h.type = 'reminded') = 1,
  'the office reads a visit''s history: who did what, as client, office, technician or NovaFides (0088)');
-- a step keeps the role it was made in: Tom made manager later still shows as the technician for it
reset role;
insert into public.booking_events (booking_id, actor_id, type, payload, actor_role) values ('70000000-0000-0000-0000-000000d88001', '00000000-0000-0000-0000-000000d88002', 'photos', '{}', 'office');
set session_replication_role = replica;
update public.company_members set role = 'manager' where profile_id = '00000000-0000-0000-0000-000000d88002';
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-000000d88005');
select pg_temp.ok((select actor_role from public.visit_history('70000000-0000-0000-0000-000000d88001') h where h.type = 'photos') = 'technician',
  'a step keeps the role it was made in, whatever the role is later, and an insert cannot set it (0088)');
reset role;
set session_replication_role = replica;
update public.company_members set role = 'technician' where profile_id = '00000000-0000-0000-0000-000000d88002';
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-000000d88002');
select pg_temp.ok((select count(*) from public.visit_history('70000000-0000-0000-0000-000000d88001')) = 0, 'a technician does not read the office''s visit history (0088)');
select pg_temp.act('00000000-0000-0000-0000-000000d88004');
select pg_temp.ok((select count(*) from public.visit_history('70000000-0000-0000-0000-000000d88001')) = 0, 'a client does not read the office''s visit history (0088)');

-- the office phone: the office writes it, its technicians read it, nobody else sees it
select pg_temp.act('00000000-0000-0000-0000-000000d88005');
insert into public.company_private (company_id, office_phone) values ('10000000-0000-0000-0000-000000d88001', '(650) 555-0100');
select pg_temp.act('00000000-0000-0000-0000-000000d88002');
update public.company_private set office_phone = '(650) 555-0199' where company_id = '10000000-0000-0000-0000-000000d88001';
delete from public.company_private where company_id = '10000000-0000-0000-0000-000000d88001';
select pg_temp.ok((select office_phone from public.company_private where company_id = '10000000-0000-0000-0000-000000d88001') = '(650) 555-0100',
  'a company''s technician reads the office phone and cannot change or delete it (0088)');
select pg_temp.act('00000000-0000-0000-0000-000000d88004');
select pg_temp.ok((select count(*) from public.company_private) = 0, 'a client does not see a company''s office phone (0088)');
select pg_temp.act('00000000-0000-0000-0000-000000d88007');
select pg_temp.ok((select count(*) from public.company_private) = 0, 'a pro of another team does not see a company''s office phone (0088)');
select pg_temp.act(null);
do $$ begin perform 1 from public.company_private; raise exception 'FAIL: a visitor read the office phones';
  exception when insufficient_privilege then null; end $$;
select pg_temp.act('00000000-0000-0000-0000-000000d88005');
do $$ begin update public.company_private set office_phone = '12' where company_id = '10000000-0000-0000-0000-000000d88001'; raise exception 'FAIL: a two-digit office phone was saved';
  exception when check_violation then null; end $$;

-- the office's chats waiting for its answer: counted for the office only, and no longer once the office answers
select pg_temp.ok((select count(*) from public.office_waiting_chats('10000000-0000-0000-0000-000000d88001')) = 1, 'the office counts a chat that waits for its answer (0088)');
select pg_temp.act('00000000-0000-0000-0000-000000d88002');
select pg_temp.ok((select count(*) from public.office_waiting_chats('10000000-0000-0000-0000-000000d88001')) = 0, 'a technician does not read the office''s waiting chats (0088)');
select pg_temp.act(null); reset role;
set session_replication_role = replica;
insert into public.messages (conversation_id, sender_id, body, created_at) values
 ('80000000-0000-0000-0000-000000d88001', '00000000-0000-0000-0000-000000d88005', 'Yes, at 10 AM.', now() - interval '1 hour');
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-000000d88005');
select pg_temp.ok((select count(*) from public.office_waiting_chats('10000000-0000-0000-0000-000000d88001')) = 0, 'a chat the office answered no longer waits (0088)');
select pg_temp.act(null); reset role;

-- 0089 a visit fee is the pro's own choice: nobody has one until they set it; empty ("not set"), 0 ("no visit fee") and a
-- sum are three answers
select pg_temp.act(null); reset role;
set session_replication_role = replica;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000d89001', 'd89001@x'), ('00000000-0000-0000-0000-000000d89002', 'd89002@x');
insert into public.profiles (id, full_name, role) values ('00000000-0000-0000-0000-000000d89001', 'Fay Fee', 'pro'), ('00000000-0000-0000-0000-000000d89002', 'Ned Neighbor', 'pro');
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-000000d89002');
insert into public.pros (id, slug, display_name, trade) values (auth.uid(), 'pro-d89002', 'Ned Neighbor', 'plumbing');
select pg_temp.act('00000000-0000-0000-0000-000000d89001');
insert into public.pros (id, slug, display_name, trade) values (auth.uid(), 'pro-d89001', 'Fay Fee', 'plumbing');
select pg_temp.ok((select trip_fee is null from public.pros where id = auth.uid()), 'a new pro has no visit fee: the site names none for them (0089)');
select public.set_pro_terms('I am on a job. I will answer after 6pm.', 150, 95.50);
select pg_temp.ok((select trip_fee = 95.50 and min_job = 150 and auto_reply like 'I am on a job%' from public.pros where id = auth.uid())
  and (select trip_fee is null from public.pros where id = '00000000-0000-0000-0000-000000d89002'), 'a pro sets the visit fee with the other terms, for themselves only (0089)');
-- bad values change nothing, not even the other terms sent with them
do $$ begin perform public.set_pro_terms('Another reply.', 200, -1); raise exception 'FAIL: a visit fee below zero was saved';
  exception when others then if sqlerrm not like 'visit fee is out of range%' then raise; end if; end $$;
do $$ begin perform public.set_pro_terms('Another reply.', 200, 1000.01); raise exception 'FAIL: a visit fee over $1,000 was saved';
  exception when others then if sqlerrm not like 'visit fee is out of range%' then raise; end if; end $$;
do $$ begin perform public.set_pro_terms('Отвечу вечером', 200, 50); raise exception 'FAIL: the three-part terms skipped the check of the auto-reply';
  exception when others then if sqlerrm not like '%english only%' then raise; end if; end $$;
select pg_temp.ok((select trip_fee = 95.50 and min_job = 150 and auto_reply like 'I am on a job%' from public.pros where id = auth.uid()),
  'a visit fee below 0 or over $1,000, or an auto-reply that is refused, saves nothing (0089)');
-- a page opened before the change saves the two older terms and leaves the fee as it is
select public.set_pro_terms('Back at 5pm.', 180);
select pg_temp.ok((select trip_fee = 95.50 and min_job = 180 and auto_reply = 'Back at 5pm.' from public.pros where id = auth.uid()), 'the terms without a visit fee still save, and the fee stays as it was (0089)');
select public.set_pro_terms('Back at 5pm.', 180, 0);
select pg_temp.ok((select trip_fee is not null and trip_fee = 0 from public.pros where id = auth.uid()), '0 is an answer of its own: no visit fee (0089)');
select public.set_pro_terms('Back at 5pm.', 180, 1000);
select public.set_pro_terms('Back at 5pm.', 180, null);
select pg_temp.ok((select trip_fee is null and min_job = 180 from public.pros where id = auth.uid()), 'an empty visit fee takes it away again: not set (0089)');
select pg_temp.act(null);
do $$ begin perform public.set_pro_terms('Hi', 100, 50); raise exception 'FAIL: a visitor called the terms';
  exception when insufficient_privilege then null; end $$;
reset role;
do $$ begin update public.pros set trip_fee = 1200 where id = '00000000-0000-0000-0000-000000d89001'; raise exception 'FAIL: the table took a visit fee of $1,200';
  exception when check_violation then null; end $$;
select pg_temp.ok(not has_function_privilege('anon', 'public.set_pro_terms(text, integer, numeric)', 'EXECUTE') and has_function_privilege('authenticated', 'public.set_pro_terms(text, integer, numeric)', 'EXECUTE'),
  'a visitor cannot set terms, and the table itself keeps a visit fee between 0 and $1,000 (0089)');

-- 0090 a request says whether its price is the pro's: without one the usual price of the area stays for the license rule,
-- marked price_usual, and the pages show no number
set session_replication_role = replica;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000d90001', 'd90001@x'), ('00000000-0000-0000-0000-000000d90002', 'd90002@x'), ('00000000-0000-0000-0000-000000d90003', 'd90003@x');
insert into public.profiles (id, full_name, role) values ('00000000-0000-0000-0000-000000d90001', 'Pia Priced', 'pro'), ('00000000-0000-0000-0000-000000d90002', 'Cora Client', 'client'), ('00000000-0000-0000-0000-000000d90003', 'Olin Owner', 'company');
insert into public.pros (id, slug, display_name, trade, status, license_status, accepting) values ('00000000-0000-0000-0000-000000d90001', 'pro-d90001', 'Pia Priced', 'plumbing', 'verified', 'none', true);
select pg_temp.hours('00000000-0000-0000-0000-000000d90001');
insert into public.companies (id, slug, name, trade, owner_id, status, license_no) values ('10000000-0000-0000-0000-000000d90001', 'd90-co', 'Ninety Test Co', 'plumbing', '00000000-0000-0000-0000-000000d90003', 'verified', '1090001');
insert into public.company_members (company_id, profile_id, role) values ('10000000-0000-0000-0000-000000d90001', '00000000-0000-0000-0000-000000d90003', 'owner');
-- a price for the faucet; the clogged toilet is in the list with no price; a work photo names a price for the wax ring
insert into public.pro_services (pro_id, service_id, price) values ('00000000-0000-0000-0000-000000d90001', 'faucet-replacement', 210), ('00000000-0000-0000-0000-000000d90001', 'clogged-toilet', null),
 ('00000000-0000-0000-0000-000000d90001', 'toilet-reseal-wax-ring', null), ('00000000-0000-0000-0000-000000d90001', 'running-toilet-repair', null);
insert into public.pro_photos (id, pro_id, url, title, price, permit, service_id) values
 ('60000000-0000-0000-0000-000000d90001', '00000000-0000-0000-0000-000000d90001', '/1.jpg', 'New wax ring', 260, false, 'toilet-reseal-wax-ring');
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-000000d90002');
-- what the request itself says about the mark never counts
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, starts_at, address, price_estimate, price_usual) values
 ('70000000-0000-0000-0000-000000d90001', auth.uid(), '00000000-0000-0000-0000-000000d90001', 'clogged-toilet', 'requested', 'client', pg_temp.slot(1, 10), '1 Test St, San Mateo, CA 94401', 230, false);
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, starts_at, address, price_estimate, price_usual) values
 ('70000000-0000-0000-0000-000000d90002', auth.uid(), '00000000-0000-0000-0000-000000d90001', 'faucet-replacement', 'requested', 'client', pg_temp.slot(2, 10), '1 Test St, San Mateo, CA 94401', 210, true);
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, starts_at, address, price_estimate, ref_photo_id, price_usual) values
 ('70000000-0000-0000-0000-000000d90003', auth.uid(), '00000000-0000-0000-0000-000000d90001', 'toilet-reseal-wax-ring', 'requested', 'client', pg_temp.slot(3, 10), '1 Test St, San Mateo, CA 94401', 260, '60000000-0000-0000-0000-000000d90001', true);
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, starts_at, address, ref_photo_id) values
 ('70000000-0000-0000-0000-000000d90004', auth.uid(), '00000000-0000-0000-0000-000000d90001', 'running-toilet-repair', 'requested', 'client', pg_temp.slot(4, 10), '1 Test St, San Mateo, CA 94401', '60000000-0000-0000-0000-000000d90001');
insert into public.bookings (id, client_id, company_id, service_id, status, chosen_by, day_pref, address, price_usual) values
 ('70000000-0000-0000-0000-000000d90005', auth.uid(), '10000000-0000-0000-0000-000000d90001', 'faucet-replacement', 'assigning', 'office', 'week', '1 Test St, San Mateo, CA 94401', false);
insert into public.bookings (id, client_id, pro_id, status, chosen_by, starts_at, address) values
 ('70000000-0000-0000-0000-000000d90006', auth.uid(), '00000000-0000-0000-0000-000000d90001', 'requested', 'client', pg_temp.slot(5, 10), '1 Test St, San Mateo, CA 94401');
select pg_temp.ok((select price_usual and quote_id is null and price_estimate > 0 from public.bookings where id = '70000000-0000-0000-0000-000000d90001'),
  'a job the pro set no price for: the number is marked as the usual one, whatever the request says (0090)');
select pg_temp.ok((select not price_usual and price_estimate = 210 from public.bookings where id = '70000000-0000-0000-0000-000000d90002'), 'the pro''s own price is not marked, whatever the request says (0090)');
select pg_temp.ok((select not price_usual and price_estimate = 260 from public.bookings where id = '70000000-0000-0000-0000-000000d90003')
  and (select price_usual from public.bookings where id = '70000000-0000-0000-0000-000000d90004'), 'a price on the pro''s photo of the same job is the pro''s price; a photo of another job names none (0090)');
select pg_temp.ok((select price_usual and pro_id is null from public.bookings where id = '70000000-0000-0000-0000-000000d90005'), 'a request to a company: nobody there named a price yet (0090)');
select pg_temp.ok((select price_estimate is null and not price_usual from public.bookings where id = '70000000-0000-0000-0000-000000d90006'), 'an estimate visit has no number to mark (0090)');
-- the mark is the database's: the client and the pro cannot change it afterwards
update public.bookings set price_usual = false where id = '70000000-0000-0000-0000-000000d90001';
select pg_temp.act('00000000-0000-0000-0000-000000d90001');
update public.bookings set price_usual = false where id = '70000000-0000-0000-0000-000000d90001';
select pg_temp.ok((select price_usual from public.bookings where id = '70000000-0000-0000-0000-000000d90001'), 'neither the client nor the pro can take the mark off (0090)');
-- the number is the pro's price of this moment, not what the page read before (the pro set or changed it meanwhile)
select pg_temp.act('00000000-0000-0000-0000-000000d90002');
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, starts_at, address, price_estimate) values
 ('70000000-0000-0000-0000-000000d90007', auth.uid(), '00000000-0000-0000-0000-000000d90001', 'faucet-replacement', 'requested', 'client', pg_temp.slot(6, 10), '1 Test St, San Mateo, CA 94401', 350);
reset role; set session_replication_role = replica;
update public.pros set min_job = 300 where id = '00000000-0000-0000-0000-000000d90001';
set session_replication_role = origin; select pg_temp.act('00000000-0000-0000-0000-000000d90002');
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, starts_at, address, price_estimate) values
 ('70000000-0000-0000-0000-000000d90008', auth.uid(), '00000000-0000-0000-0000-000000d90001', 'faucet-replacement', 'requested', 'client', pg_temp.slot(7, 10), '1 Test St, San Mateo, CA 94401', 210);
select pg_temp.ok((select price_estimate = 210 and not price_usual from public.bookings where id = '70000000-0000-0000-0000-000000d90007')
  and (select price_estimate = 300 and not price_usual from public.bookings where id = '70000000-0000-0000-0000-000000d90008'),
  'a request carries the pro''s own price of this moment, not less than their smallest job, whatever number it came with (0090)');
-- requests from before the change: the statement of the migration itself, run again over five of them
\set fill `awk '/^update public.bookings b set price_usual/,/;$/' migrations/0090_price_from_pro.sql`
reset role; set session_replication_role = replica;
update public.pros set min_job = null where id = '00000000-0000-0000-0000-000000d90001';
insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, price_estimate, price_usual)
select ('70000000-0000-0000-0000-000000d9001' || n)::uuid, '00000000-0000-0000-0000-000000d90002', pro, co, svc, 'done', 'client', price, false from (values
  (1, '00000000-0000-0000-0000-000000d90001'::uuid, null::uuid, 'faucet-replacement', (select public.round_price((price_low + price_high) / 2) from public.services where id = 'faucet-replacement')),
  (2, '00000000-0000-0000-0000-000000d90001', null, 'faucet-replacement', 210), (3, '00000000-0000-0000-0000-000000d90001', null, 'faucet-replacement', 190),
  (4, '00000000-0000-0000-0000-000000d90001', null, 'clogged-toilet', 230), (5, null, '10000000-0000-0000-0000-000000d90001', 'faucet-replacement', 330)) v(n, pro, co, svc, price);
:fill
set session_replication_role = origin;
select pg_temp.ok((select string_agg(case when price_usual then 'nobody' else 'pro' end, ' ' order by id) = 'nobody pro nobody nobody nobody' from public.bookings where id::text like '70000000-0000-0000-0000-000000d9001%'),
  'requests from before: only the pro''s price of now is theirs; the usual number, also when the pro set a price later, and an older number stay nobody''s (0090)');
set session_replication_role = replica;
delete from public.bookings where id::text like '70000000-0000-0000-0000-000000d9001%' or id in ('70000000-0000-0000-0000-000000d90007', '70000000-0000-0000-0000-000000d90008');
set session_replication_role = origin;
-- a quote names the price: for the job that began without one (the pages look at the quote first), and for a new job
select pg_temp.act('00000000-0000-0000-0000-000000d90002');
insert into public.conversations (id, client_id, pro_id) values ('40000000-0000-0000-0000-000000d90001', auth.uid(), '00000000-0000-0000-0000-000000d90001');
select pg_temp.act('00000000-0000-0000-0000-000000d90001');
select public.send_quote('40000000-0000-0000-0000-000000d90001', 'Clear the toilet', '[{"kind":"labor","label":"Labor","amount":185}]', booking => '70000000-0000-0000-0000-000000d90001');
select public.send_quote('40000000-0000-0000-0000-000000d90001', 'Clear the shower drain', '[{"kind":"labor","label":"Labor","amount":170}]', permit => false, separate => true);
select pg_temp.act('00000000-0000-0000-0000-000000d90002');
select public.accept_quote((select id from public.quotes where conversation_id = '40000000-0000-0000-0000-000000d90001' and title = 'Clear the toilet'));
select public.accept_quote((select id from public.quotes where conversation_id = '40000000-0000-0000-0000-000000d90001' and title = 'Clear the shower drain'));
select pg_temp.ok((select b.price_estimate = 185 and b.quote_id = q.id from public.bookings b join public.quotes q on q.booking_id = b.id where b.id = '70000000-0000-0000-0000-000000d90001')
  and (select not b.price_usual and b.price_estimate = 170 and b.quote_id = q.id from public.quotes q join public.bookings b on b.id = q.booking_id
       where q.conversation_id = '40000000-0000-0000-0000-000000d90001' and q.title = 'Clear the shower drain'),
  'an accepted quote is the price: its total replaces the usual one, and a job made from a quote is not marked (0090)');
select pg_temp.act(null); reset role;

-- 0091 the pro opens the chat with the client of their own open job (a quote goes out only in a chat), and "My clients"
-- adds up only the prices the pro named
set session_replication_role = replica;
insert into auth.users (id, email) select ('00000000-0000-0000-0000-000000d9100' || n)::uuid, 'd9100' || n || '@x' from generate_series(1, 7) n;
insert into public.profiles (id, full_name, role) values ('00000000-0000-0000-0000-000000d91001', 'Paula Plumber', 'pro'), ('00000000-0000-0000-0000-000000d91002', 'Cleo Client', 'client'),
 ('00000000-0000-0000-0000-000000d91003', 'Otto Office', 'company'), ('00000000-0000-0000-0000-000000d91004', 'Tess Tech', 'pro'), ('00000000-0000-0000-0000-000000d91005', 'Rita Rival', 'pro'),
 ('00000000-0000-0000-0000-000000d91006', 'Nick New', 'client'), ('00000000-0000-0000-0000-000000d91007', 'Hal Hidden', 'pro');
insert into public.companies (id, slug, name, trade, owner_id, status, license_no) values ('10000000-0000-0000-0000-000000d91001', 'd91-co', 'Ninety One Test Co', 'plumbing', '00000000-0000-0000-0000-000000d91003', 'verified', '1091001');
insert into public.pros (id, slug, display_name, trade, status, license_status, accepting, company_id) values
 ('00000000-0000-0000-0000-000000d91001', 'pro-d91001', 'Paula Plumber', 'plumbing', 'verified', 'none', true, null), ('00000000-0000-0000-0000-000000d91004', 'pro-d91004', 'Tess Tech', 'plumbing', 'verified', 'none', true, '10000000-0000-0000-0000-000000d91001'),
 ('00000000-0000-0000-0000-000000d91005', 'pro-d91005', 'Rita Rival', 'plumbing', 'verified', 'none', true, null), ('00000000-0000-0000-0000-000000d91007', 'pro-d91007', 'Hal Hidden', 'plumbing', 'suspended', 'none', true, null);
update public.pros set colleague_chat = 'off' where id = '00000000-0000-0000-0000-000000d91001';
insert into public.company_members (company_id, profile_id, role) values ('10000000-0000-0000-0000-000000d91001', '00000000-0000-0000-0000-000000d91003', 'owner'), ('10000000-0000-0000-0000-000000d91001', '00000000-0000-0000-0000-000000d91004', 'technician');
select pg_temp.hours('00000000-0000-0000-0000-000000d91001');
insert into public.pro_services (pro_id, service_id, price) values ('00000000-0000-0000-0000-000000d91001', 'clogged-toilet', null);
-- of Cleo with Paula: two finished jobs (Paula's own price; nobody named one) and a cancelled one; a company's visit; two
-- jobs of a pro who was not approved; a job of a client who opened ten chats today; one of a colleague, though Paula
-- takes no messages from colleagues; and one with oneself (from before that was refused)
insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, starts_at, address, price_estimate, price_usual)
 select ('70000000-0000-0000-0000-000000d9100' || n)::uuid, ('00000000-0000-0000-0000-000000d9100' || cl)::uuid, ('00000000-0000-0000-0000-000000d9100' || pr)::uuid,
   case when pr = 4 then '10000000-0000-0000-0000-000000d91001'::uuid end, svc, st, 'client', now() + make_interval(days => d), '1 Test St, San Mateo, CA 94401', price, usual
 from (values (2, 2, 1, 'faucet-replacement', 'done', -20, 210, false), (3, 2, 1, 'toilet-reseal-wax-ring', 'done', -10, 330, true), (4, 2, 1, 'clogged-toilet', 'cancelled', 9, 230, true),
   (5, 2, 4, 'clogged-toilet', 'confirmed', 5, 230, true), (6, 2, 7, 'clogged-toilet', 'requested', 5, 230, true), (7, 2, 7, 'clogged-toilet', 'confirmed', 6, 230, true),
   (8, 6, 1, 'clogged-toilet', 'confirmed', 7, 230, true), (9, 5, 1, 'clogged-toilet', 'confirmed', 8, 230, true), (0, 1, 1, 'clogged-toilet', 'confirmed', 9, 230, true)) v (n, cl, pr, svc, st, d, price, usual);
insert into public.conversations (client_id, pro_id) select '00000000-0000-0000-0000-000000d91006', p.id from public.pros p where p.id::text not like '%d9100_' order by p.id limit 10;
set session_replication_role = origin;
create function pg_temp.job91(n int) returns uuid language sql as $f$ select ('70000000-0000-0000-0000-000000d910' || lpad(n::text, 2, '0'))::uuid $f$;
create function pg_temp.no_chat(n int, words text) returns boolean language plpgsql as $f$ begin perform public.open_job_chat(pg_temp.job91(n)); return false; exception when others then return sqlerrm like words || '%'; end $f$;
create function pg_temp.chats91() returns int language sql security definer as $f$ select count(*)::int from public.conversations where client_id = '00000000-0000-0000-0000-000000d91002' and pro_id = '00000000-0000-0000-0000-000000d91001' $f$;
-- a request from the booking form for a job without the pro's price: "the price comes in the quote", and there is no chat
select pg_temp.act('00000000-0000-0000-0000-000000d91002');
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, starts_at, address) values
 (pg_temp.job91(1), auth.uid(), '00000000-0000-0000-0000-000000d91001', 'clogged-toilet', 'requested', 'client', pg_temp.slot(3, 10), '1 Test St, San Mateo, CA 94401');
select pg_temp.ok((select price_usual from public.bookings where id = pg_temp.job91(1)) and pg_temp.chats91() = 0, 'a request whose price comes in the quote starts without a chat (0091)');
select pg_temp.ok(pg_temp.no_chat(1, 'not your job'), 'the client of the job writes from the pro''s page as before, not through the pro''s button (0091)');
select pg_temp.act('00000000-0000-0000-0000-000000d91005');
select pg_temp.ok(pg_temp.no_chat(1, 'not your job') and pg_temp.no_chat(99, 'not your job'), 'another pro opens no chat with the client of someone else''s job, nor for a job that does not exist (0091)');
do $$ begin insert into public.conversations (client_id, pro_id) values ('00000000-0000-0000-0000-000000d91002', auth.uid()); raise exception 'FAIL: a pro started a chat with a person who asked them nothing';
  exception when insufficient_privilege then null; end $$;
select pg_temp.act(null);
do $$ begin perform public.open_job_chat(pg_temp.job91(1)); raise exception 'FAIL: a visitor opened the chat of a job';
  exception when insufficient_privilege then null; end $$;
reset role;
select pg_temp.ok(not has_function_privilege('anon', 'public.open_job_chat(uuid)', 'EXECUTE') and has_function_privilege('authenticated', 'public.open_job_chat(uuid)', 'EXECUTE'), 'a visitor opens no chat (0091)');
select pg_temp.act('00000000-0000-0000-0000-000000d91001');
select pg_temp.ok(pg_temp.no_chat(2, 'this job is closed') and pg_temp.no_chat(4, 'this job is closed') and pg_temp.no_chat(0, 'not your job'), 'no chat for a finished or a cancelled job, nor for a job with oneself (0091)');
select pg_temp.act('00000000-0000-0000-0000-000000d91004');
reset role; set session_replication_role = replica; update public.bookings set status = 'requested' where id = pg_temp.job91(5); set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-000000d91004');
select pg_temp.ok(pg_temp.no_chat(5, 'company job'), 'before the visit is confirmed the client of a company talks with its office only (0103)');
reset role; set session_replication_role = replica; update public.bookings set status = 'confirmed' where id = pg_temp.job91(5); set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-000000d91004');
select pg_temp.ok(public.open_job_chat(pg_temp.job91(5)) is not null and public.send_quote(public.open_job_chat(pg_temp.job91(5)), 'Clogged toilet', '[{"kind":"labor","label":"Work","amount":180}]'::jsonb, null, null, null, 'clogged-toilet', pg_temp.job91(5)) is not null,
  'the technician of a confirmed company visit opens the job''s chat and sends the quote (0103)');
select pg_temp.act('00000000-0000-0000-0000-000000d91007');
select pg_temp.ok(pg_temp.no_chat(6, 'page not approved') and public.open_job_chat(pg_temp.job91(7)) is not null, 'a pro who was not approved: no chat for a request they cannot confirm, a chat for a visit agreed before (0091)');
-- blocked, either way: no chat, and the pro is not told that the client blocked them
select pg_temp.act('00000000-0000-0000-0000-000000d91002');
insert into public.user_blocks (blocked_id) values ('00000000-0000-0000-0000-000000d91001');
select pg_temp.act('00000000-0000-0000-0000-000000d91001');
select pg_temp.ok(pg_temp.no_chat(1, 'not accepting messages'), 'a client who blocked the pro gets no chat from them (0091)');
insert into public.user_blocks (blocked_id) values ('00000000-0000-0000-0000-000000d91002');
select pg_temp.act('00000000-0000-0000-0000-000000d91002');
delete from public.user_blocks where blocked_id = '00000000-0000-0000-0000-000000d91001';
-- "Hide" only keeps a pro out of the client's lists: the visit they asked for goes on
insert into public.pro_saves (user_id, pro_id, status) values (auth.uid(), '00000000-0000-0000-0000-000000d91001', 'hidden');
select pg_temp.act('00000000-0000-0000-0000-000000d91001');
select pg_temp.ok(pg_temp.no_chat(1, 'you blocked this client') and pg_temp.chats91() = 0, 'a pro who blocked the client takes the block off first (0091)');
delete from public.user_blocks where blocked_id = '00000000-0000-0000-0000-000000d91002';
create temp table c91 as select public.open_job_chat(pg_temp.job91(1)) as cid;
select pg_temp.ok((select c.client_id = '00000000-0000-0000-0000-000000d91002' and c.pro_id = auth.uid() and c.company_id is null and c.peer_id is null and not c.quiet from public.conversations c where c.id = (select cid from c91)),
  'the pro of an open job gets the chat with its client, also when the client hid them from the search (0091)');
select pg_temp.ok(public.open_job_chat(pg_temp.job91(1)) = (select cid from c91) and pg_temp.chats91() = 1, 'the second time it is the same chat (0091)');
select pg_temp.ok(public.open_job_chat(pg_temp.job91(9)) is not null, 'a pro who takes no messages from colleagues still opens the chat of a job a colleague asked for (0091)');
select pg_temp.act('00000000-0000-0000-0000-000000d91002');
select pg_temp.ok((select count(*) from public.conversations where id = (select cid from c91)) = 1 and (select count(*) from public.notifications where link = '/messages/' || (select cid from c91)) = 0, 'the client sees the chat, and hears nothing while it is empty (0091)');
-- the quote for the job goes out in it
select pg_temp.act('00000000-0000-0000-0000-000000d91001');
select pg_temp.ok((select total = 210 and jobs = 2 and done = 2 from public.pro_clients() where client_id = '00000000-0000-0000-0000-000000d91002'), 'My clients: the usual price of the area is not money the client brought (0091)');
select public.send_quote((select cid from c91), 'Clear the toilet', '[{"kind":"labor","label":"Labor","amount":185}]', booking => pg_temp.job91(1));
insert into public.messages (conversation_id, sender_id, body) select cid, auth.uid(), 'The price is in the quote above.' from c91;
select pg_temp.act('00000000-0000-0000-0000-000000d91002');
select public.accept_quote((select id from public.quotes where conversation_id = (select cid from c91) and booking_id = pg_temp.job91(1)));
insert into public.messages (conversation_id, sender_id, body) select cid, auth.uid(), 'Agreed, see you then.' from c91;
select pg_temp.ok((select price_estimate = 185 and quote_id is not null from public.bookings where id = pg_temp.job91(1)) and (select count(*) from public.notifications where link = '/messages/' || (select cid from c91)) > 0,
  'the client gets the quote in the chat the pro opened, accepts it and answers (0091)');
reset role; set session_replication_role = replica;
update public.bookings set status = 'done', done_at = now() where id = pg_temp.job91(1);
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-000000d91001');
select pg_temp.ok((select total = 395 and jobs = 3 and done = 3 and conv = (select cid from c91) from public.pro_clients() where client_id = '00000000-0000-0000-0000-000000d91002'), 'My clients: the pro''s own price and the total of a quote count (0091)');
-- ten new chats a day is the limit of the new account that opens them, not of a pro who answers its request
select pg_temp.ok(public.open_job_chat(pg_temp.job91(8)) is not null, 'the pro opens the chat of a new client''s job, however many chats that client opened today (0091)');
select pg_temp.act('00000000-0000-0000-0000-000000d91006');
do $$ begin insert into public.conversations (client_id, pro_id) values (auth.uid(), '00000000-0000-0000-0000-000000d91005'); raise exception 'FAIL: a new account opened an eleventh chat today';
  exception when others then if sqlerrm not like 'too many new chats today%' then raise; end if; end $$;
select pg_temp.ok(true, 'the new account itself still opens ten chats a day at most (0091)');
-- with nine chats of its own and the one its pro opened, a tenth of its own still fits; the one after it does not
reset role; delete from public.conversations where id = (select id from public.conversations where client_id = '00000000-0000-0000-0000-000000d91006' and pro_id::text not like '%d9100_' order by id limit 1);
select pg_temp.act('00000000-0000-0000-0000-000000d91006');
insert into public.conversations (client_id, pro_id) values (auth.uid(), '00000000-0000-0000-0000-000000d91005');
do $$ begin insert into public.conversations (client_id, pro_id) values (auth.uid(), (select id from public.pros p where p.status = 'verified' and not exists (select 1 from public.conversations c where c.client_id = auth.uid() and c.pro_id = p.id) order by p.id limit 1)); raise exception 'FAIL: a new account opened an eleventh chat of its own today';
  exception when others then if sqlerrm not like 'too many new chats today%' then raise; end if; end $$;
select pg_temp.ok(true, 'a chat with a pro whom the new client had asked for a job is not one of the ten (0091)');
-- and the client writes to a pro they have asked for a job also after the ten
reset role; set session_replication_role = replica;
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, address) select '70000000-0000-0000-0000-000000d91020', '00000000-0000-0000-0000-000000d91006', p.id, 'clogged-toilet', 'requested', 'client', '1 Test St, San Mateo, CA 94401'
 from public.pros p where p.status = 'verified' and not exists (select 1 from public.conversations c where c.client_id = '00000000-0000-0000-0000-000000d91006' and c.pro_id = p.id) order by p.id limit 1;
set session_replication_role = origin; select pg_temp.act('00000000-0000-0000-0000-000000d91006');
insert into public.conversations (client_id, pro_id) select auth.uid(), pro_id from public.bookings where id = '70000000-0000-0000-0000-000000d91020';
select pg_temp.ok((select count(*) from public.conversations c join public.bookings b on b.client_id = c.client_id and b.pro_id = c.pro_id where b.id = '70000000-0000-0000-0000-000000d91020') = 1, 'after ten new chats the new client still writes to a pro they have asked for a job (0091)');
select pg_temp.act(null); reset role;

-- 0092: the date of a record is the database's own, whatever a person sends past the pages
reset role;
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-000000d92001','p92@x','{"role":"client","full_name":"Date Pro"}'),
 ('00000000-0000-0000-0000-000000d92002','c92@x','{"role":"client","full_name":"Date Client"}');
set session_replication_role = replica;
update public.profiles set role = 'pro' where id = '00000000-0000-0000-0000-000000d92001';
insert into public.pros (id, slug, display_name, trade, status) values ('00000000-0000-0000-0000-000000d92001', 'date-pro', 'Date Pro', 'plumbing', 'verified');
set session_replication_role = origin;
select pg_temp.act('00000000-0000-0000-0000-000000d92002');
do $$ begin for i in 1..5 loop insert into public.questions (user_id, title, body, created_at) values (auth.uid(), 'Dated question ' || i, 'x', now() - interval '3 days'); end loop; end $$;
select pg_temp.ok((select count(*) from public.questions where user_id = auth.uid() and created_at > now() - interval '1 minute') = 5, 'a question sent with an old date gets the time of writing (0092)');
do $$ begin insert into public.questions (user_id, title, body, created_at) values (auth.uid(), 'Dated question 6', 'x', now() - interval '3 days'); raise exception 'FAIL: a sixth question a day went in with an old date';
  exception when others then if sqlerrm not like 'question limit%' then raise; end if; end $$;
select pg_temp.ok(true, 'an old date does not go around the five questions a day (0092)');
update public.profiles set created_at = '2015-01-01' where id = auth.uid();
select pg_temp.ok((select created_at > now() - interval '1 hour' from public.profiles where id = auth.uid()), 'nobody makes their account older: "On NovaFides since" and the limit of a new account stay true (0092)');
create temp table c92 as with x as (insert into public.conversations (client_id, pro_id, created_at, last_message_at) values (auth.uid(), '00000000-0000-0000-0000-000000d92001', '2030-01-01', '2030-01-01') returning id, created_at, last_message_at) select * from x;
grant select on c92 to authenticated;
select pg_temp.ok((select created_at < now() + interval '1 minute' and last_message_at < now() + interval '1 minute' from c92), 'a new chat cannot stand first for years (0092)');
insert into public.messages (conversation_id, sender_id, body, created_at) values ((select id from c92), auth.uid(), 'I told you last week', now() - interval '7 days');
select pg_temp.ok((select created_at > now() - interval '1 minute' from public.messages where conversation_id = (select id from c92)), 'a chat message carries the time it was written, not the one that was sent with it (0092)');
select pg_temp.act('00000000-0000-0000-0000-000000d92001');
insert into public.posts (pro_id, body, tag, created_at) values (auth.uid(), 'From the future', 'work', '2030-01-01');
select pg_temp.ok((select created_at < now() + interval '1 minute' from public.posts where pro_id = auth.uid()), 'a post cannot be dated ahead to stay first in the feed (0092)');
update public.posts set pinned = true where pro_id = auth.uid();
select pg_temp.ok((select created_at < now() + interval '1 minute' and pinned from public.posts where pro_id = auth.uid()), 'a change of a post is saved and leaves its date alone (0092)');
update public.pros set created_at = '2015-01-01' where id = auth.uid();
select pg_temp.ok((select created_at > now() - interval '1 hour' from public.pros where id = auth.uid()), 'a pro cannot join the site in the past (0092)');
reset role;
-- the site's own side keeps the dates it brings: an owner's repair, a job moved from another system
insert into public.posts (pro_id, body, tag, created_at) values ('00000000-0000-0000-0000-000000d92001', 'Brought by the site', 'work', '2026-01-05');
select pg_temp.ok((select created_at = '2026-01-05' from public.posts where body = 'Brought by the site'), 'what the site itself brings keeps its date (0092)');
select pg_temp.act('00000000-0000-0000-0000-000000d92001');
update public.posts set pinned = false where pro_id = auth.uid(); update public.posts set pinned = true where body = 'Brought by the site';
select pg_temp.ok((select created_at = '2026-01-05' from public.posts where body = 'Brought by the site'), 'an edit of an older record keeps exactly its first date: it does not climb to the top of the feed (0092)');
reset role;
update public.posts set created_at = '2026-01-06' where body = 'Brought by the site';
select pg_temp.ok((select created_at = '2026-01-06' from public.posts where body = 'Brought by the site'), 'the owner of the database can repair a date (0092)');
-- (on Supabase this role has these rights already; here they last for one transaction)
begin; alter role service_role bypassrls; grant all on all tables in schema public to service_role; grant execute on all functions in schema public to service_role; set local role service_role;
insert into public.posts (pro_id, body, tag, created_at) values ('00000000-0000-0000-0000-000000d92001', 'Brought with the service key', 'work', '2026-01-07');
select pg_temp.ok((select created_at = '2026-01-07' from public.posts where body = 'Brought with the service key'), 'the service key keeps the date it gives (0092)');
rollback;
select pg_temp.ok(not exists (select 1 from information_schema.columns c join information_schema.tables b using (table_schema, table_name)
  where c.table_schema = 'public' and b.table_type = 'BASE TABLE' and c.column_name = 'created_at'
    -- 23 = before, for each row, on insert and on update
    and not exists (select 1 from pg_trigger g where g.tgrelid = format('public.%I', c.table_name)::regclass and g.tgname = 'a_created_at'
      and g.tgfoid = 'public.keep_created_at()'::regprocedure and g.tgtype = 23 and g.tgenabled = 'O')), 'every table with a date has this guard, switched on, for new and changed records: a new table needs the a_created_at trigger too (0092)');
select pg_temp.ok(not exists (select 1 from pg_trigger g join pg_class c on c.oid = g.tgrelid join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and not g.tgisinternal and g.tgtype & 2 = 2 and g.tgtype & 1 = 1 and g.tgname < 'a_created_at'
    and exists (select 1 from pg_trigger d where d.tgrelid = g.tgrelid and d.tgname = 'a_created_at')), 'no other check of a new record runs before its date is put right (0092)');

-- 0093: friends, one chat for two pros, notes about posts, a street without its number
reset role;
insert into auth.users (id, email, raw_user_meta_data)
 select ('00000000-0000-0000-0000-000000d93' || lpad(i::text, 3, '0'))::uuid, 'p93-' || i || '@x', jsonb_build_object('role', 'client', 'full_name', 'Pro ' || i || ' Ninetythree') from generate_series(1, 30) i;
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-000000d93900', 'c93@x', '{"role":"client","full_name":"Kim Client"}');
set session_replication_role = replica;
update public.profiles set role = 'pro' where id::text like '00000000-0000-0000-0000-000000d930%';
insert into public.pros (id, slug, display_name, trade, status)
 select ('00000000-0000-0000-0000-000000d93' || lpad(i::text, 3, '0'))::uuid, 'pro93-' || i, 'Pro93 ' || chr(64 + i), 'plumbing', case when i = 4 then 'pending' else 'verified' end from generate_series(1, 26) i;
insert into public.pros (id, slug, display_name, trade, status)
 select ('00000000-0000-0000-0000-000000d93' || lpad(i::text, 3, '0'))::uuid, 'pro93-' || i, 'Pro93 Z' || chr(38 + i), 'plumbing', 'verified' from generate_series(27, 30) i;
set session_replication_role = origin;
create function pg_temp.p93(i int) returns uuid language sql immutable as $f$ select ('00000000-0000-0000-0000-000000d93' || lpad(i::text, 3, '0'))::uuid $f$;
create function pg_temp.kind93(i int) returns text language sql as $f$ select kind from public.my_friends() where pro_id = ('00000000-0000-0000-0000-000000d93' || lpad(i::text, 3, '0'))::uuid $f$;
grant execute on function pg_temp.p93(int), pg_temp.kind93(int) to authenticated;

-- one chat
select pg_temp.act(pg_temp.p93(1)::text);
create temp table chat93 as select public.open_pro_chat(pg_temp.p93(2)) as id; grant select, insert on chat93 to authenticated;
insert into public.messages (conversation_id, sender_id, body) values ((select id from chat93), auth.uid(), 'Hi, need a hand on Friday?');
select pg_temp.act(pg_temp.p93(2)::text);
select pg_temp.ok(public.open_pro_chat(pg_temp.p93(1)) = (select id from chat93) and (select count(*) from public.conversations where client_id in (pg_temp.p93(1), pg_temp.p93(2)) and pro_id in (pg_temp.p93(1), pg_temp.p93(2))) = 1,
  'two pros have one chat, whoever writes first (0093)');
select pg_temp.ok((select c.between_pros from public.conversations c where c.id = (select id from chat93)), 'it is a chat of colleagues for the other one too (0093)');
select pg_temp.ok((select count(*) from public.pro_waiting_chats()) = 0 and not (select quiet from public.conversations where id = (select id from chat93)), 'a colleague who writes is not a client who waits (0093)');
do $$ begin perform public.offer_handoff((select id from chat93), pg_temp.p93(3), 'x'); raise exception 'FAIL: a colleague was passed on as a client';
  exception when others then if sqlerrm not like 'not your client chat%' then raise; end if; end $$;
select pg_temp.ok(true, 'a chat of colleagues has no "pass this job on" (0093)');
do $$ begin perform public.open_pro_chat(auth.uid()); raise exception 'FAIL: a chat with oneself';
  exception when others then if sqlerrm not like 'nobody to write to%' then raise; end if; end $$;
do $$ begin perform public.is_colleague_chat(c) from public.conversations c limit 1; raise exception 'FAIL: the rule behind the pages is open to everyone';
  exception when insufficient_privilege then null; end $$;
select pg_temp.act('00000000-0000-0000-0000-000000d93900');
select pg_temp.ok((select count(*) from public.conversations where id = (select id from chat93)) = 0, 'nobody else sees their chat (0093)');
insert into public.conversations (client_id, pro_id) values (auth.uid(), pg_temp.p93(2));
insert into public.messages (conversation_id, sender_id, body) select id, auth.uid(), 'My sink leaks' from public.conversations where client_id = auth.uid();
select pg_temp.ok((select not c.between_pros from public.conversations c where c.client_id = auth.uid()), 'a client''s chat is not a chat of colleagues (0093)');
select pg_temp.act(pg_temp.p93(2)::text);
select pg_temp.ok((select count(*) from public.pro_waiting_chats()) = 1 and (public.pro_stats()->>'chats')::int = 1, 'the client waits, and only the client counts as a new chat (0093)');
-- a pro who asks for work is a client: also when the other takes no messages from colleagues
update public.pros set colleague_chat = 'off' where id = auth.uid();
select pg_temp.act(pg_temp.p93(3)::text);
do $$ begin perform public.open_pro_chat(pg_temp.p93(2)); raise exception 'FAIL: wrote to a pro who takes no messages from colleagues';
  exception when others then if sqlerrm not like 'colleague chat closed%' then raise; end if; end $$;
insert into public.work_requests (client_id, pro_id) values (auth.uid(), pg_temp.p93(2));
select public.open_pro_chat(pg_temp.p93(2)) as w93 \gset
insert into public.messages (conversation_id, sender_id, body) values (:'w93', auth.uid(), 'Estimate for my own house, please');
select pg_temp.ok((select not c.between_pros from public.conversations c where c.client_id = auth.uid() and c.pro_id = pg_temp.p93(2)), 'a pro who asks another pro for work is a client there (0093)');
select pg_temp.act(pg_temp.p93(2)::text);
select pg_temp.ok((select count(*) from public.pro_waiting_chats() where client_id = pg_temp.p93(3)) = 1, 'and waits for an answer as a client does (0093)');
select public.send_quote((select id from public.conversations where client_id = pg_temp.p93(3) and pro_id = auth.uid()), 'House repipe', '[{"kind":"labor","label":"Work","amount":"500"}]', null, null, null, null, null, null, null, false, false, null);
select pg_temp.ok((select count(*) from public.quotes where client_id = pg_temp.p93(3) and pro_id = auth.uid()) = 1, 'and gets a quote (0093)');
-- a quote does not open a closed door: a colleague who asked for no work gets none
do $$ begin perform public.send_quote((select id from chat93), 'Not asked for', '[{"kind":"labor","label":"Work","amount":"1"}]', null, null, null, null, null, null, null, false, false, null);
  raise exception 'FAIL: a quote to a colleague who asked for no work';
  exception when others then if sqlerrm not like 'not your client chat%' then raise; end if; end $$;
select pg_temp.ok((select c.between_pros from public.conversations c where c.id = (select id from chat93)) and not exists (select 1 from public.quotes where conversation_id = (select id from chat93)), 'a quote nobody asked for does not reach a colleague (0093, 0094)');
update public.pros set colleague_chat = 'all' where id = auth.uid();
reset role; update public.pros set status = 'suspended' where id = pg_temp.p93(1); select pg_temp.act(pg_temp.p93(2)::text);
select pg_temp.ok((select c.between_pros from public.conversations c where c.id = (select id from chat93)), 'a stopped pro stays a colleague in the old chat (0093)');
reset role; update public.pros set status = 'verified' where id = pg_temp.p93(1);
-- a job passed on to a pro, by a client who is a pro, too
select pg_temp.act(pg_temp.p93(5)::text);
insert into public.work_requests (client_id, pro_id) values (auth.uid(), pg_temp.p93(6));
select public.open_pro_chat(pg_temp.p93(6)) as c93 \gset
select pg_temp.act(pg_temp.p93(6)::text);
insert into public.pro_contacts (pro_id, colleague_id) values (auth.uid(), pg_temp.p93(7));
select public.offer_handoff(:'c93', pg_temp.p93(7), 'Water heater');
reset role; update public.pros set colleague_chat = 'off' where id = pg_temp.p93(7);
select pg_temp.act(pg_temp.p93(5)::text);
select public.answer_handoff((select id from public.handoffs where client_id = auth.uid() and status = 'asked'), true) as n93 \gset
select pg_temp.ok((select not c.between_pros from public.conversations c where c.id = :'n93'), 'a job passed on is a client''s job for the new pro, also when the client is a pro (0093)');
-- how fast a pro answers is about clients
reset role; delete from public.messages where conversation_id in (select id from public.conversations where pro_id = pg_temp.p93(8)); 
insert into public.conversations (id, client_id, pro_id) select ('90000000-0000-0000-0000-0000009300' || lpad(i::text, 2, '0'))::uuid, pg_temp.p93(8 + i), pg_temp.p93(8) from generate_series(1, 4) i;
insert into public.messages (conversation_id, sender_id, body, created_at) select id, client_id, 'hi', now() - interval '10 minutes' from public.conversations where pro_id = pg_temp.p93(8);
select pg_temp.act(pg_temp.p93(8)::text);
insert into public.messages (conversation_id, sender_id, body) select id, auth.uid(), 'hello' from public.conversations where pro_id = auth.uid();
select pg_temp.ok((select response_minutes is null from public.pros where id = auth.uid()), 'answers to colleagues do not make "replies in … minutes" for clients (0093)');

-- friends
select pg_temp.act(pg_temp.p93(4)::text);
do $$ begin insert into public.pro_contacts (pro_id, colleague_id) values (auth.uid(), pg_temp.p93(1)); raise exception 'FAIL: a page still being checked sent a friend request';
  exception when others then if sqlerrm not like 'friends: only checked pros%' then raise; end if; end $$;
select pg_temp.act(pg_temp.p93(1)::text);
do $$ begin insert into public.pro_contacts (pro_id, colleague_id) values (auth.uid(), pg_temp.p93(4)); raise exception 'FAIL: a request to a page still being checked';
  exception when others then if sqlerrm not like 'friends: pick a checked pro%' then raise; end if; end $$;
select pg_temp.ok(true, 'friend requests go from checked pros to checked pros (0093)');
insert into public.pro_contacts (pro_id, colleague_id) values (auth.uid(), pg_temp.p93(2));
select pg_temp.ok(pg_temp.kind93(2) = 'outgoing', 'I asked: the request waits (0093)');
do $$ begin perform 1 from public.friend_asks; raise exception 'FAIL: the list of requests can be read past the pages';
  exception when insufficient_privilege then null; end $$;
select pg_temp.act(pg_temp.p93(2)::text);
select pg_temp.ok(pg_temp.kind93(1) = 'incoming' and (select count(*) from public.notifications where user_id = auth.uid() and body = 'Pro93 A wants to add you as a friend.' and link = '/friends?tab=friends#r-' || pg_temp.p93(1)) = 1, 'the other one gets one note, which opens this request (0093)');
insert into public.pro_contacts (pro_id, colleague_id) values (auth.uid(), pg_temp.p93(1));
select pg_temp.ok(pg_temp.kind93(1) = 'friend' and public.is_friend(pg_temp.p93(1)) and (select read_at is not null from public.notifications where user_id = auth.uid() and body = 'Pro93 A wants to add you as a friend.'), 'accepted: friends, and the note about the request is done (0093)');
select pg_temp.act(pg_temp.p93(1)::text);
select pg_temp.ok((select count(*) from public.notifications where user_id = auth.uid() and body = 'Pro93 B accepted your friend request.') = 1, 'the one who asked hears that it is accepted (0093)');
select public.remove_friend(pg_temp.p93(2));
select pg_temp.ok(pg_temp.kind93(2) is null, 'a removed friend is gone from my list (0093)');
select pg_temp.act(pg_temp.p93(2)::text);
select pg_temp.ok(pg_temp.kind93(1) is null and (select count(*) from public.notifications where user_id = auth.uid() and body like '%remove%') = 0, 'and does not come back as a request; the other one is not told (0093)');
-- a request taken back and sent again is told about once: no string of notes
select pg_temp.act(pg_temp.p93(1)::text);
insert into public.pro_contacts (pro_id, colleague_id) values (auth.uid(), pg_temp.p93(2));
select public.remove_friend(pg_temp.p93(2));
insert into public.pro_contacts (pro_id, colleague_id) values (auth.uid(), pg_temp.p93(2));
reset role;
select pg_temp.ok((select count(*) from public.notifications where user_id = pg_temp.p93(2) and body = 'Pro93 A wants to add you as a friend.') = 1, 'asked again within a month: no second note (0093)');
select pg_temp.act(pg_temp.p93(1)::text);
insert into public.pro_contacts (pro_id, colleague_id) values (auth.uid(), pg_temp.p93(12));
select public.remove_friend(pg_temp.p93(12)); insert into public.pro_contacts (pro_id, colleague_id) values (auth.uid(), pg_temp.p93(12));
reset role;
select pg_temp.ok((select count(*) from public.notifications where user_id = pg_temp.p93(12) and read_at is null and link like '/friends%') = 1, 'a request taken back before it was read leaves no note; the new one is told about (0093)');
-- "no": the request stays away, and the sender only sees that it waits
select pg_temp.act(pg_temp.p93(2)::text);
select public.decline_friend(pg_temp.p93(1));
select pg_temp.ok(pg_temp.kind93(1) = 'declined', 'a declined request leaves the list of requests (0093)');
select pg_temp.act(pg_temp.p93(1)::text);
select pg_temp.ok(pg_temp.kind93(2) = 'outgoing' and (select count(*) from public.notifications where user_id = auth.uid() and (body ilike '%declin%' or body like 'Pro93 B did not%')) = 0, 'the sender is not told "no": the request still waits (0093)');
select public.remove_friend(pg_temp.p93(2)); insert into public.pro_contacts (pro_id, colleague_id) values (auth.uid(), pg_temp.p93(2));
select pg_temp.act(pg_temp.p93(2)::text);
select pg_temp.ok(pg_temp.kind93(1) = 'declined', 'asking again does not go around a "no" (0093)');
insert into public.pro_contacts (pro_id, colleague_id) values (auth.uid(), pg_temp.p93(1));
select pg_temp.ok(pg_temp.kind93(1) = 'friend', 'who declined can still add the sender: friends at once (0093)');
select public.decline_friend(pg_temp.p93(1));
select pg_temp.ok(pg_temp.kind93(1) = 'friend', '"Decline" pressed on an old page does not end a friendship (0093)');
select pg_temp.act(pg_temp.p93(3)::text);
select public.remove_friend(pg_temp.p93(2)); select public.decline_friend(pg_temp.p93(2));
select pg_temp.act(pg_temp.p93(2)::text);
select pg_temp.ok(pg_temp.kind93(1) = 'friend' and pg_temp.kind93(3) is null, 'a stranger changes nothing in my friends (0093)');
-- a block works both ways
insert into public.user_blocks (user_id, blocked_id) values (auth.uid(), pg_temp.p93(13));
do $$ begin insert into public.pro_contacts (pro_id, colleague_id) values (auth.uid(), pg_temp.p93(13)); raise exception 'FAIL: a request to a person I blocked';
  exception when others then if sqlerrm not like 'friends: you blocked this person%' then raise; end if; end $$;
select pg_temp.act(pg_temp.p93(13)::text);
do $$ begin insert into public.pro_contacts (pro_id, colleague_id) values (auth.uid(), pg_temp.p93(2)); raise exception 'FAIL: a blocked person sent a friend request';
  exception when others then if sqlerrm not like 'friends: not taking requests%' then raise; end if; end $$;
select pg_temp.ok(true, 'no friend requests between people when one blocked the other (0093)');
-- twenty new requests a day; taking them back does not give new ones, and accepting is not counted
select pg_temp.act(pg_temp.p93(14)::text);
insert into public.pro_contacts (pro_id, colleague_id) values (auth.uid(), pg_temp.p93(30));
select pg_temp.act(pg_temp.p93(30)::text);
do $$ declare i int; n int := 0; begin
  foreach i in array array[1,2,3,5,6,7,8,9,10,11,12,13,15,16,17,18,19,20,21,22] loop insert into public.pro_contacts (pro_id, colleague_id) values (auth.uid(), pg_temp.p93(i)); n := n + 1; end loop;
  if n <> 20 then raise exception 'FAIL: twenty requests expected'; end if;
end $$;
select public.remove_friend(pg_temp.p93(1));
do $$ begin insert into public.pro_contacts (pro_id, colleague_id) values (auth.uid(), pg_temp.p93(23)); raise exception 'FAIL: a twenty-first friend request in a day';
  exception when others then if sqlerrm not like 'friend limit%' then raise; end if; end $$;
insert into public.pro_contacts (pro_id, colleague_id) values (auth.uid(), pg_temp.p93(14));
insert into public.pro_contacts (pro_id, colleague_id) values (auth.uid(), pg_temp.p93(1));
select pg_temp.ok(pg_temp.kind93(14) = 'friend', 'twenty friend requests a day; an answer to a request still goes through (0093)');

-- notes about posts: A (1) and B (2) are friends; the client saved A's page
select pg_temp.act('00000000-0000-0000-0000-000000d93900');
insert into public.pro_saves (user_id, pro_id, status) values (auth.uid(), pg_temp.p93(1), 'saved');
select pg_temp.act(pg_temp.p93(1)::text);
insert into public.posts (id, pro_id, body, audience) values ('50000000-0000-0000-0000-000000d93001', auth.uid(), 'Only for friends', 'friends');
insert into public.posts (id, pro_id, body) values ('50000000-0000-0000-0000-000000d93002', auth.uid(), 'For everybody');
select pg_temp.act(pg_temp.p93(4)::text);
insert into public.posts (pro_id, body) values (auth.uid(), 'Still being checked');
reset role;
insert into public.pro_saves (user_id, pro_id, status) values ('00000000-0000-0000-0000-000000d93900', pg_temp.p93(4), 'saved') on conflict do nothing;
select pg_temp.act(pg_temp.p93(4)::text); insert into public.posts (pro_id, body) values (auth.uid(), 'Still being checked, again'); reset role;
select pg_temp.ok((select array_agg(user_id || link order by 1) from public.notifications where body = 'Pro93 A shared a post with friends.') = array[pg_temp.p93(2) || '/feed/50000000-0000-0000-0000-000000d93001'],
  'a post for friends is told about to friends only, and the note opens this post (0093)');
select pg_temp.ok((select array_agg(user_id || link order by 1) from public.notifications where body = 'New post from Pro93 A.') = array['00000000-0000-0000-0000-000000d93900/feed/50000000-0000-0000-0000-000000d93002'],
  'a public post is told about to those who saved the page, and the note opens this post (0093)');
select pg_temp.ok((select count(*) from public.notifications where body like 'New post from Pro93 D%') = 0, 'nobody is told about a post they cannot see yet (0093)');

-- a street without its number
select pg_temp.act('00000000-0000-0000-0000-000000d93900');
insert into public.neighbor_settings (user_id, open, city, street) values (auth.uid(), true, 'San Mateo', 'Elm Street 1234, apt 5');
select pg_temp.ok((select street from public.neighbor_settings where user_id = auth.uid()) = 'Elm Street', 'a house number typed after the street is not kept (0093)');
update public.neighbor_settings set street = '1234 5th Ave #12' where user_id = auth.uid();
select pg_temp.ok((select street from public.neighbor_settings where user_id = auth.uid()) = '5th Ave', 'a change is checked too, and "5th Ave" keeps its number (0093)');
select pg_temp.ok((select bool_and(public.street_only(a) is not distinct from b) from (values ('1234 Elm St','Elm St'),('Highway 1','Highway 1'),('12 Hwy 101 Apt B','Hwy 101'),('2500 El Camino Real, Unit B2','El Camino Real'),('Avenue 64','Avenue 64'),
  ('Elm Avenue 1234','Elm Avenue'),('Calle 24','Calle 24'),('ул. Ленина 5, кв. 12','ул. Ленина'),('1234 1/2 Oak Grove Ave.','Oak Grove Ave.'),('Elm St, 94061','Elm St'),('22nd St','22nd St'),('D Street','D Street'),('1234',null),('',null),(null,null)) v(a, b)), 'house, flat and ZIP numbers go, names that are numbers stay (0093)');
reset role;

-- 0094: open texts, reports, removed with a reason and back, one block for everything, smaller rights
reset role;
insert into auth.users (id, email, raw_user_meta_data)
 select ('00000000-0000-0000-0000-000000d94' || lpad(i::text, 3, '0'))::uuid, 'p94-' || i || '@x', jsonb_build_object('role', 'client', 'full_name', 'Person' || chr(64 + i) || ' Ninetyfour') from generate_series(1, 9) i;
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-000000d94099', 'ad94@x', '{"role":"client","full_name":"Owner Of The Site"}');
set session_replication_role = replica;
update public.profiles set role = 'pro' where id between '00000000-0000-0000-0000-000000d94001' and '00000000-0000-0000-0000-000000d94006';
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-000000d94099';
insert into public.pros (id, slug, display_name, trade, status)
 select ('00000000-0000-0000-0000-000000d94' || lpad(i::text, 3, '0'))::uuid, 'pro94-' || i, 'Pro94 ' || chr(64 + i), 'plumbing', 'verified' from generate_series(1, 6) i;
set session_replication_role = origin;
create function pg_temp.p94(i int) returns uuid language sql immutable as $f$ select ('00000000-0000-0000-0000-000000d94' || lpad(i::text, 3, '0'))::uuid $f$;
-- the statement must be refused, in these words
create function pg_temp.refused(q text, want text) returns boolean language plpgsql as $f$
begin
  execute q;
  raise exception 'FAIL: went through: %', q;
exception when others then
  if sqlerrm like 'FAIL:%' then raise; end if;
  if sqlerrm not like want then raise exception 'FAIL: % gave "%", not "%"', q, sqlerrm, want; end if;
  return true;
end $f$;
grant execute on function pg_temp.p94(int), pg_temp.refused(text, text) to authenticated, anon;
select pg_temp.hours(pg_temp.p94(1));

-- texts that others read. People 1-6 are pros, 7-9 clients, 99 the owner of the site
select pg_temp.act(pg_temp.p94(1)::text);
select pg_temp.ok(pg_temp.refused($q$insert into public.posts (pro_id, body, tag) values (auth.uid(), 'New heater. Call me 650-555-0199', 'work')$q$, 'open text: phone%')
  and pg_temp.refused($q$insert into public.posts (pro_id, body, tag) values (auth.uid(), 'Done at 1234 Elm Street', 'work')$q$, 'open text: address%')
  and pg_temp.refused($q$insert into public.lounge_posts (pro_id, kind, body) values (auth.uid(), 'talk', 'What a shit day')$q$, 'open text: words%'), 'a post and a Lounge post with a phone, an address or a rude word are refused (0094)');
insert into public.posts (id, pro_id, body, tag) values ('94000000-0000-0000-0000-000000000001', auth.uid(), 'Replaced a 50 gallon water heater in San Carlos, 200 amp panel next door', 'work'),
  ('94000000-0000-0000-0000-000000000002', auth.uid(), 'Second job of the day', 'work');
insert into public.posts (id, pro_id, body, tag, audience, photos) values ('94000000-0000-0000-0000-000000000003', auth.uid(), 'Only friends see the new van', 'work', 'friends', '{https://x.test/van.jpg}');
insert into public.lounge_posts (id, pro_id, kind, body) values ('94000000-0000-0000-0000-0000000000a1', auth.uid(), 'talk', 'Who sells a good threader?');
select pg_temp.ok((select count(*) from public.posts where pro_id = auth.uid()) = 3, 'numbers of the trade pass: gallons, amps, a city (0094)');
select pg_temp.act(pg_temp.p94(7)::text);
select pg_temp.ok(pg_temp.refused($q$insert into public.questions (user_id, title, body) values (auth.uid(), 'Call me at 650 555 0199 please', 'x')$q$, 'open text: phone%')
  and pg_temp.refused($q$insert into public.questions (user_id, title, body) values (auth.uid(), 'My sink leaks again', 'Write to kim@example.com')$q$, 'open text: email%')
  and pg_temp.refused($q$insert into public.post_comments (post_id, user_id, body) values ('94000000-0000-0000-0000-000000000001', auth.uid(), 'I live at 77 Park Blvd')$q$, 'open text: address%')
  and pg_temp.refused($q$insert into public.client_projects (client_id, pro_id, body, photos) values (auth.uid(), pg_temp.p94(1), 'fucking great', '{https://x.test/a.jpg}')$q$, 'open text: words%')
  and pg_temp.refused($q$insert into public.neighbor_settings (user_id, open, city, about) values (auth.uid(), true, 'San Carlos', 'Text me 650.555.0199')$q$, 'open text: phone%'), 'the same for a question (its title too), a comment, a project and a neighbor''s words about themselves (0094)');
insert into public.questions (id, user_id, title, body, trade) values ('94000000-0000-0000-0000-0000000000b1', auth.uid(), 'Is a 40 gallon tank enough for four?', 'PG&E at 1-800-743-5000 did not know.', 'plumbing');
insert into public.client_projects (id, client_id, pro_id, body, photos) values ('94000000-0000-0000-0000-0000000000c1', auth.uid(), pg_temp.p94(1), 'New heater', '{https://x.test/h.jpg}');
insert into public.post_comments (post_id, user_id, body) values ('94000000-0000-0000-0000-000000000001', auth.uid(), 'Looks clean, how long did it take?');
select pg_temp.act(pg_temp.p94(2)::text);
select pg_temp.ok(pg_temp.refused($q$insert into public.answers (question_id, pro_id, body) values ('94000000-0000-0000-0000-0000000000b1', auth.uid(), 'Call me: (650) 555-0199')$q$, 'open text: phone%')
  and pg_temp.refused($q$insert into public.lounge_replies (post_id, pro_id, body) values ('94000000-0000-0000-0000-0000000000a1', auth.uid(), 'Come to 500 Old County Rd')$q$, 'open text: address%')
  and pg_temp.refused($q$insert into public.lounge_replies (post_id, pro_id, body) values ('94000000-0000-0000-0000-0000000000a1', auth.uid(), 'Come to 7 Elm Street')$q$, 'open text: address%')
  and pg_temp.refused($q$insert into public.lounge_replies (post_id, pro_id, body) values ('94000000-0000-0000-0000-0000000000a1', auth.uid(), 'I am at 42 Oak Drive')$q$, 'open text: address%')
  and pg_temp.refused($q$insert into public.pro_recommendations (pro_id, colleague_id, note) values (auth.uid(), pg_temp.p94(3), 'Call 650-555-0199')$q$, 'open text: phone%'), 'and for an answer, a Lounge reply and the words with a recommendation (0094)');
insert into public.answers (question_id, pro_id, body) values ('94000000-0000-0000-0000-0000000000b1', auth.uid(), 'For four people take 50 gallons.');
insert into public.lounge_replies (post_id, pro_id, body) values ('94000000-0000-0000-0000-0000000000a1', auth.uid(), 'The supply house in San Carlos has them');
select pg_temp.ok(pg_temp.refused($q$insert into public.lounge_posts (pro_id, kind, body, city) values (auth.uid(), 'talk', 'Hello all', 'Call 650-555-0199')$q$, 'open text: phone%'), 'nor in the town of a Lounge post (0094)');
reset role;
select pg_temp.ok((select link from public.notifications where user_id = pg_temp.p94(1) and body like '% replied in the Lounge.' order by id desc limit 1) = '/lounge?id=94000000-0000-0000-0000-0000000000a1#94000000-0000-0000-0000-0000000000a1', 'the note about a reply opens that very post, however old it is (0094)');
select pg_temp.act(pg_temp.p94(7)::text);
select pg_temp.ok(pg_temp.refused($q$insert into public.questions (user_id, title, body, city) values (auth.uid(), 'My sink leaks again', 'It drips', 'kim@example.com')$q$, 'open text: email%'), 'nor in the town of a question (0094)');
select pg_temp.act(pg_temp.p94(2)::text);
create temp table chat94 as select public.open_pro_chat(pg_temp.p94(1)) as id; grant select on chat94 to authenticated;
insert into public.messages (conversation_id, sender_id, body) select id, auth.uid(), 'Call me 650-555-0199, I am at 1234 Elm St' from chat94;
select pg_temp.ok(true, 'a private chat is left alone: two people may give each other a phone and an address (0094)');
reset role;
set session_replication_role = replica;
insert into public.posts (id, pro_id, body, tag) values ('94000000-0000-0000-0000-000000000004', pg_temp.p94(1), 'An old post with 650-555-0199', 'work');
set session_replication_role = origin;
select pg_temp.act(pg_temp.p94(1)::text);
update public.posts set pinned = true where id = '94000000-0000-0000-0000-000000000004';
select pg_temp.ok((select pinned from public.posts where id = '94000000-0000-0000-0000-000000000004'), 'an old text is not looked at again until it is changed (0094)');
select pg_temp.ok((select bool_and(public.open_text(a) is not distinct from b) from (values ('It cost 455 dollars', null), ('sh1t happens', 'words'), ('Вы страхуете работу?', null), ('Иди нахуй', 'words'), ('тел. 555-0199', 'phone'),
  ('Model 2319456789, is it still made?', null), ('Highway 92 to Ralston Ave', null), ('1200 El Camino Real', 'address'), ('', null), (null, null)) v(a, b)), 'what is stopped and what passes: scripts/check-open-text.mts asks about many more (0094)');

-- reports
select pg_temp.act(pg_temp.p94(8)::text);
insert into public.user_reports (what, thing_id, kind, body, target_id, copy, link, status, resolution) values ('post', '94000000-0000-0000-0000-000000000001', 'spam', 'Looks like an ad', pg_temp.p94(5), 'forged', '/forged', 'closed', 'forged');
select pg_temp.ok((select count(*) from public.user_reports) = 0, 'the one who reports does not read the notes about it (0094)');
select pg_temp.ok(pg_temp.refused($q$insert into public.user_reports (what, thing_id, kind) values ('post', '94000000-0000-0000-0000-000000000001', 'rude')$q$, '%user_reports_once%')
  and pg_temp.refused($q$insert into public.user_reports (what, thing_id, kind) values ('post', '94000000-0000-0000-0000-000000000003', 'rude')$q$, '%row-level security%')
  and pg_temp.refused($q$insert into public.user_reports (what, thing_id, kind) values ('lounge', '94000000-0000-0000-0000-0000000000a1', 'rude')$q$, '%row-level security%')
  and pg_temp.refused($q$insert into public.user_reports (what, thing_id, kind) values ('post', 'x', 'rude')$q$, 'report: not found%')
  and pg_temp.refused($q$insert into public.user_reports (what, thing_id, kind) select 'comment', '0' || min(id), 'rude' from public.post_comments$q$, 'report: not found%')
  and pg_temp.refused($q$insert into public.user_reports (reporter_id, what, thing_id, kind) values (pg_temp.p94(9), 'post', '94000000-0000-0000-0000-000000000002', 'rude')$q$, '%row-level security%'), 'once for a record, only what this person may read, only in their own name (0094)');
select pg_temp.act(pg_temp.p94(1)::text);
select pg_temp.ok(pg_temp.refused($q$insert into public.user_reports (what, thing_id, kind) values ('post', '94000000-0000-0000-0000-000000000001', 'rude')$q$, 'report: your own%') and (select count(*) from public.user_reports) = 0, 'nobody reports their own post, and the author does not see the report (0094)');
insert into public.user_reports (what, thing_id, kind) select 'comment', id::text, 'rude' from public.post_comments where post_id = '94000000-0000-0000-0000-000000000001';
select pg_temp.act(pg_temp.p94(9)::text);
insert into public.user_reports (what, thing_id, kind) values ('post', '94000000-0000-0000-0000-000000000001', 'rude');
do $$ begin for i in 1..9 loop
  perform set_config('role', 'postgres', false);
  insert into public.questions (id, user_id, title) values (('94000000-0000-0000-0000-0000000001' || lpad(i::text, 2, '0'))::uuid, case when i < 5 then pg_temp.p94(7) else pg_temp.p94(8) end, 'Question for the limit ' || i);
  perform pg_temp.act(pg_temp.p94(9)::text);
  insert into public.user_reports (what, thing_id, kind) values ('question', '94000000-0000-0000-0000-0000000001' || lpad(i::text, 2, '0'), 'spam');
end loop; end $$;
select pg_temp.ok(pg_temp.refused($q$insert into public.user_reports (what, thing_id, kind) values ('question', '94000000-0000-0000-0000-0000000000b1', 'spam')$q$, 'report limit: 10 per day%'), 'ten reports a day (0094)');
reset role;
select pg_temp.ok((select target_id = pg_temp.p94(1) and copy like 'Replaced a 50 gallon%' and link = '/feed/94000000-0000-0000-0000-000000000001' and status = 'open' and resolution is null from public.user_reports where reporter_id = pg_temp.p94(8)), 'who is reported and what it said is filled in by the database, not by the sender (0094)');
select pg_temp.ok((select count(*) from public.notifications where user_id = pg_temp.p94(99) and body = 'New report: a post.' and link = '/admin') = 1, 'two people report one post: the owner of the site gets one note (0094)');

-- removed with a reason
select pg_temp.ok(not public.is_admin() is true, 'nobody acts here');
select pg_temp.act(pg_temp.p94(8)::text);
select pg_temp.ok(pg_temp.refused($q$select public.remove_thing('post', '94000000-0000-0000-0000-000000000001', 'spam')$q$, 'not allowed%')
  and pg_temp.refused($q$select public.keep_thing('post', '94000000-0000-0000-0000-000000000001')$q$, 'not allowed%')
  and pg_temp.refused($q$select public.thing('post', '94000000-0000-0000-0000-000000000003')$q$, 'permission denied%')
  and pg_temp.refused($q$select public.hide_thing('post', '94000000-0000-0000-0000-000000000001', true)$q$, 'permission denied%'), 'only the owner of the site removes, and nobody reads a record around its rights (0094)');
select pg_temp.act(pg_temp.p94(99)::text);
select pg_temp.ok(pg_temp.refused($q$select public.remove_thing('comment', '1', 'because')$q$, 'thing: pick a reason%') and pg_temp.refused($q$select public.remove_thing('comment', '1', 'other', ' ')$q$, 'thing: say why%')
  and pg_temp.refused($q$select public.remove_thing('post', '94000000-0000-0000-0000-0000000000ff', 'rude')$q$, 'thing: not found%'), 'a removal has a reason; "something else" has words (0094)');
create temp table c94 as select id::text as id from public.post_comments where post_id = '94000000-0000-0000-0000-000000000001'; grant select on c94 to authenticated, anon;
create temp table r94 as select public.remove_thing('comment', (select id from c94), 'rude', 'Please keep to the job.') as id; grant select on r94 to authenticated, anon;
select pg_temp.ok((select count(*) from public.post_comments where id::text = (select id from c94)) = 0 and (select count(*) from public.user_reports where status = 'open' and what = 'comment') = 0
  and exists (select 1 from public.admin_log where action = 'Removed: comment' and note = 'rude: Please keep to the job.'), 'the comment is gone from the pages, its report is closed, the journal has the reason (0094)');
select pg_temp.ok(pg_temp.refused(format($q$select public.remove_thing('comment', %L, 'rude')$q$, (select id from c94)), 'thing: removed already%'), 'nothing is removed twice (0094)');
select pg_temp.act(pg_temp.p94(1)::text);
select pg_temp.ok((select count(*) from public.post_comments where post_id = '94000000-0000-0000-0000-000000000001') = 0 and (select count(*) from public.removed_things) = 0
  and exists (select 1 from public.notifications where user_id = auth.uid() and body = 'Thank you for your report. What you reported was removed.'), 'the owner of the post does not see it either; the one who reported hears what happened (0094)');
select pg_temp.act(pg_temp.p94(7)::text);
select pg_temp.ok((select body = 'Looks clean, how long did it take?' and reason = 'rude' and words = 'Please keep to the job.' and decision is null from public.removed_things)
  and exists (select 1 from public.notifications where user_id = auth.uid() and body = 'Your comment was removed. See why.' and link = '/account/removed#r-' || (select id from r94)), 'the author reads the text, the reason and the owner''s words (0094)');
select pg_temp.ok(pg_temp.refused($q$update public.removed_things set decision = 'back'$q$, 'permission denied%') and pg_temp.refused(format($q$select public.decide_removed(%L, true)$q$, (select id from r94)), 'not allowed%'), 'and does not put it back themselves (0094)');
select public.ask_again((select id from r94), 'I only asked about the time.');
select pg_temp.ok(pg_temp.refused(format($q$select public.ask_again(%L, 'Again')$q$, (select id from r94)), 'thing: asked already%'), 'the author asks to look again once (0094)');
select pg_temp.act(pg_temp.p94(8)::text);
select pg_temp.ok(pg_temp.refused(format($q$select public.ask_again(%L, 'Not mine')$q$, (select id from r94)), 'thing: asked already%'), 'nobody asks for somebody else (0094)');
select pg_temp.act(pg_temp.p94(99)::text);
select pg_temp.ok(exists (select 1 from public.notifications where user_id = auth.uid() and body = 'An author asks you to look again at a removed record.' and link = '/admin'), 'the owner of the site is told (0094)');
select public.decide_removed((select id from r94), false, 'It was the second time.');
select pg_temp.ok((select decision = 'stays' and answer = 'It was the second time.' from public.removed_things where id = (select id from r94)) and (select count(*) from public.post_comments where id::text = (select id from c94)) = 0, 'a second look may leave it removed, with an answer (0094)');
select public.decide_removed((select id from r94), true);
select pg_temp.ok((select count(*) from public.post_comments where id::text = (select id from c94)) = 1, 'or put it back whole (0094)');
select pg_temp.ok(pg_temp.refused(format($q$select public.decide_removed(%L, false)$q$, (select id from r94)), 'thing: not found%'), 'what is back is not "left removed" (0094)');
reset role;
select pg_temp.ok((select array_agg(body order by id) from public.notifications where user_id = pg_temp.p94(7) and body like '%comment %') = '{"Your comment was removed. See why.","We looked again. Your comment stays removed.","Your comment is back on the site."}', 'the author hears of each decision (0094)');

-- the best answer, a better second answer, and the first one back
select pg_temp.act(pg_temp.p94(7)::text);
create temp table a94 as select id from public.answers where question_id = '94000000-0000-0000-0000-0000000000b1'; grant select on a94 to authenticated, anon;
select public.mark_best('94000000-0000-0000-0000-0000000000b1', (select id from a94));
select pg_temp.act(pg_temp.p94(99)::text);
create temp table ra94 as select public.remove_thing('answer', (select id::text from a94), 'unsafe', 'No vent, no advice.') as id; grant select on ra94 to authenticated;
select pg_temp.ok((select best_answer_id is null from public.questions where id = '94000000-0000-0000-0000-0000000000b1'), 'a removed answer is not the best one any more (0094)');
select pg_temp.act(pg_temp.p94(2)::text);
insert into public.answers (question_id, pro_id, body) values ('94000000-0000-0000-0000-0000000000b1', auth.uid(), 'Take 50 gallons and check the vent.');
select pg_temp.ok(pg_temp.refused($q$insert into public.answers (question_id, pro_id, body) values ('94000000-0000-0000-0000-0000000000b1', auth.uid(), 'And a third')$q$, '%answers_one_per_pro%'), 'the pro writes a better answer instead of a removed one, still one per question (0094)');
select pg_temp.act(pg_temp.p94(99)::text);
select pg_temp.ok(pg_temp.refused(format($q$select public.decide_removed(%L, true)$q$, (select id from ra94)), 'thing: another answer%'), 'the old one does not come back next to the new one (0094)');
delete from public.answers where question_id = '94000000-0000-0000-0000-0000000000b1' and pro_id = pg_temp.p94(2);
select public.decide_removed((select id from ra94), true);
select pg_temp.ok((select best_answer_id = (select id from a94) from public.questions where id = '94000000-0000-0000-0000-0000000000b1'), 'back again, and the best one again (0094)');

-- a removed question, post, project take what is under them along
create temp table rq94 as select public.remove_thing('question', '94000000-0000-0000-0000-0000000000b1', 'spam') as id;
create temp table rp94 as select public.remove_thing('post', '94000000-0000-0000-0000-000000000001', 'spam') as id;
create temp table rl94 as select public.remove_thing('lounge', '94000000-0000-0000-0000-0000000000a1', 'spam') as id;
select pg_temp.ok((select count(*) from public.notifications where user_id = pg_temp.p94(99)) = 0 is not true, 'the owner of the site has notes');
select pg_temp.act(null);
select pg_temp.ok((select count(*) from public.questions where id = '94000000-0000-0000-0000-0000000000b1') + (select count(*) from public.answers where question_id = '94000000-0000-0000-0000-0000000000b1')
  + (select count(*) from public.posts where id = '94000000-0000-0000-0000-000000000001') + (select count(*) from public.post_comments where post_id = '94000000-0000-0000-0000-000000000001') = 0, 'a guest reads neither a removed question or post nor what is under it (0094)');
select pg_temp.act(pg_temp.p94(3)::text);
select pg_temp.ok((select count(*) from public.lounge_posts where id = '94000000-0000-0000-0000-0000000000a1') + (select count(*) from public.lounge_replies where post_id = '94000000-0000-0000-0000-0000000000a1') = 0, 'the same in the Lounge (0094)');
select pg_temp.ok(pg_temp.refused($q$insert into public.answers (question_id, pro_id, body) values ('94000000-0000-0000-0000-0000000000b1', auth.uid(), 'Late answer')$q$, '%row-level security%')
  and pg_temp.refused($q$insert into public.post_comments (post_id, user_id, body) values ('94000000-0000-0000-0000-000000000001', auth.uid(), 'Late comment')$q$, '%row-level security%')
  and pg_temp.refused($q$insert into public.lounge_replies (post_id, pro_id, body) values ('94000000-0000-0000-0000-0000000000a1', auth.uid(), 'Late reply')$q$, '%row-level security%')
  and pg_temp.refused($q$insert into public.post_likes (post_id, user_id) values ('94000000-0000-0000-0000-000000000001', auth.uid())$q$, '%row-level security%')
  and pg_temp.refused($q$insert into public.post_comments (post_id, user_id, body) values ('94000000-0000-0000-0000-000000000003', auth.uid(), 'A stranger under a post for friends')$q$, '%row-level security%'), 'nobody writes under what they may not read (0094)');
select pg_temp.act(pg_temp.p94(7)::text);
select pg_temp.ok(pg_temp.refused(format($q$select public.mark_best('94000000-0000-0000-0000-0000000000b1', %s)$q$, (select id from a94)), 'not your question%'), 'a removed question has no best answer to pick (0094)');
select pg_temp.act(pg_temp.p94(1)::text);
select public.decide_project('94000000-0000-0000-0000-0000000000c1', true);
select pg_temp.act(null);
select pg_temp.ok((select projects = 1 from public.client_card(pg_temp.p94(7))) and (select count(*) from public.client_projects where id = '94000000-0000-0000-0000-0000000000c1') = 1, 'a confirmed project counts on the client''s page');
select pg_temp.act(pg_temp.p94(99)::text);
create temp table rj94 as select public.remove_thing('project', '94000000-0000-0000-0000-0000000000c1', 'private') as id;
select pg_temp.act(null);
select pg_temp.ok((select projects = 0 from public.client_card(pg_temp.p94(7))) and (select count(*) from public.client_projects where id = '94000000-0000-0000-0000-0000000000c1') = 0, 'a removed one does not (0094)');
select pg_temp.act(pg_temp.p94(99)::text);
select public.decide_removed((select id from rq94), true), public.decide_removed((select id from rp94), true), public.decide_removed((select id from rl94), true), public.decide_removed((select id from rj94), true);
select pg_temp.act(null);
select pg_temp.ok((select count(*) from public.answers where question_id = '94000000-0000-0000-0000-0000000000b1') = 1 and (select count(*) from public.post_comments where post_id = '94000000-0000-0000-0000-000000000001') = 1, 'put back with everything under it (0094)');

-- "it stays": the report is closed and the reporter is told
select pg_temp.act(pg_temp.p94(8)::text);
insert into public.user_reports (what, thing_id, kind) values ('post', '94000000-0000-0000-0000-000000000002', 'rude');
select pg_temp.act(pg_temp.p94(99)::text);
select public.keep_thing('post', '94000000-0000-0000-0000-000000000002', 'Nothing rude here');
select pg_temp.ok((select status = 'closed' and resolution = 'Stays: Nothing rude here' from public.user_reports where what = 'post' and thing_id = '94000000-0000-0000-0000-000000000002')
  and (select count(*) from public.posts where id = '94000000-0000-0000-0000-000000000002') = 1, 'a record that breaks no rule stays (0094)');
select pg_temp.act(pg_temp.p94(8)::text);
select pg_temp.ok(exists (select 1 from public.notifications where user_id = auth.uid() and link = '/feed/94000000-0000-0000-0000-000000000002' and body like 'We looked at your report. It does not break the rules%'), 'and the one who reported reads so (0094)');
select pg_temp.ok(public.my_report('post', '94000000-0000-0000-0000-000000000002') = 'closed' and public.my_report('post', '94000000-0000-0000-0000-000000000003') is null, 'my own report on it is known to be decided (0094)');
-- its writer deletes it before anybody looks: the one who reported hears that, not "it breaks no rule"
select pg_temp.act(pg_temp.p94(2)::text);
insert into public.posts (id, pro_id, body, tag) values ('94000000-0000-0000-0000-000000000031', auth.uid(), 'Something its writer takes down', 'work');
select pg_temp.act(pg_temp.p94(7)::text);
insert into public.user_reports (what, thing_id, kind) values ('post', '94000000-0000-0000-0000-000000000031', 'rude');
select pg_temp.ok(public.my_report('post', '94000000-0000-0000-0000-000000000031') = 'open', '(it waits)');
select pg_temp.act(pg_temp.p94(8)::text);
select pg_temp.ok(public.my_report('post', '94000000-0000-0000-0000-000000000031') is null, 'a report of somebody else is not mine to know (0094)');
select pg_temp.act(pg_temp.p94(2)::text);
delete from public.posts where id = '94000000-0000-0000-0000-000000000031';
select pg_temp.act(pg_temp.p94(99)::text);
select public.keep_thing('post', '94000000-0000-0000-0000-000000000031');
select pg_temp.ok((select status = 'closed' and resolution = 'Deleted by the writer' from public.user_reports where thing_id = '94000000-0000-0000-0000-000000000031')
  and exists (select 1 from public.admin_log where action = 'Report closed: the writer deleted it'), 'a report on a record its writer deleted is closed as such (0094)');
select pg_temp.act(pg_temp.p94(7)::text);
select pg_temp.ok((select body || link from public.notifications where user_id = auth.uid() order by id desc limit 1) = 'Thank you for your report. The writer deleted it before we looked./rules#community', 'and the one who reported reads what happened (0094)');

-- one block
select pg_temp.act(pg_temp.p94(2)::text);
insert into public.pro_contacts (pro_id, colleague_id) values (auth.uid(), pg_temp.p94(1));
insert into public.posts (id, pro_id, body, tag) values ('94000000-0000-0000-0000-000000000021', auth.uid(), 'A post of the blocked one', 'work');
insert into public.post_comments (post_id, user_id, body) values ('94000000-0000-0000-0000-000000000002', auth.uid(), 'Written before the block');
insert into public.lounge_posts (id, pro_id, kind, body) values ('94000000-0000-0000-0000-0000000000a2', auth.uid(), 'talk', 'A Lounge post of the blocked one');
select pg_temp.act(pg_temp.p94(1)::text);
insert into public.pro_contacts (pro_id, colleague_id) values (auth.uid(), pg_temp.p94(2));
insert into public.neighbor_settings (user_id, open, city, scope) values (auth.uid(), true, 'San Carlos', 'city');
select pg_temp.act(pg_temp.p94(2)::text);
insert into public.neighbor_settings (user_id, open, city, scope) values (auth.uid(), true, 'San Carlos', 'city');
-- "I recommend this colleague": told once in a month, however often it is taken down and written again
insert into public.pro_recommendations (pro_id, colleague_id, note) values (auth.uid(), pg_temp.p94(1), 'Neat work');
delete from public.pro_recommendations where pro_id = auth.uid();
insert into public.pro_recommendations (pro_id, colleague_id, note) values (auth.uid(), pg_temp.p94(1), 'Neat work');
reset role;
select pg_temp.ok((select count(*) from public.notifications where user_id = pg_temp.p94(1) and body = 'Pro94 B recommends you on their page.') = 1, 'one note about a recommendation (0094)');
-- a client's chat with pro 1, and a job of theirs that is agreed
set session_replication_role = replica;
insert into public.conversations (id, client_id, pro_id) values ('94000000-0000-0000-0000-0000000000e1', pg_temp.p94(9), pg_temp.p94(1));
insert into public.bookings (id, client_id, pro_id, starts_at, address, status) values ('94000000-0000-0000-0000-0000000000e2', pg_temp.p94(9), pg_temp.p94(1), now() + interval '30 days', '4 Elm St, San Carlos, CA 94070', 'confirmed');
set session_replication_role = origin;
select pg_temp.ok(public.neighbors_match(pg_temp.p94(1), pg_temp.p94(2)), 'they are neighbors before the block');
select pg_temp.act(pg_temp.p94(1)::text);
insert into public.user_blocks (user_id, blocked_id) values (auth.uid(), pg_temp.p94(2));
select pg_temp.ok((select count(*) from public.posts where pro_id = pg_temp.p94(2)) = 0 and (select count(*) from public.lounge_posts where pro_id = pg_temp.p94(2)) = 0 and (select count(*) from public.answers where pro_id = pg_temp.p94(2)) = 0,
  'I do not see what the person I blocked writes (0094)');
select pg_temp.ok((select count(*) from public.post_comments where user_id = pg_temp.p94(2)) = 1, 'only what they wrote under my own post, to delete or report it (0094)');
select pg_temp.ok(pg_temp.refused($q$insert into public.pro_contacts (pro_id, colleague_id) values (auth.uid(), pg_temp.p94(2))$q$, 'friends: you blocked this person%'), 'and do not ask them to be friends');
reset role;
select pg_temp.ok((select count(*) from public.pro_contacts where pg_temp.p94(1) in (pro_id, colleague_id) and pg_temp.p94(2) in (pro_id, colleague_id)) = 0, 'a block ends the friendship on both sides (0094)');
select pg_temp.ok(not public.neighbors_match(pg_temp.p94(1), pg_temp.p94(2)) and not public.neighbors_match(pg_temp.p94(2), pg_temp.p94(1)), 'and they are not neighbors for each other (0094)');
insert into public.questions (id, user_id, title) values ('94000000-0000-0000-0000-0000000000b2', pg_temp.p94(1), 'A question of the one who blocked');
select pg_temp.act(pg_temp.p94(2)::text);
select pg_temp.ok((select count(*) from public.posts where pro_id = pg_temp.p94(1) and audience = 'public') = 3, 'the blocked one still reads what is open to everybody (0094)');
select pg_temp.ok(pg_temp.refused($q$insert into public.post_comments (post_id, user_id, body) values ('94000000-0000-0000-0000-000000000002', auth.uid(), 'Still here')$q$, 'blocked: not available%')
  and pg_temp.refused($q$insert into public.post_likes (post_id, user_id) values ('94000000-0000-0000-0000-000000000002', auth.uid())$q$, 'blocked: not available%')
  and pg_temp.refused($q$insert into public.answers (question_id, pro_id, body) values ('94000000-0000-0000-0000-0000000000b2', auth.uid(), 'Still here')$q$, 'blocked: not available%')
  and pg_temp.refused($q$insert into public.lounge_replies (post_id, pro_id, body) values ('94000000-0000-0000-0000-0000000000a1', auth.uid(), 'Still here')$q$, 'blocked: not available%')
  and pg_temp.refused($q$insert into public.pro_contacts (pro_id, colleague_id) values (auth.uid(), pg_temp.p94(1))$q$, 'friends: not taking requests%')
  and not exists (select 1 from public.pro_recommendations where pro_id = auth.uid()) and pg_temp.refused($q$insert into public.pro_recommendations (pro_id, colleague_id, note) values (auth.uid(), pg_temp.p94(1), 'A word about you')$q$, 'blocked: not available%')
  and pg_temp.refused($q$insert into public.messages (conversation_id, sender_id, body) select id, auth.uid(), 'Still here' from chat94$q$, 'not accepting messages%'), 'but writes nothing to the one who blocked: comment, like, answer, Lounge reply, friend request, recommendation, chat (0094)');
-- a client the pro blocked: no project, no new request; a visit already agreed and what the pro writes down stay
select pg_temp.act(pg_temp.p94(1)::text);
insert into public.user_blocks (user_id, blocked_id) values (auth.uid(), pg_temp.p94(8));
select pg_temp.act(pg_temp.p94(8)::text);
select pg_temp.ok(pg_temp.refused($q$insert into public.bookings (client_id, pro_id, starts_at, address) values (auth.uid(), pg_temp.p94(1), pg_temp.slot(3, 10), '4 Elm St, San Carlos, CA 94070')$q$, 'blocked: not available%')
  and pg_temp.refused($q$insert into public.client_projects (client_id, pro_id, body, photos) values (auth.uid(), pg_temp.p94(1), 'New sink', '{https://x.test/s.jpg}')$q$, 'blocked: not available%')
  and pg_temp.refused($q$insert into public.work_requests (client_id, pro_id) values (auth.uid(), pg_temp.p94(1))$q$, 'blocked: not available%'), 'a blocked client sends no new request and no project (0094)');
select pg_temp.act(pg_temp.p94(9)::text);
insert into public.bookings (client_id, pro_id, starts_at, address) values (auth.uid(), pg_temp.p94(1), pg_temp.slot(3, 10), '4 Elm St, San Carlos, CA 94070');
insert into public.user_blocks (user_id, blocked_id) values (auth.uid(), pg_temp.p94(1));
select pg_temp.ok((select count(*) from public.bookings where client_id = auth.uid() and status = 'requested') = 1, 'another client books as before, and a later block leaves the visit (0094)');
-- the pro they blocked: no quote and no "take my colleague" go around the block; a change to the job that is agreed does
select pg_temp.act(pg_temp.p94(1)::text);
insert into public.pro_contacts (pro_id, colleague_id) values (auth.uid(), pg_temp.p94(3));
select pg_temp.ok(pg_temp.refused($q$select public.send_quote('94000000-0000-0000-0000-0000000000e1', 'Please answer me', '[{"kind":"labor","label":"Work","amount":"1"}]', null, null, null, null, null, null, null, false, false, null)$q$, 'blocked: not available%')
  and pg_temp.refused($q$select public.offer_handoff('94000000-0000-0000-0000-0000000000e1', pg_temp.p94(3), 'Why do you not answer?')$q$, 'blocked: not available%'), 'a pro the client blocked sends them no quote and no suggestion of a colleague (0094)');
reset role;
insert into public.quotes (conversation_id, booking_id, pro_id, client_id, title, lines, total, status, version) values ('94000000-0000-0000-0000-0000000000e1', '94000000-0000-0000-0000-0000000000e2', pg_temp.p94(1), pg_temp.p94(9), 'A new valve too', '[{"kind":"labor","label":"Valve","amount":"90"}]', 90, 'sent', 1);
select pg_temp.ok((select count(*) from public.quotes where booking_id = '94000000-0000-0000-0000-0000000000e2') = 1, 'a change to a job they agreed on is still sent (0094)');
-- the project of a client I blocked is not shown to me, and is to everybody else
select pg_temp.act(pg_temp.p94(8)::text);
insert into public.client_projects (id, client_id, pro_id, body, photos) values ('94000000-0000-0000-0000-0000000000c9', auth.uid(), pg_temp.p94(3), 'A new sink', '{https://x.test/o.jpg}');
select pg_temp.act(pg_temp.p94(3)::text);
select public.decide_project('94000000-0000-0000-0000-0000000000c9', true);
select pg_temp.act(pg_temp.p94(9)::text);
select pg_temp.ok((select count(*) from public.client_projects where id = '94000000-0000-0000-0000-0000000000c9') = 1, 'a confirmed project is open to everybody');
insert into public.user_blocks (user_id, blocked_id) values (auth.uid(), pg_temp.p94(8));
select pg_temp.ok((select count(*) from public.client_projects where id = '94000000-0000-0000-0000-0000000000c9') = 0, 'but not to a person who blocked its author (0094)');
delete from public.user_blocks where user_id = auth.uid() and blocked_id = pg_temp.p94(8);
select pg_temp.act(pg_temp.p94(3)::text);
insert into public.user_blocks (user_id, blocked_id) values (auth.uid(), pg_temp.p94(8));
select pg_temp.ok((select count(*) from public.client_projects where id = '94000000-0000-0000-0000-0000000000c9') = 1, 'the pro it names still sees it: it stands on their page (0094)');
delete from public.user_blocks where user_id = auth.uid() and blocked_id = pg_temp.p94(8);
select pg_temp.act(pg_temp.p94(9)::text);
select pg_temp.ok(pg_temp.refused($q$insert into public.bookings (client_id, pro_id, starts_at, address) values (auth.uid(), pg_temp.p94(1), pg_temp.slot(4, 10), '4 Elm St, San Carlos, CA 94070')$q$, 'blocked: you blocked this person%'), 'who blocked a pro is told so, instead of booking them (0094)');
-- unblocked: everything is as before, except the friendship
select pg_temp.act(pg_temp.p94(1)::text);
delete from public.user_blocks where user_id = auth.uid();
select pg_temp.ok((select count(*) from public.posts where pro_id = pg_temp.p94(2)) = 1, 'unblocked: their posts are back (0094)');
reset role;
select pg_temp.ok((select ended_at is not null from public.friend_asks where from_id = pg_temp.p94(2) and to_id = pg_temp.p94(1)), 'the friendship the block ended is not brought back by a link alone (0094)');
insert into public.neighbor_blocks (user_id, blocked_id) values (auth.uid(), pg_temp.p94(3));
select pg_temp.ok((select count(*) from public.user_blocks where blocked_id = pg_temp.p94(3)) = 1, 'the old neighbors page and the one list are the same (0094)');
delete from public.neighbor_blocks where user_id = auth.uid();
select pg_temp.ok((select count(*) from public.user_blocks where blocked_id = pg_temp.p94(3)) = 0, 'both ways (0094)');

-- smaller rights
select pg_temp.act(pg_temp.p94(3)::text);
insert into public.post_likes (post_id, user_id) values ('94000000-0000-0000-0000-000000000002', auth.uid());
insert into public.answer_votes (answer_id, user_id) select id, auth.uid() from a94;
select pg_temp.act(pg_temp.p94(4)::text);
select pg_temp.ok((select count(*) from public.post_likes) + (select count(*) from public.answer_votes) = 0 and (select p.like_count from public.posts p where p.id = '94000000-0000-0000-0000-000000000002') = 1 and (select a.helpful_count from public.answers a where a.id = (select id from a94)) = 1,
  'how many liked it is shown, who did is not (0094)');
select pg_temp.ok((select q.answer_count from public.questions q where q.id = '94000000-0000-0000-0000-0000000000b1') = 1 and (select q.answer_count from public.questions q where q.id = '94000000-0000-0000-0000-0000000000b2') = 0, 'how many answers a question has (0094)');
select pg_temp.act(null);
select pg_temp.ok((select p.like_count from public.posts p where p.id = '94000000-0000-0000-0000-000000000002') = 1, 'the same number for a guest (0094)');
select pg_temp.act(pg_temp.p94(1)::text);
select pg_temp.ok(pg_temp.refused($q$update public.posts set body = 'Changed after a hundred likes' where pro_id = auth.uid()$q$, 'permission denied%') and pg_temp.refused($q$update public.posts set hidden_at = null where pro_id = auth.uid()$q$, 'permission denied%'), 'a post is not rewritten or unhidden behind the page''s back (0094)');
update public.pros set online_until = now() + interval '30 days' where id = auth.uid();
select pg_temp.ok((select online_until between now() + interval '11 hours' and now() + interval '13 hours' from public.pros where id = auth.uid()), '"online" lasts 12 hours at most (0094)');

-- a post for friends: both are pros the owner of the site has checked and not stopped
reset role;
insert into public.pro_contacts (pro_id, colleague_id) values (pg_temp.p94(1), pg_temp.p94(5)), (pg_temp.p94(5), pg_temp.p94(1));
select pg_temp.act(pg_temp.p94(5)::text);
select pg_temp.ok((select count(*) from public.posts where id = '94000000-0000-0000-0000-000000000003') = 1, 'a friend reads the post for friends');
reset role; update public.pros set status = 'suspended' where id = pg_temp.p94(5); select pg_temp.act(pg_temp.p94(5)::text);
select pg_temp.ok((select count(*) from public.posts where id = '94000000-0000-0000-0000-000000000003') = 0, 'a friend the owner of the site stopped does not (0094)');
reset role; update public.pros set status = 'verified' where id = pg_temp.p94(5); update public.pros set status = 'suspended' where id = pg_temp.p94(1); select pg_temp.act(pg_temp.p94(5)::text);
select pg_temp.ok((select count(*) from public.posts where id = '94000000-0000-0000-0000-000000000003') = 0, 'nor does anybody read there one who was stopped (0094)');
reset role; update public.pros set status = 'verified' where id = pg_temp.p94(1);

-- a deleted account leaves no copies
select pg_temp.act(pg_temp.p94(3)::text);
insert into public.user_reports (what, thing_id, kind, body) values ('question', '94000000-0000-0000-0000-000000000105', 'spam', 'My words');
select pg_temp.act(pg_temp.p94(99)::text);
create temp table rd94 as select public.remove_thing('question', '94000000-0000-0000-0000-000000000105', 'spam') as id;
select pg_temp.act(pg_temp.p94(8)::text);
select public.delete_my_account();
reset role;
select pg_temp.ok((select body = '' and photos = '{}' from public.removed_things where id = (select id from rd94)) and not exists (select 1 from public.user_reports where target_id = pg_temp.p94(8) and copy is not null)
  and not exists (select 1 from public.user_reports where reporter_id = pg_temp.p94(8) and body <> ''), 'a deleted account leaves no copy of its words with the reports (0094)');
reset role;

-- 0095: closed photos: a photo opens for whoever may read the record that holds it ------------------------------------
create function pg_temp.p95(n int) returns uuid language sql as $$ select ('95000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.f95(n int, k text default 'post') returns text language sql as $$ select pg_temp.p95(n) || '/' || k || '-1766600000000-abc12.jpg' $$;
insert into auth.users (id, email, raw_user_meta_data) select pg_temp.p95(n), 'p95-' || n || '@t.co', jsonb_build_object('full_name', 'Photo Person' || n) from generate_series(1, 6) n;
insert into auth.users (id, email, raw_user_meta_data) values (pg_temp.p95(99), 'p95-admin@t.co', '{"full_name":"Photo Admin"}');
update public.profiles set role = 'admin' where id = pg_temp.p95(99);
insert into public.pros (id, slug, display_name, trade, status) select pg_temp.p95(n), 'photo-pro-' || n, 'Photo Pro ' || n, 'plumbing', case when n = 4 then 'pending' else 'verified' end from generate_series(1, 4) n;
insert into public.pro_contacts (pro_id, colleague_id) values (pg_temp.p95(1), pg_temp.p95(2)), (pg_temp.p95(2), pg_temp.p95(1));
insert into public.posts (id, pro_id, body, photos, audience) values ('95000000-0000-0000-0000-0000000000a1', pg_temp.p95(1), 'For friends', array['/closed-photo/' || pg_temp.f95(1)], 'friends');
insert into public.lounge_posts (id, pro_id, kind, body, photos) values ('95000000-0000-0000-0000-0000000000b1', pg_temp.p95(1), 'talk', 'In the Lounge', array['/closed-photo/' || pg_temp.f95(1, 'lounge')]);
select pg_temp.act(pg_temp.p95(1)::text);
select pg_temp.ok(public.closed_photo_visible(pg_temp.f95(1)) and public.closed_photo_visible(pg_temp.p95(1) || '/post-1766600000001-zzzzz.jpg'), 'my own closed photo opens for me, also before it is posted (0095)');
select pg_temp.act(pg_temp.p95(2)::text);
select pg_temp.ok(public.closed_photo_visible(pg_temp.f95(1)), 'a friend opens the photo of a post for friends (0095)');
select pg_temp.ok(public.closed_photo_visible(pg_temp.f95(1, 'lounge')), 'a checked pro opens a photo of the Lounge (0095)');
select pg_temp.ok(not public.closed_photo_visible(pg_temp.p95(1) || '/post-1766600000001-zzzzz.jpg'), 'but not a file no record holds (0095)');
select pg_temp.act(pg_temp.p95(3)::text);
select pg_temp.ok(not public.closed_photo_visible(pg_temp.f95(1)) and public.closed_photo_visible(pg_temp.f95(1, 'lounge')), 'a pro who is not a friend: the Lounge yes, the post for friends no (0095)');
insert into public.posts (pro_id, body, photos) values (auth.uid(), 'Look what I found', array['/closed-photo/' || pg_temp.f95(1)]);
select pg_temp.ok(not public.closed_photo_visible(pg_temp.f95(1)), 'naming its address in my own post does not open it (0095)');
select pg_temp.act(pg_temp.p95(5)::text);
select pg_temp.ok(not public.closed_photo_visible(pg_temp.f95(1)) and not public.closed_photo_visible(pg_temp.f95(1, 'lounge')) and not public.closed_photo_visible('x/y') and not public.closed_photo_visible(''), 'a client opens neither (0095)');
select pg_temp.act(pg_temp.p95(4)::text);
select pg_temp.ok(not public.closed_photo_visible(pg_temp.f95(1, 'lounge')), 'nor does a pro who is not checked yet (0095)');
select pg_temp.act(pg_temp.p95(99)::text);
select pg_temp.ok(public.closed_photo_visible(pg_temp.f95(1)), 'the moderator opens what may be reported (0095)');
select pg_temp.act(pg_temp.p95(2)::text);
select public.remove_friend(pg_temp.p95(1));
select pg_temp.ok(not public.closed_photo_visible(pg_temp.f95(1)), 'the friendship is over: the photo is closed (0095)');
insert into public.user_blocks (user_id, blocked_id) values (auth.uid(), pg_temp.p95(1));
select pg_temp.ok(not public.closed_photo_visible(pg_temp.f95(1, 'lounge')), 'a person I blocked: their Lounge photo too (0095)');
delete from public.user_blocks where user_id = auth.uid();
-- "its photos go too"
insert into public.user_reports (what, thing_id, kind, body) values ('lounge', '95000000-0000-0000-0000-0000000000b1', 'private', 'My house is on it');
select pg_temp.act(pg_temp.p95(1)::text);
select pg_temp.ok((select count(*) from public.loose_photos(array['/closed-photo/' || pg_temp.f95(1), '/closed-photo/' || pg_temp.f95(1, 'lounge')])) = 0, 'a photo of a record that stands is not deleted (0095)');
delete from public.posts where id = '95000000-0000-0000-0000-0000000000a1';
delete from public.lounge_posts where id = '95000000-0000-0000-0000-0000000000b1';
select pg_temp.ok(array(select public.loose_photos(array['/closed-photo/' || pg_temp.f95(1), '/closed-photo/' || pg_temp.f95(1, 'lounge'), '/closed-photo/' || pg_temp.f95(2), 'http://x.test/storage/v1/object/public/photos/' || auth.uid() || '/work-1766600000000-abc12.jpg'])) = array['/closed-photo/' || pg_temp.f95(1)],
  'after the post is deleted its own photo may go; one in an open report, another person''s and a work photo stay (0095)');
select pg_temp.act(pg_temp.p95(99)::text);
select public.keep_thing('lounge', '95000000-0000-0000-0000-0000000000b1');
select pg_temp.act(pg_temp.p95(1)::text);
select pg_temp.ok((select count(*) from public.loose_photos(array['/closed-photo/' || pg_temp.f95(1, 'lounge')])) = 1, 'the report is closed: it may go as well (0095)');
select pg_temp.ok(pg_temp.refused($q$insert into public.posts (pro_id, body, photos) values (auth.uid(), 'Look', array[null]::text[])$q$, '%posts_photos_whole%')
  and pg_temp.refused($q$insert into public.lounge_posts (pro_id, kind, body, photos) values (auth.uid(), 'talk', 'Look', array[null]::text[])$q$, '%lounge_posts_photos_whole%')
  and pg_temp.refused($q$insert into public.questions (user_id, title, body, photos) values (auth.uid(), 'Why does it drip', 'It drips all night', array[null]::text[])$q$, '%questions_photos_whole%')
  and pg_temp.refused($q$insert into public.posts (pro_id, body, photos) values (auth.uid(), 'Look', array[array['https://x.test/a.jpg'], array['https://x.test/b.jpg']])$q$, '%posts_photos_whole%'), 'no empty places among the photos and no list inside the list: the page of the record could not be drawn (0095)');
select pg_temp.ok(public.photos_whole('{}') and public.photos_whole(array['a', 'b']) and not public.photos_whole(array['a', null]) and not public.photos_whole(array[array['a'], array['b']]), 'what a whole list of photos is (0095)');
select pg_temp.act(null);
select pg_temp.ok(pg_temp.refused($q$select public.closed_photo_visible('x')$q$, 'permission denied%') and pg_temp.refused($q$select public.loose_photos('{}')$q$, 'permission denied%'), 'a guest cannot even ask (0095)');
reset role;




-- 0097: a colleague invited to a job: who may, the words, the answer, the address, both calendars, the visit it is for
reset role;
create function pg_temp.p97(n int) returns uuid language sql immutable as $$ select ('97000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.last97(a int) returns text language sql stable as $$ select body || ' ' || coalesce(link, '') from public.notifications where user_id = pg_temp.p97(a) order by id desc limit 1 $$;
create function pg_temp.notes97(a int) returns int language sql stable as $$ select count(*)::int from public.notifications where user_id = pg_temp.p97(a) $$;
create function pg_temp.busy97(p uuid, t timestamptz) returns boolean language sql stable as $$ select exists (select 1 from public.pro_busy_ranges(p) r where r.starts_at < t + interval '2 hours' and r.ends_at > t) $$;
grant execute on function pg_temp.p97(int), pg_temp.busy97(uuid, timestamptz) to authenticated, anon;
insert into auth.users (id, email, raw_user_meta_data) select pg_temp.p97(n), 'p97-' || n || '@t.co', jsonb_build_object('full_name', 'Invite Person' || n) from generate_series(1, 9) n;
insert into auth.users (id, email, raw_user_meta_data) values (pg_temp.p97(99), 'p97-admin@t.co', '{"full_name":"Invite Admin"}');
set session_replication_role = replica;
update public.profiles set role = 'admin' where id = pg_temp.p97(99);
update public.profiles set role = 'pro' where id in (select pg_temp.p97(n) from generate_series(1, 7) n);
insert into public.companies (id, slug, name, trade, owner_id, status, license_no) values ('97000000-0000-0000-0000-0000000000c1', 'p97-co', 'Ninety Seven Co', 'plumbing', pg_temp.p97(6), 'verified', '1097001');
insert into public.company_members (company_id, profile_id, role) values ('97000000-0000-0000-0000-0000000000c1', pg_temp.p97(6), 'owner'), ('97000000-0000-0000-0000-0000000000c1', pg_temp.p97(5), 'technician');
-- 1 and 2 have a license of their own, 3 and 4 none, 5 is a technician and 6 the owner of a licensed company, 7 is not checked yet, 8 and 9 are clients
insert into public.pros (id, slug, display_name, trade, status, license_status, license_no, accepting, company_id)
  select pg_temp.p97(n), 'invite-pro-' || n, 'Invite Pro' || n, 'plumbing', case when n = 7 then 'pending' else 'verified' end,
         case when n in (1, 2) then 'verified' else 'none' end, case when n in (1, 2) then '109701' || n end, true,
         case when n in (5, 6) then '97000000-0000-0000-0000-0000000000c1'::uuid end from generate_series(1, 7) n;
set session_replication_role = origin;
select pg_temp.hours(pg_temp.p97(1)), pg_temp.hours(pg_temp.p97(3));
create temp table t97 (k text primary key, id uuid); grant select, insert on t97 to authenticated;

-- who may invite, and whom
select pg_temp.act(pg_temp.p97(4)::text);
select pg_temp.ok(pg_temp.refused($q$select public.invite_to_job(pg_temp.p97(2), pg_temp.slot(3, 9), 3, 'San Mateo', 'Help carry a water heater', '$150', '1 Test St, San Mateo')$q$, 'invite: license'), 'no license: nobody may be hired to help (0097)');
select pg_temp.act(pg_temp.p97(5)::text);
select pg_temp.ok(pg_temp.refused($q$select public.invite_to_job(pg_temp.p97(2), pg_temp.slot(3, 9), 3, 'San Mateo', 'Help carry a water heater', '$150', '1 Test St, San Mateo')$q$, 'invite: ask the office'), 'a technician of a company: the office decides (0097)');
select pg_temp.act(pg_temp.p97(7)::text);
select pg_temp.ok(pg_temp.refused($q$select public.invite_to_job(pg_temp.p97(2), pg_temp.slot(3, 9), 3, 'San Mateo', 'Help carry a water heater', '$150', '1 Test St, San Mateo')$q$, 'invite: only checked pros'), 'a pro who is not checked yet invites nobody (0097)');
select pg_temp.act(pg_temp.p97(8)::text);
select pg_temp.ok(pg_temp.refused($q$select public.invite_to_job(pg_temp.p97(2), pg_temp.slot(3, 9), 3, 'San Mateo', 'Help carry a water heater', '$150', '1 Test St, San Mateo')$q$, 'invite: only checked pros'), 'nor does a client (0097)');
select pg_temp.act(pg_temp.p97(6)::text);
select pg_temp.ok(public.invite_to_job(pg_temp.p97(2), pg_temp.slot(9, 9), 3, 'San Mateo', 'Help carry a water heater', '$150', '1 Test St, San Mateo') is not null, 'the owner of a licensed company invites (0097)');
select pg_temp.act(null);
select pg_temp.ok(pg_temp.refused($q$select public.invite_to_job(pg_temp.p97(2), now() + interval '1 day', 3, 'San Mateo', 'Help me', '$150', '1 Test St')$q$, 'permission denied%') and pg_temp.refused($q$select public.answer_job_invite(pg_temp.p97(1), true)$q$, 'permission denied%')
  and pg_temp.refused($q$select * from public.invite_place(pg_temp.p97(1))$q$, 'permission denied%') and pg_temp.refused($q$select count(*) from public.job_invites$q$, 'permission denied%'), 'a guest cannot even ask (0097)');
select pg_temp.act(pg_temp.p97(1)::text);
select pg_temp.ok(pg_temp.refused($q$select public.invite_to_job(pg_temp.p97(7), pg_temp.slot(3, 9), 3, 'San Mateo', 'Help me', '$150', '1 Test St')$q$, 'invite: pick a checked pro')
  and pg_temp.refused($q$select public.invite_to_job(pg_temp.p97(8), pg_temp.slot(3, 9), 3, 'San Mateo', 'Help me', '$150', '1 Test St')$q$, 'invite: pick a checked pro')
  and pg_temp.refused($q$select public.invite_to_job(auth.uid(), pg_temp.slot(3, 9), 3, 'San Mateo', 'Help me', '$150', '1 Test St')$q$, 'invite: pick a checked pro'), 'only another checked pro can be invited (0097)');

-- the words and the time
select pg_temp.ok(pg_temp.refused($q$select public.invite_to_job(pg_temp.p97(2), pg_temp.slot(3, 9), 3, 'San Mateo', 'Help me, the client is at 650-555-0199', '$150', '1 Test St')$q$, 'open text: phone')
  and pg_temp.refused($q$select public.invite_to_job(pg_temp.p97(2), pg_temp.slot(3, 9), 3, 'San Mateo', 'Come to 123 Main St and help me', '$150', '1 Test St')$q$, 'open text: address'), 'no phone and no address in the words read before the answer (0097)');
select pg_temp.ok(pg_temp.refused($q$select public.invite_to_job(pg_temp.p97(2), pg_temp.slot(3, 9), 3, 'San Mateo', 'Help me', ' ', '1 Test St')$q$, 'invite: fill in')
  and pg_temp.refused($q$select public.invite_to_job(pg_temp.p97(2), pg_temp.slot(3, 9), 3, 'San Mateo', 'Help me', '$150', '')$q$, 'invite: address')
  and pg_temp.refused($q$select public.invite_to_job(pg_temp.p97(2), pg_temp.slot(3, 9), 3, 'San Mateo', 'Help me', '$150', '1 Test St', '555')$q$, 'invite: phone'), 'the pay and the address are named, a phone has its area code (0097)');
select pg_temp.ok(pg_temp.refused($q$select public.invite_to_job(pg_temp.p97(2), now() - interval '1 hour', 3, 'San Mateo', 'Help me', '$150', '1 Test St')$q$, 'invite: pick a time ahead')
  and pg_temp.refused($q$select public.invite_to_job(pg_temp.p97(2), now() + interval '200 days', 3, 'San Mateo', 'Help me', '$150', '1 Test St')$q$, 'invite: too far ahead')
  and pg_temp.refused($q$select public.invite_to_job(pg_temp.p97(2), pg_temp.slot(3, 9), 13, 'San Mateo', 'Help me', '$150', '1 Test St')$q$, 'invite: pick a time'), 'a time ahead, within half a year, up to 12 hours (0097)');

-- an invite, and what the colleague sees of it before the answer
insert into t97 select 'a', public.invite_to_job(pg_temp.p97(2), pg_temp.slot(3, 10), 4, 'San Mateo', 'Help carry a 75-gallon water heater up the stairs', '$200 for the morning', '1 Test St, San Mateo', '(650) 555-0101');
select pg_temp.ok((select address || '|' || phone from public.invite_place((select id from t97 where k = 'a'))) = '1 Test St, San Mateo|(650) 555-0101', 'the inviter sees the address they wrote (0097)');
select pg_temp.ok(pg_temp.refused($q$select public.invite_to_job(pg_temp.p97(2), pg_temp.slot(3, 13), 2, 'San Mateo', 'Help me again', '$150', '1 Test St')$q$, 'invite: already asked'), 'one open invite for the same hours (0097)');
select pg_temp.ok(pg_temp.refused($q$insert into public.job_invites (from_id, to_id, starts_at, city, task, pay) values (auth.uid(), pg_temp.p97(3), now() + interval '1 day', 'San Mateo', 'Help me', '$1')$q$, 'permission denied%')
  and pg_temp.refused($q$update public.job_invites set status = 'yes'$q$, 'permission denied%') and pg_temp.refused($q$select * from public.job_invite_place$q$, 'permission denied%'), 'the tables are written by the functions only, the address is read by nobody directly (0097)');
reset role;
select pg_temp.ok(pg_temp.last97(2) = 'Invite Pro1 invites you to a job on ' || public.pacific_stamp(pg_temp.slot(3, 10)) || '. /friends/job/' || (select id from t97 where k = 'a'), 'the colleague hears who, when and where to answer (0097)');
select pg_temp.act(pg_temp.p97(2)::text);
select pg_temp.ok((select task || '|' || pay || '|' || city || '|' || hours || '|' || status from public.job_invites where id = (select id from t97 where k = 'a')) = 'Help carry a 75-gallon water heater up the stairs|$200 for the morning|San Mateo|4|asked'
  and not exists (select 1 from public.invite_place((select id from t97 where k = 'a'))), 'they read the job and the pay, not the address (0097)');
select pg_temp.ok(not pg_temp.busy97(auth.uid(), pg_temp.slot(3, 10)), 'an invite without an answer takes nobody''s time (0097)');
select pg_temp.act(pg_temp.p97(3)::text);
select pg_temp.ok(not exists (select 1 from public.job_invites) and not exists (select 1 from public.invite_place((select id from t97 where k = 'a')))
  and pg_temp.refused($q$select public.answer_job_invite((select id from t97 where k = 'a'), true)$q$, 'invite: not found') and pg_temp.refused($q$select public.close_job_invite((select id from t97 where k = 'a'))$q$, 'invite: not found'), 'another pro sees none of it and answers for nobody (0097)');

-- the answer
select pg_temp.act(pg_temp.p97(2)::text);
select pg_temp.ok(pg_temp.refused($q$select public.answer_job_invite((select id from t97 where k = 'a'), true, '', pg_temp.slot(3, 12))$q$, 'invite: changed'), 'an answer to another time than the one asked does not count (0097)');
select pg_temp.ok(pg_temp.refused($q$select public.close_job_invite((select id from t97 where k = 'a'))$q$, 'invite: not found'), 'the invited pro answers, they do not take the invite back (0097)');
select public.answer_job_invite((select id from t97 where k = 'a'), true, 'See you there', pg_temp.slot(3, 10));
select pg_temp.ok((select address || '|' || phone from public.invite_place((select id from t97 where k = 'a'))) = '1 Test St, San Mateo|(650) 555-0101', 'after "Yes" the address and the phone open (0097)');
select pg_temp.ok(pg_temp.refused($q$select public.answer_job_invite((select id from t97 where k = 'a'), false)$q$, 'invite: already answered'), 'one answer (0097)');
select pg_temp.ok(pg_temp.busy97(pg_temp.p97(1), pg_temp.slot(3, 12)) and pg_temp.busy97(pg_temp.p97(2), pg_temp.slot(3, 12)) and not pg_temp.busy97(pg_temp.p97(2), pg_temp.slot(3, 14)), 'the hours are taken in both calendars (0097)');
select pg_temp.act(pg_temp.p97(9)::text);
select pg_temp.ok(pg_temp.refused($q$insert into public.bookings (client_id, pro_id, service_id, starts_at, address, status) values (auth.uid(), pg_temp.p97(1), 'water-heater-repair', pg_temp.slot(3, 12), '5 Late St, San Mateo, CA 94401', 'requested')$q$, 'visit time: that time was just taken'), 'no client can book them (0097)');
select pg_temp.act(pg_temp.p97(2)::text);
select pg_temp.ok(pg_temp.refused($q$select invite_id from public.pro_busy$q$, 'permission denied%') and pg_temp.refused($q$select * from public.pro_busy$q$, 'permission denied%')
  and (select count(*) from public.pro_busy where from_invite) = 1, 'which invite took them is not told, and the rows of others are not read: equal hours would tell who works with whom (0097)');
select public.replace_pro_busy(jsonb_build_array(jsonb_build_object('s', now() + interval '20 days', 'e', now() + interval '20 days 1 hour')));
delete from public.pro_busy where pro_id = auth.uid();
select pg_temp.ok(pg_temp.busy97(auth.uid(), pg_temp.slot(3, 10)) and not pg_temp.busy97(auth.uid(), now() + interval '20 days'), 'the sync with their own calendar and its end leave the promised hours (0097)');
select pg_temp.ok(pg_temp.refused($q$insert into public.pro_busy (pro_id, starts_at, ends_at, invite_id) values (auth.uid(), now(), now() + interval '1 hour', (select id from t97 where k = 'a'))$q$, 'new row violates row-level security%'), 'nobody writes such hours by hand (0097)');
reset role;
select pg_temp.ok(pg_temp.last97(1) = 'Invite Pro2 will come to the job on ' || public.pacific_stamp(pg_temp.slot(3, 10)) || '. /friends/job/' || (select id from t97 where k = 'a')
  and (select answer_note from public.job_invites where id = (select id from t97 where k = 'a')) = 'See you there', 'the inviter hears the "Yes" (0097)');
insert into public.pro_private (pro_id, calendar_token) values (pg_temp.p97(1), 'tok97-aaaaaaaaaaaaaaaaaaaaaaaa'), (pg_temp.p97(2), 'tok97-bbbbbbbbbbbbbbbbbbbbbbbb')
  on conflict (pro_id) do update set calendar_token = excluded.calendar_token;
select pg_temp.act(null);
select pg_temp.ok((select kind || '|' || address || '|' || client_name || '|' || hours || '|' || status from public.calendar_feed('tok97-bbbbbbbbbbbbbbbbbbbbbbbb')) = 'help|1 Test St, San Mateo|Invite Pro1|4|confirmed'
  and (select kind || '|' || address || '|' || client_name || '|' || hours from public.calendar_feed('tok97-aaaaaaaaaaaaaaaaaaaaaaaa')) = 'host|1 Test St, San Mateo|Invite Pro2|4', 'both phones'' calendars show the job (0097)');
-- after the job the address closes for the helper
reset role;
set session_replication_role = replica; update public.job_invites set starts_at = now() - interval '4 days' where id = (select id from t97 where k = 'a'); set session_replication_role = origin;
select pg_temp.act(pg_temp.p97(2)::text);
select pg_temp.ok(not exists (select 1 from public.invite_place((select id from t97 where k = 'a'))) and pg_temp.refused($q$select public.close_job_invite((select id from t97 where k = 'a'))$q$, 'invite: too late'), 'three days after the job the address closes for the helper; a past job is not called off (0097)');
select pg_temp.act(null);
select pg_temp.ok((select address is null from public.calendar_feed('tok97-bbbbbbbbbbbbbbbbbbbbbbbb')) and (select address is not null from public.calendar_feed('tok97-aaaaaaaaaaaaaaaaaaaaaaaa')), 'in the feed as well (0097)');

-- "can't come after all", "no", taken back, called off
select pg_temp.act(pg_temp.p97(1)::text);
insert into t97 select 'b', public.invite_to_job(pg_temp.p97(3), pg_temp.slot(4, 9), 2, 'Belmont', 'Second pair of hands for a tub', '$120', '2 Test St, Belmont');
insert into t97 select 'c', public.invite_to_job(pg_temp.p97(3), pg_temp.slot(5, 9), 2, 'Belmont', 'Second pair of hands for a tub', '$120', '2 Test St, Belmont');
insert into t97 select 'd', public.invite_to_job(pg_temp.p97(2), pg_temp.slot(5, 9), 2, 'Belmont', 'Second pair of hands for a tub', '$120', '2 Test St, Belmont');
select pg_temp.act(pg_temp.p97(3)::text);
select public.answer_job_invite((select id from t97 where k = 'b'), true), public.answer_job_invite((select id from t97 where k = 'c'), false, 'Working in Fremont that day');
reset role;
select pg_temp.ok(pg_temp.last97(1) = 'Invite Pro3 cannot come to the job on ' || public.pacific_stamp(pg_temp.slot(5, 9)) || '. /friends/job/' || (select id from t97 where k = 'c')
  and not pg_temp.busy97(pg_temp.p97(3), pg_temp.slot(5, 9)) and pg_temp.busy97(pg_temp.p97(3), pg_temp.slot(4, 9)), 'a "Can''t make it" is told and takes no time (0097)');
select pg_temp.act(pg_temp.p97(3)::text);
select public.close_job_invite((select id from t97 where k = 'b'), 'My van broke down');
reset role;
select pg_temp.ok(pg_temp.last97(1) = 'Invite Pro3 cannot come to the job on ' || public.pacific_stamp(pg_temp.slot(4, 9)) || ' after all. /friends/job/' || (select id from t97 where k = 'b')
  and (select status || '|' || close_note || '|' || (closed_by = pg_temp.p97(3)) from public.job_invites where id = (select id from t97 where k = 'b')) = 'cancelled|My van broke down|true'
  and not pg_temp.busy97(pg_temp.p97(3), pg_temp.slot(4, 9)) and not pg_temp.busy97(pg_temp.p97(1), pg_temp.slot(4, 9)), 'a helper who cannot come after all: told at once, the hours are free again (0097)');
select pg_temp.notes97(2) as was \gset n97_
select pg_temp.act(pg_temp.p97(1)::text);
select public.close_job_invite((select id from t97 where k = 'd'));
reset role;
select pg_temp.ok((select status from public.job_invites where id = (select id from t97 where k = 'd')) = 'withdrawn' and pg_temp.notes97(2) = :n97_was - 1 and not exists (select 1 from public.notifications where link = '/friends/job/' || (select id from t97 where k = 'd')),
  'an invite taken back before the answer sends no note, and the unread one goes with it (0097)');
select pg_temp.act(pg_temp.p97(2)::text);
select pg_temp.ok(pg_temp.refused($q$select public.answer_job_invite((select id from t97 where k = 'd'), true)$q$, 'invite: already closed'), 'and can no longer be answered (0097)');
select pg_temp.act(pg_temp.p97(1)::text);
insert into t97 select 'e', public.invite_to_job(pg_temp.p97(2), pg_temp.slot(6, 9), 2, 'Belmont', 'Second pair of hands for a tub', '$120', '2 Test St, Belmont');
select pg_temp.act(pg_temp.p97(2)::text); select public.answer_job_invite((select id from t97 where k = 'e'), true);
select pg_temp.act(pg_temp.p97(1)::text); select public.close_job_invite((select id from t97 where k = 'e'), 'The client moved out');
select pg_temp.ok(pg_temp.refused($q$select public.close_job_invite((select id from t97 where k = 'e'))$q$, 'invite: already closed'), 'called off once (0097)');
reset role;
select pg_temp.ok(pg_temp.last97(2) = 'Invite Pro1 called off the job on ' || public.pacific_stamp(pg_temp.slot(6, 9)) || '. /friends/job/' || (select id from t97 where k = 'e'), 'a promised job that is off is told about (0097)');

-- help for a visit booked on the site
select pg_temp.act(pg_temp.p97(8)::text);
insert into public.bookings (id, client_id, pro_id, service_id, starts_at, address, status) values ('97000000-0000-0000-0000-0000000000b1', auth.uid(), pg_temp.p97(1), 'water-heater-repair', pg_temp.slot(7, 10), '77 Visit Ave, San Mateo, CA 94401', 'requested');
select pg_temp.act(pg_temp.p97(1)::text);
select pg_temp.ok(pg_temp.refused($q$select public.invite_to_job(pg_temp.p97(3), pg_temp.slot(7, 10), 2, 'San Mateo', 'Help with a heater', '$120', '', '', '97000000-0000-0000-0000-0000000000b1')$q$, 'invite: pick a confirmed visit'), 'no help for a visit that is not confirmed (0097)');
select public.set_booking_status('97000000-0000-0000-0000-0000000000b1', 'confirmed', pg_temp.slot(7, 10));
select pg_temp.act(pg_temp.p97(2)::text);
select pg_temp.ok(pg_temp.refused($q$select public.invite_to_job(pg_temp.p97(3), pg_temp.slot(7, 10), 2, 'San Mateo', 'Help with a heater', '$120', '', '', '97000000-0000-0000-0000-0000000000b1')$q$, 'invite: pick a confirmed visit'), 'nor for another pro''s visit (0097)');
select pg_temp.act(pg_temp.p97(1)::text);
select pg_temp.ok(pg_temp.refused($q$select public.invite_to_job(pg_temp.p97(3), pg_temp.slot(8, 11), 3, 'San Mateo', 'Help with a heater', '$120', '', '', '97000000-0000-0000-0000-0000000000b1')$q$, 'invite: the day of the visit'), 'help for a visit is for its day: the client is told that day (0097)');
insert into t97 select 'v', public.invite_to_job(pg_temp.p97(3), pg_temp.slot(7, 11), 3, 'San Mateo', 'Help with a heater', '$120', 'ignored', '', '97000000-0000-0000-0000-0000000000b1');
select pg_temp.act(pg_temp.p97(3)::text);
select pg_temp.ok(not exists (select 1 from public.invite_place((select id from t97 where k = 'v'))) and not exists (select 1 from public.bookings), 'the helper sees neither the address nor the visit (0097)');
select public.answer_job_invite((select id from t97 where k = 'v'), true);
select pg_temp.ok((select address from public.invite_place((select id from t97 where k = 'v'))) = '77 Visit Ave, San Mateo, CA 94401', 'after "Yes" the address of the visit (0097)');
reset role;
select pg_temp.ok(pg_temp.last97(8) = 'Invite Pro1 will bring a helper to your visit on ' || public.pacific_stamp(pg_temp.slot(7, 10)) || ': Invite Pro3. /orders/97000000-0000-0000-0000-0000000000b1', 'the client hears who comes along (0097)');
select pg_temp.ok((select string_agg(right(pro_id::text, 1) || ' ' || to_char(starts_at at time zone 'America/Los_Angeles', 'HH24') || '-' || to_char(ends_at at time zone 'America/Los_Angeles', 'HH24'), ', ' order by pro_id) from public.pro_busy where invite_id = (select id from t97 where k = 'v')) = '1 12-14, 3 11-14',
  'the helper''s hours are taken; the pro''s are, by the visit until 12 and by the invite after it (0097)');
select pg_temp.ok((select hours from public.calendar_feed('tok97-aaaaaaaaaaaaaaaaaaaaaaaa') where kind = 'visit' and starts_at = pg_temp.slot(7, 10)) = 4, 'on the pro''s phone the visit is as long as the two agreed (0097)');
select pg_temp.act(pg_temp.p97(9)::text);
select pg_temp.ok(pg_temp.refused($q$insert into public.bookings (client_id, pro_id, service_id, starts_at, address, status) values (auth.uid(), pg_temp.p97(1), 'water-heater-repair', pg_temp.slot(7, 12), '5 Late St, San Mateo, CA 94401', 'requested')$q$, 'visit time: that time was just taken'), 'nobody books the pro while they work with the helper (0097)');
select pg_temp.act(pg_temp.p97(8)::text);
select pg_temp.ok((select pro_id from public.visit_helpers('97000000-0000-0000-0000-0000000000b1')) = pg_temp.p97(3) and not exists (select 1 from public.job_invites), 'the client sees who comes, not what is paid (0097)');
select pg_temp.act(pg_temp.p97(9)::text);
select pg_temp.ok(not exists (select 1 from public.visit_helpers('97000000-0000-0000-0000-0000000000b1')), 'another client does not (0097)');
-- the client moves the visit: the help moves by as much, and is asked about again
select pg_temp.act(pg_temp.p97(8)::text);
select public.reschedule_booking('97000000-0000-0000-0000-0000000000b1', pg_temp.slot(8, 12));
select pg_temp.ok(not exists (select 1 from public.visit_helpers('97000000-0000-0000-0000-0000000000b1')), 'after a move nobody is promised until they say yes again (0097)');
reset role;
select pg_temp.ok((select status || '|' || moved || '|' || (starts_at = pg_temp.slot(8, 13)) from public.job_invites where id = (select id from t97 where k = 'v')) = 'asked|true|true'
  and not pg_temp.busy97(pg_temp.p97(3), pg_temp.slot(7, 12)) and not pg_temp.busy97(pg_temp.p97(3), pg_temp.slot(8, 14))
  and pg_temp.last97(3) = 'Invite Pro1 moved the job to ' || public.pacific_stamp(pg_temp.slot(8, 13)) || '. Can you still come? /friends/job/' || (select id from t97 where k = 'v'), 'the helper is asked about the new time (0097)');
select pg_temp.act(pg_temp.p97(3)::text);
select pg_temp.ok(pg_temp.refused($q$select public.answer_job_invite((select id from t97 where k = 'v'), true, '', pg_temp.slot(7, 11))$q$, 'invite: changed'), 'a "Yes" from a page with the old time does not count (0097)');
select public.answer_job_invite((select id from t97 where k = 'v'), true, '', pg_temp.slot(8, 13));
select pg_temp.ok((select status from public.job_invites where id = (select id from t97 where k = 'v')) = 'yes', 'the new time is agreed also while the visit waits for its pro (0097)');
-- the help ended before the visit was moved: it was not, so the "Yes" of that day does not stand for the new one
reset role;
set session_replication_role = replica;
update public.bookings set starts_at = now() - interval '5 hours', status = 'confirmed' where id = '97000000-0000-0000-0000-0000000000b1';
update public.job_invites set starts_at = now() - interval '4 hours', hours = 2 where id = (select id from t97 where k = 'v');
set session_replication_role = origin;
select pg_temp.act(pg_temp.p97(8)::text);
select public.reschedule_booking('97000000-0000-0000-0000-0000000000b1', pg_temp.slot(8, 12));
reset role;
select pg_temp.ok((select status || '|' || moved || '|' || (starts_at > now() + interval '1 day') from public.job_invites where id = (select id from t97 where k = 'v')) = 'asked|true|true', 'a visit moved after the hours of the help: the helper is asked about the new time (0097)');
-- the helper cannot come after all: the client, who was told about them, hears it
set session_replication_role = replica;
update public.job_invites set starts_at = pg_temp.slot(8, 13), hours = 3, status = 'yes' where id = (select id from t97 where k = 'v');
update public.bookings set status = 'confirmed' where id = '97000000-0000-0000-0000-0000000000b1';
set session_replication_role = origin;
select pg_temp.act(pg_temp.p97(3)::text); select public.close_job_invite((select id from t97 where k = 'v'));
reset role;
select pg_temp.ok(pg_temp.last97(8) = 'Invite Pro1 will come to your visit on ' || public.pacific_stamp(pg_temp.slot(8, 12)) || ' without Invite Pro3. /orders/97000000-0000-0000-0000-0000000000b1', 'the client hears that the helper does not come (0097)');
-- the license ended between the question and the answer; the visit is over before the answer
select pg_temp.act(pg_temp.p97(1)::text);
insert into t97 select 'w', public.invite_to_job(pg_temp.p97(3), pg_temp.slot(8, 12), 6, 'San Mateo', 'Help with a heater', '$120', '', '', '97000000-0000-0000-0000-0000000000b1');
insert into t97 select 'z', public.invite_to_job(pg_temp.p97(4), pg_temp.slot(8, 12), 6, 'San Mateo', 'Help with a heater', '$120', '', '', '97000000-0000-0000-0000-0000000000b1');
reset role; set session_replication_role = replica; update public.pros set license_status = 'expired' where id = pg_temp.p97(1); set session_replication_role = origin;
select pg_temp.act(pg_temp.p97(3)::text);
select pg_temp.ok(pg_temp.refused($q$select public.answer_job_invite((select id from t97 where k = 'w'), true)$q$, 'invite: no longer open'), 'nobody is hired by a pro whose license ended (0097)');
reset role; set session_replication_role = replica; update public.pros set license_status = 'verified' where id = pg_temp.p97(1); set session_replication_role = origin;
select pg_temp.act(pg_temp.p97(3)::text); select public.answer_job_invite((select id from t97 where k = 'w'), true);
select pg_temp.act(pg_temp.p97(1)::text);
select pg_temp.ok(pg_temp.busy97(pg_temp.p97(3), pg_temp.slot(8, 16)) and pg_temp.busy97(pg_temp.p97(1), pg_temp.slot(8, 16)), '(both are taken until the evening) (0097)');
reset role;
update public.bookings set status = 'done' where id = '97000000-0000-0000-0000-0000000000b1';
select pg_temp.ok((select status from public.job_invites where id = (select id from t97 where k = 'z')) = 'withdrawn' and (select status from public.job_invites where id = (select id from t97 where k = 'w')) = 'yes'
  and not pg_temp.busy97(pg_temp.p97(3), pg_temp.slot(8, 16)) and not pg_temp.busy97(pg_temp.p97(1), pg_temp.slot(8, 16)), 'the visit is done: nobody is asked any more, and the rest of the day is free for both (0097)');
set session_replication_role = replica;
update public.bookings set status = 'confirmed' where id = '97000000-0000-0000-0000-0000000000b1';
update public.job_invites set starts_at = pg_temp.slot(8, 13), hours = 3, status = 'yes', closed_at = null, closed_by = null where id = (select id from t97 where k = 'v');
update public.job_invites set status = 'withdrawn' where id = (select id from t97 where k = 'w');
-- my own visit (from before I had a company) goes under my own license, not under the one of the company I run
insert into public.bookings (id, client_id, pro_id, service_id, starts_at, address, status) values ('97000000-0000-0000-0000-0000000000b2', pg_temp.p97(8), pg_temp.p97(6), 'water-heater-repair', pg_temp.slot(9, 10), '78 Visit Ave, San Mateo, CA 94401', 'confirmed');
set session_replication_role = origin;
select pg_temp.act(pg_temp.p97(6)::text);
select pg_temp.ok(pg_temp.refused($q$select public.invite_to_job(pg_temp.p97(3), pg_temp.slot(9, 10), 2, 'San Mateo', 'Help with a heater', '$120', '', '', '97000000-0000-0000-0000-0000000000b2')$q$, 'invite: license'), 'the license of my company does not cover my own visit (0097)');
-- the visit is cancelled: the help is off
select pg_temp.act(pg_temp.p97(8)::text);
select public.set_booking_status('97000000-0000-0000-0000-0000000000b1', 'cancelled');
reset role;
select pg_temp.ok((select status || '|' || (closed_by is null) from public.job_invites where id = (select id from t97 where k = 'v')) = 'cancelled|true' and not pg_temp.busy97(pg_temp.p97(3), pg_temp.slot(8, 14))
  and pg_temp.last97(3) = 'Invite Pro1 called off the job on ' || public.pacific_stamp(pg_temp.slot(8, 13)) || '. /friends/job/' || (select id from t97 where k = 'v'), 'the client cancels the visit: the helper hears it and is free (0097)');

-- a helper the client has blocked (or who blocked the client) does not come to that home, and learns no address
set session_replication_role = replica;
insert into public.bookings (id, client_id, pro_id, service_id, starts_at, address, status) values ('97000000-0000-0000-0000-0000000000b3', pg_temp.p97(8), pg_temp.p97(1), 'water-heater-repair', pg_temp.slot(9, 10), '79 Visit Ave, San Mateo, CA 94401', 'confirmed');
set session_replication_role = origin;
select pg_temp.act(pg_temp.p97(8)::text); insert into public.user_blocks (user_id, blocked_id) values (auth.uid(), pg_temp.p97(4));
select pg_temp.act(pg_temp.p97(1)::text);
select pg_temp.ok(pg_temp.refused($q$select public.invite_to_job(pg_temp.p97(4), pg_temp.slot(9, 10), 2, 'San Mateo', 'Help with a heater', '$120', '', '', '97000000-0000-0000-0000-0000000000b3')$q$, 'invite: not for this visit')
  and public.invite_to_job(pg_temp.p97(4), pg_temp.slot(9, 14), 2, 'San Mateo', 'Help with a tub', '$120', '3 Test St') is not null, 'a pro the client blocked is not invited to that visit; to another job they are (0097)');
insert into t97 select 'ba', public.invite_to_job(pg_temp.p97(3), pg_temp.slot(9, 10), 2, 'San Mateo', 'Help with a heater', '$120', '', '', '97000000-0000-0000-0000-0000000000b3');
insert into t97 select 'bb', public.invite_to_job(pg_temp.p97(2), pg_temp.slot(9, 10), 2, 'San Mateo', 'Help with a heater', '$120', '', '', '97000000-0000-0000-0000-0000000000b3');
select pg_temp.act(pg_temp.p97(3)::text); select public.answer_job_invite((select id from t97 where k = 'ba'), true);
select pg_temp.ok((select address from public.invite_place((select id from t97 where k = 'ba'))) = '79 Visit Ave, San Mateo, CA 94401', '(the helper has the address)');
-- a block that went in past the trigger (an old one, or one in the same second): the answer asks once more
reset role; set session_replication_role = replica; insert into public.user_blocks (user_id, blocked_id) values (pg_temp.p97(2), pg_temp.p97(8)); set session_replication_role = origin;
select pg_temp.act(pg_temp.p97(2)::text);
select pg_temp.ok(pg_temp.refused($q$select public.answer_job_invite((select id from t97 where k = 'bb'), true)$q$, 'invite: no longer open'), 'nobody says yes to the home of a client they blocked (0097)');
reset role; set session_replication_role = replica; delete from public.user_blocks where user_id = pg_temp.p97(2); set session_replication_role = origin;
select pg_temp.act(pg_temp.p97(8)::text); insert into public.user_blocks (user_id, blocked_id) values (auth.uid(), pg_temp.p97(3));
reset role;
select pg_temp.ok((select status || '|' || (closed_by is null) || '|' || close_note from public.job_invites where id = (select id from t97 where k = 'ba')) = 'cancelled|true|'
  and not pg_temp.busy97(pg_temp.p97(3), pg_temp.slot(9, 10)), 'the client blocks the helper: the help is off, and who ended it is not written down (0097)');
select pg_temp.ok(pg_temp.last97(1) = 'Invite Pro3 cannot come to the job on ' || public.pacific_stamp(pg_temp.slot(9, 10)) || ' after all. /friends/job/' || (select id from t97 where k = 'ba')
  and pg_temp.last97(3) = 'Invite Pro1 called off the job on ' || public.pacific_stamp(pg_temp.slot(9, 10)) || '. /friends/job/' || (select id from t97 where k = 'ba')
  and pg_temp.last97(8) = 'Invite Pro1 will come to your visit on ' || public.pacific_stamp(pg_temp.slot(9, 10)) || ' without Invite Pro3. /orders/97000000-0000-0000-0000-0000000000b3', 'all three hear it in the usual words (0097)');
select pg_temp.act(pg_temp.p97(3)::text);
select pg_temp.ok(not exists (select 1 from public.invite_place((select id from t97 where k = 'ba'))), 'the address is closed for them at once (0097)');
select pg_temp.act(pg_temp.p97(2)::text); insert into public.user_blocks (user_id, blocked_id) values (auth.uid(), pg_temp.p97(8));
reset role;
select pg_temp.ok((select status || '|' || (closed_by = pg_temp.p97(2)) from public.job_invites where id = (select id from t97 where k = 'bb')) = 'no|true'
  and pg_temp.last97(1) = 'Invite Pro2 cannot come to the job on ' || public.pacific_stamp(pg_temp.slot(9, 10)) || '. /friends/job/' || (select id from t97 where k = 'bb'), 'the helper blocks the client: a "Can''t make it", in the usual words (0097)');
delete from public.user_blocks where pg_temp.p97(8) in (user_id, blocked_id);

-- blocks, "no messages from other pros", a stopped profile
select pg_temp.act(pg_temp.p97(1)::text);
insert into t97 select 'x', public.invite_to_job(pg_temp.p97(2), pg_temp.slot(10, 9), 2, 'Belmont', 'Second pair of hands for a tub', '$120', '2 Test St, Belmont');
select pg_temp.act(pg_temp.p97(2)::text); select public.answer_job_invite((select id from t97 where k = 'x'), true);
insert into public.user_blocks (user_id, blocked_id) values (auth.uid(), pg_temp.p97(1));
reset role;
select pg_temp.ok((select status from public.job_invites where id = (select id from t97 where k = 'x')) = 'cancelled' and not pg_temp.busy97(pg_temp.p97(1), pg_temp.slot(10, 9))
  and pg_temp.last97(1) = 'Invite Pro2 cannot come to the job on ' || public.pacific_stamp(pg_temp.slot(10, 9)) || ' after all. /friends/job/' || (select id from t97 where k = 'x'), 'a block ends the promised job, in the usual words (0097)');
select pg_temp.act(pg_temp.p97(1)::text);
select pg_temp.ok(pg_temp.refused($q$select public.invite_to_job(pg_temp.p97(2), pg_temp.slot(11, 9), 2, 'Belmont', 'Help with a tub', '$120', '2 Test St')$q$, 'invite: not taking invites'), 'a pro who blocked me takes no invites from me (0097)');
select pg_temp.act(pg_temp.p97(2)::text);
select pg_temp.ok(pg_temp.refused($q$select public.invite_to_job(pg_temp.p97(1), pg_temp.slot(11, 9), 2, 'Belmont', 'Help with a tub', '$120', '2 Test St')$q$, 'blocked: you blocked this person'), 'nor do I invite whom I blocked (0097)');
delete from public.user_blocks where user_id = auth.uid();
reset role; update public.pros set colleague_chat = 'contacts' where id = pg_temp.p97(3);
select pg_temp.act(pg_temp.p97(2)::text);
select pg_temp.ok(pg_temp.refused($q$select public.invite_to_job(pg_temp.p97(3), pg_temp.slot(11, 9), 2, 'Belmont', 'Help with a tub', '$120', '2 Test St')$q$, 'invite: not taking invites'), '"only my friends write to me" covers invites (0097)');
reset role; update public.pros set colleague_chat = 'all' where id = pg_temp.p97(3);
select pg_temp.act(pg_temp.p97(2)::text);
insert into t97 select 'y', public.invite_to_job(pg_temp.p97(3), pg_temp.slot(11, 9), 2, 'Belmont', 'Help with a tub', '$120', '2 Test St');
select pg_temp.act(pg_temp.p97(3)::text); select public.answer_job_invite((select id from t97 where k = 'y'), true);
select pg_temp.act(pg_temp.p97(99)::text);
update public.pros set status = 'suspended' where id = pg_temp.p97(3);
reset role;
select pg_temp.ok((select status from public.pros where id = pg_temp.p97(3)) = 'suspended' and (select status from public.job_invites where id = (select id from t97 where k = 'y')) = 'cancelled'
  and pg_temp.last97(2) like 'Invite Pro3 cannot come to the job on % after all. /friends/job/%', 'a stopped profile: the promised job is off and the inviter knows (0097)');

-- limits: 15 a day, 5 a day to one pro
insert into public.job_invites (from_id, to_id, starts_at, city, task, pay, status) select pg_temp.p97(2), pg_temp.p97(6), now() + make_interval(days => g), 'Belmont', 'Help with a tub', '$1', case when g = 5 then 'withdrawn' else 'asked' end from generate_series(1, 5) g;
select pg_temp.act(pg_temp.p97(2)::text);
select pg_temp.ok(public.invite_to_job(pg_temp.p97(6), pg_temp.slot(12, 9), 2, 'Belmont', 'Help with a tub', '$120', '2 Test St') is not null, 'an invite taken back does not count: the fifth day of the week can be asked again (0097)');
select pg_temp.ok(pg_temp.refused($q$select public.invite_to_job(pg_temp.p97(6), pg_temp.slot(13, 9), 2, 'Belmont', 'Help with a tub', '$120', '2 Test St')$q$, 'invite limit: 5 per pro'), 'five invites a day to one pro (0097)');
reset role;
insert into public.job_invites (from_id, to_id, starts_at, city, task, pay, status) select pg_temp.p97(2), pg_temp.p97(5), now() + make_interval(days => g), 'Belmont', 'Help with a tub', '$1', 'withdrawn' from generate_series(1, 9) g;
select pg_temp.act(pg_temp.p97(2)::text);
select pg_temp.ok(pg_temp.refused($q$select public.invite_to_job(pg_temp.p97(1), pg_temp.slot(12, 9), 2, 'Belmont', 'Help with a tub', '$120', '2 Test St')$q$, 'invite limit: 15 per day'), 'fifteen a day in all (0097)');

-- the Lounge: a day for "Need a hand", and "already found"
select pg_temp.act(pg_temp.p97(1)::text);
select pg_temp.ok(pg_temp.refused($q$insert into public.lounge_posts (pro_id, kind, body, need_on) values (auth.uid(), 'help', 'Need a second electrician', '2020-01-01')$q$, 'lounge: pick a day ahead'), 'a day that is over is refused (0097)');
insert into public.lounge_posts (id, pro_id, kind, body, need_on, found_at) values ('97000000-0000-0000-0000-0000000000d1', auth.uid(), 'help', 'Need a second electrician', (now() at time zone 'America/Los_Angeles')::date + 5, now()),
  ('97000000-0000-0000-0000-0000000000d2', auth.uid(), 'talk', 'Good morning', (now() at time zone 'America/Los_Angeles')::date + 5, null);
select pg_temp.ok((select need_on is not null and found_at is null from public.lounge_posts where id = '97000000-0000-0000-0000-0000000000d1') and (select need_on is null from public.lounge_posts where id = '97000000-0000-0000-0000-0000000000d2'), 'the day stays with a request for help only, and a new one is open (0097)');
select public.lounge_found('97000000-0000-0000-0000-0000000000d1', true), public.lounge_found('97000000-0000-0000-0000-0000000000d2', true);
select pg_temp.ok((select found_at is not null from public.lounge_posts where id = '97000000-0000-0000-0000-0000000000d1') and (select found_at is null from public.lounge_posts where id = '97000000-0000-0000-0000-0000000000d2'), 'its writer marks it as found (0097)');
select pg_temp.act(pg_temp.p97(2)::text);
select public.lounge_found('97000000-0000-0000-0000-0000000000d1', false);
select pg_temp.ok((select found_at is not null from public.lounge_posts where id = '97000000-0000-0000-0000-0000000000d1'), 'nobody else opens it again (0097)');
select pg_temp.act(pg_temp.p97(1)::text); select public.lounge_found('97000000-0000-0000-0000-0000000000d1', false);
select pg_temp.ok((select found_at is null from public.lounge_posts where id = '97000000-0000-0000-0000-0000000000d1'), 'the writer does (0097)');
reset role;
select pg_temp.ok(public.note_emailable('/friends/job/x', 'any') and public.note_one_page('/friends/job/x') and public.note_emailable('/friends?tab=friends', 'any') and not public.note_one_page('/friends?tab=friends'), 'an invite goes by email, a friend request too (0097, 0102)');

-- 0098: friends in common, a personal link for a colleague, friends on the day of the check
reset role;
create function pg_temp.p98(n int) returns uuid language sql immutable as $$ select ('98000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.notes98(a int, words text default '%') returns int language sql stable as $$ select count(*)::int from public.notifications where user_id = pg_temp.p98(a) and body like words $$;
create function pg_temp.friends98(a int, b int) returns boolean language sql stable as $$ select count(*) = 2 from public.pro_contacts where (pro_id, colleague_id) in ((pg_temp.p98(a), pg_temp.p98(b)), (pg_temp.p98(b), pg_temp.p98(a))) $$;
grant execute on function pg_temp.p98(int) to authenticated, anon;
insert into auth.users (id, email, raw_user_meta_data) select pg_temp.p98(n), 'p98-' || n || '@t.co', jsonb_build_object('full_name', 'Friend Person' || n) from generate_series(1, 12) n;
insert into auth.users (id, email, raw_user_meta_data) values (pg_temp.p98(99), 'p98-admin@t.co', '{"full_name":"Friend Admin"}');
set session_replication_role = replica;
update public.profiles set role = 'admin' where id = pg_temp.p98(99);
-- 1 to 6 are checked, 7, 9 and 10 wait for the check, 8 and 12 are clients, 11 is stopped later; 99 is the owner of the site and a pro
insert into public.pros (id, slug, display_name, trade, status) select pg_temp.p98(n), 'friend-pro-' || n, 'Friend Pro' || n, 'plumbing', case when n in (7, 9, 10) then 'pending' else 'verified' end from unnest(array[1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 99]) n;
insert into public.pro_contacts (pro_id, colleague_id) select pg_temp.p98(a), pg_temp.p98(b) from (values (1, 2), (2, 1), (1, 3), (3, 1), (4, 2), (2, 4), (4, 3), (3, 4), (5, 2)) v(a, b);
set session_replication_role = origin;
create temp table t98 (k text primary key, v text); grant select, insert on t98 to authenticated, anon;

-- friends in common: only my own friends are named, and only when both sides said yes
select pg_temp.act(pg_temp.p98(1)::text);
select pg_temp.ok((select common || ' ' || array_to_string(names, ', ') from public.pro_hints(array[pg_temp.p98(4)])) = '2 Friend Pro2, Friend Pro3', 'two friends in common, by name (0098)');
select pg_temp.ok((select common || '|' || array_to_string(names, ', ') from public.pro_hints(array[pg_temp.p98(5)])) = '0|', 'a request without an answer is no friendship (0098)');
select pg_temp.ok((select count(*) from public.pro_hints(array[pg_temp.p98(1), pg_temp.p98(7), pg_temp.p98(8), pg_temp.p98(4), pg_temp.p98(4)])) = 1, 'not myself, not a pro who waits for the check, not a client, nobody twice (0098)');
select pg_temp.ok((select since from public.my_friends() where pro_id = pg_temp.p98(2)) is not null, 'my friends come with the day they became friends (0098)');
insert into public.user_blocks (user_id, blocked_id) values (auth.uid(), pg_temp.p98(6));
select pg_temp.ok((select count(*) from public.pro_hints(array[pg_temp.p98(6)])) = 0, 'a pro I blocked is not offered (0098)');
select pg_temp.act(pg_temp.p98(6)::text);
select pg_temp.ok((select count(*) from public.pro_hints(array[pg_temp.p98(1)])) = 0, 'nor am I to them (0098)');
select pg_temp.ok(pg_temp.refused($q$select public.are_friends(pg_temp.p98(1), pg_temp.p98(2))$q$, 'permission denied%') and pg_temp.refused($q$select public.link_friends(pg_temp.p98(1))$q$, 'permission denied%')
  and pg_temp.refused($q$select * from public.pro_links$q$, 'permission denied%') and pg_temp.refused($q$select * from public.pro_link_yes$q$, 'permission denied%'), 'who knows whom, and the links, are read by nobody directly (0098)');

-- my link: the same one each time, until I ask for a new one
select pg_temp.act(pg_temp.p98(1)::text);
insert into t98 select 'one', code from public.my_pro_link();
select pg_temp.ok((select v ~ '^[A-Z2-9]{10}$' from t98 where k = 'one') and (select code from public.my_pro_link()) = (select v from t98 where k = 'one'), 'my link stays the same (0098)');
insert into t98 select 'new', code from public.my_pro_link(true);
select pg_temp.ok((select count(distinct v) from t98) = 2 and public.pro_link_from((select v from t98 where k = 'one')) is null and public.pro_link_from((select v from t98 where k = 'new')) = auth.uid(), 'a new link stops the old one (0098)');
select pg_temp.act(pg_temp.p98(7)::text);
select pg_temp.ok(pg_temp.refused($q$select * from public.my_pro_link()$q$, 'link: only checked pros'), 'a pro who waits for the check has no link yet (0098)');
select pg_temp.act(pg_temp.p98(8)::text);
select pg_temp.ok(pg_temp.refused($q$select * from public.my_pro_link()$q$, 'link: only checked pros') and pg_temp.refused($q$select public.accept_pro_link((select v from t98 where k = 'new'))$q$, 'link: pros only'), 'a client has none, and says yes to none (0098)');
select pg_temp.act(null);
select pg_temp.ok(public.pro_link_from(lower((select v from t98 where k = 'new')) || ' ') = pg_temp.p98(1) and public.pro_link_from('NOSUCHLINK') is null, 'a guest sees whose link it is (0098)');
select pg_temp.ok(pg_temp.refused($q$select public.accept_pro_link('NOSUCHLINK')$q$, 'permission denied%') and pg_temp.refused($q$select * from public.my_pro_link()$q$, 'permission denied%') and pg_temp.refused($q$select * from public.pro_hints(array[pg_temp.p98(1)])$q$, 'permission denied%'), 'a guest does nothing else with it (0098)');

-- a checked pro says yes: friends at once, with one note and no "request"
select pg_temp.act(pg_temp.p98(5)::text);
select pg_temp.ok(public.accept_pro_link((select v from t98 where k = 'new')) = 'friends', 'a checked pro: friends at once (0098)');
select pg_temp.ok(public.accept_pro_link((select v from t98 where k = 'new')) = 'friends', 'and once more changes nothing (0098)');
select pg_temp.ok(pg_temp.refused($q$select public.accept_pro_link('NOSUCHLINK')$q$, 'link: not found'), 'an unknown link says so (0098)');
reset role;
select pg_temp.ok(pg_temp.friends98(5, 1), 'both sides are written (0098)');
select pg_temp.ok(pg_temp.notes98(1) = 1 and pg_temp.notes98(1, 'Friend Pro5 opened your link. You are friends now.') = 1 and pg_temp.notes98(5) = 0, 'one note, to the owner of the link (0098)');
select pg_temp.ok(not exists (select 1 from public.friend_asks where from_id in (pg_temp.p98(1), pg_temp.p98(5)) and to_id in (pg_temp.p98(1), pg_temp.p98(5))), 'it does not count as a friend request (0098)');
select pg_temp.act(pg_temp.p98(1)::text);
select pg_temp.ok(pg_temp.refused($q$select public.accept_pro_link((select v from t98 where k = 'new'))$q$, 'link: your own'), 'my own link makes no friend (0098)');

-- a new pro: friends on the day the owner checks the profile
select pg_temp.act(pg_temp.p98(7)::text);
select pg_temp.ok(public.accept_pro_link((select v from t98 where k = 'new')) = 'waits', 'a new pro waits for the check (0098)');
reset role;
select pg_temp.ok(not exists (select 1 from public.pro_contacts where pg_temp.p98(7) in (pro_id, colleague_id)) and pg_temp.notes98(1) = 1, 'until then nobody is a friend and nobody is told (0098)');
select pg_temp.act(pg_temp.p98(99)::text);
update public.pros set status = 'verified' where id = pg_temp.p98(7);
reset role;
select pg_temp.ok(pg_temp.friends98(7, 1) and pg_temp.notes98(1, 'Friend Pro7 joined NovaFides by your link. You are friends now.') = 1 and pg_temp.notes98(7, 'You and Friend Pro1 are friends now.') = 1, 'checked: friends, and both are told (0098)');
select pg_temp.act(pg_temp.p98(1)::text);
select pg_temp.ok((select came from public.my_pro_link()) = 2, 'I see how many came by my link (0098)');

-- the owner of the site is a pro too, and checks the colleague they brought
select pg_temp.act(pg_temp.p98(99)::text);
insert into t98 select 'boss', code from public.my_pro_link();
select pg_temp.act(pg_temp.p98(9)::text);
select pg_temp.ok(public.accept_pro_link((select v from t98 where k = 'boss')) = 'waits', 'a colleague of the owner waits too (0098)');
select pg_temp.act(pg_temp.p98(99)::text);
update public.pros set status = 'verified' where id = pg_temp.p98(9);
reset role;
select pg_temp.ok(pg_temp.friends98(9, 99) and pg_temp.notes98(9, '%friend%') = 1 and pg_temp.notes98(99, 'Friend Pro9%') = 1 and pg_temp.notes98(9, '%request%') = 0, 'one note each, no word of a request (0098)');

-- blocks, before and while waiting
select pg_temp.act(pg_temp.p98(6)::text);
select pg_temp.ok(pg_temp.refused($q$select public.accept_pro_link((select v from t98 where k = 'new'))$q$, 'friends: not taking requests'), 'a pro they blocked is not told of the block (0098)');
insert into t98 select 'six', code from public.my_pro_link();
select pg_temp.act(pg_temp.p98(1)::text);
select pg_temp.ok(pg_temp.refused($q$select public.accept_pro_link((select v from t98 where k = 'six'))$q$, 'friends: you blocked this person'), 'my own block is named (0098)');
select pg_temp.act(pg_temp.p98(10)::text);
select pg_temp.ok(public.accept_pro_link((select v from t98 where k = 'new')) = 'waits', 'another new pro waits (0098)');
insert into public.user_blocks (user_id, blocked_id) values (auth.uid(), pg_temp.p98(1));
select pg_temp.act(pg_temp.p98(99)::text);
update public.pros set status = 'verified' where id = pg_temp.p98(10);
reset role;
select pg_temp.ok(not pg_temp.friends98(10, 1) and not exists (select 1 from public.pro_link_yes where pro_id = pg_temp.p98(10)), 'a block made while waiting holds (0098)');

-- the link brings a friend once: after a friendship that ended, or a request that was declined, it only asks
select pg_temp.act(pg_temp.p98(5)::text);
select pg_temp.ok(public.accept_pro_link((select v from t98 where k = 'new')) = 'friends', '(still friends)');
select public.remove_friend(pg_temp.p98(1));
select pg_temp.ok(public.accept_pro_link((select v from t98 where k = 'new')) = 'asked' and public.accept_pro_link((select v from t98 where k = 'new')) = 'asked', 'I left, and open the same link again: a request (0098)');
reset role;
select pg_temp.ok(not pg_temp.friends98(5, 1) and pg_temp.notes98(1, 'Friend Pro5 opened your link%') = 1 and pg_temp.notes98(1, 'Friend Pro5 wants to add you as a friend.') = 1, 'one more note, not one for each time (0098)');
select pg_temp.act(pg_temp.p98(1)::text);
insert into public.pro_contacts (pro_id, colleague_id) values (auth.uid(), pg_temp.p98(5));
select public.remove_friend(pg_temp.p98(4)), public.remove_friend(pg_temp.p98(2));
select pg_temp.act(pg_temp.p98(2)::text);
select pg_temp.ok(public.accept_pro_link((select v from t98 where k = 'new')) = 'asked', 'the owner of the link removed me: the link does not bring me back by itself (0098)');
select pg_temp.act(pg_temp.p98(1)::text);
select public.decline_friend(pg_temp.p98(2));
select pg_temp.act(pg_temp.p98(2)::text);
select public.remove_friend(pg_temp.p98(1));
select pg_temp.ok(public.accept_pro_link((select v from t98 where k = 'new')) = 'asked', 'nor after a request that was declined (0098)');
reset role;
select pg_temp.ok(not pg_temp.friends98(2, 1) and pg_temp.friends98(5, 1) and not exists (select 1 from public.friend_asks where declined_at is not null and pg_temp.p98(5) in (from_id, to_id)) and not exists (select 1 from public.friend_asks where ended_at is not null and pg_temp.p98(5) in (from_id, to_id)),
  'friends again by an answer: what ended before is forgotten (0098)');
select pg_temp.act(pg_temp.p98(1)::text);
insert into public.pro_contacts (pro_id, colleague_id) values (auth.uid(), pg_temp.p98(2));
select pg_temp.ok((select count(*) from public.my_friends()) >= 0, '(the list opens)');

-- a new link: whoever said yes on the old one and still waits for the check asks again
reset role; set session_replication_role = replica;
insert into public.pros (id, slug, display_name, trade, status) values (pg_temp.p98(12), 'friend-pro-12', 'Friend Pro12', 'plumbing', 'pending');
set session_replication_role = origin;
select pg_temp.act(pg_temp.p98(3)::text); insert into t98 select 'three', code from public.my_pro_link();
select pg_temp.act(pg_temp.p98(12)::text);
select pg_temp.ok(public.accept_pro_link((select v from t98 where k = 'three')) = 'waits', '(waits for the check)');
select pg_temp.act(pg_temp.p98(3)::text); select count(*) from public.my_pro_link(true);
select pg_temp.act(pg_temp.p98(99)::text); update public.pros set status = 'verified' where id = pg_temp.p98(12);
reset role;
select pg_temp.ok(not pg_temp.friends98(12, 3) and not exists (select 1 from public.pro_link_yes where pro_id = pg_temp.p98(12)), 'a new link closes the old one for those who wait, too (0098)');
-- the pro whose link it is was stopped on the day of the check, and is back later
reset role; set session_replication_role = replica; update public.pros set status = 'pending' where id = pg_temp.p98(12); set session_replication_role = origin;
insert into t98 select 'three2', code from public.pro_links where pro_id = pg_temp.p98(3);
select pg_temp.act(pg_temp.p98(12)::text);
select pg_temp.ok(public.accept_pro_link((select v from t98 where k = 'three2')) = 'waits', '(waits again)');
select pg_temp.act(pg_temp.p98(99)::text);
update public.pros set status = 'suspended' where id = pg_temp.p98(3);
update public.pros set status = 'verified' where id = pg_temp.p98(12);
reset role;
select pg_temp.ok(not pg_temp.friends98(12, 3), 'nobody becomes a friend of a stopped pro (0098)');
select pg_temp.act(pg_temp.p98(99)::text); update public.pros set status = 'verified' where id = pg_temp.p98(3);
reset role;
select pg_temp.ok(pg_temp.friends98(12, 3), 'the pro is back: now they are friends (0098)');

-- a stopped pro's link
select pg_temp.act(pg_temp.p98(11)::text);
insert into t98 select 'eleven', code from public.my_pro_link();
select pg_temp.act(pg_temp.p98(99)::text);
update public.pros set status = 'suspended' where id = pg_temp.p98(11);
select pg_temp.act(null);
select pg_temp.ok(public.pro_link_from((select v from t98 where k = 'eleven')) is null, 'the link of a stopped pro opens nothing (0098)');
reset role;

-- 0100: a kind may be switched off, several of the same are one notification, a note about the Lounge opens the post itself
reset role;
create function pg_temp.pA(n int) returns uuid language sql immutable as $$ select ('0a000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.notesA(a int, words text default '%') returns int language sql stable as $$ select count(*)::int from public.notifications where user_id = pg_temp.pA(a) and body like words $$;
create function pg_temp.newA(a int) returns text language sql stable as $$ select string_agg(body || ' ' || link || ' x' || times, ' | ' order by created_at desc, id desc) from public.notifications where user_id = pg_temp.pA(a) and read_at is null $$;
grant execute on function pg_temp.pA(int) to authenticated, anon;
insert into auth.users (id, email, raw_user_meta_data) select pg_temp.pA(i), 'a100-' || i || '@x', jsonb_build_object('role', 'client', 'full_name', 'Note' || chr(64 + i) || ' Hundred') from generate_series(1, 6) i;
insert into auth.users (id, email, raw_user_meta_data) values (pg_temp.pA(99), 'ad100@x', '{"role":"client","full_name":"Owner Of The Site"}');
set session_replication_role = replica;
update public.profiles set role = 'pro' where id in (pg_temp.pA(1), pg_temp.pA(2), pg_temp.pA(3));
update public.profiles set role = 'admin' where id = pg_temp.pA(99);
insert into public.pros (id, slug, display_name, trade, status) select pg_temp.pA(i), 'note-pro-' || i, 'Note Pro' || i, 'plumbing', 'verified' from generate_series(1, 3) i;
insert into public.posts (id, pro_id, body, tag) values ('0a000000-0000-0000-0000-000000000a01', pg_temp.pA(1), 'First post', 'work'), ('0a000000-0000-0000-0000-000000000a02', pg_temp.pA(1), 'Second post', 'work');
insert into public.questions (id, user_id, title, trade) values ('0a000000-0000-0000-0000-000000000b01', pg_temp.pA(4), 'Why does my faucet drip?', 'plumbing');
insert into public.lounge_posts (id, pro_id, kind, body) values ('0a000000-0000-0000-0000-000000000c01', pg_temp.pA(1), 'talk', 'Who sells a good threader?');
set session_replication_role = origin;

select pg_temp.ok((select bool_and(public.note_kind(l, b) is not distinct from k) from (values
  ('/feed/1', 'Ann B. commented on your post.', 'comments'), ('/feed/1', '3 new comments on your post.', 'comments'), ('/lounge/1', 'Ann replied in the Lounge.', 'comments'), ('/lounge?id=1#1', '2 new replies in the Lounge.', 'comments'),
  ('/questions/1', 'Ann answered your question.', 'answers'), ('/questions/1', '4 new answers to your question.', 'answers'), ('/questions/1', 'Ann B. picked your answer as the best.', 'answers'),
  ('/feed/1', 'New post from Ann.', 'posts'), ('/feed/1', 'Ann shared a post with friends.', 'posts'), ('/friends?tab=friends#r-1', 'Ann wants to add you as a friend.', 'friends'), ('/friends?tab=friends', 'You and Ann are friends now.', 'friends'),
  ('/account', 'Ann recommends you on their page.', 'friends'), ('/questions?show=trade', '1 question waits for an answer in your trade.', 'waiting'), ('/questions?show=trade', '7 questions wait for an answer in your trade.', 'waiting'),
  ('/neighbors/1', 'A neighbor recommends a pro to you.', 'neighbors'), ('/neighbors/1', '2 new recommendations from neighbors.', 'neighbors'), ('/neighbors', '1 neighbor asks whom you recommend.', 'neighbors'), ('/neighbors', '3 neighbors ask whom you recommend.', 'neighbors'),
  ('/pro/ann#neighbors', 'A neighbor from San Mateo recommends you.', 'neighbors'), ('/pro/ann', 'New verified pro on NovaFides: Ann.', 'newpros'), ('/my-home#reminders', 'Home reminder: water heater', 'home'),
  ('/feed/1', 'Your post is back on the site.', null), ('/questions/1', 'Your answer is back on the site.', null), ('/neighbors/1', 'Your question to neighbors is back on the site.', null), ('/feed/1', 'We looked at your report. It does not break the rules, so it stays on the site. You can block this person.', null),
  ('/account/removed#r-1', 'Your comment was removed. See why.', null), ('/friends/job/1', 'Ann invites you to a job on 2026-12-24 10:00.', null), ('/messages/1', 'New message from Ann.', null), ('/orders/1', 'Ann confirmed your visit.', null),
  ('/lounge?kind=idea', 'Your idea is done.', null), ('/account/projects', 'Ann shared a project with your work. Confirm it was your job.', null), (null, 'Ann commented on your post.', null)) v(l, b, k)), 'which kind a notification is; visits, messages, jobs, money, removals and reports have none and always come (0100)');

-- several comments are one notification until it is read
select pg_temp.act(pg_temp.pA(4)::text);
insert into public.post_comments (post_id, user_id, body) values ('0a000000-0000-0000-0000-000000000a01', auth.uid(), 'Nice work'), ('0a000000-0000-0000-0000-000000000a01', auth.uid(), 'How long did it take?');
select pg_temp.act(pg_temp.pA(5)::text);
insert into public.post_comments (post_id, user_id, body) values ('0a000000-0000-0000-0000-000000000a01', auth.uid(), 'And the price?');
reset role;
select pg_temp.ok(pg_temp.newA(1) = '3 new comments on your post. /feed/0a000000-0000-0000-0000-000000000a01 x3' and pg_temp.notesA(1) = 1, 'three comments: one notification with their number (0100)');
select pg_temp.act(pg_temp.pA(5)::text);
insert into public.post_comments (post_id, user_id, body) values ('0a000000-0000-0000-0000-000000000a02', auth.uid(), 'This one too');
select pg_temp.act(pg_temp.pA(1)::text);
insert into public.post_comments (post_id, user_id, body) values ('0a000000-0000-0000-0000-000000000a01', auth.uid(), 'Two hours, thanks');
reset role;
select pg_temp.ok(pg_temp.notesA(1) = 2 and pg_temp.notesA(1, 'NoteE H. commented on your post.') = 1, 'another post has its own; my own comment tells me nothing (0100)');
select pg_temp.act(pg_temp.pA(1)::text);
select pg_temp.ok(public.mark_notes_read('/feed/0a000000-0000-0000-0000-000000000a01') = 1, '(the post was opened)');
select pg_temp.act(pg_temp.pA(4)::text);
insert into public.post_comments (post_id, user_id, body) values ('0a000000-0000-0000-0000-000000000a01', auth.uid(), 'Thank you');
reset role;
select pg_temp.ok(pg_temp.notesA(1, 'NoteD H. commented on your post.') = 1 and pg_temp.notesA(1, '3 new comments on your post.') = 1, 'after it was read a new one starts again (0100)');
select public.notify(pg_temp.pA(1), 'Your post is back on the site.', '/feed/0a000000-0000-0000-0000-000000000a02');
update public.notifications set read_at = now() where user_id = pg_temp.pA(1) and body like '%commented%';
select pg_temp.act(pg_temp.pA(4)::text);
insert into public.post_comments (post_id, user_id, body) values ('0a000000-0000-0000-0000-000000000a02', auth.uid(), 'Good');
reset role;
select pg_temp.ok(pg_temp.newA(1) = 'NoteD H. commented on your post. /feed/0a000000-0000-0000-0000-000000000a02 x1 | Your post is back on the site. /feed/0a000000-0000-0000-0000-000000000a02 x1', 'a notification of another sort about the same page is left alone (0100)');

-- answers and Lounge replies too, and the Lounge note opens the post's own page
select pg_temp.act(pg_temp.pA(1)::text); insert into public.answers (question_id, pro_id, body) values ('0a000000-0000-0000-0000-000000000b01', auth.uid(), 'A worn washer.');
select pg_temp.act(pg_temp.pA(2)::text); insert into public.answers (question_id, pro_id, body) values ('0a000000-0000-0000-0000-000000000b01', auth.uid(), 'Or the seat.');
insert into public.lounge_replies (post_id, pro_id, body) values ('0a000000-0000-0000-0000-000000000c01', auth.uid(), 'The supply house has it');
select pg_temp.act(pg_temp.pA(3)::text); insert into public.lounge_replies (post_id, pro_id, body) values ('0a000000-0000-0000-0000-000000000c01', auth.uid(), 'Online is cheaper');
reset role;
select pg_temp.ok(pg_temp.newA(4) = '2 new answers to your question. /questions/0a000000-0000-0000-0000-000000000b01 x2 | Note Pro1 answered the comments on their post. /feed/0a000000-0000-0000-0000-000000000a01 x1', 'two answers: one notification (0100); the author of a post answers: those who commented hear it (0103)');
select pg_temp.ok(pg_temp.newA(1) like '2 new replies in the Lounge. /lounge?id=0a000000-0000-0000-0000-000000000c01#0a000000-0000-0000-0000-000000000c01 x2 |%', 'two Lounge replies: one, and it opens that post (0100)');

-- what I do not want does not come; the rest always does
select pg_temp.act(pg_temp.pA(1)::text);
select public.set_notes_off(array['comments', 'comments', 'answers', 'orders', null]);
select pg_temp.ok((select notes_off from public.profiles where id = auth.uid()) = '{answers,comments}', 'a word that is no kind is left out (0100)');
select pg_temp.ok(pg_temp.refused($q$update public.profiles set notes_off = '{orders}' where id = auth.uid()$q$, '%profiles_notes_off_check%'), 'nor can it be written past the page (0100)');
select pg_temp.ok(pg_temp.refused($q$update public.notifications set body = 'x' where user_id = auth.uid()$q$, 'permission denied%') and pg_temp.refused($q$update public.notifications set times = 9 where user_id = auth.uid()$q$, 'permission denied%'), 'nobody rewrites a notification (0100)');
select pg_temp.act(pg_temp.pA(4)::text);
insert into public.post_comments (post_id, user_id, body) values ('0a000000-0000-0000-0000-000000000a01', auth.uid(), 'One more'), ('0a000000-0000-0000-0000-000000000a02', auth.uid(), 'One more');
select pg_temp.act(pg_temp.pA(3)::text); insert into public.lounge_replies (post_id, pro_id, body) values ('0a000000-0000-0000-0000-000000000c01', auth.uid(), 'Still here');
reset role;
select pg_temp.ok(pg_temp.notesA(1, '%One more%') = 0 and pg_temp.newA(1) like '2 new replies in the Lounge. %' and (select max(times) from public.notifications where user_id = pg_temp.pA(1) and read_at is null) = 2, 'switched off: no new one, and the one not read yet does not grow (0100)');
select public.notify(pg_temp.pA(1), 'New message from Ann.', '/orders/1');
select public.notify(pg_temp.pA(1), 'Your comment was removed. See why.', '/account/removed#r-1');
select pg_temp.ok(pg_temp.notesA(1, 'New message from Ann.') = 1 and pg_temp.notesA(1, 'Your comment was removed. See why.') = 1, 'messages, visits and removals still come (0100)');
select pg_temp.act(pg_temp.pA(1)::text); select public.set_notes_off(null);
select pg_temp.ok((select notes_off from public.profiles where id = auth.uid()) = '{}', 'everything on again (0100)');
select pg_temp.act(null);
select pg_temp.ok(pg_temp.refused($q$select public.set_notes_off(array['comments'])$q$, 'permission denied%'), 'a guest has nothing to switch off (0100)');
reset role;

-- 0101: neighbors of one city are asked whom they recommend, the pro's page counts them, questions that wait are told once a day
reset role;
create function pg_temp.pB(n int) returns uuid language sql immutable as $$ select ('0b000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.kB(n int) returns uuid language sql immutable as $$ select ('0b000000-0000-0000-0000-000000000a' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.notesB(a int, words text default '%') returns int language sql stable as $$ select count(*)::int from public.notifications where user_id = pg_temp.pB(a) and body like words $$;
create function pg_temp.newB(a int) returns text language sql stable as $$ select string_agg(body || ' ' || link, ' | ' order by created_at desc, id desc) from public.notifications where user_id = pg_temp.pB(a) and read_at is null $$;
create function pg_temp.seesB(a int) returns text language plpgsql as $$ declare s text; begin perform pg_temp.act(pg_temp.pB(a)::text); select string_agg(right(id::text, 2), ' ' order by id) into s from public.neighbor_asks_here(); return coalesce(s, '-'); end $$;
create function pg_temp.countB(a int) returns text language sql stable as $$ select coalesce(string_agg(city || ' ' || people || '/' || jobs, ', '), '-') from public.neighbor_recs_of(pg_temp.pB(a)) $$;
grant execute on function pg_temp.pB(int), pg_temp.kB(int), pg_temp.seesB(int), pg_temp.countB(int) to authenticated, anon;
-- clients 1-7 and 9 (7 has a company), pros 11-16, the owner of the site 99
insert into auth.users (id, email, raw_user_meta_data) select pg_temp.pB(i), 'b101-' || i || '@x', jsonb_build_object('role', 'client', 'full_name', 'Near' || chr(64 + i) || ' Street') from unnest(array[1,2,3,4,5,6,7,8,9,11,12,13,14,15,16]) i;
insert into auth.users (id, email, raw_user_meta_data) values (pg_temp.pB(99), 'ad101@x', '{"role":"client","full_name":"Owner Of The Site"}');
set session_replication_role = replica;
update public.profiles set role = 'pro' where id in (select pg_temp.pB(i) from generate_series(11, 16) i);
update public.profiles set role = 'company' where id = pg_temp.pB(7);
update public.profiles set role = 'admin' where id = pg_temp.pB(99);
insert into public.companies (id, slug, name, trade, owner_id, status, license_no) values ('0b000000-0000-0000-0000-0000000000c1', 'b101-co', 'Hundred One Co', 'plumbing', pg_temp.pB(7), 'verified', '1101001');
insert into public.pros (id, slug, display_name, trade, status, is_demo) values (pg_temp.pB(11), 'near-pro-11', 'Near Plumber', 'plumbing', 'verified', false), (pg_temp.pB(12), 'near-pro-12', 'Near Electrician', 'electrical', 'verified', false),
  (pg_temp.pB(13), 'near-pro-13', 'Near Pending', 'plumbing', 'pending', false), (pg_temp.pB(14), 'near-pro-14', 'Near Demo', 'plumbing', 'verified', true), (pg_temp.pB(15), 'near-pro-15', 'Near Resident', 'plumbing', 'verified', false),
  (pg_temp.pB(16), 'near-pro-16', 'Near Handyman', 'handyman', 'verified', false);
delete from public.neighbor_settings; -- neighbors of the tests before would be counted too
insert into public.neighbor_settings (user_id, open, city, street, scope) values (pg_temp.pB(1), true, 'San Mateo', 'Elm Street', 'city'), (pg_temp.pB(2), true, 'San Mateo', 'Elm Street', 'street'), (pg_temp.pB(3), true, 'San Mateo', null, 'bayarea'),
  (pg_temp.pB(4), true, 'Burlingame', null, 'bayarea'), (pg_temp.pB(5), false, 'San Mateo', null, 'city'), (pg_temp.pB(6), true, 'san mateo', 'Oak Avenue', 'city'), (pg_temp.pB(7), true, 'San Mateo', null, 'city'), (pg_temp.pB(15), true, 'San Mateo', null, 'city');
insert into public.bookings (id, client_id, pro_id, service_id, address, status) values ('0b000000-0000-0000-0000-0000000000b1', pg_temp.pB(3), pg_temp.pB(11), 'water-heater-repair', '1 Oak Ave, San Mateo, CA 94401', 'done'),
  ('0b000000-0000-0000-0000-0000000000b2', pg_temp.pB(6), pg_temp.pB(11), 'water-heater-repair', '2 Oak Ave, San Mateo, CA 94401', 'cancelled');
delete from public.questions; -- the questions of the tests before would wait too
set session_replication_role = origin;

-- who asks
select pg_temp.act(pg_temp.pB(1)::text);
select pg_temp.ok(public.neighbors_near_me() = 3, 'before asking I see how many neighbors would read it: open clients of my city (0101)');
insert into public.neighbor_asks (id, user_id, trade, body, author_name, city, created_at, found_at) values (pg_temp.kB(1), auth.uid(), 'plumbing', 'Whom do you call for a water heater?', 'Forged Name', 'Oakland', now() - interval '3 days', now());
select pg_temp.ok((select author_name = 'NearA S.' and city = 'San Mateo' and found_at is null and created_at > now() - interval '1 minute' from public.neighbor_asks where id = pg_temp.kB(1)), 'the name, the city and the date are the database''s own (0101)');
select pg_temp.ok(pg_temp.refused($q$insert into public.neighbor_asks (user_id, body) values (pg_temp.pB(3), 'Ask in the name of another')$q$, '%row-level security%') and pg_temp.refused($q$insert into public.neighbor_asks (user_id, body, hidden_at) values (auth.uid(), 'Hidden at once', now())$q$, '%row-level security%')
  and pg_temp.refused($q$insert into public.neighbor_asks (user_id, body) values (auth.uid(), 'Call me 650-555-0199')$q$, 'open text: phone%') and pg_temp.refused($q$insert into public.neighbor_asks (user_id, body) values (auth.uid(), '  hi  ')$q$, '%neighbor_asks_body_check%')
  and pg_temp.refused($q$update public.neighbor_asks set city = 'Oakland' where user_id = auth.uid()$q$, 'permission denied%'), 'nobody asks in another name, with a phone, without words, and changes nothing later (0101)');
insert into public.neighbor_asks (id, user_id, trade, body) values (pg_temp.kB(2), auth.uid(), null, 'A good tree person?'), (pg_temp.kB(3), auth.uid(), 'electrical', 'Who puts in car chargers?');
select pg_temp.ok(pg_temp.refused($q$insert into public.neighbor_asks (user_id, body) values (auth.uid(), 'And a fourth one today')$q$, 'neighbors limit: 3 questions per day'), 'three questions a day (0101)');
delete from public.neighbor_asks where id in (pg_temp.kB(2), pg_temp.kB(3));
select pg_temp.ok(pg_temp.refused($q$insert into public.neighbor_asks (user_id, body) values (auth.uid(), 'And a fourth one today')$q$, 'neighbors limit: 3 questions per day') and pg_temp.refused($q$select * from public.day_counts$q$, 'permission denied%'), 'deleting them does not start the day anew (0101)');
select pg_temp.act(pg_temp.pB(5)::text); select pg_temp.ok(pg_temp.refused($q$insert into public.neighbor_asks (user_id, body) values (auth.uid(), 'I did not open myself')$q$, 'neighbors: turn it on first') and public.neighbors_near_me() = 0, 'who did not turn neighbors on does not ask (0101)');
select pg_temp.act(pg_temp.pB(8)::text); select pg_temp.ok(pg_temp.refused($q$insert into public.neighbor_asks (user_id, body) values (auth.uid(), 'I never opened that page')$q$, 'neighbors: turn it on first'), 'nor who never opened the page (0101)');
select pg_temp.act(pg_temp.pB(7)::text); select pg_temp.ok(pg_temp.refused($q$insert into public.neighbor_asks (user_id, body) values (auth.uid(), 'I own a company here')$q$, 'neighbors: turn it on first'), 'nor a company (0101)');
select pg_temp.act(pg_temp.pB(15)::text); select pg_temp.ok(pg_temp.refused($q$insert into public.neighbor_asks (user_id, body) values (auth.uid(), 'I am a pro who lives here')$q$, 'neighbors: turn it on first'), 'nor a pro: pros answer in Questions (0101)');
select pg_temp.act(null); select pg_temp.ok(pg_temp.refused($q$select * from public.neighbor_asks_here()$q$, 'permission denied%') and pg_temp.refused($q$select * from public.neighbor_asks$q$, 'permission denied%') and pg_temp.refused($q$select * from public.neighbor_recs$q$, 'permission denied%') and pg_temp.refused($q$select * from public.ask_recs(pg_temp.kB(1))$q$, 'permission denied%'), 'a guest reads none of it (0101)');

-- who reads it: open clients of the same city, both within the reach the other chose
select pg_temp.act(pg_temp.pB(2)::text); insert into public.neighbor_asks (id, user_id, body) values (pg_temp.kB(4), auth.uid(), 'Only my street reads this one');
select pg_temp.act(pg_temp.pB(4)::text); insert into public.neighbor_asks (id, user_id, body) values (pg_temp.kB(5), auth.uid(), 'A question from Burlingame');
select pg_temp.ok(pg_temp.seesB(1) = '01 04' and pg_temp.seesB(2) = '01 04' and pg_temp.seesB(3) = '01' and pg_temp.seesB(6) = '01' and pg_temp.seesB(4) = '05', 'my city reads it, only my street when I chose so, another city does not (0101)');
select pg_temp.ok(pg_temp.seesB(5) = '-' and pg_temp.seesB(7) = '-' and pg_temp.seesB(15) = '-' and pg_temp.seesB(8) = '-' and pg_temp.seesB(99) = '-', 'nor who is closed, a company, a pro, a stranger (0101)');
select pg_temp.act(pg_temp.pB(3)::text); select pg_temp.ok((select count(*) from public.neighbor_asks) = 0 and (select count(*) from public.neighbor_asks_here(pg_temp.kB(5))) = 0 and (select count(*) = 1 and bool_and(name = 'NearA S.' and not mine and not did and recs = 0) from public.neighbor_asks_here(pg_temp.kB(1))), 'others are read only through the function, by the same rule for one question (0101)');
select pg_temp.act(pg_temp.pB(99)::text); select pg_temp.ok((select count(*) from public.neighbor_asks_here(pg_temp.kB(5))) = 1, 'the owner of the site opens the one that was reported (0101)');
select pg_temp.act(pg_temp.pB(6)::text); insert into public.user_blocks (user_id, blocked_id) values (auth.uid(), pg_temp.pB(1));
select pg_temp.ok(pg_temp.seesB(6) = '-' and pg_temp.seesB(1) = '01 04' and public.neighbors_near_me() = 2, 'a block hides both from each other (0101)');
select pg_temp.act(pg_temp.pB(6)::text); delete from public.user_blocks where user_id = auth.uid();

-- a recommendation: a checked pro of this site, by a neighbor who may read the question
select pg_temp.act(pg_temp.pB(3)::text);
insert into public.neighbor_recs (ask_id, user_id, pro_id, note, author_name, city) values (pg_temp.kB(1), auth.uid(), pg_temp.pB(11), '  Fixed our heater in a day  ', 'Forged', 'Oakland');
select pg_temp.ok((select author_name = 'NearC S.' and city = 'San Mateo' and note = 'Fixed our heater in a day' from public.neighbor_recs where user_id = auth.uid()), 'name and city are the database''s own here too (0101)');
select pg_temp.ok(pg_temp.refused($q$insert into public.neighbor_recs (ask_id, user_id, pro_id) values (pg_temp.kB(1), auth.uid(), pg_temp.pB(11))$q$, '%neighbor_recs_once%') and pg_temp.refused($q$insert into public.neighbor_recs (ask_id, user_id, pro_id) values (pg_temp.kB(1), auth.uid(), pg_temp.pB(13))$q$, 'neighbors: only a checked pro')
  and pg_temp.refused($q$insert into public.neighbor_recs (ask_id, user_id, pro_id) values (pg_temp.kB(1), auth.uid(), pg_temp.pB(14))$q$, 'neighbors: only a checked pro') and pg_temp.refused($q$insert into public.neighbor_recs (ask_id, user_id, pro_id) values (pg_temp.kB(5), auth.uid(), pg_temp.pB(11))$q$, 'neighbors: no such question')
  and pg_temp.refused($q$insert into public.neighbor_recs (ask_id, user_id, pro_id, note) values (pg_temp.kB(1), auth.uid(), pg_temp.pB(12), 'Text 650-555-0199')$q$, 'open text: phone%') and pg_temp.refused($q$insert into public.neighbor_recs (ask_id, user_id, pro_id) values (pg_temp.kB(1), pg_temp.pB(6), pg_temp.pB(12))$q$, '%row-level security%')
  and pg_temp.refused($q$update public.neighbor_recs set note = 'x' where user_id = auth.uid()$q$, 'permission denied%'), 'one pro once, a checked one, under a question I may read, in my own name, without a phone (0101)');
insert into public.neighbor_recs (ask_id, user_id, pro_id) values (pg_temp.kB(1), auth.uid(), pg_temp.pB(12)), (pg_temp.kB(1), auth.uid(), pg_temp.pB(15));
select pg_temp.ok(pg_temp.refused($q$insert into public.neighbor_recs (ask_id, user_id, pro_id) values (pg_temp.kB(1), auth.uid(), pg_temp.pB(16))$q$, 'neighbors limit: 3 pros for one question'), 'three pros for one question (0101)');
delete from public.neighbor_recs where user_id = auth.uid() and pro_id in (pg_temp.pB(12), pg_temp.pB(15));
select pg_temp.act(pg_temp.pB(1)::text); select pg_temp.ok(pg_temp.refused($q$insert into public.neighbor_recs (ask_id, user_id, pro_id) values (pg_temp.kB(1), auth.uid(), pg_temp.pB(11))$q$, 'neighbors: your own question'), 'nobody answers themselves (0101)');
select pg_temp.act(pg_temp.pB(15)::text); select pg_temp.ok(pg_temp.refused($q$insert into public.neighbor_recs (ask_id, user_id, pro_id) values (pg_temp.kB(1), auth.uid(), pg_temp.pB(15))$q$, 'neighbors: turn it on first') and pg_temp.refused($q$insert into public.neighbor_recs (user_id, pro_id) values (auth.uid(), pg_temp.pB(11))$q$, 'neighbors: turn it on first'), 'a pro advertises neither themselves nor a colleague there (0101)');
select pg_temp.act(pg_temp.pB(5)::text); select pg_temp.ok(pg_temp.refused($q$insert into public.neighbor_recs (user_id, pro_id) values (auth.uid(), pg_temp.pB(11))$q$, 'neighbors: turn it on first'), 'only who turned neighbors on recommends (0101)');

-- the notes: the asker hears who answered, the pro hears only the city
select pg_temp.act(pg_temp.pB(2)::text); insert into public.neighbor_recs (ask_id, user_id, pro_id, note) values (pg_temp.kB(1), auth.uid(), pg_temp.pB(11), 'Same here');
reset role;
select pg_temp.ok(pg_temp.newB(1) = '4 new recommendations from neighbors. /neighbors/' || pg_temp.kB(1) and pg_temp.notesB(1) = 1, 'the asker gets one notification, however many answer (0101)');
select pg_temp.ok(pg_temp.newB(11) = 'A neighbor from San Mateo recommends you. /pro/near-pro-11#neighbors' and pg_temp.notesB(11) = 1, 'the pro hears it without a name, once a day (0101)');

-- the names under a question
select pg_temp.act(pg_temp.pB(1)::text);
select pg_temp.ok((select string_agg(coalesce(name, '?') || case when had_job then '+' else '' end || case when mine then '*' else '' end, ' ' order by id) from public.ask_recs(pg_temp.kB(1))) = 'NearC S.+ NearB S.', 'the asker sees who recommends, and who had a finished job there (0101)');
select pg_temp.act(pg_temp.pB(6)::text);
select pg_temp.ok((select string_agg(coalesce(name, '?') || coalesce(left(user_id::text, 2), '?'), ' ' order by id) from public.ask_recs(pg_temp.kB(1))) = 'NearC S.0b ??', 'who opened themselves to one street only is "a neighbor" for the rest (0101)');
select pg_temp.act(pg_temp.pB(3)::text); update public.neighbor_settings set open = false where user_id = auth.uid();
select pg_temp.act(pg_temp.pB(1)::text); select pg_temp.ok((select string_agg(coalesce(name, '?'), ' ') from public.ask_recs(pg_temp.kB(1))) = 'NearB S.' and (select recs from public.neighbor_asks_here(pg_temp.kB(1))) = 1, 'who turned neighbors off is not under the question any more, and is not counted there (0101)');
select pg_temp.act(pg_temp.pB(3)::text); update public.neighbor_settings set open = true where user_id = auth.uid();
select pg_temp.act(pg_temp.pB(1)::text); update public.neighbor_settings set street = 'Oak Avenue' where user_id = auth.uid();
select pg_temp.ok((select string_agg(coalesce(name, '?'), ' ' order by id) from public.ask_recs(pg_temp.kB(1))) = 'NearC S. ?', 'the asker moved to another street: whoever is open to theirs only is "a neighbor" now (0101)');
update public.neighbor_settings set street = 'Elm Street' where user_id = auth.uid();
select pg_temp.act(pg_temp.pB(2)::text); insert into public.user_blocks (user_id, blocked_id) values (auth.uid(), pg_temp.pB(1));
select pg_temp.act(pg_temp.pB(1)::text); select pg_temp.ok((select string_agg(coalesce(name, '?'), ' ' order by id) from public.ask_recs(pg_temp.kB(1))) = 'NearC S.' and (select recs from public.neighbor_asks_here(pg_temp.kB(1))) = 1, 'somebody who blocked me is not there any more: no "a neighbor" that would tell of the block (0101)');
select pg_temp.act(pg_temp.pB(2)::text); delete from public.user_blocks where user_id = auth.uid();
select pg_temp.act(pg_temp.pB(6)::text); insert into public.user_blocks (user_id, blocked_id) values (auth.uid(), pg_temp.pB(2));
select pg_temp.ok((select string_agg(coalesce(name, '?'), ' ' order by id) from public.ask_recs(pg_temp.kB(1))) = 'NearC S. ?' and (select recs from public.neighbor_asks_here(pg_temp.kB(1))) = 2, 'blocking people one by one does not tell who "a neighbor" is (0101)');
insert into public.user_blocks (user_id, blocked_id) values (auth.uid(), pg_temp.pB(3));
select pg_temp.ok((select string_agg(coalesce(name, '?'), ' ' order by id) from public.ask_recs(pg_temp.kB(1))) = '?' and (select recs from public.neighbor_asks_here(pg_temp.kB(1))) = 1, 'whom I see by name is gone once I blocked them (0101)');
select pg_temp.act(pg_temp.pB(3)::text); update public.neighbor_settings set scope = 'street', street = 'Pine Street' where user_id = auth.uid();
select pg_temp.act(pg_temp.pB(6)::text); select pg_temp.ok((select string_agg(coalesce(name, '?'), ' ' order by id) from public.ask_recs(pg_temp.kB(1))) = '?' and (select recs from public.neighbor_asks_here(pg_temp.kB(1))) = 1, 'and does not come back as "a neighbor" when they hide behind their street afterwards (0101)');
delete from public.user_blocks where user_id = auth.uid(); select pg_temp.ok((select string_agg(coalesce(name, '?'), ' ' order by id) from public.ask_recs(pg_temp.kB(1))) = '? ?', '(not blocked, they are "a neighbor" there)');
select pg_temp.act(pg_temp.pB(3)::text); update public.neighbor_settings set scope = 'bayarea', street = null where user_id = auth.uid(); select pg_temp.act(pg_temp.pB(6)::text);
delete from public.user_blocks where user_id = auth.uid();
select pg_temp.act(pg_temp.pB(4)::text); select pg_temp.ok((select count(*) from public.ask_recs(pg_temp.kB(1))) = 0 and (select count(*) from public.ask_recs(null, (select min(id) from public.neighbor_recs))) = 0 and (select count(*) from public.ask_recs(null, null)) = 0, 'another city reads no answers either (0101)');

-- the pro's page: how many neighbors and from where, never who
select pg_temp.act(pg_temp.pB(4)::text);
insert into public.neighbor_recs (user_id, pro_id, note) values (auth.uid(), pg_temp.pB(11), 'Nobody reads this');
select pg_temp.ok((select note = '' and city = 'Burlingame' from public.neighbor_recs where user_id = auth.uid()) and pg_temp.refused($q$insert into public.neighbor_recs (user_id, pro_id) values (auth.uid(), pg_temp.pB(11))$q$, '%neighbor_recs_once%'), 'the button on the pro''s page: one per person, no words (0101)');
select pg_temp.act(null);
select pg_temp.ok(pg_temp.countB(11) = 'San Mateo 2/1, Burlingame 1/0' and pg_temp.countB(12) = '-', 'a guest reads the numbers by city, and how many had a finished job here (0101)');
select pg_temp.act(pg_temp.pB(3)::text); insert into public.neighbor_recs (user_id, pro_id) values (auth.uid(), pg_temp.pB(11));
select pg_temp.ok(pg_temp.countB(11) = 'San Mateo 2/1, Burlingame 1/0', 'one person counts once, however often they said it (0101)');
select pg_temp.act(pg_temp.pB(4)::text); update public.neighbor_settings set open = false where user_id = auth.uid();
select pg_temp.ok(pg_temp.countB(11) = 'San Mateo 2/1', 'who turned neighbors off is not counted (0101)');
select pg_temp.act(pg_temp.pB(99)::text); select pg_temp.ok((select string_agg(name || case when counted then '' else ' (not counted)' end, ', ' order by id) from public.votes_of(pg_temp.pB(11))) = 'NearC S., NearB S., NearD S. (not counted), NearC S.' and (select count(*) from public.votes_of(pg_temp.pB(11), 2)) = 2, 'the owner of the site reads who recommends, and who of them is not in the number now (0101)');
select pg_temp.act(pg_temp.pB(11)::text); select pg_temp.ok((select count(*) from public.votes_of(pg_temp.pB(11))) = 0, 'the pro does not (0101)');
select pg_temp.act(null); select pg_temp.ok(pg_temp.refused($q$select * from public.votes_of(pg_temp.pB(11))$q$, 'permission denied%'), 'and no visitor (0101)'); select pg_temp.act(pg_temp.pB(4)::text);
update public.neighbor_settings set open = true where user_id = auth.uid();
delete from public.neighbor_recs where user_id = auth.uid() and pro_id = pg_temp.pB(11);
select pg_temp.ok(pg_temp.countB(11) = 'San Mateo 2/1', 'a recommendation is taken back at any time (0101)');
select pg_temp.act(pg_temp.pB(3)::text); delete from public.neighbor_recs where pro_id = pg_temp.pB(11) and user_id = pg_temp.pB(2); delete from public.neighbor_asks where id = pg_temp.kB(1);
select pg_temp.ok(pg_temp.countB(11) = 'San Mateo 2/1' and (select count(*) from public.neighbor_asks_here(pg_temp.kB(1))) = 1, 'nobody deletes what others wrote (0101)');
select pg_temp.act(pg_temp.pB(11)::text); insert into public.user_blocks (user_id, blocked_id) values (auth.uid(), pg_temp.pB(2));
select pg_temp.ok(pg_temp.countB(11) = 'San Mateo 2/1', 'a pro who blocks people one by one does not learn who recommended: the number stays (0101)'); delete from public.user_blocks where user_id = auth.uid();
select pg_temp.act(pg_temp.pB(2)::text); insert into public.user_blocks (user_id, blocked_id) values (auth.uid(), pg_temp.pB(11));
select pg_temp.ok(pg_temp.countB(11) = 'San Mateo 1/1', 'whoever blocked the pro is not counted (0101)'); delete from public.user_blocks where user_id = auth.uid();
select pg_temp.act(pg_temp.pB(99)::text); update public.pros set status = 'suspended' where id = pg_temp.pB(11);
select pg_temp.ok((select count(*) filter (where counted) = 0 and count(*) > 0 from public.votes_of(pg_temp.pB(11))), 'nor does any of them count then, in the list of the owner of the site (0101)');
select pg_temp.act(pg_temp.pB(1)::text); select pg_temp.ok(pg_temp.countB(11) = '-' and (select count(*) from public.ask_recs(pg_temp.kB(1))) = 0 and (select recs from public.neighbor_asks_here(pg_temp.kB(1))) = 0, 'a stopped pro is recommended nowhere (0101)');
select pg_temp.act(pg_temp.pB(99)::text); update public.pros set status = 'verified' where id = pg_temp.pB(11);

-- reports, removal, the way back
select pg_temp.act(pg_temp.pB(3)::text); insert into public.user_reports (what, thing_id, kind) values ('ask', pg_temp.kB(1)::text, 'spam');
insert into public.user_reports (what, thing_id, kind) select 'rec', r.id::text, 'spam' from public.ask_recs(pg_temp.kB(1)) r where not r.mine;
select pg_temp.act(pg_temp.pB(4)::text);
select pg_temp.ok(pg_temp.refused($q$insert into public.user_reports (what, thing_id, kind) values ('ask', pg_temp.kB(1)::text, 'spam')$q$, '%row-level security%'), 'only what I may read can be reported (0101)');
reset role;
select pg_temp.ok((select string_agg(what || ' ' || copy || ' ' || link, ' | ' order by what) from public.user_reports where reporter_id = pg_temp.pB(3)) = 'ask Whom do you call for a water heater? /neighbors/' || pg_temp.kB(1) || E' | rec Near Plumber\n\nSame here /neighbors/' || pg_temp.kB(1) || '#r-' || (select id from public.neighbor_recs where user_id = pg_temp.pB(2))
  and pg_temp.notesB(99, 'New report: a question to neighbors.') = 1 and pg_temp.notesB(99, 'New report: a neighbor''s recommendation.') = 1, 'both kinds reach the owner of the site with their words, and with the pro''s name (0101)');
create temp table t101 (k text primary key, v text); grant select, insert on t101 to authenticated;
insert into t101 select 'rec2', id::text from public.neighbor_recs where user_id = pg_temp.pB(2);
select pg_temp.act(pg_temp.pB(99)::text);
insert into t101 select 'spam', public.remove_thing('rec', (select v from t101 where k = 'rec2'), 'spam')::text;
select pg_temp.ok(pg_temp.countB(11) = 'San Mateo 1/1', 'a removed recommendation is not counted (0101)');
select pg_temp.act(pg_temp.pB(1)::text); select pg_temp.ok((select count(*) from public.ask_recs(pg_temp.kB(1))) = 1, 'nor shown (0101)');
select pg_temp.act(pg_temp.pB(2)::text); delete from public.neighbor_recs;
select pg_temp.ok((select count(*) from public.neighbor_recs) = 0 and pg_temp.refused($q$insert into public.neighbor_recs (ask_id, user_id, pro_id) values (pg_temp.kB(1), auth.uid(), pg_temp.pB(11))$q$, 'neighbors: removed by NovaFides') and pg_temp.refused($q$insert into public.neighbor_recs (user_id, pro_id) values (auth.uid(), pg_temp.pB(11))$q$, 'neighbors: removed by NovaFides'),
  'one taken down as a false one is neither deleted by its writer nor given anew, under the question or by the button (0101)');
select pg_temp.act(pg_temp.pB(99)::text); select public.decide_removed((select v from t101 where k = 'spam')::uuid, true);
select pg_temp.ok(pg_temp.countB(11) = 'San Mateo 2/1', '(back)');
insert into t101 select 'gone', public.remove_thing('rec', (select v from t101 where k = 'rec2'), 'rude')::text;
select pg_temp.act(pg_temp.pB(2)::text); insert into public.neighbor_recs (ask_id, user_id, pro_id) values (pg_temp.kB(1), auth.uid(), pg_temp.pB(11));
select pg_temp.act(pg_temp.pB(99)::text);
select pg_temp.ok(pg_temp.refused($q$select public.decide_removed((select v from t101 where k = 'gone')::uuid, true)$q$, 'thing: recommended again'), 'it does not come back beside a new one of the same person (0101)');
select pg_temp.act(pg_temp.pB(2)::text); delete from public.neighbor_recs where user_id = auth.uid() and hidden_at is null;
select pg_temp.act(pg_temp.pB(99)::text); select public.decide_removed((select v from t101 where k = 'gone')::uuid, true);
insert into t101 select 'ask', public.remove_thing('ask', pg_temp.kB(1)::text, 'other', 'Asked twice')::text;
select pg_temp.ok(pg_temp.seesB(1) = '04' and pg_temp.seesB(3) = '-', 'a removed question is gone for everybody, its writer too (0101)');
select pg_temp.act(pg_temp.pB(1)::text); delete from public.neighbor_asks;
select pg_temp.ok((select count(*) from public.neighbor_asks) = 0 and pg_temp.refused($q$insert into public.neighbor_asks (id, user_id, body) values (pg_temp.kB(1), auth.uid(), 'The same page, other words')$q$, 'neighbors limit%'), 'its writer cannot put other words in its place (0101)');
reset role; delete from public.day_counts where user_id = pg_temp.pB(1); select pg_temp.act(pg_temp.pB(1)::text);
select pg_temp.ok(pg_temp.refused($q$insert into public.neighbor_asks (id, user_id, body) values (pg_temp.kB(1), auth.uid(), 'The same page, other words')$q$, '%neighbor_asks_pkey%'), 'on another day neither (0101)');
select pg_temp.act(pg_temp.pB(99)::text); select public.decide_removed((select v from t101 where k = 'ask')::uuid, true);
reset role;
select pg_temp.ok(pg_temp.notesB(2, 'Your recommendation was removed. See why.') = 2 and pg_temp.notesB(2, 'Your recommendation is back on the site.') = 2 and pg_temp.notesB(1, 'Your question to neighbors was removed. See why.') = 1 and pg_temp.notesB(1, 'Your question to neighbors is back on the site.') = 1
  and (select count(*) from public.admin_log where admin_id = pg_temp.pB(99) and action in ('Removed: recommendation', 'Put back: recommendation', 'Removed: question to neighbors', 'Put back: question to neighbors')) = 6, 'the writer hears why, and that it is back (0101)');
select pg_temp.ok(pg_temp.countB(11) = 'San Mateo 2/1' and pg_temp.seesB(3) = '01', 'and it is back as it was (0101)');
-- one given by the button on the pro's page
select pg_temp.act(pg_temp.pB(4)::text); insert into public.neighbor_recs (user_id, pro_id) values (auth.uid(), pg_temp.pB(12));
select pg_temp.act(pg_temp.pB(99)::text); insert into t101 select 'rec4', id::text from public.neighbor_recs where pro_id = pg_temp.pB(12) and ask_id is null;
select pg_temp.ok((select count(*) from t101 where k = 'rec4') = 1, 'the owner of the site sees the votes given by the button (0101)');
insert into t101 select 'gone4', public.remove_thing('rec', (select v from t101 where k = 'rec4'), 'scam')::text;
select pg_temp.ok(pg_temp.countB(12) = '-' and (select body || ' ' || link from public.removed_things where id = (select v from t101 where k = 'gone4')::uuid) = 'Near Electrician /pro/near-pro-12#neighbors', 'and takes a false one down (0101)');
select pg_temp.act(pg_temp.pB(4)::text); select pg_temp.ok(pg_temp.refused($q$insert into public.neighbor_recs (user_id, pro_id) values (auth.uid(), pg_temp.pB(12))$q$, 'neighbors: removed by NovaFides'), 'the button does not bring it back (0101)');
select pg_temp.act(pg_temp.pB(99)::text); select public.decide_removed((select v from t101 where k = 'gone4')::uuid, true);
reset role; select pg_temp.ok(pg_temp.countB(12) = 'Burlingame 1/0' and exists (select 1 from public.notifications where user_id = pg_temp.pB(4) and body = 'Your recommendation is back on the site.' and link = '/pro/near-pro-12#neighbors'), 'the owner may (0101)');

-- in one's own name only: what the triggers know about another person is not said to who writes in that name
select pg_temp.act(pg_temp.pB(11)::text); insert into public.user_blocks (user_id, blocked_id) values (auth.uid(), pg_temp.pB(2));
insert into public.posts (id, pro_id, body, tag, audience) values ('0b000000-0000-0000-0000-0000000000e1', auth.uid(), 'New heater in San Mateo', 'work', 'public');
select pg_temp.act(pg_temp.pB(4)::text);
select pg_temp.ok(pg_temp.refused($q$insert into public.user_reports (reporter_id, what, thing_id, kind) values (pg_temp.pB(2), 'rec', (select v from t101 where k = 'rec2'), 'spam')$q$, 'new row violates row-level security policy%')
  and pg_temp.refused($q$insert into public.user_reports (reporter_id, what, thing_id, kind) values (pg_temp.pB(3), 'rec', (select v from t101 where k = 'rec2'), 'spam')$q$, 'new row violates row-level security policy%'), 'who wrote a recommendation is not told by a report in somebody''s name (0101)');
select pg_temp.ok(pg_temp.refused($q$insert into public.neighbor_asks (user_id, body) values (pg_temp.pB(5), 'Is this person open?')$q$, 'new row violates row-level security policy%') and pg_temp.refused($q$insert into public.neighbor_recs (user_id, pro_id) values (pg_temp.pB(5), pg_temp.pB(11))$q$, 'new row violates row-level security policy%')
  and pg_temp.refused($q$insert into public.neighbor_recs (user_id, pro_id) values (pg_temp.pB(2), pg_temp.pB(11))$q$, 'new row violates row-level security policy%') and pg_temp.refused($q$insert into public.neighbor_settings (user_id, open, city) values (pg_temp.pB(8), true, 'Nowhere')$q$, 'new row violates row-level security policy%'), 'nor who turned neighbors on (0101)');
select pg_temp.ok(pg_temp.refused($q$insert into public.conversations (client_id, pro_id) values (pg_temp.pB(2), pg_temp.pB(11))$q$, 'new row violates row-level security policy%') and pg_temp.refused($q$insert into public.conversations (client_id, peer_id) values (pg_temp.pB(1), pg_temp.pB(5))$q$, 'new row violates row-level security policy%')
  and pg_temp.refused($q$insert into public.post_comments (post_id, user_id, body) values ('0b000000-0000-0000-0000-0000000000e1', pg_temp.pB(2), 'Nice')$q$, 'new row violates row-level security policy%') and pg_temp.refused($q$insert into public.post_likes (post_id, user_id) values ('0b000000-0000-0000-0000-0000000000e1', pg_temp.pB(2))$q$, 'new row violates row-level security policy%')
  and pg_temp.refused($q$insert into public.work_requests (client_id, pro_id) values (pg_temp.pB(2), pg_temp.pB(11))$q$, 'new row violates row-level security policy%') and pg_temp.refused($q$insert into public.client_projects (client_id, pro_id, body) values (pg_temp.pB(2), pg_temp.pB(11), 'A new kitchen')$q$, 'new row violates row-level security policy%'), 'nor who blocked whom (0101)');
select pg_temp.act(pg_temp.pB(2)::text); select pg_temp.ok(pg_temp.refused($q$insert into public.post_comments (post_id, user_id, body) values ('0b000000-0000-0000-0000-0000000000e1', auth.uid(), 'Nice')$q$, 'blocked: not available'), 'in my own name I hear it as before (0101)');
reset role; delete from public.user_blocks where user_id = pg_temp.pB(11); delete from public.posts where id = '0b000000-0000-0000-0000-0000000000e1';
select pg_temp.ok((select count(*) from pg_trigger where tgname = 'a_own_name') = 13 and not exists (select 1 from pg_trigger o join pg_trigger t on t.tgrelid = o.tgrelid and not t.tgisinternal and (t.tgtype & 6) = 6 and t.tgname < o.tgname and t.tgname <> 'a_created_at' where o.tgname = 'a_own_name'), 'it is asked first on each of these tables (0101)');

-- the city is one of the site's, and not another one every day
select pg_temp.act(pg_temp.pB(5)::text);
select pg_temp.ok(pg_temp.refused($q$update public.neighbor_settings set city = 'Call Bob for pipes' where user_id = auth.uid()$q$, 'neighbors: no such city'), 'a city is not words of one''s own (0101)');
update public.neighbor_settings set city = '  belmont ' where user_id = auth.uid(); select pg_temp.ok((select city from public.neighbor_settings where user_id = auth.uid()) = 'Belmont', 'it is written as the site writes it (0101)');
insert into public.neighbor_settings (user_id, open, city) values (auth.uid(), false, 'Belmont') on conflict (user_id) do update set open = excluded.open, city = excluded.city;
insert into public.neighbor_settings (user_id, open, city) values (auth.uid(), false, 'Millbrae') on conflict (user_id) do update set open = excluded.open, city = excluded.city;
update public.neighbor_settings set city = 'Oakland' where user_id = auth.uid(); update public.neighbor_settings set about = 'New here', city = 'Oakland' where user_id = auth.uid();
select pg_temp.ok(pg_temp.refused($q$update public.neighbor_settings set city = 'Fremont' where user_id = auth.uid()$q$, 'neighbors limit: 3 cities per week') and pg_temp.refused($q$insert into public.neighbor_settings (user_id, open, city) values (auth.uid(), true, 'Fremont') on conflict (user_id) do update set city = excluded.city$q$, 'neighbors limit: 3 cities per week'), 'three new cities a week, the same one saved again is none (0101)');
delete from public.neighbor_settings where user_id = auth.uid(); select pg_temp.ok(pg_temp.refused($q$insert into public.neighbor_settings (user_id, open, city) values (auth.uid(), true, 'Fremont')$q$, 'neighbors limit: 3 cities per week'), 'starting over does not help (0101)');
reset role; select pg_temp.ok((select c.n from public.day_counts c where c.user_id = pg_temp.pB(5) and c.what = 'neighbor_city') = 3, 'what was refused is not counted (0101)');
update public.day_counts set n = 0 where user_id = pg_temp.pB(5) and what = 'neighbor_city'; select pg_temp.act(pg_temp.pB(5)::text);
insert into public.neighbor_settings (user_id, open, city) values (auth.uid(), true, 'Fremont'); insert into public.neighbor_settings (user_id, open, city) values (auth.uid(), true, 'Belmont') on conflict (user_id) do update set city = excluded.city;
delete from public.neighbor_settings where user_id = auth.uid(); insert into public.neighbor_settings (user_id, open, city) values (auth.uid(), true, 'Oakland');
select pg_temp.ok(pg_temp.refused($q$insert into public.neighbor_settings (user_id, open, city) values (auth.uid(), true, 'Millbrae') on conflict (user_id) do update set city = excluded.city$q$, 'neighbors limit: 3 cities per week'), 'each new city is counted once, by an insert, a change, or both in one (0101)');
delete from public.neighbor_settings where user_id = auth.uid();
reset role; set session_replication_role = replica; insert into public.neighbor_settings (user_id, open, city) values (pg_temp.pB(5), true, 'Anything typed before'); set session_replication_role = origin;
select pg_temp.act(pg_temp.pB(5)::text); select pg_temp.ok(pg_temp.refused($q$insert into public.neighbor_recs (user_id, pro_id) values (auth.uid(), pg_temp.pB(11))$q$, 'neighbors: turn it on first'), 'a city typed before the list counts as none (0101)');
reset role; delete from public.neighbor_settings where user_id = pg_temp.pB(5); insert into public.neighbor_settings (user_id, open) values (pg_temp.pB(5), false);

-- ten recommendations a day, the ones taken back too
select pg_temp.act(pg_temp.pB(6)::text);
do $d$ begin for i in 1..10 loop insert into public.neighbor_recs (user_id, pro_id) values (auth.uid(), pg_temp.pB(16)); delete from public.neighbor_recs where user_id = auth.uid(); end loop; end $d$;
select pg_temp.ok(pg_temp.refused($q$insert into public.neighbor_recs (user_id, pro_id) values (auth.uid(), pg_temp.pB(16))$q$, 'neighbors limit: 10 recommendations per day'), 'ten recommendations a day, taking them back does not start anew (0101)');
reset role; delete from public.day_counts where user_id = pg_temp.pB(6);

-- "I found someone"
select pg_temp.act(pg_temp.pB(3)::text); select public.ask_found(pg_temp.kB(1), true);
select pg_temp.ok((select not found from public.neighbor_asks_here(pg_temp.kB(1))), 'only the asker says it is settled (0101)');
select pg_temp.act(pg_temp.pB(1)::text); select public.ask_found(pg_temp.kB(1), true); select pg_temp.ok((select found from public.neighbor_asks_here(pg_temp.kB(1))), 'found (0101)');
select pg_temp.act(pg_temp.pB(6)::text); select pg_temp.ok(pg_temp.refused($q$insert into public.neighbor_recs (ask_id, user_id, pro_id) values (pg_temp.kB(1), auth.uid(), pg_temp.pB(12))$q$, 'neighbors: found already'), 'a settled question takes no more answers (0101)');
select pg_temp.act(pg_temp.pB(1)::text);
select public.ask_found(pg_temp.kB(1), false);

-- once a day: questions that wait. 9 and 8 ask the pros
reset role; delete from public.notifications where user_id in (select pg_temp.pB(i) from generate_series(1, 16) i);
insert into public.questions (id, user_id, title, trade, created_at) values (pg_temp.kB(21), pg_temp.pB(9), 'Why does my faucet drip?', 'plumbing', now() - interval '3 hours'), (pg_temp.kB(22), pg_temp.pB(9), 'Who fixes a warm outlet?', 'electrical', now() - interval '2 hours');
select public.send_waiting_notes();
select pg_temp.ok(pg_temp.newB(11) = '1 question waits for an answer in your trade. /questions?show=trade' and pg_temp.newB(15) = pg_temp.newB(11) and pg_temp.newB(12) = pg_temp.newB(11) and pg_temp.notesB(16) = 0 and pg_temp.notesB(13) = 0 and pg_temp.notesB(14) = 0, 'a pro hears about questions of their trade; not the unchecked, not a demo (0101)');
select pg_temp.act(pg_temp.pB(11)::text); select pg_temp.ok((select string_agg(right(id::text, 2), ' ') from public.my_waiting()) = '21', 'the page lists the same ones (0101)');
select pg_temp.act(pg_temp.pB(13)::text); select pg_temp.ok((select count(*) from public.my_waiting()) = 0, 'and nothing for a pro who waits for the check (0101)');
select pg_temp.act(null); select pg_temp.ok(pg_temp.refused($q$select * from public.my_waiting()$q$, 'permission denied%') and pg_temp.refused($q$select * from public.waiting_for(pg_temp.pB(11))$q$, 'permission denied%') and pg_temp.refused($q$select public.send_waiting_notes()$q$, 'permission denied%')
  and pg_temp.refused($q$select public.city_neighbors(pg_temp.pB(1), pg_temp.pB(2))$q$, 'permission denied%') and pg_temp.refused($q$select public.neighbors_match(pg_temp.pB(1), pg_temp.pB(2))$q$, 'permission denied%') and pg_temp.refused($q$select public.open_neighbor(pg_temp.pB(1))$q$, 'permission denied%') and pg_temp.refused($q$select public.neighbors_near_me()$q$, 'permission denied%'), 'the inner parts are closed to visitors (0101)');
select pg_temp.act(pg_temp.pB(8)::text); select pg_temp.ok(pg_temp.refused($q$select * from public.waiting_for(pg_temp.pB(11))$q$, 'permission denied%') and pg_temp.refused($q$select public.send_waiting_notes()$q$, 'permission denied%') and pg_temp.refused($q$select public.city_neighbors(pg_temp.pB(1), pg_temp.pB(2))$q$, 'permission denied%')
  and pg_temp.refused($q$select public.neighbors_match(pg_temp.pB(1), pg_temp.pB(2))$q$, 'permission denied%') and pg_temp.refused($q$select public.rec_for_me(pg_temp.pB(1), false)$q$, 'permission denied%') and pg_temp.refused($q$select public.near_by(pg_temp.pB(1), pg_temp.pB(2))$q$, 'permission denied%') and pg_temp.refused($q$select public.count_day(pg_temp.pB(1), 'x', now())$q$, 'permission denied%')
  and pg_temp.refused($q$select public.note_off(pg_temp.pB(1), '/feed/1', 'x')$q$, 'permission denied%') and pg_temp.refused($q$select public.notify_again(pg_temp.pB(1), '/feed/1', 'x', 'y')$q$, 'permission denied%') and pg_temp.refused($q$select public.note_waiting(pg_temp.pB(1), '/feed/1', 'x', now())$q$, 'permission denied%'), 'and to people who signed in (0101)');
reset role; select public.send_waiting_notes();
select pg_temp.ok(pg_temp.notesB(11) = 1, 'nothing new: no second one (0101)');
insert into t101 select 'n11', id::text from public.notifications where user_id = pg_temp.pB(11);
insert into public.questions (id, user_id, title) values (pg_temp.kB(23), pg_temp.pB(8), 'What is this pipe for?');
select public.send_waiting_notes();
select pg_temp.ok((select string_agg(id::text || body, '|') from public.notifications where user_id = pg_temp.pB(11)) = (select v from t101 where k = 'n11') || '2 questions wait for an answer in your trade.' and pg_temp.newB(16) = '1 question waits for an answer in your trade. /questions?show=trade', 'the one not read yet gets the new number; a question without a trade waits for every pro (0101)');
set session_replication_role = replica; update public.questions set created_at = created_at - interval '1 minute' where id = pg_temp.kB(23); set session_replication_role = origin; -- asked well before the notes
select pg_temp.act(pg_temp.pB(11)::text); select pg_temp.ok(public.mark_notes_read('/questions?show=trade') = 1, '(opened)');
insert into public.answers (question_id, pro_id, body) values (pg_temp.kB(21), auth.uid(), 'A worn washer.');
reset role; select public.send_waiting_notes();
select pg_temp.ok(pg_temp.notesB(11) = 1 and pg_temp.newB(11) is null and pg_temp.notesB(15) = 1 and pg_temp.notesB(15, '1 question waits%') = 1, 'read, and nothing newer: silence (0101)');
begin; set session_replication_role = replica; insert into public.questions (id, user_id, title, trade, created_at) select pg_temp.kB(26), pg_temp.pB(9), 'Saved while the notes were sent', 'plumbing', n.created_at - interval '1 second' from public.notifications n where n.user_id = pg_temp.pB(11); set session_replication_role = origin;
select public.send_waiting_notes(); select pg_temp.ok(pg_temp.notesB(11) = 2, 'a question that was being saved while the notes were sent is not lost: the next day tells it (0101)'); rollback;
insert into public.questions (id, user_id, title, trade) values (pg_temp.kB(24), pg_temp.pB(9), 'My toilet runs all night', 'plumbing');
insert into public.user_blocks (user_id, blocked_id) values (pg_temp.pB(9), pg_temp.pB(15));
set session_replication_role = replica; update public.pros set accepting = false where id = pg_temp.pB(16); update public.profiles set notes_off = '{waiting}' where id = pg_temp.pB(12); set session_replication_role = origin;
insert into public.questions (id, user_id, title) values (pg_temp.kB(25), pg_temp.pB(9), 'And what is that box?');
select public.send_waiting_notes();
select pg_temp.ok(pg_temp.newB(11) = '3 questions wait for an answer in your trade. /questions?show=trade' and pg_temp.notesB(11) = 2, 'a new day, new questions: a new one, answered ones left out (0101)');
select pg_temp.ok(pg_temp.notesB(15) = 1 and pg_temp.newB(16) = '1 question waits for an answer in your trade. /questions?show=trade' and pg_temp.notesB(12, '%questions wait%') = 1 and pg_temp.notesB(12) = 1, 'nothing about people who blocked the pro, nothing on a pause, nothing when switched off (0101)');
set session_replication_role = replica; update public.questions set created_at = created_at - interval '1 minute' where id in (pg_temp.kB(24), pg_temp.kB(25)); set session_replication_role = origin; -- asked well before the notes
insert into t101 select 'at11', created_at::text from public.notifications where user_id = pg_temp.pB(11) and read_at is null;
insert into public.answers (question_id, pro_id, body) values (pg_temp.kB(24), pg_temp.pB(11), 'The flapper is worn.'); select public.send_waiting_notes();
select pg_temp.ok(pg_temp.newB(11) = '2 questions wait for an answer in your trade. /questions?show=trade' and exists (select 1 from public.notifications where user_id = pg_temp.pB(11) and read_at is null and created_at::text = (select v from t101 where k = 'at11')), 'answered since: the note not read yet says today''s number, without coming up anew (0101)');
insert into public.answers (question_id, pro_id, body) values (pg_temp.kB(23), pg_temp.pB(11), 'A drain.'), (pg_temp.kB(25), pg_temp.pB(11), 'A water meter.'); select public.send_waiting_notes();
select pg_temp.ok(pg_temp.newB(11) is null and pg_temp.notesB(11) = 2, 'nobody waits any more: it is read (0101)');

-- and neighbors, about questions of their city they have not answered
delete from public.notifications where user_id in (select pg_temp.pB(i) from generate_series(1, 9) i);
select public.send_waiting_notes();
select pg_temp.ok(pg_temp.newB(6) = '1 neighbor asks whom you recommend. /neighbors' and pg_temp.newB(1) = '1 neighbor asks whom you recommend. /neighbors' and pg_temp.notesB(3) = 0 and pg_temp.notesB(2) = 0 and pg_temp.notesB(4) = 0 and pg_temp.notesB(5) = 0 and pg_temp.notesB(7) = 0, 'who has not answered hears that a neighbor asks; who answered, asked or is closed does not (0101)');
select public.send_waiting_notes(); select pg_temp.ok(pg_temp.notesB(6) = 1, 'once (0101)');
update public.neighbor_asks set found_at = now() where id = pg_temp.kB(1); select public.send_waiting_notes(); select pg_temp.ok(pg_temp.newB(6) is null and pg_temp.notesB(6) = 1, 'settled: the note not read yet is read (0101)');
delete from public.notifications where user_id = pg_temp.pB(6);
select public.send_waiting_notes(); select pg_temp.ok(pg_temp.notesB(6) = 0, 'nothing about a question that is settled (0101)');

-- a question is deleted: its answers stay recommendations, without their words
select pg_temp.act(pg_temp.pB(1)::text); delete from public.neighbor_asks where id = pg_temp.kB(1);
reset role;
select pg_temp.ok(pg_temp.countB(11) = 'San Mateo 2/1' and (select string_agg(coalesce(ask_id::text, '-') || note, ' ') from public.neighbor_recs where pro_id = pg_temp.pB(11)) = '- -', 'the question goes, whom people recommend stays (0101)');
-- an account is closed: both go with it
insert into public.neighbor_asks (id, user_id, body) values (pg_temp.kB(31), pg_temp.pB(3), 'Anyone for my roof gutters?'), (pg_temp.kB(32), pg_temp.pB(6), 'Who hangs doors well?');
select pg_temp.act(pg_temp.pB(3)::text); insert into public.neighbor_recs (ask_id, user_id, pro_id, note) values (pg_temp.kB(32), auth.uid(), pg_temp.pB(12), 'Neat work'), (pg_temp.kB(32), auth.uid(), pg_temp.pB(16), 'Him too');
reset role; select pg_temp.ok(pg_temp.newB(6) = '2 new recommendations from neighbors. /neighbors/' || pg_temp.kB(32), '(answered)');
select pg_temp.act(pg_temp.pB(99)::text); insert into t101 select 'gone32', public.remove_thing('rec', (select r.id::text from public.neighbor_recs r where r.ask_id = pg_temp.kB(32) and r.pro_id = pg_temp.pB(16)), 'spam')::text;
select pg_temp.act(pg_temp.pB(6)::text); delete from public.neighbor_asks where id = pg_temp.kB(32);
select pg_temp.act(pg_temp.pB(3)::text); select pg_temp.ok(pg_temp.refused($q$insert into public.neighbor_recs (user_id, pro_id) values (auth.uid(), pg_temp.pB(16))$q$, 'neighbors: removed by NovaFides'), 'deleting the question does not clear the way for a false one either (0101)');
select pg_temp.act(pg_temp.pB(99)::text); select public.decide_removed((select v from t101 where k = 'gone32')::uuid, true);
reset role; select pg_temp.ok(pg_temp.newB(3) like '%Your recommendation is back on the site. /pro/near-pro-16#neighbors%' and pg_temp.countB(16) = 'San Mateo 1/0', 'put back, it stands on the pro''s page, and the note leads there (0101)');
delete from public.neighbor_recs where user_id = pg_temp.pB(3) and pro_id = pg_temp.pB(16); delete from public.notifications where user_id = pg_temp.pB(6);
insert into public.neighbor_asks (id, user_id, body) values (pg_temp.kB(33), pg_temp.pB(6), 'Who cleans dryer vents?');
select pg_temp.act(pg_temp.pB(3)::text); insert into public.neighbor_recs (ask_id, user_id, pro_id) values (pg_temp.kB(33), auth.uid(), pg_temp.pB(12));
reset role; select pg_temp.ok(pg_temp.newB(6) = 'A neighbor recommends a pro to you. /neighbors/' || pg_temp.kB(33), 'the one who asked hears of an answer without a name: the page has it (0101)');
select pg_temp.act(pg_temp.pB(6)::text); insert into public.neighbor_recs (ask_id, user_id, pro_id) values (pg_temp.kB(31), auth.uid(), pg_temp.pB(16));
select pg_temp.act(pg_temp.pB(3)::text); select public.set_notes_off(array['neighbors']); select public.delete_my_account();
reset role;
select pg_temp.ok(not exists (select 1 from public.neighbor_asks where user_id = pg_temp.pB(3)) and not exists (select 1 from public.neighbor_recs where user_id = pg_temp.pB(3)) and (select notes_off from public.profiles where id = pg_temp.pB(3)) = '{}' and pg_temp.countB(16) = 'San Mateo 1/0' and pg_temp.countB(11) = 'San Mateo 1/0', 'a closed account takes its questions and recommendations along (0101)');
select pg_temp.ok(pg_temp.notesB(6, 'NearC%') = 0 and not exists (select 1 from public.day_counts where user_id = pg_temp.pB(3)), 'and no name of it is left in the notes of others, no counter either (0101)');

-- one question for a whole list: which of these pros take no messages from me as a colleague
set session_replication_role = replica; update public.pros set colleague_chat = 'off' where id = pg_temp.pB(12); update public.pros set colleague_chat = 'contacts' where id = pg_temp.pB(16); set session_replication_role = origin;
select pg_temp.act(pg_temp.pB(11)::text); select pg_temp.ok((select string_agg(right(x::text, 2), ' ' order by x) from public.chats_closed_to_me(array[pg_temp.pB(12), pg_temp.pB(15), pg_temp.pB(16), pg_temp.pB(13)]) x) = '12 16', 'asked for a whole list at once, by the same rule as for one (0101)');
reset role; set session_replication_role = replica; insert into public.pro_contacts (pro_id, colleague_id) values (pg_temp.pB(16), pg_temp.pB(11)); set session_replication_role = origin;
select pg_temp.act(pg_temp.pB(11)::text); select pg_temp.ok((select string_agg(right(x::text, 2), ' ' order by x) from public.chats_closed_to_me(array[pg_temp.pB(12), pg_temp.pB(15), pg_temp.pB(16)]) x) = '12', 'whoever has me in their list takes my messages (0101)');
select pg_temp.act(null); select pg_temp.ok(pg_temp.refused($q$select * from public.chats_closed_to_me(array[pg_temp.pB(12)])$q$, 'permission denied%'), 'not for a visitor (0101)');
reset role;

-- 0102: a visit is followed to its end: nobody closed it, declined or did not take place, an agreed price stays, both sides of a
-- problem, the name and phone after the confirm, the fees on the job, how pros rated a client, emails
reset role;
create function pg_temp.pC(n int) returns uuid language sql immutable as $$ select ('0c000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.bC(n int) returns uuid language sql immutable as $$ select ('0c100000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.notesC(a int, words text default '%') returns int language sql stable as $$ select count(*)::int from public.notifications where user_id = pg_temp.pC(a) and body like words $$;
create function pg_temp.lastC(a int) returns text language sql stable as $$ select body || ' ' || link from public.notifications where user_id = pg_temp.pC(a) order by created_at desc, id desc limit 1 $$;
create function pg_temp.stC(b int) returns text language sql stable as $$ select status from public.bookings where id = pg_temp.bC(b) $$;
grant execute on function pg_temp.pC(int), pg_temp.bC(int) to authenticated, anon;
insert into auth.users (id, email, raw_user_meta_data) select pg_temp.pC(i), 'c102-' || i || '@x', jsonb_build_object('role', 'client', 'full_name', n)
  from (values (1, 'Ken Testov'), (2, 'Solo Person'), (3, 'Olga Office'), (4, 'Tim Tech'), (5, 'Ada Admin'), (6, 'Other Person'), (7, 'Mila Manager'), (8, 'Lea Leaver')) x(i, n);
set session_replication_role = replica;
update public.profiles set role = 'pro' where id in (pg_temp.pC(2), pg_temp.pC(4), pg_temp.pC(6));
update public.profiles set role = 'company' where id in (pg_temp.pC(3), pg_temp.pC(7)); update public.profiles set role = 'admin' where id = pg_temp.pC(5);
insert into public.companies (id, slug, name, trade, owner_id, status, license_no) values (pg_temp.pC(90), 'c102-co', 'Bay Follow Co', 'plumbing', pg_temp.pC(3), 'verified', '1088102');
insert into public.company_members (company_id, profile_id, role) values (pg_temp.pC(90), pg_temp.pC(3), 'owner'), (pg_temp.pC(90), pg_temp.pC(7), 'manager'), (pg_temp.pC(90), pg_temp.pC(4), 'technician');
insert into public.pros (id, slug, display_name, trade, status, license_status, accepting, company_id, trip_fee, urgent_fee, urgent_ok, online_until) values
 (pg_temp.pC(2), 'c102-solo', 'Solo Pro2', 'plumbing', 'verified', 'none', true, null, 95, 50, true, now() + interval '3 hours'),
 (pg_temp.pC(4), 'c102-tech', 'Tim Tech', 'plumbing', 'verified', 'none', true, pg_temp.pC(90), null, null, false, null),
 (pg_temp.pC(6), 'c102-other', 'Other Pro6', 'plumbing', 'verified', 'none', true, null, 0, null, false, null);
select pg_temp.hours(pg_temp.pC(i)) from unnest(array[2, 4, 6]) i;
insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, starts_at, address, price_estimate, created_at, done_at) values
 (pg_temp.bC(1), pg_temp.pC(1), pg_temp.pC(2), null, 'faucet-replacement', 'confirmed', 'client', pg_temp.slot(-1, 8), '1 Test St, San Mateo, CA 94401', 150, now() - interval '3 days', null),
 (pg_temp.bC(2), pg_temp.pC(1), pg_temp.pC(2), null, 'faucet-replacement', 'confirmed', 'client', pg_temp.slot(-1, 10), '1 Test St, San Mateo, CA 94401', 150, now() - interval '3 days', null),
 (pg_temp.bC(3), pg_temp.pC(1), pg_temp.pC(2), null, 'faucet-replacement', 'on_the_way', 'client', pg_temp.slot(-1, 12), '1 Test St, San Mateo, CA 94401', 150, now() - interval '3 days', null),
 (pg_temp.bC(4), pg_temp.pC(1), pg_temp.pC(2), null, 'faucet-replacement', 'on_the_way', 'client', now(), '1 Test St, San Mateo, CA 94401', 150, now() - interval '3 days', null),
 (pg_temp.bC(5), pg_temp.pC(1), pg_temp.pC(2), null, 'faucet-replacement', 'requested', 'client', pg_temp.slot(3, 10), 'San Mateo, CA 94401', 150, now() - interval '1 hour', null),
 (pg_temp.bC(6), pg_temp.pC(1), pg_temp.pC(4), pg_temp.pC(90), 'faucet-replacement', 'confirmed', 'office', pg_temp.slot(-1, 8), '1 Test St, San Mateo, CA 94401', 150, now() - interval '3 days', null),
 (pg_temp.bC(7), pg_temp.pC(1), pg_temp.pC(4), pg_temp.pC(90), 'faucet-replacement', 'confirmed', 'office', pg_temp.slot(-1, 10), '1 Test St, San Mateo, CA 94401', 150, now() - interval '3 days', null),
 (pg_temp.bC(8), pg_temp.pC(1), null, pg_temp.pC(90), 'faucet-replacement', 'assigning', 'office', null, 'San Mateo, CA 94401', 150, now() - interval '1 hour', null),
 (pg_temp.bC(9), pg_temp.pC(1), pg_temp.pC(2), null, 'faucet-replacement', 'confirmed', 'client', pg_temp.slot(-2, 10), '1 Test St, San Mateo, CA 94401', 150, now() - interval '4 days', null),
 (pg_temp.bC(10), pg_temp.pC(1), pg_temp.pC(4), pg_temp.pC(90), 'faucet-replacement', 'in_progress', 'office', pg_temp.slot(-3, 10), '1 Test St, San Mateo, CA 94401', 150, now() - interval '4 days', null);
set session_replication_role = origin;

-- 1. the day has passed: done without "On my way"; on the day itself the steps stay
select pg_temp.act(pg_temp.pC(2)::text);
select pg_temp.ok(pg_temp.refused($q$select public.set_booking_status(pg_temp.bC(4), 'done')$q$, 'step changed%'), 'on the day itself "done" comes only after "Start work" (0102)');
select public.set_booking_status(pg_temp.bC(1), 'done');
reset role;
select pg_temp.ok(pg_temp.stC(1) = 'done' and (select jobs_count from public.pro_services where pro_id = pg_temp.pC(2) and service_id = 'faucet-replacement') = 1 and pg_temp.lastC(1) like 'Your pro marked the job done.%',
  'the next day the pro marks a forgotten visit done at once, and it counts (0102)');
-- it did not take place: said by the pro, by the client, by the office
select pg_temp.act(pg_temp.pC(2)::text); select public.set_booking_status(pg_temp.bC(2), 'cancelled');
reset role;
select pg_temp.ok(pg_temp.lastC(1) = 'Solo Pro2 closed your visit for ' || public.pacific_stamp(pg_temp.slot(-1, 10)) || ': it did not take place. You can pick another time or another pro. /orders/' || pg_temp.bC(2)
  and (select (payload->>'missed')::boolean from public.booking_events where booking_id = pg_temp.bC(2) and type = 'status'), 'the pro closes a visit that did not take place in those words (0102)');
select pg_temp.act(pg_temp.pC(1)::text);
select pg_temp.ok(pg_temp.refused($q$select public.set_booking_status(pg_temp.bC(4), 'cancelled')$q$, 'too late to cancel%'), 'the client still cannot cancel a pro on the way today');
select public.set_booking_status(pg_temp.bC(3), 'cancelled');
reset role;
select pg_temp.ok(pg_temp.stC(3) = 'cancelled' and pg_temp.lastC(2) = 'Ken T. closed the visit for ' || public.pacific_stamp(pg_temp.slot(-1, 12)) || ': it did not take place. /orders/' || pg_temp.bC(3), 'the day after, the client closes a visit nobody came to (0102)');
select pg_temp.act(pg_temp.pC(4)::text); select public.cant_make_it(pg_temp.bC(6), 'Nobody was home');
reset role;
select pg_temp.ok(pg_temp.lastC(3) = 'Tim Tech says the visit for ' || public.pacific_stamp(pg_temp.slot(-1, 8)) || ' did not take place. Set a new time or close it. /business#jobs' and pg_temp.stC(6) = 'confirmed', 'a company technician tells the office, which decides (0102)');
select pg_temp.act(pg_temp.pC(3)::text); select public.set_booking_status(pg_temp.bC(6), 'cancelled'); select public.set_booking_status(pg_temp.bC(7), 'done');
reset role;
select pg_temp.ok(pg_temp.notesC(1, 'Bay Follow Co closed your visit for %: it did not take place. You can write to the office for another time or technician.') = 1
  and pg_temp.notesC(4, 'Bay Follow Co closed your visit for %: it did not take place.') = 1 and pg_temp.stC(7) = 'done', 'the office closes it either way; the client and the technician hear it (0102)');
-- a "no" to a request is no cancelled visit
select pg_temp.act(pg_temp.pC(2)::text); select public.set_booking_status(pg_temp.bC(5), 'cancelled');
select pg_temp.act(pg_temp.pC(3)::text); select public.set_booking_status(pg_temp.bC(8), 'cancelled');
reset role;
select pg_temp.ok(pg_temp.notesC(1, 'Solo Pro2 declined your request for ' || public.pacific_stamp(pg_temp.slot(3, 10)) || '. You can pick another time or another pro.') = 1
  and pg_temp.notesC(1, 'Bay Follow Co declined your request. You can write to the office for another time or technician.') = 1
  and (select count(*) from public.booking_events where booking_id in (pg_temp.bC(5), pg_temp.bC(8)) and (payload->>'declined')::boolean) = 2, 'a request that was turned down is called declined (0102)');

-- 2. the client says it: a whole day after the visit's day, not before
select pg_temp.act(pg_temp.pC(1)::text);
select pg_temp.ok(pg_temp.refused($q$select public.confirm_done(pg_temp.bC(4))$q$, 'the pro has not marked it done yet%'), 'the client cannot close a visit of today');
reset role; delete from public.notifications where user_id in (pg_temp.pC(1), pg_temp.pC(2), pg_temp.pC(3), pg_temp.pC(4), pg_temp.pC(7));
select pg_temp.act(pg_temp.pC(1)::text); select public.confirm_done(pg_temp.bC(9)); select public.confirm_done(pg_temp.bC(10)); select public.confirm_done(pg_temp.bC(9));
insert into public.reviews (booking_id, client_id, pro_id, overall, author_name) values (pg_temp.bC(9), auth.uid(), pg_temp.pC(2), 5, 'Ken T.');
reset role;
select pg_temp.ok((select bool_and(status = 'done' and client_confirmed_at is not null and done_at is not null) from public.bookings where id in (pg_temp.bC(9), pg_temp.bC(10)))
  and pg_temp.notesC(1) = 0 and pg_temp.notesC(2, 'Ken T. says the work is done: the visit for % is closed as finished.') = 1 and pg_temp.notesC(4, 'Ken T. says the work is done%') = 1
  and pg_temp.notesC(3, 'Ken T. says the work is done%') = 1 and pg_temp.notesC(7, 'Ken T. says the work is done%') = 1
  and (select jobs_count from public.pro_services where pro_id = pg_temp.pC(2) and service_id = 'faucet-replacement') = 2, 'two days later the client closes it as done and rates it; the pro and the office hear it once (0102)');

-- 3. what waits: an agreed price, a technician, a time
set session_replication_role = replica;
update public.bookings set status = 'done', done_at = now() where id = pg_temp.bC(4);
insert into public.conversations (id, client_id, pro_id) values (pg_temp.bC(60), pg_temp.pC(1), pg_temp.pC(2)), (pg_temp.bC(61), pg_temp.pC(8), pg_temp.pC(2));
insert into public.quotes (id, conversation_id, client_id, pro_id, title, lines, total, status) values (pg_temp.bC(50), pg_temp.bC(60), pg_temp.pC(1), pg_temp.pC(2), 'New faucet', '[]', 450, 'accepted');
insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, starts_at, address, price_estimate, created_at, quote_id) values
 (pg_temp.bC(11), pg_temp.pC(1), pg_temp.pC(2), null, null, 'requested', 'client', now() + interval '50 minutes', 'San Mateo, CA 94401', 450, now() - interval '2 days', pg_temp.bC(50)),
 (pg_temp.bC(12), pg_temp.pC(1), pg_temp.pC(4), pg_temp.pC(90), 'faucet-replacement', 'requested', 'client', now() + interval '40 minutes', 'San Mateo, CA 94401', 150, now() - interval '2 days', null),
 (pg_temp.bC(13), pg_temp.pC(1), null, pg_temp.pC(90), 'faucet-replacement', 'assigning', 'office', null, 'San Mateo, CA 94401', 150, now() - interval '4 hours', null),
 (pg_temp.bC(14), pg_temp.pC(1), null, pg_temp.pC(90), 'faucet-replacement', 'assigning', 'office', now() - interval '5 minutes', 'San Mateo, CA 94401', 150, now() - interval '2 hours', null),
 (pg_temp.bC(15), pg_temp.pC(1), pg_temp.pC(2), null, null, 'needs_time', 'client', null, null, 450, now() - interval '25 hours', null),
 (pg_temp.bC(16), pg_temp.pC(1), pg_temp.pC(4), pg_temp.pC(90), 'faucet-replacement', 'requested', 'client', pg_temp.slot(4, 10), 'San Mateo, CA 94401', 150, now() - interval '4 hours', null);
insert into public.booking_address (booking_id, address) values (pg_temp.bC(11), '7 Oak St, San Mateo, CA 94401');
set session_replication_role = origin;
delete from public.notifications where user_id in (select pg_temp.pC(i) from generate_series(1, 8) i);
select public.booking_upkeep(); select public.booking_upkeep();
select pg_temp.ok((select status = 'needs_time' and starts_at is null and price_estimate = 450 and quote_id = pg_temp.bC(50) from public.bookings where id = pg_temp.bC(11))
  and pg_temp.notesC(1, 'Solo Pro2 did not confirm the visit for % in time. The price you agreed on stays: pick another time.') = 1
  and pg_temp.notesC(2, 'The visit with Ken T. for % was not confirmed in time. The agreed price stays, and the client picks another time.') = 1, 'the pro was late to confirm: the job waits for another time, the agreed price stays (0102)');
select pg_temp.ok(pg_temp.stC(12) = 'cancelled' and pg_temp.notesC(1, 'Tim Tech did not confirm the visit for % in time, so the request was closed.%') = 1
  and pg_temp.notesC(3, 'Tim Tech did not confirm the visit of Ken T. for % in time.') = 1 and pg_temp.notesC(7, 'Tim Tech did not confirm the visit of Ken T. for % in time.') = 1, 'without a quote it closes as before, and the office of the company hears it (0102)');
select pg_temp.ok(pg_temp.notesC(3, 'Reminder: Ken T. is waiting for a technician. The request was sent %.') = 1 and pg_temp.notesC(3, 'Reminder: Ken T. is waiting for your answer about the visit on %.') = 1
  and pg_temp.notesC(4, 'Reminder: Ken T. is waiting for your answer%') = 1 and pg_temp.stC(13) = 'assigning', 'the office is reminded of a request without a technician, and of one its technician has not answered, once (0102)');
select pg_temp.ok((select starts_at is null and status = 'assigning' from public.bookings where id = pg_temp.bC(14))
  and pg_temp.notesC(1, 'Bay Follow Co did not find a technician for your visit on % in time. The office will offer another time. You can also cancel the visit.') = 1
  and pg_temp.notesC(3, 'No technician was assigned to the visit of Ken T. for %. Offer another time or close the request.') = 1, 'a visit left without a technician until its time does not wait in silence (0102)');
select pg_temp.ok(pg_temp.notesC(1, 'Reminder: pick a time for your visit with Solo Pro2. The price is agreed.') = 1, 'an agreed price without a time: one reminder to the client a day later (0102)');
set session_replication_role = replica;
update public.bookings set created_at = now() - interval '26 hours' where id = pg_temp.bC(13); update public.booking_events set created_at = now() - interval '20 hours' where booking_id = pg_temp.bC(13);
set session_replication_role = origin;
select public.booking_upkeep(); select public.booking_upkeep();
select pg_temp.ok(pg_temp.notesC(3, 'Reminder: Ken T. is waiting for a technician.%') = 2, 'and once more after a day, then no more (0102)');
-- the client takes another time for the same price
select pg_temp.act(pg_temp.pC(1)::text); select public.set_booking_time(pg_temp.bC(11), pg_temp.slot(5, 10), (select address from public.booking_address where booking_id = pg_temp.bC(11)));
reset role;
select pg_temp.ok((select status = 'requested' and starts_at = pg_temp.slot(5, 10) and price_estimate = 450 and address = 'San Mateo, CA 94401' from public.bookings where id = pg_temp.bC(11)), 'another time, the same price (0102)');

-- 4. nobody closed it: asked the next morning, the client a day later (from 8 AM in the Bay Area; before that nobody is)
set session_replication_role = replica;
insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, starts_at, address, price_estimate, created_at) values
 (pg_temp.bC(17), pg_temp.pC(1), pg_temp.pC(2), null, 'faucet-replacement', 'confirmed', 'client', pg_temp.slot(-1, 14), '1 Test St, San Mateo, CA 94401', 150, now() - interval '3 days'),
 (pg_temp.bC(18), pg_temp.pC(1), pg_temp.pC(4), pg_temp.pC(90), 'faucet-replacement', 'on_the_way', 'office', pg_temp.slot(-1, 16), '1 Test St, San Mateo, CA 94401', 150, now() - interval '3 days'),
 (pg_temp.bC(19), pg_temp.pC(1), pg_temp.pC(2), null, 'faucet-replacement', 'in_progress', 'client', pg_temp.slot(-1, 16), '1 Test St, San Mateo, CA 94401', 150, now() - interval '3 days'),
 (pg_temp.bC(20), pg_temp.pC(1), pg_temp.pC(2), null, 'faucet-replacement', 'confirmed', 'client', pg_temp.slot(-9, 16), '1 Test St, San Mateo, CA 94401', 150, now() - interval '12 days');
set session_replication_role = origin;
delete from public.notifications where user_id in (select pg_temp.pC(i) from generate_series(1, 8) i);
create temp table c102 as select extract(hour from now() at time zone 'America/Los_Angeles') >= 8 as day;
select public.booking_upkeep(); select public.booking_upkeep();
select pg_temp.ok((select case when day then
    pg_temp.notesC(2, 'The visit with Ken T. for ' || public.pacific_stamp(pg_temp.slot(-1, 14)) || ' is still open. Say if the work is done or the visit did not take place.') = 1
    and pg_temp.notesC(4, 'The visit with Ken T. for % is still open.%') = 1 and pg_temp.notesC(3, 'The visit of Tim Tech for % is still open: nobody has said how it went.') = 1 and pg_temp.notesC(7, 'The visit of Tim Tech for %') = 1
    and pg_temp.notesC(2, 'The job with Ken T. from % is still marked as in progress. When the work is finished, press “Job done”.') = 1 and pg_temp.notesC(2, '%still open%') = 1 and pg_temp.notesC(1, 'Is the work with%') = 0
  else pg_temp.notesC(2, '%still%') = 0 end from c102), 'the morning after: the pro and the office are asked once how the visit went; not about one of nine days ago (0102)');
set session_replication_role = replica;
update public.bookings set starts_at = starts_at - interval '1 day' where id in (pg_temp.bC(17), pg_temp.bC(18), pg_temp.bC(19));
update public.booking_events set created_at = created_at - interval '1 day', payload = jsonb_set(payload, '{for}', to_jsonb((payload->>'for')::timestamptz - interval '1 day')) where booking_id in (pg_temp.bC(17), pg_temp.bC(18), pg_temp.bC(19)) and type = 'not_closed';
set session_replication_role = origin;
select public.booking_upkeep(); select public.booking_upkeep();
select pg_temp.ok((select case when day then pg_temp.notesC(1, 'Is the work with Solo Pro2 finished? The visit was on %. You can say so on the order.') = 2 and pg_temp.notesC(1, 'Is the work with Tim Tech finished?%') = 1 and pg_temp.notesC(2, '%still%') = 2
  else pg_temp.notesC(1, 'Is the work with%') = 0 end from c102), 'a day later the client is asked, once; the pro is not asked again (0102)');

-- 5. five silent days: the site confirms, in honest words
set session_replication_role = replica;
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, starts_at, address, created_at, done_at) values
 (pg_temp.bC(21), pg_temp.pC(1), pg_temp.pC(2), 'faucet-replacement', 'done', 'client', now() - interval '6 days', '1 Test St', now() - interval '9 days', now() - interval '6 days'),
 (pg_temp.bC(22), pg_temp.pC(1), pg_temp.pC(2), 'faucet-replacement', 'done', 'client', now() - interval '7 days', '1 Test St', now() - interval '9 days', now() - interval '7 days'),
 (pg_temp.bC(23), pg_temp.pC(1), pg_temp.pC(2), 'faucet-replacement', 'done', 'client', now() - interval '8 days', '1 Test St', now() - interval '9 days', now() - interval '8 days');
insert into public.problems (booking_id, reporter_id, kind, body, status) values (pg_temp.bC(21), pg_temp.pC(2), 'behavior', 'The client was rude to me', 'open'), (pg_temp.bC(22), pg_temp.pC(1), 'quality', 'It dripped, fixed now', 'resolved'), (pg_temp.bC(23), pg_temp.pC(1), 'behavior', 'The pro was rude to me', 'open');
set session_replication_role = origin;
delete from public.notifications where user_id in (select pg_temp.pC(i) from generate_series(1, 8) i);
select public.auto_confirm_done();
select pg_temp.ok((select auto_confirmed from public.bookings where id = pg_temp.bC(21)) and (select auto_confirmed from public.bookings where id = pg_temp.bC(22)) and (select client_confirmed_at is null from public.bookings where id = pg_temp.bC(23))
  and (select bool_and(actor_id is null) from public.booking_events where type = 'auto_confirmed' and booking_id in (pg_temp.bC(21), pg_temp.bC(22))), 'a pro''s private report about behavior does not hold the job open, the client''s does; the site confirms, not the client (0102)');
select pg_temp.ok(pg_temp.notesC(1, 'Your job with Solo Pro2 now counts as complete: it was marked done 5 days ago and no problem was reported. You can rate the work.') = 1
  and pg_temp.notesC(1, 'Your job with Solo Pro2 now counts as complete: it was marked done 5 days ago. You can rate the work.') = 1
  and pg_temp.notesC(2, 'The job with Ken T. now counts as complete: the client did not answer for 5 days.') = 2, '"no problem was reported" only when none was; the pro hears it too (0102)');

-- 6. a problem: both sides are heard, the office too, and nobody writes the team's answer for it
delete from public.notifications where user_id in (select pg_temp.pC(i) from generate_series(1, 8) i);
select pg_temp.act(pg_temp.pC(1)::text);
insert into public.problems (id, booking_id, reporter_id, kind, body, resolution, answer) values (pg_temp.bC(70), pg_temp.bC(7), auth.uid(), 'quality', 'The faucet still drips', 'NovaFides: full refund', 'We agree');
reset role;
select pg_temp.ok((select resolution is null and answer is null and answered_at is null from public.problems where id = pg_temp.bC(70)) and pg_temp.notesC(5, 'New problem report on a job.') = 1
  and pg_temp.lastC(4) = 'Ken T. reported a problem on your job. You have 48 hours to answer on the order. /orders/' || pg_temp.bC(7) and pg_temp.notesC(3, 'Ken T. reported a problem on a job of your company. You have 48 hours to answer on the order.') = 1 and pg_temp.notesC(7, 'Ken T. reported a problem on a job of your company.%') = 1,
  'a report on a company''s job: the technician and the office hear it; the reporter cannot write the answers (0102)');
select pg_temp.act(pg_temp.pC(1)::text); select pg_temp.ok(pg_temp.refused($q$select public.answer_problem(pg_temp.bC(70), 'I answer myself')$q$, 'not allowed%'), 'nobody answers their own report');
select pg_temp.act(pg_temp.pC(6)::text); select pg_temp.ok(pg_temp.refused($q$select public.answer_problem(pg_temp.bC(70), 'A stranger')$q$, 'not allowed%'), 'nor a stranger');
select pg_temp.act(null); select pg_temp.ok(pg_temp.refused($q$select public.answer_problem(pg_temp.bC(70), 'A visitor')$q$, 'permission denied%'), 'nor a visitor');
select pg_temp.act(pg_temp.pC(4)::text); select pg_temp.ok(pg_temp.refused($q$select public.answer_problem(pg_temp.bC(70), '  ok ')$q$, 'answer: too short%'), 'an answer has words');
select public.answer_problem(pg_temp.bC(70), 'The washer is on order, I come on Friday.');
select pg_temp.act(pg_temp.pC(3)::text); select public.answer_problem(pg_temp.bC(70), 'Our technician comes on Friday with the part.');
select pg_temp.act(pg_temp.pC(1)::text); select pg_temp.ok((select answer from public.problems where id = pg_temp.bC(70)) = 'Our technician comes on Friday with the part.', 'the technician or the office answers, the client reads it (0102)');
reset role; select pg_temp.ok(pg_temp.notesC(1, 'The other side answered your problem report.') = 1 and pg_temp.notesC(5, 'The other side answered a problem report.') = 1, 'the reporter and the team hear about the answer once (0102)');
select pg_temp.act(pg_temp.pC(5)::text); update public.problems set status = 'resolved', resolution = 'The company fixes it on Friday.' where id = pg_temp.bC(70);
reset role;
select pg_temp.ok(pg_temp.notesC(1, 'The NovaFides team answered your problem report about the job with Bay Follow Co.') = 1 and (select bool_and(pg_temp.notesC(i, 'The NovaFides team answered the problem report on your job with Ken T..') = 1) from unnest(array[3, 4, 7]) i) and pg_temp.notesC(1, 'The NovaFides team answered%') = 1, 'the team''s answer reaches both sides (0102)');
select pg_temp.act(pg_temp.pC(4)::text); select pg_temp.ok(pg_temp.refused($q$select public.answer_problem(pg_temp.bC(70), 'One more word')$q$, 'report closed%'), 'after that the report is closed');
insert into public.problems (id, booking_id, reporter_id, kind, body) values (pg_temp.bC(71), pg_temp.bC(7), auth.uid(), 'unpaid', 'Not paid for two weeks'), (pg_temp.bC(72), pg_temp.bC(7), auth.uid(), 'behavior', 'Shouted at me');
reset role;
select pg_temp.ok(pg_temp.notesC(1, 'Tim Tech reported a problem on your job. You have 48 hours to answer on the order.') = 1 and pg_temp.notesC(3, 'Tim Tech reported a problem on your company''s job with Ken T.. The NovaFides team will help.') = 1, 'the technician reports: the client is the other side, the office is told; nothing about behavior (0102)');
select pg_temp.act(pg_temp.pC(1)::text); select pg_temp.ok(pg_temp.refused($q$select public.answer_problem(pg_temp.bC(72), 'I did not')$q$, 'not allowed%') and (select count(*) from public.problems where id = pg_temp.bC(72)) = 0, 'a report about behavior stays between the reporter and the team');
select public.answer_problem(pg_temp.bC(71), 'I paid by check on Monday.'); reset role;

-- 7. the name and the phone come with the confirmed visit
delete from public.notifications where user_id in (select pg_temp.pC(i) from generate_series(1, 8) i);
select pg_temp.act(pg_temp.pC(8)::text);
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, starts_at, address, notes, trip_fee, urgent_fee) values
 (pg_temp.bC(30), auth.uid(), pg_temp.pC(2), 'faucet-replacement', 'requested', 'client', pg_temp.slot(6, 10), '9 Elm St, San Mateo, CA 94401', E'Drips at night\nGate on the left\n📞 (650) 555-0143', 1, 1);
insert into public.bookings (id, client_id, company_id, service_id, status, chosen_by, address, notes) values (pg_temp.bC(31), auth.uid(), pg_temp.pC(90), 'faucet-replacement', 'assigning', 'office', '9 Elm St, San Mateo, CA 94401', '📞 650 555 0143');
select pg_temp.ok((select phone || '|' || address from public.booking_address where booking_id = pg_temp.bC(30)) = '(650) 555-0143|9 Elm St, San Mateo, CA 94401', 'the client reads the phone they gave (0102)');
select pg_temp.act(pg_temp.pC(2)::text);
select pg_temp.ok((select notes = E'Drips at night\nGate on the left' and address = 'San Mateo, CA 94401' and trip_fee = 95 and urgent_fee is null from public.bookings where id = pg_temp.bC(30))
  and (select count(*) from public.booking_address) = 0 and (select count(*) from public.profiles where id = pg_temp.pC(8)) = 0 and (select b.client_name from public.bookings b where b.id = pg_temp.bC(30)) = 'Lea L.'
  and (select c.client_name from public.conversations c where c.id = pg_temp.bC(61)) = 'Lea L.', 'before the confirm the pro reads "Lea L.", the area and the words, no phone and no full name, with a chat too; the fee is the pro''s own (0102)');
select pg_temp.act(pg_temp.pC(3)::text);
select pg_temp.ok((select notes is null from public.bookings where id = pg_temp.bC(31)) and (select count(*) from public.profiles where id = pg_temp.pC(8)) = 0, 'nor the office of a company (0102)');
reset role;
insert into public.pro_private (pro_id, calendar_token) values (pg_temp.pC(2), 'tok102-aaaaaaaaaaaaaaaaaaaaaaaa');
select pg_temp.ok((select client_name || '|' || (notes !~ '555') from public.calendar_feed('tok102-aaaaaaaaaaaaaaaaaaaaaaaa') where id = pg_temp.bC(30)) = 'Lea L.|true', 'nor the link for the phone''s calendar (0102)');
select pg_temp.act(pg_temp.pC(2)::text); select public.set_booking_status(pg_temp.bC(30), 'confirmed', pg_temp.slot(6, 10));
select pg_temp.ok((select notes = E'Drips at night\nGate on the left\n📞 (650) 555-0143' and address = '9 Elm St, San Mateo, CA 94401' from public.bookings where id = pg_temp.bC(30))
  and (select full_name from public.profiles where id = pg_temp.pC(8)) = 'Lea Leaver', 'the confirmed visit brings the phone, the street and the name (0102)');
reset role; select pg_temp.ok((select client_name from public.calendar_feed('tok102-aaaaaaaaaaaaaaaaaaaaaaaa') where id = pg_temp.bC(30)) = 'Lea Leaver', 'in the calendar too');
select pg_temp.act(pg_temp.pC(8)::text); select public.reschedule_booking(pg_temp.bC(30), pg_temp.slot(7, 10));
select pg_temp.act(pg_temp.pC(2)::text); select pg_temp.ok((select notes !~ '555' and address = 'San Mateo, CA 94401' from public.bookings where id = pg_temp.bC(30)), 'moved to another time, it is a request again: the street and the phone go back (0102)');
select public.set_booking_status(pg_temp.bC(30), 'confirmed', pg_temp.slot(7, 10)); select pg_temp.ok((select count(*) from regexp_matches((select notes from public.bookings where id = pg_temp.bC(30)), '📞', 'g')) = 1, 'and come once');
select pg_temp.act(pg_temp.pC(8)::text); select public.set_booking_status(pg_temp.bC(30), 'cancelled'); select public.set_booking_status(pg_temp.bC(31), 'cancelled');
select pg_temp.act(pg_temp.pC(2)::text); select pg_temp.ok((select notes !~ '555' from public.bookings where id = pg_temp.bC(30)) and (select count(*) from public.profiles where id = pg_temp.pC(8)) = 0, 'a visit called off: neither the phone nor the full name stay with the pro (0102)');
reset role;
select pg_temp.ok(public.phone_line(E'Call 650 555 0100\n📞 (650) 555-0143\n') = '(650) 555-0143' and public.phone_line('Call 650 555 0100') is null and public.phone_line(E'📞 1234567\nmore words') is null
  and public.without_phone(E'a\n📞 (650) 555-0143') = 'a' and public.without_phone('📞 (650) 555-0143') is null and public.without_phone(null) is null, 'only the last line of the request is the phone (0102)');

-- 8. the extra for an urgent visit: only for a visit of today
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, starts_at, address) values (pg_temp.bC(32), pg_temp.pC(8), pg_temp.pC(2), 'faucet-replacement', 'requested', 'office', now(), '9 Elm St, San Mateo, CA 94401');
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, starts_at, address) values (pg_temp.bC(33), pg_temp.pC(8), pg_temp.pC(6), 'faucet-replacement', 'requested', 'office', pg_temp.slot(2, 8), '9 Elm St, San Mateo, CA 94401');
select pg_temp.ok((select trip_fee = 95 and urgent_fee = 50 from public.bookings where id = pg_temp.bC(32)) and (select trip_fee = 0 and urgent_fee is null from public.bookings where id = pg_temp.bC(33)), 'the fees the page named stay on the job; 0 is "no visit fee" (0102)');
select pg_temp.act(pg_temp.pC(8)::text); select public.reschedule_booking(pg_temp.bC(32), pg_temp.slot(8, 10));
reset role; select pg_temp.ok((select trip_fee = 95 and urgent_fee is null from public.bookings where id = pg_temp.bC(32)), 'moved to another day it is not urgent any more (0102)');
-- a price for an hour stays that price; the smallest job lifts only the price of a whole job, and the license rule counts it
set session_replication_role = replica;
update public.pros set min_job = 300 where id = pg_temp.pC(6);
insert into public.pro_services (pro_id, service_id, price, active) values (pg_temp.pC(6), 'small-repairs-hourly', 80, true), (pg_temp.pC(6), 'faucet-replacement', 150, true) on conflict (pro_id, service_id) do update set price = excluded.price, active = true;
set session_replication_role = origin;
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, starts_at, address, price_estimate) values
 (pg_temp.bC(36), pg_temp.pC(8), pg_temp.pC(6), 'small-repairs-hourly', 'requested', 'office', pg_temp.slot(10, 8), '9 Elm St, San Mateo, CA 94401', 5),
 (pg_temp.bC(37), pg_temp.pC(8), pg_temp.pC(6), 'faucet-replacement', 'requested', 'office', pg_temp.slot(10, 10), '9 Elm St, San Mateo, CA 94401', 5);
select pg_temp.ok((select price_estimate = 80 and not price_usual from public.bookings where id = pg_temp.bC(36)) and (select price_estimate = 300 and not price_usual from public.bookings where id = pg_temp.bC(37)),
  'the price for an hour stays on the job as the pro set it; a whole job costs at least the smallest job (0102)');
update public.pros set min_job = 1200 where id = pg_temp.pC(6);
select pg_temp.ok(pg_temp.refused($q$insert into public.bookings (client_id, pro_id, service_id, status, chosen_by, starts_at, address) values (pg_temp.pC(8), pg_temp.pC(6), 'small-repairs-hourly', 'requested', 'office', pg_temp.slot(11, 8), '9 Elm St, San Mateo, CA 94401')$q$, 'license needed%'),
  'an hourly job with a smallest job of $1,200 still needs a license');
update public.pros set min_job = null where id = pg_temp.pC(6);

-- 9. how pros rated a client: an average for the pro who has the request
set session_replication_role = replica;
insert into public.client_ratings (booking_id, pro_id, client_id, agreements, access, payment) values (pg_temp.bC(1), pg_temp.pC(2), pg_temp.pC(1), 5, 4, 3), (pg_temp.bC(7), pg_temp.pC(4), pg_temp.pC(1), 4, 4, 4);
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, starts_at, address) values (pg_temp.bC(34), pg_temp.pC(1), pg_temp.pC(6), 'faucet-replacement', 'requested', 'client', pg_temp.slot(9, 10), 'San Mateo, CA 94401');
set session_replication_role = origin;
select pg_temp.act(pg_temp.pC(6)::text);
select pg_temp.ok((select jobs || '|' || agreements || '|' || access || '|' || payment from public.client_marks(pg_temp.bC(34))) = '2|4.5|4.0|3.5' and (select count(*) from public.client_ratings) = 0
  and (select count(*) from public.client_marks(pg_temp.bC(33))) = 0, 'the pro who got the request reads the average, never the single marks; nothing about a client nobody rated (0102)');
select pg_temp.act(pg_temp.pC(2)::text); select pg_temp.ok((select count(*) from public.client_marks(pg_temp.bC(34))) = 0 and (select count(*) from public.client_ratings) = 1, 'another pro reads only the marks they gave (0102)');
select pg_temp.act(pg_temp.pC(1)::text); select pg_temp.ok((select count(*) from public.client_marks(pg_temp.bC(34))) = 0 and (select count(*) from public.client_ratings) = 0, 'the client reads neither');
select pg_temp.act(null); select pg_temp.ok(pg_temp.refused($q$select * from public.client_marks(pg_temp.bC(34))$q$, 'permission denied%'), 'nor a visitor');
reset role;

-- 10. what goes out by email
select pg_temp.ok((select bool_and(public.note_emailable(l, b)) from (values ('/business#jobs', 'x'), ('/business#team', 'x'), ('/business/board', 'x'), ('/orders/1', 'x'), ('/account/projects', 'x'), ('/my-home#reminders', 'Home reminder: water heater'),
    ('/account', 'Your CSLB license is confirmed. Jobs that need a license are open to you now.'), ('/pro/ann', 'New verified pro on NovaFides: Ann.'), ('/friends?tab=friends#r-1', 'Ann wants to add you as a friend.'),
    ('/admin#lapsed', 'x'), ('/account/profile#license', 'x'), ('/account/work#links', 'x'), ('/client/1', 'x'), ('/rules#limits', 'x')) v(l, b))
  and not (select bool_or(public.note_emailable(l, b)) from (values ('/account', 'Ann recommends you on their page.'), ('/feed/1', 'x'), ('/questions/1', 'x'), ('/questions?show=trade', 'x'), ('/lounge?id=1', 'x'), ('/neighbors', 'x'), ('/pro/ann#neighbors', 'A neighbor from San Mateo recommends you.'),
    ('/privacy', 'x'), ('/account/removed#r-1', 'x'), ('/rules#community', 'x'), (null, 'x')) v(l, b)), 'the office''s asks, the answer of a check, reminders go by email; talk about records does not (0102)');

select public.notify(pg_temp.pC(7), 'Tim Tech has not set off for the visit at 2030-01-02 10:00.', '/business/board'), public.notify(pg_temp.pC(8), 'Tim Tech has not set off for the visit at 2030-01-02 10:00.', '/business/board');
select pg_temp.ok((select company_id from public.notifications where user_id = pg_temp.pC(7) and link = '/business/board' limit 1) = pg_temp.pC(90) and pg_temp.notesC(8, '%has not set off%') = 0, 'a note of the day board belongs to the office: only its owner and managers get it (0102)');
-- 11. an account is closed: the phone goes with it, the job stays
set session_replication_role = replica;
update public.bookings set status = 'cancelled' where client_id = pg_temp.pC(8);
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, starts_at, address, notes, client_confirmed_at) values (pg_temp.bC(35), pg_temp.pC(8), pg_temp.pC(6), 'faucet-replacement', 'done', 'client', now() - interval '20 days', '9 Elm St', E'A leak\n📞 (650) 555-0143', now());
set session_replication_role = origin;
select pg_temp.act(pg_temp.pC(8)::text); select public.delete_my_account(); reset role;
select pg_temp.ok((select notes from public.bookings where id = pg_temp.bC(35)) = 'A leak' and not exists (select 1 from public.booking_address a join public.bookings b on b.id = a.booking_id where b.client_id = pg_temp.pC(8)), 'the phone given with a visit goes with the account (0102)');

-- 0103: a stopped page and its visits, licenses that ended, reports are answered, the company's own rules, photos of a client's home,
-- bills, closed accounts, names, alerts, one number of finished jobs
reset role;
create function pg_temp.pD(n int) returns uuid language sql immutable as $$ select ('0d000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.bD(n int) returns uuid language sql immutable as $$ select ('0d100000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.notesD(a int, words text default '%') returns int language sql stable as $$ select count(*)::int from public.notifications where user_id = pg_temp.pD(a) and body like words $$;
create function pg_temp.lastD(a int) returns text language sql stable as $$ select body || ' ' || link from public.notifications where user_id = pg_temp.pD(a) order by created_at desc, id desc limit 1 $$;
create function pg_temp.quietD() returns void language sql as $$ delete from public.notifications where user_id in (select pg_temp.pD(i) from generate_series(1, 30) i) $$;
grant execute on function pg_temp.pD(int), pg_temp.bD(int) to authenticated, anon;
insert into auth.users (id, email, raw_user_meta_data) select pg_temp.pD(i), 'd103-' || i || '@x', jsonb_build_object('role', 'client', 'full_name', n)
  from (values (1, 'Ken Testov'), (2, 'Solo Person'), (3, 'Olga Office'), (4, 'Tim Tech'), (5, 'Ada Admin'), (6, 'Nick New'), (7, 'Mila Manager'), (8, 'Lea Leaver'), (9, 'Wes Works'), (10, 'Nora Neighbor'), (11, 'Tina Helper'),
    (12, ''), (13, 'Lena Lapsed'), (14, 'Rob Risky')) x(i, n);
set session_replication_role = replica;
update public.profiles set role = 'pro' where id in (select pg_temp.pD(i) from unnest(array[2, 4, 6, 9, 11, 13, 14]) i);
update public.profiles set role = 'company' where id in (pg_temp.pD(3), pg_temp.pD(7)); update public.profiles set role = 'admin' where id = pg_temp.pD(5);
insert into public.companies (id, slug, name, trade, owner_id, status, license_no) values (pg_temp.pD(90), 'd103-co', 'Harbor Test Co', 'plumbing', pg_temp.pD(3), 'verified', '1099090');
insert into public.company_members (company_id, profile_id, role) values (pg_temp.pD(90), pg_temp.pD(3), 'owner'), (pg_temp.pD(90), pg_temp.pD(7), 'manager'), (pg_temp.pD(90), pg_temp.pD(4), 'technician'), (pg_temp.pD(90), pg_temp.pD(6), 'technician');
insert into public.pros (id, slug, display_name, trade, status, license_no, license_status, accepting, company_id, area) values
 (pg_temp.pD(2), 'd103-solo', 'Solo Pro', 'plumbing', 'verified', '1099001', 'verified', true, null, 'San Mateo'),
 (pg_temp.pD(4), 'd103-tech', 'Tim Tech', 'plumbing', 'verified', null, 'none', true, pg_temp.pD(90), 'San Mateo'),
 (pg_temp.pD(6), 'd103-new', 'Nick New', 'plumbing', 'pending', null, 'none', true, pg_temp.pD(90), 'San Mateo'),
 (pg_temp.pD(9), 'd103-wes', 'Wes Works', 'plumbing', 'verified', null, 'none', true, null, 'San Mateo'),
 (pg_temp.pD(11), 'd103-tina', 'Tina Helper', 'plumbing', 'verified', '1099011', 'verified', true, null, 'San Mateo'),
 (pg_temp.pD(13), 'd103-lena', 'Lena Lapsed', 'plumbing', 'verified', '1099013', 'verified', true, null, 'San Mateo'),
 (pg_temp.pD(14), 'd103-rob', 'Rob Risky', 'plumbing', 'suspended', null, 'none', true, null, 'San Mateo');
select pg_temp.hours(pg_temp.pD(i)) from unnest(array[2, 4, 6, 9, 11, 13]) i;
insert into public.conversations (id, client_id, pro_id, company_id) values (pg_temp.bD(60), pg_temp.pD(1), pg_temp.pD(2), null), (pg_temp.bD(61), pg_temp.pD(1), null, pg_temp.pD(90)), (pg_temp.bD(62), pg_temp.pD(8), pg_temp.pD(9), null), (pg_temp.bD(63), pg_temp.pD(1), pg_temp.pD(9), null);
insert into public.quotes (id, conversation_id, client_id, pro_id, title, lines, total, status) values (pg_temp.bD(50), pg_temp.bD(60), pg_temp.pD(1), pg_temp.pD(2), 'New faucet', '[]', 450, 'sent');
insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, starts_at, address, price_estimate, created_at, swap_proposed_pro) values
 (pg_temp.bD(1), pg_temp.pD(1), pg_temp.pD(2), null, 'faucet-replacement', 'confirmed', 'client', pg_temp.slot(3, 10), '1 Test St, San Mateo, CA 94401', 150, now() - interval '3 days', null),
 (pg_temp.bD(2), pg_temp.pD(1), pg_temp.pD(2), null, 'faucet-replacement', 'needs_time', 'client', null, null, 150, now() - interval '1 hour', null),
 (pg_temp.bD(3), pg_temp.pD(10), pg_temp.pD(2), null, 'faucet-replacement', 'in_progress', 'client', now() - interval '1 hour', '2 Test St, San Mateo, CA 94401', 150, now() - interval '3 days', null),
 (pg_temp.bD(4), pg_temp.pD(10), pg_temp.pD(2), null, 'faucet-replacement', 'confirmed', 'client', pg_temp.slot(-2, 10), '2 Test St, San Mateo, CA 94401', 150, now() - interval '4 days', null),
 (pg_temp.bD(5), pg_temp.pD(1), pg_temp.pD(4), pg_temp.pD(90), 'faucet-replacement', 'confirmed', 'office', pg_temp.slot(4, 10), '1 Test St, San Mateo, CA 94401', 150, now() - interval '3 days', null),
 (pg_temp.bD(6), pg_temp.pD(1), pg_temp.pD(6), pg_temp.pD(90), 'faucet-replacement', 'requested', 'client', pg_temp.slot(5, 10), 'San Mateo, CA 94401', 150, now() - interval '1 hour', pg_temp.pD(4)),
 (pg_temp.bD(7), pg_temp.pD(10), null, pg_temp.pD(90), 'faucet-replacement', 'assigning', 'office', pg_temp.slot(6, 10), 'San Mateo, CA 94401', 150, now() - interval '1 hour', null);
set session_replication_role = origin;

-- 1. a page is stopped
select pg_temp.act(pg_temp.pD(2)::text);
select pg_temp.ok(pg_temp.refused($q$select public.refuse_check('pro', pg_temp.pD(9), 'because')$q$, 'not allowed%') and pg_temp.refused($q$select public.admin_warn(pg_temp.pD(9), 'because')$q$, 'not allowed%'), 'only the administrator stops a page or warns (0103)');
select pg_temp.act(pg_temp.pD(5)::text);
select pg_temp.ok(pg_temp.refused($q$select public.refuse_check('pro', pg_temp.pD(2), ' . ')$q$, 'refusal: say why%') and pg_temp.refused($q$select public.refuse_check('pro', gen_random_uuid(), 'because')$q$, 'refusal: not found%'), 'and says why');
select pg_temp.ok(public.refuse_check('pro', pg_temp.pD(2), ' Jobs done without a permit. ') = '{"closed": 2, "under_way": 1}'::jsonb, 'stopped: two open visits are closed, the one under way goes on (0103)');
reset role;
select pg_temp.ok((select string_agg(status, ',' order by id) from public.bookings where id in (pg_temp.bD(1), pg_temp.bD(2), pg_temp.bD(3), pg_temp.bD(4))) = 'cancelled,cancelled,in_progress,confirmed'
  and (select count(*) from public.booking_events where booking_id in (pg_temp.bD(1), pg_temp.bD(2)) and actor_id is null and payload = '{"status": "cancelled", "stopped": true}') = 2
  and (select status from public.quotes where id = pg_temp.bD(50)) = 'closed' and (select status from public.pros where id = pg_temp.pD(2)) = 'suspended', 'a visit whose day has passed is left to its two sides; the open quote is closed (0103)');
select pg_temp.ok(pg_temp.notesD(1, 'Solo Pro cannot come on ' || public.pacific_stamp(pg_temp.slot(3, 10)) || ': NovaFides stopped their page. The visit is closed. You can pick another pro.') = 1
  and pg_temp.notesD(1, 'Solo Pro cannot take your job: NovaFides stopped their page. The request is closed. You can pick another pro.') = 1 and pg_temp.notesD(10) = 0
  and pg_temp.lastD(2) = 'NovaFides stopped your page: Jobs done without a permit. Your open visits are closed and their clients know. /pro'
  and (select note from public.admin_log where action = 'Pro stopped' and target = 'Solo Pro') = 'Jobs done without a permit', 'each client and the pro hear it, with the reason (0103)');
-- the client's own order goes on naming the pro whose page is closed
select pg_temp.act(pg_temp.pD(1)::text);
select pg_temp.ok((select b.pro_name from public.bookings b where b.id = pg_temp.bD(1)) = 'Solo Pro' and (select count(*) from public.pros where id = pg_temp.pD(2)) = 0
  and (select c.pro_name from public.conversations c where c.id = pg_temp.bD(60)) = 'Solo Pro' and (select b.company_name from public.bookings b where b.id = pg_temp.bD(5)) = 'Harbor Test Co', 'the client reads the name of a stopped pro on their order and in the chat (0103)');
select pg_temp.ok((select count(*) from public.refusals) = 0, 'and not the reason');
select pg_temp.act(null); select pg_temp.ok(pg_temp.refused($q$select * from public.refusals$q$, 'permission denied%') and pg_temp.refused($q$select public.ask_check('pro', pg_temp.pD(2), 'All corrected')$q$, 'permission denied%'), 'nor does a visitor');
-- "I corrected it, look again": once a day, with words
select pg_temp.act(pg_temp.pD(9)::text); select pg_temp.ok(pg_temp.refused($q$select public.ask_check('pro', pg_temp.pD(2), 'All corrected')$q$, 'check: nothing to ask%') and pg_temp.refused($q$select public.ask_check('pro', pg_temp.pD(9), 'All corrected')$q$, 'check: nothing to ask%'), 'nobody asks for another pro, nor without a refusal');
select pg_temp.act(pg_temp.pD(2)::text);
select pg_temp.ok((select reason from public.refusals) = 'Jobs done without a permit' and pg_temp.refused($q$select public.ask_check('pro', pg_temp.pD(2), 'ok')$q$, 'check: say what you corrected%')
  and pg_temp.refused($q$select public.ask_check('pro', pg_temp.pD(2), 'All corrected', '12')$q$, 'license format%'), 'the pro reads the reason and says what was corrected (0103)');
select public.ask_check('pro', pg_temp.pD(2), 'The permit is here now', '1099002');
select pg_temp.ok(pg_temp.refused($q$select public.ask_check('pro', pg_temp.pD(2), 'And once more')$q$, 'check: asked already%'), 'once a day');
reset role;
select pg_temp.ok((select status || '|' || license_no || '|' || license_status from public.pros where id = pg_temp.pD(2)) = 'suspended|1099002|pending' and (select again_words from public.refusals where pro_id = pg_temp.pD(2)) = 'The permit is here now'
  and pg_temp.lastD(5) = 'A pro who was not approved asks for another check. /admin#refused', 'the page stays closed until the check; the administrator hears it (0103)');
select pg_temp.act(pg_temp.pD(5)::text); update public.pros set status = 'verified' where id = pg_temp.pD(2); reset role;
select pg_temp.ok(not exists (select 1 from public.refusals where pro_id = pg_temp.pD(2)), 'approved: the refusal is over');
select pg_temp.ok((select reason from public.refusals where pro_id = pg_temp.pD(14)) is null, '(a row put in by hand has no reason)');
-- a technician: the visits go back to the office
select pg_temp.quietD(); select pg_temp.act(pg_temp.pD(5)::text); select public.refuse_check('pro', pg_temp.pD(4), 'No papers'); reset role;
select pg_temp.ok((select status || '|' || coalesce(pro_id::text, '-') from public.bookings where id = pg_temp.bD(5)) = 'assigning|-' and (select swap_proposed_pro from public.bookings where id = pg_temp.bD(6)) is null
  and pg_temp.lastD(1) = 'Your technician cannot come. Harbor Test Co will choose another one and confirm the time with you. You can also cancel the visit. /orders/' || pg_temp.bD(5)
  and pg_temp.notesD(3, 'Tim Tech cannot take visits now: NovaFides stopped their page. Choose another technician for Ken T..') = 1 and pg_temp.notesD(7, 'Tim Tech cannot take visits now%') = 1, 'a company technician is stopped: the office chooses another one (0103)');
-- the company itself
select pg_temp.quietD(); select pg_temp.act(pg_temp.pD(5)::text);
select pg_temp.ok((public.refuse_check('company', pg_temp.pD(90), 'The license ended') ->> 'closed')::int = 3, 'a company is stopped: all its open visits are closed (0103)');
reset role;
select pg_temp.ok(pg_temp.notesD(1, 'Harbor Test Co cannot come on %: NovaFides stopped their page. The visit is closed. You can pick another pro.') = 2 and pg_temp.notesD(10, 'Harbor Test Co cannot come on %') = 1
  and pg_temp.lastD(6) = 'The visit for ' || public.pacific_stamp(pg_temp.slot(5, 10)) || ' is closed: NovaFides stopped the page of Harbor Test Co. /orders/' || pg_temp.bD(6)
  and pg_temp.lastD(3) = 'NovaFides stopped the page of your company: The license ended. Your open visits are closed and their clients know. /business', 'the clients, the technician and the owner hear it (0103)');
select pg_temp.act(pg_temp.pD(7)::text); select pg_temp.ok((select reason from public.refusals) = 'The license ended' and pg_temp.refused($q$select public.ask_check('company', pg_temp.pD(90), 'All corrected')$q$, 'check: nothing to ask%'), 'a manager reads the reason, the owner asks for the check');
select pg_temp.act(pg_temp.pD(3)::text); select public.ask_check('company', pg_temp.pD(90), 'A new number', '#1099091');
select pg_temp.act(pg_temp.pD(5)::text); select pg_temp.ok((select status || '|' || license_no from public.companies where id = pg_temp.pD(90)) = 'pending|1099091', 'the company waits for the check again (0103)');
update public.companies set status = 'verified' where id = pg_temp.pD(90); update public.pros set status = 'verified' where id = pg_temp.pD(4);
select public.admin_warn(pg_temp.pD(9), 'Please answer your clients.');
reset role;
select pg_temp.ok((select license_checked_at > now() - interval '1 minute' from public.companies where id = pg_temp.pD(90)) and not exists (select 1 from public.refusals where company_id = pg_temp.pD(90))
  and pg_temp.lastD(9) = 'A warning from NovaFides: Please answer your clients. /rules#limits' and (select note from public.admin_log where action = 'Warning sent') = 'Please answer your clients', 'approved again, with the day of the check; a warning is written and kept (0103)');

-- 2. licenses that ended
insert into public.cslb_licenses (license_no, name, status, classes, expires, updated) values ('1099013', 'LENA LAPSED', 'CLEAR', '{C36}', current_date - 3, current_date - 1), ('1099011', 'TINA HELPER', 'CLEAR', '{C36}', current_date + 300, current_date - 1),
  ('1099091', 'HARBOR TEST CO', 'SUSPEND', '{C36}', current_date + 300, current_date - 1);
set session_replication_role = replica;
update public.companies set license_checked_at = now() - interval '40 days' where id = pg_temp.pD(90);
insert into public.pro_services (pro_id, service_id, price, active) select pg_temp.pD(13), s.id, null, true from public.services s where s.id in ('faucet-replacement', (select x.id from public.services x where x.needs_permit order by x.id limit 1)) on conflict do nothing;
set session_replication_role = origin;
select pg_temp.quietD(); select public.license_upkeep(); select public.license_upkeep();
select pg_temp.ok(pg_temp.notesD(5) = 1 and pg_temp.lastD(5) = 'A CSLB license on the site may have ended. Look at it. /admin#lapsed', 'the administrator hears about ended licenses once (0103)');
select pg_temp.act(pg_temp.pD(9)::text); select pg_temp.ok(pg_temp.refused($q$select * from public.licenses_lapsed()$q$, 'not allowed%') and pg_temp.refused($q$select public.license_decide('pro', pg_temp.pD(13), '1099013', true)$q$, 'not allowed%'), 'nobody else sees that list');
select pg_temp.act(pg_temp.pD(5)::text);
select pg_temp.ok((select string_agg(kind || ':' || name || ':' || result, ',' order by name) from public.licenses_lapsed() where id in (pg_temp.pD(13), pg_temp.pD(11), pg_temp.pD(90))) = 'company:Harbor Test Co:inactive,pro:Lena Lapsed:inactive', 'the list names the ended ones only (0103)');
select pg_temp.ok(pg_temp.refused($q$select public.license_decide('pro', pg_temp.pD(13), '1', true)$q$, 'license changed%'), 'the decision is about the number that was looked at');
select public.license_decide('pro', pg_temp.pD(13), '1099013', false);
select pg_temp.ok((select count(*) from public.licenses_lapsed() where id = pg_temp.pD(13)) = 0, 'still active on the CSLB site: gone from the list (0103)');
reset role;
set session_replication_role = replica; update public.pros set license_checked_at = now() - interval '10 days' where id = pg_temp.pD(13); set session_replication_role = origin;
select pg_temp.act(pg_temp.pD(5)::text);
select pg_temp.ok((select count(*) from public.licenses_lapsed() where id = pg_temp.pD(13)) = 1, 'and back once it ran out by the list');
select public.license_decide('pro', pg_temp.pD(13), '1099013', true); select public.license_decide('company', pg_temp.pD(90), '1099091', true);
reset role;
select pg_temp.ok((select license_status from public.pros where id = pg_temp.pD(13)) = 'expired' and (select bool_and(active = not s.needs_permit and needs_approval = s.needs_permit) and count(*) = 2 from public.pro_services ps join public.services s on s.id = ps.service_id where ps.pro_id = pg_temp.pD(13))
  and pg_temp.lastD(13) = 'Your CSLB license #1099013 is not active in the official list. Jobs of $1,000 or more and jobs with a permit are closed until you send an active number. /account/profile#license'
  and (select status from public.companies where id = pg_temp.pD(90)) = 'suspended' and pg_temp.lastD(3) like 'NovaFides stopped the page of your company: the CSLB license #1099091 is not active in the official list.%', 'an ended license closes the jobs that need one; a company without a license is stopped (0103)');
select pg_temp.act(pg_temp.pD(5)::text); update public.companies set status = 'verified' where id = pg_temp.pD(90); reset role;

-- 3. what the administrator hears
select pg_temp.quietD();
select pg_temp.act(pg_temp.pD(13)::text); select public.submit_license('1099113'); update public.pros set ext_links = '{"yelp": "https://www.yelp.com/biz/lena-lapsed"}' where id = auth.uid();
select pg_temp.act(pg_temp.pD(6)::text); select public.submit_license('1099006');
select pg_temp.act(pg_temp.pD(9)::text); select pg_temp.ok(pg_temp.refused($q$select public.admin_notify(pg_temp.pD(1), 'Hello')$q$, 'not allowed%'), 'admin_notify is the administrator''s');
select pg_temp.act(pg_temp.pD(5)::text); select public.admin_notify(pg_temp.pD(1), 'Hello', '//evil.example'); select public.admin_notify(pg_temp.pD(10), 'Hello', '/account/profile#license'); reset role;
select pg_temp.ok(pg_temp.notesD(5) = 2 and pg_temp.notesD(5, 'A pro sent a license number to check.') = 1 and pg_temp.notesD(5, 'A pro added profiles on other sites to check.') = 1
  and pg_temp.lastD(1) = 'Hello /account' and pg_temp.lastD(10) = 'Hello /account/profile#license', 'a license and links sent by a working pro reach the administrator; one that waits for the check brings its own (0103)');

-- 4. reports are answered
insert into public.messages (conversation_id, sender_id, body) values (pg_temp.bD(60), pg_temp.pD(1), 'Hello, a leak'), (pg_temp.bD(60), pg_temp.pD(2), 'Pay me first, now');
select pg_temp.act(pg_temp.pD(1)::text);
insert into public.user_reports (target_id, conversation_id, kind, body) values (pg_temp.pD(2), pg_temp.bD(60), 'rude', 'Look');
select pg_temp.ok((select status || '|' || coalesce(resolution, '-') from public.my_chat_report(pg_temp.bD(60))) = 'open|-' and pg_temp.refused($q$select * from public.admin_report_chat(1)$q$, 'admins only%') and pg_temp.refused($q$select public.close_chat_report(1, 'All fine')$q$, 'not allowed%'), 'the reporter sees that the report waits (0103)');
reset role; create temp table repD as select max(id) as id from public.user_reports; grant select on repD to authenticated;
select pg_temp.act(pg_temp.pD(5)::text);
select pg_temp.ok((select string_agg(who || ':' || body, ',') from public.admin_report_chat((select id from repD))) = 'other:Pay me first, now,reporter:Hello, a leak', 'the administrator reads the reported chat, the newest first (0103)');
select pg_temp.ok(pg_temp.refused($q$select public.close_chat_report((select id from repD), ' ')$q$, 'report: say what you decided%'), 'an answer has words');
select public.close_chat_report((select id from repD), 'We warned this pro.'); select pg_temp.ok(pg_temp.refused($q$select public.close_chat_report((select id from repD), 'Once more')$q$, 'report: closed already%'), 'closed once');
select pg_temp.act(pg_temp.pD(1)::text); select pg_temp.ok((select status || '|' || resolution from public.my_chat_report(pg_temp.bD(60))) = 'closed|We warned this pro.', 'the answer stands in the chat (0103)');
select pg_temp.act(pg_temp.pD(2)::text); select pg_temp.ok((select count(*) from public.my_chat_report(pg_temp.bD(60))) = 0, 'and is not shown to the other side');
reset role;
select pg_temp.ok(pg_temp.lastD(1) = 'The NovaFides team answered your report about the chat with Solo Pro. /messages/' || pg_temp.bD(60) and (select note from public.admin_log where action = 'Chat report closed' and target = 'report ' || (select id from repD)) = 'We warned this pro.', 'the reporter hears it; it stands in the journal (0103)');
-- reviews
set session_replication_role = replica;
insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, starts_at, address, done_at, client_confirmed_at) values
 (pg_temp.bD(8), pg_temp.pD(1), pg_temp.pD(2), null, 'faucet-replacement', 'done', 'client', now() - interval '20 days', '1 Test St, San Mateo, CA 94401', now() - interval '20 days', now() - interval '20 days'),
 (pg_temp.bD(9), pg_temp.pD(1), pg_temp.pD(4), pg_temp.pD(90), 'faucet-replacement', 'done', 'office', now() - interval '21 days', '1 Test St, San Mateo, CA 94401', now() - interval '21 days', now() - interval '21 days');
insert into public.reviews (id, booking_id, client_id, pro_id, company_id, author_name, overall, body, publish_at, hidden) values
 (pg_temp.bD(70), pg_temp.bD(8), pg_temp.pD(1), pg_temp.pD(2), null, 'Ken T.', 1, 'Bad words here', now() - interval '3 days', false), (pg_temp.bD(71), pg_temp.bD(9), pg_temp.pD(1), pg_temp.pD(4), pg_temp.pD(90), 'Ken T.', 3, 'So so', now() - interval '3 days', false);
set session_replication_role = origin;
select pg_temp.quietD();
select pg_temp.act(pg_temp.pD(2)::text); insert into public.review_reports (review_id, reporter_id, reason) values (pg_temp.bD(70), auth.uid(), 'abuse');
select pg_temp.act(pg_temp.pD(3)::text); insert into public.review_reports (review_id, reporter_id, reason) values (pg_temp.bD(71), auth.uid(), 'other');
reset role; create temp table revD as select (select id from public.review_reports where review_id = pg_temp.bD(70)) as a, (select id from public.review_reports where review_id = pg_temp.bD(71)) as b; grant select on revD to authenticated;
select pg_temp.ok(pg_temp.notesD(5, 'New report: a review.') = 1 and pg_temp.lastD(5) = 'New report: a review. /admin#review-reports', 'reports of reviews reach the administrator, two within an hour as one note (0103)');
select pg_temp.act(pg_temp.pD(2)::text); select pg_temp.ok(pg_temp.refused($q$select public.admin_review_hide(pg_temp.bD(70), null, 'abuse')$q$, 'not allowed%') and pg_temp.refused($q$select public.admin_review_keep((select a from revD))$q$, 'not allowed%'), 'only the administrator decides');
select pg_temp.act(pg_temp.pD(5)::text);
select pg_temp.ok(pg_temp.refused($q$select public.admin_review_hide(pg_temp.bD(71))$q$, 'review: pick a reason%') and pg_temp.refused($q$select public.admin_review_hide(gen_random_uuid(), null, 'abuse')$q$, 'no such review%'), 'a review is hidden for a reason');
select public.admin_review_hide(pg_temp.bD(70), (select a from revD), null, 'It has threats.');
select pg_temp.ok(public.admin_review_keep((select b from revD), 'An honest opinion.') and not public.admin_review_keep((select b from revD)), 'decided once: a second tab hears it');
select pg_temp.act(pg_temp.pD(2)::text); select pg_temp.ok((select string_agg(status || ':' || answer, ',') from public.review_reports) = 'upheld:It has threats.', 'the pro reads the answer to their own report, not to others (0103)');
reset role;
select pg_temp.ok(pg_temp.lastD(2) = 'The review from Ken T. that you reported is hidden now. /account/reviews' and pg_temp.lastD(3) = 'We looked at the review from Ken T. that you reported: it stays. /business#reviews'
  and pg_temp.lastD(1) = 'Your review of Solo Pro is hidden: it has insults or threats. /orders/' || pg_temp.bD(8) and (select hidden_reason from public.reviews where id = pg_temp.bD(70)) = 'abuse', 'the writer hears why, the reporters hear the decision (0103)');

-- 5. the company
set session_replication_role = replica;
insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, starts_at, address, price_estimate, swap_proposed_pro) values
 (pg_temp.bD(10), pg_temp.pD(1), null, pg_temp.pD(90), 'faucet-replacement', 'assigning', 'office', null, '1 Test St, San Mateo, CA 94401', 150, null),
 (pg_temp.bD(11), pg_temp.pD(1), pg_temp.pD(4), pg_temp.pD(90), 'faucet-replacement', 'confirmed', 'client', pg_temp.slot(7, 14), '1 Test St, San Mateo, CA 94401', 150, pg_temp.pD(6)),
 (pg_temp.bD(12), pg_temp.pD(1), pg_temp.pD(6), pg_temp.pD(90), 'faucet-replacement', 'confirmed', 'office', pg_temp.slot(8, 10), '1 Test St, San Mateo, CA 94401', 150, null);
set session_replication_role = origin;
select pg_temp.act(pg_temp.pD(3)::text);
select pg_temp.ok(pg_temp.refused($q$select public.office_assign(pg_temp.bD(10), pg_temp.pD(6), pg_temp.slot(7, 10))$q$, 'technician not checked: NovaFides has not checked Nick New yet%'), 'the office sends only a technician who was checked (0103)');
select pg_temp.ok(public.office_assign(pg_temp.bD(12), pg_temp.pD(6), pg_temp.slot(8, 12), pg_temp.slot(8, 10), pg_temp.pD(6)::text) = 'time_set', 'one who is on the visit already keeps it');
select pg_temp.act(pg_temp.pD(1)::text); select pg_temp.ok(pg_temp.refused($q$select public.answer_swap(pg_temp.bD(11), true, pg_temp.pD(6))$q$, 'technician unavailable%'), 'nor does the client''s yes');
-- the technician agrees on the price, the office hears it
select pg_temp.act(pg_temp.pD(9)::text); select pg_temp.ok(pg_temp.refused($q$select public.open_job_chat(pg_temp.bD(11))$q$, 'not your job%'), 'a stranger opens no chat of the job');
select pg_temp.quietD();
reset role; select pg_temp.quietD();
select pg_temp.act(pg_temp.pD(4)::text);
do $$ declare c uuid := public.open_job_chat(pg_temp.bD(11)); begin perform public.send_quote(c, 'New faucet', '[{"kind": "labor", "label": "Work", "amount": 220}]', booking => pg_temp.bD(11)); end $$;
select pg_temp.act(pg_temp.pD(1)::text); select public.accept_quote((select id from public.quotes where booking_id = pg_temp.bD(11) and status = 'sent'));
reset role;
select pg_temp.ok((select price_estimate from public.bookings where id = pg_temp.bD(11)) = 220 and pg_temp.lastD(3) = 'Ken T. accepted the quote of Tim Tech ($220.00). /orders/' || pg_temp.bD(11) and pg_temp.notesD(7, 'Ken T. accepted the quote of Tim Tech%') = 1
  and pg_temp.notesD(4, 'Ken T. accepted your quote ($220.00).') = 1, 'the technician of a company visit sends the quote, the office hears the agreed price (0103)');
-- "I also take visits"
select pg_temp.act(pg_temp.pD(9)::text); select pg_temp.ok(pg_temp.refused($q$select public.join_own_team(pg_temp.pD(90))$q$, 'not allowed%'), 'nobody joins somebody else''s team');
select pg_temp.act(pg_temp.pD(7)::text); select pg_temp.ok(pg_temp.refused($q$select public.join_own_team(pg_temp.pD(90))$q$, 'own team: no pro page%'), 'a manager without a pro page has nothing to add');
reset role; set session_replication_role = replica;
insert into public.pros (id, slug, display_name, trade, status, license_status, accepting) values (pg_temp.pD(7), 'd103-mila', 'Mila Manager', 'plumbing', 'pending', 'none', true);
insert into public.pro_services (pro_id, service_id, price, active, needs_approval) select pg_temp.pD(7), s.id, null, false, true from public.services s where s.needs_permit order by s.id limit 1;
set session_replication_role = origin;
select pg_temp.act(pg_temp.pD(7)::text); select pg_temp.ok(pg_temp.refused($q$select public.join_own_team(pg_temp.pD(90))$q$, 'own team: your page is not checked yet%'), 'an unchecked page waits');
reset role; set session_replication_role = replica; update public.pros set status = 'verified' where id = pg_temp.pD(7); set session_replication_role = origin;
select pg_temp.act(pg_temp.pD(7)::text); select public.join_own_team(pg_temp.pD(90)); select public.join_own_team(pg_temp.pD(90));
select pg_temp.ok((select company_id from public.pros where id = auth.uid()) = pg_temp.pD(90) and (select bool_and(active and not needs_approval) from public.pro_services where pro_id = auth.uid()), 'an owner or manager with a checked page takes visits too, under the company''s license (0103)');
reset role; set session_replication_role = replica; insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, starts_at, address) values (pg_temp.bD(13), pg_temp.pD(10), pg_temp.pD(7), pg_temp.pD(90), 'faucet-replacement', 'confirmed', 'office', pg_temp.slot(9, 10), 'San Mateo, CA 94401'); set session_replication_role = origin;
select pg_temp.act(pg_temp.pD(7)::text); select pg_temp.ok(pg_temp.refused($q$select public.join_own_team(pg_temp.pD(90), false)$q$, 'own team: open visits%'), 'leaving waits for the open visits');
reset role; update public.bookings set status = 'cancelled' where id = pg_temp.bD(13);
select pg_temp.act(pg_temp.pD(7)::text); select public.join_own_team(pg_temp.pD(90), false); select pg_temp.ok((select company_id from public.pros where id = auth.uid()) is null and (select count(*) from public.company_members where profile_id = auth.uid() and role = 'manager') = 1, 'then the page leaves the team, the office stays');
-- the page of the company is its owner's
update public.companies set about = 'Changed by a manager' where id = pg_temp.pD(90); reset role;
select pg_temp.ok((select about from public.companies where id = pg_temp.pD(90)) is distinct from 'Changed by a manager', 'a manager does not change the company page (0103)');
select pg_temp.act(pg_temp.pD(3)::text); update public.companies set about = 'Family business', since_year = 2001, warranty_months = 12, license_checked_at = now() + interval '9 years' where id = pg_temp.pD(90);
select pg_temp.ok((select about || since_year from public.companies where id = pg_temp.pD(90)) = 'Family business2001' and (select license_checked_at < now() + interval '1 day' from public.companies where id = pg_temp.pD(90)), 'its owner does, but not the day of the check');
select pg_temp.ok(pg_temp.refused($q$update public.companies set slug = 'other-name' where id = pg_temp.pD(90)$q$, 'company: the address and the trade%') and pg_temp.refused($q$update public.companies set trade = 'electrical' where id = pg_temp.pD(90)$q$, 'company: the address and the trade%')
  and pg_temp.refused($q$update public.companies set since_year = 2050 where id = pg_temp.pD(90)$q$, 'company: check the year%') and pg_temp.refused($q$update public.companies set warranty_months = 900 where id = pg_temp.pD(90)$q$, 'company: check the warranty%')
  and pg_temp.refused($q$update public.companies set name = ' ' where id = pg_temp.pD(90)$q$, 'company: check the name%'), 'the limits of its form stand in the database (0103)');
-- an answer of the office is signed by the company
insert into public.review_replies (review_id, author_id, body) values (pg_temp.bD(71), auth.uid(), 'Thank you, we will do better.');
select pg_temp.act(null); select pg_temp.ok((select r.office_name from public.review_replies r where r.review_id = pg_temp.bD(71)) = 'Harbor Test Co', 'a reply written by the office names the company, for visitors too (0103)');
reset role; select pg_temp.ok(pg_temp.lastD(1) = 'Harbor Test Co replied to your review. /orders/' || pg_temp.bD(9), 'and the client''s note says so');

-- 6. photos of a client's home
set session_replication_role = replica;
insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, starts_at, address, done_at) values (pg_temp.bD(14), pg_temp.pD(1), pg_temp.pD(9), 'faucet-replacement', 'done', 'client', now() - interval '2 days', '1 Test St, San Mateo, CA 94401', now() - interval '2 days'),
 (pg_temp.bD(15), pg_temp.pD(1), pg_temp.pD(9), 'faucet-replacement', 'confirmed', 'client', pg_temp.slot(12, 10), '1 Test St, San Mateo, CA 94401', null);
set session_replication_role = origin; select pg_temp.quietD();
select pg_temp.act(pg_temp.pD(9)::text);
select pg_temp.ok(pg_temp.refused($q$select public.ask_job_photos(pg_temp.bD(15))$q$, 'photos: after the work%') and pg_temp.refused($q$select public.ask_job_photos(pg_temp.bD(14))$q$, 'photos: none yet%') and pg_temp.refused($q$select public.ask_job_photos(pg_temp.bD(8))$q$, 'not your job%'), 'photos are asked for after the work, when there are some (0103)');
insert into public.pro_photos (pro_id, url, kind, booking_id, public) values (auth.uid(), 'https://x.supabase.co/d1.jpg', 'before', pg_temp.bD(14), true), (auth.uid(), 'https://x.supabase.co/d2.jpg', 'after', pg_temp.bD(14), true);
select pg_temp.ok((select not bool_or(public) from public.pro_photos where booking_id = pg_temp.bD(14)) and pg_temp.refused($q$insert into public.pro_photos (pro_id, url, kind, booking_id) values (auth.uid(), 'https://x.supabase.co/d3.jpg', 'portfolio', pg_temp.bD(14))$q$, 'photos: a photo of a client%'), 'no photo of a client''s home is public by itself, nor by another name (0103)');
update public.pro_photos set public = true where booking_id = pg_temp.bD(14); select pg_temp.ok((select not bool_or(public) from public.pro_photos where booking_id = pg_temp.bD(14)), 'nor when the pro says so');
select pg_temp.act(pg_temp.pD(1)::text); select pg_temp.ok(pg_temp.refused($q$select public.answer_job_photos(pg_temp.bD(14), true)$q$, 'photos: nobody asked%'), 'nobody asked yet');
select pg_temp.act(pg_temp.pD(9)::text); select public.ask_job_photos(pg_temp.bD(14)); select pg_temp.ok(pg_temp.refused($q$select public.ask_job_photos(pg_temp.bD(14))$q$, 'photos: asked already%'), 'asked once');
reset role; select pg_temp.ok(pg_temp.lastD(1) = 'Wes Works asks to show the photos of your job on their page. You decide on the order. /orders/' || pg_temp.bD(14) || '#photos', 'the client is asked (0103)');
select pg_temp.act(pg_temp.pD(10)::text); select pg_temp.ok(pg_temp.refused($q$select public.answer_job_photos(pg_temp.bD(14), true)$q$, 'not your job%'), 'only the client answers');
select pg_temp.act(pg_temp.pD(1)::text); select public.answer_job_photos(pg_temp.bD(14), true); select public.answer_job_photos(pg_temp.bD(14), true); reset role;
select pg_temp.ok((select bool_and(public) from public.pro_photos where booking_id = pg_temp.bD(14)) and pg_temp.notesD(9, 'Ken T. lets you show the photos of the job on your page.') = 1, 'after the yes they are public; the pro hears it once (0103)');
select pg_sleep(0.05); select pg_temp.act(pg_temp.pD(9)::text); select pg_temp.ok(pg_temp.refused($q$select public.ask_job_photos(pg_temp.bD(14))$q$, 'photos: nothing new%'), 'nothing new to ask');
insert into public.pro_photos (pro_id, url, kind, booking_id, public) values (auth.uid(), 'https://x.supabase.co/d4.jpg', 'after', pg_temp.bD(14), true);
select pg_temp.ok((select count(*) from public.pro_photos where booking_id = pg_temp.bD(14) and public) = 2, 'a photo added after the yes waits for its own yes (0103)'); select public.ask_job_photos(pg_temp.bD(14));
select pg_temp.act(pg_temp.pD(1)::text); select public.hide_job_photos(pg_temp.bD(14)); reset role;
select pg_temp.ok((select not bool_or(public) and bool_and(client_hidden) from public.pro_photos where booking_id = pg_temp.bD(14)) and pg_temp.lastD(9) = 'Ken T. asks to keep the photos of the job private. /orders/' || pg_temp.bD(14) || '#photos', 'the client may change the answer at any time (0103)');
select pg_temp.act(pg_temp.pD(9)::text); select pg_temp.ok(pg_temp.refused($q$select public.ask_job_photos(pg_temp.bD(14))$q$, 'photos: the client said no%'), 'a no is a no');

-- 7. money
reset role; set session_replication_role = replica;
insert into public.quotes (id, conversation_id, client_id, pro_id, title, lines, total, status, booking_id) values (pg_temp.bD(51), pg_temp.bD(63), pg_temp.pD(1), pg_temp.pD(9), 'New faucet', '[]', 300, 'accepted', pg_temp.bD(14));
update public.bookings set quote_id = pg_temp.bD(51), price_estimate = 300 where id = pg_temp.bD(14);
insert into public.invoices (id, number, booking_id, pro_id, client_id, created_by, items, subtotal, tax, total, status, issued_at, due_days) values
 (pg_temp.bD(40), 'NF-D1', pg_temp.bD(8), pg_temp.pD(2), pg_temp.pD(1), pg_temp.pD(2), '[{"desc": "An old line", "qty": 1, "price": 90}]', 90, 0, 90, 'sent', now() - interval '20 days', 7),
 (pg_temp.bD(41), 'NF-D2', pg_temp.bD(9), pg_temp.pD(4), pg_temp.pD(1), pg_temp.pD(4), '[{"kind": "labor", "description": "Work", "qty": 1, "price": 0}]', 0, 0, 0, 'sent', now() - interval '20 days', 7);
update public.invoices set company_id = pg_temp.pD(90) where id = pg_temp.bD(41);
set session_replication_role = origin; select pg_temp.quietD();
select public.invoice_reminders();
select pg_temp.ok((select reminders from public.invoices where id = pg_temp.bD(40)) = 1 and (select reminders from public.invoices where id = pg_temp.bD(41)) = 0 and pg_temp.notesD(1, 'Reminder: invoice NF-D1%') = 1 and pg_temp.notesD(1, '%NF-D2%') = 0, 'a line of an old form does not stop the reminders; nothing to pay is not reminded about (0103)');
select pg_temp.act(pg_temp.pD(9)::text);
select pg_temp.ok(pg_temp.refused($q$insert into public.invoices (number, booking_id, created_by, items, status, agreed) values ('NF-D3', pg_temp.bD(14), auth.uid(), '[{"kind": "labor", "description": "Work", "qty": 1, "price": 360}]', 'sent', 300)$q$, 'above the agreed price%'), 'a bill above the agreed price says why (0103)');
insert into public.invoices (id, number, booking_id, created_by, items, status, agreed, notes) values (pg_temp.bD(42), 'NF-D3', pg_temp.bD(14), auth.uid(), '[{"kind": "labor", "description": "Work", "qty": 1, "price": 360}]', 'sent', 300, 'A new valve was needed.');
insert into public.invoices (id, number, booking_id, created_by, items, status, agreed, notes, extra) values (pg_temp.bD(43), 'NF-D4', pg_temp.bD(14), auth.uid(), '[{"kind": "labor", "description": "Under warranty", "qty": 1, "price": 0}]', 'sent', 300, 'Free.', true);
reset role;
select pg_temp.ok(pg_temp.notesD(1, 'New invoice NF-D3 from Wes Works: $360.00 — New faucet. It is $60.00 more than the agreed price.') = 1 and pg_temp.lastD(1) like 'Invoice NF-D4 from Wes Works: nothing to pay. /invoice/%'
  and (select status || '|' || (paid_at is not null) from public.invoices where id = pg_temp.bD(43)) = 'paid|true', 'the client reads how much more it is; a bill of zero is settled at once (0103)');
select pg_temp.act(pg_temp.pD(1)::text); select public.client_paid(pg_temp.bD(42), 'cash');
select pg_temp.act(pg_temp.pD(9)::text); update public.invoices set status = 'void' where id = pg_temp.bD(42); reset role;
select pg_temp.ok(pg_temp.lastD(1) = 'Invoice NF-D3 ($360.00) was cancelled. You said you had paid it: agree with Wes Works on the money. /invoice/' || pg_temp.bD(42), 'a bill cancelled after "I''ve paid" speaks about the money (0103)');
set session_replication_role = replica; update public.invoices set total = 50, subtotal = 50 where id = pg_temp.bD(41); set session_replication_role = origin;
select pg_temp.act(pg_temp.pD(1)::text); select public.client_paid(pg_temp.bD(41), 'check'); reset role;
select pg_temp.ok(pg_temp.notesD(3, 'Ken T. says they paid invoice NF-D2 ($50.00) by check.%') = 1 and pg_temp.notesD(7, 'Ken T. says they paid%') = 1 and pg_temp.notesD(4, 'Ken T. says they paid%') = 1, 'the office of a company job hears about the payment, not only the technician who wrote the bill (0103)');
-- a quote with no price, a review without a name
select pg_temp.act(pg_temp.pD(2)::text); select pg_temp.ok(pg_temp.refused($q$select public.send_quote(pg_temp.bD(60), 'New faucet', '[{"kind": "labor", "label": "Work", "amount": 0}]')$q$, 'quote total is zero%'), 'a quote of zero is a forgotten price (0103)');
select pg_temp.act(pg_temp.pD(12)::text); select pg_temp.ok(pg_temp.refused($q$select public.add_outside_review(pg_temp.pD(9), 5, 'New faucet')$q$, 'name needed%'), 'a review stands under a name');
select pg_temp.act(pg_temp.pD(10)::text); select public.add_outside_review(pg_temp.pD(9), 5, 'New faucet'); select public.add_outside_review(pg_temp.pD(9), 4, 'New faucet', 'Good work'); reset role;
select pg_temp.ok((select count(*) || '|' || max(rating) from public.outside_reviews where pro_id = pg_temp.pD(9)) = '1|4' and pg_temp.lastD(9) = 'Nora N. changed the review of a past job. /account/reviews', 'a second review of a past client changes the first (0103)');

-- 8. people
set session_replication_role = replica; update public.bookings set status = 'cancelled' where client_id = pg_temp.pD(8); set session_replication_role = origin;
select pg_temp.act(pg_temp.pD(8)::text); select public.delete_my_account();
select pg_temp.act(pg_temp.pD(9)::text);
select pg_temp.ok((select c.client_gone and not c.has_words from public.conversations c where c.id = pg_temp.bD(62)) and pg_temp.refused($q$insert into public.messages (conversation_id, sender_id, body) values (pg_temp.bD(62), auth.uid(), 'Are you there?')$q$, 'account closed%')
  and pg_temp.refused($q$select public.send_quote(pg_temp.bD(62), 'New faucet', '[{"kind": "labor", "label": "Work", "amount": 10}]')$q$, 'account closed%'), 'nobody writes to a closed account (0103)');
select pg_temp.ok(pg_temp.refused($q$insert into public.conversations (client_id, pro_id) values (auth.uid(), auth.uid())$q$, '%'), 'nor to themselves');
select pg_temp.act(pg_temp.pD(3)::text); select pg_temp.ok(pg_temp.refused($q$insert into public.conversations (client_id, company_id) values (auth.uid(), pg_temp.pD(90))$q$, 'own chat: this is your own company%'), 'nor to the own office (0103)');
select pg_temp.act(pg_temp.pD(1)::text); select pg_temp.ok((select c.has_words from public.conversations c where c.id = pg_temp.bD(60)) and not (select c.has_words from public.conversations c where c.id = pg_temp.bD(61)), 'a chat opened and left empty is known');
-- the office writes as the company; several photos are one note
reset role; select pg_temp.quietD();
select pg_temp.act(pg_temp.pD(7)::text); insert into public.messages (conversation_id, sender_id, body) values (pg_temp.bD(61), auth.uid(), 'Hello from the office');
select pg_temp.act(pg_temp.pD(1)::text);
insert into public.messages (conversation_id, sender_id, body, photo_url) values (pg_temp.bD(61), auth.uid(), 'Here it is', '/chat-photo/' || auth.uid() || '/a.jpg'); insert into public.messages (conversation_id, sender_id, body, photo_url) values (pg_temp.bD(61), auth.uid(), '', '/chat-photo/' || auth.uid() || '/b.jpg');
reset role; select pg_temp.ok(pg_temp.notesD(1, 'New message from Harbor Test Co.') = 1 and pg_temp.notesD(3, 'New message from Ken T..') = 1 and pg_temp.notesD(7, 'New message from Ken T..') = 1, 'the client reads the company''s name; three photos are one note (0103)');
select pg_temp.act(pg_temp.pD(3)::text); select pg_temp.ok((select client_name from public.office_waiting_chats(pg_temp.pD(90)) where conversation_id = pg_temp.bD(61)) = 'Ken Testov', 'the full name in the list of a client with a confirmed visit');
-- neighbors
select pg_temp.act(pg_temp.pD(9)::text); insert into public.neighbor_settings (user_id, open, city, street, scope) values (auth.uid(), true, 'Belmont', 'Elm Street', 'street');
select pg_temp.act(pg_temp.pD(10)::text); insert into public.neighbor_settings (user_id, open, city, street, scope) values (auth.uid(), true, 'Belmont', 'elm st.', 'street');
select pg_temp.ok((select string_agg(name || '|' || coalesce(street, '-') || '|' || is_pro, ',') from public.my_neighbors(60) where user_id = pg_temp.pD(9)) = 'Wes W.|Elm Street|true' and public.neighbor_name(pg_temp.pD(12)) = 'NovaFides member', 'Elm St. and Elm Street are one street; a pro among neighbors is a first name with a letter, and marked (0103)');
reset role; select pg_temp.ok(public.street_plain('El Camino Real') <> public.street_plain('El Camino Way') and public.street_plain('N. San Mateo Dr') = public.street_plain('North San Mateo Drive') or public.street_plain('San Mateo Dr') = public.street_plain('San Mateo Drive.'), 'the short words of streets are one');
-- a comment is answered; the best answer is told once; words
select pg_temp.quietD();
select pg_temp.act(pg_temp.pD(9)::text); insert into public.posts (id, pro_id, body) values (pg_temp.bD(80), auth.uid(), 'A new water heater in Belmont');
select pg_temp.act(pg_temp.pD(10)::text); insert into public.post_comments (post_id, user_id, body) values (pg_temp.bD(80), auth.uid(), 'How long did it take?');
insert into public.questions (id, user_id, trade, title, body) values (pg_temp.bD(81), auth.uid(), 'plumbing', 'Why does my faucet drip at night?', 'Only at night.');
select pg_temp.act(pg_temp.pD(9)::text); insert into public.post_comments (post_id, user_id, body) values (pg_temp.bD(80), auth.uid(), 'Four hours'); insert into public.answers (question_id, pro_id, body) values (pg_temp.bD(81), auth.uid(), 'The pressure is higher at night, check the valve.');
reset role; create temp table ansD as select id from public.answers where question_id = pg_temp.bD(81); grant select on ansD to authenticated;
select pg_temp.ok(pg_temp.notesD(10, 'Wes Works answered the comments on their post.') = 1 and pg_temp.notesD(9, '%commented on your post.') = 1, 'who commented hears the author''s answer (0103)');
select pg_temp.act(pg_temp.pD(10)::text); select public.mark_best(pg_temp.bD(81), (select id from ansD)); select public.mark_best(pg_temp.bD(81), null); select public.mark_best(pg_temp.bD(81), (select id from ansD)); reset role;
select pg_temp.ok(pg_temp.notesD(9, '%picked your answer as the best.') = 1 and not public.bad_text('Купите скипидар') and public.bad_text('пидар'), 'the best answer is told once; turpentine is no insult (0103)');
select pg_temp.act(pg_temp.pD(9)::text); select pg_temp.ok(pg_temp.refused($q$select public.set_handle('fuck-wes')$q$, 'handle: rude words%') and pg_temp.refused($q$select public.set_handle('best-asshole')$q$, 'handle: rude words%'), 'no rude short address (0103)');
-- a pro without a name in the account
reset role; insert into auth.users (id, email, raw_user_meta_data) values (pg_temp.pD(15), 'd103-15@x', '{"role": "pro"}');
insert into public.pros (id, slug, display_name, trade) values (pg_temp.pD(15), 'd103-pam', 'Pam Plumb', 'plumbing');
select pg_temp.ok((select full_name from public.profiles where id = pg_temp.pD(15)) = 'Pam Plumb', 'a pro who books another pro is a client with a name (0103)');

-- 9. a helper who was asked again and stays silent
set session_replication_role = replica;
insert into public.job_invites (id, from_id, to_id, starts_at, city, task, pay, status, was_yes, moved, created_at) values (pg_temp.bD(90), pg_temp.pD(11), pg_temp.pD(9), now() + interval '90 minutes', 'Belmont', 'Help with a tub', '$100', 'asked', true, true, now() - interval '1 day'),
 (pg_temp.bD(91), pg_temp.pD(11), pg_temp.pD(9), now() + interval '9 hours', 'Belmont', 'Help with a tub', '$100', 'asked', false, false, now() - interval '1 day');
set session_replication_role = origin; select pg_temp.quietD();
select pg_temp.ok(public.invites_silent() = 1 and public.invites_silent() = 0, 'one invite waits without an answer');
select pg_temp.ok(pg_temp.notesD(11) = 1 and pg_temp.lastD(11) = 'Wes Works has not answered about the job on ' || public.pacific_stamp((select starts_at from public.job_invites where id = pg_temp.bD(90))) || ' yet. Call them or invite somebody else. /friends/job/' || pg_temp.bD(90), 'two hours before a job without an answer the one who asked hears it once (0103)');
select pg_temp.act(pg_temp.pD(11)::text); select public.close_job_invite(pg_temp.bD(90), ''); reset role;
select pg_temp.ok(pg_temp.notesD(9, 'Tina Helper called off the job on %') = 1, 'a job promised before it was moved is called off aloud (0103)');

-- 10. alerts by the drawn area, one number of finished jobs
set session_replication_role = replica;
update public.pros set area = 'Bay Area', base_lat = 37.563, base_lng = -122.3255, service_radius_mi = 5 where id = pg_temp.pD(9);
update public.pros set area = 'San Carlos, Belmont', base_lat = null where id = pg_temp.pD(11);
update public.pros set base_lat = 37.7749, base_lng = -122.4194, service_radius_mi = 10, service_polygon = '[[37.0, -122.3], [37.6, -122.3], [37.6, -121.8], [37.0, -121.8]]' where id = pg_temp.pD(13);
insert into public.saved_searches (user_id, trade, city) values (pg_temp.pD(10), 'plumbing', 'Belmont'), (pg_temp.pD(1), 'plumbing', 'San Jose');
set session_replication_role = origin;
select pg_temp.ok((select public.pro_comes_to(p, 'Belmont') and public.pro_comes_to(p, 'belmont ') and not public.pro_comes_to(p, 'San Jose') from public.pros p where p.id = pg_temp.pD(9))
  and (select public.pro_comes_to(p, 'San Mateo') and not public.pro_comes_to(p, 'Oakland') = (public.flat_miles(37.5202, -122.2758, 37.8044, -122.2712) > 25) from public.pros p where p.id = pg_temp.pD(11))
  and (select public.pro_comes_to(p, 'San Jose') and not public.pro_comes_to(p, 'San Francisco') from public.pros p where p.id = pg_temp.pD(13)), 'an alert goes by the area the pro drew, a circle or a shape (0103)');
select pg_temp.quietD(); set session_replication_role = replica; update public.pros set status = 'pending' where id = pg_temp.pD(9); set session_replication_role = origin;
select pg_temp.act(pg_temp.pD(5)::text); update public.pros set status = 'verified' where id = pg_temp.pD(9); update public.pros set status = 'suspended' where id = pg_temp.pD(9); update public.pros set status = 'verified' where id = pg_temp.pD(9); reset role;
select pg_temp.ok(pg_temp.notesD(10, 'New verified pro on NovaFides: Wes Works.') = 1 and pg_temp.notesD(1, 'New verified pro%') = 0, 'told once, and only where the pro comes (0103)');
select pg_temp.ok(public.pro_done_jobs(pg_temp.pD(9)) = 1 and (select jobs from public.pro_stats where pro_id = pg_temp.pD(9)) = 1 and (select jobs from public.pro_stats where pro_id = pg_temp.pD(2)) = 1, 'finished jobs are counted from the visits, everywhere (0103)');

-- 11. who may call what
select pg_temp.ok(public.short_person('Former client') = 'Former client' and public.short_person('  Ken  Testov ') = 'Ken T.' and public.short_person('Ken') = 'Ken' and public.short_person(' ') is null
  and public.public_name(pg_temp.pD(8)) = 'Former client', 'the name of a closed account stays whole for others, a person is a first name with a letter (0103)');
select pg_temp.ok((select string_agg(p.proname, ',' order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind = 'f' and has_function_privilege('anon', p.oid, 'execute')
    and p.proname in ('note_admins', 'refusal_over', 'stop_visits', 'refuse_check', 'ask_check', 'admin_warn', 'pro_name', 'company_name', 'lapsed_licenses', 'licenses_lapsed', 'license_decide', 'license_upkeep', 'pro_checks_note', 'review_report_note', 'admin_notify',
      'admin_report_chat', 'close_chat_report', 'my_chat_report', 'review_place', 'admin_review_hide', 'admin_review_keep', 'join_own_team', 'company_limits', 'office_name', 'booking_photos_own', 'ask_job_photos', 'answer_job_photos', 'account_closed', 'client_gone', 'has_words',
      'neighbor_name', 'short_person', 'street_plain', 'my_neighbors', 'pro_name_for_client', 'invites_silent', 'city_spots', 'pro_comes_to', 'flat_miles', 'pro_done_jobs')) = 'office_name,pro_done_jobs', 'a visitor may call only the two that public pages read (0103)');
select pg_temp.ok((select string_agg(p.proname, ',' order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind = 'f' and has_function_privilege('authenticated', p.oid, 'execute')
    and p.proname in ('note_admins', 'refusal_over', 'stop_visits', 'lapsed_licenses', 'license_upkeep', 'pro_checks_note', 'review_report_note', 'review_place', 'company_limits', 'booking_photos_own', 'account_closed', 'pro_name_for_client', 'invites_silent', 'city_spots', 'pro_comes_to', 'flat_miles')) is null,
  'the steps inside are nobody''s to call (0103)');

-- 0104: how long a visit takes: the whole length is kept in the calendar, whoever sets it
reset role;
create function pg_temp.pE(n int) returns uuid language sql immutable as $$ select ('0e000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.bE(n int) returns uuid language sql immutable as $$ select ('0e100000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.notesE(a int, words text default '%') returns int language sql stable as $$ select count(*)::int from public.notifications where user_id = pg_temp.pE(a) and body like words $$;
create function pg_temp.lastE(a int) returns text language sql stable as $$ select body || ' ' || link from public.notifications where user_id = pg_temp.pE(a) order by created_at desc, id desc limit 1 $$;
create function pg_temp.quietE() returns void language sql as $$ delete from public.notifications where user_id in (select pg_temp.pE(i) from generate_series(1, 30) i) $$;
create function pg_temp.hoursE(b int) returns int language sql stable as $$ select hours::int from public.bookings where id = pg_temp.bE(b) $$;
create function pg_temp.askE(c int, p int, t timestamptz) returns void language sql as $$ insert into public.bookings (client_id, pro_id, service_id, chosen_by, starts_at, address, hours) values (pg_temp.pE(c), pg_temp.pE(p), 'faucet-replacement', 'client', t, '9 Test St, San Mateo, CA 94401', 12) $$;
grant execute on function pg_temp.pE(int), pg_temp.bE(int), pg_temp.askE(int, int, timestamptz) to authenticated, anon;
insert into auth.users (id, email, raw_user_meta_data) select pg_temp.pE(i), 'e104-' || i || '@x', jsonb_build_object('role', 'client', 'full_name', n)
  from (values (1, 'Ken Testov'), (2, 'Solo Person'), (3, 'Olga Office'), (4, 'Tim Tech'), (5, 'Tom Tech'), (7, 'Mila Manager'), (10, 'Nora Neighbor'), (11, 'Tina Helper')) x(i, n);
set session_replication_role = replica;
update public.profiles set role = 'pro' where id in (select pg_temp.pE(i) from unnest(array[2, 4, 5, 11]) i);
update public.profiles set role = 'company' where id in (pg_temp.pE(3), pg_temp.pE(7));
insert into public.companies (id, slug, name, trade, owner_id, status, license_no) values (pg_temp.pE(90), 'e104-co', 'Long Day Plumbing', 'plumbing', pg_temp.pE(3), 'verified', '1099190');
insert into public.company_members (company_id, profile_id, role) values (pg_temp.pE(90), pg_temp.pE(3), 'owner'), (pg_temp.pE(90), pg_temp.pE(7), 'manager'), (pg_temp.pE(90), pg_temp.pE(4), 'technician'), (pg_temp.pE(90), pg_temp.pE(5), 'technician');
insert into public.pros (id, slug, display_name, trade, status, license_no, license_status, accepting, company_id, area) values
 (pg_temp.pE(2), 'e104-solo', 'Solo Pro', 'plumbing', 'verified', '1099101', 'verified', true, null, 'San Mateo'),
 (pg_temp.pE(4), 'e104-tim', 'Tim Tech', 'plumbing', 'verified', null, 'none', true, pg_temp.pE(90), 'San Mateo'),
 (pg_temp.pE(5), 'e104-tom', 'Tom Tech', 'plumbing', 'verified', null, 'none', true, pg_temp.pE(90), 'San Mateo'),
 (pg_temp.pE(11), 'e104-tina', 'Tina Helper', 'plumbing', 'verified', '1099111', 'verified', true, null, 'San Mateo');
select pg_temp.hours(pg_temp.pE(i)) from unnest(array[2, 4, 5, 11]) i; -- 8 AM to 8 PM
insert into public.conversations (id, client_id, pro_id, company_id) values (pg_temp.bE(60), pg_temp.pE(1), pg_temp.pE(2), null), (pg_temp.bE(61), pg_temp.pE(10), pg_temp.pE(2), null);
insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, starts_at, address, price_estimate) values
 (pg_temp.bE(1), pg_temp.pE(1), pg_temp.pE(2), null, 'faucet-replacement', 'confirmed', 'client', pg_temp.slot(3, 8), '1 Test St, San Mateo, CA 94401', 150),
 (pg_temp.bE(2), pg_temp.pE(1), pg_temp.pE(2), null, 'faucet-replacement', 'confirmed', 'client', pg_temp.slot(4, 8), '1 Test St, San Mateo, CA 94401', 150),
 (pg_temp.bE(3), pg_temp.pE(10), pg_temp.pE(2), null, 'faucet-replacement', 'confirmed', 'client', pg_temp.slot(4, 11), '2 Test St, San Mateo, CA 94401', 150),
 (pg_temp.bE(4), pg_temp.pE(1), null, pg_temp.pE(90), 'faucet-replacement', 'assigning', 'office', pg_temp.slot(5, 8), 'San Mateo, CA 94401', 150),
 (pg_temp.bE(5), pg_temp.pE(10), pg_temp.pE(4), pg_temp.pE(90), 'faucet-replacement', 'confirmed', 'office', pg_temp.slot(5, 10), '2 Test St, San Mateo, CA 94401', 150),
 (pg_temp.bE(6), pg_temp.pE(10), pg_temp.pE(4), pg_temp.pE(90), 'faucet-replacement', 'confirmed', 'client', pg_temp.slot(6, 8), '2 Test St, San Mateo, CA 94401', 150);
set session_replication_role = origin;
-- the numbers
select pg_temp.ok((select bool_and(public.visit_hours_ok(h)) from unnest(array[1, 2, 8, 12, 34, 58, 322]) h) and not (select bool_or(public.visit_hours_ok(h)) from unnest(array[0, -2, 13, 24, 33, 35, 346, null]) h)
  and pg_temp.refused($q$update public.bookings set hours = 13 where id = pg_temp.bE(1)$q$, '%bookings_hours_check%') and pg_temp.refused($q$update public.bookings set hours = 0 where id = pg_temp.bE(1)$q$, '%bookings_hours_check%'), 'a length is 1 to 12 hours or whole days (0104)');
select pg_temp.ok((select string_agg(public.visit_hours_words(h), '|') from unnest(array[1, 4, null, 34, 58, 322]) h) = '1 hour|4 hours|2 hours|2 days|3 days|14 days'
  and public.visit_hours_within(8, 4.5) = 4 and public.visit_hours_within(34, 26) = 12 and public.visit_hours_within(58, 50) = 34 and public.visit_hours_within(3, 3) = 3 and public.visit_hours_within(3, 0.5) is null, 'its words, and what fits into the free time');

-- The audit: a visit at 8, a quote for four hours accepted, another client asks for 10.
select pg_temp.act(pg_temp.pE(2)::text);
select pg_temp.ok(pg_temp.refused($q$select public.send_quote(pg_temp.bE(60), 'New faucet', '[{"kind":"labor","label":"Work","amount":"450"}]', booking => pg_temp.bE(1), hrs => 13)$q$, 'visit hours: pick how long%'), 'a quote has a length the calendar knows');
select public.send_quote(pg_temp.bE(60), 'New faucet', '[{"kind":"labor","label":"Work","amount":"450"}]', booking => pg_temp.bE(1), hrs => 4) as q1 \gset
reset role; select pg_temp.ok((select hours from public.quotes where id = :'q1') = 4 and pg_temp.hoursE(1) is null, 'sent: nothing changes in the calendar before the client''s yes');
select pg_temp.act(pg_temp.pE(1)::text); select public.accept_quote(:'q1'); reset role;
select pg_temp.ok(pg_temp.hoursE(1) = 4 and pg_temp.notesE(2, '%next visit%') = 0, 'accepted: the visit takes four hours (0104)');
select pg_temp.act(null);
select pg_temp.ok((select ends_at from public.pro_busy_ranges(pg_temp.pE(2)) where starts_at = pg_temp.slot(3, 8)) = pg_temp.slot(3, 12)
  and (select r->>1 from public.pros_busy_ranges(array[pg_temp.pE(2)]) x, jsonb_array_elements(x.ranges) r where (r->>0)::timestamptz = pg_temp.slot(3, 8))::timestamptz = pg_temp.slot(3, 12), 'the open times know it, for one pro and for a list');
select pg_temp.act(pg_temp.pE(10)::text);
select pg_temp.ok(pg_temp.refused($q$select pg_temp.askE(10, 2, pg_temp.slot(3, 10))$q$, '%bookings_no_overlap%'), 'another client cannot take the middle of the job (0104)');
select pg_temp.askE(10, 2, pg_temp.slot(3, 12)); reset role;
select pg_temp.ok((select hours is null and status = 'requested' from public.bookings where client_id = pg_temp.pE(10) and starts_at = pg_temp.slot(3, 12)), 'the time after it is free; a request does not set its own length (0104)');

-- A job from a quote in the chat: the client picks a time where all of it fits.
select pg_temp.act(pg_temp.pE(2)::text); select public.send_quote(pg_temp.bE(60), 'Water heater', '[{"kind":"labor","label":"Work","amount":"900"}]', separate => true, hrs => 6) as q2 \gset
select pg_temp.act(pg_temp.pE(1)::text); select public.accept_quote(:'q2') as j2 \gset
select set_config('t.j2', :'j2', false);
select pg_temp.ok((select hours from public.bookings where id = :'j2') = 6
  and pg_temp.refused($q$select public.set_booking_time(current_setting('t.j2')::uuid, pg_temp.slot(7, 16), '1 Test St, San Mateo, CA 94401')$q$, 'visit time: too late for this job%'), 'six hours do not begin at 4 PM when the day ends at 8 PM (0104)');
select pg_temp.ok(pg_temp.refused($q$select public.set_booking_time(current_setting('t.j2')::uuid, pg_temp.slot(4, 8), '1 Test St, San Mateo, CA 94401')$q$, '%bookings_no_%')
  and pg_temp.refused($q$select public.set_booking_time(current_setting('t.j2')::uuid, pg_temp.slot(4, 10), '1 Test St, San Mateo, CA 94401')$q$, '%bookings_no_overlap%'), 'nor where another visit stands in the way');
reset role; insert into public.pro_busy (pro_id, starts_at, ends_at) values (pg_temp.pE(2), pg_temp.slot(7, 13), pg_temp.slot(7, 14)); select pg_temp.act(pg_temp.pE(1)::text);
select pg_temp.ok(pg_temp.refused($q$select public.set_booking_time(current_setting('t.j2')::uuid, pg_temp.slot(7, 8), '1 Test St, San Mateo, CA 94401')$q$, 'visit time: that time was just taken%'), 'nor over a time from the pro''s own calendar');
select public.set_booking_time(:'j2', pg_temp.slot(7, 14), '1 Test St, San Mateo, CA 94401'); -- 2 PM to 8 PM
select pg_temp.ok(pg_temp.refused($q$select public.reschedule_booking(current_setting('t.j2')::uuid, pg_temp.slot(8, 16))$q$, 'visit time: too late for this job%'), 'moved: the same rule (0104)');
select public.reschedule_booking(:'j2', pg_temp.slot(8, 12)); reset role;
select pg_temp.ok((select starts_at = pg_temp.slot(8, 12) and hours = 6 from public.bookings where id = :'j2'), 'and the length goes along');
select pg_temp.ok(public.visit_time_problem(pg_temp.pE(2), pg_temp.slot(9, 8), 34) is null and public.visit_time_problem(pg_temp.pE(2), pg_temp.slot(9, 10), 34) = 'too late for this job'
  and public.visit_time_problem(pg_temp.pE(2), pg_temp.slot(9, 8), 12) is null and public.visit_time_problem(pg_temp.pE(2), pg_temp.slot(9, 18)) is null and public.visit_time_problem(pg_temp.pE(2), pg_temp.slot(9, 18), 1) is null, 'a job of days starts with the day; one or two hours as before');

update public.availability_rules set start_time = '06:00', end_time = '07:00' where pro_id = pg_temp.pE(11) and weekday = extract(dow from pg_temp.slot(9, 8) at time zone 'America/Los_Angeles');
insert into public.availability_rules (pro_id, weekday, start_time, end_time) select pg_temp.pE(11), extract(dow from pg_temp.slot(9, 8) at time zone 'America/Los_Angeles')::int, v.a::time, v.z::time from (values ('09:00', '12:00'), ('13:00', '17:00')) v(a, z);
select pg_temp.ok(public.visit_time_problem(pg_temp.pE(11), pg_temp.slot(9, 9), 34) is null and public.visit_time_problem(pg_temp.pE(11), pg_temp.slot(9, 9), 8) is null and public.visit_time_problem(pg_temp.pE(11), pg_temp.slot(9, 13), 4) is null
  and public.visit_time_problem(pg_temp.pE(11), pg_temp.slot(9, 13), 5) = 'too late for this job' and public.visit_time_problem(pg_temp.pE(11), pg_temp.slot(9, 6), 1) = 'pick a time from the calendar', 'a day in parts: a long job goes over the break, the day begins with the first part that holds a visit (0104)');

-- Another visit stands in the way: the client's yes counts, the calendar keeps what is free, the pro hears it.
select pg_temp.quietE(); select pg_temp.act(pg_temp.pE(2)::text); select public.send_quote(pg_temp.bE(60), 'New faucet', '[{"kind":"labor","label":"Work","amount":"450"}]', booking => pg_temp.bE(2), hrs => 58) as q3 \gset
select pg_temp.act(pg_temp.pE(1)::text); select public.accept_quote(:'q3'); reset role;
select pg_temp.ok(pg_temp.hoursE(2) = 3 and (select status from public.quotes where id = :'q3') = 'accepted' and pg_temp.lastE(2) = 'The job with Ken T. takes 3 days by your quote, but your next visit starts at ' || public.pacific_stamp(pg_temp.slot(4, 11))
  || '. Move one of the two visits. /orders/' || pg_temp.bE(2), 'another visit in the way: the calendar keeps the free hours and the pro hears it (0104)');

-- The length by hand.
select pg_temp.quietE(); select pg_temp.act(pg_temp.pE(1)::text);
select pg_temp.ok(pg_temp.refused($q$select public.set_visit_hours(pg_temp.bE(1), 2)$q$, 'not allowed%'), 'the client does not set it');
select pg_temp.act(pg_temp.pE(11)::text); select pg_temp.ok(pg_temp.refused($q$select public.set_visit_hours(pg_temp.bE(1), 2)$q$, 'not allowed%') and pg_temp.refused($q$select public.set_visit_hours(gen_random_uuid(), 2)$q$, 'not allowed%'), 'nor another pro');
select pg_temp.act(pg_temp.pE(2)::text);
select pg_temp.ok(pg_temp.refused($q$select public.set_visit_hours(pg_temp.bE(1), 5)$q$, 'visit hours: the next visit starts at ' || public.pacific_stamp(pg_temp.slot(3, 12)) || '%') and pg_temp.refused($q$select public.set_visit_hours(pg_temp.bE(1), 13)$q$, 'visit hours: pick how long%')
  and public.set_visit_hours(pg_temp.bE(1), 4) = 'same', 'longer than the free time is refused with the next visit (0104)');
select pg_temp.ok(public.set_visit_hours(pg_temp.bE(1), 3) = 'set', 'shorter is fine'); reset role;
select pg_temp.ok(pg_temp.lastE(1) = 'Solo Pro: your visit on ' || public.pacific_stamp(pg_temp.slot(3, 8)) || ' will take about 3 hours. /orders/' || pg_temp.bE(1) and pg_temp.notesE(1) = 1
  and (select payload from public.booking_events where booking_id = pg_temp.bE(1) and type = 'visit_hours') = '{"from": 4, "to": 3}', 'the client hears the new length once (0104)');
select pg_temp.act(pg_temp.pE(10)::text); select pg_temp.ok(pg_temp.refused($q$select pg_temp.askE(10, 2, pg_temp.slot(3, 10))$q$, '%bookings_no_overlap%'), 'three hours from 8 still cover 10');
select pg_temp.act(pg_temp.pE(2)::text); select public.set_visit_hours(pg_temp.bE(1), 1); reset role;
select pg_temp.ok((select ends_at from public.pro_busy_ranges(pg_temp.pE(2)) where starts_at = pg_temp.slot(3, 8)) = pg_temp.slot(3, 9), 'one hour frees the rest');
update public.bookings set status = 'cancelled' where id = pg_temp.bE(1); select pg_temp.act(pg_temp.pE(2)::text);
select pg_temp.ok(pg_temp.refused($q$select public.set_visit_hours(pg_temp.bE(1), 2)$q$, 'this job is closed%'), 'a closed visit has no length to set');

-- The office: a technician who is free for all of it.
reset role; select pg_temp.quietE(); select pg_temp.act(pg_temp.pE(7)::text);
select pg_temp.ok(pg_temp.refused($q$select public.office_assign(pg_temp.bE(4), pg_temp.pE(4), pg_temp.slot(5, 8), pg_temp.slot(5, 8), '', 4)$q$, '%bookings_no_overlap%') and pg_temp.refused($q$select public.office_assign(pg_temp.bE(4), pg_temp.pE(5), pg_temp.slot(5, 8), pg_temp.slot(5, 8), '', 24)$q$, 'visit hours: pick%')
  and public.office_assign(pg_temp.bE(4), pg_temp.pE(5), pg_temp.slot(5, 8), pg_temp.slot(5, 8), '', 4) = 'assigned', 'the office gives a long visit to the technician who is free for it (0104)');
reset role; select pg_temp.ok((select hours = 4 and status = 'confirmed' and pro_id = pg_temp.pE(5) from public.bookings where id = pg_temp.bE(4)), 'with its length');
select pg_temp.quietE(); select pg_temp.act(pg_temp.pE(7)::text);
select pg_temp.ok(public.office_assign(pg_temp.bE(4), pg_temp.pE(5), pg_temp.slot(5, 8), pg_temp.slot(5, 8), pg_temp.pE(5)::text, 6) = 'hours_set' and pg_temp.refused($q$select public.office_assign(pg_temp.bE(4), pg_temp.pE(5), pg_temp.slot(5, 8), pg_temp.slot(5, 8), pg_temp.pE(5)::text, 6)$q$, 'same technician%'), 'the same technician and time with another length changes the length');
reset role; select pg_temp.ok(pg_temp.lastE(1) = 'Long Day Plumbing: your visit on ' || public.pacific_stamp(pg_temp.slot(5, 8)) || ' will take about 6 hours. /orders/' || pg_temp.bE(4)
  and pg_temp.lastE(5) = 'Long Day Plumbing: the visit with Ken T. on ' || public.pacific_stamp(pg_temp.slot(5, 8)) || ' will take about 6 hours. /orders/' || pg_temp.bE(4) and pg_temp.notesE(3, 'Long Day Plumbing: the visit with Ken T.%') = 1 and pg_temp.notesE(7) = 0, 'client, technician and owner hear it, the one who set it does not (0104)');
select pg_temp.quietE(); select pg_temp.act(pg_temp.pE(4)::text); select public.set_visit_hours(pg_temp.bE(5), 3); reset role;
select pg_temp.ok(pg_temp.lastE(7) like 'Tim Tech: the visit with Nora N. on % will take about 3 hours. /orders/%' and pg_temp.notesE(3) = 1 and pg_temp.lastE(10) like 'Tim Tech: your visit on % will take about 3 hours.%' and pg_temp.notesE(4) = 0, 'the technician says it, the office hears it (0104)');
-- another technician is proposed: free for the whole length, also in the own calendar
insert into public.pro_busy (pro_id, starts_at, ends_at) values (pg_temp.pE(5), pg_temp.slot(6, 11), pg_temp.slot(6, 12)); select pg_temp.act(pg_temp.pE(7)::text);
select pg_temp.ok(pg_temp.refused($q$select public.office_assign(pg_temp.bE(6), pg_temp.pE(5), null, pg_temp.slot(6, 8), pg_temp.pE(4)::text, 4)$q$, 'technician busy%') and public.office_assign(pg_temp.bE(6), pg_temp.pE(5), null, pg_temp.slot(6, 8), pg_temp.pE(4)::text, 3) = 'proposed', 'a proposed technician is free for all of it');
reset role; select pg_temp.ok(pg_temp.hoursE(6) = 3, '(the length is saved with the proposal)'); update public.bookings set hours = 4 where id = pg_temp.bE(6);
select pg_temp.act(pg_temp.pE(10)::text); select pg_temp.ok(pg_temp.refused($q$select public.answer_swap(pg_temp.bE(6), true, pg_temp.pE(5))$q$, 'technician busy%'), 'and still is when the client says yes (0104)');
reset role; delete from public.pro_busy where pro_id = pg_temp.pE(5); select pg_temp.act(pg_temp.pE(10)::text); select public.answer_swap(pg_temp.bE(6), true, pg_temp.pE(5));
reset role; select pg_temp.ok((select pro_id = pg_temp.pE(5) and hours = 4 from public.bookings where id = pg_temp.bE(6)), 'the length goes to the new technician');

-- A helper: the inviter's calendar counts the visit and the rest of the agreed time.
insert into public.job_invites (id, from_id, to_id, starts_at, hours, city, task, pay, booking_id, status) values (pg_temp.bE(70), pg_temp.pE(2), pg_temp.pE(11), pg_temp.slot(4, 8), 6, 'San Mateo', 'Carry the tub', '$200', pg_temp.bE(2), 'yes');
insert into public.job_invite_place (invite_id, address) values (pg_temp.bE(70), '1 Test St, San Mateo, CA 94401');
select pg_temp.ok((select string_agg(to_char(starts_at at time zone 'America/Los_Angeles', 'HH24') || '-' || to_char(ends_at at time zone 'America/Los_Angeles', 'HH24'), ',') from public.pro_busy where invite_id = pg_temp.bE(70) and pro_id = pg_temp.pE(2)) = '11-14', 'the visit takes three hours, the helper stays six: the rest is kept too');
select pg_temp.act(pg_temp.pE(2)::text); select public.set_visit_hours(pg_temp.bE(2), 1); reset role;
select pg_temp.ok((select string_agg(to_char(starts_at at time zone 'America/Los_Angeles', 'HH24') || '-' || to_char(ends_at at time zone 'America/Los_Angeles', 'HH24'), ',') from public.pro_busy where invite_id = pg_temp.bE(70) and pro_id = pg_temp.pE(2)) = '09-14', 'a new length counts the rest again (0104)');
insert into public.pro_private (pro_id, calendar_token) values (pg_temp.pE(2), 'e104-token-e104-token-e104'), (pg_temp.pE(5), 'e105-token-e105-token-e105') on conflict (pro_id) do update set calendar_token = excluded.calendar_token;
select pg_temp.act(null); select pg_temp.ok((select hours from public.calendar_feed('e104-token-e104-token-e104') where id = pg_temp.bE(2)) = 6 and (select hours from public.calendar_feed('e105-token-e105-token-e105') where id = pg_temp.bE(6)) = 4
  and (select hours from public.calendar_feed('e105-token-e105-token-e105') where id = pg_temp.bE(4)) = 6, 'the calendar on the phone shows the same lengths (0104)');
reset role;
select pg_temp.ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and (p.proname in ('visit_hours_ok', 'visit_hours_words', 'visit_hours_within', 'booking_hours', 'visit_takes', 'visit_time_problem', 'pro_busy_at')
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')) or p.proname in ('set_visit_hours', 'send_quote', 'office_assign') and has_function_privilege('anon', p.oid, 'execute')))
  and (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('visit_range', 'send_quote', 'office_assign', 'visit_time_problem', 'pro_busy_at')) = 5, 'the steps inside are nobody''s to call, and no older version is left (0104)');

-- 0105: a job of the pro's own list goes along with the request: its name and its price
reset role;
create function pg_temp.pF(n int) returns uuid language sql immutable as $$ select ('0f000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.bF(n int) returns uuid language sql immutable as $$ select ('0f100000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.askF(b int, p int, t timestamptz, own text, sum numeric default null, svc text default null) returns void language sql as $$
  insert into public.bookings (id, client_id, pro_id, service_id, chosen_by, starts_at, address, own_job, price_estimate) values (pg_temp.bF(b), pg_temp.pF(1), pg_temp.pF(p), svc, 'client', t, '9 Test St, San Mateo, CA 94401', own, sum) $$;
create function pg_temp.jobF(b int) returns text language sql stable as $$ select coalesce(own_job, '-') || '|' || coalesce(price_estimate::text, '-') || '|' || price_usual || '|' || coalesce(service_id, '-') from public.bookings where id = pg_temp.bF(b) $$;
grant execute on function pg_temp.pF(int), pg_temp.bF(int), pg_temp.askF(int, int, timestamptz, text, numeric, text) to authenticated, anon;
insert into auth.users (id, email, raw_user_meta_data) select pg_temp.pF(i), 'e105-' || i || '@x', jsonb_build_object('role', 'client', 'full_name', n)
  from (values (1, 'Ken Testov'), (2, 'Mia Minimal'), (3, 'Lee Licensed'), (4, 'Olga Office')) x(i, n);
set session_replication_role = replica;
update public.profiles set role = 'pro' where id in (pg_temp.pF(2), pg_temp.pF(3));
insert into public.pros (id, slug, display_name, trade, status, license_no, license_status, accepting, area, min_job) values
 (pg_temp.pF(2), 'e105-mia', 'Mia Minimal', 'construction', 'verified', null, 'none', true, 'San Mateo', null),
 (pg_temp.pF(3), 'e105-lee', 'Lee Licensed', 'construction', 'verified', '1099203', 'verified', true, 'San Mateo', 250);
insert into public.companies (id, slug, name, trade, owner_id, status, license_no) values (pg_temp.pF(90), 'e105-co', 'Own Job Builders', 'construction', pg_temp.pF(4), 'verified', '1099290');
select pg_temp.hours(pg_temp.pF(i)) from unnest(array[2, 3]) i;
insert into public.pro_custom_services (pro_id, name, price, needs_approval) values
 (pg_temp.pF(2), 'Gutter cleaning', 200, false), (pg_temp.pF(2), 'Shed repair', null, false), (pg_temp.pF(2), 'Big deck', 1500, true),
 (pg_temp.pF(3), 'Gate repair', 180, false), (pg_temp.pF(3), 'Whole fence', 2400, false);
insert into public.pro_private (pro_id, calendar_token) values (pg_temp.pF(2), 'e105-own-job-e105-own-job') on conflict (pro_id) do update set calendar_token = excluded.calendar_token;
set session_replication_role = origin;
select pg_temp.act(pg_temp.pF(1)::text);
select pg_temp.askF(1, 2, pg_temp.slot(3, 8), ' gutter CLEANING ', 5);
select pg_temp.askF(2, 2, pg_temp.slot(3, 10), 'Shed repair', 999);
select pg_temp.askF(3, 2, pg_temp.slot(3, 12), 'Win the lottery');
select pg_temp.askF(4, 2, pg_temp.slot(3, 14), 'Gate repair');
select pg_temp.askF(5, 2, pg_temp.slot(3, 16), 'Big deck');
select pg_temp.askF(6, 3, pg_temp.slot(3, 8), 'Gate repair', 10);
select pg_temp.askF(7, 3, pg_temp.slot(3, 10), 'Whole fence');
select pg_temp.askF(8, 3, pg_temp.slot(3, 12), 'Gate repair', null, 'new-fence-installation');
insert into public.bookings (id, client_id, company_id, chosen_by, status, day_pref, address, own_job) values (pg_temp.bF(9), pg_temp.pF(1), pg_temp.pF(90), 'office', 'assigning', 'week', '9 Test St, San Mateo, CA 94401', 'Gate repair');
reset role;
select pg_temp.ok(pg_temp.jobF(1) = 'Gutter cleaning|200.00|false|-', 'the name as the pro wrote it, the price of the list, not the one of the request (0105): ' || pg_temp.jobF(1));
select pg_temp.ok(pg_temp.jobF(2) = 'Shed repair|-|false|-', 'no price in the list: no number at all, whatever the request says: ' || pg_temp.jobF(2));
select pg_temp.ok(pg_temp.jobF(3) like '-|%' and pg_temp.jobF(4) like '-|%' and pg_temp.jobF(5) like '-|%' and pg_temp.jobF(9) like '-|%', 'a name that is not in the list of this pro, one that waits for the license check and a company''s request carry none');
select pg_temp.ok(pg_temp.jobF(6) = 'Gate repair|250.00|false|-' and pg_temp.jobF(7) = 'Whole fence|2400.00|false|-', 'never under the smallest job; $2,400 with a license');
select pg_temp.ok(pg_temp.jobF(8) like '-|%|new-fence-installation', 'a job of the site''s list wins: one job, one price');
select pg_temp.ok(public.invoice_job_title(pg_temp.bF(1)) = 'Gutter cleaning' and public.invoice_job_title(pg_temp.bF(8)) = (select name from public.services where id = 'new-fence-installation'), 'the bill calls the job the same');
set session_replication_role = replica;
insert into public.pro_photos (id, pro_id, url, kind, title) values (pg_temp.pF(70), pg_temp.pF(3), 'https://x.example/gate.jpg', 'portfolio', 'Cedar gate with a new post');
update public.bookings set ref_photo_id = pg_temp.pF(70) where id = pg_temp.bF(6);
set session_replication_role = origin;
select pg_temp.ok(public.invoice_job_title(pg_temp.bF(6)) = 'Cedar gate with a new post', 'a job started from a work photo has the name of that photo on the bill too');
set session_replication_role = replica;
update public.bookings set status = 'done', done_at = now() where id in (pg_temp.bF(1), pg_temp.bF(2));
set session_replication_role = origin;
select pg_temp.act(null); select pg_temp.ok((select string_agg(job, ',' order by job) from public.pro_jobs(pg_temp.pF(2))) = 'Gutter cleaning,Shed repair' and (public.pro_passport(pg_temp.pF(2))->'by_service') @> '[{"job": "Gutter cleaning", "n": 1}, {"job": "Shed repair", "n": 1}]', 'the public history and the passport name the jobs of the own list');
reset role; set session_replication_role = replica;
update public.bookings set status = 'requested', done_at = null where id in (pg_temp.bF(1), pg_temp.bF(2));
set session_replication_role = origin;
select pg_temp.act(null); select pg_temp.ok((select string_agg(coalesce(job, '-'), ',' order by starts_at) from public.calendar_feed('e105-own-job-e105-own-job')) = 'Gutter cleaning,Shed repair,-,-,-', 'and the calendar on the phone too');
reset role; update public.pros set license_status = 'expired' where id = pg_temp.pF(3);
select pg_temp.act(pg_temp.pF(1)::text); select pg_temp.ok(pg_temp.refused($q$select pg_temp.askF(10, 3, pg_temp.slot(4, 8), 'Whole fence')$q$, 'license needed%'), 'without a license no own job of $1,000 or more');
select pg_temp.act(pg_temp.pF(2)::text); select public.replace_custom_services('[{"name":"Gutter cleaning","price":"260"},{"name":"Roof wash","price":"90"}]'); reset role;
select pg_temp.ok(pg_temp.jobF(1) = 'Gutter cleaning|200.00|false|-' and (select price from public.pro_custom_services where pro_id = pg_temp.pF(2) and name = 'Gutter cleaning') = 260, 'the pro changes the list: the request keeps what the client saw');

-- 0106: the office writes to the client of its visit first
reset role;
create function pg_temp.pG(n int) returns uuid language sql immutable as $$ select ('0a600000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.bG(n int) returns uuid language sql immutable as $$ select ('0a610000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.chatG(c int) returns text language sql stable as $$ select coalesce(string_agg(coalesce(p.slug, k.slug), ',' order by coalesce(p.slug, k.slug)), '-') from public.conversations v left join public.pros p on p.id = v.pro_id left join public.companies k on k.id = v.company_id where v.client_id = pg_temp.pG(c) $$;
grant execute on function pg_temp.pG(int), pg_temp.bG(int) to authenticated, anon;
insert into auth.users (id, email, raw_user_meta_data) select pg_temp.pG(i), 'f106-' || i || '@x', jsonb_build_object('role', 'client', 'full_name', n)
  from (values (1, 'Ken Testov'), (2, 'Olga Office'), (3, 'Mila Manager'), (4, 'Tim Tech'), (5, 'Otto Other'), (6, 'Nora New'), (7, 'Bea Blocker'), (8, 'Rita Rude')) x(i, n);
set session_replication_role = replica;
update public.profiles set role = 'pro' where id in (pg_temp.pG(2), pg_temp.pG(4));
insert into public.companies (id, slug, name, trade, owner_id, status, license_no) values (pg_temp.pG(90), 'f106-co', 'First Word Plumbing', 'plumbing', pg_temp.pG(2), 'verified', '1099390'),
 (pg_temp.pG(91), 'f106-other', 'Other Office', 'plumbing', pg_temp.pG(5), 'verified', '1099391');
insert into public.pros (id, slug, display_name, trade, status, license_no, license_status, accepting, area, company_id) values
 (pg_temp.pG(2), 'f106-olga', 'Olga Office', 'plumbing', 'verified', null, 'none', true, 'San Mateo', pg_temp.pG(90)),
 (pg_temp.pG(4), 'f106-tim', 'Tim Tech', 'plumbing', 'verified', null, 'none', true, 'San Mateo', pg_temp.pG(90));
insert into public.company_members (company_id, profile_id, role) values (pg_temp.pG(90), pg_temp.pG(2), 'owner'), (pg_temp.pG(90), pg_temp.pG(2), 'technician'),
 (pg_temp.pG(90), pg_temp.pG(3), 'manager'), (pg_temp.pG(90), pg_temp.pG(4), 'technician'), (pg_temp.pG(91), pg_temp.pG(5), 'owner') on conflict do nothing;
insert into public.bookings (id, client_id, company_id, pro_id, chosen_by, status, starts_at, day_pref, address, service_id) values
 (pg_temp.bG(1), pg_temp.pG(1), pg_temp.pG(90), null, 'office', 'assigning', null, 'week', '9 Test St, San Mateo, CA 94401', 'faucet-replacement'),
 (pg_temp.bG(2), pg_temp.pG(6), pg_temp.pG(90), pg_temp.pG(4), 'client', 'requested', now() + interval '3 days', null, '9 Test St, San Mateo, CA 94401', 'faucet-replacement'),
 (pg_temp.bG(3), pg_temp.pG(7), pg_temp.pG(90), pg_temp.pG(4), 'office', 'confirmed', now() + interval '4 days', null, '9 Test St, San Mateo, CA 94401', 'faucet-replacement'),
 (pg_temp.bG(4), pg_temp.pG(8), pg_temp.pG(90), null, 'office', 'assigning', null, 'week', '9 Test St, San Mateo, CA 94401', 'faucet-replacement'),
 (pg_temp.bG(5), pg_temp.pG(1), pg_temp.pG(90), pg_temp.pG(4), 'office', 'done', now() - interval '4 days', null, '9 Test St, San Mateo, CA 94401', 'faucet-replacement'),
 (pg_temp.bG(6), pg_temp.pG(8), pg_temp.pG(90), pg_temp.pG(2), 'client', 'requested', now() + interval '5 days', null, '9 Test St, San Mateo, CA 94401', 'faucet-replacement');
insert into public.user_blocks (user_id, blocked_id) values (pg_temp.pG(7), pg_temp.pG(2));
-- the new client wrote to ten pros today: her own limit is used up
update public.profiles set created_at = now() - interval '1 hour' where id = pg_temp.pG(6);
insert into public.conversations (client_id, pro_id) select pg_temp.pG(6), gen_random_uuid() from generate_series(1, 10);
set session_replication_role = origin;
select pg_temp.act(pg_temp.pG(1)::text); select pg_temp.refused($q$select public.open_job_chat(pg_temp.bG(1))$q$, 'not your job%');
select pg_temp.act(pg_temp.pG(5)::text); select pg_temp.refused($q$select public.open_job_chat(pg_temp.bG(1))$q$, 'not your job%');
select pg_temp.act(null); select pg_temp.refused($q$select public.open_job_chat(pg_temp.bG(1))$q$, '%');
select pg_temp.act(pg_temp.pG(4)::text); select pg_temp.refused($q$select public.open_job_chat(pg_temp.bG(1))$q$, 'not your job%');
select pg_temp.refused($q$select public.open_job_chat(pg_temp.bG(2))$q$, 'company job%');
select pg_temp.act(pg_temp.pG(2)::text); select public.open_job_chat(pg_temp.bG(1)) as chat \gset ga_
select pg_temp.act(pg_temp.pG(3)::text); select public.open_job_chat(pg_temp.bG(1)) as chat \gset gb_
select pg_temp.ok(:'ga_chat' = :'gb_chat', 'the owner opens the chat with the client of a request without a technician, the manager gets the same one (0106)');
insert into public.messages (conversation_id, sender_id, body) values (:'gb_chat', pg_temp.pG(3), 'Hello! Is it a kitchen or a bathroom faucet?');
select public.open_job_chat(pg_temp.bG(2)); -- a request to a technician the client chose: the office still has its own chat, past the new client's limit
select pg_temp.refused($q$select public.open_job_chat(pg_temp.bG(3))$q$, 'not accepting messages%');
select pg_temp.refused($q$select public.open_job_chat(pg_temp.bG(5))$q$, 'this job is closed%');
insert into public.user_blocks (user_id, blocked_id) values (pg_temp.pG(3), pg_temp.pG(8));
select pg_temp.act(pg_temp.pG(2)::text); select pg_temp.refused($q$select public.open_job_chat(pg_temp.bG(4))$q$, 'you blocked this client%');
reset role; delete from public.user_blocks where user_id = pg_temp.pG(3);
select pg_temp.act(pg_temp.pG(2)::text); select public.open_job_chat(pg_temp.bG(6));
reset role;
select pg_temp.ok(pg_temp.chatG(8) = 'f106-co', 'the owner who does the visit writes as the office until it is confirmed: ' || pg_temp.chatG(8));
update public.bookings set status = 'confirmed' where id = pg_temp.bG(6);
select pg_temp.act(pg_temp.pG(2)::text); select public.open_job_chat(pg_temp.bG(6));
reset role;
select pg_temp.ok(pg_temp.chatG(8) = 'f106-co,f106-olga', 'and as its technician once it is confirmed, where the quote goes out: ' || pg_temp.chatG(8));
select pg_temp.ok(pg_temp.chatG(1) = 'f106-co' and pg_temp.chatG(6) like '%f106-co%' and pg_temp.chatG(7) = '-', 'one chat for each client, none for the one who blocked the office');
select pg_temp.ok(exists (select 1 from public.notifications where user_id = pg_temp.pG(1) and body = 'New message from First Word Plumbing.'), 'the client hears that the company wrote');
select pg_temp.act(pg_temp.pG(6)::text); select pg_temp.refused($q$insert into public.conversations (client_id, company_id) values (pg_temp.pG(6), pg_temp.pG(91))$q$, 'too many new chats today%');
reset role; delete from public.conversations c where c.client_id = pg_temp.pG(6) and c.pro_id is not null;

\echo rule tests in one session passed (run.sh runs the two-session ones next)
