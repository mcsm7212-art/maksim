import Link from 'next/link';
import { closeChatReport, putBack, staysRemoved } from '@/app/admin/actions';
import type { Lang, T } from '@/lib/i18n-base';
import { ourPhotos } from '@/lib/photos';
import { supabaseServer } from '@/lib/supabase/server';
import { isThing, reasonSay, THING_SAY, type Thing } from '@/lib/things';
import { dateLabel } from '@/lib/time';
import ActionForm from './ActionForm';
import ModerateThing, { type ThingReport } from './ModerateThing';
import PhotoGrid from './PhotoGrid';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Group = { key: string; what: Thing; id: string; author: string; authorId: string; body: string; photos: string[]; link: string | null; reports: ThingReport[]; /** the writer deleted it meanwhile */ gone?: boolean };
const TABLE: Record<Thing, string> = { post: 'posts', comment: 'post_comments', question: 'questions', answer: 'answers', lounge: 'lounge_posts', reply: 'lounge_replies', project: 'client_projects', ask: 'neighbor_asks', rec: 'neighbor_recs' };
export type OpenReports = { groups: Group[]; chats: any[]; again: any[]; removed: any[]; failed: boolean };

/** Everything people reported and what was removed, for the owner of the site: read once for the page and its counts. */
export async function openReports(): Promise<OpenReports> {
  const sb = await supabaseServer();
  const REMOVED = 'id, what, thing_id, link, body, photos, reason, words, objection, objected_at, decision, answer, decided_at, created_at, author:profiles!removed_things_author_id_fkey(full_name)';
  const [r, again, removed] = await Promise.all([
    sb.from('user_reports').select('id, what, thing_id, kind, body, copy, photos, link, created_at, target_id, reporter:profiles!user_reports_reporter_id_fkey(full_name), target:profiles!user_reports_target_id_fkey(full_name)').eq('status', 'open').order('created_at').limit(1000),
    sb.from('removed_things').select(REMOVED).not('objection', 'is', null).is('decision', null).order('objected_at').limit(200),
    sb.from('removed_things').select(REMOVED).order('created_at', { ascending: false }).limit(30),
  ]);
  // Ten people report one comment: one card with ten lines. The words are the ones that stood there at the first report.
  const groups = new Map<string, Group>(); const chats: any[] = [];
  for (const x of (r.data ?? []) as any[]) {
    if (x.what === 'chat' || !isThing(x.what)) { chats.push(x); continue; }
    const key = `${x.what}:${x.thing_id}`;
    const g: Group = groups.get(key) ?? { key, what: x.what, id: x.thing_id, author: x.target?.full_name || '—', authorId: x.target_id, body: x.copy ?? '', photos: ourPhotos(x.photos), link: x.link, reports: [] };
    g.reports.push({ id: x.id, kind: x.kind, words: x.body ?? '', name: x.reporter?.full_name || '—', at: x.created_at });
    groups.set(key, g);
  }
  // Which of them are still there: one question per kind of record; when one fails, nothing is said about that kind.
  const list = [...groups.values()];
  await Promise.all([...new Set(list.map((g) => g.what))].map(async (what) => {
    const of = list.filter((g) => g.what === what);
    const { data, error } = await sb.from(TABLE[what]).select('id').in('id', of.map((g) => g.id));
    if (!error) { const there = new Set(((data ?? []) as any[]).map((x) => String(x.id))); for (const g of of) g.gone = !there.has(g.id); }
  }));
  return { groups: list.sort((a, b) => b.reports.length - a.reports.length), chats, again: (again.data ?? []) as any[], removed: ((removed.data ?? []) as any[]).filter((x) => !(x.objection && !x.decision)), failed: Boolean(r.error || again.error || removed.error) };
}

/** "Reports from people" on /admin: one place for records and chats, then the second looks and what was removed. */
export default function AdminReports({ d, tr, lang }: { d: OpenReports; tr: T; lang: Lang }) {
  const Head = ({ what, author, at }: { what: string; author: string; at: string }) => <span><b>{tr(THING_SAY[what as Thing]?.name ?? 'A post or a comment')}</b> · {author} <span className="mu xs">· {dateLabel(at, lang)}</span></span>;
  return (<>
    <h3 id="reports" style={{ marginTop: 28 }}>{tr('Reports from people')} ({d.groups.length + d.chats.length})</h3>
    <p className="mu xs">{tr('What people wrote where others read it, and chats. Remove only what breaks the rules; the writer sees your reason and may ask once to look again.')} <Link href="/rules#community">{tr('Rules for posts and comments')}</Link></p>
    {d.failed && <p className="err" role="alert">{tr('The reports could not be loaded. Reload the page.')}</p>}
    <div className="list">
      {d.groups.map((g) => (
        <div key={g.key} className="card formcard rep-card">
          <span><b>{tr(THING_SAY[g.what].name)}</b> · {g.author} {g.reports.length > 1 && <span className="badge e">{tr('Reported by {n} people', { n: g.reports.length })}</span>}{g.link && !g.gone && <> · <Link className="tap" href={g.link} target="_blank">{tr('Open it')} ↗</Link></>}</span>
          {g.body && <blockquote className="rep-text rep-was">{g.body}</blockquote>}
          <PhotoGrid photos={g.photos} tr={tr} />
          <ModerateThing what={g.what} id={g.id} reports={g.reports} gone={g.gone} tr={tr} lang={lang} />
        </div>))}
      {d.chats.map((r) => (
        <div key={r.id} className="card formcard rep-card">
          <span><b>{tr('Chat')}</b> · {tr(reasonSay(r.kind))} · {r.reporter?.full_name || '—'} → <b>{r.target?.full_name || '—'}</b> <span className="mu xs">· {dateLabel(r.created_at, lang)}</span></span>
          {r.body && <span className="sm rep-text">{r.body}</span>}
          <form action={closeChatReport} className="chips"><input type="hidden" name="id" value={r.id} /><input className="inp" name="resolution" maxLength={500} placeholder={tr('What was decided (for the record)')} aria-label={tr('What was decided (for the record)')} style={{ flex: '1 1 240px' }} /><button className="btn sm">{tr('Close report')}</button></form>
        </div>))}
      {!d.failed && !d.groups.length && !d.chats.length && <div className="card empty">{tr('No open reports.')}</div>}
    </div>

    <h3 id="again" style={{ marginTop: 28 }}>{tr('Writers ask to look again')} ({d.again.length})</h3>
    <div className="list">
      {d.again.map((r) => (
        <div key={r.id} className="card formcard rep-card">
          <Head what={r.what} author={r.author?.full_name || '—'} at={r.created_at} />
          {r.body && <blockquote className="rep-text rep-was">{r.body}</blockquote>}
          <PhotoGrid photos={ourPhotos(r.photos)} tr={tr} />
          <span className="sm"><b>{tr('Why:')}</b> {tr(reasonSay(r.reason))}{r.words && <> <span className="rep-text">“{r.words}”</span></>}</span>
          <span className="sm"><b>{tr('The writer says:')}</b> <span className="rep-text">{r.objection}</span></span>
          <ActionForm action={putBack} className="list" keep><input type="hidden" name="id" value={r.id} />
            <label className="f">{tr('Your answer to the writer (optional)')}<textarea className="inp" name="words" maxLength={500} style={{ minHeight: 56 }} /></label>
            <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Put it back on the site')}</button></ActionForm>
          <ActionForm action={staysRemoved} className="list" keep><input type="hidden" name="id" value={r.id} />
            <label className="f">{tr('Why it stays removed (the writer will see it)')}<textarea className="inp" name="words" maxLength={500} required style={{ minHeight: 56 }} /></label>
            <button className="btn ghost sm" style={{ alignSelf: 'flex-start' }}>{tr('It stays removed')}</button></ActionForm>
        </div>))}
      {!d.again.length && <div className="card empty">{tr('Nobody asked.')}</div>}
    </div>

    <details id="removed" className="rep-removed" style={{ marginTop: 28 }}>
      <summary><h3 style={{ display: 'inline' }}>{tr('Removed posts and comments')} ({d.removed.length})</h3> <span className="mu2" aria-hidden>▾</span></summary>
      <div className="list" style={{ marginTop: 10 }}>
        {d.removed.map((r) => (
          <div key={r.id} className="card formcard rep-card">
            <Head what={r.what} author={r.author?.full_name || '—'} at={r.created_at} />
            {r.body && <blockquote className="rep-text rep-was">{r.body}</blockquote>}
            <span className="sm"><b>{tr('Why:')}</b> {tr(reasonSay(r.reason))}{r.words && <> <span className="rep-text">“{r.words}”</span></>}</span>
            {r.decision === 'back' ? <span className="badge ok">{tr('Back on the site')}</span>
              : <ActionForm action={putBack} keep><input type="hidden" name="id" value={r.id} /><button className="btn ghost sm">{tr('Put it back on the site')}</button></ActionForm>}
          </div>))}
        {!d.removed.length && <div className="card empty">{tr('Nothing was removed.')}</div>}
      </div>
    </details>
  </>);
}
