'use server';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { CITIES } from '@/lib/areas';
import { licenseNeeded, marketMid, roundPrice, serviceById } from '@/lib/catalog';
import { saveFirstName } from '@/lib/first-name';
import { getLang } from '@/lib/i18n';
import { makeT, svcName } from '@/lib/i18n-core';
import { ownPhotoUrl } from '@/lib/photos';
import { requestToPro } from '@/lib/requests';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';

export type BookState = { error?: string; demo?: boolean } | undefined;

export async function createBooking(_prev: BookState, form: FormData): Promise<BookState> {
  const get = (k: string) => String(form.get(k) ?? '').trim();
  const proSlug = get('pro'), companySlug = get('company'), t = get('t'), dayPref = get('day');
  const other = get('svc') === '__other'; const svcId = other ? '' : get('svc');
  const estimate = (Boolean(get('estimate')) || other) && Boolean(proSlug);
  const phone = get('phone').slice(0, 30).replace(/[^\d+() .-]/g, '');
  // answers to the quick questions: only the ready-made English lines, never free text
  const qa = get('qa').split('\n').map((l) => l.trim()).filter((l) => /^[\w ?,.'"–:&()\/-]{3,160}$/.test(l)).slice(0, 4).join('\n');
  const address = get('address').slice(0, 200), notes = [get('notes').slice(0, 2000), qa, phone.replace(/\D/g, '').length >= 10 ? `📞 ${phone}` : ''].filter(Boolean).join('\n');
  const city = CITIES.some((c) => c.name === get('city')) ? get('city') : '', zip = /^\d{5}$/.test(get('zip')) ? get('zip') : '';
  if (!proSlug && !companySlug) return { error: 'Choose a pro or a company.' };
  if (estimate && !city && !zip) return { error: 'Choose your city or enter a ZIP code.' };
  if (other && get('notes').length < 10) return { error: 'Describe the job in a few words: what needs to be done and where.' };
  if (estimate && !svcId && notes.length < 5) return { error: 'Describe the job in a few words or choose a service.' };
  if (!estimate && !address) return { error: 'Please enter the job address.' };
  if (proSlug && !estimate && !t) return { error: 'Please pick a time.' };
  if (!isLive()) return { demo: true };

  const back = `/book?${new URLSearchParams({ ...(proSlug ? { pro: proSlug } : { company: companySlug }), ...(estimate ? { estimate: '1' } : {}), ...(svcId ? { svc: svcId } : {}) })}`;
  const me = await getMe();
  if (!me) redirect(`/login?next=${encodeURIComponent(back)}`);
  // A client who signed in with only an email gives a name with the first request (the pro sees it).
  const nameErr = await saveFirstName(await supabaseServer(), me, form); if (nameErr) return { error: nameErr };
  const sb = await supabaseServer();
  const svc = svcId ? serviceById(svcId) : undefined;
  const photos = form.getAll('photo_url').map(String).filter((u) => ownPhotoUrl(u, me.id)).slice(0, 6);
  const [refKind, refId] = get('ref').split(':');
  const ref = /^[0-9a-f-]{36}$/.test(refId ?? '') ? { post: refKind === 'post' ? refId : null, photo: refKind === 'photo' ? refId : null } : undefined;

  if (proSlug) {
    const { data: pro } = await sb.from('pros').select('id, trade, min_job').eq('slug', proSlug).maybeSingle();
    if (!pro) return { error: 'This pro is not available.' };
    if (estimate) {
      // An estimate is a conversation first: the pro answers or sends a quote in the chat.
      const lang = await getLang(); const tr = makeT(lang);
      const msg = [`📋 ${tr('Estimate request')}${svc ? `: ${svcName(svc, lang)}` : other ? `: ${tr('a job that is not in the list')}` : ''}`, `${tr('Area')}: ${[city, zip].filter(Boolean).join(' ')}`, notes].filter(Boolean).join('\n');
      const conv = await requestToPro(sb, me.id, pro.id, msg, photos, ref);
      if (!conv) return { error: 'This pro does not take messages right now.' };
      redirect(`/messages/${conv}?sent=estimate`);
    }
    // "Ask for a job like this": the pro's own photo of this job, if the client started from one.
    const refPhoto = ref?.photo ? (await sb.from('pro_photos').select('id, service_id, price, permit').eq('id', ref.photo).eq('pro_id', pro.id).maybeSingle()).data : null;
    let price: number | null = null;
    if (svc && refPhoto?.service_id === svc.id && refPhoto.price != null) price = Number(refPhoto.price); // the price the pro showed for that job
    else if (svc) {
      const { data: ps } = await sb.from('pro_services').select('price').eq('pro_id', pro.id).eq('service_id', svc.id).maybeSingle();
      price = roundPrice(Number(ps?.price ?? marketMid(svc)));
    }
    // California: without a CSLB license only jobs under $1,000 with no permit (the same rule as search and the booking page).
    // A license NovaFides checked: the pro's own, or the company's once the company is checked (same function as the database rule).
    const licensed = Boolean((await sb.rpc('pro_works_licensed', { p: pro.id })).data);
    // The pro's smallest job counts: a $250 job with a $1,200 minimum is a $1,200 job.
    // Without a job picked, the smallest job alone decides: a pro whose smallest job is $1,000 or more takes no job under it.
    const least = svc ? Math.max(price ?? marketMid(svc), Number(pro.min_job ?? 0)) : Number(pro.min_job ?? 0);
    if (!licensed && (svc ? licenseNeeded(svc, least) || (refPhoto?.service_id === svc.id && refPhoto.permit) : least >= 1000))
      return { error: 'This job needs a CSLB contractor license ($1,000 or more, or a permit). This pro has no license, so it cannot be booked with them.' };
    const { data, error } = await sb.from('bookings').insert({ client_id: me.id, service_id: svc?.id ?? null, address, notes: notes || null, photos,
      pro_id: pro.id, chosen_by: 'client', status: 'requested', starts_at: t || null, price_estimate: svc ? least : null, ...(refPhoto ? { ref_photo_id: refPhoto.id } : {}) }).select('id').single();
    if (error) return { error: nice(error.message) };
    if (ref) await sb.from('work_requests').insert({ client_id: me.id, pro_id: pro.id, post_id: ref.post, photo_id: ref.photo });
    redirect(`/orders/${data.id}?sent=1`);
  }
  const { data: co } = await sb.from('companies').select('id').eq('slug', companySlug).maybeSingle();
  if (!co) return { error: 'This company is not available.' };
  const { data, error } = await sb.from('bookings').insert({ client_id: me.id, service_id: svc?.id ?? null, address, notes: notes || null, photos,
    company_id: co.id, chosen_by: 'office', status: 'assigning', day_pref: ['today', 'tomorrow', 'week'].includes(dayPref) ? dayPref : 'week',
    price_estimate: svc ? roundPrice(marketMid(svc)) : null }).select('id').single();
  if (error) return { error: nice(error.message) };
  redirect(`/orders/${data.id}?sent=1`);
}

const nice = (m: string) => m.includes('bookings_no_double') ? 'That time was just taken. Please pick another.'
  : m.includes('license needed') ? 'This job needs a CSLB contractor license ($1,000 or more, or a permit). This pro has no license, so it cannot be booked with them.'
  : m.includes('pro not accepting') ? 'This pro is not taking new jobs right now.'
  : m.includes('demo profile') ? 'This is an example profile. It shows how NovaFides works; requests cannot be sent to it.' : 'Something went wrong. Please try again.';
