import 'server-only';
import { tradeLabel } from './catalog';
import { FORMS, nForm } from './i18n-base';
import type { Lang, T } from './i18n-core';
import { qrSvg } from './qr';
import { shortLabel, siteUrl } from './site';
import type { Pro } from './types';
import { showStars } from './levels';
import type { CardData } from '@/components/BizCard';

/** What a printed card may promise: only what stands on the pro's page today (photos, reviews, a checked license). */
const bookText = (photos: boolean, reviews: boolean, license: boolean) => (photos && reviews
  ? (license ? 'Real photos of my jobs, verified license, honest reviews. Pick a time that suits you.' : 'Real photos of my jobs, honest reviews. Pick a time that suits you.')
  : photos ? (license ? 'Real photos of my jobs, verified license. Pick a time that suits you.' : 'Real photos of my jobs, my prices and free times. Pick a time that suits you.')
    : reviews ? (license ? 'Verified license, honest reviews. Pick a time that suits you.' : 'Honest reviews, my prices and free times. Pick a time that suits you.')
      : license ? 'Verified license, my prices and free times. Pick a time that suits you.' : 'My services, prices and free times. Pick a time that suits you.');

export async function cardData(pro: Pro, phone: string | null, tr: T, lang: Lang): Promise<CardData> {
  const site = await siteUrl(); const photos = pro.photos.length > 0, reviews = pro.reviewCount > 0;
  return {
    name: pro.name, trade: tr(tradeLabel(pro)), who: pro.company ? pro.company.name : pro.businessName ?? tr('Independent pro'),
    license: pro.license ? `${pro.license}${pro.licenseFrom === 'company' ? ` · ${tr('company license')}` : ''}` : null, // the same words as on the page and in the lists
    noLicense: pro.license ? undefined : tr(pro.licenseState === 'pending' ? 'License not checked yet · jobs under $1,000' : pro.licenseState === 'expired' ? 'License expired · jobs under $1,000' : 'No contractor license · jobs under $1,000'),
    rating: showStars(pro) ? `${pro.rating!.toFixed(1)} · ${nForm(pro.reviewCount, lang, FORMS.reviewsN)}` : null,
    phone, photo: pro.photoUrl, accent: pro.accent, shortLabel: shortLabel(site, pro.slug),
    qrSvg: await qrSvg(`${site}/${pro.slug}`), scanText: tr(photos && reviews ? 'Scan: my work, reviews and online booking' : 'Scan: my page and online booking'), bookText: tr(bookText(photos, reviews, Boolean(pro.license))),
  };
}
