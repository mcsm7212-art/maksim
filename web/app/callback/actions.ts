'use server';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { getPro } from '@/lib/data';
import { callBody } from '@/lib/request-frame';
import { sendRequest, WHY_SAY } from '@/lib/requests';
import { OTHER_NOW, otherNow, SIGNED_OUT } from '@/lib/signed-out';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { saveFirstName } from '@/lib/first-name';
import { ASK_LETTERS } from '../ask/limits';

type St = { error?: string; ok?: string } | undefined;
const WHEN: Record<string, string> = { today: 'today', tomorrow: 'tomorrow', week: 'this week', weekend: 'on the weekend' };
const PART: Record<string, string> = { morning: 'morning (8–12)', afternoon: 'afternoon (12–5)', evening: 'evening (5–8)', any: 'any time' };
const words = (f: FormData) => String(f.get('problem') ?? '').replace(/\r\n?/g, '\n').trim(); // a form sends its line ends as two signs
const LONG = 'Please make the text shorter: up to 3,500 letters.';

/** The checked request goes to the pro's chat. An error stays on the page with everything typed, also for somebody signed out by now. */
async function send(f: FormData, body: string, note: string): Promise<St> {
  if (!isLive()) return { error: 'Demo mode: nothing was saved. Connect the database to accept real sign-ups.' };
  const me = await getMe(); if (!me) return { error: SIGNED_OUT }; if (otherNow(f, me.id)) return { error: OTHER_NOW };
  const pro = await getPro(String(f.get('pro') ?? ''));
  if (!pro) return { error: 'Pro not found.' };
  if (pro.isDemo) return { error: 'This is an example profile. It shows how NovaFides works; requests cannot be sent to it.' };
  const sb = await supabaseServer();
  const nameErr = await saveFirstName(sb, me, f); if (nameErr) return { error: nameErr };
  const r = await sendRequest(sb, me.id, pro.id, body, []);
  if (r.why) return { error: WHY_SAY[r.why] };
  redirect(`/messages/${r.conv}${note ? `?sent=${note}${r.same ? '&same=1' : ''}` : ''}`);
}

/** "Call me back": the client's number, when it is convenient and a short problem go to the pro's chat. */
export async function requestCallback(_p: St, f: FormData): Promise<St> {
  const phone = String(f.get('phone') ?? '').trim().slice(0, 30); const problem = words(f);
  if (phone.replace(/\D/g, '').length < 10) return { error: 'Enter a phone number with area code.' };
  if (problem.length > ASK_LETTERS) return { error: LONG };
  const when = f.getAll('when').map(String).filter((x) => x in WHEN).map((x) => WHEN[x]);
  return send(f, callBody({ phone, when, part: PART[String(f.get('part') ?? 'any')] ?? PART.any, problem }), 'callback');
}

/** A short first message to the pro (the chat opens with it). */
export async function sendFirstMessage(_p: St, f: FormData): Promise<St> {
  const text = words(f);
  if (text.length < 3) return { error: 'Write a few words.' };
  return text.length > ASK_LETTERS ? { error: LONG } : send(f, text, '');
}
