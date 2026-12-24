-- 0092: the date of a record is set by the database, never by the person who sends it.
--
-- Every table keeps "created_at". The site never sends it, but a signed-in person could, by writing to the database past
-- the pages: a chat message dated five days ago, a post from the year 2030 that stays first in the feed, "On NovaFides
-- since 2014", twelve questions a day instead of five (the daily limits count by this date) and any number of new chats
-- from a new account (that limit looks at the day the account was made).
--
-- Now what a person writes gets the time of writing, and later changes leave that time alone. The site's own functions and
-- the service key work under other database roles: a record they bring with its own date keeps it.
create or replace function public.keep_created_at() returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      new.created_at := now();
      -- a new chat stands in the list by the time it was opened, until the first message moves it
      if tg_table_name = 'conversations' then new.last_message_at := now(); end if;
    else
      new.created_at := old.created_at;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.keep_created_at() from public, anon, authenticated;

-- On every table with this date. The name starts with "a_": triggers of one kind run by name, and the others then see the
-- true date. A new table with created_at needs the same trigger (the rule tests check that none is left out).
do $$
declare t text;
begin
  for t in select c.table_name from information_schema.columns c join information_schema.tables b using (table_schema, table_name)
    where c.table_schema = 'public' and b.table_type = 'BASE TABLE' and c.column_name = 'created_at' order by 1
  loop
    execute format('create or replace trigger a_created_at before insert or update on public.%I for each row execute function public.keep_created_at()', t);
  end loop;
end $$;
