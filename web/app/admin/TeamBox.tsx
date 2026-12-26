import Link from 'next/link';
import ActionForm from '@/components/ActionForm';
import type { Lang, T } from '@/lib/i18n-base';
import { INSURANCE } from '@/lib/insurance';
import { read } from '@/lib/read';
import { supabaseServer } from '@/lib/supabase/server';
import { dateLabel } from '@/lib/time';
import type { InsuranceKind } from '@/lib/types';
import { saveMarks } from './actions';
import { IdTick, KINDS, RefuseStep, Who } from './Checks';
import { offices, people } from './data';

/* eslint-disable @typescript-eslint/no-explicit-any */
/** On the page of a pro or a company, for the administrators: what they can do with a page that is open already. The two marks clients read
 *  about (the ID and the insurance; /admin gives them only together with the approval), and "Stop this page". A page that waits for its
 *  check, or was stopped, is decided about on /admin. A demo page has no box. The notes about a changed name or photo lead here. */
export default async function TeamBox({ kind, id, tr, lang }: { kind: 'pro' | 'company'; id: string; tr: T; lang: Lang }) {
  const [page, p] = await Promise.all([
    (kind === 'pro' ? people([id]) : offices([id])).then((m) => m.get(id)?.page),
    kind === 'pro' ? (await supabaseServer()).from('pros').select('id, display_name, photo_url, figure_url, is_demo, id_verified, id_checked_at, id_changed_at, insured, insurance_kind, insurance_claimed, insurance_checked_at').eq('id', id).maybeSingle().then((r) => read(r) as any) : null]);
  if (!page || p?.is_demo) return null;
  const has: InsuranceKind | '' = p?.insured && p.insurance_kind ? p.insurance_kind : '';
  const day = (at: string | null) => (at ? dateLabel(at, lang) : '—');
  const Now = ({ children }: { children: React.ReactNode }) => <span className="mu xs">{children}</span>;
  return (
    <section className="adm team-box" id="nf-team" aria-labelledby="nf-team-h"><article className="card formcard">
      <div><h2 className="h3" id="nf-team-h">{tr('For the NovaFides team')}</h2><span className="mu xs">{tr('Only administrators see this box.')}</span></div>
      {page.status !== 'verified' ? <p className="sm">{tr(page.status === 'pending' ? 'This page waits for its check.' : 'This page was refused or stopped: clients do not see it.')} <Link className="tap" href={`/admin#${page.status !== 'pending' ? 'refused' : kind === 'pro' ? 'pros' : 'companies'}`}>{tr('Decide about it on the page “Admin”')} →</Link></p> : <>
        {p && <ActionForm action={saveMarks} className="list" keep okText>
          <input type="hidden" name="id" value={p.id} /><input type="hidden" name="seen" value={`${p.id_verified ? 'id' : ''}|${has}`} />
          <Who p={p}><b>{p.display_name}</b><br /><span className="sm">{tr('Compare this name and this photo with the ID, then save the marks: clients read them on this page.')}</span></Who>
          {p.id_changed_at && <span className="note sm">{tr('The name or the photo was changed on {date}, after the ID check, so the mark went off. Compare them with the ID again.', { date: day(p.id_changed_at) })}</span>}
          <IdTick p={p} tr={tr} now={<><br /><Now>{!p.id_verified ? tr('Not on the page now') : p.id_checked_at ? tr('On the page now, checked on {date}', { date: day(p.id_checked_at) }) : tr('On the page now')}</Now></>} />
          <label className="f">{tr('Insurance paper you saw')}
            <select key={has} className="inp" name="insurance_kind" defaultValue={has}><option value="">{tr('None: the page names no insurance')}</option>{Object.entries(KINDS).map(([k, say]) => <option key={k} value={k}>{tr(say)}</option>)}</select>
            <Now>{has ? tr('On the page now: “{what}”, seen on {date}', { what: tr(INSURANCE[has].chip), date: day(p.insurance_checked_at) }) : p.insurance_claimed ? tr('The pro says they are insured. Clients do not see it until you see the paper and mark it here.') : tr('Not on the page now')}</Now></label>
          <button className="btn">{tr('Save the marks')}</button>
        </ActionForm>}
        <RefuseStep page={page} at="refused" tr={tr} /></>}
    </article></section>);
}
