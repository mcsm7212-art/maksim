import Link from 'next/link';
import { getLang, getT } from '@/lib/i18n';
import { JOB_NAME_COLS, jobName } from '@/lib/job-name';
import { read } from '@/lib/read';
import { supabaseServer } from '@/lib/supabase/server';
import { slotLabel } from '@/lib/time';
import { lengthWords } from '@/lib/visit-length';

/* eslint-disable @typescript-eslint/no-explicit-any */
/** What "Save" in the office's assign form did, at the top of the page: the card it was pressed on moves to another place of the
 *  list, to a technician's column or to another day. Nothing for a visit that is not the company's. `kept`: only the length of
 *  the visit was changed. */
export default async function Saved({ id, company, kept }: { id?: string; company: string; kept?: boolean }) {
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  const tr = await getT(); const lang = await getLang();
  const b = read(await (await supabaseServer()).from('bookings').select(`id, starts_at, hours, ${JOB_NAME_COLS}, pro:pros!bookings_pro_id_fkey(display_name), proposed:pros!bookings_swap_proposed_pro_fkey(display_name)`)
    .eq('id', id).eq('company_id', company).maybeSingle()) as any;
  if (!b) return null;
  return (
    <p className="okmsg sm" role="status" style={{ margin: '0 0 12px' }}>✓ {kept ? tr('Saved: the calendar keeps {time} for this visit.', { time: lengthWords(b.hours, lang) }) : b.proposed ? tr('Sent: the client decides about {name}.', { name: b.proposed.display_name }) : tr('Saved.')}{' '}
      <Link href={`/orders/${b.id}`}>{jobName(b, lang, tr('Estimate visit'))}</Link>{b.pro ? ` · ${b.pro.display_name}` : ''} · {b.starts_at ? slotLabel(b.starts_at, tr).join(' · ') : tr('the client picks the time')}{!kept && b.hours ? ` · ${lengthWords(b.hours, lang)}` : ''}</p>
  );
}
