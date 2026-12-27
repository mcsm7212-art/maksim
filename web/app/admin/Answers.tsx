import Link from 'next/link';
import ActionForm from '@/components/ActionForm';
import Press from '@/components/Press';
import type { Lang, T } from '@/lib/i18n-base';
import { ANSWER_HOURS, clientGone, PROBLEM_KINDS } from '@/lib/orders';
import { reviewStars, starText } from '@/lib/reviews';
import { dateLabel, sentAt } from '@/lib/time';
import { answerProblem, decideFlagged, decideReport } from './actions';
import { PersonTools } from './Checks';
import type { Person } from './data';
import { ourFile } from '@/lib/photos';
import { shownName } from '@/lib/shown-name';
import { textLang } from '@/lib/text-lang';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Say = { tr: T; lang: Lang };

/** A chat somebody reported, folded: when, who, what, and the photos. The team reads only the chats people reported (admin_problem_chat,
 *  admin_report_chat, 0112). `rows`: null when it could not be read; `who`: the names of its sides, for a writer who has none any more;
 *  `office`: the side that is the office of a company, whose name stands before the person's; `about`: the sides the report is about. */
export function ChatLog({ rows, who, office, about, label, tr, lang }: { rows: any[] | null; who: Record<string, string>; office?: { side: string; name: string } | null; about: string[]; label: string } & Say) {
  const by = (m: any) => m.who === 'auto' ? tr('Automatic') : office && m.who === office.side ? (m.name ? `${office.name} (${m.name})` : office.name) : m.name || who[m.who] || '—';
  if (!rows) return <span className="err xs">{tr('The chat could not be loaded. Reload the page.')}</span>;
  if (!rows.length) return <span className="mu xs">{tr('There are no messages in this chat.')}</span>;
  const all = Number(rows[0].of_all ?? rows.length); // (a long chat: its newest hundred stand here, admin_report_chat in 0112)
  const name = `${label} (${all > rows.length ? tr('the last {n} of {all}', { n: rows.length, all }) : rows.length})`;
  return (
    <details className="admin-chat"><summary className="sm" aria-label={`${name}: ${Object.values(who).join(', ')}`}>💬 {name}</summary>
      <ol className="admin-chat-list">{rows.map((m, k) => <li key={k} className={`xs${about.includes(m.who) ? ' who-client' : ''}`}>
        <span className="mu">{sentAt(m.at, lang)} · {by(m)}:</span> <span className="rep-text" lang={textLang(m.body)}>{m.body}</span>
        {/* a private chat photo opens through the site's own address, which lets admins in (chat_photo_visible) */}
        {ourFile(m.photo_url) && <> <a className="tap" href={m.photo_url} target="_blank" rel="noopener noreferrer">📷 {tr('Photo')}</a></>}</li>)}</ol></details>);
}

/** A problem on an order: who says what, the other side's answer, the chat of the job, and the answer of the team. */
export function Problem({ p, chat, about, tr, lang }: { p: any; chat: any[] | null; about: Person[] } & Say) {
  const b = p.booking ?? {}; const byClient = p.reporter_id === b.client_id, pro = b.pro_name ?? b.company_name ?? '—', client = b.client_name ? shownName(b.client_name, tr) : '—';
  const until = new Date(p.created_at).getTime() + ANSWER_HOURS * 36e5, nobody = p.kind === 'behavior' && byClient && clientGone(b); // (who wrote it has closed the account)
  const of = tr('From {a} about {b}', byClient ? { a: client, b: pro } : { a: p.reporter_id === b.pro_id || !b.company_name ? pro : b.company_name, b: client }); // (somebody else of the company: its office)
  return (
    <article className="card formcard">
      <span><b>{tr(PROBLEM_KINDS[p.kind as keyof typeof PROBLEM_KINDS] ?? p.kind)}</b> <span className="mu xs">· {sentAt(p.created_at, lang)}</span><br />
        <span className="sm">{of}</span><br />
        <Link className="sm tap" href={`/orders/${p.booking_id}`} target="_blank" aria-label={`${tr('Open order')}: ${of}`}>{tr('Open order')} ↗</Link></span>
      <span className="rep-text" lang={textLang(p.body)}>{p.body}</span>
      {/* the other side's answer (48 hours by /rules): the team reads both before it answers */}
      {p.kind !== 'behavior' && (p.answer ? <div className="note"><b className="xs acc-t" style={{ display: 'block' }}>{tr('Answer of the other side')}{p.answered_at ? ` · ${sentAt(p.answered_at, lang)}` : ''}</b><span className="rep-text" lang={textLang(p.answer)}>{p.answer}</span></div>
        : <span className="mu xs">⏳ {!byClient && clientGone(b) ? tr('The client closed the account, so no answer will come from them.') : Date.now() < until ? tr('The other side has not answered yet: it has until {time}.', { time: sentAt(new Date(until).toISOString(), lang) }) : tr('The other side has not answered in 48 hours.')}</span>)}
      {p.kind === 'behavior' && <span className="mu xs">🔒 {tr(nobody ? 'About behavior: only the team sees this report. The person who wrote it has closed the account, so nobody reads your answer: it stays in the journal.' : 'About behavior: only the person who wrote it and the team see this report. Your answer goes to them only.')}</span>}
      {(!chat || chat.length > 0) && <ChatLog rows={chat} who={{ client, pro }} office={b.company_name && { side: 'office', name: tr('{company}, office', { company: b.company_name }) }} about={byClient ? ['pro', 'office'] : ['client']} label={tr('The job’s chat')} tr={tr} lang={lang} />}
      <ActionForm action={answerProblem} draft={`adm_problem_${p.id}`} className="list" who={of}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="seen" value={p.answered_at ?? ''} />
        <label className="f">{tr(nobody ? 'Your answer' : p.kind === 'behavior' ? 'Answer to the person who wrote it (they will see it on the order)' : clientGone(b) ? 'Your answer (only the pro’s side will see it: the client closed the account)' : 'Answer to both sides (they will see it on the order)')}<textarea className="inp" name="resolution" required minLength={5} maxLength={1000} rows={3} /></label>
        <button className="btn" aria-label={`${tr('Send the answer')}: ${of}`}>{tr('Send the answer')}</button>
      </ActionForm>
      {about.map((x) => <PersonTools key={x.page?.id ?? x.id} p={x} at="problems" tr={tr} />)}
    </article>);
}

const REASON: Record<string, string> = { not_a_customer: 'Not about a real job with this pro', extortion: 'Threat or demand for free work or money', abuse: 'Abuse or hate', personal_data: 'Personal data', competitor: 'Competitor', other: 'Other' };
/** The six reasons a review may be hidden for (/rules): being negative is none of them. */
const Reasons = ({ is, tr }: { is?: string; tr: T }) => (
  <fieldset className="rep-why"><legend className="sm"><b>{tr('Which rule does it break?')}</b></legend>
    {Object.entries(REASON).map(([k, l]) => <label key={k} className="rep-opt"><input type="radio" name="why" value={k} defaultChecked={k === is} required /> <span>{tr(l)}</span></label>)}</fieldset>);
const ReviewSay = ({ r, tr, lang }: { r: any } & Say) => (
  <div className="note">★ {starText(reviewStars(r))} <span className="rep-text" lang={textLang(r.body)}>{tr('“{q}”', { q: r.body || tr('(no text)') })}</span><br />
    <span className="mu xs">{shownName(r.author_name, tr)} → <Link className="tap" href={`/pro/${r.pro?.slug}`} target="_blank">{r.pro?.display_name}</Link> · {dateLabel(r.created_at, lang)}</span></div>);

/** Which review is decided about, and whether its writer had corrected it when the page was opened (the database compares it, 0112). */
const Of = ({ r }: { r: any }) => <><input type="hidden" name="review" value={r.id} /><input type="hidden" name="edited" value={r.updated_once ? '1' : '0'} /></>;

/** A review somebody asked to look at: does it break a rule? The one who reported it reads the words. */
export function ReviewReport({ r, author, tr, lang }: { r: any; author?: Person } & Say) {
  const rv = r.review; const from = shownName(r.reporter?.full_name, tr, '—'), of = tr('From {a} about {b}', { a: from, b: shownName(rv.author_name, tr) });
  return (
    <article className="card formcard">
      <ActionForm action={decideReport} draft={`adm_report_${r.id}`} className="list" keep who={of}>
        <input type="hidden" name="id" value={r.id} /><Of r={rv} />
        <span><b>{tr(REASON[r.reason])}</b> <span className="mu xs">· {dateLabel(r.created_at, lang)}</span><br /><span className="sm">{of}</span></span>
        {r.details && <span className="rep-text" lang={textLang(r.details)}>{r.details}</span>}
        <ReviewSay r={rv} tr={tr} lang={lang} />
        <Reasons is={r.reason} tr={tr} />
        <label className="f">{tr('Your answer to {name} (optional)', { name: from })}<textarea className="inp" name="words" rows={2} maxLength={500} /></label>
        <div className="chips"><button className="btn" name="do" value="keep" aria-label={`${tr('Keep review')}: ${of}`}>{tr('Keep review')}</button><button className="btn ghost" name="do" value="hide" aria-label={`${tr('Hide review')}: ${of}`}>{tr('Hide review')}</button></div>
      </ActionForm>
      <PersonTools p={author} at="review-reports" tr={tr} />
    </article>);
}

const WHY: Record<string, string> = { competitor: 'Praises one pro, very low marks to well-rated others', harsh: 'Much lower than other clients give the same pros', praise: 'Much higher than other clients give the same pros' };
/** A review the site itself found strange: it stays visible and counts less until the owner decides. */
export function Flagged({ r, history, tr, lang }: { r: any; history: any[] } & Say) {
  const of = [shownName(r.author_name, tr), r.pro?.display_name].filter(Boolean).join(', ');
  return (
    <article className="card formcard">
      <span><b>{tr(WHY[r.weight_reason] ?? 'Unusual pattern')}</b> <span className="mu xs">· {tr('counts')} {Math.round(Number(r.weight) * 100)}%</span></span>
      <ReviewSay r={r} tr={tr} lang={lang} />
      <span className="sm mu">{tr('All reviews by this author')}: {history.map((h) => `${h.pro?.display_name} ★ ${starText(reviewStars(h))}`).join(' · ')}</span>
      <Press action={decideFlagged} className="chips"><Of r={r} />
        <button className="btn" name="do" value="count" aria-label={`${tr('Count in full')}: ${of}`}>{tr('Count in full')}</button><button className="btn ghost" name="do" value="keep" aria-label={`${tr('Keep reduced')}: ${of}`}>{tr('Keep reduced')}</button></Press>
      <details className="rep-ask"><summary className="btn ghost sm" aria-label={`${tr('Hide (rule broken)')}: ${of}`}>{tr('Hide (rule broken)')}</summary>
        <ActionForm action={decideFlagged} draft={`adm_hide_${r.id}`} className="list" style={{ marginTop: 10 }} keep who={of}><Of r={r} /><input type="hidden" name="do" value="hide" />
          <Reasons tr={tr} />
          <label className="f">{tr('Why, for the journal (needed for “Other”)')}<textarea className="inp" name="words" rows={2} maxLength={500} /></label>
          <button className="btn" aria-label={`${tr('Hide review')}: ${of}`}>{tr('Hide review')}</button></ActionForm></details>
    </article>);
}
