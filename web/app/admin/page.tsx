import { resolveProblem } from '@/app/orders/actions';
import ActionForm from '@/components/ActionForm';
import { reviewStars } from '@/lib/reviews';
import AdminReports, { openReports } from '@/components/AdminReports';
import CslbMark from '@/components/CslbMark';
import { extList } from '@/lib/ext-sites';
import CslbUpload from '@/components/CslbUpload';
import { ANSWER_HOURS, PROBLEM_KINDS } from '@/lib/orders';
import { getLang, getT, titled } from '@/lib/i18n';
import { yearsWord } from '@/lib/i18n-base';
/* eslint-disable @next/next/no-img-element */
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { TRADES, type Trade } from '@/lib/catalog';
import { journalSay } from '@/lib/things';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { dateLabel, TZ } from '@/lib/time';
import { approveCompany, approvePro, countFlagged, hideFlagged, hideReview, keepFlagged, keepReview, rejectCompany, rejectPro, licenseFound, licenseNotFound, extOk, extRemove } from './actions';

export const generateMetadata = titled('Admin');
/* eslint-disable @typescript-eslint/no-explicit-any */
const cslb = (n: string) => `https://www.cslb.ca.gov/OnlineServices/CheckLicenseII/LicenseDetail.aspx?LicNum=${encodeURIComponent(n)}`;
const REASON: Record<string, string> = { not_a_customer: 'Not a real customer', extortion: 'Threat or demand', abuse: 'Abuse or hate', personal_data: 'Personal data', competitor: 'Competitor', other: 'Other' };

export default async function Admin({ searchParams }: { searchParams: Promise<{ lic?: string; review?: string }> }) {
  const tr = await getT(); const lang = await getLang(); const sp = await searchParams; const licNote = sp.lic; const licChanged = licNote === 'changed';
  if (!isLive()) return <section className="sec pad"><div className="in"><h1 className="pt">{tr("Admin")}</h1><p className="mu">{tr("Demo mode.")}</p></div></section>;
  const me = await getMe();
  if (!me) redirect('/login?next=/admin');
  if (me.role !== 'admin') redirect('/');
  const sb = await supabaseServer();
  const [{ data: pros }, { data: cos }, { data: reports }, { count: live }, { data: problems }, { data: flagged }] = await Promise.all([
    sb.from('pros').select('id, slug, display_name, business_name, trade, license_no, license_auto, photo_url, area, years_exp, insured, insurance_claimed, insurance_kind, created_at, company:companies(name, license_no)').eq('status', 'pending').order('created_at'),
    sb.from('companies').select('id, slug, name, trade, license_no, city, owner_id, created_at').eq('status', 'pending').order('created_at'),
    sb.from('review_reports').select('id, reason, details, created_at, review:reviews(id, body, overall, punctuality, workmanship, cleanliness, communication, pricing, author_name, pro:pros(display_name, slug))').eq('status', 'open').order('created_at'),
    sb.from('pros').select('id', { count: 'exact', head: true }).eq('status', 'verified'),
    // every open report, page by page; null when they could not be read (the page then says so, not "No open problems")
    (async () => {
      const out: any[] = [];
      for (let a = 0; a < 20000; a += 1000) {
        const { data, error } = await sb.from('problems').select('*').eq('status', 'open').order('created_at').order('id').range(a, a + 999);
        if (error) return { data: null };
        out.push(...(data ?? [])); if ((data ?? []).length < 1000) break;
      }
      return { data: out };
    })(),
    sb.from('reviews').select('id, client_id, author_name, body, overall, punctuality, workmanship, cleanliness, communication, pricing, weight, weight_reason, created_at, pro:pros(display_name, slug)').eq('needs_review', true).eq('hidden', false).order('created_at').limit(50),
  ]);
  // The chat of each reported job (the report form tells the client the team sees it), read through the admins-only
  // function of 0087; chats stay closed to admins otherwise.
  // Every open report gets its chat (ten reads at a time); a chat that could not be read says so on its card.
  const problemChats = new Map<string, any[] | null>();
  const openProblems = (problems ?? []) as any[];
  for (let i = 0; i < openProblems.length; i += 10) {
    await Promise.all(openProblems.slice(i, i + 10).map(async (p: any) => {
      const { data, error } = await sb.rpc('admin_problem_chat', { p_id: p.id });
      problemChats.set(p.id, error ? null : ((data ?? []) as any[]).reverse());
    }));
  }
  // licenses added or corrected by pros whose profile is already public
  const { data: licQueue } = await sb.from('pros').select('id, slug, display_name, trade, license_no, license_auto, created_at').eq('status', 'verified').eq('license_status', 'pending').not('license_no', 'is', null).order('created_at');
  const { data: lastImport } = await sb.from('cslb_imports').select('rows, data_date, created_at').order('id', { ascending: false }).limit(1).maybeSingle();
  const { data: extQueue } = await sb.from('pros').select('id, slug, display_name, ext_links').is('ext_checked_at', null).neq('ext_links', '{}').eq('is_demo', false).order('created_at').limit(50);
  const { data: tradeReqs } = await sb.from('trade_requests').select('name, created_at').order('created_at', { ascending: false }).limit(500);
  const tradeCounts = [...(tradeReqs ?? []).reduce((m: Map<string, number>, r: any) => { const k = String(r.name).trim().toLowerCase(); m.set(k, (m.get(k) ?? 0) + 1); return m; }, new Map<string, number>())].sort((a, b) => b[1] - a[1]);
  const authors = [...new Set((flagged ?? []).map((r: any) => r.client_id as string))];
  const { data: history } = authors.length ? await sb.from('reviews').select('client_id, overall, punctuality, workmanship, cleanliness, communication, pricing, weight, pro:pros(display_name, slug)').in('client_id', authors) : { data: [] as any[] };
  const sc = (r: any) => reviewStars(r).toFixed(1); // the overall stars (an older review: the average of its skills)
  const WHY: Record<string, string> = { competitor: 'Praises one pro, very low marks to well-rated others', harsh: 'Much lower than other clients give the same pros', praise: 'Much higher than other clients give the same pros' };
  const said = await openReports();
  const { data: journal } = await sb.from('admin_log').select('id, action, target, note, created_at').order('created_at', { ascending: false }).limit(50);
  const { count: ideasOpen } = await sb.from('lounge_posts').select('id', { count: 'exact', head: true }).eq('kind', 'idea').is('idea_status', null);
  return (
    <section className="sec pad"><div className="in">
      <div className="eyebrow">{tr("Moderation")}</div><h1 className="pt">{tr("Admin")}</h1>
      {licChanged && <p className="card sm" role="alert">{tr('The license number changed while you were checking it, so nothing was confirmed. Check the new number on the CSLB site and decide again.')}</p>}
      {licNote === 'format' && <p className="card sm" role="alert">{tr('This is not a CSLB license number (it has 5 to 8 digits), so the company was not approved. Ask the company for its license number.')}</p>}
      {sp.review === 'busy' && <p className="card sm" role="alert">{tr('The review was not hidden, and nothing else was changed. Please try again.')}</p>}
      {sp.review === 'failed' && <p className="card sm" role="alert">{tr('The decision was not saved, and nothing was changed. Please try again.')}</p>}
      {licNote === 'insurance-kind' && <p className="card sm" role="alert">{tr('Choose the kind of insurance you saw: the pro page names it. Nothing was saved.')}</p>}
      {licNote === 'format-pro' && <p className="card sm" role="alert">{tr('This is not a CSLB license number (it has 5 to 8 digits), so the license was not confirmed. Ask the pro for the license number.')}</p>}
      <p className="mu sm">{tr('{n} verified pros live. Check each license on the CSLB site before approving.', { n: live ?? 0 })}</p>
      <p className="sm"><a href="/lounge?kind=idea">{tr('Ideas for the site from pros')}</a>: {tr('{n} waiting for your answer', { n: ideasOpen ?? 0 })}</p>

      {/* The page is long: what waits for a decision, with a jump to it. */}
      <nav className="chips adm-wait" aria-label={tr('Waiting for you')}>
        {([['#licenses', 'Licenses to check', (licQueue ?? []).length], ['#pros', 'Pros waiting', (pros ?? []).length], ['#companies', 'Companies waiting', (cos ?? []).length], ['#review-reports', 'Review reports', (reports ?? []).length],
          ['#reports', 'Reports from people', said.groups.length + said.chats.length], ['#again', 'Writers ask to look again', said.again.length], ['#problems', 'Problems on orders', (problems ?? []).length]] as [string, string, number][])
          .filter(([, , n]) => n > 0).map(([h, l, n]) => <a key={h} href={h} className="chip hot">{tr(l)} · <b>{n}</b></a>)}
      </nav>

      <h2 className="h3">{tr('CSLB license list')}</h2>
      <p className="mu sm">{lastImport ? tr('Last upload: {n} licenses, list of {d}.', { n: Number(lastImport.rows).toLocaleString('en-US'), d: lastImport.data_date ?? '—' }) : tr('Not uploaded yet.')}</p>
      <div style={{ marginBottom: 24 }}><CslbUpload /></div>

      <h2 className="h3" id="licenses">{tr('Licenses to check')} ({(licQueue ?? []).length})</h2>
      {(licQueue ?? []).length ? <div className="list" style={{ marginBottom: 24 }}>{(licQueue ?? []).map((p: any) => (
        <div key={p.id} className="card bk lic-q">
          <span><b>{p.display_name}</b> <span className="mu sm">· {tr(TRADES[p.trade as Trade]?.name ?? '')} · {tr('wants license')} <b>#{p.license_no}</b> ({TRADES[p.trade as Trade]?.license || 'B'})</span><br />
            <CslbMark a={p.license_auto} admin proName={p.display_name} /><br />
            <a href={cslb(p.license_no)} target="_blank" rel="noreferrer">{tr('Open in CSLB')} ↗</a> <span className="mu xs">· {tr('Check: the license is active, the class fits the trade, the name matches the pro.')}</span></span>
          <span className="chips">
            <form action={licenseFound}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="lic" value={p.license_no ?? ''} /><button className="btn sm">✓ {tr('Confirm')}</button></form>
            <form action={licenseNotFound}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="lic" value={p.license_no ?? ''} /><button className="btn ghost sm">✕ {tr('Not found')}</button></form>
          </span>
        </div>))}</div> : <p className="mu sm" style={{ marginBottom: 24 }}>{tr('No licenses waiting.')}</p>}

      <h2 className="h3">{tr('Profiles on other sites to check')} ({(extQueue ?? []).length})</h2>
      {(extQueue ?? []).length ? <div className="list" style={{ marginBottom: 24 }}>{(extQueue ?? []).map((p: any) => (
        <div key={p.id} className="card bk lic-q">
          <span><Link href={`/pro/${p.slug}`}><b>{p.display_name}</b></Link><br />
            <span className="chips">{extList(p.ext_links).map((x) => <a key={x.key} href={x.url} target="_blank" rel="noreferrer">{x.name} ↗</a>)}</span>
            <span className="mu xs"> · {tr('Check: the same name, trade and city as the pro.')}</span></span>
          <span className="chips">
            <form action={extOk}><input type="hidden" name="id" value={p.id} /><button className="btn sm">✓ {tr('These are theirs')}</button></form>
            <form action={extRemove}><input type="hidden" name="id" value={p.id} /><button className="btn ghost sm">✕ {tr('Remove links')}</button></form>
          </span>
        </div>))}</div> : <p className="mu sm" style={{ marginBottom: 24 }}>{tr('Nothing to check.')}</p>}

      <h2 className="h3" id="pros">{tr('Pros waiting')} ({(pros ?? []).length})</h2>
      <div className="list">
        {(pros ?? []).map((p: any) => {
          const lic = p.license_no ?? p.company?.license_no;
          return (
            <form key={p.id} action={approvePro} className="card formcard">
              <input type="hidden" name="id" value={p.id} /><input type="hidden" name="lic" value={p.license_no ?? ''} />
              <div style={{ display: 'grid', gridTemplateColumns: '84px 1fr', gap: 14 }}>
                {p.photo_url ? <img src={p.photo_url} alt="" style={{ width: 84, height: 104, objectFit: 'cover', borderRadius: 12 }} /> : <span className="badge e" style={{ alignSelf: 'start', justifySelf: 'start' }}>{tr("No photo")}</span>}
                <div>
                  <b>{p.display_name}</b> <span className="mu sm">· {tr(TRADES[p.trade as Trade].name)} · {p.area ? `${p.area} · ` : ''}{p.years_exp != null ? `${p.years_exp} ${yearsWord(p.years_exp, lang)} · ` : ''}{tr('signed up')} {dateLabel(p.created_at, lang)}</span><br />
                  <span className="sm">{p.company ? `${tr('Technician at')} ${p.company.name}` : p.business_name ? `${tr('Business name')}: ${p.business_name}` : tr('Independent')} · {tr('License')}: {lic ? <a href={cslb(lic)} target="_blank" rel="noreferrer">#{lic} ({tr('check on CSLB')})</a> : tr('none (handyman)')}</span><br />
                  <Link className="xs" href={`/pro/${p.slug}`}>{tr("Open profile")}</Link>
                </div>
              </div>
              <div className="chips">
                {p.license_no && <><CslbMark a={p.license_auto} admin proName={p.display_name} /><br /></>}<label className="chk"><input type="checkbox" name="license_ok" defaultChecked={!lic || p.license_auto?.result === 'ok'} /> {tr("License active and name matches")}</label>
                <label className="chk"><input type="checkbox" name="id_ok" /> {tr("ID matches photo")}</label>
                <label className="chk"><input type="checkbox" name="insured_ok" defaultChecked={p.insured} /> {tr("Insurance seen")}{p.insurance_claimed && <span className="mu xs"> · {tr("the pro says they are insured")}</span>}</label>
                {/* The kind of insurance on the document: the public page names it ("Liability insurance · seen Dec 2026"). */}
                <select className="inp" name="insurance_kind" defaultValue={p.insurance_kind ?? ''} aria-label={tr('Kind of insurance seen')} style={{ maxWidth: 260 }}>
                  <option value="">{tr('Kind of insurance seen')}</option>
                  <option value="liability">{tr('General liability')}</option>
                  <option value="workers_comp">{tr('Workers’ compensation')}</option>
                  <option value="both">{tr('General liability and workers’ compensation')}</option>
                </select>
              </div>
              <input className="inp" name="reason" aria-label={tr('Reason if rejecting (sent to the pro)')} placeholder={tr('Reason if rejecting (sent to the pro)')} />
              <div className="chips"><button className="btn sm">{tr("Approve")}</button><button className="btn ghost sm" formAction={rejectPro}>{tr("Reject")}</button></div>
            </form>
          );
        })}
        {!(pros ?? []).length && <div className="card empty">{tr("No pros waiting.")}</div>}
      </div>

      <h2 className="h3" id="companies" style={{ marginTop: 28 }}>{tr('Companies waiting')} ({(cos ?? []).length})</h2>
      <div className="list">
        {(cos ?? []).map((c: any) => (
          <form key={c.id} action={approveCompany} className="card formcard">
            <input type="hidden" name="id" value={c.id} /><input type="hidden" name="owner" value={c.owner_id} /><input type="hidden" name="lic" value={c.license_no ?? ''} />
            <div><b>{c.name}</b> <span className="mu sm">· {tr(TRADES[c.trade as Trade].name)} · {c.city}</span><br />
              <span className="sm">{tr('License')}: {c.license_no ? <a href={cslb(c.license_no)} target="_blank" rel="noreferrer">#{c.license_no} ({tr('check on CSLB')})</a> : tr('none')}</span></div>
            <input className="inp" name="reason" aria-label={tr('Reason if rejecting')} placeholder={tr('Reason if rejecting')} />
            <div className="chips"><button className="btn sm">{tr("Approve")}</button><button className="btn ghost sm" formAction={rejectCompany}>{tr("Reject")}</button></div>
          </form>
        ))}
        {!(cos ?? []).length && <div className="card empty">{tr("No companies waiting.")}</div>}
      </div>

      <h2 className="h3" id="review-reports" style={{ marginTop: 28 }}>{tr('Review reports')} ({(reports ?? []).length})</h2>
      <p className="mu xs">{tr("Hide a review only if it breaks the rules (fake, threat, abuse, personal data, competitor). Honest negative reviews stay (FTC rule, California Civil Code §1670.8).")}</p>
      <div className="list">
        {(reports ?? []).map((r: any) => (
          <form key={r.id} action={keepReview} className="card formcard">
            <input type="hidden" name="id" value={r.id} /><input type="hidden" name="review" value={r.review?.id} />
            <div><span className="status">{tr(REASON[r.reason])}</span> <span className="mu xs">· {dateLabel(r.created_at, lang)}</span></div>
            <div className="note">“{r.review?.body || tr('(no text)')}” <span className="mu xs">· {r.review?.author_name} → <Link href={`/pro/${r.review?.pro?.slug}`}>{r.review?.pro?.display_name}</Link></span></div>
            {r.details && <div className="sm">{tr('Pro says:')} {r.details}</div>}
            <div className="chips"><button className="btn sm" formAction={hideReview}>{tr("Hide review")}</button><button className="btn ghost sm">{tr("Keep review")}</button></div>
          </form>
        ))}
        {!(reports ?? []).length && <div className="card empty">{tr("No open reports.")}</div>}
      </div>

      <h2 className="h3" style={{ marginTop: 28 }}>{tr('Suspicious review patterns')} ({(flagged ?? []).length})</h2>
      <p className="mu xs">{tr('Found automatically. The review stays visible; only its weight in the rating changes. Count in full if the pattern is explained (for example, the author really had bad luck). Hide only if a rule is broken.')}</p>
      <div className="list">
        {(flagged ?? []).map((r: any) => (
          <form key={r.id} action={keepFlagged} className="card formcard">
            <input type="hidden" name="review" value={r.id} />
            <div><span className="status">{tr(WHY[r.weight_reason] ?? 'Unusual pattern')}</span> <span className="mu xs">· {tr('counts')} {Math.round(Number(r.weight) * 100)}% · {dateLabel(r.created_at, lang)}</span></div>
            <div className="note">★ {sc(r)} “{r.body || tr('(no text)')}” <span className="mu xs">· {r.author_name} → <Link href={`/${r.pro?.slug}`}>{r.pro?.display_name}</Link></span></div>
            <div className="sm mu">{tr('All reviews by this author')}: {(history ?? []).filter((h: any) => h.client_id === r.client_id).map((h: any) => `${h.pro?.display_name} ★${sc(h)}`).join(' · ')}</div>
            <div className="chips"><button className="btn sm" formAction={countFlagged}>{tr('Count in full')}</button><button className="btn ghost sm">{tr('Keep reduced')}</button><button className="btn ghost sm" formAction={hideFlagged}>{tr('Hide (rule broken)')}</button></div>
          </form>
        ))}
        {!(flagged ?? []).length && <div className="card empty">{tr('Nothing suspicious right now.')}</div>}
      </div>

      <h2 className="h3" style={{ marginTop: 28 }}>{tr('Trades pros asked for')} ({tradeCounts.length})</h2>
      {tradeCounts.length ? <div className="chips">{tradeCounts.map(([n, k]) => <span key={n} className="chip">{n} · {k}</span>)}</div> : <p className="mu sm">{tr('No requests yet.')}</p>}

      <AdminReports d={said} tr={tr} lang={lang} />

      <h2 className="h3" id="problems" style={{ marginTop: 28 }}>{tr('Problems on orders')} ({(problems ?? []).length})</h2>
      <div className="list">
        {(problems ?? []).map((p: any) => (
          <ActionForm key={p.id} action={resolveProblem} className="card formcard"><input type="hidden" name="id" value={p.id} />
            <span><b>{tr(PROBLEM_KINDS[p.kind as keyof typeof PROBLEM_KINDS] ?? p.kind)}</b> · <Link href={`/orders/${p.booking_id}`}>{tr('Open order')}</Link> <span className="mu xs">· {new Date(p.created_at).toLocaleString('en-US', { timeZone: TZ })}</span></span>
            <span className="sm" style={{ whiteSpace: 'pre-wrap' }}>{p.body}</span>
            {/* the other side's answer (48 hours by /rules): the team reads both before it answers */}
            {p.kind !== 'behavior' && (p.answer ? <div className="reply"><b className="xs acc-t" style={{ display: 'block' }}>{tr('Answer of the other side')}{p.answered_at ? ` · ${new Date(p.answered_at).toLocaleString('en-US', { timeZone: TZ })}` : ''}</b><span className="sm" style={{ whiteSpace: 'pre-wrap' }}>{p.answer}</span></div>
              : <span className="mu xs">⏳ {Date.now() - new Date(p.created_at).getTime() < ANSWER_HOURS * 36e5 ? tr('The other side has not answered yet: it has until {time}.', { time: new Date(new Date(p.created_at).getTime() + ANSWER_HOURS * 36e5).toLocaleString('en-US', { timeZone: TZ }) }) : tr('The other side has not answered in 48 hours.')}</span>)}
            {p.kind === 'behavior' && <span className="mu xs">🔒 {tr('About behavior: only the person who wrote it and the team see this report. Your answer goes to them only.')}</span>}
            {problemChats.get(p.id) === null && <span className="err xs">{tr('The job’s chat could not be loaded. Reload the page.')}</span>}
            {(problemChats.get(p.id) ?? []).length > 0 && <details className="admin-chat"><summary className="sm">💬 {tr('The job’s chat')} ({(problemChats.get(p.id) ?? []).length})</summary>
              <ol className="admin-chat-list">{(problemChats.get(p.id) ?? []).map((m: any, k: number) => <li key={k} className={`xs who-${m.who}`}>
                <span className="mu">{new Date(m.at).toLocaleString('en-US', { timeZone: TZ })} · {tr(m.who === 'client' ? 'Client' : m.who === 'auto' ? 'Automatic' : 'Pro')}:</span> <span style={{ whiteSpace: 'pre-wrap' }}>{m.body}</span>
                {/* a private chat photo opens through the site's own address, which lets admins in (chat_photo_visible) */}
                {m.photo_url && (String(m.photo_url).startsWith('/chat-photo/') || /^https?:\/\//.test(String(m.photo_url))) && <> <a href={m.photo_url} target="_blank" rel="noopener noreferrer">📷 {tr('Photo')}</a></>}</li>)}</ol></details>}
            <textarea className="inp" name="resolution" required minLength={5} maxLength={1000} placeholder={tr(p.kind === 'behavior' ? 'Answer to the person who wrote it (they will see it on the order)' : 'Answer to both sides (they will see it on the order)')} style={{ minHeight: 60 }} />
            <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Send the answer')}</button>
          </ActionForm>))}
        {problems === null ? <p className="err" role="alert">{tr('The reports could not be loaded. Reload the page.')}</p>
          : !problems.length && <div className="card empty">{tr('No open problems.')}</div>}
      </div>
      <h2 className="h3" style={{ marginTop: 28 }}>{tr('Journal')} ({(journal ?? []).length})</h2>
      <p className="mu xs">{tr('The last 50 decisions made on this page. Entries cannot be edited or erased.')}</p>
      <div className="list admin-log" style={{ gap: 4 }}>
        {(journal ?? []).map((j: any) => { const say = journalSay(j.action, j.note ?? '', tr) ?? { action: tr(j.action), note: j.note }; return <div key={j.id} className="sm"><span className="mu xs">{new Date(j.created_at).toLocaleString({ en: 'en-US', es: 'es-US', ru: 'ru-RU' }[lang], { timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span> · <b>{say.action}</b> · {j.target}{say.note ? <span className="mu"> — {say.note}</span> : null}</div>; })}
        {!(journal ?? []).length && <div className="mu sm">{tr('Nothing yet.')}</div>}
      </div>
    </div></section>
  );
}
