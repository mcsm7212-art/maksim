-- Client ratings: a pro always sees the ratings they wrote themselves (a new, not yet checked pro too),
-- so the account page knows a finished job is already rated. Ratings by other pros stay visible
-- only to checked pros and the platform, as before.
-- A rating can be written only for the client of that finished job.
drop policy if exists client_ratings_read on public.client_ratings;
create policy client_ratings_read on public.client_ratings for select
  using (pro_id = auth.uid() or public.is_admin()
    or exists (select 1 from public.pros p where p.id = auth.uid() and p.status = 'verified'));

drop policy if exists client_ratings_insert on public.client_ratings;
create policy client_ratings_insert on public.client_ratings for insert
  with check (pro_id = auth.uid() and exists (
    select 1 from public.bookings b
    where b.id = client_ratings.booking_id and b.pro_id = auth.uid()
      and b.client_id = client_ratings.client_id and b.status = 'done'));
