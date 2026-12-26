import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { withState } from './address-area';

// One send of the booking form makes one request, under the key of the form (bookings.submit_key). When its answer was lost, the
// request is found by that key: by the next press (app/book/actions.ts) and by the page loaded again (app/api/order-of).
export const FORM_KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** What the fields of the form say, as the request keeps it. */
export function filled(get: (k: string) => string) {
  // The job: one of the site's list, one of the pro's own ("own:" and its name), or one the client describes.
  const other = get('svc') === '__other', ownName = get('svc').startsWith('own:') ? get('svc').slice(4) : '', svcId = other || ownName ? '' : get('svc');
  // answers to the quick questions: only the ready-made English lines, never free text
  const qa = get('qa').split('\n').map((l) => l.trim()).filter((l) => /^[\w ?,.'"–:&()\/-]{3,160}$/.test(l)).slice(0, 4).join('\n');
  // the client's own notes cannot carry the phone mark: only the phone field adds the last line "📞 …", which the
  // "No connection" page turns into a Call button (lib/today-offline.ts)
  return { other, ownName, svcId, address: withState(get('address').slice(0, 200)), words: [get('notes').replace(/\r\n?/g, '\n').replace(/📞/gu, '').slice(0, 2000), qa].filter(Boolean).join('\n'),
    phone: get('phone').slice(0, 30).replace(/[^\d+() .-]/g, '').trim(), t: get('t'), day: get('day') };
}
/** A piece of a request. */
export type Piece = 'time' | 'job' | 'words' | 'address' | 'phone' | 'photos';
export type Made = { id: string; /** `here`: of today, whatever has happened with it since (the pro may confirm within a minute); `off`: called off; `past`: done, or older than a day */ state: 'here' | 'off' | 'past'; /** what the form says now and the request does not hold; empty: they say the same */ not: Piece[] };
/** The visit a form has already asked for, by the form's key: the answer to its send was lost. `photos`: the addresses the form holds
 *  now (null: not known, so they may differ). The answer null: there is none; undefined: the database did not say. */
export async function madeBy(sb: SupabaseClient, uid: string, key: string, f: ReturnType<typeof filled>, photos: string[] | null): Promise<Made | null | undefined> {
  const { data: b, error } = await sb.from('bookings').select('id, status, created_at, starts_at, day_pref, service_id, own_job, notes, photos').eq('client_id', uid).eq('submit_key', key).maybeSingle();
  if (error) return undefined; if (!b) return null;
  const { data: at, error: e2 } = await sb.from('booking_address').select('address, phone').eq('booking_id', b.id).maybeSingle(); if (e2) return undefined; // the full address and the phone are kept apart until the visit is confirmed (0102)
  const shots = (b.photos ?? []) as string[];
  const flat = (x: unknown) => String(x ?? '').replace(/\s+/g, ' ').trim(), digits = (x: unknown) => String(x ?? '').replace(/\D/g, '');
  const same: Record<Piece, boolean> = {
    time: f.t ? Date.parse(b.starts_at ?? '') === Date.parse(f.t) : (b.day_pref ?? '') === f.day, job: (b.service_id ?? '') === f.svcId && (b.own_job ?? '') === f.ownName,
    words: flat(String(b.notes ?? '').replace(/📞[^\n]*/gu, '')) === flat(f.words) /* (the confirmation adds the phone to the notes) */,
    address: flat(at?.address) === flat(f.address), phone: digits(at?.phone) === (digits(f.phone).length >= 10 ? digits(f.phone) : ''),
    photos: photos !== null && photos.length === shots.length && photos.every((u) => shots.includes(u)),
  };
  return { id: b.id, not: (Object.keys(same) as Piece[]).filter((k) => !same[k]), state: b.status === 'cancelled' ? 'off' : b.status !== 'done' && Date.now() - Date.parse(b.created_at) < 864e5 ? 'here' : 'past' };
}
