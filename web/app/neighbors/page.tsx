import { otherRole } from '@/lib/mode';
import RolePrompt from '@/components/RolePrompt';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import ActionForm from '@/components/ActionForm';
import Ago from '@/components/Ago';
import { BLOCK_STOPS } from '@/components/BlockPerson';
import ConfirmStep from '@/components/ConfirmStep';
import DangerWatch from '@/components/DangerWatch';
import Figure from '@/components/Figure';
import Fold from '@/components/Fold';
import MoreLink from '@/components/MoreLink';
import OpenText from '@/components/OpenText';
import ProFacts from '@/components/ProFacts';
import Said from '@/app/friends/Said';
import { blockStep } from '@/app/report/actions';
import { askNeighbors, messageNeighbor, saveNeighbor, takeBack } from './actions';
import { NO_CHAT } from './words';
import { getMe } from '@/lib/auth';
import { CITIES } from '@/lib/areas';
import { TRADES, type Trade, TRADE_KEYS } from '@/lib/catalog';
import { getLang, getT, titled } from '@/lib/i18n';
import { FORMS, nForm, nWord } from '@/lib/i18n-base';
import { cut, howMany, moreHref } from '@/lib/more';
import { asksHere, myNeighborhood, myRecommended, neighborsNear } from '@/lib/neighbors';
import { counted, read } from '@/lib/read';
import { notesSeen, notesTo } from '@/lib/notes-seen';
import { shownName } from '@/lib/shown-name';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { textLang } from '@/lib/text-lang';

export const generateMetadata = titled('Neighbors');
export const dynamic = 'force-dynamic';
const SCOPES = [['street', 'My street', 'Only people on the same street in my city'], ['city', 'My city', 'Everyone in my city who opted in'], ['bayarea', 'Whole Bay Area', 'From San Francisco to San Jose']] as const;

/** Clients who chose to know their neighbors: they ask each other whom they recommend and write to each other. */
/* eslint-disable @typescript-eslint/no-explicit-any */
export default async function Neighbors({ searchParams }: { searchParams: Promise<{ ok?: string; n?: string; p?: string; ask?: string; set?: string }> }) {
  if (await otherRole('client')) return <RolePrompt kind="client" back="/neighbors" />;
  const tr = await getT(); const lang = await getLang();
  if (!isLive()) return <section className="sec pad"><div className="in"><h1 className="pt">{tr('Neighbors')}</h1><p className="mu">{tr('Demo mode: nothing was saved. Connect the database to accept real sign-ups.')}</p></div></section>;
  const sp = await searchParams; const me = await getMe(); if (!me) redirect(`/login?next=${encodeURIComponent(sp.ask === '1' ? '/neighbors?ask=1' : '/neighbors')}`);
  const sb = await supabaseServer(); const n = howMany(sp.n), p = howMany(sp.p);
  // Pros and companies meet clients in Questions: here they may write to neighbors, but neither ask for a pro nor name one.
  const seller = Boolean(me.pro || me.companies.length);
  const notes = await notesTo(sb, me.id, '/neighbors'); const hood = await myNeighborhood(me.id, seller);
  const s: any = hood.row ?? { open: false, scope: 'city', interests: [] };
  const [asks, near, recs, list, blocked] = await Promise.all([
    hood.on ? asksHere(n + 1) : [], hood.on ? neighborsNear() : 0, seller ? [] : myRecommended(me.id),
    sb.rpc('my_neighbors', { lim: p + 1 }).then((r) => read<any[] | null>(r)),
    sb.from('user_blocks').select('blocked_id', { count: 'exact', head: true }).eq('user_id', me.id).then(counted),
  ]);
  await notesSeen(sb, '/neighbors', notes); // the daily note leads here: read, now that the questions have come
  const here = cut(asks, n), people = cut(list ?? [], p); const city = hood.city ?? '';
  // Neighbors see a first name with one letter; whoever has no name yet stands there under the site's own words.
  const named = Boolean(me.pro || me.name.trim());
  const noName = named ? null : <>{tr('Your account has no name yet, so they see “{name}”.', { name: shownName(null, tr) })} <Link className="tap" href="/account/settings#my-name">{tr('Add my name')} →</Link></>;
  const settings = (
    <ActionForm action={saveNeighbor} draft="neighbor_set" settings className="card formcard" okText keep at="/neighbors?set=1#save">
      <input type="hidden" name="was" value={s.open ? '1' : '0'} />
      <label className="check"><input type="checkbox" name="open" value="1" defaultChecked={s.open} /> <span><b>{tr('I am open to chat with neighbors')}</b>{!seller && <><br /><span className="mu xs">{tr('You can then ask each other whom you recommend, too.')}</span></>}</span></label>
      <div className="chips">
        <select className="inp" name="city" defaultValue={s.city ?? ''} style={{ width: 'auto' }} aria-label={tr('City')}><option value="">{tr('My city')}…</option>
          {CITIES.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}</select>
        <input key={s.street ?? ''} className="inp" name="street" defaultValue={s.street ?? ''} maxLength={80} placeholder={tr('Street, no house number')} style={{ flex: 1, minWidth: 200 }} aria-label={tr('Street')} aria-describedby="street-how" />
      </div>
      <span className="mu xs" id="street-how">{tr('Write the street the way your neighbors do: with its kind (St, Ave), without the house number and the city. For example: Elm St.')}</span>
      <fieldset className="pickpro"><legend><b className="sm">{tr('Who can find me')}</b></legend>{SCOPES.map(([v, a, b]) => (
        <label key={v} className="check sm"><input type="radio" name="scope" value={v} defaultChecked={s.scope === v} /> <span><b>{tr(a)}</b> <span className="mu">· {tr(b)}</span></span></label>))}</fieldset>
      <b className="sm">{tr('Interests (optional)')}</b>
      <span className="mu xs">{tr('Pick what you care about to meet neighbors with the same interests and those who picked none. Leave empty to meet everyone in your circle.')}</span>
      <div className="chips">{TRADE_KEYS.map((t) => (
        <label key={t} className="chip" style={{ cursor: 'pointer' }}><input type="checkbox" name="interest" value={t} defaultChecked={(s.interests ?? []).includes(t)} style={{ marginRight: 6 }} />{tr(TRADES[t].name)}</label>))}</div>
      <input className="inp" name="about" defaultValue={s.about ?? ''} maxLength={200} placeholder={tr('A few words about you')} aria-label={tr('About me')} />
      <OpenText names="about" />
      {/* Who reads this and who may write then: said before it is turned on. */}
      <p className="mu xs" style={{ margin: 0 }}>👁 {tr(named ? 'Neighbors in your circle can write to you. They see your first name, the first letter of your last name, your city and what you fill in here; your street only if they live on it too.'
        : 'Neighbors in your circle can write to you. They see your city and what you fill in here; your street only if they live on it too.')} {me.pro?.status === 'verified' && tr('The mark “Pro” stands beside your name.')}{noName}</p>
      <button className="btn sm" id="save" style={{ alignSelf: 'flex-start' }}>{tr('Save')}</button>
    </ActionForm>);
  return (
    <section className="sec pad soc"><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow">{tr('Only if you want it')}</div>
      <h1 className="pt">{tr('Neighbors')}</h1>
      <p className="mu soc-why">{tr('Ask the people next door whom they trust with their home, and tell them whom you do. You turn it on yourself; your full name, address and house number are never shown.')}</p>
      {/* (the page is another one after "on" and "off": the form has moved, so the answer stands above and brings itself into view) */}
      {sp.ok === 'on' && s.open && <p id="said"><Said ok text={tr('Saved. Neighbors are on.')} drop="ok" /></p>}
      {sp.ok === 'off' && !s.open && <p id="said"><Said ok text={tr(seller ? 'Saved. Neighbors are off: nobody finds you here.' : 'Saved. Neighbors are off: nobody finds you here, and your questions and recommendations are not shown either.')} drop="ok" /></p>}
      {sp.ok && Object.hasOwn(NO_CHAT, sp.ok) && <p id="said"><Said ok={false} text={tr(NO_CHAT[sp.ok])} drop="ok" /></p>}

      {seller && <p className="note">{tr('Pros and companies answer clients in Questions, so here you can only write to neighbors.')} <Link className="tap" href="/questions">{tr('Questions')} →</Link></p>}
      {!s.open && <>{!seller && <h2 className="h3">{tr('Turn neighbors on')}</h2>}{settings}</>}

      {hood.on && <>
        {/* An honest number: an empty circle answers nobody, and Questions reach the pros today. Said before anybody writes. */}
        {!near && <p className="note">{s.scope === 'street' ? tr('Nobody in your circle yet. Your circle is your street only: the rest of {city} does not see your questions.', { city }) : tr('Nobody in your circle yet. A question here waits for the first neighbor from {city}.', { city })} {s.scope === 'street' && <><Link className="tap" href="/neighbors?set=1#set">{tr('Change my settings')} →</Link> </>}<Link className="tap" href="/questions?ask=1">{tr('Ask in Questions')} →</Link></p>}
        <Fold label={tr('Ask your neighbors')} id="ask" open={(near > 0 && !asks.length) || sp.ask === '1'}>
          <ActionForm action={askNeighbors} draft="neighbors" className="card formcard" at="/neighbors?ask=1">
            <b>{tr('Whom do you recommend?')}</b>{/* whom this page names as the readers, in the words of ask_neighbors (0111) */}
            <input type="hidden" name="circle" value={[s.scope, s.city, s.scope === 'street' ? s.street : null].filter((x) => x != null).join('|')} />
            <textarea className="inp eg" name="body" required minLength={5} maxLength={300} placeholder={tr('What the pro is for, e.g. “A plumber to replace the water heater in a 1950s house.”')} aria-label={tr('What the pro is for')} />
            <DangerWatch names="body" />
            <OpenText />
            <select className="inp" name="trade" defaultValue="" style={{ width: 'auto', alignSelf: 'flex-start' }} aria-label={tr('Trade')}>
              <option value="">{tr('Any trade')}</option>
              {TRADE_KEYS.map((t) => <option key={t} value={t}>{tr(TRADES[t].name)}</option>)}
            </select>
            <p className="mu xs" style={{ margin: 0 }}>👁 {near ? nForm(near, lang, FORMS.nbSee).replace('{city}', city) : tr('Nobody can read it yet: it waits for the first neighbor in your circle.')} {named ? tr('They see your first name, the first letter of your last name and your city.') : noName}</p>
            <button className="btn" style={{ alignSelf: 'flex-start' }}>{tr('Ask your neighbors')}</button>
          </ActionForm>
        </Fold>

        <h2 className="h3">{tr('Who would you recommend?')}</h2>
        <p className="mu sm">{tr('Neighbors from {city} ask. Answer with a pro you know.', { city })}</p>
        <div className="list" id="records">
          {here.list.map((k) => (
            <Link key={k.id} href={`/neighbors/${k.id}`} className="card qrow">
              <span className="qcount" aria-label={nForm(k.recs, lang, FORMS.answers)}><b className="num">{k.recs}</b><small>{nWord(k.recs, lang, FORMS.answers)}</small></span>
              <span style={{ minWidth: 0 }}>
                <b className="ask-t" lang={textLang(k.body)}>{k.body}</b>
                {k.found && <span className="badge ok">✓ {tr('Found')}</span>}{k.did && <span className="badge n">{tr('You answered')}</span>}
                <span className="mu xs">{k.mine ? tr('Your question') : shownName(k.name, tr)} · {k.trade ? `${tr(TRADES[k.trade as Trade].name)} · ` : ''}<Ago at={k.createdAt} lang={lang} /></span>
              </span>
            </Link>))}
          {!here.list.length && <div className="card empty">{tr('Nobody in your circle has asked yet.')} {near > 0 && <Link href="/neighbors?ask=1#ask">{tr('Ask the first question')}</Link>}</div>}
        </div>
        <MoreLink href={moreHref('/neighbors', { p: sp.p }, n)} more={here.more} n={here.list.length} />
      </>}

      {s.open && <>
        <h2 className="h3">{tr('Neighbors you can talk to')}</h2>
        <div className="list" id="people">
          {people.list.map((x) => ({ ...x, name: shownName(x.name, tr) })).map((x) => (
            <div key={x.user_id} className="card bk">
              <span style={{ minWidth: 0 }}><b>{x.name}</b>{x.is_pro && <> <span className="badge cu">{tr('Pro')}</span></>} <span className="mu xs">· {x.street ? `${x.street}, ` : ''}{x.city}</span>
                {(x.interests ?? []).length > 0 && <span className="chips" style={{ marginTop: 4 }}>{x.interests.map((t: string) => <span key={t} className="badge n">{tr(TRADES[t as Trade]?.name ?? t)}</span>)}</span>}
                {x.about && <span className="sm" style={{ display: 'block', marginTop: 6 }}>{x.about}</span>}</span>
              <span className="chips">
                <ActionForm action={messageNeighbor}><input type="hidden" name="id" value={x.user_id} /><button className="btn sm" aria-label={`${tr('Message')}: ${x.name}`}>{tr('Message')}</button></ActionForm>
                <ConfirmStep act={blockStep} fields={{ id: x.user_id, on: '1', back: '/neighbors' }} label={tr('Block')} who={x.name} ask={tr('Block {name}?', { name: x.name })} note={tr(BLOCK_STOPS)} yes={tr('Yes, block')} className="btn ghost sm" />
              </span>
            </div>))}
          {!people.list.length && <div className="card empty">{tr('No neighbors match yet. Try a wider circle, or fewer interests. New neighbors appear here as they join.')} <Link href="/neighbors?set=1#set">{tr('Change my settings')}</Link></div>}
        </div>
        <MoreLink href={moreHref('/neighbors', { n: sp.n }, p, 'p')} more={people.more} n={people.list.length} list="people" />
      </>}

      {recs.length > 0 && <Fold label={`${tr('My recommendations')} (${recs.length})`} className="ghost">
        <div className="list">{recs.map((r) => (
          <article key={r.pro.id} className="card ans" style={{ ['--acc' as string]: r.pro.accent }}>
            <Link href={`/${r.pro.slug}`} className="post-ava"><Figure name={r.pro.name} accent={r.pro.accent} photo={r.pro.photoUrl} /></Link>
            <div style={{ minWidth: 0 }}>
              <span className="ans-who"><Link className="tap" href={`/${r.pro.slug}`}><b>{r.pro.name}</b></Link><ProFacts p={r.pro} tr={tr} lang={lang} after={<Ago at={r.at} lang={lang} />} /></span>
              {r.notes.map((x, i) => <p key={i} className="sm user-text" lang={textLang(x)}>{tr('“{q}”', { q: x })}</p>)}
              {r.answers > 0 ? <ConfirmStep act={takeBack} fields={{ pro: r.pro.id, back: '/neighbors' }} label={tr('Take back')} who={r.pro.name} ask={tr('Take back your recommendation of {name}?', { name: r.pro.name })} note={tr('Your answers to neighbors about this pro go with it, the words too.')} yes={tr('Yes, take it back')} className="btn ghost sm" />
                : <ActionForm action={takeBack}><input type="hidden" name="pro" value={r.pro.id} /><input type="hidden" name="back" value="/neighbors" /><button className="btn ghost sm" aria-label={`${tr('Take back')}: ${r.pro.name}`}>{tr('Take back')}</button></ActionForm>}
            </div>
          </article>))}</div>
      </Fold>}

      {s.open && <Fold label={tr('My settings')} className="ghost" id="set" open={sp.set === '1'}>{settings}</Fold>}
      {(blocked ?? 0) > 0 && <p className="sm" style={{ marginTop: 18 }}><Link className="tap-link" href="/account/contact#blocked">🚫 {tr('Blocked people')} ({blocked}) →</Link></p>}
      <p className="mu xs" style={{ marginTop: 18 }}>{tr('Never share your house number or send money to people you have not met. Each pro page shows what NovaFides checked; neighbors are not checked.')} <Link className="tap" href="/rules">{tr('Rules & reviews policy')}</Link></p>
    </div></section>
  );
}
