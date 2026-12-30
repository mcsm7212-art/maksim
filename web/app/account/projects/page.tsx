import { otherRole } from '@/lib/mode';
import RolePrompt from '@/components/RolePrompt';
import { redirect } from 'next/navigation';
import ActionForm from '@/components/ActionForm';
import MoreLink from '@/components/MoreLink';
import ProjectCard from '@/components/ProjectCard';
import { getMe } from '@/lib/auth';
import { getLang, getT, titled } from '@/lib/i18n';
import { cut, howMany, moreHref } from '@/lib/more';
import { noteHref, notesSeen, notesShown, notesTo } from '@/lib/notes-seen';
import { askedProject, FIRST, listProjects, projectIds, withAsked } from '@/lib/projects';
import { supabaseServer } from '@/lib/supabase/server';
import { confirmProject, declineProject } from '@/app/projects/actions';

export const generateMetadata = titled('Client projects');
export const dynamic = 'force-dynamic';

/** For pros: clients tag you in their projects; confirm the ones that were your job. */
export default async function ProProjects({ searchParams }: { searchParams: Promise<{ /** how many wait on the page */ w?: string; n?: string; /** the project that a note or Today leads to */ p?: string }> }) {
  if (await otherRole('pro')) return <RolePrompt kind="pro" back="/account/projects" />;
  const sp = await searchParams; const tr = await getT(); const lang = await getLang();
  const me = await getMe(); if (!me) redirect(`/login?next=${encodeURIComponent(sp.p ? noteHref(`/account/projects#p-${sp.p}`) : '/account/projects')}`); if (!me.pro) redirect('/account');
  const sb = await supabaseServer(); const notes = await notesTo(sb, me.id, '/account/projects');
  const w = Math.max(FIRST, howMany(sp.w)), n = howMany(sp.n);
  const [asked, said, ids, want] = await Promise.all([listProjects({ proId: me.id, status: 'pending', limit: w + 1 }), listProjects({ proId: me.id, limit: n + 1 }), projectIds({ proId: me.id, status: 'pending' }), askedProject(sp.p, { proId: me.id })]);
  const waits = cut(asked, w), pending = withAsked(waits.list, want, 'pending'), yes = cut(said, n), done = withAsked(yes.list, want, 'confirmed');
  // now that the projects have come, the notes about the ones that stand here are read (and those about projects that are gone)
  await notesSeen(sb, '/account/projects', notesShown(notes, new Set(ids.filter((id) => !pending.some((p) => p.id === id)))));
  const params = { p: want?.id, w: w > FIRST ? String(w) : null, n: n > 10 ? String(n) : null };
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 720 }}>
      <div className="eyebrow">{tr('Free word of mouth')}</div><h1 className="pt">📸 {tr('Client projects')}</h1>
      <p className="mu">{tr('Clients show finished work in their home and tag you. Confirm only jobs you really did: confirmed projects appear on your page and in “Work & tips”.')}</p>
      {want === null && <p className="note sm" role="status">{tr('This project is not in your list any more: it was deleted or removed, or you said that it was not your job.')}</p>}
      <h2 className="h3">{tr('Waiting for you')} ({ids.length})</h2>
      <div className="list" id="waiting">
        {pending.map((p) => (
          <ProjectCard key={p.id} p={p} tr={tr} lang={lang}>
            <div className="chips">
              <ActionForm action={confirmProject}><input type="hidden" name="id" value={p.id} /><button className="btn sm confirm-proj">✓ {tr('Yes, this was my job')}</button></ActionForm>
              <ActionForm action={declineProject}><input type="hidden" name="id" value={p.id} /><button className="btn ghost sm">{tr('Not my job')}</button></ActionForm>
            </div>
          </ProjectCard>))}
        {!pending.length && <div className="card empty">{tr('Nothing to confirm.')}</div>}
      </div>
      <MoreLink href={moreHref('/account/projects', params, w, 'w')} more={waits.more} n={waits.list.length} list="waiting" />
      {done.length > 0 && <><h2 className="h3" style={{ marginTop: 24 }}>{tr('Confirmed')}</h2><div className="list" id="records">{done.map((p) => <ProjectCard key={p.id} p={p} tr={tr} lang={lang} />)}</div>
        <MoreLink href={moreHref('/account/projects', params, n)} more={yes.more} n={yes.list.length} /></>}
    </div></section>
  );
}
