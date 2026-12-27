import { keepThing, removeThing } from '@/app/admin/actions';
import type { Lang, T } from '@/lib/i18n-base';
import { shownName } from '@/lib/shown-name';
import { REASONS, REASON_SAY, isReason, reasonSay, type Reason, type Thing } from '@/lib/things';
import { dateLabel } from '@/lib/time';
import ActionForm from './ActionForm';
import { textLang } from '@/lib/text-lang';

export type ThingReport = { id: number; kind: string; words: string; name: string; at: string };
/** The reason people name most often. */
const most = (rs: ThingReport[]): Reason | '' => {
  const n = new Map<string, number>(); for (const r of rs) n.set(r.kind, (n.get(r.kind) ?? 0) + 1);
  const k = [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''; return isReason(k) ? k : '';
};

/** For the owner of the site, under a record: who reported it and why, "Remove" with a reason the writer will read, and
 *  "It stays". Nothing is erased: a removed record can be put back. `gone`: its writer deleted it before the owner looked,
 *  so there is nothing to remove: the reports are closed, and the people who sent them read just that (keep_thing, 0112). `under`: the
 *  record it stands under was removed; it is out of sight with it, and would come back with it, so it is decided too. */
export default function ModerateThing({ what, id, reports, back, gone, under, nobody, who, tr, lang }: { what: Thing; id: string; reports: ThingReport[]; back?: string; gone?: boolean; under?: boolean; /** its writer has closed the account: nobody reads a reason or an answer */ nobody?: boolean; /** what and whose it is, for a screen reader, in a list of such records */ who?: string; tr: T; lang: Lang }) {
  const named = (say: string) => (who ? `${say}: ${who}` : undefined), leave = tr(gone ? 'Close report' : under ? 'It breaks no rule: close the report' : 'It breaks no rule: leave it on the site');
  // the reports the decision is about: one that comes later is read first (reports_still, 0112)
  const seen = reports.length > 0 && <input type="hidden" name="seen" value={reports.map((r) => r.id).join(',')} />;
  return (
    <div className="mod">
      {reports.length > 0 && <ul className="mod-why sm">{reports.map((r) => (
        <li key={r.id}><b>{tr(reasonSay(r.kind))}</b> <span className="mu xs">· {shownName(r.name, tr, '—')} · {dateLabel(r.at, lang)}</span>{r.words && <><br /><span className="rep-text" lang={textLang(r.words)}>{r.words}</span></>}</li>))}</ul>}
      {gone && <p className="note sm" style={{ margin: 0 }}>{tr('The writer deleted it already. Close the report: the people who sent it get a note about that.')}</p>}
      {under && <p className="note sm" style={{ margin: 0 }}>{tr('What this stands under was removed, so nobody sees it now. If that is put back, this comes back with it: decide about it too.')}</p>}
      {!gone && <ActionForm action={removeThing} draft={`adm_remove_${what}_${id}`} className="list" keep who={who}>
        <input type="hidden" name="what" value={what} /><input type="hidden" name="id" value={id} />{back && <input type="hidden" name="back" value={back} />}{seen}
        <label className="f">{tr(nobody ? 'Why it is removed' : 'Why it is removed (the writer will see it)')}
          <select className="inp" name="why" defaultValue={most(reports)} required><option value="" disabled>{tr('Pick a reason')}</option>{REASONS.map((r) => <option key={r} value={r}>{tr(REASON_SAY[r])}</option>)}</select></label>
        {nobody && <span className="mu xs">{tr('The writer’s account is closed, so nobody gets a note.')}</span>}
        <label className="f">{tr(nobody ? 'Why, for the journal (needed for “Other”)' : 'Your words to the writer (optional)')}<textarea className="inp" name="words" maxLength={500} style={{ minHeight: 56 }} placeholder={nobody ? undefined : tr('E.g. “Please post it again without the street address.”')} /></label>
        <button className="btn" style={{ alignSelf: 'flex-start' }} aria-label={named(tr('Remove from the site'))}>{tr('Remove from the site')}</button>
      </ActionForm>}
      {reports.length > 0 && <ActionForm action={keepThing} className="chips">
        <input type="hidden" name="what" value={what} /><input type="hidden" name="id" value={id} />{back && <input type="hidden" name="back" value={back} />}{(gone || under) && <input type="hidden" name="gone" value="1" />}{seen}
        <button className="btn ghost wrapbtn" aria-label={named(leave)}>{leave}</button></ActionForm>}
    </div>
  );
}
