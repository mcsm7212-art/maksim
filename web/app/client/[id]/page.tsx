import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import ActionForm from '@/components/ActionForm';
import Ago from '@/components/Ago';
import BlockPerson from '@/components/BlockPerson';
import { PressStep } from '@/components/Press';
import MoreLink from '@/components/MoreLink';
import ProjectCard from '@/components/ProjectCard';
import { otherRole } from '@/lib/mode';
import RolePrompt from '@/components/RolePrompt';
import { getMe } from '@/lib/auth';
import { tradeLabel, type Trade } from '@/lib/catalog';
import { getLang, getT, titled } from '@/lib/i18n';
import { FORMS, nForm } from '@/lib/i18n-base';
import { cut, howMany, moreHref } from '@/lib/more';
import { noteHref, notesSeen, notesShown, notesTo } from '@/lib/notes-seen';
import { askedProject, FIRST, listProjects, projectIds, projectPrint, withAsked } from '@/lib/projects';
import { read } from '@/lib/read';
import { shownName } from '@/lib/shown-name';
import { knownPros } from '@/lib/social';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { dateLabel } from '@/lib/time';
import { deleteProject, sendToAnother } from '@/app/projects/actions';
import { textLang } from '@/lib/text-lang';

export const generateMetadata = titled('Client', { robots: { index: false } }); // a person, not a page to be found
export const dynamic = 'force-dynamic';

/** A client's public card: first name + last initial, member since, finished jobs (count), confirmed projects, questions. No contacts or address. */
export default async function ClientPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ sent?: string; /** how many confirmed ones stand on the page; mine also: waiting, not confirmed */ n?: string; w?: string; d?: string; /** the project that a note leads to */ p?: string }> }) {
  const { id } = await params; const sp = await searchParams; const tr = await getT(); const lang = await getLang();
  if (!isLive() || !/^[0-9a-f-]{36}$/.test(id)) notFound();
  const sb = await supabaseServer(); const me = await getMe();
  if (me?.id === id && await otherRole('client')) return <RolePrompt kind="client" back={`/client/${id}`} />;
  const card = read<any[] | null>(await sb.rpc('client_card', { uid: id }));
  const c = (card ?? [])[0] as { name: string; since: string; jobs: number; projects: number; is_pro: boolean } | undefined;
  if (!c) notFound();
  const mine = me?.id === id, name = shownName(c.name, tr), page = `/client/${id}`;
  const notes = mine ? await notesTo(sb, id, page) : [], all = mine ? await projectIds({ clientId: id }) : [];
  // A pro has a page of their own. What they shared before, as a client, stays here for themselves: nowhere else can they delete it.
  if (c.is_pro && !all.length) { const p = read(await sb.from('pros').select('slug').eq('id', id).maybeSingle()); if (p?.slug) { await notesSeen(sb, page, notes); redirect(`/${p.slug}`); } }
  const Gone = ({ id: pid }: { id: string }) => <div><PressStep act={deleteProject} fields={{ id: pid }} label={tr('Delete')} ask={tr('Delete this project?')} note={tr('Its photos go too. This cannot be undone.')} yes={tr('Yes, delete')} className="linkbtn xs" /></div>;
  const [n, w, d] = [sp.n, sp.w, sp.d].map((x) => Math.max(FIRST, howMany(x)));
  const list = async (many: number, status?: string) => cut(await listProjects({ clientId: id, status, limit: many + 1, own: mine }), many), none = { list: [], more: false };
  const [shown, waits, refused, want, qs, block] = await Promise.all([
    list(n), mine ? list(w, 'pending') : none, mine ? list(d, 'declined') : none, askedProject(sp.p, { clientId: id, own: mine }),
    sb.from('questions').select('id, title, created_at').eq('user_id', id).order('created_at', { ascending: false }).limit(10).then((r) => read<{ id: string; title: string; created_at: string }[] | null>(r)),
    me && !mine ? sb.from('user_blocks').select('blocked_id').eq('user_id', me.id).eq('blocked_id', id).maybeSingle().then((r) => read(r)) : null,
  ]);
  const projects = withAsked(shown.list, want, 'confirmed'), pending = mine ? withAsked(waits.list, want, 'pending') : [], declined = mine ? withAsked(refused.list, want, 'declined') : [];
  const known = declined.length && !c.is_pro ? await knownPros(id) : [];
  if (mine) { // "… confirmed your project" leads here: read, now that the project stands on the page (or is gone)
    const here = new Set([...projects, ...pending, ...declined].map((p) => p.id)); await notesSeen(sb, page, notesShown(notes, new Set(all.filter((x) => !here.has(x)))));
  }
  const kept = { p: want?.id, n: n > FIRST ? String(n) : null, w: w > FIRST ? String(w) : null, d: d > FIRST ? String(d) : null };
  const More = ({ k, many, l, box }: { k: string; many: number; l: { list: unknown[]; more: boolean }; box: string }) => <MoreLink href={moreHref(page, kept, many, k)} more={l.more} n={l.list.length} list={box} />;
  return (
    <section className="sec pad soc"><div className="in" style={{ maxWidth: 720 }}>
      <div className="eyebrow">{tr('NovaFides member')}</div>
      <h1 className="pt">{name}</h1>
      <p className="mu sm">{tr('On NovaFides since {date}', { date: dateLabel(c.since, lang) })} · {nForm(Number(c.jobs), lang, FORMS.doneJobs)} · {nForm(Number(c.projects), lang, FORMS.projects)}</p>
      {sp.sent && mine && <div className="okmsg">{tr('Sent. Your project goes public after the pro confirms it was their job.')}</div>}
      {mine && !c.is_pro && <p><Link className="btn" href="/projects/new">📸 {tr('Share a project')}</Link></p>}
      {want === null && (mine ? <p className="note sm" role="status">{tr('This project is no longer here: it was deleted or removed.')}</p>
        : !me && <p className="note sm" role="status">{tr('This project is not public now. If it is yours, sign in to see it.')} <Link className="tap" href={`/login?next=${encodeURIComponent(noteHref(`${page}#p-${sp.p}`))}`}>{tr('Sign in')}</Link></p>)}
      {pending.length > 0 && <><h2 className="h3">{tr('Waiting for the pro to confirm')}</h2><div className="list" id="waiting">{pending.map((p) => <ProjectCard key={p.id} p={p} tr={tr} lang={lang} meId={me?.id ?? null}><Gone id={p.id} /></ProjectCard>)}</div><More k="w" many={w} l={waits} box="waiting" /></>}
      {/* The pro said no: it stays in its author's sight, to be sent to the right pro as it is or deleted with its photos. */}
      {declined.length > 0 && <><h2 className="h3">{tr('Not confirmed by the pro')}</h2><div className="list" id="not-confirmed">{declined.map((p) => { const others = known.filter((x) => x.id !== p.pro.id); return (
        <ProjectCard key={p.id} p={p} tr={tr} lang={lang} meId={id}>
          {!c.is_pro && <p className="mu sm" style={{ margin: 0 }}>{tr(others.length ? 'Only you see this. Was it another pro? Choose them here: the photos and the words go along.' : 'Only you see this. Was it another pro? Save their page with ♥ first, then choose them here.')} {!others.length && <Link className="tap" href="/search">{tr('Find a pro')} →</Link>}</p>}
          {others.length > 0 && <ActionForm action={sendToAnother} className="chips"><input type="hidden" name="id" value={p.id} /><input type="hidden" name="of" value={projectPrint(p)} />
            <select className="inp" name="pro" defaultValue="" required aria-label={tr('Who did the work')} style={{ width: 'auto', maxWidth: '100%' }}><option value="" disabled>{tr('Choose a pro')}…</option>{others.map((x) => <option key={x.id} value={x.id}>{x.name} · {tr(tradeLabel({ trade: x.trade as Trade, customTrade: x.customTrade }))}</option>)}</select>
            <button className="btn sm">{tr('Send to this pro')}</button></ActionForm>}
          <Gone id={p.id} /></ProjectCard>); })}</div><More k="d" many={d} l={refused} box="not-confirmed" /></>}
      {/* a person I blocked: only that, with the way back (the database does not show me what they post) */}
      {block && <BlockPerson id={id} name={name} blocked back={`/client/${id}`} tr={tr} />}
      {!block && <><h2 className="h3">{tr('Projects')}</h2>
      <div className="list" id="records">
        {projects.map((p) => <ProjectCard key={p.id} p={p} tr={tr} lang={lang} meId={me?.id ?? null} admin={me?.role === 'admin'}>{mine && <Gone id={p.id} />}</ProjectCard>)}
        {!projects.length && <div className="card empty">{tr('No public projects yet.')} {mine ? !c.is_pro && tr('Show finished work in your home and tag the pro.') : <Link href="/feed">{tr('Work & tips')} →</Link>}</div>}
      </div><More k="n" many={n} l={shown} box="records" /></>}
      {qs && qs.length > 0 && <><h2 className="h3" style={{ marginTop: 24 }}>{tr('Questions')}</h2><div className="list">{qs.map((q) => <Link key={q.id} href={`/questions/${q.id}`} className="card bk" style={{ textDecoration: 'none' }}><span lang={textLang(q.title)}>❓ {q.title}</span><span className="mu xs"><Ago at={q.created_at} lang={lang} /></span></Link>)}</div></>}
      <p className="mu xs" style={{ marginTop: 18 }}>{tr('Only the first name, last initial and public activity are shown. Addresses and contacts are never public.')}</p>
      {me && !mine && !block && <div className="pf-block" id="block"><BlockPerson id={id} name={name} blocked={false} back={`/client/${id}`} office={me.companies.some((c) => c.role !== 'technician')} tr={tr} /></div>}
    </div></section>
  );
}
