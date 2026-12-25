import type { MetadataRoute } from 'next';
import { closedPaths, SITE } from '@/lib/seo';

export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: '*', allow: '/', disallow: closedPaths() }], sitemap: `${SITE}/sitemap.xml`, host: SITE };
}
