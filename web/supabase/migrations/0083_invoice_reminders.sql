-- Part 7, package 4: money owed to the pro. The pro sees and steers the reminders about an unpaid invoice: one sent now
-- ("Remind now") and the automatic ones switched off (a payment plan agreed, a client who is a friend) or on again.

-- The automatic reminders of an invoice: on unless its sender switched them off.
alter table public.invoices add column if not exists auto_remind boolean not null default true;

-- Gentle reminders about an unpaid invoice (rule I-6, 0076): at the due moment (an invoice due when it arrives: a week
-- after it was sent) and once more a week after it. A reminder that went out in the 24 hours before one of those moments,
-- or after it (the pro's own "Remind now" included), stands for it: so a reminder sent early does not bring the automatic
-- ones forward (Codex Part 7 review 1), one sent on the morning of the due day stands for that day's (review 2), there
-- are at most two automatic ones, never two within a day, and five reminders in all, as "Remind now" counts. None once
-- the invoice is paid or voided, the client said they paid, or its sender switched them off. The invoice page says when
-- the next one goes out by the same rule (reminderPlan, lib/invoices.ts). Run by deal_upkeep() (0078) every 15 minutes.
create or replace function public.invoice_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare r public.invoices; n int := 0;
begin
  for r in select i.* from public.invoices i
            cross join lateral (select i.issued_at + make_interval(days => case when coalesce(i.due_days, 0) > 0 then i.due_days else 7 end) as d1) d
            -- the reminder moment that has come last: the due moment, or a week after it
            cross join lateral (select case when now() >= d.d1 + interval '7 days' then d.d1 + interval '7 days' else d.d1 end as slot) m
            where i.status = 'sent' and i.client_paid_at is null and i.issued_at is not null and i.reminders < 5 and i.auto_remind
              and now() >= d.d1
              and (i.reminded_at is null or (i.reminded_at < m.slot - interval '24 hours' and i.reminded_at <= now() - interval '24 hours'))
            -- in the order of their jobs: each update locks the job's row (invoice_before), and a technician's removal locks
            -- the jobs it gives back in that same order, so the two never each hold a job the other one needs
            order by i.booking_id, i.id limit 200 for update of i skip locked loop
    perform set_config('nf.reminding', '1', true);
    update public.invoices set reminders = r.reminders + 1, reminded_at = now() where id = r.id;
    perform set_config('nf.reminding', '', true);
    perform public.notify(r.client_id, format('Reminder: invoice %s from %s ($%s) is waiting for payment.', r.number,
      public.invoice_from_name(r), to_char(r.total, 'FM999G999G990D00')), '/invoice/' || r.id);
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke execute on function public.invoice_reminders() from public, anon, authenticated;

-- A reminder now, by whoever may bill the job (the pro on it; a company's staff on a company job, can_bill): only for a
-- sent invoice the client has not paid or said they paid, at most once a day (counted from when it was sent or the last
-- reminder went out) and five in all, automatic ones included, so a client is never flooded. The client gets the same
-- note as an automatic reminder (emailed by the usual rules: in quiet hours it waits). Returns when it went out.
create or replace function public.remind_invoice(inv uuid) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare r public.invoices;
begin
  if auth.uid() is null then
    raise exception using errcode = 'insufficient_privilege', message = 'permission denied: you cannot bill this job';
  end if;
  -- the invoice first, then its job (invoice_before): the order of every other change of an invoice
  select * into r from public.invoices where id = inv for update;
  if not found or not public.can_bill(r.booking_id) then
    raise exception using errcode = 'insufficient_privilege', message = 'permission denied: you cannot bill this job';
  end if;
  if r.status <> 'sent' or r.client_paid_at is not null or r.issued_at is null then
    raise exception 'not waiting for payment';
  end if;
  if r.reminders >= 5 then raise exception 'too many reminders: write to the client instead'; end if;
  if coalesce(r.reminded_at, r.issued_at) > now() - interval '24 hours' then
    raise exception 'too soon: one reminder a day';
  end if;
  perform set_config('nf.reminding', '1', true);
  update public.invoices set reminders = r.reminders + 1, reminded_at = now() where id = r.id;
  perform set_config('nf.reminding', '', true);
  perform public.notify(r.client_id, format('Reminder: invoice %s from %s ($%s) is waiting for payment.', r.number,
    public.invoice_from_name(r), to_char(r.total, 'FM999G999G990D00')), '/invoice/' || r.id);
  return now();
end;
$$;
revoke execute on function public.remind_invoice(uuid) from public, anon;
grant execute on function public.remind_invoice(uuid) to authenticated;

-- Automatic reminders off or on again, for an invoice waiting for payment, by whoever may bill its job.
create or replace function public.set_invoice_reminders(inv uuid, auto boolean) returns boolean
language plpgsql security definer set search_path = public as $$
declare r public.invoices;
begin
  if auth.uid() is null or auto is null then
    raise exception using errcode = 'insufficient_privilege', message = 'permission denied: you cannot bill this job';
  end if;
  select * into r from public.invoices where id = inv for update;
  if not found or not public.can_bill(r.booking_id) then
    raise exception using errcode = 'insufficient_privilege', message = 'permission denied: you cannot bill this job';
  end if;
  if r.status <> 'sent' then raise exception 'not waiting for payment'; end if;
  update public.invoices set auto_remind = auto where id = r.id and auto_remind is distinct from auto;
  return auto;
end;
$$;
revoke execute on function public.set_invoice_reminders(uuid, boolean) from public, anon;
grant execute on function public.set_invoice_reminders(uuid, boolean) to authenticated;

-- Paid invoices of a pro by the day they were marked paid ("Paid in the last 7 days" on Today).
create index if not exists invoices_pro_paid on public.invoices (pro_id, paid_at desc) where status = 'paid';

-- What the pro's own invoices add up to, counted in the database (Codex Part 7 reviews 2 and 3): a list on a page stops
-- at 1,000 rows, a sum must not. Owed: sent and not paid or voided (the ones the client says they paid included, until
-- the pro marks them paid). Overdue: the owed ones past their due day, by the rule of the pages (overdueDays): Bay Area
-- days, a week after it was sent for one due on arrival, and not the ones the client says they paid. Paid in the last 7
-- and 30 days, by the day the pro marked them paid. A company's invoices are its office's to follow. Read with the pro's
-- own rights (only their invoices are seen).
create or replace function public.my_invoice_totals() returns jsonb
language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'owed', coalesce(sum(total) filter (where status = 'sent'), 0),
    'owed_n', count(*) filter (where status = 'sent'),
    'late', coalesce(sum(total) filter (where status = 'sent' and client_paid_at is null and (issued_at at time zone 'America/Los_Angeles')::date
      + case when coalesce(due_days, 0) > 0 then due_days else 7 end < (now() at time zone 'America/Los_Angeles')::date), 0),
    'late_n', count(*) filter (where status = 'sent' and client_paid_at is null and (issued_at at time zone 'America/Los_Angeles')::date
      + case when coalesce(due_days, 0) > 0 then due_days else 7 end < (now() at time zone 'America/Los_Angeles')::date),
    'paid7', coalesce(sum(total) filter (where status = 'paid' and paid_at >= now() - interval '7 days'), 0),
    'paid7_n', count(*) filter (where status = 'paid' and paid_at >= now() - interval '7 days'),
    'paid30', coalesce(sum(total) filter (where status = 'paid' and paid_at >= now() - interval '30 days'), 0))
  from public.invoices where pro_id = auth.uid() and company_id is null;
$$;
revoke execute on function public.my_invoice_totals() from public, anon;
grant execute on function public.my_invoice_totals() to authenticated;
