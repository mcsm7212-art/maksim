import 'server-only';
import { tradeLabel } from './catalog';
import { FORMS, isLang, makeT, nForm, type Lang, type T } from './i18n-core';
import { qrSvg } from './qr';
import { shortLabel, siteUrl } from './site';
import type { Pro } from './types';
import { showStars } from './levels';
import type { CardData } from '@/components/BizCard';

/** What a printed card may promise: only what stands on the pro's page today (photos, a checked license, reviews; then prices and free times). */
function bookText(pro: Pro, tr: T): string {
  const times = pro.availability.length > 0, priced = pro.services.some((s) => Number(s.price) > 0) || Boolean(pro.ownJobs?.some((j) => Number(j.price) > 0));
  const best = [pro.photos.length > 0 && 'real photos of my jobs', Boolean(pro.license) && 'verified license', pro.reviewCount > 0 && 'honest reviews'].filter((x): x is string => Boolean(x));
  const more = best.length > 1 ? [] : [!best.length && 'my services', priced && 'my prices', times && 'my free times'].filter((x): x is string => Boolean(x));
  const has = [...best, ...more].map((x) => tr(x)).join(', ');
  return `${has.charAt(0).toUpperCase()}${has.slice(1)}. ${tr(times ? 'Pick a time that suits you.' : 'Write to me there.')}`;
}

/** The language a card is printed in: the pro chooses it by the clients the card is for (?card=). English until then: most clients here read it. */
export const cardLang = (v: unknown): Lang => (typeof v === 'string' && isLang(v) ? v : 'en');

export async function cardData(pro: Pro, phone: string | null, lang: Lang): Promise<CardData> {
  const tr = makeT(lang), site = await siteUrl(); const photos = pro.photos.length > 0, reviews = pro.reviewCount > 0;
  return {
    name: pro.name, trade: tr(tradeLabel(pro)), who: pro.company ? pro.company.name : pro.inCompany ? tr('Technician at a company') : pro.businessName ?? tr('Independent pro'),
    license: pro.license ? `${pro.license}${pro.licenseFrom === 'company' ? ` · ${tr('company license')}` : ''}` : null, // the same words as on the page and in the lists
    noLicense: pro.license ? undefined : tr(pro.licenseState === 'pending' ? 'License not checked yet · jobs under $1,000' : pro.licenseState === 'expired' ? 'License expired · jobs under $1,000' : 'No contractor license · jobs under $1,000'),
    rating: showStars(pro) ? `${pro.rating!.toFixed(1)} · ${nForm(pro.reviewCount, lang, FORMS.reviewsN)}` : null,
    phone, photo: pro.photoUrl, accent: pro.accent, shortLabel: shortLabel(site, pro.slug),
    qrSvg: await qrSvg(`${site}/${pro.slug}`), scanText: tr(photos && reviews ? 'Scan: my work, reviews and online booking' : 'Scan: my page and online booking'), bookText: bookText(pro, tr),
  };
}
