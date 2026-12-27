'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { formText } from '@/lib/form-words';
import { inviteById, inviteRefusal } from '@/lib/job-invites';
import { LOST, refused } from '@/lib/lost';
import { openTextError } from '@/lib/open-text';
import { SIGNED_OUT } from '@/lib/signed-out';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { atPacific } from '@/lib/time';

type S = { error?: string; ok?: string } | undefined;
const str = (f: FormData, k: string, max = 600) => formText(f.get(k), max);
const uuid = (s: string) => (/^[0-9a-f-]{36}$/.test(s) ? s : null);
const DEMO = 'Demo mode: nothing was saved. Connect the database to accept real sign-ups.';
const CLOSED = 'This invite is closed already, or its time has passed.';
/** Refused in words, or no answer at all: then nobody knows whether it was done (lib/lost). */
const why = (e: { code?: string; message: string }): S => ({ error: refused(e.code) ? inviteRefusal(e.message) : LOST });
/** The invite is drawn anew once the database has answered; without its answer the page stays, with the words on it. */
const redraw = (e: { code?: string } | null, id: string) => { if (!e || refused(e.code)) { revalidatePath(`/friends/job/${id}`); revalidatePath('/friends'); } };

/** The town of an address, as the colleague reads it before the answer: "12 Oak St, San Mateo, CA 94401" → "San Mateo" (from the
 *  database's own rule for the area of an address, 0074; null: the address names no town). */
function townOf(area: unknown): string | null {
  const t = String(area ?? '').split(',')[0].trim();
  return t.length >= 2 && !/\d/.test(t) && !/^(ca|calif\.?|california|usa?)$/i.test(t) ? t.slice(0, 60) : null;
}

/** A town outside the Bay Area list: the words right before the state ("12 Oak St, Lodi, CA 95240" → "Lodi"), and never a
 *  street: that stays closed until the answer. */
const STREET = /\b(st|street|ave?|avenue|rd|road|blvd|boulevard|dr|drive|ln|lane|way|ct|court|pl|place|ter|terrace|cir|circle|hwy|highway|pkwy|parkway|real|broadway|plaza|sq|square|loop|trl|trail|aly|alley)\.?$/i;
function beforeState(address: string): string | null {
  const t = /(?:^|,)\s*([^,]+?)\s*,?\s*\b(?:ca|calif|california)\b\.?(?:\s+9\d{4}(?:-\d{4})?)?\s*(?:,|$)/i.exec(address)?.[1]?.trim() ?? '';
  return t.length >= 2 && t.length <= 60 && !/\d/.test(t) && !STREET.test(t) ? t : null;
}

/** Ask a colleague to help on a job: the form at /friends/invite. */
export async function sendInvite(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const me = await getMe(); if (!me) return { error: SIGNED_OUT }; if (!me.pro) redirect('/join/pro'); // (signed out meanwhile: what was typed stays in the form)
  const who = uuid(str(f, 'who')); if (!who) return { error: 'Pick who you invite.' };
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str(f, 'day')), at = /^(\d{1,2}):(\d{2})$/.exec(str(f, 'at')); const hours = Number(f.get('hours'));
  if (!day || !at || !Number.isInteger(hours)) return { error: 'Pick the day, the time and how long it takes.' };
  const task = str(f, 'task'), pay = str(f, 'pay', 160), tel = str(f, 'tel', 30); const visit = uuid(str(f, 'visit'));
  if (task.length < 5 || pay.length < 2) return { error: 'Write what to do and the pay, a few words each.' };
  const bad = openTextError(task, pay); if (bad) return { error: bad };
  const sb = await supabaseServer(); let address = str(f, 'address', 200);
  // a visit of mine: its address is known, and only its town is told before the answer
  if (visit) { const { data: v, error: e1 } = await sb.from('bookings').select('address').eq('id', visit).eq('pro_id', me.id).maybeSingle(); if (e1) return { error: inviteRefusal(e1.message) }; address = String(v?.address ?? ''); }
  const { data: area, error: e2 } = await sb.rpc('address_area', { a: address }); if (e2) return { error: inviteRefusal(e2.message) }; // (not read is not "no town")
  // (a visit's address was written by its client: if it names no town, the colleague still gets the invite)
  const town = townOf(area) ?? beforeState(address) ?? (visit ? 'California' : null); if (!town) return { error: 'Write the address with the city, e.g. 12 Oak St, San Mateo.' };
  const { data, error } = await sb.rpc('invite_to_job', { who, starts: atPacific(+day[1], +day[2], +day[3], +at[1], +at[2]).toISOString(), hrs: hours, town, task, pay, addr: visit ? '' : address, tel, visit });
  if (error) return why(error);
  revalidatePath('/friends'); if (visit) revalidatePath(`/orders/${visit}`);
  redirect(`/friends/job/${data}?sent=1`);
}

/** The colleague's answer; `seen` is the time that stood on the page (a visit moved meanwhile is asked about again). */
export async function answerInvite(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  if (!(await getMe())) return { error: SIGNED_OUT };
  const id = uuid(str(f, 'id')); if (!id) return { error: 'This invite is closed already.' };
  const said = str(f, 'yes') || str(f, 'pressed'); if (said !== '1' && said !== '0') return { error: 'Press “Yes, I’ll come” or “Can’t make it”.' };
  const words = str(f, 'words', 300);
  const { error } = await (await supabaseServer()).rpc('answer_job_invite', { i: id, yes: said === '1', words, seen: str(f, 'seen', 40) || null });
  redraw(error, id);
  if (!error) return { ok: 'ok' };
  // the answer to the first press was lost, and the same is said once more
  const v = /already answered/.test(error.message) ? await inviteById(id).catch(() => null) : null;
  return v && v.status === (said === '1' ? 'yes' : 'no') && v.answerNote === words ? { ok: 'ok' } : why(error);
}

/** Take the invite back, call the job off, or "can't come after all". */
export async function closeInvite(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const me = await getMe(); if (!me) return { error: SIGNED_OUT };
  const id = uuid(str(f, 'id')); if (!id) return { error: CLOSED };
  // (`seen`: the time that stood on the page, `was`: whether the colleague had said yes there, 0111)
  const { error } = await (await supabaseServer()).rpc('close_job_invite', { i: id, words: str(f, 'words', 300), seen: str(f, 'seen', 40) || null, was: str(f, 'was', 12) || null });
  redraw(error, id);
  if (!error) return { ok: 'ok' };
  // The visit moved since: the page is drawn again with the new time, and what was typed stands in the form below it (the same draft).
  if (/invite: changed/.test(error.message)) return { error: 'The time of this job changed a moment ago. Look at the new time, then decide again.' };
  // They said yes a moment ago: "Take the invite back" would have called off a promised job, with no word to them on the page.
  if (/invite: answered meanwhile/.test(error.message)) return { error: 'Your colleague has answered since you opened this page. Look at the answer, then decide again.' };
  // the answer to the first press was lost: it is closed, by me
  const v = /already closed/.test(error.message) ? await inviteById(id).catch(() => null) : null; if (v?.closedBy === me.id) return { ok: 'ok' };
  return error.message.startsWith('invite:') ? { error: CLOSED } : why(error); // (nothing typed: components/ConfirmStep says it in its own words)
}
