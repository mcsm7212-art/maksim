'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';

type S = { error?: string; ok?: string } | undefined;
async function need() { const me = await getMe(); if (!me) redirect('/login?next=/my-home'); return { me, sb: await supabaseServer() }; }

/** A reminder about the home: "flush the water heater", "check the filter". Either a date, or "in N months" from today. */
export async function addReminder(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: 'Demo mode: nothing was saved. Connect the database to accept real sign-ups.' };
  const { sb } = await need();
  const title = String(f.get('title') ?? '').trim().slice(0, 160);
  if (title.length < 2) return { error: 'Write what to remind you about.' };
  const months = Number(f.get('months')); let due = String(f.get('due') ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) {
    if (!(months >= 1 && months <= 120)) return { error: 'Choose when to remind you.' };
    const d = new Date(); d.setMonth(d.getMonth() + months); due = d.toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
  }
  const booking = String(f.get('booking') ?? '') || null;
  const { error } = await sb.from('home_reminders').insert({ title, due, booking_id: booking });
  if (error) return { error: error.message.includes('limit') ? 'You can keep up to 30 open reminders.' : 'Could not save. Try again.' };
  revalidatePath('/my-home');
  return { ok: 'Reminder saved.' };
}

export async function doneReminder(f: FormData) {
  if (!isLive()) return;
  const { me, sb } = await need();
  await sb.from('home_reminders').update({ done_at: new Date().toISOString() }).eq('id', Number(f.get('id'))).eq('user_id', me.id);
  revalidatePath('/my-home');
}

export async function deleteReminder(f: FormData) {
  if (!isLive()) return;
  const { me, sb } = await need();
  await sb.from('home_reminders').delete().eq('id', Number(f.get('id'))).eq('user_id', me.id);
  revalidatePath('/my-home');
}

/** One tap under a finished job: "remind me to check this in 6 months / 1 year". */
export async function quickReminder(f: FormData) { await addReminder(undefined, f); }
