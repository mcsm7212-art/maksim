import { otherRole } from '@/lib/mode';
import RolePrompt from '@/components/RolePrompt';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import ActionForm from '@/components/ActionForm';
import Figure from '@/components/Figure';
import Press from '@/components/Press';
import LicenseTag from '@/components/LicenseTag';
import SaveButton from '@/components/SaveButton';
import { inTurn } from '@/components/LineCard';
import CopyLink from '@/components/CopyLink';
import { shareList } from './actions';
import { blockStep } from '@/app/report/actions';
import { getMe } from '@/lib/auth';
import { tradeLabel, type Trade } from '@/lib/catalog';
import { getLang, getT, titled } from '@/lib/i18n';
import { jobName, JOB_NAME_COLS } from '@/lib/job-name';
import { mySaves } from '@/lib/social';
import PeerPicks from '@/components/PeerPicks';
import { similarPicks } from '@/lib/discovery';
import { clientArea, listPros, takesJobs } from '@/lib/data';
import { LICENSE_COLS, licenseOf, ownTrade, type LicenseInfo } from '@/lib/license-of';
import { getLoc } from '@/lib/loc';
import { takesVisits } from '@/lib/pro-price';
import { read } from '@/lib/read';
import { siteState } from '@/lib/site-state';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { dateLabel } from '@/lib/time';
import { bookAgainHref } from '@/lib/orders';

export const generateMetadata = titled('My pros');
/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = { id: string; slug: string; name: string; trade: Trade; customTrade: string | null; photo: string | null; accent: string; area: string; status: 'saved' | 'hidden' | null;
  lic: LicenseInfo; unchecked: boolean; demo: boolean; /** a visit can be asked for now (takesVisits) */ open: boolean; /** by me */ blocked: boolean;
  // the last finished job, and where "Book again" sends it: through the company office when a company did the job
  lastJob?: { id: string; service: string | null; date: string; serviceId: string | null; tier: string; again: string | null; co: boolean }; jobs: number };
const COLS = 'id, slug, status, is_demo, accepting, paused_until, min_job, display_name, trade, custom_trade, photo_url, accent, area, ' + LICENSE_COLS;

export default async function MyPros() {
  if (await otherRole('client')) return <RolePrompt kind="client" back="/my-pros" />;
  const tr = await getT(); const lang = await getLang();
  if (!isLive()) return <section className="sec pad"><div className="in"><h1 className="pt">{tr('My pros')}</h1><p className="mu">{tr('Demo mode: accounts turn on when the database is connected.')}</p></div></section>;
  const me = await getMe();
  if (!me) redirect('/login?next=/my-pros');
  const sb = await supabaseServer();
  const saves = await mySaves(), { show } = await siteState(); // (while “Work & tips” is not in the menu, nobody is sent there)
  // (a database that does not answer never looks like an empty address book: read())
  const [bookings, savedPros, blocks, list] = await Promise.all([
    sb.from('bookings').select('id, status, created_at, starts_at, tier, company_id, ' + JOB_NAME_COLS + ', company:companies(slug), pro:pros!bookings_pro_id_fkey(' + COLS + ')').eq('client_id', me.id).not('pro_id', 'is', null).order('created_at', { ascending: false }).limit(200).then((r) => read<any[] | null>(r)),
    saves.size ? sb.from('pros').select(COLS).in('id', [...saves.keys()]).then((r) => read<any[] | null>(r)) : [],
    sb.from('user_blocks').select('blocked_id').eq('user_id', me.id).then((r) => read<any[] | null>(r)),
    sb.from('pro_lists').select('token').eq('user_id', me.id).maybeSingle().then((r) => read<any>(r)),
  ]);
  const blocked = new Set((blocks ?? []).map((b) => b.blocked_id as string));
  const rows = new Map<string, Row>();
  const add = (p: any) => { if (p && !rows.has(p.id)) rows.set(p.id, { id: p.id, slug: p.slug, name: p.display_name, trade: p.trade, customTrade: ownTrade(p.custom_trade, licenseOf(p).license), photo: p.photo_url, accent: p.accent ?? '#B57A50', area: clientArea(p), status: saves.get(p.id) ?? null,
    lic: licenseOf(p), unchecked: p.status === 'pending' && !p.is_demo, demo: Boolean(p.is_demo), open: takesVisits({ accepting: takesJobs(p), trade: p.trade, license: licenseOf(p).license, minJob: p.min_job != null ? Number(p.min_job) : null }), blocked: blocked.has(p.id), jobs: 0 }); };
  (savedPros ?? []).forEach(add);
  for (const b of (bookings ?? []) as any[]) {
    add(b.pro); const r = rows.get(b.pro?.id); if (!r) continue;
    if (b.status === 'done') r.jobs++;
    // "Last job" is the last finished one (a cancelled or open request is not a job done together)
    if (!r.lastJob && b.status === 'done') r.lastJob = { id: b.id, service: jobName(b, lang, '') || null, date: b.starts_at ?? b.created_at, serviceId: b.service_id, tier: b.tier,
      again: bookAgainHref({ id: b.id, service_id: b.service_id, own_job: b.own_job, company_id: b.company_id, pro: { slug: b.pro?.slug }, company: b.company }), co: Boolean(b.company_id) };
  }
  const shareToken = (list?.token as string | undefined) ?? null;
  const all = [...rows.values()];
  const saved = all.filter((r) => r.status === 'saved').sort((a, b) => a.trade.localeCompare(b.trade));
  // a saved pro whose page is closed cannot be shown: the list says so instead of just getting shorter
  const gone = [...saves].some(([id, s]) => s === 'saved' && !rows.has(id));
  const history = all.filter((r) => !r.status);
  const hidden = all.filter((r) => r.status === 'hidden');
  const simMap = await similarPicks(null, 8);
  // In the order of every list of pros on the site (a good reputation first, then the nearest); how many clients chose
  // each one is said on the card. A pro this client blocked is not proposed.
  const simPros = simMap.size ? inTurn((await listPros()).filter((p) => simMap.has(p.id) && !blocked.has(p.id)), (await getLoc()).pt) : [];

  const Card = ({ r }: { r: Row }) => (
    <div className="card bk" style={{ ['--acc' as string]: r.accent }}>
      <span style={{ display: 'flex', gap: 12, alignItems: 'center', minWidth: 0 }}>
        <Link href={`/${r.slug}`} style={{ width: 56, height: 64, borderRadius: 12, overflow: 'hidden', flex: 'none', display: 'block' }}><Figure name={r.name} accent={r.accent} photo={r.photo} /></Link>
        <span style={{ minWidth: 0 }}><Link href={`/${r.slug}`}><b>{r.name}</b></Link><br />
          <span className="mu sm">{tr(tradeLabel(r))}{r.area ? ` · ${r.area}` : ''}{r.jobs ? ` · ${tr(r.jobs === 1 ? '{n} job together' : '{n} jobs together', { n: r.jobs })}` : ''}</span>
          {r.lastJob && <><br /><span className="mu xs">{tr('Last job')}: {r.lastJob.service ?? tr('Estimate visit')} · {dateLabel(r.lastJob.date, lang)}</span></>}
          {/* the same marks as on the pro's card in the search (California: the license line goes wherever a pro is shown) */}
          <span className="pc-badges">{r.demo ? <span className="badge p">{tr('Demo profile')}</span> : <LicenseTag license={r.lic.license} state={r.lic.state} company={r.lic.company} tr={tr} className="lic-tag xs" />}
            {r.unchecked && <span className="badge p">{tr('New · not checked yet')}</span>}{!r.demo && !r.open && <span className="badge n">{tr('Not taking jobs now')}</span>}
            {r.blocked && <span className="badge e">🚫 {tr('You blocked this pro')}</span>}</span></span>
      </span>
      <span className="chips">
        {/* a company's job is booked again through that company; when it is not shown any more, there is no button. Nor for a
            pro who is paused, may take no job now or whom I blocked: the form would only refuse at its end */}
        {r.status !== 'hidden' && !r.blocked && (r.open || r.lastJob?.co) && (r.lastJob ? r.lastJob.again && <Link className="btn sm" href={r.lastJob.again}>{tr('Book again')}</Link>
          : <Link className="btn sm" href={`/book?${new URLSearchParams({ pro: r.slug })}`}>{tr('Book')}</Link>)}
        {r.blocked && <Press action={blockStep}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="on" value="0" /><input type="hidden" name="back" value="/my-pros" /><button className="btn ghost sm">{tr('Unblock')}</button></Press>}
        <SaveButton proId={r.id} initial={r.status} count={0} compact />
      </span>
    </div>
  );
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 820 }}>
      <div className="eyebrow">{tr('Your address book of trusted pros')}</div><h1 className="pt">♥ {tr('My pros')}</h1>
      <h2 className="h3">{tr('Saved')} <span className="mu sm">({saved.length})</span></h2>
      <div className="list">{saved.map((r) => <Card key={r.id} r={r} />)}
        {!saved.length && <div className="card empty">{tr(show.feed ? 'Press “♡ Save” on a pro’s page, and the pro appears here. Their new work shows in “Work & tips” under “My pros”, and in the search they have the mark “♥ My pro”.'
          : 'Press “♡ Save” on a pro’s page, and the pro appears here. In the search they have the mark “♥ My pro”.')}
          <span className="chips" style={{ justifyContent: 'center', marginTop: 10 }}><Link className="btn sm" href="/search">{tr('Find a pro')}</Link></span></div>}</div>
      {gone && <p className="mu sm">{tr('Some pros you saved are not shown: their pages are closed now.')}</p>}
      {/* a link that is on can be turned off also when the last pro has left the list */}
      {(saved.length > 0 || shareToken) && <div className="card share-list" style={{ padding: 14, marginTop: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <b>🔗 {tr('Share this list with neighbors')}</b>
        <span className="mu sm">{tr('By your link people see your first name, the pros you saved and the mark “Hired” on those who finished a job for you. Your address, the jobs, prices and chats are never shown.')}</span>
        {!saved.length && <span className="sm">{tr('Nobody is on the list now, but the link still works.')}</span>}
        {shareToken ? <div className="chips" style={{ alignItems: 'center' }}>
          <code className="sm" style={{ wordBreak: 'break-all' }}>novafides.pro/my-pros/shared/{shareToken}</code>
          <CopyLink url={`/my-pros/shared/${shareToken}`} />
          <Link className="btn ghost sm" href={`/my-pros/shared/${shareToken}`}>{tr('See how it looks')}</Link>
          <ActionForm action={shareList}><button className="btn ghost sm">{tr('Turn the link off')}</button></ActionForm>
        </div> : <ActionForm action={shareList}><input type="hidden" name="on" value="1" /><button className="btn sm">{tr('Create a link')}</button></ActionForm>}
      </div>}
      <PeerPicks pros={simPros} counts={simMap} title={tr('You may also like')} note={tr('Pros that clients with picks like yours are happy with, in any trade. Shown only when at least 3 clients agree; nobody sees who.')} />
      {history.length > 0 && <><h2 className="h3" style={{ marginTop: 26 }}>{tr('Pros from your orders')}</h2><div className="list">{history.map((r) => <Card key={r.id} r={r} />)}</div></>}
      {hidden.length > 0 && <><h2 className="h3" style={{ marginTop: 26 }}>{tr('Hidden')}</h2><p className="mu xs">{tr('These pros do not appear in your search.')}</p><div className="list">{hidden.map((r) => <Card key={r.id} r={r} />)}</div></>}
      {(blocks ?? []).length > 0 && <p className="mu xs" style={{ marginTop: 22 }}>🚫 {tr('Pros you blocked do not appear in your search either.')} <Link href="/account/contact#blocked">{tr('Blocked people')} →</Link></p>}
    </div></section>
  );
}
