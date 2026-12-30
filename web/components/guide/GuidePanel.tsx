/* eslint-disable @next/next/no-img-element */
'use client';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { guideEnabled, say } from '@/lib/guide-context';
import { setEnglish, useVoice } from './voice';
import './guide.css';

const pref = 'nf_guide_hidden';
const event = 'nf-guide-pref';
let memory: boolean | undefined;
function snapshot() {
  if (!guideEnabled) return true;
  try { return localStorage.getItem(pref) === '1'; } catch { return memory ?? false; }
}
function listen(fn: () => void) {
  window.addEventListener(event, fn);
  window.addEventListener('storage', fn);
  return () => { window.removeEventListener(event, fn); window.removeEventListener('storage', fn); };
}
export function useGuideHidden() {
  return useSyncExternalStore(listen, snapshot, () => !guideEnabled);
}
export function GuideToggle({ lang }: { lang: string }) {
  const hidden = useGuideHidden();
  const label = hidden ? say(lang, 'Show helper', 'Mostrar asistente', 'Вернуть робота') :
    say(lang, 'Hide helper', 'Ocultar asistente', 'Скрыть робота');
  if (!guideEnabled) return null;
  return <button type="button" className="nf-guide-btn" aria-label={label} title={label} onClick={() => {
    if (!hidden) setEnglish(false);
    memory = !hidden;
    try { localStorage.setItem(pref, hidden ? '0' : '1'); } catch { /* in memory */ }
    window.dispatchEvent(new Event(event));
  }}>{hidden ? <span>{label}</span> : <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" fill="none"><path d="M6 6l12 12M6 18 18 6"/></svg>}</button>;
}

export function Listen({ lang, text, english, step = '', onEnable }: {
  lang: string; text: string; english?: string; step?: string; onEnable?: () => void;
}) {
  const { state, on, replay, toggle } = useVoice(step);
  const label = state === 'on' ? say(lang, 'Stop', 'Parar', 'Стоп') : say(lang, 'Read aloud', 'Leer en voz alta', 'Озвучить');
  const voiceLabel = on ? say(lang, 'Turn off English voice', 'Silenciar voz en inglés', 'Выключить голос на английском')
    : say(lang, 'Turn on English voice', 'Activar voz en inglés', 'Включить голос на английском');
  const local = !english || (lang !== 'en' && !on);
  return <div className="nf-voice">
    {english && <button type="button" className="nf-guide-btn nf-voice-switch" title={voiceLabel} aria-label={voiceLabel}
      onClick={() => { toggle(english); if (!on) onEnable?.(); }} aria-pressed={on}>
      <svg aria-hidden="true" width="17" height="18" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none">
        <path d="M2 8v4m4-8v12m4-14v16m4-13v10m4-7v4" />
      </svg><span lang="en">{on ? 'EN ✓' : 'EN'}</span>
    </button>}
    {(local || on) && <button type="button" className="nf-guide-btn" title={label} aria-label={label}
      onClick={() => replay(local ? text : english!, local ? lang : 'en')}>
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" fill="none">
      {state === 'on' ? <rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor"/> : <path d="M3 9v6h4l5 4V5L7 9H3m13-1a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>}
    </svg></button>}
    {state === 'missing' && <span role="status" className="nf-guide-quiet">{say(lang,'Audio unavailable.','Sin audio.','Звук недоступен.')}</span>}</div>;
}

export function Mascot({ pose = 'still', className = '' }: { pose?: 'still'|'wave'|'wink'; className?: string }) {
  const [shown, set] = useState('still');
  useEffect(() => {
    if (pose === 'still' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setTimeout(() => set(pose), 130);
    const done = window.setTimeout(() => set('still'), pose === 'wink' ? 540 : 1060);
    return () => { clearTimeout(timer); clearTimeout(done); set('still'); };
  }, [pose]);
  return <img width="320" height="280" className={'nf-guide-face '+className} alt="" draggable={false}
    decoding="async" loading="lazy" fetchPriority="low" src={'/guide/'+shown+'.webp'}/>;
}

export function GuidePanel({ lang, text, english, spokenStep, autoSpeak }: {
  lang: string; text: string; english?: string; spokenStep?: string; autoSpeak?: boolean;
}) {
  const hidden = useGuideHidden();
  if (!guideEnabled || !text) return null;
  if (hidden) return <div className="nf-guide-off"><GuideToggle lang={lang}/></div>;
  return <div className="nf-guide-strip">
    <Mascot pose="wave" />
    <span className="nf-guide-copy">{text}</span>
    <div className="nf-guide-tools"><Listen lang={lang} text={text} english={english} step={autoSpeak ? spokenStep ?? english : undefined}/><GuideToggle lang={lang}/></div>
  </div>;
}
