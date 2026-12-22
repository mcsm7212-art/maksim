-- Part 7, package 4: money owed to the pro. The pro sees and steers the reminders about an unpaid invoice: one sent now
-- ("Remind now") and the automatic ones switched off (a payment plan agreed, a client who is a friend) or on again.

-- The automatic reminders of an invoice: on unless its sender switched them off.
alter table public.invoices add column if not exists auto_remind boolean not null default true;

-- Gentle reminders about an unpaid invoice (rule I-6, 0076): on its due date (an invoice due when it arrives: a week
-- after it was sent) and once more a week later. Never more than two, and none once the invoice is paid or voided, the
-- client said they paid, or its sender switched them off. Run by deal_upkeep() (0078) every 15 minutes.
create or replace function public.invoice_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare r public.invoices; n int := 0;
begin
  for r in select * from public.invoices i
            where i.status = 'sent' and i.client_paid_at is null and i.issued_at is not null and i.reminders < 2 and i.auto_remind
              and now() >= case when i.reminders = 0
                                then i.issued_at + make_interval(days => case when coalesce(i.due_days, 0) > 0 then i.due_days else 7 end)
                                else coalesce(i.reminded_at, i.issued_at) + interval '7 days' end
            -- in the order of their jobs: each update locks the job's row (invoice_before), and a technician's removal locks
            -- the jobs it gives back in that same order, so the two never each hold a job the other one needs
            order by i.booking_id, i.id limit 200 for update skip locked loop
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
