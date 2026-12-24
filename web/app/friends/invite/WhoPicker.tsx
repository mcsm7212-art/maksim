'use client';
import { useState } from 'react';
import { useT } from '@/components/I18n';

export type WhoGroup = { label: string; people: { id: string; name: string; about: string; licensed: boolean }[] };
/** "Who you invite": friends and Pros I need. For a colleague without a contractor license the law stands right under the
 *  choice: for work that needs a license they come as an employee, not as a subcontractor (B&P 7053, 7118, 7157). */
export default function WhoPicker({ groups, first }: { groups: WhoGroup[]; first?: string }) {
  const t = useT(); const [id, setId] = useState(first ?? '');
  const p = groups.flatMap((g) => g.people).find((x) => x.id === id);
  return <>
    <label className="f">{t('Who you invite')}
      <select className="inp" name="who" required value={id} onChange={(e) => setId(e.target.value)}>
        <option value="" disabled>{t('Pick a colleague')}</option>
        {groups.filter((g) => g.people.length).map((g) => <optgroup key={g.label} label={g.label}>{g.people.map((x) => <option key={x.id} value={x.id}>{x.name} · {x.about}</option>)}</optgroup>)}
      </select></label>
    {p && !p.licensed && <LawNote name={p.name.split(' ')[0]} />}
  </>;
}
export function LawNote({ name }: { name: string }) {
  const t = useT();
  return <p className="note law sm" role="status" style={{ margin: 0 }}>⚖️ {t('{name} has no contractor license. If the work needs a license, they may come only as your employee: under your direction, for wages through payroll and with your workers’ compensation. A subcontract is not allowed (California Business and Professions Code 7053, 7118, 7157). If {name} has their own business, ask CSLB or a lawyer first.', { name })}</p>;
}
