import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import Ago from '@/components/Ago';
import BlockPerson from '@/components/BlockPerson';
import ConfirmStep from '@/components/ConfirmStep';
import ProjectCard from '@/components/ProjectCard';
import { getMe } from '@/lib/auth';
import { getLang, getT, titled } from '@/lib/i18n';
import { FORMS, nForm } from '@/lib/i18n-base';
import { listProjects } from '@/lib/projects';
import { read } from '@/lib/read';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { dateLabel } from '@/lib/time';
import { deleteProject } from '@/app/projects/actions';

export const generateMetadata = titled('Client');
export const dynamic = 'force-dynamic';

/** A client's public card: first name + last initial, member since, finished jobs (count), confirmed projects, questions. No contacts or address. */
export default async function ClientPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ sent?: string }> }) {
  const { id } = await params; const sp = await searchParams; const tr = await getT(); const lang = await getLang();
  if (!isLive() || !/^[0-9a-f-]{36}$/.test(id)) notFound();
  const sb = await supabaseServer(); const me = await getMe();
  const card = read<any[] | null>(await sb.rpc('client_card', { uid: id }));
  const c = (card ?? [])[0] as { name: string; since: string; jobs: number; projects: number; is_pro: boolean } | undefined;
  if (!c) notFound();
  if (c.is_pro) { const { data: p } = await sb.from('pros').select('slug').eq('id', id).maybeSingle(); if (p?.slug) redirect(`/${p.slug}`); }
  const mine = me?.id === id;
  const Gone = ({ id: pid }: { id: string }) => <ConfirmStep action={deleteProject} fields={{ id: pid }} label={tr('Delete')} ask={tr('Delete this project?')} note={tr('Its photos go too. This cannot be undone.')} yes={tr('Yes, delete')} className="linkbtn xs" />;
  const [projects, pending, { data: qs }, { data: block }] = await Promise.all([
    listProjects({ clientId: id, limit: 30 }),
    mine ? listProjects({ clientId: id, status: 'pending', limit: 30 }) : Promise.resolve([]),
    sb.from('questions').select('id, title, created_at').eq('user_id', id).order('created_at', { ascending: false }).limit(10),
    me && !mine ? sb.from('user_blocks').select('blocked_id').eq('user_id', me.id).eq('blocked_id', id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  return (
    <section className="sec pad soc"><div className="in" style={{ maxWidth: 720 }}>
      <div className="eyebrow">{tr('NovaFides member')}</div>
      <h1 className="pt">{c.name}</h1>
      <p className="mu sm">{tr('On NovaFides since {date}', { date: dateLabel(c.since, lang) })} · {nForm(Number(c.jobs), lang, FORMS.doneJobs)} · {nForm(Number(c.projects), lang, FORMS.projects)}</p>
      {sp.sent && mine && <div className="okmsg">{tr('Sent. Your project goes public after the pro confirms it was their job.')}</div>}
      {mine && <p><Link className="btn" href="/projects/new">📸 {tr('Share a project')}</Link></p>}
      {pending.length > 0 && <><h2 className="h3">{tr('Waiting for the pro to confirm')}</h2><div className="list">{pending.map((p) => <ProjectCard key={p.id} p={p} tr={tr} lang={lang} meId={me?.id ?? null}><Gone id={p.id} /></ProjectCard>)}</div></>}
      {/* a person I blocked: only that, with the way back (the database does not show me what they post) */}
      {block && <BlockPerson id={id} name={c.name} blocked back={`/client/${id}`} tr={tr} />}
      {!block && <><h2 className="h3">{tr('Projects')}</h2>
      <div className="list">
        {projects.map((p) => <ProjectCard key={p.id} p={p} tr={tr} lang={lang} meId={me?.id ?? null} admin={me?.role === 'admin'}>{mine && <Gone id={p.id} />}</ProjectCard>)}
        {!projects.length && <div className="card empty">{tr('No public projects yet.')} {mine ? tr('Show finished work in your home and tag the pro.') : <Link href="/feed">{tr('Work & tips')} →</Link>}</div>}
      </div></>}
      {(qs ?? []).length > 0 && <><h2 className="h3" style={{ marginTop: 24 }}>{tr('Questions')}</h2><div className="list">{(qs ?? []).map((q) => <Link key={q.id} href={`/questions/${q.id}`} className="card bk" style={{ textDecoration: 'none' }}><span>❓ {q.title}</span><span className="mu xs"><Ago at={q.created_at} lang={lang} /></span></Link>)}</div></>}
      <p className="mu xs" style={{ marginTop: 18 }}>{tr('Only the first name, last initial and public activity are shown. Addresses and contacts are never public.')}</p>
      {me && !mine && !block && <div className="pf-block" id="block"><BlockPerson id={id} name={c.name} blocked={false} back={`/client/${id}`} tr={tr} /></div>}
    </div></section>
  );
}
