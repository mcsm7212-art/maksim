import { tradeLabel } from '@/lib/catalog';
import type { BriefPro } from '@/lib/data';
import { FORMS, nForm, type Lang, type T } from '@/lib/i18n-base';
import { showStars } from '@/lib/levels';
import LicenseTag from './LicenseTag';

/** Under a pro's name in a short list (an answer, a neighbor's recommendation): what they do and where, then the license
 *  they work under and the reviews. `after` stands at the end of the first line (when it was written, "Report"). */
export default function ProFacts({ p, tr, lang, after }: { p: BriefPro; tr: T; lang: Lang; after?: React.ReactNode }) {
  return (<>
    <span className="mu xs">{tr(tradeLabel(p))}{p.area && ` · ${p.area}`}{after && <> · {after}</>}</span>
    <span className="facts xs"><LicenseTag license={p.license} state={p.state} company={p.company} tr={tr} className="lic-tag xs" />
      <span className="mu">{showStars(p) ? `★ ${p.rating!.toFixed(1)} · ${nForm(p.reviewCount, lang, FORMS.reviewsN)}` : p.reviewCount ? nForm(p.reviewCount, lang, FORMS.reviewsN) : tr('No reviews yet')}</span></span>
  </>);
}
