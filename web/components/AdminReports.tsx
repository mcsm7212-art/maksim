import Link from 'next/link';
import { closeChatReport, putBack, staysRemoved } from '@/app/admin/actions';
import { ChatLog } from '@/app/admin/Answers';
import { PersonTools } from '@/app/admin/Checks';
import { officeOf, offices, people, type Person } from '@/app/admin/data';
import type { Lang, T } from '@/lib/i18n-base';
import { goneSince } from '@/lib/gone';
import { cut, howMany } from '@/lib/more';
import { CLOSED, ourPhotos } from '@/lib/photos';
import { extra, read } from '@/lib/read';
import { shownName } from '@/lib/shown-name';
import { supabaseServer } from '@/lib/supabase/server';
import { goesWith, isThing, reasonSay, THING_TABLE, thingSay, type Thing } from '@/lib/things';
import { dateLabel } from '@/lib/time';
import ActionForm from './ActionForm';
import ModerateThing, { type ThingReport } from './ModerateThing';
import PhotoGrid from './PhotoGrid';
import { textLang } from '@/lib/text-lang';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Group = { key: string; what: Thing; id: string; author: string; authorId: string; body: string; photos: string[]; link: string | null; reports: ThingReport[]; /** the writer deleted it meanwhile */ gone?: boolean; /** the record it stands under was removed (0112): nobody sees this one either, and it would come back with it */ under?: boolean; /** a post for friends, or a comment under one */ friends?: boolean };
/** `n`: how many cards the address asks for; the number of all of them stands in the heading (adminWaiting). */
type Cards<R> = { list: R[]; more: boolean; n: number };
export type OpenReports = { groups: Cards<Group>; chats: any[]; about: Map<string, Person>; cos: Map<string, Person> };

/** The record itself, and (a removed one is not handed out, also not here) the one it stands under. */
const STANDS: Partial<Record<Thing, string>> = { post: 'id, audience', comment: 'id, over:posts(audience)', answer: 'id, over:questions!answers_question_id_fkey(id)', reply: 'id, over:lounge_posts(id)', rec: 'id, ask_id, over:neighbor_asks(id)' };
const REMOVED = 'id, author_id, what, thing_id, link, body, photos, reason, words, objection, objected_at, decision, answer, decided_at, created_at, author:profiles!removed_things_author_id_fkey(full_name)';
/** What people reported, for the owner of the site: the chats first (somebody may be in trouble there), then the records. */
export async function openReports(ask?: string): Promise<OpenReports> {
  const sb = await supabaseServer(); const n = howMany(ask);
  const rows = (read(await sb.from('user_reports').select('id, what, thing_id, kind, body, copy, photos, link, created_at, reporter_id, target_id, conversation_id, reporter:profiles!user_reports_reporter_id_fkey(full_name), target:profiles!user_reports_target_id_fkey(full_name), chat:conversations(client_id, pro_id, company:companies(id, name))').eq('status', 'open').order('created_at').limit(1000)) ?? []) as any[];
  // Ten people report one comment: one card with ten lines. The words are the ones that stood there at the first report.
  const groups = new Map<string, Group>(); const chats: any[] = [];
  for (const x of rows) {
    if (x.what === 'chat' || !isThing(x.what)) { chats.push(x); continue; }
    const key = `${x.what}:${x.thing_id}`;
    const g: Group = groups.get(key) ?? { key, what: x.what, id: x.thing_id, author: x.target?.full_name || '—', authorId: x.target_id, body: x.copy ?? '', photos: ourPhotos(x.photos), link: x.link, reports: [] };
    g.reports.push({ id: x.id, kind: x.kind, words: x.body ?? '', name: x.reporter?.full_name || '—', at: x.created_at });
    groups.set(key, g);
  }
  const talk = cut(chats, n); const { list, more } = cut([...groups.values()].sort((a, b) => b.reports.length - a.reports.length), Math.max(0, n - talk.list.length));
  await Promise.all([
    // Which of them are still there: one question per kind of record; when one fails, nothing is said about that kind.
    ...[...new Set(list.map((g) => g.what))].map(async (what) => {
      const of = list.filter((g) => g.what === what);
      const { data, error } = await sb.from(THING_TABLE[what]).select(STANDS[what] ?? 'id').in('id', of.map((g) => g.id));
      if (!error) {
        const there = new Map(((data ?? []) as any[]).map((x) => [String(x.id), x]));
        for (const g of of) { const x = there.get(g.id); g.gone = !x; g.friends = (x?.audience ?? x?.over?.audience) === 'friends'; g.under = Boolean(x && 'over' in x && !x.over && (what !== 'rec' || x.ask_id)); }
      }
    }),
    // The chat of every reported chat, ten at a time; one that could not be read says so on its card.
    (async () => { for (let i = 0; i < talk.list.length; i += 10) await Promise.all(talk.list.slice(i, i + 10).map(async (r) => { const { data, error } = await sb.rpc('admin_report_chat', { r_id: r.id }); r.log = error ? null : ((data ?? []) as any[]).reverse(); })); })(),
  ]);
  const [about, cos] = await Promise.all([people([...list.map((g) => g.authorId), ...talk.list.flatMap((r) => [r.target_id, r.reporter_id])]), offices(talk.list.map((r) => (officeOf(r) ? r.chat.company.id : null)))]);
  return { groups: { list, more: more || talk.more, n }, chats: talk.list, about, cos };
}
/** What a removed comment, answer or reply stands under, by its link (thing, 0101). When that was removed too, nobody sees the record, also after it
 *  was put back. (A recommendation names its question only in some links: the answer to the press says it then, decide_removed in 0112.) */
const OVER: Partial<Record<Thing, [string, RegExp]>> = { comment: ['posts', /^\/feed\/([0-9a-f-]{36})/], answer: ['questions', /^\/questions\/([0-9a-f-]{36})/], reply: ['lounge_posts', /^\/lounge\?id=([0-9a-f-]{36})/], rec: ['neighbor_asks', /^\/neighbors\/([0-9a-f-]{36})/] };
const overId = (r: any): string | undefined => OVER[r.what as Thing]?.[1].exec(r.link ?? '')?.[1];
/** Removed records: the ones whose writer asks to look again, or all of them, the newest first. */
export async function removedThings(which: 'again' | 'all', ask?: string): Promise<Cards<any>> {
  const n = howMany(ask), sb = await supabaseServer(); const q = sb.from('removed_things').select(REMOVED);
  const got = cut((read(which === 'again' ? await q.not('objection', 'is', null).is('decision', null).order('objected_at').limit(n + 1) : await q.or('objection.is.null,decision.not.is.null').order('created_at', { ascending: false }).limit(n + 1)) ?? []) as any[], n);
  // whose writer has closed the account: nobody would answer for it any more, so it is not put back (decide_removed, 0112)
  const ids = [...new Set(got.list.map((r) => r.author_id as string | null).filter((x): x is string => Boolean(x)))];
  const kinds = (Object.keys(OVER) as Thing[]).map((k) => ({ k, over: [...new Set(got.list.filter((r) => r.what === k).map(overId).filter((x): x is string => Boolean(x)))] })).filter((x) => x.over.length);
  // put back: is it still there, and was it removed once more (the newer card may stand in the other list)
  const back = got.list.filter((r) => r.decision === 'back');
  const [shut, { lost, unread }, newer, ...stand] = await Promise.all([ids.length ? sb.rpc('closed_people', { ids }).then((r) => extra(r) as string[] | null) : null, goneSince(sb, back),
    back.length ? sb.from('removed_things').select('what, thing_id, created_at').in('thing_id', back.map((r) => r.thing_id)).then((r) => extra(r) as any[] | null) : [],
    ...kinds.map(({ k, over }) => sb.from(OVER[k]![0]).select('id').in('id', over).then((r) => extra(r) as { id: string }[] | null))]);
  const closed = new Set(shut ?? []), there = new Map(kinds.map(({ k }, i) => [k, stand[i] && new Set(stand[i]!.map((x) => x.id))]));
  for (const r of got.list) { const of = there.get(r.what), over = overId(r); r.closed = closed.has(r.author_id); r.under = Boolean(of && over && !of.has(over)); // (not read: nothing is said)
    r.again = (newer ?? got.list).some((x) => x.what === r.what && x.thing_id === r.thing_id && Date.parse(x.created_at) > Date.parse(r.created_at)); // put back, and removed once more later: the newer card says how it stands
    r.lost = Boolean(newer) && lost.has(`${r.what}:${r.thing_id}`);
    r.unsure = !newer || unread.has(r.what) || Boolean(over && of === null); } // (the database did not say all of it: the card says no more than what was decided)
  return { ...got, n };
}

/** The reasons as the form of a chat words them (app/messages/[id]). */
const CHAT_WHY: Record<string, string> = { rude: 'Insults or threats', spam: 'Advertising or spam', scam: 'Asks for money, gift cards or codes', unsafe: 'Unsafe behavior', other: 'Something else' };
type Say = { tr: T; lang: Lang };
/** What a screen reader hears with a button of a card: what the record is, whose, and its first words (one person may have several there). */
const heard = (what: string, whose: string, body?: string | null) => { const b = [...(body ?? '').trim().replace(/\s+/g, ' ')]; return [what, whose, b.length > 0 && `“${b.length > 40 ? `${b.slice(0, 40).join('').replace(/\s+\S*$/, '')}…` : b.join('')}”`].filter(Boolean).join(', '); };
/** What a removed record is, and whose. (closed photos: it was a post for friends; without photos nothing says who read it) */
const named = (r: any, tr: T): [string, string] => [tr(isThing(r.what) ? thingSay(r.what, (r.photos ?? []).some((u: string) => u.startsWith(CLOSED)) || undefined).name : 'A post or a comment'), shownName(r.author?.full_name, tr, '—')];
const Head = ({ r, tr, lang }: { r: any } & Say) => { const [what, whose] = named(r, tr); return <span><b>{what}</b> · {whose} <span className="mu xs">· {dateLabel(r.created_at, lang)}</span></span>; };

/** Before the press: putting it back shows it to nobody as long as what it stood under is removed. */
const UnderSay = ({ tr }: { tr: T }) => <span className="mu sm">{tr('What this stood under is removed too. Put back, it is seen only when that is back as well.')}</span>;
/** "Reports from people" on /admin: chats and records, each with what can be decided about it. */
export function Reports({ d, tr, lang }: { d: OpenReports } & Say) {
  return (<>
    {d.chats.map((r) => {
      const office = officeOf(r), from = shownName(r.reporter?.full_name, tr, '—'), to = office ?? shownName(r.target?.full_name, tr, '—');
      const side = r.chat?.company && !r.chat.pro_id ? { side: office ? 'other' : 'reporter', name: r.chat.company.name as string } : null; // (a chat with an office: several people write for it)
      const of = tr('From {a} about {b}', { a: from, b: to });
      return (
        <article key={r.id} className="card formcard rep-card">
          <span><b>{tr('Chat')}: {tr(CHAT_WHY[r.kind] ?? reasonSay(r.kind))}</b> <span className="mu xs">· {dateLabel(r.created_at, lang)}</span><br /><span className="sm">{of}</span></span>
          {r.body && <span className="rep-text" lang={textLang(r.body)}>{r.body}</span>}
          <ChatLog rows={r.log} who={{ reporter: from, other: to }} office={side} about={['other']} label={tr('The chat')} tr={tr} lang={lang} />
          <ActionForm action={closeChatReport} draft={`adm_chat_${r.id}`} className="list" who={of}><input type="hidden" name="id" value={r.id} />
            {d.about.get(r.reporter_id)?.gone && <span className="mu xs">{tr('The one who sent the report has closed the account: nobody reads the answer, it stays in the journal.')}</span>}
            <label className="f">{d.about.get(r.reporter_id)?.gone ? tr('Your answer') : tr('Your answer to {name}', { name: from })}<textarea className="inp" name="words" rows={3} minLength={5} maxLength={500} required /></label>
            <button className="btn" aria-label={`${tr('Send the answer and close the report')}: ${of}`}>{tr('Send the answer and close the report')}</button></ActionForm>
          <PersonTools p={office ? d.cos.get(r.chat.company.id) : d.about.get(r.target_id)} at="reports" tr={tr} />
        </article>);
    })}
    {d.groups.list.map((g) => { const what = tr(thingSay(g.what, g.friends).name), whose = shownName(g.author, tr, '—'), of = heard(what, whose, g.body); return (
      <article key={g.key} className="card formcard rep-card">
        <span><b>{what}</b> · {whose} {g.reports.length > 1 && <span className="badge e">{tr('Reported by {n} people', { n: g.reports.length })}</span>}{g.link && !g.gone && !g.under && <><br /><Link className="tap sm" href={g.link} target="_blank" aria-label={`${tr('Open it')}: ${of}`}>{tr('Open it')} ↗</Link></>}</span>
        {g.body && <blockquote className="rep-text rep-was" lang={textLang(g.body)}>{g.body}</blockquote>}
        <PhotoGrid photos={g.photos} tr={tr} />
        <ModerateThing what={g.what} id={g.id} reports={g.reports} gone={g.gone} under={g.under} nobody={d.about.get(g.authorId)?.gone} who={of} tr={tr} lang={lang} />
        <PersonTools p={d.about.get(g.authorId)} at="reports" tr={tr} />
      </article>); })}</>);
}

/** The second look at a removed record. */
export function Again({ list, tr, lang }: { list: any[] } & Say) {
  return (<>{list.map((r) => { const of = heard(...named(r, tr), r.body); return (
    <article key={r.id} className="card formcard rep-card">
      <Head r={r} tr={tr} lang={lang} />
      {r.body && <blockquote className="rep-text rep-was" lang={textLang(r.body)}>{r.body}</blockquote>}
      <PhotoGrid photos={ourPhotos(r.photos)} tr={tr} />
      <span className="sm"><b>{tr('Why:')}</b> {tr(reasonSay(r.reason))}{r.words && <> <span className="rep-text" lang={textLang(r.words)}>{tr('“{q}”', { q: r.words })}</span></>}</span>
      <span className="note sm"><b>{tr('The writer says:')}</b> <span className="rep-text" lang={textLang(r.objection)}>{r.objection}</span></span>
      {!r.closed && <ActionForm action={putBack} draft={`adm_back_${r.id}`} className="list" keep who={of}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="was" value="none" />
        <label className="f">{tr('Your answer to the writer (optional)')}<textarea className="inp" name="words" maxLength={500} style={{ minHeight: 56 }} /></label>
        {r.under && <UnderSay tr={tr} />}
        <button className="btn" style={{ alignSelf: 'flex-start' }} aria-label={`${tr('Put it back on the site')}: ${of}`}>{tr('Put it back on the site')}</button></ActionForm>}
      <ActionForm action={staysRemoved} draft={`adm_stays_${r.id}`} className="list" keep who={of}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="was" value="none" />
        <label className="f">{tr('Why it stays removed (the writer will see it)')}<textarea className="inp" name="words" maxLength={500} required style={{ minHeight: 56 }} /></label>
        <button className="btn ghost" style={{ alignSelf: 'flex-start' }} aria-label={`${tr('It stays removed')}: ${of}`}>{tr('It stays removed')}</button></ActionForm>
    </article>); })}</>);
}

/** What was removed: it can be put back any time. */
export function Removed({ list, tr, lang }: { list: any[] } & Say) {
  return (<>{list.map((r) => { const of = heard(...named(r, tr), r.body); return (
    <article key={r.id} className="card formcard rep-card">
      <Head r={r} tr={tr} lang={lang} />
      {r.body && <blockquote className="rep-text rep-was" lang={textLang(r.body)}>{r.body}</blockquote>}
      <span className="sm"><b>{tr('Why:')}</b> {tr(reasonSay(r.reason))}{r.words && <> <span className="rep-text" lang={textLang(r.words)}>{tr('“{q}”', { q: r.words })}</span></>}</span>
      {r.decision === 'back' ? r.again ? <span className="mu sm">{tr('Put back, and later removed once more: see its newer card.')}</span> : r.lost ? <span className="mu sm">{tr(goesWith(r.what) ? 'Put back. It has been deleted since.' : 'Put back. The writer has deleted it since.')}</span> : r.under ? <span className="mu sm">{tr('Allowed again, but nobody sees it now: what it stood under is removed.')}</span> : <span className={`badge ${r.unsure ? 'n' : 'ok'}`}>{tr(r.unsure ? 'Allowed again' : 'Back on the site')}</span> : r.closed ? <span className="mu sm">{tr('The writer’s account is closed, so it cannot be put back: nobody would answer for it.')}</span>
        : <ActionForm action={putBack} keep><input type="hidden" name="id" value={r.id} /><input type="hidden" name="was" value={r.decision ?? 'none'} />{r.under && <UnderSay tr={tr} />}<button className="btn ghost sm" aria-label={`${tr('Put it back on the site')}: ${of}`}>{tr('Put it back on the site')}</button></ActionForm>}
    </article>); })}</>);
}
