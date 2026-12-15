'use client';

import { useEffect, useRef, useState } from 'react';
import { useT } from './I18n';

export default function FlipCounter({ jobs }: { jobs: number }) {
  const t = useT();
  const board = useRef<HTMLDivElement>(null);
  const [rolling, setRolling] = useState(false);

  useEffect(() => {
    if (!board.current || !window.IntersectionObserver || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        observer.disconnect();
        setRolling(true);
      }
    });
    observer.observe(board.current);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={board} className="pf-counter">
      <span className="pf-sr">{t('{n} jobs done on NovaFides', { n: jobs })}</span>
      <div className="pf-digits" aria-hidden="true">
        {Array.from(String(jobs), (digit, i) => (
          <span className="pf-tile" key={i}>
            <span className={rolling ? 'pf-roll' : undefined} style={{ animationDelay: `${i * 75}ms` }}>
              {rolling && Array.from({ length: 10 }, (_, n) => <span key={n}>{(Number(digit) + n) % 10}</span>)}
              <span>{digit}</span>
            </span>
          </span>
        ))}
      </div>
      <small aria-hidden="true">{t('Jobs done on NovaFides')}</small>
    </div>
  );
}
