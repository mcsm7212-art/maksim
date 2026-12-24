import Link from 'next/link';
import House from '@/components/house/House';
import Icon from '@/components/Icon';
import SearchBox from '@/components/SearchBox';
import TradeStart from '@/components/TradeStart';
import { getMe } from '@/lib/auth';
import { TRADE_KEYS, type Trade } from '@/lib/catalog';
import { houseGuideNames, houseLabels, houseMore, houseRoom, houseRoomNames, HOUSE_FIRST } from '@/lib/house';
import { getLang, getT } from '@/lib/i18n';
import { getLoc } from '@/lib/loc';
import { navKind } from '@/lib/mode';
import { clientOpenCount } from '@/lib/order-count';
import { bookAgainHref } from '@/lib/orders';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { unread } from '@/lib/unread';
import { visionEnabled } from '@/lib/vision';

/** Whom to look for, in one short word (en, es, ru): it has to fit a quarter of a phone screen. \u00AD: where a long word may break. */
const TILE: Partial<Record<Trade, [string, string, string]>> = {
  plumbing: ['Plumbers', 'Plomeros', 'Сантехники'], electrical: ['Electri\u00ADcians', 'Electri\u00ADcistas', 'Электрики'],
  handyman: ['Handymen', 'Manteni\u00ADmiento', 'Мастера на\u00A0все руки'], construction: ['Construc\u00ADtion', 'Construc\u00ADción', 'Строители'],
};

/** The companies and pros of the client's finished jobs, newest first: one tap opens a new request to them (a company job goes to its office). */
async function hiredBefore(id: string) {
  const { data } = await (await supabaseServer()).from('bookings').select('id, service_id, company_id, pro:pros!bookings_pro_id_fkey(id, slug, display_name), company:companies(id, slug, name)')
    .eq('client_id', id).eq('status', 'done').order('created_at', { ascending: false }).limit(40);
  const out = new Map<string, { key: string; name: string; again: string }>();
  /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
  for (const b of (data ?? []) as any[]) {
    const key = b.company_id ? `c:${b.company_id}` : b.pro ? `p:${b.pro.id}` : ''; const again = bookAgainHref(b);
    const name = String((b.company_id ? b.company?.name : b.pro?.display_name) ?? '').trim();
    // A person by the first name, a business by its whole name.
    if (key && again && name && !out.has(key)) out.set(key, { key, name: b.company_id || name.split(/\s+/).length > 2 ? name : name.split(/\s+/)[0], again });
    if (out.size === 3) break;
  }
  return [...out.values()];
}

/**
 * The client's home page. Three ways to a pro, all on the first phone screen, and nothing else to decide here: the
 * search (a problem, or a pro or a company by name), straight to the best of a trade (companies or independent pros),
 * and the house picture (tap a thing, tap what is wrong). No pros, no photos of their work, no prices and nothing about
 * licenses on this page: they are in the lists and on the profiles (the owner's rules, 24 Dec 2026).
 */
export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [sp, t, lang, loc] = await Promise.all([searchParams, getT(), getLang(), getLoc()]);
  // A returning client (a pro who switched to hiring too) sees their open requests first, and whom they hired before.
  const me = isLive() ? await getMe() : null;
  const mine = me && (await navKind(me)) === 'client' ? await Promise.all([clientOpenCount(me.id), unread(me.id), hiredBefore(me.id)]).then(([open, u, hired]) => ({ open, msgs: u.msgs, hired })) : null;
  // The room on the first photo: the one in the address (/?h=bathroom, a link that also works without the script), else the kitchen.
  const h = typeof sp.h === 'string' ? sp.h.split('.') : [];
  const room = houseRoom(h[0] ?? '', lang) ?? houseRoom(HOUSE_FIRST, lang)!;
  return (
    <div className="home">
      <section className="hero pad"><div className="in">
        {mine && (mine.open > 0 || mine.msgs > 0) && <Link href={mine.open > 0 ? '/orders' : '/messages'} className="hmine">
          <b>{t('Your requests')}</b><span>{[mine.open > 0 ? t('{n} open', { n: mine.open }) : '', mine.msgs > 0 ? t('{n} new messages', { n: mine.msgs }) : ''].filter(Boolean).join(' · ')} →</span>
        </Link>}
        {mine && mine.hired.length > 0 && <p className="hmine"><b>{t('Book again')}:</b>
          {mine.hired.map((x) => <Link key={x.key} href={x.again} aria-label={`${t('Book again')}: ${x.name}`}>{x.name}</Link>)}
          <Link href="/my-pros" aria-label={t('My pros')}>{t('All')} →</Link>
        </p>}
        <h1>{t('What happened at home?')}</h1>
        <p className="hero-sub">{t('Free for clients · San Francisco to San Jose')}</p>
        <SearchBox loc={loc.text} vision={visionEnabled()} />
        <TradeStart title={t('Straight to the best')} label={t('Whom to show first')} who={{ all: t('All'), co: t('Companies'), solo: lang === 'es' ? 'Independientes' : t('Independent pros') }} trades={TRADE_KEYS.map((k) => ({ id: k, name: TILE[k]?.[lang === 'ru' ? 2 : lang === 'es' ? 1 : 0] ?? t(k) }))}>
          {/* /urgent only decides where to go at the tap (who is on call now): no prefetch, which would ask the database. */}
          <Link href="/urgent" prefetch={false} className="hero-urgent">⚡ {t('Urgent')}</Link>
        </TradeStart>
      </div></section>

      <House lang={lang} first={room} open={h[1]} rooms={houseRoomNames(lang)} labels={houseLabels(lang)} guides={houseGuideNames(lang)} more={houseMore(lang)} text={{
        title: t('Or tap what broke in the house'),
        hint: t('Tap what needs fixing'), picture: t('A picture of the room: tap a thing in it'), list: t('Rooms'),
        back: t('Back'), close: t('Close'), prev: t('Look left'), next: t('Look right'), pick: t('What is wrong?'), na: t('Nobody on the site repairs the machine itself yet.'),
        other: t('Something else, in my own words'), otherAsk: t('What is wrong? In your own words'), otherHint: t('For example: it hums when I turn it on'),
        find: t('Find a pro'), looking: t('Looking for pros…'), done: t('Done'), mainValve: t('It does not hold or does not turn: the main valve'), not: t('Not in the picture?'), all: t('See all jobs'),
      }} />

      {/* Gas, the way PG&E says it: leave, then call from outside. Both numbers dial with one tap. */}
      <div className="pad"><p className="in urg-gas"><b>⚠ {t('Smell gas? Leave the house first.')}</b> <span>{t('From outside call')} <a href="tel:911">911</a>, {t('then PG&E')} <a href="tel:+18007435000">1&#8209;800&#8209;743&#8209;5000</a>.</span></p></div>

      <section className="sec pad"><div className="in">
        <h2>{t('Three simple steps')}</h2>
        <ol className="steps3">
          <li className="card"><b>{t('Show or describe the problem')}</b><span className="mu sm">{t('Tap it in the house or type it in your own words.')}</span></li>
          <li className="card"><b>{t('Choose who to ask')}</b><span className="mu sm">{t('Up to three companies and pros at once. Only they get your request.')}</span></li>
          <li className="card"><b>{t('Talk in the chat')}</b><span className="mu sm">{t('The pro asks questions or makes an offer. Nothing is booked until you agree.')}</span></li>
        </ol>
        <Link href="/questions" className="card hask"><span><b>{t('Not sure what broke?')}</b> <span className="mu">{t('Ask here: verified pros answer for free. Anyone can read the question.')}</span></span><span className="btn ghost sm">{t('Ask a question')}</span></Link>
      </div></section>

      <section className="sec pad"><div className="in">
        <h2>{t('Why NovaFides')}</h2>
        <div className="trust trust3">
          <div className="card"><span className="ic"><Icon name="pin" size={20} /></span><b>{t('Only the pros you pick')}</b><span className="mu">{t('Only they see your request. Pros do not pay us for your contact.')}</span></div>
          <div className="card"><span className="ic"><Icon name="shield" size={20} /></span><b>{t('Places are never sold')}</b><span className="mu">{t('Good reviews first, then the distance.')}</span></div>
          <div className="card"><span className="ic"><Icon name="spark" size={20} /></span><b>{t('Honest reviews')}</b><span className="mu">{t('A review is written after a finished job. We do not remove one for being negative.')}</span></div>
        </div>
      </div></section>
    </div>
  );
}
