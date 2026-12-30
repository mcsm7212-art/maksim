'use server';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { getT } from '@/lib/i18n';
import { namesMatch } from '@/lib/names';
import { supabaseServer } from '@/lib/supabase/server';
import { isLive } from '@/lib/supabase/config';
import { ownPhotoUrl } from '@/lib/photos';
import { CITIES } from '@/lib/areas';
import { miles, nameAt } from '@/lib/geo';
import { SITE_PERSON_ERROR } from '@/lib/claim-errors';
import { badText, cleanWordsError } from '@/lib/clean-words';
import { cleanName, NO_NAME } from '@/lib/first-name';
import { typedPrice } from '@/lib/money';
import { failed, firstAt, firstPress, LOST_PRESS, pressedAgain, refused, silent, WENT_FIRST } from '@/lib/lost';
import { notYours, swapError } from '@/lib/orders';
import { SIGNED_OUT } from '@/lib/signed-out';

const s = (f: FormData, k: string) => String(f.get(k) ?? '');
type S = { error?: string; ok?: string } | undefined;
/** What the pro sees next to the button when a save did not go through (the database said no, or the line dropped). */
const AGAIN = 'Could not save. Check the connection and try again.';
async function need() { const me = await getMe(); if (!me) redirect('/login?next=/account'); return { me, sb: await supabaseServer() }; }

/** The client's answer to another technician the office proposes, on the account page and on the order page (the note about it opens the
 *  order). A client whose sign-in ran out comes back to the same page after signing in. */
export async function answerSwap(_p: S, f: FormData): Promise<S> {
  const back = /^\/orders\/[0-9a-f-]{36}$/i.test(s(f, 'back')) ? s(f, 'back') : '/account';
  if (!(await getMe())) redirect(`/login?next=${encodeURIComponent(back)}`);
  const sb = await supabaseServer();
  // The technician the page showed goes along: the database refuses the answer if the office proposed someone else since.
  const { error } = await sb.rpc('answer_swap', { b_id: s(f, 'id'), accept: s(f, 'accept') === '1', shown_pro: s(f, 'shown') || null });
  if (error && !refused(error.code)) return { error: LOST_PRESS };
  // Nobody is proposed any more: pressed once more because no answer came, or answered on another page. What counts is who is on the visit now:
  // the one this answer asked for, or it says who.
  const yes = s(f, 'accept') === '1', stays = s(f, 'stays'), gone = error?.message.includes('no proposal') ? await sb.from('bookings').select('pro_id, pro_name').eq('id', s(f, 'id')).maybeSingle() : null;
  if (gone?.error) return { error: LOST_PRESS };
  revalidatePath('/account'); if (back !== '/account') revalidatePath(back);
  if (gone?.data) {
    const now = gone.data as { pro_id: string | null; pro_name: string | null };
    if (now.pro_id && now.pro_id === (yes ? s(f, 'shown') : stays)) return undefined;
    if (now.pro_id !== stays) return { error: now.pro_id ? (await getT())('Nothing was changed: your technician on this visit now is {name}.', { name: now.pro_name ?? '' }) : 'Nothing was changed: the office is choosing a technician for this visit.' };
  }
  // The client sees why the technician did not change (the database checks the license again, and the new
  // technician's other visits: one person cannot be at two visits at once).
  return error ? { error: swapError(error.message) } : undefined;
}
export async function setOnline(_p: S, f: FormData): Promise<S> {
  const { sb } = await need();
  const hours = Number(s(f, 'hours')) || 0;
  const { error } = hours > 0 ? await sb.rpc('set_online', { hours, area: s(f, 'area').slice(0, 60) || null })
    : await sb.rpc('set_online_spot', { hours: 0 }); // going offline also clears the place
  if (error) return { error: failed(error, AGAIN) };
  revalidatePath('/account'); revalidatePath('/online');
  return { ok: 'ok' };
}
/** Nearest city of the "Online now" map (within 15 miles), else the town name. */
function cityNear(lat: number, lng: number): string | null {
  const best = CITIES.map((c) => ({ c, d: miles({ lat, lng }, { lat: c.lat, lng: c.lon }) })).sort((a, b) => a.d - b.d)[0];
  return best && best.d <= 15 ? best.c.name : nameAt(lat, lng);
}
/** Go online with a place and a radius. The place is rounded (about 3 km) in the browser and again in the database. */
export async function goOnline(o: { hours: number; lat: number; lng: number; radius: number; live: boolean; city: string | null }): Promise<{ error?: string }> {
  const { sb } = await need();
  const lat = Number(o.lat), lng = Number(o.lng); if (!Number.isFinite(lat) || !Number.isFinite(lng)) return { error: 'Pick your city from the list.' };
  const area = o.city && CITIES.some((c) => c.name === o.city) ? o.city : cityNear(lat, lng);
  const { error } = await sb.rpc('set_online_spot', { hours: Math.min(12, Math.max(1, Math.round(Number(o.hours) || 4))), lat, lng, radius: Math.round(Number(o.radius) || 10), live: Boolean(o.live), area });
  if (error) return { error: /out of range/.test(error.message) ? 'This place is outside the area NovaFides covers. Pick your city from the list.' : failed(error, AGAIN, false) };
  revalidatePath('/account'); revalidatePath('/online'); revalidatePath('/');
  return {};
}
export async function moveOnline(lat: number, lng: number) {
  const { sb } = await need();
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
  await sb.rpc('move_online_spot', { lat, lng, area: cityNear(lat, lng) });
}
export async function setUrgent(_p: S, f: FormData): Promise<S> {
  const { sb } = await need();
  const take = s(f, 'take') === '1';
  // The extra fee as written: a number of dollars from 0 to 500. Anything else is said back, never changed silently
  // (a "-50" used to become 50, and 600 became 500).
  const fee = take ? typedPrice(s(f, 'fee')) : null;
  if (Number.isNaN(fee)) return { error: 'Write the extra fee as a number of dollars, for example 75.' };
  if ((fee ?? 0) > 500) return { error: 'The extra fee for an urgent call can be up to $500.' };
  const { error } = await sb.rpc('set_urgent', { take, fee });
  if (error) return { error: failed(error, AGAIN) };
  revalidatePath('/account/work'); revalidatePath('/account'); revalidatePath('/'); revalidatePath('/online');
  return { ok: 'ok' };
}
export async function markRead(): Promise<S> {
  const { sb } = await need();
  // through the database's function, which waits its turn with a manager's removal (0080; Codex Part 6 reviews 21, 22)
  const { error } = await sb.rpc('mark_notes_read');
  if (error) return { error: failed(error, AGAIN, false) };
  revalidatePath('/account'); revalidatePath('/account/notifications');
  return { ok: 'ok' };
}
export async function addPhotos(_p: S, f: FormData): Promise<S> {
  const { me, sb } = await need();
  const { ownPhotoUrl } = await import('@/lib/photos');
  const sent = [...new Set(f.getAll('work_url').map(String).filter((u) => ownPhotoUrl(u, me.id)))].slice(0, 24);
  // A photo already saved is not saved again (a second send of the same form: a double tap, a retry after a lost answer).
  const { data: have, error: silent } = sent.length ? await sb.from('pro_photos').select('url').eq('pro_id', me.id).in('url', sent) : { data: [], error: null };
  if (silent) return { error: 'Could not save the photos. Check the connection and try again.' };
  const urls = sent.filter((u) => !(have ?? []).some((h: { url: string }) => h.url === u));
  const booking = s(f, 'booking') || null;
  const kind = ['before', 'after'].includes(s(f, 'kind')) ? s(f, 'kind') : 'portfolio';
  const { serviceById } = await import('@/lib/catalog');
  const service = kind === 'portfolio' && serviceById(s(f, 'service')) ? s(f, 'service') : null;
  if (!sent.length) return { error: 'Choose a photo first.' };
  if (urls.length) {
    const { error } = await sb.from('pro_photos').insert(urls.map((url) => ({ pro_id: me.id, url, kind, booking_id: kind === 'portfolio' ? null : booking, ...(service ? { service_id: service } : {}) })));
    if (error) return { error: /photo limit: 40/.test(error.message) ? 'One job holds up to 40 photos, and with these there would be more. So they were not saved.' : /photo limit/.test(error.message) ? 'A page holds up to 200 work photos. Delete some old ones first.' : (booking && notYours(error)) || failed(error, 'Could not save the photos. Check the connection and try again.') };
  }
  revalidatePath('/account'); if (booking) revalidatePath(`/orders/${booking}`);
  return { ok: 'ok' };
}
/** The pro adds job details to one of their work photos: what was done, the price, where, when, and so on. */
export async function savePhotoDetails(_: unknown, f: FormData): Promise<{ ok?: string; error?: string }> {
  const { me, sb } = await need();
  if (!me.pro) return { error: 'Only pros can do this.' };
  const { badText, ENGLISH_ONLY, nonLatin, notEnglish } = await import('@/lib/clean-words');
  const { DURATIONS, WARRANTIES } = await import('@/lib/photo-info');
  const { serviceById } = await import('@/lib/catalog');
  const txt = (k: string, max: number) => s(f, k).replace(/\s+\n/g, '\n').trim().slice(0, max) || null;
  const title = txt('title', 80), city = txt('city', 40), materials = txt('materials', 120), caption = txt('caption', 600);
  const words = [title, city, materials, caption].filter(Boolean).join(' ');
  if (badText(words)) return { error: 'Please remove rude or offensive words. Clients see this text.' };
  if ([title, materials, caption].some((x) => notEnglish(x)) || nonLatin(city)) return { error: ENGLISH_ONLY };
  const price = typedPrice(s(f, 'price')); // 0 is no price: "$0" under a photo would promise free work
  if (Number.isNaN(price) || (price ?? 0) > 1000000) return { error: 'Write the price as a number of dollars, for example 2400.' };
  const month = s(f, 'done_month');
  if (month && !/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) return { error: 'Pick the month from the list.' };
  if (month && month > new Date().toISOString().slice(0, 7)) return { error: 'The month cannot be in the future.' };
  const duration = DURATIONS[s(f, 'duration')] ? s(f, 'duration') : null;
  const warranty = WARRANTIES[s(f, 'warranty')] ? s(f, 'warranty') : null;
  const svc = serviceById(s(f, 'service'));
  const { error } = await sb.from('pro_photos').update({
    title, price, city, done_month: month || null, duration, warranty, permit: f.get('permit') === '1' ? true : null, materials, caption,
    ...(svc ? { service_id: svc.id } : s(f, 'service') === '' ? { service_id: null } : {}),
  }).eq('id', s(f, 'id')).eq('pro_id', me.id);
  if (error) return { error: cleanWordsError(error.message) ?? failed(error, AGAIN) };
  revalidatePath('/account'); revalidatePath(`/pro/${me.pro.slug}`); revalidatePath(`/${me.pro.slug}`);
  return { ok: 'Saved. Clients see this under the photo.' };
}
/** A work photo got its small and screen-size copies in the pro's browser (lib/upload addCopies): point the photo at
 *  the new file, the same upload under its new name. Only the pro's own files, and only if nobody changed it meanwhile. */
export async function switchToCopies(id: string, from: string, to: string) {
  const { sb, me } = await need();
  const a = from.match(/\/([a-z]+)(?:-hd)?-(\d{12,14}-[a-z0-9]+)\.jpg$/), b = to.match(/\/([a-z]+)-hdm-(\d{12,14}-[a-z0-9]+)-\d{2,5}x\d{2,5}\.jpg$/);
  const dir = (u: string) => u.slice(0, u.lastIndexOf('/'));
  if (!me.pro || !ownPhotoUrl(from, me.id) || !ownPhotoUrl(to, me.id) || !a || !b || a[1] !== b[1] || a[2] !== b[2] || dir(from) !== dir(to)) return { error: 'Not this photo.' };
  const there = await fetch(to, { method: 'HEAD', cache: 'no-store' }).then((r) => r.ok, () => false);
  if (!there) return { error: 'The new file is not there yet.' };
  const { data, error } = await sb.from('pro_photos').update({ url: to }).eq('id', id).eq('pro_id', me.id).eq('url', from).is('booking_id', null).select('id'); // (a photo of a job keeps its file, 0109)
  if (error) return { error: AGAIN };
  if (!data?.length) return { error: 'Not this photo.' };
  revalidatePath('/account'); revalidatePath(`/pro/${me.pro.slug}`); revalidatePath(`/${me.pro.slug}`); revalidatePath('/');
  return { ok: true };
}
/** Deletes one photo of the pro (sent by DeleteLater after its few seconds for "Undo"): of their page, or of a job of theirs. A photo of a job goes by a way of its own, which looks at that very
 *  moment (0109), whatever the page said when it was drawn: one that the client agreed to show stays, and so does each while a problem of the job is open (`stays`: it is no use to press again). `gone`: it is not there any more, deleted
 *  in another tab or on another device. */
export async function deletePhotoNow(id: string): Promise<{ error?: string; stays?: boolean; gone?: boolean }> {
  const { me, sb } = await need(), again = 'Could not delete the photo. Try again.';
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { error: 'Not this photo.', gone: true };
  const { data, error } = await sb.from('pro_photos').delete().eq('id', id).eq('pro_id', me.id).select('id');
  if (error) return { error: failed(error, again, false) };
  if (!data?.length) {
    const { data: gone, error: no } = await sb.rpc('delete_job_photo', { p_id: id });
    if (no) return no.message.startsWith('photo stays: the client') ? { error: 'The client has agreed to show this photo, so it stays with the job. “Take them off my page” hides it from your page.', stays: true }
      : no.message.startsWith('photo stays') ? { error: 'A problem of this job is open, so its photos stay until the NovaFides team has answered.', stays: true } : { error: failed(no, again, false) };
    if (!gone) return { error: 'Not this photo.', gone: true };
  }
  revalidatePath('/account'); if (me.pro) { revalidatePath(`/pro/${me.pro.slug}`); revalidatePath(`/${me.pro.slug}`); }
  return {};
}

/** Pro records a part installed on a job (builds NovaFides' parts database). */
export async function addJobPart(_p: S, f: FormData): Promise<S> {
  const me = await getMe(); if (!me) return { error: SIGNED_OUT }; const sb = await supabaseServer(), booking = s(f, 'booking');
  const NOT_SAVED = 'Could not save the part. Check the connection and try again.';
  const part = (g: FormData) => { const line = (k: string, max: number) => s(g, k).trim().slice(0, max), u = s(g, 'part_photo'); return { brand: line('brand', 40) || null, part_no: line('part_no', 40) || null, name: line('name', 120), photo_url: u && ownPhotoUrl(u, me.id) ? u : null }; };
  type Part = ReturnType<typeof part>; const now = part(f), was = firstPress(f), same = (a: Part, b: Part) => (['brand', 'part_no', 'name', 'photo_url'] as const).every((k) => a[k] === b[k]);
  if (now.name.length < 2) return { error: 'Write what part it is, for example: shower cartridge.' };
  // The first press may have done its work: a part with this very photo stands there (a double tap, a retry), or, pressed once more because no
  // answer came, one as it was sent then: newer than all that stood there when the form of that press was drawn (`seen`), so an equal part entered before counts by itself.
  const photo = (x: Part) => Boolean(now.photo_url) && x.photo_url === now.photo_url, again = pressedAgain(f);
  const { data, error: unread } = again || now.photo_url ? await sb.from('job_parts').select('id, brand, part_no, name, photo_url, created_at').eq('pro_id', me.id).eq('booking_id', booking).order('created_at', { ascending: false }).limit(200) : { data: [], error: null };
  if (unread) return { error: NOT_SAVED };
  const seen = Number(s(was ?? f, 'seen')) || 0, near = (data ?? []).filter((x) => photo(x) || (again && Number(x.id) > seen && Date.parse(x.created_at) >= firstAt(f)));
  const done = near.some((x) => same(x, now)), first = !done && near.some((x) => photo(x) || (was && same(x, part(was))));
  const sent = (was && s(was, 'submit_key')) || s(f, 'submit_key'), key = /^[0-9a-f-]{36}$/i.test(sent) ? sent : null;
  const put = async (k: string | null) => (await sb.from('job_parts').insert({ booking_id: booking, pro_id: me.id, ...now, ...(k ? { submit_key: k } : {}) })).error;
  let error = done || first ? null : await put(key), went = first;
  if (error?.code === '23505') {
    // This very press came twice (a double tap; the first one was still on its way when the parts were read above): its part stands there. With other words it is another
    // part, from a page that was not drawn anew after the one before: it gets no key.
    const { data: made, error: silent } = await sb.from('job_parts').select('brand, part_no, name, photo_url').eq('pro_id', me.id).eq('submit_key', key).maybeSingle();
    if (silent) return { error: failed(silent, NOT_SAVED) };
    if (made && same(made as Part, now)) error = null; else if (made && again) { error = null; went = true; } else error = await put(null);
  }
  if (error) return { error: notYours(error) ?? failed(error, NOT_SAVED) };
  revalidatePath(`/orders/${booking}`);
  return went ? { error: WENT_FIRST } : { ok: 'ok' };
}
export async function deleteJobPart(_p: S, f: FormData): Promise<S> {
  const { sb } = await need();
  const { error } = await sb.from('job_parts').delete().eq('id', Number(f.get('id')));
  if (error) return { error: failed(error, 'Could not delete the part. Try again.', false) };
  if (s(f, 'booking')) revalidatePath(`/orders/${s(f, 'booking')}`);
  return { ok: 'ok' };
}

// A pro sends or corrects their CSLB license number: it waits for the NovaFides check (see the admin page).
type LicenseState = { error?: string; errorVars?: Record<string, string>; /** it is the number itself that is refused */ wrong?: boolean; ok?: boolean } | undefined;
export async function sendLicense(_p: LicenseState, f: FormData): Promise<LicenseState> {
  const me = await getMe(); if (!me) return { error: SIGNED_OUT }; const sb = await supabaseServer(); if (!me.pro) return { error: 'Only pros can add a license.' };
  const n = String(f.get('license') ?? '').replace(/\D/g, '');
  if (!/^\d{5,8}$/.test(n)) return { error: 'A CSLB license number has 5 to 8 digits.', wrong: true };
  // An independent pro may only use a license in their own name.
  const { data: pro, error: silent } = await sb.from('pros').select('display_name, trade, company_id').eq('id', me.id).single();
  if (silent) return { error: 'Could not send. Try again.' };
  if (pro && !pro.company_id) {
    const { data: chk, error: none } = await sb.rpc('cslb_check', { num: n, trd: pro.trade }); if (none) return { error: 'Could not send. Try again.' };
    const c = chk as { result?: string; name?: string; name2?: string } | null;
    if (c?.result && !['not_found', 'no_list'].includes(c.result) && !namesMatch(pro.display_name, c.name, c.name2))
      return { error: 'This license is in the name of {lic}, not {name}. An independent pro can only add their own license. If the license belongs to your company, register the company instead; otherwise remove the number.', errorVars: { lic: [c.name, c.name2].filter(Boolean).join(' / '), name: pro.display_name }, wrong: true };
  }
  const { error } = await sb.rpc('submit_license', { n });
  if (error) return { error: failed(error, 'Could not send. Try again.') };
  revalidatePath('/account'); revalidatePath('/account/profile');
  return { ok: true };
}

/** "Your name and phone": a mistyped name is corrected here (the first one came with the first request, lib/first-name).
 *  The phone is a client's; a pro sets the one for calls in "My work and prices" and does not send it from here. */
export async function saveMyName(_p: S, f: FormData): Promise<S> {
  const me = await getMe(); if (!me) return { error: SIGNED_OUT };
  const name = cleanName(f.get('my_name')); if (!name) return { error: NO_NAME };
  if (badText(name)) return { error: 'Please write your name without rude words.' };
  const phone = f.has('phone') ? s(f, 'phone').replace(/[^\d+() .-]/g, '').trim().slice(0, 30) : undefined;
  if (phone !== undefined && s(f, 'phone').trim() && !(/^(\D*\d){10,15}\D*$/.test(phone))) return { error: 'Write the phone with its area code, or leave it empty.' };
  const { error } = await (await supabaseServer()).from('profiles').update({ full_name: name, ...(phone !== undefined ? { phone: phone || null } : {}) }).eq('id', me.id);
  if (error) return { error: /site name/.test(error.message) ? SITE_PERSON_ERROR : failed(error, AGAIN) };
  revalidatePath('/account'); revalidatePath('/account/settings');
  return { ok: 'Saved.' };
}

/** Email notifications on or off (the person's own choice). */
export async function setEmailNotify(_p: S, f: FormData): Promise<S> {
  const { sb } = await need();
  const { error } = await sb.rpc('set_email_prefs', { notify: s(f, 'on') === '1' });
  if (error) return { error: failed(error, AGAIN, false) };
  revalidatePath('/account'); revalidatePath('/account/contact');
  return { ok: 'ok' };
}

/** "Hide amounts" / "Show amounts" on the pro's money pages: kept on this device for a year (cookie nf_hide_money). */
export async function setMoneyView(_p: S, f: FormData): Promise<S> {
  const c = await cookies();
  if (s(f, 'hide') === '1') c.set('nf_hide_money', '1', { path: '/', maxAge: 31536000, sameSite: 'lax' });
  else c.delete('nf_hide_money');
  revalidatePath('/account'); revalidatePath('/account/invoices'); revalidatePath('/account/settings'); return undefined;
}
