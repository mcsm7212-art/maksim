-- 0076: invoices like the best (Part 6, package 2).
-- A sent invoice stays as the client got it (to change it: void it and send a new one) and never goes back to a draft.
-- An invoice keeps the license it was sent under, the agreed price of the job when it was sent (a draft: the agreed
-- price its lines were written for, and it is sent only against the price of the job now), when it is due
-- (on receipt, or 7/15/30 days after it is sent) and when it was voided, and the names it was sent with (the job, who
-- sent it, the technician, whom it was billed to). The client can record "I've paid"; the pro
-- is told and still marks it paid (when the one told leaves the team, or the job goes to another technician, first,
-- the note goes on to whoever can mark it paid). The client is told when an invoice is marked paid or is voided.

alter table public.invoices add column if not exists due_days smallint;
alter table public.invoices add column if not exists voided_at timestamptz;
alter table public.invoices add column if not exists cslb_no text;
alter table public.invoices add column if not exists agreed numeric(10,2);
-- The names a sent invoice was sent with: the job, who sent it, the technician, whom it was billed to, the address and
-- the visit. A quote the client accepts later, a renamed business or a moved visit does not change a sent bill; set by
-- invoice_before when the invoice is sent, never by the writer (Codex Part 6 review 14).
alter table public.invoices add column if not exists sent_as jsonb;
alter table public.invoices add column if not exists client_paid_at timestamptz;
alter table public.invoices add column if not exists client_paid_how text;
alter table public.invoices drop constraint if exists invoices_due_days_check;
alter table public.invoices add constraint invoices_due_days_check check (due_days is null or due_days in (0, 7, 15, 30));
alter table public.invoices drop constraint if exists invoices_client_paid_how_check;
alter table public.invoices add constraint invoices_client_paid_how_check
  check (client_paid_how is null or client_paid_how in ('cash', 'check', 'card', 'zelle', 'venmo', 'transfer', 'other'));
-- One invoice per job: a second one only when the pro chose "Add another invoice for this job" (extra). Two tabs
-- sending at the same moment cannot both pass: invoice_before locks the job's row and invoice_after checks.
alter table public.invoices add column if not exists extra boolean not null default false;
-- Gentle reminders to the client about an unpaid invoice: how many went out and when the last one did (invoice_reminders).
alter table public.invoices add column if not exists reminders smallint not null default 0;
alter table public.invoices add column if not exists reminded_at timestamptz;
-- One save per form: a retry after a lost answer finds the invoice the first one made (a second invoice for the job,
-- "Add another invoice", would otherwise be made twice).
alter table public.invoices add column if not exists submit_key uuid;
create unique index if not exists invoices_submit_key on public.invoices (created_by, submit_key) where submit_key is not null;
-- Each change of an invoice makes a new edit number (set by invoice_before, never by the writer). A save or a send from a
-- page that showed an older version of a draft is refused by the site (two people editing the same draft, or a tab
-- left open while a teammate changed it): nobody sends a bill they did not see.
alter table public.invoices add column if not exists rev integer not null default 0;

-- The client sees an invoice once it was sent to them: a draft the pro voided without sending stays the pro's.
drop policy if exists invoices_client_read on public.invoices;
create policy invoices_client_read on public.invoices for select using (client_id = auth.uid() and status <> 'draft' and issued_at is not null);

-- Whose CSLB license covers a job: the pro's own license, or the license of the company whose job it is (checked by
-- NovaFides). Another company's license never does: not for a pro's own job (a pro without a license who joined a
-- licensed company later does not quote, schedule or bill an old own job under it), and not for a job of the company
-- the pro worked for before (the new company's license does not cover the old company's job). The same rule for
-- quotes, visits and invoices (0078, 0076). A handyman never works licensed jobs. The number a job's quotes and
-- invoices show is the one that covers it: a company job's is the company's (the company is the contractor), else the
-- technician's own; a pro's own job's is the pro's own.
create or replace function public.company_license_no(cid uuid) returns text
language sql stable security definer set search_path = public as $$
  select a.n from (select regexp_replace(coalesce(c.license_no, ''), '\s', '', 'g') as n
                     from public.companies c where c.id = cid and c.status = 'verified') a where a.n ~ '^[0-9]{5,8}$';
$$;
revoke execute on function public.company_license_no(uuid) from public, anon, authenticated;
create or replace function public.pro_own_license_no(p uuid) returns text
language sql stable security definer set search_path = public as $$
  select a.n from (select regexp_replace(coalesce(x.license_no, ''), '\s', '', 'g') as n
                     from public.pros x where x.id = p and x.license_status = 'verified') a where a.n ~ '^[0-9]{5,8}$';
$$;
revoke execute on function public.pro_own_license_no(uuid) from public, anon, authenticated;
create or replace function public.job_license_no(p uuid, b public.bookings) returns text
language sql stable security definer set search_path = public as $$
  select case when b.company_id is not null then coalesce(public.company_license_no(b.company_id), public.pro_own_license_no(p))
              else public.pro_own_license_no(p) end;
$$;
revoke execute on function public.job_license_no(uuid, public.bookings) from public, anon, authenticated;
-- The license a new job of this pro runs under: the job becomes the company's when NovaFides checked the pro's company
-- (booking_before_insert, 0067), so the company's license, else the pro's own (the same pros as pro_works_licensed).
create or replace function public.new_job_license_no(p uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(public.company_license_no((select x.company_id from public.pros x where x.id = p)), public.pro_own_license_no(p));
$$;
revoke execute on function public.new_job_license_no(uuid) from public, anon, authenticated;
create or replace function public.job_licensed(p uuid, b public.bookings) returns boolean
language sql stable security definer set search_path = public as $$
  select p is not null and public.job_license_no(p, b) is not null
     and exists (select 1 from public.pros where id = p and trade <> 'handyman');
$$;
revoke execute on function public.job_licensed(uuid, public.bookings) from public, anon, authenticated;

-- The name an invoice comes from (the company, or the pro) and the job it bills (the accepted quote's title, else the
-- service's name). English, as the notifications are stored; the site translates its own words around them.
-- An invoice that went out comes from the name it was sent with, as its page shows it (sent_as, below): a reminder about
-- it names that sender even after the company or the business changed its name (Codex Part 6 review 16).
create or replace function public.invoice_from_name(inv public.invoices) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    nullif(btrim(inv.sent_as->>'from'), ''),
    case when inv.company_id is not null then (select nullif(btrim(c.name), '') from public.companies c where c.id = inv.company_id) end,
    (select nullif(btrim(p.display_name), '') from public.pros p where p.id = inv.pro_id),
    'your pro');
$$;
revoke execute on function public.invoice_from_name(public.invoices) from public, anon;

create or replace function public.invoice_job_title(bk uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select nullif(btrim(q.title), '') from public.quotes q where q.booking_id = bk and q.status = 'accepted'
      order by q.decided_at desc nulls last, q.created_at desc limit 1),
    (select s.name from public.bookings b join public.services s on s.id = b.service_id where b.id = bk));
$$;
revoke execute on function public.invoice_job_title(uuid) from public, anon;

create or replace function public.invoice_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare b public.bookings; sub numeric := 0; mat numeric := 0; it jsonb; line numeric; chk boolean; issuing boolean;
  works boolean; pr record; biz text;
begin
  -- An invoice stays with its job: moved to another job it would leave the first job's total and skip its check.
  if tg_op = 'UPDATE' and new.booking_id is distinct from old.booking_id then
    raise exception 'an invoice stays with its job';
  end if;
  if tg_op = 'UPDATE' and old.status in ('paid', 'void') and new.status = old.status then
    raise exception 'a paid or void invoice cannot be changed';
  end if;
  -- A void invoice stays void (it cannot come back as sent or paid without the checks below).
  if tg_op = 'UPDATE' and old.status = 'void' and new.status <> 'void' then
    raise exception 'a void invoice cannot be changed';
  end if;
  -- A paid invoice stays paid: sent again, it would ask the client to pay again, past the checks below.
  if tg_op = 'UPDATE' and old.status = 'paid' and new.status <> 'paid' then
    raise exception 'a paid invoice cannot be changed';
  end if;
  -- A sent invoice stays as the client got it: back as a draft it could be changed after the client saw it.
  if tg_op = 'UPDATE' and old.status <> 'draft' and new.status = 'draft' then
    raise exception 'a sent invoice cannot go back to a draft';
  end if;
  if tg_op = 'UPDATE' and old.status = 'sent' and (new.items is distinct from old.items or new.tax_rate is distinct from old.tax_rate
     or new.notes is distinct from old.notes or new.payment_instructions is distinct from old.payment_instructions
     or new.due_days is distinct from old.due_days) then
    raise exception 'a sent invoice cannot be changed: void it and send a new one';
  end if;
  -- The number, the author and the address of its page never change (the client's email and notes link to it: Codex
  -- Part 6 review 24).
  if tg_op = 'UPDATE' and (new.number is distinct from old.number or new.created_by is distinct from old.created_by
                           or new.id is distinct from old.id) then
    raise exception 'an invoice keeps its number, author and link';
  end if;
  -- "I've paid" is the client's own note, written only by client_paid().
  if (tg_op = 'INSERT' and (new.client_paid_at is not null or new.client_paid_how is not null))
     or (tg_op = 'UPDATE' and (new.client_paid_at is distinct from old.client_paid_at or new.client_paid_how is distinct from old.client_paid_how)
         and coalesce(current_setting('nf.client_paid', true), '') <> '1') then
    raise exception 'only the client records their payment';
  end if;
  -- One invoice of a job at a time: two invoices sent at once cannot both pass the $1,000 check below.
  select * into b from public.bookings where id = new.booking_id for update;
  -- The writer may still bill the job as it is now (its row is locked here): a technician taken off the job while their
  -- save or send waited for this lock does not bill the job of the one who has it now (the access rule above read the
  -- job before the change). The client's "I've paid" and the reminders (no one signed in) are the database's own steps.
  if auth.uid() is not null and coalesce(current_setting('nf.client_paid', true), '') <> '1'
     and coalesce(current_setting('nf.reminding', true), '') <> '1'
     and b.pro_id is distinct from auth.uid() and not (b.company_id is not null and public.is_company_staff(b.company_id)) then
    raise exception using errcode = 'insufficient_privilege', message = 'permission denied: you cannot bill this job';
  end if;
  -- The parties come from the job (they cannot be faked). A sent invoice keeps the technician it was sent with, next to
  -- the license it was sent under: a job given to another technician later does not change a sent bill.
  if tg_op = 'UPDATE' and old.status <> 'draft' then
    new.pro_id := old.pro_id; new.company_id := old.company_id; new.client_id := old.client_id;
  else
    new.pro_id := b.pro_id; new.company_id := b.company_id; new.client_id := b.client_id;
  end if;
  if tg_op = 'UPDATE' then new.extra := old.extra; new.submit_key := old.submit_key; end if;
  -- A new edit number for every change (the site sends a draft only as the page showed it).
  if tg_op = 'INSERT' then new.rev := 0; else new.rev := old.rev + 1; end if;
  -- Reminders are counted only by invoice_reminders().
  if tg_op = 'INSERT' then
    new.reminders := 0; new.reminded_at := null;
  elsif coalesce(current_setting('nf.reminding', true), '') <> '1' then
    new.reminders := old.reminders; new.reminded_at := old.reminded_at;
  end if;
  for it in select * from jsonb_array_elements(new.items) loop
    if coalesce(btrim(it->>'description'), '') = '' or (it->>'qty')::numeric <= 0 or (it->>'qty')::numeric > 1000
       or abs((it->>'price')::numeric) > 500000 or coalesce(it->>'kind', '') not in ('labor', 'material', 'fee', 'discount') then
      raise exception 'invalid invoice line';
    end if;
    -- New lines: cents only, so the form, the page and this total always agree; a line (quantity times price) of at most
    -- $500,000, as one line of a quote (0075), so an accepted quote's lines come over as they are (Codex Part 6 review 11).
    if (tg_op = 'INSERT' or new.items is distinct from old.items)
       and ((it->>'qty')::numeric <> round((it->>'qty')::numeric, 2) or (it->>'price')::numeric <> round((it->>'price')::numeric, 2)
            or char_length(it->>'description') > 120 or round(abs((it->>'price')::numeric) * (it->>'qty')::numeric, 2) > 500000) then
      raise exception 'invalid invoice line';
    end if;
    line := round((it->>'qty')::numeric * abs((it->>'price')::numeric), 2) * case when it->>'kind' = 'discount' then -1 else 1 end;
    sub := sub + line;
    if it->>'kind' = 'material' then mat := mat + line; end if;
  end loop;
  new.subtotal := sub;
  new.tax := round(mat * new.tax_rate / 100, 2);
  new.total := sub + new.tax;
  if new.total < 0 then raise exception 'total cannot be negative'; end if;
  -- California: without a CSLB license a pro bills only jobs under $1,000 in total (all invoices of the job
  -- together) with no permit, the same rule as bookings and quotes. Checked when an invoice is written, when its
  -- total changes and when it is sent. A pro of a checked company bills under the company's license.
  if tg_op = 'INSERT' then chk := true;
  else chk := new.total is distinct from old.total or (old.status in ('draft', 'void') and new.status not in ('draft', 'void')); end if;
  -- A job is billed once a technician is on it (the license that counts is the technician's, or their company's).
  if chk and new.status <> 'void' and b.pro_id is null then
    raise exception 'assign a technician before billing';
  end if;
  -- The license of the side that bills: a company job, the company's (or the technician's own); a pro's own job, the
  -- pro's own license only (job_licensed above).
  works := public.job_licensed(b.pro_id, b);
  if chk and new.status <> 'void' and b.pro_id is not null and not works
     and (public.booking_job_needs_license(b.pro_id, b, new.id)
          or new.total + coalesce((select sum(i.total) from public.invoices i
                                   where i.booking_id = new.booking_id and i.id <> new.id and i.status <> 'void'), 0) >= 1000) then
    raise exception 'license needed: an invoice of $1,000 or more for one job needs a CSLB license';
  end if;
  -- When it was sent, paid and voided: set here, never by the writer.
  issuing := new.status in ('sent', 'paid') and (tg_op = 'INSERT' or old.status = 'draft');
  if tg_op = 'INSERT' then
    new.issued_at := case when issuing then now() end;
    new.paid_at := case when new.status = 'paid' then now() end;
    new.voided_at := case when new.status = 'void' then now() end;
  else
    new.issued_at := case when issuing then now() else old.issued_at end;
    new.paid_at := case when new.status = 'paid' and old.status <> 'paid' then now() else old.paid_at end;
    new.voided_at := case when new.status = 'void' and old.status <> 'void' then now() else old.voided_at end;
  end if;
  -- An invoice goes out only against the agreed price its sender saw: the site sends the price its page showed, and a
  -- draft sent without one carries the price it was saved with. A quote the client accepted meanwhile changed the
  -- price (the lines were written for the old one), so the sender looks again first: a stale tab cannot send it.
  if issuing and new.agreed is distinct from (case when b.quote_id is not null then b.price_estimate end) then
    raise exception 'agreed price changed: the job''s agreed price is now %, check the lines and send again',
      coalesce(to_char(case when b.quote_id is not null then b.price_estimate end, 'FM999G999G990D00'), 'none');
  end if;
  -- What the client got keeps the license it was sent under (a license that lapses later does not change a sent bill),
  -- and the agreed price of the job when it was sent. A draft keeps the agreed price its lines were written for, as the
  -- writer's page showed it: a draft saved from a page opened before a quote changed the price keeps the old price, so
  -- the draft and its form still say that the price changed, and it is sent only once the sender names the new price
  -- (Codex Part 6 review 9). A draft written without one (the page showed no agreed price) keeps none, so a price
  -- agreed after it was written is checked against its lines too.
  if issuing then
    new.agreed := case when b.quote_id is not null then b.price_estimate end;
  elsif new.status = 'draft' then
    null;
  elsif tg_op = 'UPDATE' then
    new.agreed := old.agreed;
  else
    new.agreed := null;
  end if;
  if issuing then
    -- the license that covers the job (the one the job's quotes show): a company job's company, else the pro's own;
    -- none for a handyman's job, as on the handyman's quotes (Codex Part 6 review 27)
    new.cslb_no := case when public.job_licensed(new.pro_id, b) then public.job_license_no(new.pro_id, b) end;
  elsif tg_op = 'UPDATE' and new.status <> 'draft' then
    new.cslb_no := old.cslb_no;
  else
    new.cslb_no := null;
  end if;
  -- The names it was sent with, as its page shows them (Codex Part 6 review 14): the job (its accepted quote, else the
  -- service), who sent it (the company it was made for; a one-person business's own name, one that says "licensed"
  -- only with a checked license on the bill; else the pro), the technician, whom it was billed to, the address and the
  -- visit. A draft shows them as they are now.
  if issuing then
    select p.display_name, p.business_name, p.company_id into pr from public.pros p where p.id = new.pro_id;
    biz := case when new.company_id is null and pr.company_id is null and nullif(btrim(pr.business_name), '') is not null
                 and (new.cslb_no is not null or not public.license_claim(pr.business_name)) then btrim(pr.business_name) end;
    new.sent_as := jsonb_build_object(
      'job', public.invoice_job_title(new.booking_id),
      'from', coalesce(case when new.company_id is not null then (select nullif(btrim(c.name), '') from public.companies c where c.id = new.company_id) end,
                       biz, nullif(btrim(pr.display_name), ''), 'NovaFides pro'),
      'biz', biz,
      'tech', nullif(btrim(pr.display_name), ''),
      'bill', (select nullif(btrim(c.full_name), '') from public.profiles c where c.id = new.client_id),
      'address', nullif(btrim(b.address), ''),
      'visit', b.starts_at);
  elsif tg_op = 'UPDATE' and new.status <> 'draft' then
    new.sent_as := old.sent_as;
  else
    new.sent_as := null;
  end if;
  return new;
end;
$$;

-- The client is told when an invoice comes, when it is marked paid and when a sent one is cancelled.
create or replace function public.invoice_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare amt text := to_char(new.total, 'FM999G999G990D00'); job text;
begin
  -- One invoice per job unless the pro chose another one (a void invoice does not count). Checked after the row passed
  -- the access rules, and after invoice_before locked the job: a second tab sending at the same moment waits there
  -- and then sees the first invoice here.
  if tg_op = 'INSERT' and not coalesce(new.extra, false) and new.status <> 'void'
     and exists (select 1 from public.invoices i where i.booking_id = new.booking_id and i.id <> new.id and i.status <> 'void') then
    raise exception 'this job already has an invoice';
  end if;
  if new.status = 'sent' and (tg_op = 'INSERT' or old.status = 'draft') then
    job := public.invoice_job_title(new.booking_id);
    perform public.notify(new.client_id,
      case when job is null then format('New invoice %s from %s: $%s.', new.number, public.invoice_from_name(new), amt)
           else format('New invoice %s from %s: $%s — %s.', new.number, public.invoice_from_name(new), amt, job) end,
      '/invoice/' || new.id);
  elsif new.status = 'paid' and (tg_op = 'INSERT' or old.status <> 'paid') then
    perform public.notify(new.client_id, format('Invoice %s ($%s) is marked paid.', new.number, amt), '/invoice/' || new.id);
  elsif tg_op = 'UPDATE' and new.status = 'void' and old.status = 'sent' then
    perform public.notify(new.client_id, format('Invoice %s ($%s) was cancelled: no payment is due.', new.number, amt), '/invoice/' || new.id);
  end if;
  return new;
end;
$$;

-- "I've paid": the client records that they paid a sent invoice (and how). No money moves; the pro is told and still
-- marks it paid. Asking twice changes nothing.
create or replace function public.client_paid(inv uuid, how text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v public.invoices; me uuid := auth.uid(); who text; txt text; b public.bookings; r uuid; staff boolean; co uuid;
begin
  if me is null then raise exception 'sign in first'; end if;
  how := nullif(btrim(how), '');
  if how is not null and how not in ('cash', 'check', 'card', 'zelle', 'venmo', 'transfer', 'other') then
    raise exception 'invalid payment method';
  end if;
  select * into v from public.invoices where id = inv for update;
  if not found or v.client_id is distinct from me then raise exception 'invoice not found'; end if;
  if v.status <> 'sent' then raise exception 'this invoice is not waiting for payment'; end if;
  if v.client_paid_at is not null then return; end if;
  -- The author's team row is read with a share lock, before the invoice is changed (that locks the job's row, and a
  -- removal takes the team row before the job's rows: never each holding what the other needs). A removal at this very
  -- moment waits for this step and then passes the note on (member_left_paid_notes below), or this step waits for the
  -- removal and then tells everyone who can mark the invoice paid.
  select company_id into co from public.bookings where id = v.booking_id;
  perform 1 from public.company_members m where co is not null and m.company_id = co
     and m.profile_id = v.created_by and m.role in ('owner', 'manager') for share;
  staff := found;
  perform set_config('nf.client_paid', '1', true);
  update public.invoices set client_paid_at = now(), client_paid_how = how where id = inv;
  perform set_config('nf.client_paid', '', true);
  who := public.public_name(me);
  txt := format('%s says they paid invoice %s ($%s)%s. Check and mark it paid.', who, v.number,
           to_char(v.total, 'FM999G999G990D00'),
           case how when 'cash' then ' in cash' when 'check' then ' by check' when 'card' then ' by card'
                    when 'zelle' then ' by Zelle' when 'venmo' then ' by Venmo' when 'transfer' then ' by bank transfer' else '' end);
  -- Told: whoever wrote the invoice, while they can still mark it paid (the job's pro, or an owner or manager of the
  -- job's company); one who left the team is not, and then everyone who can mark it paid now is. The job as it is now
  -- (its row is locked since the invoice changed: a technician who left is no longer on an open job).
  select * into b from public.bookings where id = v.booking_id;
  if v.created_by = b.pro_id or staff then
    perform public.notify(v.created_by, txt, '/invoice/' || inv);
  else
    for r in select distinct x.id from (select b.pro_id as id
                                         union select m.profile_id from public.company_members m
                                          where b.company_id is not null and m.company_id = b.company_id and m.role in ('owner', 'manager')) x
              where x.id is not null loop
      perform public.notify(r, txt, '/invoice/' || inv);
    end loop;
  end if;
end;
$$;
revoke execute on function public.client_paid(uuid, text) from public, anon;
grant execute on function public.client_paid(uuid, text) to authenticated, service_role;

-- Someone leaves a company's team before acting on the client's "I've paid": the note goes to whoever can mark that
-- invoice paid now (the job's technician, the company's owner and managers), unless they have it already.
create or replace function public.member_left_paid_notes() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record; x uuid;
begin
  for r in select distinct on (n.link) n.link, n.body, b.pro_id, b.company_id
             from public.notifications n
             join public.invoices i on n.link = '/invoice/' || i.id::text
             join public.bookings b on b.id = i.booking_id
            where n.user_id = old.profile_id and n.body like '% says they paid invoice %'
              and b.company_id = old.company_id and i.status = 'sent' and i.client_paid_at is not null
            order by n.link, n.created_at desc loop
    for x in select distinct y.id from (select r.pro_id as id
                                         union select m.profile_id from public.company_members m
                                          where m.company_id = r.company_id and m.role in ('owner', 'manager')) y
              where y.id is not null and y.id <> old.profile_id
                and not exists (select 1 from public.notifications n2 where n2.user_id = y.id and n2.link = r.link and n2.body = r.body) loop
      perform public.notify(x, r.body, r.link);
    end loop;
  end loop;
  return old;
end;
$$;
revoke execute on function public.member_left_paid_notes() from public, anon, authenticated;
drop trigger if exists company_members_paid_notes on public.company_members;
create trigger company_members_paid_notes after delete on public.company_members
  for each row execute function public.member_left_paid_notes();

-- The job goes to another technician (or back to the office) before anyone acted on the client's "I've paid": the
-- note the technician taken off the job had goes on to whoever can mark the invoice paid now (the new technician, the
-- company's owner and managers), unless they have it already. A technician who is also an owner or a manager of the
-- company can still mark it paid and keeps it alone.
create or replace function public.job_pro_paid_notes() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record; x uuid;
begin
  if old.pro_id is null
     or (new.company_id is not null and exists (select 1 from public.company_members m where m.company_id = new.company_id
                                                  and m.profile_id = old.pro_id and m.role in ('owner', 'manager'))) then
    return null;
  end if;
  for r in select distinct on (n.link) n.link, n.body
             from public.notifications n
             join public.invoices i on n.link = '/invoice/' || i.id::text
            where i.booking_id = new.id and i.status = 'sent' and i.client_paid_at is not null
              and n.user_id = old.pro_id and n.body like '% says they paid invoice %'
            order by n.link, n.created_at desc loop
    for x in select distinct y.id from (select new.pro_id as id
                                         union select m.profile_id from public.company_members m
                                          where new.company_id is not null and m.company_id = new.company_id and m.role in ('owner', 'manager')) y
              where y.id is not null and y.id <> old.pro_id
                and not exists (select 1 from public.notifications n2 where n2.user_id = y.id and n2.link = r.link and n2.body = r.body) loop
      perform public.notify(x, r.body, r.link);
    end loop;
  end loop;
  return null;
end;
$$;
revoke execute on function public.job_pro_paid_notes() from public, anon, authenticated;
drop trigger if exists bookings_paid_notes on public.bookings;
create trigger bookings_paid_notes after update of pro_id on public.bookings
  for each row when (old.pro_id is distinct from new.pro_id) execute function public.job_pro_paid_notes();

-- Gentle reminders about an unpaid invoice (rule I-6): on its due date (an invoice due when it arrives: a week after it
-- was sent) and once more a week later. Never more than two, and none once the invoice is paid or voided or the client
-- said they paid. The note is emailed by the usual rules (in quiet hours it waits). Run by deal_upkeep() (0078).
create or replace function public.invoice_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare r public.invoices; n int := 0;
begin
  for r in select * from public.invoices i
            where i.status = 'sent' and i.client_paid_at is null and i.issued_at is not null and i.reminders < 2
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

-- Invoices sent before this change keep no license, agreed price, day voided or names: what they were when it happened
-- is not known, and today's would be shown as if they were (Codex Part 6 reviews 13, 14). Their page then prints no
-- license and no "agreed price when sent", and the names as they are now (there were no invoices on the live site when
-- this was written).
