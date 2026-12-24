import { cslbNo } from './claims';

/** The license a pro works under, as their own page says it: a checked company's, else their own checked one.
 *  `state` says why there is none (being checked, expired, or no license). One rule for cards, answers and lists. */
export type LicenseInfo = { license: string | null; state: 'verified' | 'pending' | 'expired' | 'none'; company: boolean };
/** What a query of `pros` asks for to know it. */
export const LICENSE_COLS = 'license_no, license_status, company:companies(license_no, status)';
/* eslint-disable @typescript-eslint/no-explicit-any */
export function licenseOf(p: any): LicenseInfo {
  const co = p?.company?.status === 'verified' ? cslbNo(p.company.license_no) : null;
  const own = p?.license_status === 'verified' ? cslbNo(p.license_no) : null;
  const st = p?.license_status;
  return { license: co ?? own, state: co || own ? 'verified' : st === 'pending' || st === 'expired' ? st : 'none', company: Boolean(co) };
}
