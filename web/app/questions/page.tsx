import Link from 'next/link';
import ActionForm from '@/components/ActionForm';
import Ago from '@/components/Ago';
import AskTitle from '@/components/AskTitle';
import DangerWatch from '@/components/DangerWatch';
import Fold from '@/components/Fold';
import MoreLink from '@/components/MoreLink';
import OpenText from '@/components/OpenText';
import RulesLine from '@/components/RulesLine';
import PhotoPicker from '@/components/PhotoPicker';
import { askQuestion } from '@/app/community/actions';
import { getMe } from '@/lib/auth';
import { CITIES } from '@/lib/areas';
import { TRADES, type Trade, TRADE_KEYS } from '@/lib/catalog';
import { listQuestions, waitingCount } from '@/lib/community';
import { getLang, getT, titled } from '@/lib/i18n';
import { FORMS, nForm, nWord } from '@/lib/i18n-base';
import { cut, howMany, moreHref } from '@/lib/more';
import { notesSeen, notesTo } from '@/lib/notes-seen';
import { shownName } from '@/lib/shown-name';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';

export const generateMetadata = titled('Questions');
export const dynamic = 'force-dynamic';
type Show = 'all' | 'open' | 'mine' | 'trade';

/** Questions to checked pros: read, search among the answered ones while typing, ask. The only place to ask one. */
export default async function Questions({ searchParams }: { searchParams: Promise<{ trade?: string; show?: string; q?: string; n?: string; /** "Ask a question" was pressed elsewhere: the form is open */ ask?: string }> }) {
  const sp = await searchParams; const tr = await getT(); const lang = await getLang(); const me = await getMe();
  const answers = me?.pro?.status === 'verified'; // may answer: the ones of their trade that wait are one tap away
  const show: Show = sp.show === 'mine' && me ? 'mine' : sp.show === 'open' ? 'open' : sp.show === 'trade' && answers ? 'trade' : 'all';
  const trade = show !== 'trade' && sp.trade && Object.hasOwn(TRADES, sp.trade) ? (sp.trade as Trade) : null; const n = howMany(sp.n);
  // The daily note leads to the questions of my trade: with them on the page, it is read.
  const sb = show === 'trade' && me ? await supabaseServer() : null, daily = '/questions?show=trade', notes = sb ? await notesTo(sb, me!.id, daily) : [];
  const [rows, waiting] = await Promise.all([listQuestions({ trade, mine: show === 'mine', unanswered: show === 'open', waiting: show === 'trade' }, n + 1), answers ? waitingCount() : 0]);
  const { list, more } = cut(rows, n);
  if (sb) await notesSeen(sb, daily, notes);
  const params = (p: { trade?: string | null; show?: Show }) => { const s = p.show ?? show; return { trade: s === 'trade' ? null : p.trade !== undefined ? p.trade : trade, show: s === 'all' ? null : s }; };
  const href = (p: { trade?: string | null; show?: Show }) => { const q = new URLSearchParams(Object.entries(params(p)).filter((x): x is [string, string] => Boolean(x[1]))); return `/questions${q.size ? `?${q}` : ''}`; };
  const none = !list.length, bare = show === 'all' && !trade; // nobody has asked anything yet: the form is all there is
  return (
    <section className="sec pad soc"><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow">{tr('Free answers from verified pros')}</div>
      <h1 className="pt">{tr('Questions')}</h1>
      <p className="mu soc-why">{tr('Not sure what is wrong or what it should cost? Ask here. Only verified local pros can answer, and you pick the most helpful answer.')}</p>
      {!isLive() && <p className="note">{tr('Demo mode: questions turn on when the database is connected.')}</p>}

      {me ? <Fold label={tr('Ask a question')} className="askbox" id="ask" open={(none && bare) || Boolean(sp.q) || sp.ask === '1'}>
        <ActionForm action={askQuestion} className="card formcard" at={`/questions?${new URLSearchParams({ ask: '1', ...(trade && { trade }), ...(sp.q && { q: sp.q.slice(0, 140) }) })}`}>
          <AskTitle start={sp.q?.slice(0, 140)} />
          <textarea className="inp eg" name="body" maxLength={2000} placeholder={tr('Details: what happens, since when, how old is the house or the appliance.')} aria-label={tr('Details')} />
          <DangerWatch names="title body" />
          <OpenText names="title body" say="Do not post your address, phone or other private details. Up to 5 questions a day." />
          <div className="chips">
            <select className="inp" name="trade" defaultValue={trade ?? ''} style={{ width: 'auto' }} aria-label={tr('Trade')}>
              <option value="">{tr('Any trade')}</option>
              {TRADE_KEYS.map((t) => <option key={t} value={t}>{tr(TRADES[t].name)}</option>)}
            </select>
            <select className="inp" name="city" defaultValue="" style={{ width: 'auto' }} aria-label={tr('City')}>
              <option value="">{tr('City (optional)')}</option>
              {CITIES.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
            </select>
          </div>
          <PhotoPicker name="q_photo" prefix="question" max={4} label={tr('Add photos')} />
          {/* Public vs private (audit p8): say who reads this, and offer the private way. */}
          <p className="mu xs" style={{ margin: 0 }}>👁 {tr('Everyone on NovaFides can read this question and the answers.')} <Link href="/ask">{tr('Need a private answer? Send a request to pros you choose')} →</Link></p>
          <button className="btn" style={{ alignSelf: 'flex-start' }}>{tr('Post the question')}</button>
        </ActionForm>
      </Fold>
        : <p className="soc-in"><Link className="btn" href={`/login?next=${encodeURIComponent(`/questions?${new URLSearchParams({ ask: '1', ...(trade ? { trade } : {}), ...(sp.q ? { q: sp.q.slice(0, 140) } : {}) })}`)}`}>{tr('Ask a question')}</Link> <span className="mu xs">{tr('Sign in to ask a question. It is free.')}</span></p>}

      <nav className="chips" style={{ margin: show === 'trade' ? '14px 0' : '14px 0 8px' }} aria-label={tr('Which questions')}>
        <Link className="chip" aria-current={show === 'all' ? 'true' : undefined} href={href({ show: 'all' })}>{tr('All')}</Link>
        {answers && <Link className="chip" aria-current={show === 'trade' ? 'true' : undefined} href="/questions?show=trade">{tr('Waiting in my trade')} ({waiting})</Link>}
        <Link className="chip" aria-current={show === 'open' ? 'true' : undefined} href={href({ show: 'open' })}>{tr('Waiting for an answer')}</Link>
        {me && <Link className="chip" aria-current={show === 'mine' ? 'true' : undefined} href={href({ show: 'mine' })}>{tr('My questions')}</Link>}
      </nav>
      {show !== 'trade' && <nav className="chips" style={{ marginBottom: 14 }} aria-label={tr('Trade')}>
        <Link className="chip" aria-current={!trade ? 'true' : undefined} href={href({ trade: null })}>{tr('All trades')}</Link>
        {TRADE_KEYS.map((t) => <Link key={t} className="chip" aria-current={trade === t ? 'true' : undefined} href={href({ trade: t })}>{tr(TRADES[t].name)}</Link>)}
      </nav>}

      <div className="list" id="records">
        {list.map((q) => (
          <Link key={q.id} href={`/questions/${q.id}`} className="card qrow">
            <span className="qcount" aria-label={nForm(q.answers, lang, FORMS.answers)}><b className="num">{q.answers}</b><small>{nWord(q.answers, lang, FORMS.answers)}</small></span>
            <span style={{ minWidth: 0 }}>
              <b>{q.title}</b>{q.bestId && <span className="badge ok" style={{ marginLeft: 8 }}>✓ {tr('Solved')}</span>}
              <br /><span className="mu xs">{shownName(q.name, tr)} · {q.trade ? tr(TRADES[q.trade as Trade].name) + ' · ' : ''}{q.city ? q.city + ' · ' : ''}<Ago at={q.createdAt} lang={lang} /></span>
            </span>
          </Link>
        ))}
        {isLive() && none && <div className="card empty">{show === 'trade' ? <>{tr('No question in your trade waits for an answer.')} <Link href="/questions">{tr('All questions')}</Link></>
          : show === 'open' ? <>{tr('No question waits for an answer here.')} <Link href={href({ show: 'all', trade: null })}>{tr('All questions')}</Link></>
          : show === 'mine' ? <>{tr('You have not asked anything yet.')} <Link href="/questions?ask=1">{tr('Ask a question')}</Link></>
          : trade ? <>{tr('No questions here yet. Be the first to ask.')} <Link href={href({ trade: null })}>{tr('All trades')}</Link></>
          : <>{tr('No questions here yet. Be the first to ask.')} {!me && <Link href="/login?next=/questions%3Fask%3D1">{tr('Ask a question')}</Link>}</>}</div>}
      </div>
      <MoreLink href={moreHref('/questions', params({}), n)} more={more} n={list.length} />
      {/* a name instead of an answer: that one is asked of neighbors (pros answer here) */}
      {!me?.pro && !me?.companies.length && <p className="mu sm">{tr('Need a name, not an answer?')} <Link className="tap" href="/neighbors?ask=1">🏘 {tr('Ask your neighbors whom they recommend')} →</Link></p>}
      <RulesLine tr={tr} />
    </div></section>
  );
}
