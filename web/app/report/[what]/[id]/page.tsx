import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import ActionForm from '@/components/ActionForm';
import BlockPerson, { blockSay } from '@/components/BlockPerson';
import ModerateThing, { type ThingReport } from '@/components/ModerateThing';
import PhotoGrid from '@/components/PhotoGrid';
import { PersonTools } from '@/app/admin/Checks';
import { DECIDED, people } from '@/app/admin/data';
import { getMe } from '@/lib/auth';
import { getLang, getT, titled } from '@/lib/i18n';
import { CONTACT_EMAIL } from '@/lib/legal-short';
import { WENT_FIRST } from '@/lib/lost';
import { read } from '@/lib/read';
import { shownName } from '@/lib/shown-name';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { thingOf } from '@/lib/thing-of';
import { isThing, REASONS, REASON_SAY, thingSay } from '@/lib/things';
import { dateLabel } from '@/lib/time';
import { reportThing } from '../../actions';
import ToTop from '../../ToTop';
import { textLang } from '@/lib/text-lang';

export const generateMetadata = titled('Report', { robots: { index: false } });
export const dynamic = 'force-dynamic';

/** Report one record (a post, a comment, a question, an answer, a Lounge post or reply, a client's project, a neighbor's
 *  question or recommendation), and block its writer if you like. The owner of the site gets "Remove" with a reason on the
 *  same page. A neighbor whose name is not shown to me (lib/thing-of.ts) can be reported, not blocked: that would tell who. */
/* eslint-disable @typescript-eslint/no-explicit-any */
export default async function ReportPage({ params, searchParams }: { params: Promise<{ what: string; id: string }>; searchParams: Promise<{ sent?: string; blocked?: string; done?: string }> }) {
  const { what, id } = await params; const sp = await searchParams;
  if (!isLive() || !isThing(what) || !/^[0-9a-f-]{1,36}$/.test(id)) notFound();
  const me = await getMe(); if (!me) redirect(`/login?next=${encodeURIComponent(`/report/${what}/${id}`)}`);
  const sb = await supabaseServer();
  const [tr, lang, t, { data: mine }] = await Promise.all([getT(), getLang(), thingOf(what, id), sb.rpc('my_report', { w: what, i: id })]);
  const say = thingSay(what, t?.friends); const back = t?.link ?? say.home; const writer = shownName(t?.author, tr, 'A neighbor');
  const Page = ({ h, children }: { h: string; children: React.ReactNode }) => (
    <section className="sec pad"><div className="in" style={{ maxWidth: 640 }}>
      <div className="eyebrow"><Link href={say.home}>{tr(say.homeName)}</Link></div>
      <h1 className="pt">{h}</h1>
      {(sp.sent || sp.done) && <ToTop />}
      {children}
    </div></section>);
  const Back = () => <Link className="btn" href={back}>{tr('Go back')}</Link>;

  const admin = me.role === 'admin' && t?.authorId !== me.id;
  const office = me.companies.some((c) => c.role !== 'technician'); // (whom an owner or a manager blocks, the whole office does not hear)
  // One report per person and record. Mine is there already: still open, or decided (then it stayed, or it was put back).
  if (sp.sent || (mine && t && !admin && !sp.done)) return (
    <Page h={tr(sp.sent && sp.sent !== 'before' ? 'Thank you. The report is sent' : 'You have already reported it')}>
      <div className="card formcard" role="status">
        {sp.sent === 'first' && <p style={{ margin: 0 }}>{tr(WENT_FIRST)}</p>}
        <p style={{ margin: 0 }}>{mine === 'closed' && !t ? <>{tr('NovaFides looked at your report. What was decided is in your notifications.')} <Link href="/account/notifications">{tr('Notifications')}</Link></>
          : mine === 'closed' ? <>{tr('NovaFides looked at your report and decided: it stays on the site. If something new happened, write to us:')} <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a></>
          : tr('A person, not a program, looks at it within 3 business days. You will get a note about what was decided. The writer does not learn who reported it.')}</p>
        {sp.blocked && <p style={{ margin: 0 }}>🚫 {tr('The person is blocked. You can unblock them any time:')} <Link href="/account/contact#blocked">{tr('Blocked people')}</Link></p>}
        <div className="chips"><Back /></div>
      </div>
      {/* (after a block the record is not shown to me any more: the list of blocked people opens, with the way back) */}
      {t?.authorId && !sp.blocked && t.authorId !== me.id && <div style={{ marginTop: 12 }}><BlockPerson id={t.authorId} name={writer} blocked={false} back="/account/contact#blocked" go pros={Boolean(me.pro && t.slug)} office={office} tr={tr} className="btn ghost sm" /></div>}
    </Page>);
  // (`before`: the reports were decided in another window, and this press changed nothing: the page as it is now, with that line)
  if (sp.done && sp.done !== 'before') return (
    <Page h={tr(sp.done.startsWith('kept') ? 'It stays on the site' : 'It is removed')}>
      <div className="card formcard" role="status">
        <p style={{ margin: 0 }}>{tr(sp.done === 'kept' ? 'The reports are closed, and the people who sent them got a note.' : sp.done === 'kept-none' ? 'The reports are closed. There was nobody to send a note to.' : sp.done === 'removed-gone' ? 'Nobody sees it now. The writer’s account is closed, so nobody gets a note.' : 'Nobody sees it now. The writer got a note with your reason and may ask once to look again.')}</p>
        <div className="chips"><Link className="btn" href={sp.done.startsWith('kept') ? back : say.home}>{tr('Go back')}</Link><Link className="btn ghost" href="/admin#removed">{tr('Removed posts and comments')}</Link></div>
      </div>
    </Page>);
  if (!t) return (
    <Page h={tr('It is not on the site any more')}>
      <p className="mu">{tr('The writer deleted it, or it was removed already.')}</p><Back />
    </Page>);

  const Record = () => (
    <blockquote className="card rep-what">
      <span className="mu xs">{writer} · {dateLabel(t.createdAt, lang)}</span>
      {t.title && <b lang={textLang(t.title)}>{t.title}</b>}
      {t.body && <span className="rep-text" lang={textLang(t.body)}>{t.body}</span>}
      <PhotoGrid photos={t.photos} tr={tr} />
    </blockquote>);
  if (t.authorId === me.id) return <Page h={tr(say.link)}><Record /><p>{tr(say.own)}</p><Back /></Page>;
  if (admin) {
    const [open, who] = await Promise.all([sb.from('user_reports').select('id, kind, body, created_at, reporter:profiles!user_reports_reporter_id_fkey(full_name)').eq('what', what).eq('thing_id', id).eq('status', 'open').order('created_at'), people([t.authorId])]);
    const reports: ThingReport[] = ((read(open) ?? []) as any[]).map((r) => ({ id: r.id, kind: r.kind, words: r.body ?? '', name: shownName(r.reporter?.full_name, tr, '—'), at: r.created_at }));
    return <Page h={tr(say.remove)}>{sp.done && <p className="note" role="status">{tr(DECIDED)}</p>}<Record /><ModerateThing what={what} id={id} reports={reports} back={`/report/${what}/${id}`} nobody={who.get(t.authorId)?.gone} tr={tr} lang={lang} />
      <PersonTools p={who.get(t.authorId)} at="reports" tr={tr} /></Page>;
  }
  return (
    <Page h={tr(say.link)}>
      <Record />
      <ActionForm action={reportThing} draft={`report_${what}_${id}`} className="card formcard rep-form" keep>
        <input type="hidden" name="what" value={what} /><input type="hidden" name="id" value={id} />
        <fieldset className="rep-why"><legend><b>{tr('What is wrong with it?')}</b></legend>
          {REASONS.map((r) => <label key={r} className="rep-opt"><input type="radio" name="kind" value={r} required /> <span>{tr(REASON_SAY[r])}</span></label>)}
        </fieldset>
        <label className="f">{tr('What is wrong, in a few words (needed for “Something else”)')}<textarea className="inp" name="words" maxLength={1000} style={{ minHeight: 70 }} /></label>
        {t.authorId && <label className="rep-opt rep-block"><input type="checkbox" name="block" value="1" /> <span><b>{tr('Also block {name}', { name: writer })}</b><br /><span className="mu xs">{blockSay(tr, Boolean(me.pro && t.slug), office ? writer : undefined)}</span></span></label>}
        <div className="chips"><button className="btn">{tr('Send the report')}</button><Link className="btn ghost" href={back}>{tr('Go back')}</Link></div>
        <span className="mu xs">{tr('A person, not a program, looks at it within 3 business days. The writer does not learn who reported it.')} <Link href="/rules#community" target="_blank">{tr('Rules for posts and comments')}{'\u00a0'}↗</Link></span>
      </ActionForm>
      <p className="mu xs">{tr('If someone is in danger right now, call 911.')}</p>
    </Page>
  );
}
