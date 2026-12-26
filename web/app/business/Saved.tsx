import type { Lang, T } from '@/lib/i18n-base';
import { JOB_NAME_COLS, jobName } from '@/lib/job-name';
import { read } from '@/lib/read';
import { supabaseServer } from '@/lib/supabase/server';
import { pacificToday, slotLabel } from '@/lib/time';
import { lengthWords } from '@/lib/visit-length';
import type { Said } from './CardSaid';

/* eslint-disable @typescript-eslint/no-explicit-any */
/** What a form of the office did with a visit, in the words of its card (CardSaid.tsx). `did` is what the action wrote into the address:
 *  only the length was changed, the technician stays, confirmed; nothing: a technician or a time was set. */
export function savedSay(b: any, did: string | undefined, tr: T, lang: Lang): string {
  const when = b.starts_at ? slotLabel(b.starts_at, tr).join(' · ') : tr('the client picks the time');
  if (did === 'hours') return tr('Saved: the calendar keeps {time} for this visit.', { time: lengthWords(b.hours, lang) });
  if (did === 'stays') return tr('Done: the technician stays on the visit, and the one who asked is told.');
  if (did === 'confirmed' && b.status === 'confirmed' && b.pro) return tr('Confirmed for {name}: {time}. The client gets a notification.', { name: b.pro.display_name, time: when });
  if (b.proposed) return tr('Sent: the client decides about {name}.', { name: b.proposed.display_name });
  return [`${tr('Saved.')}${b.pro ? ` ${b.pro.display_name}` : ''}`, when, b.hours ? lengthWords(b.hours, lang) : ''].filter(Boolean).join(' · ');
}

/** The same for a visit that has no card on this page (it went to another day of the board): its job goes with the words, and the way to
 *  it. Nothing for a visit that is not the company's. */
export async function savedAway(id: string | undefined, did: string | undefined, company: string, tr: T, lang: Lang, board = false): Promise<Said> {
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return {};
  const b = read(await (await supabaseServer()).from('bookings').select(`id, status, starts_at, hours, ${JOB_NAME_COLS}, pro:pros!bookings_pro_id_fkey(display_name), proposed:pros!bookings_swap_proposed_pro_fkey(display_name)`)
    .eq('id', id).eq('company_id', company).maybeSingle()) as any;
  if (!b) return {};
  const text = `${jobName(b, lang, tr('Estimate visit'))} · ${savedSay(b, did, tr, lang)}`;
  return board && b.starts_at ? { text, href: `/business/board?day=${pacificToday(new Date(b.starts_at))}`, link: tr('Open that day') } : { text, href: `/orders/${b.id}`, link: tr('Open the visit') };
}
