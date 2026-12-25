import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import ActionForm from '@/components/ActionForm';
import Figure from '@/components/Figure';
import { tradeLabel } from '@/lib/catalog';
import { getMe } from '@/lib/auth';
import { getPro } from '@/lib/data';
import { getT, titled } from '@/lib/i18n';
import { addOutsideReview } from './actions';

export const generateMetadata = titled('Confirm a past job', { robots: { index: false } });
export const dynamic = 'force-dynamic';

/** The link a pro gives to people they worked for before NovaFides: "Confirm the job and leave a review". */
export default async function ConfirmPast({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params; const pro = await getPro(slug); if (!pro || pro.isDemo) notFound();
  const tr = await getT(); const me = await getMe();
  if (!me) redirect(`/login?next=${encodeURIComponent(`/pro/${pro.slug}/confirm`)}`);
  const year = new Date().getFullYear();
  return (
    <section className="sec pad" style={{ ['--acc' as string]: pro.accent }}><div className="in" style={{ maxWidth: 640 }}>
      <header className="card pc" style={{ marginBottom: 16 }}>
        <span className="fig"><Figure name={pro.name} accent={pro.accent} photo={pro.photoUrl} /></span>
        <span><h1 className="pt" style={{ margin: 0 }}>{tr('Did {name} work for you?', { name: pro.name.split(' ')[0] })}</h1><span className="mu sm">{pro.name} · {tr(tradeLabel(pro))}</span></span>
      </header>
      <p className="mu sm">{tr('Confirm a job this pro did for you before or outside NovaFides and say how it went. Your review is shown on a separate shelf “Work outside NovaFides” with your first name and last initial. It does not change the rating.')}</p>
      {me.id === pro.id || me.pro
        ? <div className="card empty">{tr(me.id === pro.id ? 'This is your own link. Send it to people you worked for: by text, email or on a business card.' : 'A pro account cannot leave this kind of review.')}</div>
        : <ActionForm action={addOutsideReview} className="card formcard" okText>
          <input type="hidden" name="pro" value={pro.id} /><input type="hidden" name="slug" value={pro.slug} />
          <label>{tr('What did the pro do for you?')}<input className="inp" name="job" required minLength={3} maxLength={200} placeholder={tr('e.g. Replaced the water heater')} /></label>
          <div className="chips">
            <label>{tr('Year')}<select className="inp" name="year" defaultValue={String(year)} style={{ width: 'auto' }}>{Array.from({ length: 12 }, (_, i) => year - i).map((y) => <option key={y} value={y}>{y}</option>)}</select></label>
            <label>{tr('Your rating')}<select className="inp" name="stars" required defaultValue="" style={{ width: 'auto' }}><option value="" disabled>—</option>{[5, 4, 3, 2, 1].map((v) => <option key={v} value={v}>{'★'.repeat(v)} {v}</option>)}</select></label>
          </div>
          <label>{tr('How did it go? (optional)')}<textarea className="inp" name="body" maxLength={1000} style={{ minHeight: 80 }} /></label>
          <label className="sm" style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}><input type="checkbox" name="truth" value="1" required style={{ marginTop: 3 }} /> <span>{tr('This pro really did this job for me. I am not a relative or an employee of the pro.')}</span></label>
          <button className="btn" style={{ alignSelf: 'flex-start' }}>{tr('Confirm and post')}</button>
          <span className="mu xs">{tr('Please write in English: pros and clients here read reviews in English.')}</span>
        </ActionForm>}
      <div className="chips" style={{ marginTop: 14 }}><Link className="btn ghost sm" href={`/pro/${pro.slug}`}>{tr('Profile')} →</Link></div>
    </div></section>
  );
}
