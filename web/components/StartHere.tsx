import Link from 'next/link';
import { serviceById } from '@/lib/catalog';
import type { T } from '@/lib/i18n-base';
import { QUICK, quickHref } from '@/lib/quick';

/** An empty page of a new client: what will appear here, the one thing to do first, and three common jobs to start from. */
export default function StartHere({ tr, what, action = { href: '/search', label: 'Find a pro' }, quick = true }: {
  tr: T; what: string; action?: { href: string; label: string } | null; quick?: boolean;
}) {
  const picks = QUICK.filter(([, id]) => serviceById(id)).slice(0, 3);
  return (
    <div className="card start-here">
      <p>{tr(what)}</p>
      {action && <Link className="btn sm" href={action.href}>{tr(action.label)}</Link>}
      {quick && picks.length > 0 && <div className="chips">
        <span className="mu xs">{tr('Often needed')}:</span>
        {picks.map(([icon, id, label]) => <Link key={id} className="chip" href={quickHref(id)}><span aria-hidden>{icon}</span> {tr(label)}</Link>)}
      </div>}
    </div>
  );
}
