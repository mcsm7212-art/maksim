'use server';
import { OTHER_NOW, otherNow, SIGNED_OUT } from '@/lib/signed-out';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { addressArea, NO_TOWN } from '@/lib/address-area';
import { getMe } from '@/lib/auth';
import { CITIES } from '@/lib/areas';
import { madePage } from '@/lib/book-later';
import { costsRead, dearer, type Rise } from '@/lib/book-costs';
import { filled, FORM_KEY, madeBy } from '@/lib/book-made';
import { placeOf } from '@/lib/geo';
import { licenseNeeded, marketMid, priceUnit, roundPrice, serviceById } from '@/lib/catalog';
import { saveFirstName } from '@/lib/first-name';
import { ownPhotoUrl } from '@/lib/photos';
import { officeBookable } from '@/lib/office';
import { estimateBody } from '@/lib/request-frame';
import { read } from '@/lib/read';
import { atLeast } from '@/lib/pro-price';
import { sendRequest, WHY_SAY } from '@/lib/requests';
import { LOST, refused } from '@/lib/lost';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { blockedSay } from '@/lib/things';
import { pacificParts } from '@/lib/time';
import { USUAL_LENGTH, visitEndMs } from '@/lib/visit-length';

export type BookState = { error?: string; demo?: boolean; /** the request this form has sent before: it was declined or cancelled since, so nothing went out now */ off?: string;
  /** nothing was sent: this costs more than the form said when it was opened */ dearer?: Rise[]; /** nothing was sent: the client's own open request for the same job */ twice?: string;
  /** nothing was sent: the pro works for this company now ('': for none any more), and the form had said something else: its office reads the request too */ office?: string; /** nothing was sent: the client's own visit at that time */ yours?: string;
  /** nothing was sent: the job chosen in the form is not in the pro's list any more, so the client chooses again */ gone?: true } | undefined;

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
  // The page then says what the form says now and that one does not hold (lib/book-later). One that was called off since does not stand in the way of a new
  // request, but the client decides on that one: the form says so and takes a new key (nothing goes out a second time by itself).
  const key = FORM_KEY.test(get('key')) ? get('key') : null;
  /** `team`: the checked company the pro takes jobs for, as it was compared with the form just now ('' for none). The database looks again while it writes
   *  (booking_before_insert, 0109): one that the pro has joined or left in that very moment is said, and nothing is sent. */
  const save = async (row: Record<string, unknown>, team?: string): Promise<{ id: string; no?: undefined } | { id?: undefined; no: NonNullable<BookState> }> => {
    const put = sb.from('bookings').insert({ client_id: me.id, service_id: svc?.id ?? null, address, notes: notes || null, photos, ...row, ...(key ? { submit_key: key } : {}) }).select('id').single();
    const { data, error } = await (team === undefined ? put : put.setHeader('x-nf-office', team || 'none'));
    if (data) return { id: data.id };
    const first = await made(); if (first) return { no: first };
    if (first === undefined || !refused(error.code)) return { no: { error: LOST } };
    // "That time was just taken" by the client's own visit (another tab, or a send whose answer never came): that one is named.
    const there = row.pro_id && t && TAKEN.test(error.message) ? await mineThen(String(row.pro_id)) : null; if (there) return { no: { yours: there } };
    const now = /^office changed: (.*)$/.exec(error.message); if (now) { revalidatePath('/book'); return { no: { office: now[1] } }; }
    return { no: { error: nice(error.message, Boolean(row.company_id)), ...(error.message.includes('service off') ? { gone: true as const } : {}) } };
  };
  /** The client's own visit with this pro that stands over the chosen hour. */
  const mineThen = async (pro: string): Promise<string | null> => {
    if (!t) return null; const at = Date.parse(t);
    const { data: own } = await sb.from('bookings').select('id, starts_at, hours').eq('client_id', me.id).eq('pro_id', pro).in('status', ['requested', 'confirmed', 'on_the_way', 'in_progress']).not('starts_at', 'is', null);
    return (own ?? []).find((b) => Date.parse(b.starts_at) < at + USUAL_LENGTH * 36e5 && visitEndMs(b.starts_at, b.hours) > at)?.id ?? null;
  };
  /** The request an earlier press of this very form has made: its page opens; `off` when it was called off; null: there is none; undefined: the
   *  database did not say. */
  const made = async (): Promise<{ off: string } | null | undefined> => {
    const first = key ? await madeBy(sb, me.id, key, say, photos) : null;
    if (first?.state === 'off') return { off: first.id };
    if (first) redirect(madePage(first));
    return first;
  };
  /** What has changed since the form was opened, said only when no earlier press of this form went through (its order opens then); the page takes
   *  the new list and prices. */
  const instead = async (then: NonNullable<BookState>): Promise<NonNullable<BookState>> => {
    const first = await made(); if (first) return first; if (first === undefined) return { error: LOST };
    revalidatePath('/book'); return then;
  };
  /** An open request of this client for the same job, to the same pro or company, sent by another form: another tab, or a page whose
   *  answer never came. It is named once (the form then sends `more`), so nobody waits for two visits without knowing it. */
  const twice = async (who: 'pro_id' | 'company_id', id: string): Promise<string | null> => {
    // (`read`: when the database does not say, nothing goes out: the form says that no answer came)
    const data = read(await sb.from('bookings').select('id, service_id, own_job, notes, submit_key').eq('client_id', me.id).eq(who, id).in('status', ['assigning', 'needs_time', 'requested', 'confirmed']).order('created_at', { ascending: false }).limit(50));
    const words = (x: unknown) => String(x ?? '').replace(/📞[^\n]*/gu, '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (!data || data.some((b) => key && b.submit_key === key)) return null; // (this form's own request: found by its key when it is saved)
    const first = data.find((b) => (svcId || ownName ? (b.service_id ?? '') === svcId && (b.own_job ?? '') === ownName : !b.service_id && !b.own_job && words(b.notes) === words(say.words)));
    return first && get('more') !== first.id ? first.id : null;
  };
  const [refKind, refId] = get('ref').split(':');
  const ref = /^[0-9a-f-]{36}$/.test(refId ?? '') ? { post: refKind === 'post' ? refId : null, photo: refKind === 'photo' ? refId : null } : undefined;

  if (proSlug) {
    // (`read`: a database that does not answer is not "there is none"; the form says that no answer came, lib/careful)
    const pro = read(await sb.from('pros').select('id, trade, min_job, trip_fee, urgent_ok, urgent_fee, online_until, company:companies(id, name, status)').eq('slug', proSlug).maybeSingle());
    if (!pro) return instead({ error: 'This pro is not available.' });
    // One of the pro's own jobs, as it stands in the list now (the database reads its price the same way, 0105).
    const own = ownName ? read(await sb.from('pro_custom_services').select('name, price').eq('pro_id', pro.id).eq('needs_approval', false).eq('name', ownName).order('id').limit(1).maybeSingle()) : null;
    if (ownName && !own) return instead({ error: 'That job is not in the pro’s list any more. Choose another one, or describe the job.', gone: true });
    // "Ask for a job like this": the pro's own photo or post of this job, if the client started from one (for an
    // estimate too). Only while it is the same job: a client who started from a faucet photo and then chose a toilet
    // repair is not asking for the job in that photo any more.
    const refRow = ref?.photo ? read(await sb.from('pro_photos').select('id, service_id, price, permit').eq('id', ref.photo).eq('pro_id', pro.id).maybeSingle()) : null;
    // A photo of a job the pro turned off no longer counts (the page does not offer it; the database drops it too).
    const refOff = refRow?.service_id ? Boolean(read(await sb.from('pro_services').select('service_id').eq('pro_id', pro.id).eq('service_id', refRow.service_id).eq('active', false).maybeSingle())) : false;
    // A job that is not in the list is not the job of a photo that names a job from the list (a photo without a job stays).
    const refPhoto = refRow && !refOff && (other || own ? !refRow.service_id : !svc || refRow.service_id === svc.id) ? refRow : null;
    const refPost = ref?.post ? read(await sb.from('posts').select('id').eq('id', ref.post).eq('pro_id', pro.id).maybeSingle()) : null;
    const refOk = refPhoto || refPost ? { post: refPost?.id ?? null, photo: refPhoto?.id ?? null } : undefined;
    if (estimate) {
      // An estimate is a conversation first: the pro answers or sends a quote in the chat.
      const r = await sendRequest(sb, me.id, pro.id, estimateBody({ svc: svc ?? (own ? { name: own.name } : null), other, area: [city, zip].filter(Boolean).join(' '), words: notes }), photos, refOk);
      if (r.why) return { error: WHY_SAY[r.why] };
      redirect(`/messages/${r.conv}?sent=estimate${r.same ? '&same=1' : ''}`);
    }
    const min = { minJob: Number(pro.min_job ?? 0) };
    let price: number | null = own?.price != null ? Number(own.price) : null, named = atLeast(min, price, null), per = ''; // `named`: the pro's own price as the form shows it, null when they set none; `per`: what it is for
    if (svc && refPhoto?.service_id === svc.id && refPhoto.price != null) { price = Number(refPhoto.price); named = atLeast(min, price, null); } // the price the pro showed for that job
    else if (svc) {
      const ps = read(await sb.from('pro_services').select('price, active').eq('pro_id', pro.id).eq('service_id', svc.id).maybeSingle());
      // Turned off while the form stood open (the database refuses it too): that is what is said, not another price for it.
      if (ps && !ps.active) return instead({ error: nice('service off'), gone: true });
      price = ps?.price != null ? Number(ps.price) : roundPrice(marketMid(svc)); // the pro's own price exactly, as the page shows it
      named = atLeast(min, ps?.price != null ? price : null, svc.id); per = priceUnit(svc) ?? '';
    }
    // California: without a CSLB license only jobs under $1,000 with no permit (the same rule as search and the booking page).
    // A license NovaFides checked: the pro's own, or the company's once the company is checked (same function as the database rule).
    const licensed = Boolean(read(await sb.rpc('pro_works_licensed', { p: pro.id })));
    // The pro's smallest job counts: a $250 job with a $1,200 minimum is a $1,200 job.
    // Without a job picked, the smallest job alone decides: a pro whose smallest job is $1,000 or more takes no job under it.
    const least = svc ? Math.max(price ?? marketMid(svc), Number(pro.min_job ?? 0)) : Math.max(price ?? 0, Number(pro.min_job ?? 0));
    if (!licensed && (svc ? licenseNeeded(svc, least) || (refPhoto?.service_id === svc.id && refPhoto.permit) : least >= 1000))
      return { error: 'This job needs a CSLB contractor license ($1,000 or more, or a permit). This pro has no license, so it cannot be booked with them.' };
    // The pro joined a company, or left theirs, while the form stood open: its office reads the visits of its people (booking_before_insert), and the
    // client had not been told so. The company the form named goes along (`office`; an older page has none, then nothing is compared).
    const firm = (pro as unknown as { company: { id: string; name: string; status: string } | null }).company, team = firm?.status === 'verified' ? firm : null, moved = form.has('office') && get('office') !== (team?.id ?? '');
    // Dearer now than the form said when it was opened, or asked for already: said first, and the page takes the new numbers. Nothing is sent.
    const day = (x: string | number) => { const p = pacificParts(new Date(x)); return `${p.y}-${p.m}-${p.d}`; }, said = costsRead(get('costs'));
    const rise = said ? dearer(said, { job: get('svc'), t, price: named, per, fee: pro.trip_fee == null ? null : Number(pro.trip_fee), least: Number(pro.min_job ?? 0) || null,
      today: pro.urgent_ok && Number(pro.urgent_fee) > 0 && Date.parse(pro.online_until ?? '') > Date.now() && t && day(t) === day(Date.now()) ? Number(pro.urgent_fee) : null }) : [];
    const again = await twice('pro_id', pro.id), there = again ? await mineThen(pro.id) : null;
    if (there) return instead({ yours: there }); // (at that very hour: "if you want one more visit" would ask for a time that is taken)
    if (moved || rise.length || again) return instead({ ...(moved ? { office: team?.name ?? '' } : {}), ...(rise.length ? { dearer: rise } : {}), ...(again ? { twice: again } : {}) });
    const { id, no } = await save({ own_job: own?.name ?? null, pro_id: pro.id, chosen_by: 'client', status: 'requested', starts_at: t || null, price_estimate: svc ? least : null, ...(refPhoto ? { ref_photo_id: refPhoto.id } : {}) }, team?.id ?? '');
    // the calendar of the page is read again, so a time somebody took meanwhile is no longer offered (not while the database is
    // silent: the page would not come, and the form would go with it)
    if (no) { if (no.error !== LOST) revalidatePath('/book'); return no; }
    if (refOk) await sb.from('work_requests').insert({ client_id: me.id, pro_id: pro.id, post_id: refOk.post, photo_id: refOk.photo });
    redirect(`/orders/${id}?sent=1`);
  }
  const co = read(await sb.from('companies').select('id').eq('slug', companySlug).maybeSingle());
  if (!co) return instead({ error: 'This company is not available.' });
  if (!(await officeBookable(sb, co.id))) return instead({ error: 'Nobody of this company can take a visit now. Write to its office instead.' });
  const again = await twice('company_id', co.id); if (again) return { twice: again };
  const { id, no } = await save({ company_id: co.id, chosen_by: 'office', status: 'assigning', day_pref: dayPref, price_estimate: svc ? roundPrice(marketMid(svc)) : null });
  if (no) return no;
  redirect(`/orders/${id}?sent=1`);
}

/** The database's words for a time somebody has already. */
const TAKEN = /bookings_no_double|bookings_no_overlap|time was just taken/;
const nice = (m: string, company = false) => (company && m.includes('blocked: not available') ? 'This company does not take requests from you right now.' : null) ?? blockedSay(m) ?? (TAKEN.test(m) ? 'That time was just taken. Please pick another.'
  : m.includes('pick a time in the future') ? 'That time is too soon or has passed. Please pick another time.'
  : m.includes('pick a time from the calendar') ? 'Please pick one of the times shown in the calendar.'
  : m.includes('own booking') ? 'You cannot book yourself or your own company.'
  : m.includes('service off') ? 'This pro does not offer this job right now. Choose another job from the list, or ask for an estimate.'
  : m.includes('enter the job address') ? 'Please enter the job address.'
  : m.includes('license needed') ? 'This job needs a CSLB contractor license ($1,000 or more, or a permit). This pro has no license, so it cannot be booked with them.'
  : m.includes('pro not accepting') ? 'This pro is not taking new jobs right now.'
  : m.includes('demo profile') ? 'This is an example profile. It shows how NovaFides works; requests cannot be sent to it.' : 'Something went wrong. Please try again.');
