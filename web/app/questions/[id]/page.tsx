import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import ActionForm from '@/components/ActionForm';
import Ago from '@/components/Ago';
import ConfirmStep from '@/components/ConfirmStep';
import DangerNote from '@/components/DangerNote';
import Figure from '@/components/Figure';
import GasAlert from '@/components/GasAlert';
import NoMessages from '@/components/NoMessages';
import NotesOff from '@/components/NotesOff';
import OpenText from '@/components/OpenText';
import PhotoGrid from '@/components/PhotoGrid';
import Press from '@/components/Press';
import ProFacts from '@/components/ProFacts';
import ReportLink from '@/components/ReportLink';
import { answerQuestion, deleteAnswer, deleteQuestion, markBest, voteAnswer } from '@/app/community/actions';
import { openChat } from '@/app/messages/actions';
import { getMe } from '@/lib/auth';
import { navKind } from '@/lib/mode';
import { TRADES, type Trade } from '@/lib/catalog';
import { getQuestion } from '@/lib/community';
import { worstDanger } from '@/lib/danger';
import { callName } from '@/lib/display-name';
import { getLang, getT } from '@/lib/i18n';
import { FORMS, nForm } from '@/lib/i18n-base';
import { notesOff } from '@/lib/notes-off';
import { notesSeen, notesTo } from '@/lib/notes-seen';
import { shownName } from '@/lib/shown-name';
import { closedToMe } from '@/lib/social';
import { supabaseServer } from '@/lib/supabase/server';
import { textLang } from '@/lib/text-lang';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ id: string }> };
/** First the person's notes that lead here, then the question with its answers, once for the tab's title and the page: an answer
 *  written while the page opens keeps its note. */
const load = cache(async (id: string) => {
  const me = await getMe(), sb = me && await supabaseServer(), notes = sb ? await notesTo(sb, me.id, `/questions/${id}`) : [];
  return { me, sb, notes, data: await getQuestion(id) };
});

/** The tab and a shared link say what was asked. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { data } = await load((await params).id); if (!data) notFound();
  const title = data.q.title, description = (data.q.body || data.answers[0]?.body || title).replace(/\s+/g, ' ').slice(0, 300);
  return { title, description, openGraph: { type: 'article', title, description, images: ['/og.png'] } };
}

export default async function Question({ params }: Props) {
  const { id } = await params; const [{ me, sb, notes, data }, tr, lang] = await Promise.all([load(id), getT(), getLang()]);
  if (sb) await notesSeen(sb, `/questions/${id}`, notes); // the notes that lead here are read, also when it is gone
  if (!data) notFound();
  const { q, answers } = data;
  const kind = await navKind(me), hiring = kind === 'client' || kind === 'guest';
  const mineQ = me?.id === q.userId; const admin = me?.role === 'admin';
  const risk = worstDanger(q.title, q.body); // a gas smell, fire or a burst pipe: what to do first stands above everything
  // my question without an answer: does any checked pro here do this trade, except me? (an addition: a list that did not come says nothing)
  const checked = mineQ && !answers.length && q.trade && sb ? (await sb.from('pros').select('id').eq('status', 'verified').eq('is_demo', false).eq('trade', q.trade).limit(2)).data : null;
  const nobody = checked?.every((p) => p.id === me!.id) ?? false, alone = nobody && checked!.length > 0;
  const mute = mineQ && !answers.length && await notesOff(me!.id, 'answers');
  const canAnswer = kind === 'pro' && me?.pro?.status === 'verified' && !answers.some((a) => a.proId === me.id) && !mineQ;
  const { chat: closed } = await closedToMe(answers.map((a) => a.proId)); // for another pro only: a client can always write
  return (
    <section className="sec pad soc"><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow"><Link className="tap" href="/questions">← {tr('Questions')}</Link></div>
      {risk === 'gas' ? <GasAlert t={tr} compact /> : risk ? <DangerNote t={tr} kind={risk} compact /> : null}
      <h1 className="pt rec-h" lang={textLang(q.title)}>{q.title}</h1>
      <div className="mu xs">{shownName(q.name, tr)} · {q.trade ? tr(TRADES[q.trade as Trade].name) + ' · ' : ''}{q.city ? q.city + ' · ' : ''}<Ago at={q.createdAt} lang={lang} />{!mineQ && <> · <ReportLink what="question" id={q.id} tr={tr} admin={admin} /></>}</div>
      {q.body && <p lang={textLang(q.body)} style={{ whiteSpace: 'pre-wrap' }}>{q.body}</p>}
      {q.photos.length > 0 && <div className="q-photos"><PhotoGrid photos={q.photos} tr={tr} /></div>}
      {mineQ && <ConfirmStep act={deleteQuestion} fields={{ id: q.id }} label={tr('Delete question')} ask={tr('Delete this question?')} note={tr('The answers go too. This cannot be undone.')} yes={tr('Yes, delete')} className="btn ghost sm" />}

      <h2 className="h3" style={{ marginTop: 26 }}>{nForm(answers.length, lang, FORMS.answers)}</h2>
      <div className="list">
        {answers.map((a) => (
          <article key={a.id} id={`a-${a.id}`} className={`card ans${a.id === q.bestId ? ' best' : ''}`} style={{ ['--acc' as string]: a.pro?.accent }}>
            {a.pro ? <Link href={`/${a.pro.slug}`} className="post-ava"><Figure name={a.name} accent={a.pro.accent} photo={a.pro.photoUrl} /></Link> : <span className="post-ava" />}
            <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {/* Who answers: what they do and where, the license they work under and the reviews. No green "verified" mark: every
                  answer here comes from a checked pro, and beside a pro without a license it read as a license. */}
              <span className="ans-who"><span>{a.pro ? <Link className="tap" href={`/${a.pro.slug}`}><b>{a.name}</b></Link> : <b>{shownName(a.name, tr)}</b>}
                {a.id === q.bestId && <span className="badge ok" style={{ marginLeft: 6 }}>★ {tr('Best answer')}</span>}</span>
                {((when) => (a.pro ? <ProFacts p={a.pro} tr={tr} lang={lang} after={when} /> : <span className="mu xs">{when}</span>))(<><Ago at={a.createdAt} lang={lang} />{me?.id !== a.proId && <> · <ReportLink what="answer" id={a.id} tr={tr} admin={admin} /></>}</>)}</span>
              <p lang={textLang(a.body)} style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{a.body}</p>
              <div className="chips" style={{ alignItems: 'center' }}>
                {me && me.id !== a.proId
                  ? <ActionForm action={voteAnswer} className="vote-form"><input type="hidden" name="question" value={q.id} /><input type="hidden" name="id" value={a.id} /><input type="hidden" name="on" value={a.voted ? '0' : '1'} />
                      <button className={`btn sm ${a.voted ? '' : 'ghost'}`} aria-pressed={a.voted} title={tr('Helpful')}>▲ {tr('Helpful')} · {a.votes}</button></ActionForm>
                  : <span className="mu xs">▲ {a.votes}</span>}
                {mineQ && <ActionForm action={markBest} className="vote-form"><input type="hidden" name="question" value={q.id} /><input type="hidden" name="id" value={a.id === q.bestId ? '' : a.id} />
                  <button className="btn ghost sm">{a.id === q.bestId ? tr('Unmark best') : `★ ${tr('Best answer')}`}</button></ActionForm>}
                {kind !== 'company' && a.pro && me?.id !== a.proId && <>
                  {hiring && a.pro.open && <Link className="btn ghost sm" href={`/book?pro=${a.pro.slug}`}>{tr('Book {name}', { name: callName(a.name) })}</Link>}
                  {closed.has(a.proId) ? <NoMessages tr={tr} /> : <Press action={openChat} nav><input type="hidden" name="pro" value={a.pro.slug} /><button className="btn ghost sm">{tr('Message')}</button></Press>}
                </>}
                {kind === 'pro' && me?.id === a.proId && <ConfirmStep act={deleteAnswer} fields={{ question: q.id, id: String(a.id) }} label={tr('Delete')} ask={tr('Delete this answer?')} note={tr('Its votes go too. This cannot be undone.')} yes={tr('Yes, delete')} className="btn ghost sm" />}
              </div>
            </div>
          </article>
        ))}
        {!answers.length && <div className="card empty">{tr(alone ? 'No answers yet. Besides you, no checked pro of this trade is here yet. Your question waits: when one joins, the site shows it to them.' : nobody ? 'No answers yet. No checked pro of this trade is here yet. Your question waits: when one joins, the site shows it to them.' : mineQ ? (mute ? 'No answers yet. Local pros will see your question and reply here.' : 'No answers yet. Local pros will see your question and reply here; you will get a notification.') : 'No answers yet.')}{mute && !nobody && <> <NotesOff tr={tr} /></>}</div>}
      </div>

      {canAnswer && <ActionForm action={answerQuestion} draft={`qa_${q.id}`} className="card formcard" style={{ marginTop: 16 }}>
        <b>{tr('Your answer')}</b><input type="hidden" name="question" value={q.id} />
        <textarea className="inp" name="body" aria-label={tr('Your answer')} maxLength={2000} required style={{ minHeight: 110 }} placeholder={tr('Explain what it likely is, what to check safely, and what a fix usually costs. Clients can book you right from your answer.')} />
        <OpenText />
        <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Post answer')}</button>
      </ActionForm>}
      {kind === 'pro' && me?.pro && me.pro.status !== 'verified' && <p className="mu sm">{tr('You can answer once your profile is verified.')}</p>}
      {kind === 'client' && !mineQ && <p className="mu sm qa-who">{tr('Only pros approved by NovaFides answer here, so every answer comes from someone who does this work. Have the same problem? Vote ▲ for the answer that helped, or ask your own question.')} <Link className="tap" href="/questions?ask=1">{tr('Ask a question')}</Link></p>}
      {!me && <p className="mu sm"><Link href={`/login?next=/questions/${q.id}`}>{tr('Sign in')}</Link> {tr('to vote for helpful answers.')}</p>}
    </div></section>
  );
}
