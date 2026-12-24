import { keepThing, removeThing } from '@/app/admin/actions';
import type { Lang, T } from '@/lib/i18n-base';
import { REASONS, REASON_SAY, isReason, reasonSay, type Reason, type Thing } from '@/lib/things';
import { dateLabel } from '@/lib/time';
import ActionForm from './ActionForm';

export type ThingReport = { id: number; kind: string; words: string; name: string; at: string };
/** The reason people name most often. */
const most = (rs: ThingReport[]): Reason | '' => {
  const n = new Map<string, number>(); for (const r of rs) n.set(r.kind, (n.get(r.kind) ?? 0) + 1);
  const k = [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''; return isReason(k) ? k : '';
};

/** For the owner of the site, under a record: who reported it and why, "Remove" with a reason the writer will read, and
 *  "It stays". Nothing is erased: a removed record can be put back. */
export default function ModerateThing({ what, id, reports, back, tr, lang }: { what: Thing; id: string; reports: ThingReport[]; back?: string; tr: T; lang: Lang }) {
  return (
    <div className="mod">
      {reports.length > 0 && <ul className="mod-why sm">{reports.map((r) => (
        <li key={r.id}><b>{tr(reasonSay(r.kind))}</b> <span className="mu xs">· {r.name} · {dateLabel(r.at, lang)}</span>{r.words && <><br /><span className="rep-text">{r.words}</span></>}</li>))}</ul>}
      <ActionForm action={removeThing} className="list" keep>
        <input type="hidden" name="what" value={what} /><input type="hidden" name="id" value={id} />{back && <input type="hidden" name="back" value={back} />}
        <label className="f">{tr('Why it is removed (the writer will see it)')}
          <select className="inp" name="why" defaultValue={most(reports)} required><option value="" disabled>{tr('Pick a reason')}</option>{REASONS.map((r) => <option key={r} value={r}>{tr(REASON_SAY[r])}</option>)}</select></label>
        <label className="f">{tr('Your words to the writer (optional)')}<textarea className="inp" name="words" maxLength={500} style={{ minHeight: 56 }} placeholder={tr('E.g. “Please post it again without the street address.”')} /></label>
        <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Remove from the site')}</button>
      </ActionForm>
      {reports.length > 0 && <form action={keepThing} className="chips">
        <input type="hidden" name="what" value={what} /><input type="hidden" name="id" value={id} />{back && <input type="hidden" name="back" value={back} />}
        <button className="btn ghost sm">{tr('It breaks no rule: leave it on the site')}</button></form>}
    </div>
  );
}
