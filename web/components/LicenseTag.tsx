/**
 * The license line California asks for wherever a contractor is shown: the CSLB number with a link to the state
 * record, or a plain "No contractor license" (such a pro may only take jobs under $1,000). `plain` drops the link,
 * for places inside another link.
 */
export default function LicenseTag({ license, state, tr, className = 'lic-tag', plain = false, company = false }: { license: string | null | undefined; state?: 'verified' | 'pending' | 'expired' | 'none'; tr: (s: string) => string; className?: string; plain?: boolean; company?: boolean }) {
  // A technician working under the company's checked license: the number is the company's, said next to it, so it
  // does not read as the person's own license.
  const whose = company ? ` · ${tr('company license')}` : '';
  if (!license && state === 'pending') return <span className={`${className} wait`} title={tr('The pro sent a license number; NovaFides is checking it with CSLB. Until then: only jobs under $1,000 without a permit.')}>{tr('License not checked yet · jobs under $1,000')}</span>;
  if (!license && state === 'expired') return <span className={`${className} none`} title={tr('The CSLB license is no longer active. Until it is renewed: only jobs under $1,000 without a permit.')}>{tr('License expired · jobs under $1,000')}</span>;
  // Inside a card that is one big link (a link may not hold another link), the number is plain text: the card opens the
  // profile, and the profile has the link to the state record.
  if (license && plain) return <span className={`${className} ok`}>CSLB #{license}{whose}</span>;
  return license
    ? <a className={`${className} ok`} href={`https://www.cslb.ca.gov/OnlineServices/CheckLicenseII/LicenseDetail.aspx?LicNum=${encodeURIComponent(license)}`} target="_blank" rel="noreferrer" title={tr('Open the license record on cslb.ca.gov')}>CSLB #{license}{whose} ↗</a>
    : <span className={`${className} none`} title={tr('California law: without a contractor license, only jobs under $1,000 in total (labor and materials), with no permit.')}>{tr('No contractor license · jobs under $1,000')}</span>;
}
