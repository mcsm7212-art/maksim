import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { after } from 'next/server';
import { busyBlocks, busyRanges } from './ics';
import { supabaseLater, supabaseServer } from './supabase/server';
import { atPacific, pacificParts } from './time';

// Calendar hosts we accept for importing busy times (the secret iCal addresses of Google, Apple and Outlook calendars).
const HOSTS = [/^calendar\.google\.com$/, /^p\d+-caldav\.icloud\.com$/, /^p\d+-calendarws\.icloud\.com$/, /^outlook\.office365\.com$/, /^outlook\.live\.com$/];
export function normalizeIcsUrl(raw: string): string | null {
  // Browser tests only: lets a local fake calendar through. Never set this in production.
  const testPrefix = process.env.NOVAFIDES_TEST_ICS_PREFIX;
  if (testPrefix && raw.startsWith(testPrefix)) return raw;
  let u: URL;
  try { u = new URL(raw.trim().replace(/^webcals?:\/\//i, 'https://')); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return null;
  return HOSTS.some((h) => h.test(u.hostname)) ? u.toString() : null;
}

async function fetchIcs(url: string): Promise<string> {
  let target = url;
  for (let hop = 0; hop < 3; hop++) {
    const res = await fetch(target, { redirect: 'manual', signal: AbortSignal.timeout(8000), headers: { accept: 'text/calendar' }, cache: 'no-store' });
    if (res.status >= 300 && res.status < 400) {
      const next = res.headers.get('location'); const ok = next && normalizeIcsUrl(new URL(next, target).toString());
      if (!ok) throw new Error('calendar link redirects somewhere unexpected');
      target = ok; continue;
    }
    if (!res.ok) throw new Error(`calendar returned ${res.status}`);
    const text = await res.text();
    if (text.length > 3_000_000) throw new Error('calendar file is too large');
    if (!text.includes('BEGIN:VCALENDAR')) throw new Error('this link is not a calendar (iCal) address');
    return text;
  }
  throw new Error('too many redirects');
}

const MAX_BUSY = 1000; // as replace_pro_busy (0085): the API gives at most 1,000 rows, so the pro's week can show them all
const TOO_MANY = 'Your calendar has more busy times than NovaFides can read: over 1,000 in the next 30 days. Your earlier busy times are kept.';

/** Why the calendar could not be read, in words for the pro (shown on the Calendar page, translated there). */
function readError(m: string): string {
  if (/returned (404|410)/.test(m)) return 'Your calendar says this link does not exist. Copy the secret iCal address again.';
  if (/returned (401|403)/.test(m)) return 'Your calendar refused the link. Copy the secret iCal address again (it changes when you reset it).';
  if (/not a calendar/.test(m)) return 'This link is not a calendar (iCal) address.';
  if (/too large/.test(m)) return 'The calendar file is too large: over 3 MB.';
  if (/redirect/.test(m)) return 'The calendar link leads somewhere unexpected. Copy the secret iCal address again.';
  if (/returned \d+/.test(m)) return 'Your calendar did not answer properly. Try again later.';
  if (/abort|timeout|timed out/i.test(m)) return 'Your calendar did not answer in time. Try again later.';
  if (/too many busy times/.test(m)) return TOO_MANY;
  return 'Could not read your calendar. Check the connection and try again.';
}

/** Re-imports busy ranges for the next 30 days from the pro's own calendar. Returns the number of busy blocks, or -1.
 *  The old blocks are replaced in one step by the database only after a good read: when the calendar cannot be read
 *  or the save fails, they stay as they were and the error is kept to show (busy_synced_at = the last good read).
 *  `url` is the address as it is saved. A read takes seconds: when the pro has turned it off meanwhile, or has another
 *  calendar now, neither its times nor its error are kept (0: nothing to do). */
export async function syncBusy(proId: string, url: string, as?: SupabaseClient): Promise<number> {
  const sb = as ?? await supabaseServer();
  const fail = async (msg: string) => {
    const { data, error } = await sb.from('pro_private').update({ busy_tried_at: new Date().toISOString(), busy_sync_error: msg.slice(0, 200) }).eq('pro_id', proId).eq('busy_ics_url', url).select('pro_id');
    return error || data.length ? -1 : 0;
  };
  // the stored link is checked again before it is fetched (a pro can change their own row directly): only the calendar
  // hosts above, over https
  const safe = normalizeIcsUrl(url);
  if (!safe) return fail('Use the secret iCal address from Google, Apple iCloud or Outlook calendar.');
  let ranges: { start: Date; end: Date }[];
  try {
    const now = new Date(); const to = new Date(now.getTime() + 30 * 864e5); const p = pacificParts(now), since = atPacific(p.y, p.m, p.d - 1, 0).getTime();
    // only the part inside the 30 days is kept (a vacation of months is 30 days of busy pieces, not hundreds). What goes on now keeps its
    // beginning, at most from yesterday on: the pro's week does not say "from 9:17" of a time that began before.
    ranges = busyBlocks(busyRanges(await fetchIcs(safe), now, to)
      .map((r) => ({ start: new Date(Math.max(r.start.getTime(), since)), end: new Date(Math.min(r.end.getTime(), to.getTime())) }))
      .filter((r) => r.end > r.start));
  } catch (e) { return fail(readError((e as Error).message)); }
  // never cut short (the last days would look free): too many, and the old busy times stay (Codex Part 7 review 2)
  if (ranges.length > MAX_BUSY) return fail(TOO_MANY);
  const { data, error } = await sb.rpc('replace_pro_busy', { blocks: ranges.map((r) => ({ s: r.start.toISOString(), e: r.end.toISOString() })), read_from: url });
  if (error) return fail('Could not save the busy times. Try again in a minute.');
  return Math.max(0, Number(data ?? 0)); // (-1 from the database: another calendar now)
}

/** Busy times are read again when the last try is older than this (a failed try waits too, so a broken link is not fetched
 *  on every page). */
const FRESH_MS = 30 * 6e4;
export const busyIsOld = (p: { busy_ics_url?: string | null; busy_tried_at?: string | null; busy_synced_at?: string | null } | null | undefined): boolean => {
  const tried = p?.busy_tried_at ?? p?.busy_synced_at;
  return Boolean(p?.busy_ics_url) && (!tried || Date.now() - new Date(tried).getTime() > FRESH_MS);
};
/** The same read behind a page the pro opens every day (Today), after the page has gone out, so it waits for nothing. A pro
 *  who never opened the Calendar page kept offering hours that were busy long ago. Comes back with what Today says when that calendar
 *  cannot be read: since when (`good`: the last good read, null: there was none); nothing about a line that was bad for an hour. */
export async function syncBusyLater(proId: string): Promise<{ good: string | null } | null> {
  const sb = await supabaseServer();
  const { data } = await sb.from('pro_private').select('busy_ics_url, busy_tried_at, busy_synced_at, busy_sync_error').eq('pro_id', proId).maybeSingle();
  if (!data?.busy_ics_url) return null;
  const good = data.busy_synced_at as string | null, bad = data.busy_sync_error && (!good || Date.now() - Date.parse(good) > 864e5) ? { good } : null;
  if (!busyIsOld(data)) return bad;
  const own = await supabaseLater(); if (!own) return bad;
  const url = data.busy_ics_url as string;
  after(async () => {
    try { await syncBusy(proId, url, own); } catch { /* the next page tries again */ }
  });
  return bad;
}
