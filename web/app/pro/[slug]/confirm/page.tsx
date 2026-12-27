import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import ActionForm from '@/components/ActionForm';
import Figure from '@/components/Figure';
import { tradeLabel } from '@/lib/catalog';
import { getMe } from '@/lib/auth';
import { getPro } from '@/lib/data';
import { callName } from '@/lib/display-name';
import { getT, titled } from '@/lib/i18n';
import { read } from '@/lib/read';
import { supabaseServer } from '@/lib/supabase/server';
import { pacificParts } from '@/lib/time';
import { addOutsideReview } from './actions';

export const generateMetadata = titled('Confirm a past job', { robots: { index: false } });
export const dynamic = 'force-dynamic';

/** The link a pro gives to people they worked for before NovaFides: "Confirm the job and leave a review". */
export default async function ConfirmPast({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params; const pro = await getPro(slug); if (!pro || pro.isDemo) notFound();
  if (pro.slug !== slug) redirect(`/pro/${pro.slug}/confirm`); // the link was given out with an address the pro had before
  const tr = await getT(); const me = await getMe();
  if (!me) redirect(`/login?next=${encodeURIComponent(`/pro/${pro.slug}/confirm`)}`);
  const { y: year } = pacificParts(new Date()); const first = callName(pro.name);
  // One review of a person for a pro: written again, it takes the place of the first (add_outside_review, 0103), so the form opens with it.
  const sb = await supabaseServer();
  // Not for somebody of the pro's own company, its owner or manager: the database refuses it (0109), and the page says it before.
  const team = !me.pro && me.companies.length > 0 && (read(await sb.from('company_members').select('company_id').eq('profile_id', pro.id).in('company_id', me.companies.map((c) => c.id)).limit(1)) ?? []).length > 0;
  const was = me.pro || team ? null : read(await sb.from('outside_reviews').select('job, job_year, rating, body').eq('pro_id', pro.id).eq('client_id', me.id).maybeSingle()) as { job: string; job_year: number | null; rating: number; body: string | null } | null;
  const years = Array.from({ length: 12 }, (_, i) => year - i); if (was?.job_year && !years.includes(was.job_year)) years.push(was.job_year);
  return (
    <section className="sec pad" style={{ ['--acc' as string]: pro.accent }}><div className="in" style={{ maxWidth: 640 }}>
      <header className="card pc" style={{ marginBottom: 16 }}>
        <span className="fig"><Figure name={pro.name} accent={pro.accent} photo={pro.photoUrl} /></span>
        <span><h1 className="pt" style={{ margin: 0 }}>{tr('Did {name} work for you?', { name: first })}</h1><span className="mu sm">{pro.name} · {tr(tradeLabel(pro))}</span></span>
      </header>
      <p className="mu sm">{tr('Confirm a job this pro did for you before or outside NovaFides and say how it went. Your review is shown on a separate shelf “Work outside NovaFides” with your first name and last initial. It does not change the rating.')}</p>
      {me.id === pro.id || me.pro || team
        ? <div className="card empty">{tr(me.id === pro.id ? 'This is your own link. Send it to people you worked for: by text, email or on a business card.' : team ? 'You are in the same company as this pro, so you cannot review their work.' : 'A pro account cannot leave this kind of review.')}</div>
        : <ActionForm action={addOutsideReview} draft={`past_${pro.id}`} className="card formcard" okText keep>
          {was && <p className="note sm" role="note" style={{ margin: 0 }}>{tr('You already wrote about {name}: here is your review. What you save now takes its place.', { name: first })}</p>}
          {/* the name stands under the review; sign-in asks for none */}
          {!me.name.trim() && <label className="f">{tr('Your name')}<input className="inp" name="my_name" required minLength={2} maxLength={60} autoComplete="name" placeholder={tr('First and last name')} /></label>}
          <input type="hidden" name="pro" value={pro.id} /><input type="hidden" name="slug" value={pro.slug} />
          <label className="f">{tr('What did the pro do for you?')}<input className="inp" name="job" required minLength={3} maxLength={200} defaultValue={was?.job} placeholder={tr('e.g. Replaced the water heater')} /></label>
          <div className="chips">
            <label className="f">{tr('Year')}<select className="inp" name="year" defaultValue={String(was?.job_year ?? year)} style={{ width: 'auto' }}>{years.map((y) => <option key={y} value={y}>{y}</option>)}</select></label>
            <label className="f">{tr('Your rating')}<select className="inp" name="stars" required defaultValue={was?.rating ?? ''} style={{ width: 'auto' }}><option value="" disabled>—</option>{[5, 4, 3, 2, 1].map((v) => <option key={v} value={v}>{'★'.repeat(v)} {v}</option>)}</select></label>
          </div>
          <label className="f">{tr('How did it go? (optional)')}<textarea className="inp" name="body" maxLength={1000} defaultValue={was?.body ?? undefined} style={{ minHeight: 80 }} /></label>
          <label className="sm" style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}><input type="checkbox" name="truth" value="1" required style={{ marginTop: 3 }} /> <span>{tr('This pro really did this job for me. I am not a relative or an employee of the pro.')}</span></label>
          <button className="btn" style={{ alignSelf: 'flex-start' }}>{tr(was ? 'Save changes' : 'Confirm and post')}</button>
          <span className="mu xs">{tr('Please write in English: pros and clients here read reviews in English.')}</span>
        </ActionForm>}
      <div className="chips" style={{ marginTop: 14 }}><Link className="btn ghost sm" href={`/pro/${pro.slug}`}>{tr('Profile')} →</Link></div>
    </div></section>
  );
}
