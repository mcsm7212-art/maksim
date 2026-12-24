'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { svcName } from '@/lib/i18n-core';
import type { Asked } from '@/lib/license-note';
import { useLang, useT } from './I18n';

/** The pro the client is talking to: `name` as the page calls them ("Max"), the rest as the license rule reads it. */
export type NotePro = Asked & { name: string };

/**
 * One calm line under what the client writes to a pro they already found, when the words ask for a job this pro may not
 * take: found for a toilet, then "and change the water heater too". It is a guess from words, so it says "looks like",
 * never blocks and never touches what was typed; its link opens the companies and pros who may take that job.
 */
export default function LicenseNote({ words, pro }: { words: string; pro: NotePro | null | undefined }) {
  const t = useT(); const lang = useLang();
  const [job, setJob] = useState<{ id: string; name: string } | null>(null);
  const watch = Boolean(pro) && !(pro!.license && pro!.trade !== 'handyman');
  useEffect(() => {
    if (!watch || !pro) return;
    if (words.trim().length < 4) { setJob(null); return; }
    // Read once the typing pauses; the list of jobs is loaded only then, so the page itself stays light.
    let on = true;
    const id = setTimeout(() => { import('@/lib/license-note').then(({ askedBeyond }) => { const s = askedBeyond(words, pro); if (on) setJob(s ? { id: s.id, name: svcName(s, lang) } : null); }).catch(() => { /* no note */ }); }, 450);
    return () => { on = false; clearTimeout(id); };
  }, [words, pro, watch, lang]);
  return (
    <div role="status" className="lic-ask-live">
      {watch && job && <p className="note sm lic-ask">{t('Looks like you also mean “{job}”. In California it needs a contractor license, so {name} can’t take it. The rest you can agree on here.', { job: job.name, name: pro!.name })}{' '}
        <Link href={`/search?svc=${job.id}`}>{t('Who can take it')} →</Link></p>}
    </div>
  );
}
