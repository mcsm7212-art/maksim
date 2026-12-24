import { houseAll } from '@/lib/house';
import { isLang, LANGS } from '@/lib/i18n-base';

/** All rooms and shut-off guides of the house picture in one language: a ready-made file, no database behind it. */
export const dynamic = 'force-static';
export const dynamicParams = false;
export const generateStaticParams = () => LANGS.map((l) => ({ lang: l.code }));
export async function GET(_: Request, { params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  return Response.json(houseAll(isLang(lang) ? lang : 'en'));
}
