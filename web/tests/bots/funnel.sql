-- client↔pro chats: did the pro answer, how fast, did it reach a quote/order
with c as (
  select c.id, c.client_id, c.pro_id,
    (select min(created_at) from messages m where m.conversation_id = c.id and m.sender_id = c.client_id) first_client,
    (select min(created_at) from messages m where m.conversation_id = c.id and m.sender_id = c.pro_id and not m.auto) first_pro,
    (select count(*) from messages m where m.conversation_id = c.id) msgs,
    exists (select 1 from quotes q where q.conversation_id = c.id) quoted,
    exists (select 1 from quotes q where q.conversation_id = c.id and q.status = 'accepted') accepted
  from conversations c where c.client_id is not null and c.pro_id is not null and c.peer_id is null)
select 'client→pro chats' k, count(*)::text v from c
union all select 'client wrote first', count(*)::text from c where first_client is not null
union all select 'pro answered', count(*)::text from c where first_pro is not null
union all select 'never answered by pro', count(*)::text from c where first_client is not null and first_pro is null
union all select 'quoted', count(*)::text from c where quoted
union all select 'quote accepted', count(*)::text from c where accepted
union all select 'quotes by status', string_agg(s || ' ' || n, ', ') from (select status s, count(*) n from quotes group by 1) x
union all select 'orders by status', string_agg(s || ' ' || n, ', ') from (select status s, count(*) n from bookings group by 1 order by 2 desc) x
union all select 'orders with no time', count(*)::text from bookings where starts_at is null and status not in ('cancelled','declined')
union all select 'done but not confirmed', count(*)::text from bookings where status = 'done' and client_confirmed_at is null
union all select 'done without review', count(*)::text from bookings b where status = 'done' and not exists (select 1 from reviews r where r.booking_id = b.id)
union all select 'reviews', count(*)::text from reviews
union all select 'pros with 0 chats', count(*)::text from pros p where not exists (select 1 from conversations c where c.pro_id = p.id)
union all select 'pros with >5 open requests', count(*)::text from (select pro_id from bookings where status in ('requested','pending') group by 1 having count(*) > 5) x;
