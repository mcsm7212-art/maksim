import 'server-only';
import { busyRanges } from './ics';
import { supabaseServer } from './supabase/server';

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

const MAX_BUSY = 2000; // as replace_pro_busy (0085)
const TOO_MANY = 'Your calendar has more busy times than NovaFides can read: over 2,000 in the next 30 days. Your earlier busy times are kept.';
/** Overlapping and touching busy times as one (a day of back-to-back events is one busy block). */
function merged(rs: { start: Date; end: Date }[]): { start: Date; end: Date }[] {
  const out: { start: Date; end: Date }[] = [];
  for (const r of [...rs].sort((a, b) => a.start.getTime() - b.start.getTime())) {
    const last = out[out.length - 1];
    if (last && r.start.getTime() <= last.end.getTime()) { if (r.end > last.end) last.end = r.end; } else out.push({ start: r.start, end: r.end });
  }
  return out;
}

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
 *  or the save fails, they stay as they were and the error is kept to show (busy_synced_at = the last good read). */
export async function syncBusy(proId: string, url: string): Promise<number> {
  const sb = await supabaseServer();
  const fail = async (msg: string) => {
    await sb.from('pro_private').update({ busy_tried_at: new Date().toISOString(), busy_sync_error: msg.slice(0, 200) }).eq('pro_id', proId);
    return -1;
  };
  // the stored link is checked again before it is fetched (a pro can change their own row directly): only the calendar
  // hosts above, over https
  const safe = normalizeIcsUrl(url);
  if (!safe) return fail('Use the secret iCal address from Google, Apple iCloud or Outlook calendar.');
  let ranges: { start: Date; end: Date }[];
  try {
    const now = new Date(); const to = new Date(now.getTime() + 30 * 864e5);
    ranges = merged(busyRanges(await fetchIcs(safe), now, to));
  } catch (e) { return fail(readError((e as Error).message)); }
  // never cut short (the last days would look free): too many, and the old busy times stay (Codex Part 7 review 2)
  if (ranges.length > MAX_BUSY) return fail(TOO_MANY);
  const { data, error } = await sb.rpc('replace_pro_busy', { blocks: ranges.map((r) => ({ s: r.start.toISOString(), e: r.end.toISOString() })) });
  if (error) return fail('Could not save the busy times. Try again in a minute.');
  return Number(data ?? ranges.length);
}
