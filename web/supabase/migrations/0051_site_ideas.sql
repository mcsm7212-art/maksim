-- "Ideas for the site" in the Pro Lounge: verified pros suggest changes, colleagues vote, the owner answers with a status

alter table public.lounge_posts drop constraint if exists lounge_posts_kind_check;
alter table public.lounge_posts add constraint lounge_posts_kind_check check (kind in ('talk', 'help', 'handoff', 'idea'));
alter table public.lounge_posts add column if not exists idea_status text check (idea_status in ('planned', 'done', 'later'));

create table if not exists public.lounge_votes (
  post_id uuid not null references public.lounge_posts (id) on delete cascade,
  pro_id uuid not null references public.pros (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, pro_id)
);
alter table public.lounge_votes enable row level security;
drop policy if exists lounge_votes_read on public.lounge_votes;
create policy lounge_votes_read on public.lounge_votes for select using (public.is_verified_pro(auth.uid()) or public.is_admin());
drop policy if exists lounge_votes_insert on public.lounge_votes;
create policy lounge_votes_insert on public.lounge_votes for insert with check (
  pro_id = auth.uid() and public.is_verified_pro(auth.uid())
  and exists (select 1 from public.lounge_posts p where p.id = post_id and p.kind = 'idea'));
drop policy if exists lounge_votes_delete on public.lounge_votes;
create policy lounge_votes_delete on public.lounge_votes for delete using (pro_id = auth.uid());
grant select, insert, delete on public.lounge_votes to authenticated;

-- only the owner of the site marks an idea as planned / done / later
create or replace function public.set_idea_status(p uuid, s text) returns void
language plpgsql security definer set search_path = public as $$
declare author uuid;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if s is not null and s not in ('planned', 'done', 'later') then raise exception 'bad status'; end if;
  update public.lounge_posts set idea_status = s where id = p and kind = 'idea' returning pro_id into author;
  if author is not null and s is not null then
    insert into public.notifications (user_id, body, link)
    values (author, case s when 'planned' then 'Your idea for the site is planned.' when 'done' then 'Your idea for the site is done.' else 'Your idea for the site is set aside for later.' end, '/lounge?kind=idea');
  end if;
end;
$$;
revoke all on function public.set_idea_status(uuid, text) from public, anon;
grant execute on function public.set_idea_status(uuid, text) to authenticated;

-- the owner hears about every new idea
create or replace function public.idea_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'idea' then
    insert into public.notifications (user_id, body, link) select id, 'New idea for the site from ' || new.author_name || '.', '/lounge?kind=idea' from public.profiles where role = 'admin';
  end if;
  return new;
end;
$$;
drop trigger if exists lounge_posts_idea on public.lounge_posts;
create trigger lounge_posts_idea after insert on public.lounge_posts for each row execute function public.idea_notify();
