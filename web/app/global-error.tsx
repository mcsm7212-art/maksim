'use client';
import Link from 'next/link';

// Last resort when even the site frame fails. No translations here: the language
// helpers live in the frame that just failed, so the text is in all three languages.
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#0C0C0E', color: '#F3EDE7', fontFamily: 'system-ui,sans-serif', textAlign: 'center', padding: 24 }}>
        <div>
          <h1 style={{ fontSize: 22 }}>NovaFides</h1>
          <p>The page did not load. · La página no cargó. · Страница не загрузилась.</p>
          <p style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button type="button" onClick={() => reset()} style={{ padding: '12px 18px', borderRadius: 10, border: 0, background: '#E2B48C', color: '#1A1714', fontWeight: 600 }}>Try again · Reintentar · Ещё раз</button>
            <Link href="/" style={{ padding: '12px 18px', color: '#E2B48C' }}>Home · Inicio · Главная</Link>
          </p>
        </div>
      </body>
    </html>
  );
}
