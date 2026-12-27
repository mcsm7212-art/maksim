'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { FORMS, nForm } from '@/lib/i18n-base';
import { useLang, useT } from './I18n';
import { textLang } from '@/lib/text-lang';

type Similar = { id: string; title: string; answers: number; solved: boolean };
/** The question in one line, and right under it what was asked and answered already, while the person types (/api/similar).
 *  The answers open in a tab of their own: what is typed here stays. */
export default function AskTitle({ start }: { start?: string }) {
  const t = useT(); const lang = useLang(); const [list, setList] = useState<Similar[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined), last = useRef('');
  const look = (v: string) => {
    clearTimeout(timer.current); const q = v.trim(); last.current = q;
    if (q.length < 8 || !q.includes(' ')) { setList([]); return; } // too little to compare
    timer.current = setTimeout(async () => {
      try { const j = await (await fetch(`/api/similar?q=${encodeURIComponent(q)}`)).json(); if (last.current === q) setList(j.list ?? []); } catch { /* the form works without them */ }
    }, 400);
  };
  useEffect(() => { if (start) look(start); return () => clearTimeout(timer.current); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (<div className="ask-line">
    <input className="inp" name="title" maxLength={140} required defaultValue={start} onChange={(e) => look(e.target.value)} placeholder={t('E.g. “Why does my faucet drip?”')} aria-label={t('Your question')} />
    <div role="status" className={list.length ? 'similar' : undefined}>{list.length > 0 && <>
      <b className="sm">{t('Similar questions, already answered')}</b>
      <ul>{list.map((x) => <li key={x.id}><Link className="tap" href={`/questions/${x.id}`} target="_blank" prefetch={false} lang={textLang(x.title)}>{x.title} ↗</Link> <span className="mu xs">{nForm(x.answers, lang, FORMS.answers)}{x.solved && ` · ✓ ${t('Solved')}`}</span></li>)}</ul>
    </>}</div>
  </div>);
}
