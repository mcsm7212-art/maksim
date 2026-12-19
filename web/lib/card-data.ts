import 'server-only';
import { TRADES } from './catalog';
import type { T } from './i18n-core';
import { qrSvg } from './qr';
import { shortLabel, siteUrl } from './site';
import type { Pro } from './types';
import { showStars } from './levels';
import type { CardData } from '@/components/BizCard';

export async function cardData(pro: Pro, phone: string | null, tr: T): Promise<CardData> {
  const site = await siteUrl();
  return {
    name: pro.name, trade: tr(TRADES[pro.trade].name), who: pro.company ? pro.company.name : pro.businessName ?? tr('Independent pro'),
    license: pro.license ? `${pro.license}${pro.licenseFrom === 'company' ? ` · ${tr('company license')}` : ''}` : null, noLicense: pro.license ? undefined : tr('Not a licensed contractor · jobs under $1,000'), rating: showStars(pro) ? `${pro.rating!.toFixed(1)} · ${tr('{n} reviews', { n: pro.reviewCount })}` : null,
    phone, photo: pro.photoUrl, accent: pro.accent, shortLabel: shortLabel(site, pro.slug),
    qrSvg: await qrSvg(`${site}/${pro.slug}`), scanText: tr('Scan: my work, reviews and online booking'), bookText: tr(pro.license ? 'Real photos of my jobs, verified license, honest reviews. Pick a time that suits you.' : 'Real photos of my jobs, honest reviews. Pick a time that suits you.'),
  };
}
