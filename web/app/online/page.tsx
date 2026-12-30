import { otherRole } from '@/lib/mode';
import RolePrompt from '@/components/RolePrompt';
import Link from 'next/link';
import AreaMap from '@/components/AreaMap';
import GasLine from '@/components/GasLine';
import { inTurn } from '@/components/LineCard';
import ProCard from '@/components/ProCard';
import { takesVisits } from '@/lib/pro-price';
import { CITIES, cityOf } from '@/lib/areas';
import { TRADES, type Trade, TRADE_KEYS } from '@/lib/catalog';
import { listPros, openSlots, withBusy } from '@/lib/data';
import { getLang, getT } from '@/lib/i18n';
import { FORMS, makeT, nForm } from '@/lib/i18n-core';
import { getLoc } from '@/lib/loc';
import { TRADE_PROS } from '@/lib/search-ui';
import { listSaves } from '@/lib/list-saves';
import type { Pro } from '@/lib/types';

type Props = { searchParams: Promise<{ trade?: string; city?: string; urgent?: string }> };
export async function generateMetadata({ searchParams }: Props) { return { title: (await getT())((await searchParams).urgent === '1' ? 'Urgent help' : 'Online now') }; }
export const dynamic = 'force-dynamic';

export default async function Online({ searchParams }: Props) {
  if (await otherRole('client')) return <RolePrompt kind="client" back="/online" />;
  const sp = await searchParams; const lang = await getLang(); const tr = makeT(lang);
  const trade = (sp.trade && Object.hasOwn(TRADES, sp.trade) ? sp.trade : null) as Trade | null;
  const urgent = sp.urgent === '1'; const city = CITIES.find((c) => c.name === sp.city)?.name ?? null;
  // Online pros come from their own query: the one pro on call may be past the first 200 pros (/urgent sends clients here).
  // Urgent pros have their own query too: with many pros online, the ones on call may be past the first 200 online.
  const [onNow, onCall, loc, saves] = await Promise.all([listPros({ trade, online: true }), listPros({ trade, urgent: true }), getLoc(), listSaves()]);
  // The page says these pros "can come soon": a pro who is online but paused (not taking jobs) is not listed, and one this
  // client hid stands in no list and in no number.
  const seen = (p: Pro) => saves.get(p.id) !== 'hidden';
  const allOnline = onNow.filter((p) => p.online && takesVisits(p) && seen(p)), urgentList = onCall.filter((p) => p.urgent && takesVisits(p) && seen(p));
  // People, not companies: the page is about who can come right now. A good reputation first, then the nearest to the
  // client by the place each said they are at.
  const online = inTurn(urgent ? urgentList : allOnline, loc.pt);
  const at = (p: Pro) => cityOf(p.onlineArea) ?? cityOf(p.area); const here = (p: Pro) => !city || at(p) === city;
  const counts: Record<string, number> = {};
  online.forEach((p) => { const c = at(p); if (c) counts[c] = (counts[c] ?? 0) + 1; });
  // Every number is of the list it opens: with the trade and the city that are chosen.
  const shown = await withBusy(online.filter(here)), allN = allOnline.filter(here).length, urgentN = urgentList.filter(here).length;
  const hid = !shown.length && (urgent ? onCall.filter((p) => p.urgent && takesVisits(p)) : onNow.filter((p) => p.online && takesVisits(p))).some((p) => here(p) && !seen(p));
  const href = (patch: { trade?: string | null; city?: string | null; urgent?: boolean }) => {
    const q = new URLSearchParams();
    const t = patch.trade !== undefined ? patch.trade : trade; const c = patch.city !== undefined ? patch.city : city; const u = patch.urgent !== undefined ? patch.urgent : urgent;
    if (u) q.set('urgent', '1'); if (t) q.set('trade', t); if (c) q.set('city', c);
    return `/online${q.size ? `?${q}` : ''}`;
  };
  return (
    <section className="sec pad"><div className="in">
      <div className="eyebrow" style={{ color: 'var(--ok)' }}>● {tr('Live')}</div>
      <h1 className="pt">{urgent ? `⚡ ${tr('Urgent help')}` : tr('Online now')}: {nForm(shown.length, lang, FORMS.pros)}</h1>
      <p className="mu" style={{ maxWidth: '62ch' }}>{urgent ? tr('Pros who are online right now and said they take urgent calls. Message or book them directly. Some charge an extra urgent call-out fee: it is shown on their page.') : tr(online.length ? 'Pros who switched on “Online now” and can come soon. The map shows only the city they work in right now, never an exact location. Tap a city to see who is there.' : 'Pros who switched on “Online now” and can come soon.')}</p>
      <div className="chips" style={{ marginTop: 14 }}>
        <Link className="chip" aria-current={(!urgent) ? 'true' : undefined} href={href({ urgent: false })}>● {tr('All online')} ({allN})</Link>
        <Link className="chip" aria-current={(urgent) ? 'true' : undefined} href={href({ urgent: true })}>⚡ {tr('Urgent calls')} ({urgentN})</Link>
      </div>
      {urgent && <div style={{ marginTop: 10 }}><GasLine t={tr} /></div>}
      <div className="chips" style={{ margin: '10px 0 14px' }}>
        <Link className="chip" aria-current={(!trade) ? 'true' : undefined} href={href({ trade: null })}>{tr('All trades')}</Link>
        {TRADE_KEYS.map((t) => <Link key={t} className="chip" aria-current={(trade === t) ? 'true' : undefined} href={href({ trade: t })}>{tr(TRADES[t].name)}</Link>)}
      </div>
      {/* With nobody online the map has nothing to show. */}
      {online.length > 0 && <><AreaMap counts={counts} selected={city} hrefFor={(c) => href({ city: c })} />
        <div className="mu xs" style={{ marginTop: 6 }}>{tr('Schematic map, not to scale.')}</div>
        <nav className="chips" style={{ marginTop: 10 }} aria-label={tr('Cities with a pro online')}>{Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([c, n]) => (
          <Link key={c} className="chip" aria-current={c === city ? 'true' : undefined} href={href({ city: c === city ? null : c })}>{c} ({n})</Link>))}</nav></>}
      <h2 className="h3" style={{ marginTop: 22 }}>{city ? tr('In {city}', { city }) : tr(urgent ? 'Urgent calls' : 'All online pros')} {city && <Link className="xs" href={href({ city: null })} style={{ marginLeft: 8 }}>{tr('show all')}</Link>}</h2>
      <div className="list">
        {shown.map((p) => <div key={p.id}>{at(p) && <div className="mu xs" style={{ margin: '0 0 4px 4px' }}>● {tr('now in {city}', { city: at(p)! })}</div>}<ProCard pro={p} next={openSlots(p, 7)[0] ?? null} showNext /></div>)}
        {/* Nobody: which choice empties the list, those it leaves out, and who is free later today or the next days. */}
        {!shown.length && <div className="card empty"><p><b>{hid ? tr('No pros to show: you hid or blocked the ones who fit this search.')
          : urgent ? (city ? tr('Nobody takes urgent calls in {city} right now.', { city }) : tr('Nobody takes urgent calls right now.')) : city ? tr('Nobody is online in {city} right now.', { city })
          : trade ? tr('{what}: no pros are online right now.', { what: tr(TRADE_PROS[trade]) }) : tr('No pros are online right now.')}</b></p>
          <p className="chips">{hid && <Link className="chip" href="/my-pros">{tr('My pros')}</Link>}
            {city && online.length > 0 && <Link className="chip" href={href({ city: null })}>{tr('All cities')} ({online.length})</Link>}
            {urgent && allN > 0 && <Link className="chip" href={href({ urgent: false })}>● {tr('All online')} ({allN})</Link>}
            <Link className="chip" href={`/search?today=1${trade ? `&trade=${trade}` : ''}`}>{tr('See who is free today')} →</Link></p></div>}
      </div>
    </div></section>
  );
}
