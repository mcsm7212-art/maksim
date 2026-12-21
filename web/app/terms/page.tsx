import LegalPage from '@/components/LegalPage';
import { getLang, titled } from '@/lib/i18n';
import { PRIVACY, TERMS } from '@/lib/legal';

export const generateMetadata = titled('Terms of Use');
export default async function Terms() {
  const lang = await getLang();
  return <LegalPage doc={TERMS[lang]} other="/privacy" otherLabel={PRIVACY[lang].title} />;
}
