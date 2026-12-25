import { redirect } from 'next/navigation';
import ActionForm from '@/components/ActionForm';
import ProjectCard from '@/components/ProjectCard';
import { getMe } from '@/lib/auth';
import { getLang, getT, titled } from '@/lib/i18n';
import { listProjects } from '@/lib/projects';
import { supabaseServer } from '@/lib/supabase/server';
import { confirmProject, declineProject } from '@/app/projects/actions';

export const generateMetadata = titled('Client projects');
export const dynamic = 'force-dynamic';

/** For pros: clients tag you in their projects; confirm the ones that were your job. */
export default async function ProProjects() {
  const tr = await getT(); const lang = await getLang();
  const me = await getMe(); if (!me) redirect('/login?next=/account/projects'); if (!me.pro) redirect('/account');
  const [pending, done] = await Promise.all([listProjects({ proId: me.id, status: 'pending' }), listProjects({ proId: me.id })]);
  await (await supabaseServer()).rpc('mark_notes_read', { p_link: '/account/projects' }); // the notes that lead here are read, now that the projects have come
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 720 }}>
      <div className="eyebrow">{tr('Free word of mouth')}</div><h1 className="pt">📸 {tr('Client projects')}</h1>
      <p className="mu">{tr('Clients show finished work in their home and tag you. Confirm only jobs you really did: confirmed projects appear on your page and in the feed.')}</p>
      <h2 className="h3">{tr('Waiting for you')} ({pending.length})</h2>
      <div className="list">
        {pending.map((p) => (
          <ProjectCard key={p.id} p={p} tr={tr} lang={lang}>
            <div className="chips">
              <ActionForm action={confirmProject}><input type="hidden" name="id" value={p.id} /><button className="btn sm confirm-proj">✓ {tr('Yes, this was my job')}</button></ActionForm>
              <ActionForm action={declineProject}><input type="hidden" name="id" value={p.id} /><button className="btn ghost sm">{tr('Not my job')}</button></ActionForm>
            </div>
          </ProjectCard>))}
        {!pending.length && <div className="card empty">{tr('Nothing to confirm.')}</div>}
      </div>
      {done.length > 0 && <><h2 className="h3" style={{ marginTop: 24 }}>{tr('Confirmed')}</h2><div className="list">{done.map((p) => <ProjectCard key={p.id} p={p} tr={tr} lang={lang} />)}</div></>}
    </div></section>
  );
}
