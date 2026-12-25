'use server';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { CITIES } from '@/lib/areas';
import { miles, placeOf } from '@/lib/geo';
import { getLang } from '@/lib/i18n';
import { makeT } from '@/lib/i18n-core';
import { getLoc } from '@/lib/loc';
import { ownPhotoUrl } from '@/lib/photos';
import { estimateBody } from '@/lib/request-frame';
import { sendRequest, WHY_SAY, type WhyNot } from '@/lib/requests';
import { OTHER_NOW, otherNow, SIGNED_OUT } from '@/lib/signed-out';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { saveFirstName } from '@/lib/first-name';
import { ASK_LETTERS } from './limits';

export type AskState = { error?: string; demo?: boolean; /** something odd about the place, said once before the request goes */ place?: string } | undefined;

/** What is odd about the place typed in the form, in the client's language: it is outside the area the site works in, the ZIP
 *  is one we do not know, or the ZIP and the city are far apart. Said while the form is filled in; nothing is refused for it. */
export async function placeSay(city: string, zip: string): Promise<string | null> {
  const c = String(city ?? '').trim().slice(0, 60), z = String(zip ?? '').trim().slice(0, 5); const tr = makeT(await getLang());
  const at = z.length === 5 ? placeOf(z) : null, town = c ? placeOf(c) : null;
  for (const x of [z.length === 5 ? z : '', c]) { const l = x ? await getLoc(x) : null; if (l?.far) return tr('NovaFides works only in the Bay Area for now, from San Francisco to San Jose. {city} is outside it, so these pros may not travel there.', { city: l.city! }); }
  if (z.length === 5 && !at) return c ? tr('We do not know the ZIP {zip}. Check it, or leave only the city.', { zip: z }) : tr('ZIP {zip} is not in our city list yet, so the area needs confirming: pick the city by hand.', { zip: z });
  if (at && town && miles(at, town) > 12) return tr('ZIP {zip} is in {town}, not in {city}. Check the place before you send.', { zip: z, town: at.name, city: c });
  return null;
}

// "Compare offers": the same request to each pro the client chose by name (max 3), each in its own chat. Never broadcast.
export async function askEstimate(_p: AskState, f: FormData): Promise<AskState> {
  const text = String(f.get('text') ?? '').replace(/\r\n?/g, '\n').trim(); // a form sends its line ends as two signs
  // The same city list as the city picker shows (a known place name counts too, as on the booking form).
  const rawCity = String(f.get('city') ?? '').trim(), rawZip = String(f.get('zip') ?? '').trim();
  const city = CITIES.some((c) => c.name === rawCity) || placeOf(rawCity)?.name === rawCity ? rawCity : '';
  const zip = /^\d{5}$/.test(rawZip) ? rawZip : '';
  // the same pro sent twice counts once (in the count the pros see and in who got it)
  const pros = [...new Set(f.getAll('pro').map(String))].slice(0, 3);
  if (text.length < 10) return { error: 'Describe the job in a few words.' };
  if (text.length > ASK_LETTERS) return { error: 'Please make the text shorter: up to 3,500 letters.' };
  if (rawZip && !zip) return { error: 'A ZIP code has 5 digits.' };
  if (!city && !zip) return { error: 'Choose your city or enter a ZIP code.' };
  if (!pros.length) return { error: 'Choose 1 to 3 pros.' };
  // Nothing is refused for its place, but nobody sends it without having seen the note about it (the form carries the note it showed).
  const odd = await placeSay(city, zip); if (odd && String(f.get('place_said') ?? '') !== odd) return { place: odd };
  if (!isLive()) return { demo: true };
  const me = await getMe(); if (!me) return { error: SIGNED_OUT }; // no jump to the sign-in: what was typed stays
  if (otherNow(f, me.id)) return { error: OTHER_NOW };
  const sb = await supabaseServer();
  const nameErr = await saveFirstName(sb, me, f); if (nameErr) return { error: nameErr };
  const photos = f.getAll('photo_url').map(String).filter((u) => ownPhotoUrl(u, me.id)).slice(0, 6);
  const { data: ids } = await sb.from('pros').select('id, slug').in('slug', pros).eq('is_demo', false);
  // Each pro sees how many pros the client chose for the same request: nobody bids blind (said as chosen, not as
  // received: one of them may be gone by now and not get it).
  const body = estimateBody({ area: [city, zip].filter(Boolean).join(' '), words: text, chosen: pros.length });
  const to: string[] = [], paused: string[] = [], not: string[] = []; let same = 0; let why: WhyNot | undefined;
  for (const slug of pros) {
    const id = ids?.find((p) => p.slug === slug)?.id as string | undefined;
    const r = id ? await sendRequest(sb, me.id, id, body, photos) : { why: 'gone' as const };
    if (r.why) { not.push(slug); why ??= r.why; continue; }
    to.push(slug); if (r.same) same++;
    // paused since the page was opened: the request waits in the chat, and the client hears that the answer may take long
    if ((await sb.rpc('pro_accepting', { p_id: id })).data === false) paused.push(slug);
  }
  if (!to.length) return { error: WHY_SAY[why ?? 'error'] }; // nobody got it: why, for the first of them
  // The list of chats says to whom it went, who may answer later and who did not get it (names are read there).
  redirect(`/messages?${new URLSearchParams({ sent: 'ask', to: to.join(','), ...(paused.length ? { paused: paused.join(',') } : {}), ...(not.length ? { not: not.join(',') } : {}), ...(why === 'busy' ? { why } : {}), ...(same === to.length ? { same: '1' } : {}) })}`);
}
