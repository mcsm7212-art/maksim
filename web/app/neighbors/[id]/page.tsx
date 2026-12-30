import { otherRole } from '@/lib/mode';
import RolePrompt from '@/components/RolePrompt';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import ActionForm from '@/components/ActionForm';
import Ago from '@/components/Ago';
import ConfirmStep from '@/components/ConfirmStep';
import CopyLink from '@/components/CopyLink';
import Figure from '@/components/Figure';
import OpenText from '@/components/OpenText';
import PickPro from '@/components/PickPro';
import Press from '@/components/Press';
import ProFacts from '@/components/ProFacts';
import ReportLink from '@/components/ReportLink';
import { openChat } from '@/app/messages/actions';
import { askFound, deleteAsk, recommendTo, takeBack } from '../actions';
import { getMe } from '@/lib/auth';
import { tradeLabel, TRADES, type Trade, TRADE_KEYS } from '@/lib/catalog';
import { callName } from '@/lib/display-name';
import { getLang, getT, titled } from '@/lib/i18n';
import { FORMS, nForm } from '@/lib/i18n-base';
import { askOne, myNeighborhood, neighborsNear, recsOn } from '@/lib/neighbors';
import { notesSeen, notesTo } from '@/lib/notes-seen';
import { nameForms, nameInText, shownName } from '@/lib/shown-name';
import { knownPros } from '@/lib/social';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { textLang } from '@/lib/text-lang';

export const generateMetadata = titled('Neighbors');
export const dynamic = 'force-dynamic';

/** One neighbor's "Whom do you recommend?" with the pros named in answer. */
export default async function Ask({ params }: { params: Promise<{ id: string }> }) {
  if (await otherRole('client')) return <RolePrompt kind="client" back={`/neighbors/${encodeURIComponent((await params).id)}`} />;
  const { id } = await params; if (!isLive()) notFound();
  const [tr, lang, me] = await Promise.all([getT(), getLang(), getMe()]);
  if (!me) redirect(`/login?next=${encodeURIComponent(`/neighbors/${id}`)}`);
  const admin = me.role === 'admin', page = `/neighbors/${id}`;
  const sb = await supabaseServer(), notes = await notesTo(sb, me.id, page); const k = await askOne(id);
  const top = <div className="eyebrow"><Link className="tap" href="/neighbors">← {tr('Neighbors')}</Link></div>;
  if (!k) await notesSeen(sb, page, notes); // the notes that lead here are read, also when it is gone
  // Not told apart: removed, asked in another city, or the asker is not my neighbor any more.
  if (!k) return (
    <section className="sec pad soc"><div className="in" style={{ maxWidth: 760 }}>{top}
      <h1 className="pt">{tr('This question is not open to you')}</h1>
      <p className="mu">{tr('It was removed, or only the neighbors of the person who asked can read it.')}</p>
      <p><Link className="btn" href="/neighbors">{tr('Neighbors')}</Link></p>
    </div></section>);
  const [list, hood] = await Promise.all([recsOn(k.id), myNeighborhood(me.id, Boolean(me.pro || me.companies.length))]);
  await notesSeen(sb, page, notes); // read, now that the question and its answers have come
  const all = list.flatMap((x) => x.recs), mine = all.filter((r) => r.mine).length;
  const may = hood.on && !k.mine && !k.found, left = 3 - mine;
  const known = may && left > 0 ? (await knownPros(me.id)).filter((p) => !list.some((x) => x.pro.id === p.id && x.recs.some((r) => r.mine))).sort((a, b) => Number(b.trade === k.trade) - Number(a.trade === k.trade)) : [];
  return (
    <section className="sec pad soc"><div className="in" style={{ maxWidth: 760 }}>{top}
      <p className="mu sm ask-over">{tr('Whom do you recommend?')}</p>
      <h1 className="pt rec-h" lang={textLang(k.body)}>{k.body}</h1>
      <p className="mu xs">{k.mine ? tr('Your question') : shownName(k.name, tr)} · {k.trade ? `${tr(TRADES[k.trade as Trade].name)} · ` : ''}{k.city} · <Ago at={k.createdAt} lang={lang} />{!k.mine && <> · <ReportLink what="ask" id={k.id} tr={tr} admin={admin} /></>}</p>
      {k.found && <p className="okmsg">✓ {k.mine ? tr('You found someone. We do not remind your neighbors of this question any more.') : nameForms(tr('{name} has found someone already.', { name: nameInText(k.name, tr, lang) }), lang)}</p>}
      {k.mine && !k.found && (!hood.on || hood.city?.toLowerCase() !== k.city.toLowerCase()) && <p className="note">{hood.on ? tr('You live in {city} now, so your former neighbors do not see this question any more. Still looking? Ask again.', { city: hood.city! }) : tr('Neighbors are off, so nobody sees this question now.')} <Link className="tap" href={hood.on ? '/neighbors?ask=1' : '/neighbors'}>{tr(hood.on ? 'Ask your neighbors' : 'Turn neighbors on')} →</Link></p>}
      {k.mine && <div className="chips">
        <ActionForm action={askFound}><input type="hidden" name="id" value={k.id} /><input type="hidden" name="found" value={k.found ? '0' : '1'} /><button className={k.found ? 'btn ghost sm' : 'btn sm'}>{k.found ? tr('I am still looking') : `✓ ${tr('I found someone')}`}</button></ActionForm>
        <ConfirmStep act={deleteAsk} fields={{ id: k.id }} label={tr('Delete')} ask={tr('Delete this question?')} note={tr('The answers go with it. The pros your neighbors named stay recommended, without the words.')} yes={tr('Yes, delete')} className="btn ghost sm" />
      </div>}

      <h2 className="h3" style={{ marginTop: 22 }}>{nForm(all.length, lang, FORMS.nbRecs)}</h2>
      <div className="list">
        {list.map(({ pro, recs }) => (
          <article key={pro.id} className="card ans" style={{ ['--acc' as string]: pro.accent }}>
            <Link href={`/${pro.slug}`} className="post-ava"><Figure name={pro.name} accent={pro.accent} photo={pro.photoUrl} /></Link>
            <div style={{ minWidth: 0 }}>
              <span className="ans-who"><Link className="tap" href={`/${pro.slug}`}><b>{pro.name}</b></Link><ProFacts p={pro} tr={tr} lang={lang} /></span>
              {recs.map((r) => (
                <div key={r.id} id={`r-${r.id}`} className="rec-line">
                  <span className="xs mu">👍 <b>{r.mine ? tr('You') : shownName(r.name, tr, 'A neighbor')}</b>{r.hadJob && <> · ✓ {tr('had a finished job here')}</>} · <Ago at={r.createdAt} lang={lang} />{!r.mine && <> · <ReportLink what="rec" id={r.id} tr={tr} admin={admin} /></>}</span>
                  {r.note && <p className="user-text" lang={textLang(r.note)}>{r.note}</p>}
                  {r.mine && <ActionForm action={takeBack}><input type="hidden" name="rec" value={r.id} /><input type="hidden" name="back" value={page} /><button className="linkbtn xs mu" aria-label={`${tr('Take back')}: ${pro.name}`}>{tr('Take back')}</button></ActionForm>}
                </div>))}
              {!me.pro && <div className="chips" style={{ marginTop: 10 }}>
                {pro.open && <Link className="btn ghost sm" href={`/book?pro=${pro.slug}`}>{tr('Book {name}', { name: callName(pro.name) })}</Link>}
                <Press action={openChat} nav><input type="hidden" name="pro" value={pro.slug} /><button className="btn ghost sm" aria-label={`${tr('Message')}: ${pro.name}`}>{tr('Message')}</button></Press>
              </div>}
            </div>
          </article>))}
        {!list.length && <div className="card empty">{k.mine && !k.found && hood.on && hood.city === k.city ? <>{tr(await neighborsNear() ? 'No answers yet. Your neighbors hear about new questions once a day.' : 'No answers yet. Nobody else is among your neighbors here yet: the question waits for the first of them.')} <Link href="/questions?ask=1">{tr('Ask in Questions')}</Link></> : <>{tr('Nobody has named a pro yet.')} {may && <a href="#say">{tr('Recommend a pro')}</a>}</>}</div>}
      </div>

      {may && left > 0 && <div id="say" style={{ marginTop: 18 }}>
        <ActionForm action={recommendTo} draft={`named_${k.id}`} className="card formcard" okText>
          <input type="hidden" name="ask" value={k.id} />
          <PickPro mine={known.map((p) => ({ slug: p.slug, name: p.name, sub: `${tr(tradeLabel({ trade: p.trade as Trade, customTrade: p.customTrade }))} · ${tr(p.hadJob ? 'worked for you' : 'in My pros')}` }))} trades={Object.fromEntries(TRADE_KEYS.map((t) => [t, tr(TRADES[t].name)]))} />
          <label className="f">{tr('A few words (optional)')}<textarea className="inp eg" name="note" maxLength={300} placeholder={tr('e.g. “Replaced our water heater last spring. Came on time, fair price.”')} /></label>
          <OpenText names="note" />
          <p className="mu xs" style={{ margin: 0 }}>👁 {tr('Neighbors who can read this question see your first name with the first letter of your last name, your words, and whether this pro finished a job for you here. The pro’s own page shows only how many neighbors recommend them, from which city, and how many of them had a finished job here.')}</p>
          <button className="btn" style={{ alignSelf: 'flex-start' }}>{tr('Recommend')}</button>
        </ActionForm>
        <p className="mu sm">{tr('Your pro is not on NovaFides yet? Send them the page to join.')} <CopyLink url="/join" /></p>
      </div>}
      {may && left <= 0 && <p className="note">{tr('You recommended 3 pros here already, the most for one question.')}</p>}
    </div></section>
  );
}
