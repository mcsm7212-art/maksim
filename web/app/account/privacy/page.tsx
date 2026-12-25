import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { deleteBlock } from '@/lib/account-delete';
import { getLang, getT } from '@/lib/i18n';
import { makeT } from '@/lib/i18n-core';
import { isLive } from '@/lib/supabase/config';
import DeleteAccount from './DeleteAccount';

export async function generateMetadata() { return { title: makeT(await getLang())('My data') }; }
export const dynamic = 'force-dynamic';

/** The person's own data: a copy to download, and closing the account (what goes, what stays and why). */
export default async function MyData() {
  const tr = await getT();
  if (!isLive()) return <section className="sec pad"><div className="in"><h1 className="pt">{tr('My data')}</h1><p className="mu">{tr('Demo mode: accounts turn on when the database is connected.')}</p></div></section>;
  const me = await getMe(); if (!me) redirect('/login?next=/account/privacy');
  const block = await deleteBlock(me);
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow"><Link href="/account">{tr('Profile')}</Link> · <Link href="/privacy">{tr('Privacy')}</Link></div>
      <h1 className="pt">🔒 {tr('My data')}</h1>

      <div className="card formcard">
        <h2 className="h3" style={{ margin: 0 }}>⬇ {tr('Download a copy')}</h2>
        <p className="sm" style={{ margin: 0 }}>{tr('One file with what NovaFides keeps about you: profile, orders and their addresses, quotes, bills, chats, reviews, saved pros, your questions to neighbors and your recommendations, reminders and notifications. It opens in any text editor.')}</p>
        <a className="btn sm" style={{ alignSelf: 'flex-start' }} href="/account/privacy/export" download>{tr('Download my data (JSON file)')}</a>
      </div>

      <div className="card formcard" id="delete" style={{ marginTop: 16 }}>
        <h2 className="h3" style={{ margin: 0 }}>🗑 {tr('Delete the account')}</h2>
        <div className="sm">
          <b>{tr('What is removed')}:</b> {tr('your name, email and phone in your profile, sign-in, saved pros and shared lists, neighbor settings, your questions to neighbors and your recommendations, reminders, notifications, saved searches and blocks, the photos you attached to visit requests and questions, the full address of requests that never became a visit, and the notes and ratings pros kept about you.')}
        </div>
        <div className="sm">
          <b>{tr('What stays')}:</b> {tr('what the pros already have stays with them as their business and tax records: the jobs and the bills as they were issued, with the name and the visit address on them, your chat messages with their photos (also photos sent with an estimate request), and the notifications they got. Your reviews and your questions to pros stay public under “Former client”. Reports to the NovaFides team stay with the team.')}
        </div>
        <div className="mu xs">{tr('You can sign up again later with the same email: it will be a new, empty account.')}</div>
        {block ? <p className="note sm" role="status" style={{ margin: 0 }}>{tr(block)}</p> : me.email && <DeleteAccount email={me.email} />}
      </div>
    </div></section>
  );
}
