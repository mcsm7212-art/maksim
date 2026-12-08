-- "My pros" by link: a client shares the pros they saved with neighbors and friends.
-- Only the saved list is shown (never addresses, prices, orders or chats); the link can be switched off at any time.

create table if not exists public.pro_lists (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  token text not null unique default encode(gen_random_bytes(9), 'hex'),
  created_at timestamptz not null default now()
);
alter table public.pro_lists enable row level security;
drop policy if exists pro_lists_own on public.pro_lists;
create policy pro_lists_own on public.pro_lists for all using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, delete on public.pro_lists to authenticated;

create or replace function public.shared_pros(t text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'owner', split_part(public.public_name(l.user_id), ' ', 1),
    'pros', coalesce((
      select jsonb_agg(jsonb_build_object(
        'slug', p.slug, 'name', p.display_name, 'trade', p.trade, 'area', p.area, 'photo', p.photo_url, 'accent', p.accent,
        'hired', exists (select 1 from public.bookings b where b.client_id = l.user_id and b.pro_id = p.id and b.status = 'done')
      ) order by p.trade, p.display_name)
      from public.pro_saves s join public.pros p on p.id = s.pro_id
      where s.user_id = l.user_id and s.status = 'saved' and p.status = 'verified'), '[]'::jsonb))
  from public.pro_lists l where l.token = t and char_length(t) >= 12;
$$;
revoke all on function public.shared_pros(text) from public;
grant execute on function public.shared_pros(text) to anon, authenticated;
