import Link from 'next/link';
import { redirect } from 'next/navigation';
import RolePrompt from '@/components/RolePrompt';
import GasLine from '@/components/GasLine';
import House from '@/components/house/House';
import Icon from '@/components/Icon';
import SearchBox from '@/components/SearchBox';
import TradeStart from '@/components/TradeStart';
import { getMe } from '@/lib/auth';
import { extra } from '@/lib/read';
import { TRADE_KEYS, type Trade } from '@/lib/catalog';
import { houseGuideNames, houseLabels, houseMore, houseRoom, houseRoomNames, HOUSE_FIRST } from '@/lib/house';
import { getLang, getT } from '@/lib/i18n';
import { FORMS, nForm } from '@/lib/i18n-core';
import { getLoc, placeForLink } from '@/lib/loc';
import { navKind } from '@/lib/mode';
import { clientOpenCount } from '@/lib/order-count';
import { bookAgainHref } from '@/lib/orders';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { inboxBadge } from '@/lib/unread';
import { visionEnabled } from '@/lib/vision';

/** Whom to look for, in one short word (en, es, ru): it has to fit a quarter of a phone screen whole, never broken inside. */
const TILE: Partial<Record<Trade, [string, string, string]>> = {
  plumbing: ['Plumbers', 'Plomeros', 'Сантехники'], electrical: ['Electricians', 'Electricistas', 'Электрики'],
  handyman: ['Handymen', 'Handyman', 'Мастера на\u00A0все руки'], construction: ['Construction', 'Construcción', 'Строители'],
};

/** The companies and pros of the client's finished jobs, newest first: one tap opens a new request to them (a company job goes to its office). */
async function hiredBefore(id: string) {
  const data = extra(await (await supabaseServer()).from('bookings').select('id, service_id, company_id, pro:pros!bookings_pro_id_fkey(id, slug, display_name), company:companies(id, slug, name)')
    .eq('client_id', id).eq('status', 'done').order('created_at', { ascending: false }).limit(40));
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
 * search (a problem, or a pro or a company by name), the best of a trade (companies or independent pros),
 * and the house picture (tap a thing, tap what is wrong). No pros, no photos of their work, no prices and nothing about
 * licenses on this page: they are in the lists and on the profiles (the owner's rules, 24 Dec 2026).
 */
export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [sp, t, lang] = await Promise.all([searchParams, getT(), getLang()]);
  const place = placeForLink(sp.loc);
  const loc = await getLoc(place || null);
  // A returning client (a pro who switched to hiring too) sees their open requests first, and whom they hired before.
  const me = isLive() ? await getMe() : null;
  const kind = await navKind(me);
  if (kind === 'pro' || kind === 'company') {
    if (sp.h || sp.loc) return <RolePrompt kind="client" back="/" />;
    redirect(kind === 'company' ? '/business' : '/account');
  }
  const mine = me ? await Promise.all([clientOpenCount(me.id), inboxBadge(me, kind), hiredBefore(me.id)]).then(([open, msgs, hired]) => ({ open, msgs, hired })) : null;
  // The room on the first photo: the one in the address (/?h=bathroom, a link that also works without the script), else the kitchen.
  const h = typeof sp.h === 'string' ? sp.h.split('.') : [];
  const room = houseRoom(h[0] ?? '', lang) ?? houseRoom(HOUSE_FIRST, lang)!;
  return (
    <div className="home">
      <section className="hero pad"><div className="in">
        {mine && (mine.open > 0 || mine.msgs > 0) && <Link href={mine.open > 0 ? '/orders' : '/messages'} className="hmine">
          <b>{t('Your requests')}</b><span>{[mine.open > 0 ? nForm(mine.open, lang, FORMS.openReqs) : '', mine.msgs > 0 ? nForm(mine.msgs, lang, FORMS.newMsgs) : ''].filter(Boolean).join(' · ')} →</span>
        </Link>}
        {mine && mine.hired.length > 0 && <p className="hmine"><b>{t('Book again')}:</b>
          {mine.hired.map((x) => <Link key={x.key} href={x.again} aria-label={`${t('Book again')}: ${x.name}`}>{x.name}</Link>)}
          <Link href="/my-pros" aria-label={t('My pros')}>{t('All')} →</Link>
        </p>}
        <h1>{t('What happened at home?')}</h1>
        <p className="hero-sub">{t('Free for clients · San Francisco to San Jose')}</p>
        <SearchBox loc={loc.text} vision={visionEnabled()} fresh />
        <TradeStart title={t('Who do you need?')} label={t('Whom to show first')} who={{ all: t('All'), co: t('Companies'), solo: t('Independent pros') }} trades={TRADE_KEYS.map((k) => ({ id: k, name: TILE[k]?.[lang === 'ru' ? 2 : lang === 'es' ? 1 : 0] ?? t(k) }))}>
          {/* /urgent only decides where to go at the tap (who is on call now): no prefetch, which would ask the database. */}
          <Link href="/urgent" prefetch={false} className="hero-urgent">⚡ {t('Urgent')}</Link>
        </TradeStart>
      </div></section>

      <House lang={lang} place={place} first={room} open={h[1]} rooms={houseRoomNames(lang)} labels={houseLabels(lang)} guides={houseGuideNames(lang)} more={houseMore(lang)} text={{
        title: t('Or tap what broke in the house'),
        hint: t('Tap what needs fixing'), picture: t('A picture of the room: tap a thing in it'), list: t('Rooms'),
        back: t('Back'), close: t('Close'), prev: t('Look left'), next: t('Look right'), pick: t('What is wrong?'), more: t('Other work'), na: t('Nobody on the site repairs the machine itself yet.'),
        other: t('Something else, in my own words'), otherAsk: t('What is wrong? In your own words'), otherHint: t('For example: it hums when I turn it on'),
        find: t('Find a pro'), looking: t('Looking for pros…'), done: t('Done'), mainValve: t('It does not hold or does not turn: the main valve'), not: t('Not in the picture?'),
      }} />

      <div className="pad"><GasLine t={t} /></div>

      <section className="sec pad"><div className="in">
        <h2>{t('Three simple steps')}</h2>
        <ol className="steps3">
          <li className="card"><b>{t('Show or describe the problem')}</b><span className="mu sm">{t('Tap it in the house or type it in your own words.')}</span></li>
          <li className="card"><b>{t('Choose who to ask')}</b><span className="mu sm">{t('Up to three companies and pros at once. Only they get your request.')}</span></li>
          <li className="card"><b>{t('Talk in the chat')}</b><span className="mu sm">{t('The pro asks questions or makes an offer. Nothing is booked until you agree.')}</span></li>
        </ol>
        <Link href="/questions?ask=1" className="card hask"><span><b>{t('Not sure what broke?')}</b> <span className="mu">{t('Ask here: local pros answer for free. Anyone can read the question.')}</span></span><span className="btn ghost sm">{t('Ask a question')}</span></Link>
      </div></section>

      <section className="sec pad"><div className="in">
        <h2>{t('Why NovaFides')}</h2>
        <ul className="card why3">
          <li><Icon name="pin" size={20} /><span>{t('Only the pros you pick see your request. They do not pay us for your contact.')}</span></li>
          <li><Icon name="shield" size={20} /><span>{t('Places in the list are never sold.')}</span></li>
          <li><Icon name="spark" size={20} /><span>{t('Only reviews of finished jobs booked here count in the stars. We do not remove one for being negative.')}</span></li>
        </ul>
      </div></section>
    </div>
  );
}
