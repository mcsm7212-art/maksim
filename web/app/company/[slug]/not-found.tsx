import Link from 'next/link';
import { getT, titled } from '@/lib/i18n';

export const generateMetadata = titled('Company not found');

/** A company without a public page: it was stopped or closed, or the address has a mistake. A client who has a visit or a bill
 *  with it finds them in the account. */
export default async function CompanyNotFound() {
  const t = await getT();
  return (
    <section className="sec pad"><div className="in" style={{ textAlign: 'center', padding: '80px 0' }}>
      <div className="eyebrow">404</div>
      <h1 className="pt">{t('This company has no page here now.')}</h1>
      <p className="mu">{t('The page was closed, or the address has a mistake. Your visits, bills and chats with a company stay in your account.')}</p>
      <p className="mu"><Link href="/companies">{t('Companies')}</Link> · <Link href="/search">{t('Find a pro')}</Link> · <Link href="/orders">{t('Orders')}</Link></p>
    </div></section>
  );
}
