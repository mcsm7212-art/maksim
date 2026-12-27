import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import Person from '@/app/friends/Person';
import Press from '@/components/Press';
import { getMe } from '@/lib/auth';
import { friendSay } from '@/lib/friend-say';
import { notesOff } from '@/lib/notes-off';
import { getT } from '@/lib/i18n';
import { keepYes, saidYes } from '@/lib/link-yes';
import { LOST_PRESS, refused } from '@/lib/lost';
import { friendKinds, myWaitingLinks, proOfLink } from '@/lib/social';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
type P = { params: Promise<{ code: string }>; searchParams: Promise<{ say?: string }> };
type S = { error?: string } | undefined;

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const tr = await getT(); const f = await proOfLink((await params).code);
  return { title: f ? tr('{name} invites you to NovaFides', { name: f.name }) : tr('Invite link'), robots: { index: false } };
}

/** "Yes, be friends": a checked pro is a friend at once, a new one on the day of the check. After one of the two removed
 *  the other, or declined, the link makes no friends by itself: it sends a request (database: accept_pro_link). */
async function accept(_p: S, form: FormData): Promise<S> {
  'use server';
  if (!isLive()) return undefined; const code = String(form.get('code')); const me = await getMe();
  if (!me) redirect(`/login?next=${encodeURIComponent(`/join/by/${code}`)}`);
  const { data, error } = await (await supabaseServer()).rpc('accept_pro_link', { c: code }); const m = error?.message ?? '';
  if (error && !refused(error.code)) return { error: LOST_PRESS };
  if (data === 'friends') redirect('/friends?tab=friends&say=friends#fr-say');
  if (data === 'waits') await keepYes(code, me.id);
  redirect(`/join/by/${encodeURIComponent(code)}?say=${data === 'waits' ? 'waits' : data === 'asked' ? 'sent' : m.includes('you blocked') ? 'blocked' : m.includes('not taking') ? 'closed'
    : m.includes('only checked pros') ? 'checked' : m.includes('friend limit') ? 'limit' : 'error'}`);
}

/** A colleague's personal link (0098): who invites, what happens next, and one button for each kind of visitor. */
export default async function JoinBy({ params, searchParams }: P) {
  const tr = await getT(); const { code } = await params; const { say } = await searchParams;
  const [f, me] = [await proOfLink(code), isLive() ? await getMe() : null];
  const wrap = (title: string, body: React.ReactNode) => <section className="sec pad"><div className="in" style={{ maxWidth: 560 }}><div className="eyebrow">{tr('Invite from a colleague')}</div><h1 className="pt">{title}</h1>{body}</div></section>;
  if (!f) return wrap(tr('This invite link does not work'), <>
    <p className="mu">{tr('It may be an old one. Ask your colleague for a new link, or join on your own.')}</p>
    <p className="chips">{me?.pro ? <Link className="btn" href="/friends?tab=friends">{tr('My pro friends')}</Link> : <Link className="btn" href="/join/pro">{tr('Create pro profile')}</Link>}</p></>);
  const first = f.name.split(' ')[0], said = friendSay(say);
  const card = <div className="card fr-box" style={{ margin: '4px 0 14px' }}><Person f={f} tr={tr} /></div>;
  if (me?.pro) {
    // (the database knows every "yes" that waits for my check, on whatever device it was said; without its answer this browser's own mark counts)
    const checked = me.pro.status === 'verified', waits = me.pro.status === 'pending' && ((await myWaitingLinks())?.some((x) => x.id === f.id) ?? await saidYes(code, me.id));
    if (me.pro.slug === f.slug) return wrap(tr('This is your own link'), <><p className="mu">{tr('Send it to a colleague who is not on NovaFides yet. You do not need to open it yourself.')}</p><p><Link className="btn" href="/friends?tab=friends#bring">{tr('Back to my friends')}</Link></p></>);
    const sent = say === 'sent' && (await friendKinds()).get(f.id) === 'outgoing';
    if (f.kind === 'friend') return wrap(tr('You and {name} are friends already', { name: first }), <>{card}<p><Link className="btn" href="/friends?tab=friends">{tr('My pro friends')}</Link></p></>);
    return wrap(tr('{name} invites you to be friends', { name: f.name }), <>{card}
      {me.pro.status === 'suspended' ? <p className="note">{tr('Clients do not see your page now. When it is open again, come back to this link and you can be friends.')} <Link href="/account#check">{tr('Why, and what to do')} →</Link></p>
      : waits ? <p className="okmsg" role="status">✓ {tr('Saved. When your profile is checked, you and {name} are friends.', { name: first })} <Link href="/account">{tr('My account')} →</Link></p>
      : sent ? <p className="okmsg" role="status">✓ {tr(friendSay('sent', await notesOff(me.id, 'friends'))!.text)} <Link href="/friends?tab=friends">{tr('My pro friends')} →</Link></p> : <>
        <p className="mu">{tr(checked ? 'Friends see each other’s posts for friends. You can remove a friend any time.' : 'Your profile is being checked. You are friends as soon as the check is done.')}</p>
        <Press action={accept} nav><input type="hidden" name="code" value={code} /><button className="btn">{tr('Be friends with {name}', { name: first })}</button></Press>
        {said && !said.ok && <p className="err sm" role="alert">{tr(said.text)}</p>}</>}
    </>);
  }
  return wrap(tr('{name} invites you to NovaFides', { name: f.name }), <>{card}
    <p>{tr('NovaFides is a site for home services in the Bay Area. Clients pick pros by name, at most three pros per request, and a request is never sold to others.')}</p>
    <ol className="sm" style={{ paddingLeft: 18 }}>
      <li>{tr('Sign in with your own email: we send a code, no password.')}</li>
      <li>{tr('Fill in your profile: name, trade, city. Photos and prices can wait.')}</li>
      <li>{tr('NovaFides checks the profile, then you and {name} are friends: you can write, pass jobs and help each other.', { name: first })}</li></ol>
    <p className="chips"><Link className="btn" href={`/join/pro?by=${encodeURIComponent(code)}`}>{tr('Create pro profile')}</Link>
      {!me && <Link className="btn ghost" href={`/login?next=${encodeURIComponent(`/join/by/${code}`)}`}>{tr('I have a profile: sign in')}</Link>}</p>
    <p className="mu xs">{tr('Free during the launch: no subscription, no lead fees, no card needed.')}</p></>);
}
