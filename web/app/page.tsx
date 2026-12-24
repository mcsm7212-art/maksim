/* eslint-disable @next/next/no-img-element */
import Link from 'next/link';
import Figure from '@/components/Figure';
import House from '@/components/house/House';
import Icon from '@/components/Icon';
import SearchBox from '@/components/SearchBox';
import TradeStart from '@/components/TradeStart';
import { getMe } from '@/lib/auth';
import { TRADES, TRADE_KEYS } from '@/lib/catalog';
import { listQuestions } from '@/lib/community';
import { showDemo } from '@/lib/demo-view';
import { homeCounts } from '@/lib/home-counts';
import { houseGuideNames, houseLabels, houseRoom, houseRoomNames, HOUSE_FIRST } from '@/lib/house';
import { getLang, getT } from '@/lib/i18n';
import { getLoc } from '@/lib/loc';
import { navKind } from '@/lib/mode';
import { clientOpenCount } from '@/lib/order-count';
import { bookAgainHref } from '@/lib/orders';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { dateLabel } from '@/lib/time';
import { unread } from '@/lib/unread';
import { visionEnabled } from '@/lib/vision';

/**
 * The client's home page. Three ways to a pro, and nothing else to decide here: the search (a problem, or a pro or a
 * company by name), straight to the best of a trade (companies or independent pros), and the house picture (tap a
 * thing, tap what is wrong). No pros, no photos of their work, no prices and nothing about licenses on this page: they
 * are in the lists and on the profiles (the owner's rules, 24 Dec 2026).
 */
export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams; const t = await getT(); const lang = await getLang();
  const [counts, loc] = await Promise.all([homeCounts(), getLoc()]);
  const urgentHref = counts.urgent > 0 ? '/online?urgent=1' : '/search?today=1';
  const vision = visionEnabled();
  // A signed-in client with open requests sees them first (the search stays on the first screen).
  const me = isLive() ? await getMe() : null;
  // A pro who switched to hiring ("I'm a client now") sees it too, like the rest of the site does.
  const mine = me && (await navKind(me)) === 'client' ? { open: await clientOpenCount(me.id), msgs: (await unread(me.id)).msgs } : null;
  // A returning client sees the pros of their finished jobs first, each with "Book again" (a company job books the office).
  let myPros: { key: string; name: string; page: string; photo: string | null; accent: string; again: string }[] = [];
  if (me && mine) {
    const { data: done } = await (await supabaseServer()).from('bookings').select('id, service_id, company_id, pro:pros!bookings_pro_id_fkey(id, slug, display_name, photo_url, accent), company:companies(id, slug, name, accent)')
      .eq('client_id', me.id).eq('status', 'done').order('created_at', { ascending: false }).limit(40);
    const seen = new Set<string>();
    /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
    for (const b of (done ?? []) as any[]) {
      const key = b.company_id ? `c:${b.company_id}` : b.pro ? `p:${b.pro.id}` : ''; const again = bookAgainHref(b);
      if (!key || !again || seen.has(key)) continue; seen.add(key);
      myPros.push(b.company_id ? { key, name: b.company?.name ?? '', page: `/company/${b.company?.slug}`, photo: null, accent: b.company?.accent ?? '#B57A50', again }
        : { key, name: b.pro.display_name, page: `/${b.pro.slug}`, photo: b.pro.photo_url, accent: b.pro.accent ?? '#B57A50', again });
      if (myPros.length === 3) break;
    }
    myPros = myPros.filter((x) => x.name);
  }
  /* eslint-disable @typescript-eslint/no-explicit-any */
  let answered: { id: string; title: string; city: string | null; body: string; n: number; at: string }[] = [];
  if (isLive()) {
    // Demo answers are left out, so they never push real ones out of the list.
    const demoOk = await showDemo();
    const { data: qs } = await (await supabaseServer()).from('questions').select('id, title, city, created_at, best_answer_id, answers!answers_question_id_fkey(id, body, created_at, pro:pros(is_demo))').order('created_at', { ascending: false }).limit(20);
    answered = (qs ?? []).map((q: any) => ({ ...q, answers: (q.answers ?? []).filter((a: any) => demoOk || !a.pro?.is_demo) })).filter((q: any) => q.answers.length).slice(0, 2).map((q: any) => {
      const a = (q.answers as any[]).find((x) => x.id === q.best_answer_id) ?? [...q.answers].sort((x: any, y: any) => x.created_at.localeCompare(y.created_at))[0];
      return { id: q.id, title: q.title, city: q.city, body: String(a.body).slice(0, 220), n: q.answers.length, at: a.created_at };
    });
  }
  const questions = await listQuestions({}, 4);
  const first = (n: string) => n.split(' ')[0];
  // The room on the first photo: the one in the address (/?h=bathroom, a link that also works without the script), else the kitchen.
  const h = typeof sp.h === 'string' ? sp.h.split('.') : [];
  const room = houseRoom(h[0] ?? '', lang) ?? houseRoom(HOUSE_FIRST, lang)!;
  return (
    <div className="home">
      <section className="hero pad"><div className="in">
        {mine && (mine.open > 0 || mine.msgs > 0) && <Link href={mine.open > 0 ? '/orders' : '/messages'} className="card myreq">
          <span><b>{t('Your requests')}</b> <span className="mu">{[mine.open > 0 ? t('{n} open', { n: mine.open }) : '', mine.msgs > 0 ? t('{n} new messages', { n: mine.msgs }) : ''].filter(Boolean).join(' · ')}</span></span>
          <span className="btn sm ghost">{t('Open')} →</span>
        </Link>}
        {myPros.length > 0 && <div className="mypros-row" role="group" aria-label={t('Your pros')}>
          <span className="mu xs">{t('Your pros')}</span>
          {myPros.map((x) => <span key={x.key} className="mypro">
            <Link href={x.page} className="mypro-ava" aria-hidden tabIndex={-1}><Figure name={x.name} accent={x.accent} photo={x.photo} /></Link>
            <Link href={x.page} className="mypro-n">{x.key.startsWith('c:') ? x.name : first(x.name)}</Link>
            <Link className="btn ghost sm" href={x.again}>{t('Book again')}</Link></span>)}
          <Link href="/my-pros" className="xs mypro-all">{t('My pros')} →</Link>
        </div>}
        <h1>{t('What happened at home?')}</h1>
        <p>{t('Home-repair pros from San Francisco to San Jose.')}</p>
        <SearchBox loc={loc.text} vision={vision} />
        <div className="hero-under">
          <Link href={urgentHref} className="hero-urgent">⚡ {t('Urgent? See who can help today')} →</Link>
          <ul className="promise" aria-label={t('How NovaFides works for you')}>
            <li>{t('Free for clients')}</li><li>{t('No account needed to look around')}</li><li>{t('Only the pros you pick get your request, up to 3')}</li><li>{t('Your contact is never sold')}</li>
          </ul>
        </div>
        <TradeStart title={t('Straight to the best')} label={t('Whom to show first')} who={{ all: t('All'), co: t('Companies'), pro: t('Independent pros') }}
          trades={TRADE_KEYS.map((k) => ({ id: k, name: t(TRADES[k].name), note: isLive() && !counts.trades.includes(k) ? t('No pros yet') : undefined }))} />
      </div></section>

      <House lang={lang} first={room} open={h[1]} rooms={houseRoomNames(lang)} labels={houseLabels(lang)} guides={houseGuideNames(lang)} text={{
        title: t('Or find what broke in the house'), sub: t('Tap a thing, then what is wrong with it: companies and pros for that job open at once.'),
        hint: t('Tap what needs fixing'), picture: t('A picture of the house: the same rooms and things are listed below it'), list: t('Rooms'),
        back: t('Back'), close: t('Close'), prev: t('Look left'), next: t('Look right'), pick: t('What is wrong?'),
        other: t('Something else, in my own words'), otherAsk: t('What is wrong? In your own words'), otherHint: t('For example: it hums when I turn it on'),
        find: t('Find a pro'), looking: t('Looking for pros…'), done: t('Done'), mainValve: t('It does not hold or does not turn: the main valve'), all: t('Not in the picture? See all jobs'),
      }} />

      <section className="pad" style={{ marginTop: 22 }}><div className="in">
        <div className="card urgent urg2">
          <img className="ic3d urg3d" src="/icons/3d/emergency.webp" alt="" width={56} height={56} loading="lazy" />
          <div className="urg-txt">
            <h2 className="urg-h">{t('Need a pro today?')}</h2>
            <span className="urg-stats">
              {/* Only numbers above zero: a row of zeros tells a visitor the site is empty. */}
              {counts.urgent > 0 && <Link href="/online?urgent=1"><b className="num">{counts.urgent}</b> {t(counts.urgent === 1 ? 'pro takes urgent calls now' : 'take urgent calls now')}</Link>}
              {counts.today > 0 && <Link href="/search?today=1&new=1"><b className="num">{counts.today}</b> {t(counts.today === 1 ? 'pro has open hours today' : 'have open hours today')}</Link>}
              {counts.online > 0 && <Link href="/online"><b className="num">{counts.online}</b> {t(counts.online === 1 ? 'pro is online on the site' : 'online on the site')}</Link>}
            </span>
            {counts.online > 0 && <span className="mu sm">{t('“Online” only means the pro is on the site now. The pro confirms if they can come.')}</span>}
            {/* Gas first, the way PG&E says it: leave, then call from outside. Both numbers dial with one tap. */}
            <span className="urg-gas"><b>⚠ {t('Smell gas? Leave the house first.')}</b> <span>{t('From outside call')} <a href="tel:911">911</a>, {t('then PG&E')} <a href="tel:+18007435000">1&#8209;800&#8209;743&#8209;5000</a>.</span></span>
          </div>
          <Link href={urgentHref} className="btn ghost">{t('Urgent help')}</Link>
        </div>
      </div></section>

      <section className="sec pad"><div className="in">
        <div className="eyebrow">{t('How it works')}</div><h2>{t('Three simple steps')}</h2>
        <ol className="steps3">
          <li className="card"><img className="ic3d sm" src="/icons/3d/photo-search.webp" alt="" width={60} height={60} loading="lazy" /><b>{t('Show or describe the problem')}</b><span className="mu sm">{t('Tap it in the house or type it in your own words. You can add photos to your request.')}</span></li>
          <li className="card"><img className="ic3d sm" src="/icons/3d/verified.webp" alt="" width={60} height={60} loading="lazy" /><b>{t('Choose who to ask')}</b><span className="mu sm">{t('First the companies and pros with a good reputation, then the nearest. Ask up to 3 at once: only they get your request.')}</span></li>
          <li className="card"><img className="ic3d sm" src="/icons/3d/chat.webp" alt="" width={60} height={60} loading="lazy" /><b>{t('Talk in the chat')}</b><span className="mu sm">{t('Pros reply in the chat with questions or a quote. Nothing is booked until you accept a quote or pick a time.')}</span></li>
        </ol>
      </div></section>

      <section className="sec pad"><div className="in">
        <div className="eyebrow">{t('Free answers from verified pros')}</div><h2>{t('Ask the pros')}</h2>
        {answered.length > 0 && <div className="qa2">{answered.map((q) => (
          <Link key={q.id} href={`/questions/${q.id}`} className="card qa2-card">
            <b>❓ {q.title}</b>
            <span className="qa2-ans" lang="en">“{q.body}{q.body.length >= 220 ? '…' : ''}”</span>
            <span className="xs mu">{t('A pro’s answer')}{q.n > 1 ? ` · ${t('{n} answers', { n: q.n })}` : ''} · {q.city ? `${q.city} · ` : ''}<time dateTime={q.at}>{dateLabel(q.at, lang)}</time></span>
          </Link>))}</div>}
        <div className="list">{questions.filter((q) => !answered.some((a) => a.id === q.id)).slice(0, 2).map((q) => (
          <Link key={q.id} href={`/questions/${q.id}`} className="card qrow"><span className="qcount"><b className="num">{q.answers}</b><small>{t(q.answers === 1 ? 'answer' : 'answers')}</small></span>
            <span style={{ minWidth: 0 }}><b>{q.title}</b><br /><span className="mu xs">{[q.name, q.city].filter(Boolean).map((x) => `${x} · `).join('')}<time dateTime={q.createdAt}>{dateLabel(q.createdAt, lang)}</time></span></span></Link>))}
          <Link href="/questions" className="card bk" style={{ textDecoration: 'none' }}><span>{t('Not sure what is wrong? Ask here: verified pros answer, and you pick the most helpful answer.')}<br /><span className="mu xs">{t('A question is public: anyone can read it. To write to one pro privately, open their profile.')}</span></span><span className="btn sm">{t('Ask a question')}</span></Link>
        </div>
      </div></section>

      <section className="sec pad"><div className="in">
        <div className="eyebrow">{t('Why NovaFides')}</div><h2>{t('Fair for clients. Fair for pros.')}</h2>
        <div className="trust trust3">
          <div className="card"><span className="ic"><Icon name="pin" size={20} /></span><b>{t('Only the pros you pick')}</b><span className="mu">{t('Your request is never sold or passed to anyone you did not choose. Pros do not pay us for your contact.')}</span></div>
          <div className="card"><span className="ic"><Icon name="shield" size={20} /></span><b>{t('Checks you can see')}</b><span className="mu">{t('Each profile shows which checks the pro has passed and when. A missing check is shown as missing. One person, one profile.')}</span></div>
          <div className="card"><span className="ic"><Icon name="spark" size={20} /></span><b>{t('Honest reviews')}</b><span className="mu">{t('After a finished job the client can rate the pro and five skills. A review is never removed for being negative; fake, threatening or abusive ones are hidden by published rules.')}</span></div>
        </div>
      </div></section>
    </div>
  );
}
