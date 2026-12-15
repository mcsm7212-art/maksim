import type { Metadata } from 'next';
import { getT } from '@/lib/i18n';
import { SITE } from '@/lib/seo';

/** The pro sign-up pages get their own title, description and preview picture,
 *  so a shared link reads as an invitation for pros, not as the client home page. */
export async function joinMeta(titleEn: string, path: string): Promise<Metadata> {
  const t = await getT();
  const title = t(titleEn);
  const description = t('No lead fees. Clients pick you by name, at most three pros per request, and a request is never sold to others. Free during the launch.');
  const full = `${title} · NovaFides`;
  return {
    title, description, alternates: { canonical: `${SITE}${path}` },
    openGraph: { type: 'website', siteName: 'NovaFides Marketplace', url: `${SITE}${path}`, title: full, description, images: [{ url: '/og-join.png', width: 1200, height: 630, alt: full }] },
    twitter: { card: 'summary_large_image', title: full, description, images: ['/og-join.png'] },
  };
}
