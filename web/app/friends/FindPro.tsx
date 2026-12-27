import Link from 'next/link';
import { CITIES } from '@/lib/areas';
import { TRADES, TRADE_KEYS } from '@/lib/catalog';
import { OWN, type FoundPro, type ProQuery, type ProSearch } from '@/lib/find-pros';
import { FORMS, nForm, type Lang, type T } from '@/lib/i18n-base';
import type { Friend, Hint } from '@/lib/social';
import Person from './Person';

/** "2 friends in common: Bella, Drew", under a pro I do not know yet. */
export function InCommon({ h, tr, lang }: { h?: Hint; tr: T; lang: Lang }) {
  if (!h?.common) return null; const more = h.common - h.names.length;
  return <span className="xs fr-common">🤝 {nForm(h.common, lang, FORMS.common)}: {h.names.join(', ')}{more > 0 && ` ${tr('and {n} more', { n: more })}`}</span>;
}
/** How far: from me, or from the town that was asked for. */
const far = (mi: number | null, city: string | null, tr: T, lang: Lang) => (mi == null ? null : city ? (mi < 1 ? null : `📍 ${nForm(mi, lang, FORMS.miFrom).split('{city}').join(city)}`) : mi < 1 ? tr('📍 In your city') : nForm(mi, lang, FORMS.mi));

/** Find a colleague by name, trade or town. Before anything is asked: the nearest pros who are in none of my lists. The answer opens
 *  at the form (#find), not at the top of the page: on a phone the pros found stood two screens down. */
export default function FindPro({ tab, q, s, act, bring, tr, lang }: { tab: 'friends' | 'helpers'; q: ProQuery; s: ProSearch; act: (f: Friend) => React.ReactNode; bring: boolean; tr: T; lang: Lang }) {
  const row = (x: FoundPro, city: string | null) => { const d = far(x.mi, city, tr, lang); return (
    <Person key={x.f.id} f={x.f} tr={tr} note={<>{d && <span className="mu xs">{d}</span>}<InCommon h={x} tr={tr} lang={lang} /></>}>{act(x.f)}</Person>); };
  return <>
    <form className="fr-find" id="find" action="/friends#find" method="get" role="search">
      <input type="hidden" name="tab" value={tab} />
      <input key={`f-${q.text}`} className="inp" name="find" type="search" defaultValue={q.text} maxLength={60} placeholder={tr('Name, trade or city')} aria-label={tr('Name, trade or city')} />
      {/* (keys: without a reload of the page a list would keep its earlier choice after "Clear") */}
      <select key={`t-${q.trade}`} className="inp" name="trade" defaultValue={q.trade} aria-label={tr('Trade')}><option value="">{tr('Any trade')}</option>
        {TRADE_KEYS.map((t) => <option key={t} value={t}>{tr(TRADES[t].name)}</option>)}
        {s.own.map((o) => <option key={o} value={`${OWN}${o}`}>{tr(o)}</option>)}</select>
      <select key={`c-${q.city}`} className="inp" name="city" defaultValue={q.city} aria-label={tr('City')}><option value="">{tr('Any city')}</option>{CITIES.map((c) => <option key={c.name}>{c.name}</option>)}</select>
      <button className="btn sm">{tr('Find')}</button>
      {s.found && <Link className="btn ghost sm" href={`/friends?tab=${tab}#find`}>{tr('Clear')}</Link>}
    </form>
    {s.closest && s.found && s.found.length > 0 && <b className="sm fr-near">{tr('Nobody like that works in {city} yet. The closest ones:', { city: s.city ?? '' })}</b>}
    {s.found?.map((x) => row(x, s.city))}
    {s.more && <span className="mu xs">{tr(!q.trade && !q.city ? 'These are the 20 closest. Pick a trade or a city to see fewer.' : !q.city ? 'These are the 20 closest. Pick a city to see fewer.' : !q.trade ? 'These are the 20 closest. Pick a trade to see fewer.' : q.text ? 'These are the 20 closest. Type more of the name to see fewer.' : 'These are the 20 closest. Type a name to see fewer.')}</span>}
    {s.found && !s.found.length && <p className="mu sm" style={{ margin: 0 }}>{tr('No such pro here yet. Check the spelling, or pick only a trade or a city.')}{bring && <> <Link href="/friends?tab=friends#bring">{tr('Invite a colleague by link')} →</Link></>}</p>}
    {!s.found && s.near.length > 0 && <><b className="sm fr-near">{tr(tab === 'helpers' ? 'Near you, other trades' : 'Near you')}</b>{s.near.map((x) => row(x, null))}</>}
    {!s.found && s.noPlace && <span className="mu sm">{tr('Add your city to the profile, and the closest pros show here.')} <Link href="/account/profile">{tr('My profile')} →</Link></span>}
  </>;
}
