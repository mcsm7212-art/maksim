import Link from 'next/link';
import type { T } from '@/lib/i18n-base';

/** The last line under every open list (posts, questions, the Lounge): how to say that something is wrong, and the short rules. */
export default function RulesLine({ tr }: { tr: T }) {
  return <p className="mu xs rules-line">{tr('Something rude, dangerous or private here? Press “Report” beside it.')} <Link className="tap" href="/rules#community" prefetch={false}>{tr('Short rules')}</Link></p>;
}
