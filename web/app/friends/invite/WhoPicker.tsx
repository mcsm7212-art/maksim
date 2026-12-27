'use client';
import { useState } from 'react';
import { useT } from '@/components/I18n';
import LawBox from '@/components/LawBox';
import { useReset } from '@/components/useReset';
import { callName } from '@/lib/display-name';

/** `state`: a checked license, one NovaFides is still checking, or none (never had, or expired). */
export type WhoGroup = { label: string; people: { id: string; name: string; about: string; state: 'ok' | 'pending' | 'none' }[] };
/** "Who you invite": friends and Pros I need. For a colleague without a contractor license the law stands right under the
 *  choice: on a job of $1,000 or more, or with a permit, they come as an employee, not as a subcontractor (the whole job
 *  counts, not their part of it: B&P 7048, 7053, 7118, 7157). */
export default function WhoPicker({ groups, first }: { groups: WhoGroup[]; first?: string }) {
  const t = useT(); const [id, setId] = useState(first ?? ''); const box = useReset<HTMLSelectElement>(() => setId(first ?? ''));
  const p = groups.flatMap((g) => g.people).find((x) => x.id === id);
  return <>
    <label className="f">{t('Who you invite')}
      <select ref={box} className="inp" name="who" required value={id} onChange={(e) => setId(e.target.value)}>
        <option value="" disabled>{t('Pick a colleague')}</option>
        {groups.filter((g) => g.people.length).map((g) => <optgroup key={g.label} label={g.label}>{g.people.map((x) => <option key={x.id} value={x.id}>{x.name} · {x.about}</option>)}</optgroup>)}
      </select></label>
    {p && <LawNote name={callName(p.name)} state={p.state} />}
  </>;
}
export function LawNote({ name, state }: { name: string; state: WhoGroup['people'][number]['state'] }) {
  const t = useT(); if (state === 'ok') return null;
  if (state === 'pending') return <LawBox live word="" text={t('{name} sent a CSLB license number that NovaFides has not checked yet. Look it up on cslb.ca.gov before you give them work that needs a license: a subcontract with somebody without an active license is not allowed (California Business and Professions Code 7118).', { name })} />;
  return <LawBox live word={t('What the law says')}
    text={t('{name} has no active contractor license. If the whole job costs $1,000 or more or needs a building permit, they may come only as your employee, not as a subcontractor.', { name })}
    more={t('An employee works under your direction, gets wages through payroll and is covered by your workers’ compensation (California Business and Professions Code 7048, 7053, 7118, 7157). If {name} has their own business, ask CSLB or a lawyer first.', { name })} />;
}
