import { otherRole } from '@/lib/mode';
import RolePrompt from '@/components/RolePrompt';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import ActionForm from '@/components/ActionForm';
import OpenText from '@/components/OpenText';
import PhotoPicker from '@/components/PhotoPicker';
import { getMe } from '@/lib/auth';
import { tradeLabel, type Trade } from '@/lib/catalog';
import { getT, titled } from '@/lib/i18n';
import { knownPros } from '@/lib/social';
import { isLive } from '@/lib/supabase/config';
import { createProject } from '../actions';

export const generateMetadata = titled('Share a project');
export default async function NewProject({ searchParams }: { searchParams: Promise<{ pro?: string }> }) {
  if (await otherRole('client')) return <RolePrompt kind="client" back="/projects/new" />;
  const tr = await getT(); const sp = await searchParams;
  const me = await getMe();
  if (isLive() && !me) redirect(`/login?next=${encodeURIComponent(sp.pro ? `/projects/new?pro=${encodeURIComponent(sp.pro)}` : '/projects/new')}`);
  // A pro shows work in posts: said here, instead of another page that opens without a word.
  if (me?.pro) return (
    <section className="sec pad soc"><div className="in" style={{ maxWidth: 640 }}><h1 className="pt">📸 {tr('Share a project')}</h1>
      <div className="card empty">{tr('Projects are for clients. Pros share work in their posts.')} <Link href="/feed">{tr('Work & tips')} →</Link></div>
    </div></section>);
  const pros = me ? await knownPros(me.id) : [];
  // The words and photos stay in this browser until they are sent (components/KeepForm): those for the pro of this link apart from the others.
  const pro = pros.some((p) => p.id === sp.pro) ? sp.pro! : '', draft = pro ? `project_${pro}` : 'project';
  return (
    <section className="sec pad soc"><div className="in" style={{ maxWidth: 640 }}>
      <div className="eyebrow">{tr('Your home, your story')}</div><h1 className="pt">📸 {tr('Share a project')}</h1>
      <p className="mu">{tr('Show finished work in your home and tag the pro who did it. It goes public after the pro confirms it was their job. Do not show faces, house numbers or anything private.')}</p>
      {!pros.length ? <div className="card empty">{tr('First book a pro or save one with ♥, then you can share a project with their work.')} <Link href="/search">{tr('Find a pro')}</Link></div> :
      <ActionForm key={draft} action={createProject} draft={draft} className="card formcard">
        <label className="f">{tr('Who did the work')}
          <select className="inp" name="pro" defaultValue={pro} required>
            <option value="" disabled>{tr('Choose a pro')}…</option>
            {pros.map((p) => <option key={p.id} value={p.id}>{p.name} · {tr(tradeLabel({ trade: p.trade as Trade, customTrade: p.customTrade }))}</option>)}
          </select></label>
        <PhotoPicker name="photo_url" prefix="project" draft={draft} max={6} label={tr('Add photos (before and after if you have them)')} required />
        <label className="f">{tr('A few words (optional)')}<textarea className="inp" name="body" maxLength={1000} placeholder={tr('e.g. New tankless water heater in the garage. Clean work, done in one day.')} /></label>
        <OpenText />
        <button className="btn">{tr('Send to the pro to confirm')}</button>
      </ActionForm>}
    </div></section>
  );
}
