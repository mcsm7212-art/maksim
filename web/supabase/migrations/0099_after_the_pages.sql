-- 0099: runs right AFTER the new pages of Part 12 are live (0093-0098 run before them).
--
-- 1. Who liked a post, found an answer helpful or voted for an idea is read by nobody but that person. The pages before
--    Part 12 counted these rows themselves, so closing them earlier would have shown "0" everywhere in between; the new
--    ones read like_count, answer_count, helpful_count and vote_count (0094).
drop policy if exists post_likes_read on public.post_likes;
create policy post_likes_read on public.post_likes for select using (user_id = auth.uid());
drop policy if exists answer_votes_read on public.answer_votes;
create policy answer_votes_read on public.answer_votes for select using (user_id = auth.uid());
drop policy if exists lounge_votes_read on public.lounge_votes;
create policy lounge_votes_read on public.lounge_votes for select using (pro_id = auth.uid());

-- 2. Requests for work from one pro to another that the old pages sent in those minutes: the same as in 0093.
insert into public.work_requests (client_id, pro_id, conversation_id)
select distinct on (c.client_id, c.pro_id) c.client_id, c.pro_id, c.id from public.conversations c
 where c.pro_id is not null and c.peer_id is null and exists (select 1 from public.pros x where x.id = c.client_id)
   and exists (select 1 from public.messages m where m.conversation_id = c.id and m.sender_id = c.client_id and (m.body like '📋 %' or m.body like '📞 Call-back request%'))
   and not public.blocked_between(c.client_id, c.pro_id)
   and not exists (select 1 from public.work_requests w where w.client_id = c.client_id and w.pro_id = c.pro_id);
