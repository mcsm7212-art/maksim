/* eslint-disable @next/next/no-img-element */
import Link from 'next/link';
import type { T } from '@/lib/i18n-base';

/** The photos of a post, a question or a Lounge message. In a list: up to four tiles, and the last one says how many more
 *  there are ("+2"); a tap opens the page with all of them (`href`). On that page (no `href`): every photo, and each opens
 *  full size. */
export default function PhotoGrid({ photos, tr, href, openWord = 'Open this work' }: { photos: string[]; tr: T; href?: string; openWord?: string }) {
  if (!photos.length) return null;
  const shown = href ? photos.slice(0, 4) : photos; const rest = photos.length - shown.length;
  return (
    <div className={`post-photos n${Math.min(shown.length, 6)}`}>
      {shown.map((u, i) => {
        const last = rest > 0 && i === shown.length - 1;
        const img = <img src={u} alt="" loading="lazy" />;
        return href
          ? <Link key={u} href={href} aria-label={last ? tr('All {n} photos', { n: photos.length }) : `${tr(openWord)}: ${tr('Photo {n}', { n: i + 1 })}`}>{img}{last && <b className="more-n" aria-hidden>+{rest}</b>}</Link>
          : <a key={u} href={u} target="_blank" rel="noreferrer" aria-label={`${tr('Open the photo full size')}: ${tr('Photo {n}', { n: i + 1 })}`}>{img}</a>;
      })}
    </div>
  );
}
