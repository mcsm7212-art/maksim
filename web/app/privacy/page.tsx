import LegalPage from '@/components/LegalPage';
import { getLang, titled } from '@/lib/i18n';
import { PRIVACY, TERMS } from '@/lib/legal';

export const generateMetadata = titled('Privacy Policy');
export default async function Privacy() {
  const lang = await getLang();
  return <LegalPage doc={PRIVACY[lang]} other="/terms" otherLabel={TERMS[lang].title} />;
}
