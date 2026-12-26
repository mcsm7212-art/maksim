'use client';
import { useLang, useT } from './I18n';
import { namesMatch } from '@/lib/names';
import { dateLabel } from '@/lib/time';

export type CslbAuto = { result: 'ok' | 'class' | 'inactive' | 'not_found' | 'no_list'; name?: string; name2?: string; city?: string; status?: string; status2?: string; classes?: string[]; expires?: string | null; list_date?: string | null } | null;

/** What the CSLB master list says about a typed license number (green = found and fits, red = something is wrong). */
export default function CslbMark({ a, admin, proName, company, open }: { a: CslbAuto; admin?: boolean; proName?: string; /** the number of a company: its name is compared, not an ID */ company?: boolean; /** (admin) the license counts already, on a page clients see */ open?: boolean }) {
  const t = useT(), lang = useLang();
  if (!a) return null;
  if (a.result === 'no_list') return admin ? <span className="cslb-mark grey">{t('CSLB list not uploaded yet')}</span> : null;
  const text: Record<string, string> = {
    ok: 'Found in the CSLB list: active, the class fits the trade',
    class: 'Found in the CSLB list, but the class does not fit the trade',
    inactive: 'Found in the CSLB list, but the license has expired or is not active',
    not_found: 'Not found in the CSLB list',
  };
  // The number of a pro must be in their own name (a company license belongs to a company sign-up; its technicians work under it).
  const mismatch = a.result !== 'not_found' && proName != null && proName.trim().length >= 2 && !namesMatch(proName, a.name, a.name2);
  return (<>
    <span className={`cslb-mark ${a.result === 'ok' ? 'ok' : 'bad'}`}>
      {a.result === 'ok' ? '✅' : '⚠'} {t(text[a.result])}
      {a.result !== 'not_found' && <small>
        {' · '}{[a.name, a.name2 && a.name2 !== a.name ? a.name2 : '', a.city].filter(Boolean).join(' · ')}
        {a.classes?.length ? ` · ${a.classes.join(', ')}` : ''}{a.status ? ` · ${a.status}` : ''}{a.expires ? ` · ${t('until')} ${dateLabel(`${a.expires}T12:00:00Z`, lang)}` : ''}
      </small>}
      {admin && a.result === 'ok' && <small className="mu"> · {t(company ? 'Check that this is the name of the company.' : 'Check that this name matches the pro’s ID.')}</small>}
    </span>
    {mismatch && <span className="cslb-mark bad name-bad">⛔ {t(open ? 'The license is in the name of {lic}, not {name}. If it is another person, stop this page and write why: the pro can correct it and ask for another check.' : admin ? 'The license is in the name of {lic}, not {name}. A pro can only add a license in their own name: do not confirm it.' : 'This license is in the name of {lic}, not {name}. An independent pro can only add their own license. If the license belongs to your company, register the company instead; otherwise remove the number.', { lic: [a.name, a.name2].filter(Boolean).join(' / '), name: proName!.trim() })}</span>}
  </>);
}
