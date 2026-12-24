import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { getLang, getT } from '@/lib/i18n';
import { makeT } from '@/lib/i18n-core';
import Forget from './Forget';

export async function generateMetadata() { return { title: makeT(await getLang())('Account deleted') }; }

/** Where a closed account lands (signed out). */
export default async function Deleted() {
  const tr = await getT();
  // a signed-in visitor has an account: this page (and its forgetting of drafts) is only for the one just closed
  if (await getMe()) redirect('/account');
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 640 }}>
      <Forget />
      <h1 className="pt">{tr('Your account is deleted')}</h1>
      <p>{tr('Your name, email and personal lists are removed, and you are signed out on every device. Thank you for using NovaFides.')}</p>
      <p className="chips"><Link className="btn sm" href="/">{tr('Home')}</Link><Link className="btn ghost sm" href="/search">{tr('Find a pro')}</Link></p>
    </div></section>
  );
}
