import Link from 'next/link';
import { getT, titled } from '@/lib/i18n';

export const generateMetadata = titled('This question is no longer here');

/** An old note or link: the question was deleted, removed, or its author and the reader blocked each other (which is not
 *  told apart). For a search engine it stays a 404. */
export default async function QuestionGone() {
  const tr = await getT();
  return (
    <section className="sec pad soc"><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow"><Link className="tap" href="/questions">← {tr('Questions')}</Link></div>
      <h1 className="pt">{tr('This question is no longer here')}</h1>
      <p className="mu">{tr('It was deleted or removed, or it is not open to you.')}</p>
      <p><Link className="btn" href="/questions">{tr('All questions')}</Link></p>
    </div></section>
  );
}
