import 'server-only';
import { cache } from 'react';
import type { T } from '@/lib/i18n-base';
import { cut, howMany } from '@/lib/more';
import { dayStart } from '@/lib/order-count';
import { extra, read } from '@/lib/read';
import { whySay } from '@/lib/refusal';
import { shownName } from '@/lib/shown-name';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { journalSay } from '@/lib/things';
import { pacificToday } from '@/lib/time';

/** What can wait for the owner of the site, in the order of the page (what presses most stands first). The keys are the ids of the
 *  places on /admin: the notes lead there. */
export const QUEUES = {
  problems: 'Problems on orders', reports: 'Reports from people', again: 'Writers ask to look again', 'review-reports': 'Review reports', patterns: 'Suspicious review patterns',
  pros: 'Pros waiting', companies: 'Companies waiting', refused: 'Pros who ask for another check', licenses: 'Licenses to check', lapsed: 'Licenses that ended', links: 'Profiles on other sites to check',
} as const;
export type Queue = keyof typeof QUEUES;
export const isQueue = (x: string): x is Queue => Object.hasOwn(QUEUES, x);
export const QUEUE_KEYS = Object.keys(QUEUES) as Queue[];

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Which rows wait: one rule for the lists of the page and for the numbers. (Reports are counted by the record they are about, and
 *  the licenses that ended are found by the database itself.) */
const WAITS: Record<Exclude<Queue, 'reports' | 'lapsed'>, { table: string; by: string; rule: (q: any) => any }> = {
  problems: { table: 'problems', by: 'created_at', rule: (q) => q.eq('status', 'open') },
  again: { table: 'removed_things', by: 'objected_at', rule: (q) => q.not('objection', 'is', null).is('decision', null) },
  'review-reports': { table: 'review_reports', by: 'created_at', rule: (q) => q.eq('status', 'open') },
  patterns: { table: 'reviews', by: 'created_at', rule: (q) => q.eq('needs_review', true).eq('hidden', false) },
  pros: { table: 'pros', by: 'created_at', rule: (q) => q.eq('status', 'pending') },
  companies: { table: 'companies', by: 'created_at', rule: (q) => q.eq('status', 'pending') },
  refused: { table: 'refusals', by: 'again_at', rule: (q) => q.not('pro_id', 'is', null).not('again_at', 'is', null) }, // (a company that asks is among the companies waiting)
  licenses: { table: 'pros', by: 'created_at', rule: (q) => q.eq('status', 'verified').eq('license_status', 'pending').not('license_no', 'is', null) },
  links: { table: 'pros', by: 'created_at', rule: (q) => q.eq('is_demo', false).neq('status', 'suspended').is('ext_checked_at', null).neq('ext_links', '{}') }, // (nobody sees the links of a stopped page)
};
/** The cards of a queue, the longest wait first: ten, and ten more with every "Show more" (?pros=20). */
export async function waitRows(queue: keyof typeof WAITS, cols: string, ask?: string): Promise<{ list: any[]; more: boolean; n: number }> {
  const w = WAITS[queue], n = howMany(ask);
  return { ...cut((read(await w.rule((await supabaseServer()).from(w.table).select(cols)).order(w.by).order('id').limit(n + 1)) ?? []) as any[], n), n };
}
/** The licenses that ended by the official list (database: licenses_lapsed, 0103). */
export const lapsedRows = cache(async (): Promise<any[]> => (read(await (await supabaseServer()).rpc('licenses_lapsed')) ?? []) as any[]);

/** How much waits in every queue, for the owner of the site: the numbers of /admin, and (added up) the one beside "Admin" in a menu. */
export const adminWaiting = cache(async (): Promise<Record<Queue, number>> => {
  const none = Object.fromEntries(QUEUE_KEYS.map((k) => [k, 0])) as Record<Queue, number>;
  if (!isLive()) return none;
  const sb = await supabaseServer();
  const [said, ended, ...rest] = await Promise.all([
    sb.from('user_reports').select('id, what, thing_id').eq('status', 'open').limit(1000), lapsedRows(),
    ...Object.entries(WAITS).map(async ([k, w]) => { const r = await w.rule(sb.from(w.table).select('id', { count: 'exact', head: true })); read(r); return [k, r.count ?? 0] as const; }),
  ]);
  return { ...none, ...Object.fromEntries(rest), lapsed: ended.length, reports: new Set(((read(said) ?? []) as any[]).map((r) => (r.what === 'chat' ? `chat:${r.id}` : `${r.what}:${r.thing_id}`))).size };
});
/** All of it as one number. */
export const adminWaitingCount = async (): Promise<number> => Object.values(await adminWaiting()).reduce((a, b) => a + b, 0);

/** What stopping a page does to its visits (database: stop_visits, 0109): how many are closed, how many of a technician go back to the
 *  office of the company, and how many are under way and go on; and the quotes nobody has answered yet, which close too (a company's technicians'
 *  with it), but not the one of a job under way; and the job invites to colleagues and from them. By the id of the pro or the company. */
export type Visits = { closes: number; back: number; on: number; quotes: number; invites: number };
export const NO_VISITS: Visits = { closes: 0, back: 0, on: 0, quotes: 0, invites: 0 };
export async function openVisits(pros: string[], cos: string[] = []): Promise<Map<string, Visits>> {
  const m = new Map<string, Visits>([...pros, ...cos].map((id) => [id, { ...NO_VISITS }])); if (!m.size) return m;
  const or = [pros.length ? `pro_id.in.(${pros.join(',')})` : '', cos.length ? `company_id.in.(${cos.join(',')})` : ''].filter(Boolean).join(',');
  const sb = await supabaseServer();
  const [jobs, sent, asked] = await Promise.all([sb.from('bookings').select('id, pro_id, company_id, status, last_day').not('status', 'in', '(done,cancelled)').or(or).limit(1000),
    // (counted as stop_visits closes them: one that has run out is no news)
    sb.rpc('page_quotes', { ids: [...pros, ...cos] }), sb.rpc('page_invites', { ids: [...pros, ...cos] })]);
  const rows = (read(jobs) ?? []) as any[];
  for (const q of (read(sent) ?? []) as { id: string; n: number }[]) { const v = m.get(q.id); if (v) v.quotes = Number(q.n); }
  for (const i of (read(asked) ?? []) as { id: string; n: number }[]) { const v = m.get(i.id); if (v) v.invites = Number(i.n); }
  const today = dayStart();
  for (const b of rows) for (const id of [b.pro_id, b.company_id]) {
    const v = id && m.get(id); if (!v) continue;
    // (a visit whose last day has passed and that nobody closed stays as it is; `last_day`: 0109, a job of several days ends later)
    if (b.status === 'in_progress') v.on += 1; else if (!b.last_day || Date.parse(b.last_day) >= Date.parse(today)) v[id === b.pro_id && b.company_id ? 'back' : 'closes'] += 1;
  }
  return m;
}

/** The people reports are about: their names, and the page a pro has (what "Stop this page" needs to say). */
export type Person = { id: string; name: string; /** the account is closed: nobody is there to read a note */ gone?: boolean; /** the page that can be stopped, with its refusal and the request to look again (when; empty: none) */ page?: { kind: 'pro' | 'company'; id: string; name: string; status: string; office: string | null; visits: Visits; /** the mark of what the card or the box says about the page (pro_card, company_card, 0112); none where the page itself is not shown, as under a report */ card?: string } & Stood };
/** When a page was refused, and when the person asked to look again: what a decision is compared with (card_moved, 0112). */
export type Stood = { refused: string; asked: string };
export const stoodOf = (r?: { at: string; again_at: string | null } | null): Stood => ({ refused: r?.at ?? '', asked: r?.again_at ?? '' });
/** `card`: for a place that shows the page itself (TeamBox). */
export async function people(ids: (string | null | undefined)[], card = false): Promise<Map<string, Person>> {
  const want = [...new Set(ids.filter((x): x is string => Boolean(x)))]; if (!want.length) return new Map();
  const sb = await supabaseServer();
  const [who, pros, visits, shut] = await Promise.all([
    sb.from('profiles').select('id, full_name').in('id', want), sb.from('pros').select(`id, display_name, status, ${card ? 'card:pro_card, ' : ''}company:companies(name, status), refusal:refusals(at, again_at)` as string).in('id', want), openVisits(want), sb.rpc('closed_people', { ids: want })]);
  const closed = new Set((extra(shut) as string[] | null) ?? []); const pro = new Map(((read(pros) ?? []) as any[]).map((p) => [p.id as string, p]));
  return new Map(((read(who) ?? []) as any[]).map((x) => { const p = pro.get(x.id); return [x.id as string, { id: x.id, name: p?.display_name || x.full_name || '—', gone: closed.has(x.id),
    page: p ? { kind: 'pro' as const, id: p.id, name: p.display_name, status: p.status, office: p.company?.status === 'verified' ? p.company.name : null, visits: visits.get(p.id)!, card: p.card, ...stoodOf(p.refusal) } : undefined }]; }));
}

/** The same for companies: a report about the chat or the job of an office is about the company, and a warning goes to its owner. */
export async function offices(ids: (string | null | undefined)[], card = false): Promise<Map<string, Person>> {
  const want = [...new Set(ids.filter((x): x is string => Boolean(x)))]; if (!want.length) return new Map();
  const [cos, visits] = await Promise.all([(await supabaseServer()).from('companies').select(`id, name, status, owner_id, ${card ? 'card:company_card, ' : ''}refusal:refusals(at, again_at)` as string).in('id', want), openVisits([], want)]);
  return new Map(((read(cos) ?? []) as any[]).map((c) => [c.id as string, { id: c.owner_id, name: c.name, page: { kind: 'company' as const, id: c.id, name: c.name, status: c.status, office: null, visits: visits.get(c.id)!, card: c.card, ...stoodOf(c.refusal) } }]));
}

/** What goes with a pro's own license number (database: license_needs, 0112): the open visits that need it, whose clients hear of it, and the
 *  invites to colleagues that stand on it alone. By the id of the pro. */
export type Needs = { visits: number; invites: number };
export async function licenseNeeds(pros: string[]): Promise<Map<string, Needs>> {
  if (!pros.length) return new Map();
  return new Map(((read(await (await supabaseServer()).rpc('license_needs', { ids: pros })) ?? []) as (Needs & { id: string })[]).map((x) => [x.id, x]));
}

/** Whose license covers the jobs of a technician whose own number does not count: the checked company they work for. By the id of the pro. */
export async function coveredBy(ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  return new Map(((read(await (await supabaseServer()).from('pros').select('id, company:companies(name, status)').in('id', ids)) ?? []) as any[]).filter((p) => p.company?.status === 'verified').map((p) => [p.id as string, p.company.name as string]));
}

/** Another checked page with the same license number: a pro whose number was confirmed, or a company. One license belongs to one business,
 *  so a second page gets the number only with the administrator's eyes open. A technician with the number of their own company is no second
 *  page: that license covers them. By the id of the pro or the company of the card. */
export type Twin = { kind: 'pro' | 'company'; id: string; name: string; slug: string };
export async function twinsOf(cards: { kind: 'pro' | 'company'; id: string; no?: string | null; /** the company the pro works for */ company?: string | null }[]): Promise<Map<string, Twin[]>> {
  // (01045872 and 1045872 are one license: cslb_check in the database reads them so too)
  const bare = (x?: string | null) => (x ?? '').replace(/^0+/, ''), same = (a?: string | null, b?: string | null) => bare(a) === bare(b);
  const nums = [...new Set(cards.map((c) => bare(c.no)).filter(Boolean).flatMap((x) => Array.from({ length: Math.max(1, 9 - x.length) }, (_, i) => '0'.repeat(i) + x)))]; if (!nums.length) return new Map();
  const sb = await supabaseServer();
  const [pros, cos] = (await Promise.all([
    sb.from('pros').select('id, slug, name:display_name, license_no, company_id').in('license_no', nums).eq('status', 'verified').eq('license_status', 'verified').eq('is_demo', false).limit(500),
    sb.from('companies').select('id, slug, name, license_no').in('license_no', nums).eq('status', 'verified').limit(500)])).map((r) => (read(r) ?? []) as any[]);
  return new Map(cards.filter((c) => c.no).map((c) => {
    const home = c.kind === 'company' ? c.id : c.company, covers = c.kind === 'company' || cos.some((x) => x.id === home && same(x.license_no, c.no));
    return [c.id, [...pros.filter((x) => same(x.license_no, c.no) && x.id !== c.id && !(covers && x.company_id === home)).map((x) => ({ kind: 'pro' as const, id: x.id as string, name: x.name as string, slug: x.slug as string })),
      ...cos.filter((x) => same(x.license_no, c.no) && x.id !== home).map((x) => ({ kind: 'company' as const, id: x.id as string, name: x.name as string, slug: x.slug as string }))]] as const;
  }));
}

/** The journal, newest first, in the reader's words. Older lines name a review or a chat report by its number: here it is said
 *  between whom it was. */
export type JournalLine = { id: number; at: string; action: string; target: string; note: string };
export async function journalLines(tr: T, ask?: string): Promise<{ list: JournalLine[]; more: boolean; n: number }> {
  const sb = await supabaseServer(); const n = howMany(ask);
  const { list, more } = cut((read(await sb.from('admin_log').select('id, action, target, note, created_at').order('id', { ascending: false }).limit(n + 1)) ?? []) as any[], n);
  const ids = (re: RegExp) => [...new Set(list.map((j) => re.exec(j.target)?.[1]).filter((x): x is string => Boolean(x)))];
  const rv = ids(/^review ([0-9a-f-]{36})$/), ch = ids(/^report (\d+)$/); const pair = (...n: (string | null | undefined)[]) => n.filter(Boolean).map((x) => shownName(x, tr)).join(' → ');
  const [reviews, chats] = await Promise.all([
    rv.length ? sb.from('reviews').select('id, author_name, pro:pros(display_name)').in('id', rv) : null,
    ch.length ? sb.from('user_reports').select('id, reporter_id, reporter:profiles!user_reports_reporter_id_fkey(full_name), target:profiles!user_reports_target_id_fkey(full_name), chat:conversations(client_id, pro_id, company:companies(name))').in('id', ch) : null]);
  const names = new Map<string, string>([
    ...((reviews?.data ?? []) as any[]).map((r) => [`review ${r.id}`, pair(r.author_name, r.pro?.display_name)] as [string, string]),
    ...((chats?.data ?? []) as any[]).map((r) => [`report ${r.id}`, pair(r.reporter?.full_name, officeOf(r) ?? r.target?.full_name)] as [string, string])]);
  return { more, n, list: list.map((j) => {
    const say = journalSay(j.action, j.note ?? '', tr) ?? { action: tr(j.action), note: j.note ?? '' };
    // "Pro did not come · Anna C. · Max Solo": the first words are the site's own, and so is "Former client" in the place of a name
    const target = names.get(j.target) ?? (!j.target || /^(review [0-9a-f-]{36}|report \d+)$/.test(j.target) ? ''
      : j.target.split(' → ').map((a: string) => a.split(' · ').map((x, i) => (i || j.action !== 'Problem answered' ? shownName(x, tr) : tr(x))).join(' · ')).join(' → '));
    return { id: j.id, at: j.created_at, action: say.action, target, note: /^\d{5,8}$/.test(say.note) ? `#${say.note}` : whySay(say.note, tr) };
  }) };
}
/** A client's chat with an office has the name of the company, not of the person who owns it. */
export const officeOf = (r: any): string | null => (r.chat?.company && !r.chat.pro_id && r.chat.client_id === r.reporter_id ? r.chat.company.name : null);

/** An old page never undoes a decision: the press changed nothing, and the page that opens is the one of now. */
export const DECIDED = 'This was decided already, maybe in another window, so nothing was changed now. The page is up to date.';
/** What was just decided (?did=…&at=…): one line under the heading of its queue. The words are fixed and the names come from the
 *  database, so an address made by somebody else can say nothing of its own. */
const DID = {
  approved: '{name}: approved. Clients see the page without the “not checked yet” label.', 'approved-no': '{name}: approved without a license. The number is removed: jobs under $1,000 only.', 'approved-co': '{name}: approved. Clients see the company page now.',
  'approved-covered': '{name}: approved. The number was not confirmed and is removed. The license of {company} covers the jobs.',
  stopped: '{name}: clients do not see the page now. Your reason is sent.',
  confirmed: '{name}: the license is confirmed. The jobs that need it are open.', 'not-found': '{name}: the number is removed. Jobs under $1,000 only, until a right number is sent.',
  covered: '{name}: the number is removed. The license of {company} covers the jobs, so they are open.',
  active: '{name}: the license counts as before.', 'ended-co': '{name}: clients do not see the company page now, until an active number is sent.', ended: '{name}: jobs of $1,000 or more and jobs with a permit are closed until an active number is sent.',
  'ended-covered': '{name}: this license does not count any more. The license of {company} covers the jobs, so they stay open.',
  'links-ok': '{name}: the links are confirmed.', 'links-off': '{name}: the links are removed.',
  changed: 'The license number changed while you were checking it, so nothing was confirmed. Check the new number on the CSLB site and decide again.', 'links-changed': '{name}: the links changed while you were looking at them, so nothing was changed. Look at the new ones.',
  renamed: 'The name is another one now: {name}. So nothing was changed. Compare the new name with the license on the CSLB site, then decide.',
  'face-changed': '{name}: the name or the photo is another one now, so nothing was changed. Compare it with the ID again, then decide.',
  'card-changed': '{name}: the page was changed after you opened this list, so nothing was decided. The card shows it as it is now, and the link on the card opens the page with its prices and photos. Look, then decide.', asked: '{name}: there is a new request to look again, so nothing was changed. Read the new words, then decide.',
  hidden: 'The review is hidden. The one who wrote it and the one who reported it got a note.', kept: 'The review stays. The one who reported it got a note.', before: DECIDED,
  'hidden-gone': 'The review is hidden. The one who reported it got a note. The writer’s account is closed.', 'hidden-own-gone': 'The review is hidden. The writer’s account is closed, so nobody gets a note.',
  'chat-gone': 'The report is closed. The one who sent it has closed the account, so nobody reads your answer: it stays in the journal.',
  counted: 'The review counts in full now.', reduced: 'The review stays, and counts less in the rating.', 'hidden-own': 'The review is hidden. The one who wrote it got a note.',
  removed: 'It is removed. The writer got a note with your reason and may ask once to look again.', 'removed-gone': 'It is removed. The writer’s account is closed, so nobody gets a note.', stays: 'It stays on the site. The reports are closed, and the people who sent them got a note.', gone: 'The reports are closed, and the people who sent them got a note.',
  'stays-none': 'It stays on the site. The reports are closed. There was nobody to send a note to.', 'gone-none': 'The reports are closed. There was nobody to send a note to.',
  back: 'It is back on the site. The writer got a note.', 'back-under': 'It may stand on the site again, but what it stood under is removed, so nobody sees it now. The writer got a note that says so.', 'stays-removed': 'It stays removed. The writer got a note with your answer.', 'stays-removed-gone': 'It stays removed. The writer’s account is closed, so nobody gets a note.',
  chat: 'The report is closed, and your answer is sent.', answered: 'Your answer is sent.',
} as const;
export type Did = keyof typeof DID;
export async function didSay(sp: Record<string, string | undefined>, tr: T): Promise<{ at: Queue; text: string; alarm: boolean } | null> {
  const did = sp.did ?? '', at = sp.at ?? ''; if (!Object.hasOwn(DID, did) || !isQueue(at)) return null;
  const words = DID[did as Did]; let name = '', company = '';
  if (words.includes('{name}')) {
    if (!/^[0-9a-f-]{36}$/.test(sp.who ?? '')) return null; const sb = await supabaseServer();
    if (sp.kind === 'company') name = read(await sb.from('companies').select('name').eq('id', sp.who!).maybeSingle())?.name ?? '';
    else { const p = read<any>(await sb.from('pros').select('display_name, company:companies(name, status)').eq('id', sp.who!).maybeSingle()); name = p?.display_name ?? ''; company = (p?.company?.status === 'verified' && p.company.name) || ''; }
    if (!name || (words.includes('{company}') && !company)) return null;
  }
  const num = (x?: string) => (/^\d{1,4}$/.test(x ?? '') ? Number(x) : 0); const n = num(sp.n), back = num(sp.b), quotes = num(sp.q), need = num(sp.c), on = num(sp.on), helpers = num(sp.h);
  return { at, alarm: ['before', 'changed', 'renamed', 'links-changed', 'face-changed', 'card-changed', 'asked'].includes(did), text: [tr(words, { name, company }),
    n > 0 ? tr('Open visits closed: {n}. The clients got a note.', { n }) : '',
    back > 0 && company ? tr('Open visits given back to the office of {company}: {n}. The clients got a note.', { company, n: back }) : '',
    quotes > 0 ? tr('Open quotes closed: {n}. The clients got a note.', { n: quotes }) : '',
    need > 0 ? tr('Open visits that need this license: {n}. They cannot start now, and the clients got a note.', { n: need }) : '',
    helpers > 0 ? tr('Job invites closed: {n}. The colleagues who counted on them got a note.', { n: helpers }) : '',
    on > 0 ? tr('Under way right now: {n}. These visits go on.', { n: on }) : ''].filter(Boolean).join(' ') };
}
