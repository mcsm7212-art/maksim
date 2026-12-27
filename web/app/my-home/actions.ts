'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { failed, firstAt, LOST_PRESS, pressedAgain, refused } from '@/lib/lost';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { addMonths, pacificToday } from '@/lib/time';

type S = { error?: string; ok?: string } | undefined;
async function need() { const me = await getMe(); if (!me) redirect('/login?next=/my-home'); return { me, sb: await supabaseServer() }; }

/** A reminder about the home: "flush the water heater", "check the filter". Either a date, or "in N months" from today. */
export async function addReminder(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: 'Demo mode: nothing was saved. Connect the database to accept real sign-ups.' };
  const { sb } = await need();
  const title = String(f.get('title') ?? '').trim().slice(0, 160);
  if (title.length < 2) return { error: 'Write what to remind you about.' };
  const months = Number(f.get('months')), again = pressedAgain(f); let due = String(f.get('due') ?? ''), days = [due];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) {
    if (!(months >= 1 && months <= 120)) return { error: 'Choose when to remind you.' };
    // counted from the Bay Area day, inside the month (January 31 + 1 month is the end of February, not March 3)
    due = addMonths(pacificToday(), months); days = again ? [due, addMonths(pacificToday(new Date(firstAt(f))), months)] : [due]; // (…or from the day of the first press)
  }
  const booking = String(f.get('booking') ?? '') || null;
  // pressed once more because no answer came: the reminder of the first press stands there already
  const q = sb.from('home_reminders').select('id').eq('title', title).in('due', days).is('done_at', null).limit(1), there = again ? await (booking ? q.eq('booking_id', booking) : q.is('booking_id', null)) : null;
  const { error } = there?.error || there?.data?.length ? { error: there.error } : await sb.from('home_reminders').insert({ title, due, booking_id: booking });
  // ('twice': these words for this day stand there since a moment, 0109: the button was pressed twice)
  if (error && !error.message.startsWith('twice:')) return { error: error.message.includes('limit') ? 'You can keep up to 30 open reminders. Mark one done or remove one first.' : failed(error, 'Could not save. Try again.') };
  revalidatePath('/my-home');
  return { ok: 'Reminder saved.' };
}

/** A button without words beside it (components/Press): not saved, or no answer came and nobody knows. */
const step = (error: { code?: string } | null): S => { if (!error) { revalidatePath('/my-home'); return undefined; } return { error: refused(error.code) ? 'Could not save. Try again.' : LOST_PRESS }; };
export async function doneReminder(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return undefined;
  const { me, sb } = await need();
  return step((await sb.from('home_reminders').update({ done_at: new Date().toISOString() }).eq('id', Number(f.get('id'))).eq('user_id', me.id)).error);
}

export async function deleteReminder(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return undefined;
  const { me, sb } = await need();
  return step((await sb.from('home_reminders').delete().eq('id', Number(f.get('id'))).eq('user_id', me.id)).error);
}

