import Link from 'next/link';
import { redirect } from 'next/navigation';
import ActionForm from '@/components/ActionForm';
import AskCheck from '@/components/AskCheck';
import MoreLink from '@/components/MoreLink';
import PhotoGrid from '@/components/PhotoGrid';
import { getMe } from '@/lib/auth';
import { goneSince } from '@/lib/gone';
import { getLang, getT, titled } from '@/lib/i18n';
import { cut, howMany, moreHref } from '@/lib/more';
import { CLOSED, ourPhotos } from '@/lib/photos';
import { extra, read } from '@/lib/read';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { goesWith, isThing, reasonSay, thingSay } from '@/lib/things';
import { dateLabel } from '@/lib/time';
import { askAgain } from './actions';
import ToRecord from './ToRecord';
import { textLang } from '@/lib/text-lang';

export const generateMetadata = titled('Removed posts and comments', { robots: { index: false } });
export const dynamic = 'force-dynamic';

/** What the owner of the site took down from this person: the words, the reason, and one chance to ask for a second look. */
/* eslint-disable @typescript-eslint/no-explicit-any */
export default async function Removed({ searchParams }: { searchParams: Promise<{ n?: string; r?: string }> }) {
  const tr = await getT(); const lang = await getLang(); const sp = await searchParams; const n = howMany(sp.n);
  if (!isLive()) redirect('/account');
  const me = await getMe(); if (!me) redirect('/login?next=/account/removed');
  const sb = await supabaseServer(); const mine = () => sb.from('removed_things').select('id, what, thing_id, body, photos, link, reason, words, objection, objected_at, decision, answer, decided_at, created_at').eq('author_id', me.id);
  const { list: rows, more } = cut((read(await mine().order('created_at', { ascending: false }).order('id').limit(n + 1)) ?? []) as any[], n);
  // the record a note leads to, when it is older than the ones shown (ToRecord): it stands above the list
  const far = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(sp.r ?? '') && !rows.some((r) => r.id === sp.r) ? read(await mine().eq('id', sp.r!).maybeSingle()) as any : null;
  const shut = me.pro?.status === 'suspended'; // the page of the pro is closed, and the posts with it (posts_read)
  // put back, but what it stood under is removed: nobody sees it, and its link opens nothing (0112)
  const back = rows.concat(far ?? []).filter((r) => r.decision === 'back'), hid = back.length ? extra(await sb.rpc('my_removed_under')) as { id: string }[] | null : [], under = new Set((hid ?? []).map((x) => x.id));
  // put back, and removed once more after that: it has a newer card, and this one does not say that it stands on the site
  const same = (a: any, b: any) => a.what === b.what && a.thing_id === b.thing_id && Date.parse(b.created_at) > Date.parse(a.created_at);
  const later = far?.decision === 'back' ? extra(await mine().eq('what', far.what).eq('thing_id', far.thing_id).gt('created_at', far.created_at).limit(1)) : [];
  const gone = (r: any) => r.decision === 'back' && (r.id === far?.id ? Boolean(later?.length) : rows.some((x) => same(r, x)));
  // put back, and not to be found any more: deleted since, or closed to its writer with what it stood under (the Lounge is open to approved pros only)
  const { lost, unread } = await goneSince(sb, back.filter((r) => !gone(r) && (r.id !== far?.id || later) && (r.what !== 'lounge' || me.pro?.status === 'verified')));
  const isBack = (r: any) => r.decision === 'back' && !gone(r) && !under.has(r.id) && !lost.has(`${r.what}:${r.thing_id}`);
  // (one of these questions got no answer: the decision is told, and nothing says or links that it stands there now)
  const stands = (r: any) => isBack(r) && !unread.has(r.what) && Boolean(hid || !goesWith(r.what)) && Boolean(r.id !== far?.id || later);
  const Card = ({ r }: { r: any }) => (
    <article id={`r-${r.id}`} className="card formcard rep-card">
      {/* (closed photos: it was a post for friends; without them nothing says who read it) */}
      <span><b>{tr(isThing(r.what) ? thingSay(r.what, (r.photos ?? []).some((u: string) => u.startsWith(CLOSED)) || undefined).name : 'A post or a comment')}</b> <span className="mu xs">· {dateLabel(r.created_at, lang)}</span>{' '}
        <span className={`badge ${stands(r) ? 'ok' : 'n'}`}>{tr(r.decision !== 'back' || gone(r) ? 'Removed' : stands(r) ? 'Back on the site' : 'Allowed again')}</span></span>
      {r.body && <blockquote className="rep-text rep-was" lang={textLang(r.body)}>{r.body}</blockquote>}
      <PhotoGrid photos={ourPhotos(r.photos)} tr={tr} />
      <span><b>{tr('Why:')}</b> {tr(reasonSay(r.reason))}{r.words && <><br /><span className="rep-text" lang={textLang(r.words)}>{tr('“{q}”', { q: r.words })}</span></>}<br /><Link className="sm tap" href="/rules#community">{tr('Read the rule')}</Link></span>
      {r.objection && <span className="sm"><b>{tr('You asked to look again:')}</b> <span className="rep-text" lang={textLang(r.objection)}>{r.objection}</span></span>}
      {r.decision
        ? <p className="note" style={{ margin: 0 }}>{tr(r.decision !== 'back' ? 'We looked again. It stays removed.' : gone(r) ? 'We looked again and put it back. Later it was removed once more: the reason stands on its newer card.' : under.has(r.id) ? 'We looked again: it may stand on the site. But what it stood under was removed, so nobody sees it now.' : isBack(r) ? 'We looked again and put it back.' : goesWith(r.what) ? 'We looked again and put it back. Since then it, or what it stood under, was deleted or closed to you.' : 'We looked again and put it back. You have deleted it since.')}{r.answer && <><br /><span className="rep-text" lang={textLang(r.answer)}>{tr('“{q}”', { q: r.answer })}</span></>}{stands(r) && r.link && <> <Link href={r.link}>{tr('Open it')}</Link></>}</p>
        : r.objection ? <p className="note" style={{ margin: 0 }}>{tr('A person looks at it again and answers within 3 business days.')}</p>
        : <details className="rep-ask"><summary className="btn ghost sm">{tr('Do not agree? Ask to look again')}</summary>
            <ActionForm action={askAgain} draft={`again_${r.id}`} className="list" style={{ marginTop: 10 }}>
              <input type="hidden" name="id" value={r.id} />
              <label className="f">{tr('Why should it come back?')}<textarea className="inp" name="words" maxLength={500} required style={{ minHeight: 64 }} /></label>
              <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Ask to look again')}</button>
            </ActionForm></details>}
    </article>);
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 680 }}>
      <div className="eyebrow"><Link href="/account/settings">{tr('Settings')}</Link></div>
      <h1 className="pt">{tr('Removed posts and comments')}</h1>
      <p className="mu">{tr('A person decides what is removed, not a program. If you do not agree, ask once to look again: the answer comes within 3 business days.')} <Link href="/rules#community">{tr('Rules for posts and comments')}</Link></p>
      {shut && <div className="list" style={{ marginBottom: 18 }}><AskCheck kind="pro" id={me.id} tr={tr} lang={lang} />
        <p className="mu sm">{tr('While your page is closed, others do not see your posts either. They come back by themselves when the page is approved.')}</p></div>}
      {far && <div className="list" style={{ marginBottom: 18 }}><Card r={far} /></div>}
      <div className="list" id="records">
        {rows.map((r) => <Card key={r.id} r={r} />)}
        {!rows.length && <div className="card empty">{tr('Nothing of yours was removed.')}</div>}
      </div>
      <MoreLink href={moreHref('/account/removed', { r: far?.id }, n)} more={more} n={rows.length} />
      <ToRecord />
    </div></section>
  );
}
