-- Security fix: the role of a new account no longer comes from what the sign-up request sends.
-- Before, anyone could call the public sign-up API with data {"role": "admin"} (the browser key is public)
-- and get an admin account. Now every new account is a client. A client becomes a pro or a company
-- through become() on the sign-up forms; admins are set by hand in the database.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, role, terms_version, terms_accepted_at)
  values (new.id,
          left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 80),
          'client',
          nullif(new.raw_user_meta_data ->> 'terms_version', ''),
          case when coalesce(new.raw_user_meta_data ->> 'terms_version', '') <> '' then now() end)
  on conflict (id) do nothing;
  return new;
end;
$$;
