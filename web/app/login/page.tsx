import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { extra } from '@/lib/read';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import LoginForm from './LoginForm';
import Registration from './Registration';
import { entryFor } from './entry';
import { getT, titled } from '@/lib/i18n';
import { safePath } from '@/lib/safe-path';

export const generateMetadata = titled('Sign in');

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string; as?: string; error?: string; out?: string }> }) {
  const sp = await searchParams;
  const next = safePath(typeof sp.next === 'string' ? sp.next : null);
  if (await getMe()) redirect(next);
  const tr = await getT();
  const entry = entryFor(next, sp.as);
  const say = (en: string, es: string, ru: string) => tr.lang === 'ru' ? ru : tr.lang === 'es' ? es : en;
  // a team invite: what comes after the code depends on the link (a manager's, a profile the office prepared, a bare link)
  const code = /^\/invite\/([A-Za-z0-9_-]{4,64})$/.exec(next)?.[1];
  const pv = code && isLive() ? (extra(await (await supabaseServer()).rpc('invite_preview', { invite_code: code })) as { role?: string; prepared?: boolean } | null) : null;
  // the link a pro gives to people they worked for ("Confirm the job and leave a review")
  const past = /^\/pro\/([\w-]{1,80})\/confirm$/.exec(next)?.[1];
  const asks = past && isLive() ? (extra(await (await supabaseServer()).from('pros').select('display_name').eq('slug', past).maybeSingle()) as { display_name?: string } | null)?.display_name : null;
  const flow = asks ? <><b>{tr('{name} asks you to confirm a past job', { name: asks })}</b><br />{tr('Enter your email and the code we send. Next you say what the job was and how it went.')}</>
    : next.startsWith('/join/by/') ? <b>{tr('Invite from a colleague')}</b>
    : entry === 'pro' && /[?&]invite=/.test(next) ? <b>{tr('Technician at a company')}</b>
    : entry === 'pro' ? <><b>{tr('Pro sign-up · step 1 of 2')}</b><br />{tr('Enter your email and the code we send. Next you fill in your profile: photo, trade, license, services, prices and hours.')}</>
    : entry === 'company' ? <><b>{tr('Company sign-up · step 1 of 2')}</b><br />{tr('Enter your email and the code we send. Next you add the company: name, license, colors. After NovaFides checks the license, you invite your technicians on the Team page.')}</>
    : next.startsWith('/invite/') ? <><b>{tr('Team invite · step 1 of 2')}</b><br />{tr(pv?.role === 'manager' ? 'Enter your email and the code we send. Next you accept the invite, and the owner approves it.'
      : pv && !pv.prepared ? 'Enter your email and the code we send. Next you add your photo and services and join the team.'
      : 'Enter your email and the code we send. Next you check the profile your office prepared and join the team.')}</>
    : entry === 'client' ? <><b>{tr('Client')}</b><br />{tr('Enter your email and the 6-digit code from the email. That is it: your account is created. No password.')}</>
    : null;
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 480 }}>
      <div className="eyebrow">NovaFides</div><h1 className="pt">{tr('Sign in or create an account')}</h1>
      {sp.error === 'link' && <div className="note" role="alert" style={{ marginBottom: 14 }}>{tr('This sign-in link was used already or is too old: a link works once, for 1 hour. Write your email below, and we send you a new one.')}</div>}
      {sp.out === 'all' && <div className="okmsg" role="status" style={{ marginBottom: 14 }}>{tr('You are signed out on every device.')}</div>}
      {sp.out === 'ended' && <div className="note" role="alert" style={{ marginBottom: 14 }}>{tr('You were already signed out here, so your other devices stay signed in. Sign in, then press “Sign out on every device” in your account.')}</div>}
      {flow ? <div className="note" style={{ marginBottom: 14 }}>
        {flow}
        {!code && !past && (sp.as === 'client' || next === '/join/pro' || next === '/join/company') &&
          <div><Link href="/login" className="login-pro">{say('Choose another role', 'Elegir otro rol', 'Выбрать другую роль')}</Link></div>}
      </div> : <Registration next={next} tr={tr} />}
      <LoginForm key={`${entry ?? 'login'}:${next}`} next={next} live={isLive()} entry={entry} existingOnly={!flow} />
    </div></section>
  );
}
