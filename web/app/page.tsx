/* eslint-disable @next/next/no-img-element */
import Link from 'next/link';
import { thumbOf } from '@/lib/photo-info';
import Icon from '@/components/Icon';
import ProCard from '@/components/ProCard';
import SearchBox from '@/components/SearchBox';
import LicenseTag from '@/components/LicenseTag';
import { serviceById, TRADES, type Trade, TRADE_KEYS, tradeLabel } from '@/lib/catalog';
import { listPros, openSlots, withBusy } from '@/lib/data';
import { getLoc } from '@/lib/loc';
import { supabaseServer } from '@/lib/supabase/server';
import { isLive } from '@/lib/supabase/config';
import { showDemo } from '@/lib/demo-view';
import { popularIds } from '@/lib/social';
import { QUICK, quickHref } from '@/lib/quick';
import { listQuestions } from '@/lib/community';
import { getLang, getT } from '@/lib/i18n';
import { getMe } from '@/lib/auth';
import { navKind } from '@/lib/mode';
import { clientOpenCount } from '@/lib/order-count';
import { unread } from '@/lib/unread';
import { visionEnabled } from '@/lib/vision';
import { showStars } from '@/lib/levels';
import { dateLabel } from '@/lib/time';
import Figure from '@/components/Figure';
import { bookAgainHref } from '@/lib/orders';

// Common problems on the first screen (lib/quick): one tap leads to the pros who do this job. Phones show the first four.
export default async function Home() {
  const pros = await listPros(); const t = await getT(); const lang = await getLang();
  const real = pros.filter((p) => !p.isDemo);
  const online = pros.filter((p) => p.online).sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0)).slice(0, 4);
  const onlineCount = real.filter((p) => p.online).length;
  const urgentCount = real.filter((p) => p.urgent && p.accepting).length;
  // Open hours today by the pro's weekly hours, minus the visits already booked (the list leaves bookings out).
  const todayCount = (await withBusy(real.filter((p) => openSlots(p, 1).length > 0))).filter((p) => openSlots(p, 1).length > 0).length;
  const urgentHref = urgentCount > 0 ? '/online?urgent=1' : '/search?today=1';
  const loc = await getLoc();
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
  let works: any[] = []; let answered: { id: string; title: string; city: string | null; body: string; by: string; slug: string | null; n: number; at: string }[] = [];
  if (isLive()) {
    const sb = await supabaseServer(); const demoOk = await showDemo();
    // Demo photos and answers are left out in the query itself, so they never push real ones out of the list.
    let ph = sb.from('pro_photos').select('id, url, caption, kind, created_at, pro:pros!inner(slug, display_name, trade, accent, is_demo, area)').or('kind.eq.portfolio,public.eq.true');
    if (!demoOk) ph = ph.eq('pro.is_demo', false);
    const [{ data: phs }, { data: qs }] = await Promise.all([
      ph.order('created_at', { ascending: false }).limit(8),
      sb.from('questions').select('id, title, city, created_at, best_answer_id, answers!answers_question_id_fkey(id, body, author_name, created_at, pro:pros(slug, is_demo))').order('created_at', { ascending: false }).limit(20),
    ]);
    works = (phs ?? []).filter((x: any) => x.pro && (demoOk || !x.pro.is_demo));
    answered = (qs ?? []).map((q: any) => ({ ...q, answers: (q.answers ?? []).filter((a: any) => demoOk || !a.pro?.is_demo) })).filter((q: any) => q.answers.length).slice(0, 2).map((q: any) => {
      const a = (q.answers as any[]).find((x) => x.id === q.best_answer_id) ?? [...q.answers].sort((x: any, y: any) => x.created_at.localeCompare(y.created_at))[0];
      return { id: q.id, title: q.title, city: q.city, body: String(a.body).slice(0, 220), by: a.author_name, slug: a.pro?.slug ?? null, n: q.answers.length, at: a.created_at };
    });
  }
  const pop = await popularIds(6);
  const questions = (await listQuestions({}, 4));
  // Pros with a full-height figure: real pros first (best cautious score), demo examples only to fill the gap.
  const withFig = pros.filter((p) => p.figureUrl);
  const shown = [...withFig.filter((p) => !p.isDemo).sort((a, b) => (b.rankScore ?? 0) - (a.rankScore ?? 0)), ...withFig.filter((p) => p.isDemo).sort((a, b) => b.id.localeCompare(a.id))].slice(0, 10);
  // Hero line-up: up to 3 checked pros of different trades (a new pro not checked yet is in the gallery below, with
  // its label; the hero has no room for one).
  const checked = shown.filter((p) => !p.unchecked);
  const lineup = checked.filter((p, i) => checked.findIndex((x) => x.trade === p.trade) === i).slice(0, 3);
  const anyDemo = shown.some((p) => p.isDemo);
  const first = (n: string) => n.split(' ')[0];
  const popular = pop.map((id) => pros.find((p) => p.id === id)).filter((p): p is (typeof pros)[number] => Boolean(p)).filter((p) => !online.some((o) => o.id === p.id)).slice(0, 4);
  const stars = (p: (typeof pros)[number]) => p.isDemo ? <span className="badge p">{t('Demo profile')}</span>
    : showStars(p) ? <>★ {p.rating!.toFixed(1)} <span className="mu">· {t('{n} reviews', { n: p.reviewCount })}</span></>
    : <span className="mu">{p.reviewCount > 0 ? t(p.reviewCount > 1 ? '{n} reviews' : '{n} review', { n: p.reviewCount }) : t('No reviews yet')}</span>;
  return (
    <div className="home">
      <section className="hero pad"><div className={`in hero-grid${lineup.length ? '' : ' solo'}`}>
        <div>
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
          <div className="quick" aria-label={t('Common problems')}>
            {QUICK.filter(([, id]) => serviceById(id)).map(([icon, id, label]) => <Link key={id} href={quickHref(id)} className="quick-chip"><i aria-hidden>{icon}</i>{t(label)}</Link>)}
            <Link href="/services" className="quick-chip more">{t('All problems')} →</Link>
          </div>
          <Link href={urgentHref} className="hero-urgent">⚡ {t('Urgent? See who can help today')} →</Link>
          <ul className="promise" aria-label={t('How NovaFides works for you')}>
            <li>{t('Free for clients')}</li><li>{t('No account needed to look around')}</li><li>{t('Only the pros you pick get your request, up to 3')}</li><li>{t('Your contact is never sold')}</li>
          </ul>
        </div>
        {lineup.length > 0 && <div className="lineup" aria-label={t('Pros on NovaFides')}>
          {lineup.map((p, i) => (
            <Link key={p.id} href={`/${p.slug}`} className={`lu-fig lu-${i}`} style={{ ['--acc' as string]: p.accent }}>
              {/* The line-up is hidden on phones: there the browser takes a 1-pixel stand-in and downloads nothing. */}
              <picture><source media="(max-width: 899px)" srcSet="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" /><img src={p.figureUrl!} alt={p.name} loading={i ? 'lazy' : 'eager'} /></picture>
              <span className="lu-tag"><b>{first(p.name)}</b><small>{t(tradeLabel(p))}</small><LicenseTag license={p.license} state={p.licenseState} tr={t} className="lic-tag xs" plain company={p.licenseFrom === 'company'} /></span>
            </Link>
          ))}
          <i className="lu-floor" aria-hidden />
          {lineup.some((p) => p.isDemo) && <span className="lu-note">{t('Example profiles · real pros are joining now')}</span>}
        </div>}
      </div></section>

      <section className="pad" style={{ marginTop: 4 }}><div className="in">
        <div className="card urgent urg2">
          <img className="ic3d urg3d" src="/icons/3d/emergency.webp" alt="" width={56} height={56} loading="lazy" />
          <div className="urg-txt">
            <b>{t('Need a pro today?')}</b>
            <span className="urg-stats">
              {/* Only numbers above zero: a row of zeros tells a visitor the site is empty. */}
              {urgentCount > 0 && <Link href="/online?urgent=1"><b className="num">{urgentCount}</b> {t(urgentCount === 1 ? 'pro takes urgent calls now' : 'take urgent calls now')}</Link>}
              {todayCount > 0 && <Link href="/search?today=1"><b className="num">{todayCount}</b> {t(todayCount === 1 ? 'pro has open hours today' : 'have open hours today')}</Link>}
              {onlineCount > 0 && <Link href="/online"><b className="num">{onlineCount}</b> {t(onlineCount === 1 ? 'pro is online on the site' : 'online on the site')}</Link>}
            </span>
            <span className="mu sm">{t('“Online” only means the pro is on the site now. The pro confirms if they can come.')}</span>
            {/* Gas first, the way PG&E says it: leave, then call from outside. Both numbers dial with one tap. */}
            <span className="urg-gas"><b>⚠ {t('Smell gas? Leave the house first.')}</b> <span>{t('From outside call')} <a href="tel:911">911</a>, {t('then PG&E')} <a href="tel:+18007435000">1&#8209;800&#8209;743&#8209;5000</a>.</span></span>
          </div>
          <Link href={urgentHref} className="btn ghost">{t('Urgent help')}</Link>
        </div>
      </div></section>
      <section className="pad" style={{ marginTop: 16 }} aria-labelledby="trades-h"><h2 id="trades-h" className="sr-only">{t('Trades')}</h2><div className="in grid3 grid4">
        {TRADE_KEYS.map((k) => {
          const none = !real.some((p) => p.trade === k);
          return (
          <Link key={k} href={`/search?trade=${k}`} className="card trade">
            <img className="ic3d" src={`/icons/3d/${k}.webp`} alt="" width={84} height={84} loading="lazy" />
            <h3>{t(TRADES[k].name)}</h3>
            <span className="mu sm">{t(TRADES[k].blurb)}</span>
            {none && <span className="badge n trade-none">{t('No pros yet')}</span>}
            <span className="xs mu2" style={{ marginTop: 'auto' }}>{TRADES[k].license ? t('Jobs of $1,000 or more, or with a permit, need a CSLB license. Each pro shows if they have one.') : t('No license only for jobs under $1,000 total, with no permit and no hired workers')}</span>
          </Link>); })}
      </div></section>


      <section className="sec pad"><div className="in">
        <div className="eyebrow">{t('How it works')}</div><h2>{t('Three simple steps')}</h2>
        <ol className="steps3">
          <li className="card"><img className="ic3d sm" src="/icons/3d/photo-search.webp" alt="" width={60} height={60} loading="lazy" /><b>{t('Describe the problem')}</b><span className="mu sm">{vision ? t('Type it in your own words or snap the problem. We suggest the job and the typical price.') : t('Type it in your own words. We suggest the job and show the typical Bay Area price. You can add photos to your request.')}</span></li>
          <li className="card"><img className="ic3d sm" src="/icons/3d/verified.webp" alt="" width={60} height={60} loading="lazy" /><b>{t('Choose who to ask')}</b><span className="mu sm">{t('Each pro page shows work photos, prices, reviews and which checks the pro passed. Ask up to 3 pros at once: only they get your request.')}</span></li>
          <li className="card"><img className="ic3d sm" src="/icons/3d/chat.webp" alt="" width={60} height={60} loading="lazy" /><b>{t('Talk in the chat')}</b><span className="mu sm">{t('Pros reply in the chat with questions or a quote. Nothing is booked until you accept a quote or pick a time.')}</span></li>
        </ol>
      </div></section>

      {shown.length > 0 && <section className="sec pad"><div className="in">
        <div className="eyebrow">{anyDemo ? t('Example profiles · real pros are joining now') : t('Bay Area pros')}</div>
        <div className="sec-head"><h2>{t('Pros on NovaFides')}</h2><Link href="/search" className="btn ghost sm">{t('See all pros')} →</Link></div>
        <div className="figrow">
          {shown.map((p) => (
            <Link key={p.id} href={`/${p.slug}`} className="card figcard" style={{ ['--acc' as string]: p.accent }}>
              <span className="fc-stage"><img src={p.figureUrl!} alt="" loading="lazy" /></span>
              <b>{p.name}</b>
              <span className="mu xs">{t(tradeLabel(p))}{p.area ? ` · ${p.area}` : ''}</span>
              <LicenseTag license={p.license} state={p.licenseState} tr={t} className="lic-tag xs" plain company={p.licenseFrom === 'company'} />
              {p.unchecked && <span className="badge p xs">{t('New · not checked yet')}</span>}
              <span className="xs">{stars(p)}</span>
            </Link>
          ))}
        </div>
      </div></section>}

      {works.length > 0 && <section className="sec pad"><div className="in">
        <div className="eyebrow">{t('Real jobs, real authors')}</div><h2>{t('Recent work')}</h2>
        <div className="works2">{works.map((w, i) => {
          // A photo without a caption still gets a description of its own: kind, author, trade and its place in the row.
          const kind = w.kind === 'before' ? t('Before') : w.kind === 'after' ? t('After') : '';
          const alt = [kind, w.caption, w.pro.display_name, t(TRADES[w.pro.trade as Trade]?.name ?? ''), w.caption ? '' : t('work photo {n} of {m}', { n: i + 1, m: works.length })].filter(Boolean).join(' · ');
          return (
          <Link key={w.id} href={`/${w.pro.slug}?photo=${w.id}`} className="card work2" style={{ ['--acc' as string]: w.pro.accent ?? '#B57A50' }}>
            <img src={thumbOf(w.url)} alt={alt} loading="lazy" />
            {(kind || w.caption) && <span className="xs">{kind}{kind && w.caption ? ' · ' : ''}{w.caption && <span lang="en">{w.caption}</span>}</span>}
            <span className="xs mu">{w.pro.display_name} · {t(TRADES[w.pro.trade as Trade]?.name ?? '')}</span>
            <span className="xs mu2">{w.pro.area ? `${w.pro.area} · ` : ''}<time dateTime={w.created_at}>{dateLabel(w.created_at, lang)}</time></span>
          </Link>); })}</div>
      </div></section>}

      <section className="sec pad"><div className="in">
        <div className="eyebrow">{t('Free answers from verified pros')}</div><h2>{t('Ask the pros')}</h2>
        {answered.length > 0 && <div className="qa2">{answered.map((q) => (
          <Link key={q.id} href={`/questions/${q.id}`} className="card qa2-card">
            <b>❓ {q.title}</b>
            <span className="qa2-ans" lang="en">“{q.body}{q.body.length >= 220 ? '…' : ''}”</span>
            <span className="xs mu">{t('Answered by {name}', { name: q.by })}{q.n > 1 ? ` · ${t('{n} answers', { n: q.n })}` : ''} · {q.city ? `${q.city} · ` : ''}<time dateTime={q.at}>{dateLabel(q.at, lang)}</time></span>
          </Link>))}</div>}
        <div className="list">{questions.filter((q) => !answered.some((a) => a.id === q.id)).slice(0, 2).map((q) => (
          <Link key={q.id} href={`/questions/${q.id}`} className="card qrow"><span className="qcount"><b className="num">{q.answers}</b><small>{t(q.answers === 1 ? 'answer' : 'answers')}</small></span>
            <span style={{ minWidth: 0 }}><b>{q.title}</b><br /><span className="mu xs">{[q.name, q.city].filter(Boolean).map((x) => `${x} · `).join('')}<time dateTime={q.createdAt}>{dateLabel(q.createdAt, lang)}</time></span></span></Link>))}
          <Link href="/questions" className="card bk" style={{ textDecoration: 'none' }}><span>{t('Not sure what is wrong or what it should cost? Ask here: verified pros answer, and you pick the most helpful answer.')}<br /><span className="mu xs">{t('A question is public: anyone can read it. To write to one pro privately, open their profile.')}</span></span><span className="btn sm">{t('Ask a question')}</span></Link>
        </div>
      </div></section>

      {popular.length > 0 && <section className="sec pad"><div className="in">
        <div className="eyebrow">{t('Most booked in the last 90 days')}</div><h2>{t('Popular now')}</h2>
        <div className="list">{popular.map((p) => <ProCard key={p.id} pro={p} />)}</div>
      </div></section>}

      {online.length > 0 && <section className="sec pad"><div className="in">
        <div className="eyebrow">{t('Online now')}</div><h2>{t('On the site now')}</h2>
        <div className="list">{online.map((p) => <ProCard key={p.id} pro={p} />)}</div>
      </div></section>}

      <section className="sec pad"><div className="in">
        <div className="eyebrow">{t('Why NovaFides')}</div><h2>{t('Fair for clients. Fair for pros.')}</h2>
        <div className="trust">
          <div className="card"><span className="ic"><Icon name="pin" size={20} /></span><b>{t('Only the pros you pick')}</b><span className="mu">{t('Your request is never sold or passed to anyone you did not choose. Pros do not pay us for your contact.')}</span></div>
          <div className="card"><span className="ic"><Icon name="shield" size={20} /></span><b>{t('Checks you can see')}</b><span className="mu">{t('Each profile shows which checks the pro has passed and when: CSLB license, ID, insurance. A missing check is shown as missing. One person, one profile.')}</span></div>
          <div className="card"><span className="ic"><Icon name="camera" size={20} /></span><b>{t('Real work photos')}</b><span className="mu">{t('Pros show photos of their own work on their profile.')}</span></div>
          <div className="card"><span className="ic"><Icon name="spark" size={20} /></span><b>{t('Honest reviews')}</b><span className="mu">{t('After a finished job the client can rate the pro and five skills. A review is never removed for being negative; fake, threatening or abusive ones are hidden by published rules.')}</span></div>
        </div>
      </div></section>
    </div>
  );
}
