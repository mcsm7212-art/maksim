'use server';
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { OTHER_NOW, otherNow, SIGNED_OUT } from '@/lib/signed-out';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { addressArea, NO_TOWN, withState } from '@/lib/address-area';
import { getMe } from '@/lib/auth';
import { CITIES } from '@/lib/areas';
import { placeOf } from '@/lib/geo';
import { licenseNeeded, marketMid, roundPrice, serviceById } from '@/lib/catalog';
import { saveFirstName } from '@/lib/first-name';
import { ownPhotoUrl } from '@/lib/photos';
import { officeBookable } from '@/lib/office';
import { estimateBody } from '@/lib/request-frame';
import { requestToPro } from '@/lib/requests';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { blockedSay } from '@/lib/things';

export type BookState = { error?: string; demo?: boolean } | undefined;
const KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** What the fields of the form say, as the request keeps it. */
function filled(get: (k: string) => string) {
  // The job: one of the site's list, one of the pro's own ("own:" and its name), or one the client describes.
  const other = get('svc') === '__other', ownName = get('svc').startsWith('own:') ? get('svc').slice(4) : '', svcId = other || ownName ? '' : get('svc');
  // answers to the quick questions: only the ready-made English lines, never free text
  const qa = get('qa').split('\n').map((l) => l.trim()).filter((l) => /^[\w ?,.'"–:&()\/-]{3,160}$/.test(l)).slice(0, 4).join('\n');
  // the client's own notes cannot carry the phone mark: only the phone field adds the last line "📞 …", which the
  // "No connection" page turns into a Call button (lib/today-offline.ts)
  return { other, ownName, svcId, address: withState(get('address').slice(0, 200)), words: [get('notes').replace(/\r\n?/g, '\n').replace(/📞/gu, '').slice(0, 2000), qa].filter(Boolean).join('\n'),
    phone: get('phone').slice(0, 30).replace(/[^\d+() .-]/g, '').trim(), t: get('t'), day: get('day') };
}
type Made = { id: string; /** `waits`: for its first answer; `off`: called off; `past`: it has gone on, or it is older than a day */ state: 'waits' | 'off' | 'past'; /** it holds what the form says now */ same: boolean };
/** The visit a form has already asked for, by the form's key: the answer to its send was lost. */
async function madeBy(sb: SupabaseClient, uid: string, key: string, f: ReturnType<typeof filled>): Promise<Made | null> {
  const { data: b } = await sb.from('bookings').select('id, status, created_at, starts_at, day_pref, service_id, own_job, notes').eq('client_id', uid).eq('submit_key', key).maybeSingle(); if (!b) return null;
  const { data: at } = await sb.from('booking_address').select('address, phone').eq('booking_id', b.id).maybeSingle(); // the full address and the phone are kept apart until the visit is confirmed (0102)
  const flat = (x: unknown) => String(x ?? '').replace(/\s+/g, ' ').trim(), digits = (x: unknown) => String(x ?? '').replace(/\D/g, '');
  const same = (f.t ? Date.parse(b.starts_at ?? '') === Date.parse(f.t) : (b.day_pref ?? '') === f.day) && (b.service_id ?? '') === f.svcId && (b.own_job ?? '') === f.ownName
    && flat(b.notes) === flat(f.words) && flat(at?.address) === flat(f.address) && digits(at?.phone) === (digits(f.phone).length >= 10 ? digits(f.phone) : '');
  return { id: b.id, same, state: b.status === 'cancelled' ? 'off' : ['requested', 'assigning'].includes(b.status) && Date.now() - Date.parse(b.created_at) < 864e5 ? 'waits' : 'past' };
}

/** The same for a page that was loaded again: `f`, what its draft says. */
export async function orderOf(key: string, f: Record<string, string>): Promise<Made | null> {
  const me = KEY.test(key) ? await getMe() : null; if (!me) return null;
  return madeBy(await supabaseServer(), me.id, String(key), filled((k) => String(f?.[k] ?? '').trim()));
}

export async function createBooking(_prev: BookState, form: FormData): Promise<BookState> {
  const get = (k: string) => String(form.get(k) ?? '').trim();
  const say = filled(get), { other, ownName, svcId, address, t, day: dayPref } = say; const proSlug = get('pro'), companySlug = get('company');
  const estimate = (Boolean(get('estimate')) || other) && Boolean(proSlug);
  // The phone goes with a visit only: it stays hidden until the visit is confirmed (0102). An estimate request is a chat,
  // where nothing can be hidden later, so its form does not ask for one.
  const phone = estimate ? '' : say.phone, notes = [say.words, phone.replace(/\D/g, '').length >= 10 ? `📞 ${phone}` : ''].filter(Boolean).join('\n');
  // A town the page offered (from the client's search, found by the same place list) counts like one of the short list.
  const city = CITIES.some((c) => c.name === get('city')) || (get('city') && placeOf(get('city'))?.name === get('city')) ? get('city') : '', zip = /^\d{5}$/.test(get('zip')) ? get('zip') : '';
  if (!proSlug && !companySlug) return { error: 'Choose a pro or a company.' };
  if (estimate && !city && !zip) return { error: 'Choose your city or enter a ZIP code.' };
  if (other && get('notes').length < 10) return { error: 'Describe the job in a few words: what needs to be done and where.' };
  // A request says what the job is: a job from the list, or a few of the client's own words (a pro got "a visit" and had to
  // ask in the chat what for).
  if (!svcId && !ownName && get('notes').length < 5) return { error: 'Describe the job in a few words or choose a service.' };
  if (!estimate && address.length < 5) return { error: 'Please enter the job address.' };
  if (phone && phone.replace(/\D/g, '').length < 10) return { error: 'Write the phone with its area code, or leave it empty.' };
  if (proSlug && !estimate && !t) return { error: 'Please pick a time.' };
  if (!proSlug && !['today', 'tomorrow', 'week'].includes(dayPref)) return { error: 'Choose a day.' };
  if (!isLive()) return { demo: true };

  const me = await getMe();
  if (!me) return { error: SIGNED_OUT }; // no jump to the sign-in: what was typed stays on the page
  if (otherNow(form, me.id)) return { error: OTHER_NOW };
  // A client who signed in with only an email gives a name with the first request (the pro sees it).
  const nameErr = await saveFirstName(await supabaseServer(), me, form); if (nameErr) return { error: nameErr };
  const sb = await supabaseServer();
  if (!estimate && !(await addressArea(sb, address))) return { error: NO_TOWN };
  const svc = svcId ? serviceById(svcId) : undefined;
  const photos = form.getAll('photo_url').map(String).filter((u) => ownPhotoUrl(u, me.id)).slice(0, 6);
  // One send per form: a second tap, or a retry after a lost answer, finds the booking the first one made (whatever the
  // retry ran into: by then the time is the first booking's own, or too close).
  // The page then says whether that one holds what the form says now; one that was called off does not stand in the way.
  const key = KEY.test(get('key')) ? get('key') : null;
  const save = async (row: Record<string, unknown>) => {
    const put = (k: string | null) => sb.from('bookings').insert({ client_id: me.id, service_id: svc?.id ?? null, address, notes: notes || null, photos, ...row, ...(k ? { submit_key: k } : {}) }).select('id').single();
    const r = await put(key); const first = r.error && key ? await madeBy(sb, me.id, key, say) : null;
    if (first && first.state !== 'off') redirect(`/orders/${first.id}?sent=${first.same ? '1' : 'was'}`);
    return first ? put(randomUUID()) : r;
  };
  const [refKind, refId] = get('ref').split(':');
  const ref = /^[0-9a-f-]{36}$/.test(refId ?? '') ? { post: refKind === 'post' ? refId : null, photo: refKind === 'photo' ? refId : null } : undefined;

  if (proSlug) {
    const { data: pro } = await sb.from('pros').select('id, trade, min_job').eq('slug', proSlug).maybeSingle();
    if (!pro) return { error: 'This pro is not available.' };
    // One of the pro's own jobs, as it stands in the list now (the database reads its price the same way, 0105).
    const own = ownName ? (await sb.from('pro_custom_services').select('name, price').eq('pro_id', pro.id).eq('needs_approval', false).eq('name', ownName).order('id').limit(1).maybeSingle()).data : null;
    if (ownName && !own) { revalidatePath('/book'); return { error: 'That job is not in the pro’s list any more. Choose another one, or describe the job.' }; }
    // "Ask for a job like this": the pro's own photo or post of this job, if the client started from one (for an
    // estimate too). Only while it is the same job: a client who started from a faucet photo and then chose a toilet
    // repair is not asking for the job in that photo any more.
    const refRow = ref?.photo ? (await sb.from('pro_photos').select('id, service_id, price, permit').eq('id', ref.photo).eq('pro_id', pro.id).maybeSingle()).data : null;
    // A photo of a job the pro turned off no longer counts (the page does not offer it; the database drops it too).
    const refOff = refRow?.service_id ? Boolean((await sb.from('pro_services').select('service_id').eq('pro_id', pro.id).eq('service_id', refRow.service_id).eq('active', false).maybeSingle()).data) : false;
    // A job that is not in the list is not the job of a photo that names a job from the list (a photo without a job stays).
    const refPhoto = refRow && !refOff && (other || own ? !refRow.service_id : !svc || refRow.service_id === svc.id) ? refRow : null;
    const refPost = ref?.post ? (await sb.from('posts').select('id').eq('id', ref.post).eq('pro_id', pro.id).maybeSingle()).data : null;
    const refOk = refPhoto || refPost ? { post: refPost?.id ?? null, photo: refPhoto?.id ?? null } : undefined;
    if (estimate) {
      // An estimate is a conversation first: the pro answers or sends a quote in the chat.
      const conv = await requestToPro(sb, me.id, pro.id, estimateBody({ svc: svc ?? (own ? { name: own.name } : null), other, area: [city, zip].filter(Boolean).join(' '), words: notes }), photos, refOk);
      if (!conv) return { error: 'This pro does not take messages right now.' };
      redirect(`/messages/${conv}?sent=estimate`);
    }
    let price: number | null = own?.price != null ? Number(own.price) : null;
    if (svc && refPhoto?.service_id === svc.id && refPhoto.price != null) price = Number(refPhoto.price); // the price the pro showed for that job
    else if (svc) {
      const { data: ps } = await sb.from('pro_services').select('price').eq('pro_id', pro.id).eq('service_id', svc.id).eq('active', true).maybeSingle();
      price = ps?.price != null ? Number(ps.price) : roundPrice(marketMid(svc)); // the pro's own price exactly, as the page shows it
    }
    // California: without a CSLB license only jobs under $1,000 with no permit (the same rule as search and the booking page).
    // A license NovaFides checked: the pro's own, or the company's once the company is checked (same function as the database rule).
    const licensed = Boolean((await sb.rpc('pro_works_licensed', { p: pro.id })).data);
    // The pro's smallest job counts: a $250 job with a $1,200 minimum is a $1,200 job.
    // Without a job picked, the smallest job alone decides: a pro whose smallest job is $1,000 or more takes no job under it.
    const least = svc ? Math.max(price ?? marketMid(svc), Number(pro.min_job ?? 0)) : Math.max(price ?? 0, Number(pro.min_job ?? 0));
    if (!licensed && (svc ? licenseNeeded(svc, least) || (refPhoto?.service_id === svc.id && refPhoto.permit) : least >= 1000))
      return { error: 'This job needs a CSLB contractor license ($1,000 or more, or a permit). This pro has no license, so it cannot be booked with them.' };
    const { data, error } = await save({ own_job: own?.name ?? null, pro_id: pro.id, chosen_by: 'client', status: 'requested', starts_at: t || null, price_estimate: svc ? least : null, ...(refPhoto ? { ref_photo_id: refPhoto.id } : {}) });
    // the calendar of the page is read again, so a time somebody took meanwhile is no longer offered
    if (error) { revalidatePath('/book'); return { error: nice(error.message) }; }
    if (refOk) await sb.from('work_requests').insert({ client_id: me.id, pro_id: pro.id, post_id: refOk.post, photo_id: refOk.photo });
    redirect(`/orders/${data.id}?sent=1`);
  }
  const { data: co } = await sb.from('companies').select('id').eq('slug', companySlug).maybeSingle();
  if (!co) return { error: 'This company is not available.' };
  if (!(await officeBookable(sb, co.id))) return { error: 'Nobody of this company can take a visit now. Write to its office instead.' };
  const { data, error } = await save({ company_id: co.id, chosen_by: 'office', status: 'assigning', day_pref: dayPref, price_estimate: svc ? roundPrice(marketMid(svc)) : null });
  if (error) return { error: nice(error.message) };
  redirect(`/orders/${data.id}?sent=1`);
}

const nice = (m: string) => blockedSay(m) ?? (m.includes('bookings_no_double') || m.includes('bookings_no_overlap') || m.includes('time was just taken') ? 'That time was just taken. Please pick another.'
  : m.includes('pick a time in the future') ? 'That time is too soon or has passed. Please pick another time.'
  : m.includes('pick a time from the calendar') ? 'Please pick one of the times shown in the calendar.'
  : m.includes('own booking') ? 'You cannot book yourself or your own company.'
  : m.includes('service off') ? 'This pro does not offer this job right now. Choose another job from the list, or ask for an estimate.'
  : m.includes('enter the job address') ? 'Please enter the job address.'
  : m.includes('license needed') ? 'This job needs a CSLB contractor license ($1,000 or more, or a permit). This pro has no license, so it cannot be booked with them.'
  : m.includes('pro not accepting') ? 'This pro is not taking new jobs right now.'
  : m.includes('demo profile') ? 'This is an example profile. It shows how NovaFides works; requests cannot be sent to it.' : 'Something went wrong. Please try again.');
