'use client';
import { useEffect, useState } from 'react';
import { laterKey, type Later } from '@/lib/book-later';
import { dropForeign } from '@/lib/drafts';
import { prefLabel, slotLabel } from '@/lib/time';
import { useT } from './I18n';
import Spoken from './Spoken';

/** What the client wrote in the booking form after their request had arrived already (lib/book-later): the parts named in `not`,
 *  which this order does not hold, to look at and to take into the chat with one tap. `photos`: the ones the order has; `told`: the
 *  visit is confirmed. Until then the pro sees neither the street nor the phone (0102), so the site copies neither for the chat. */
export default function LaterWords({ order, not, photos, told }: { order: string; not: string[]; photos: string[]; told: boolean }) {
  const t = useT(); const [d, setD] = useState<Later | null>(null); const [done, setDone] = useState(false);
  useEffect(() => { const k = laterKey(order); dropForeign(k); try { setD(JSON.parse(sessionStorage.getItem(k) ?? 'null')); } catch { /* none */ } }, [order]);
  if (!d) return null;
  const has = (k: string) => not.includes(k), words = [d.notes, ...d.qa.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [q, a] = l.split('? '); return a ? `${t(`${q}?`)} ${t(a)}` : l; })].filter((x) => x.trim()).join('\n');
  const rows = ([
    has('time') && ['When', d.t ? slotLabel(d.t, t).join(' · ') : d.day ? prefLabel(d.day, new Date(d.at).toISOString(), t) : ''],
    has('job') && ['Job', d.job],
    has('words') && ['Description', words || t('Not filled in yet')],
    has('address') && ['Address', d.address],
    has('phone') && ['Phone', d.phone],
  ] as (false | [string, string])[]).filter((x): x is [string, string] => Boolean(x && x[1]));
  const pics = has('photos') ? d.photos.filter((u) => !photos.includes(u)) : [];
  const gone = has('photos') && Boolean(d.lost);
  if (!rows.length && !pics.length && !gone) return null;
  const say = told ? rows : rows.filter(([k]) => k !== 'Address' && k !== 'Phone');
  const copy = async () => { try { await navigator.clipboard.writeText(say.map(([k, v]) => `${t(k)}: ${v}`).join('\n')); setDone(true); setTimeout(() => setDone(false), 4000); } catch { /* the words stand here to be marked by hand */ } };
  return (
    <div className="card formcard later" style={{ marginBottom: 12 }}>
      <b>{t('What you changed after that, and this request does not have:')}</b>
      {rows.length > 0 && <dl className="inv-facts">{rows.map(([k, v]) => <div key={k}><dt>{t(k)}</dt><dd className="user-text" style={{ whiteSpace: 'pre-wrap' }}><Spoken text={v} /></dd></div>)}</dl>}
      {pics.length > 0 && <div className="later-pics">{pics.map((u, i) => <img key={u} src={u} alt={t('Photo {n}', { n: i + 1 })} width={72} height={72} />)}
        <span className="mu xs">{t('These photos are not in the request: send them in the chat.')}</span></div>}
      {gone && <span className="sm">{t('Photos you added after that did not come back with the page, and this request does not have them: send them in the chat.')}</span>}
      {say.length < rows.length && <span className="sm">{t('The address and the phone are hidden until the visit is confirmed, so they are not copied. Write them in the chat after that, or cancel this request and send a new one.')}</span>}
      {say.length > 0 && <button type="button" className="btn ghost sm wrapbtn" style={{ alignSelf: 'flex-start' }} onClick={copy}>{done ? `✓ ${t('Copied: paste it into the chat')}` : `⧉ ${t('Copy it for the chat')}`}</button>}
      <span className="sr-only" role="status">{done ? t('Copied: paste it into the chat') : ''}</span>
    </div>
  );
}
