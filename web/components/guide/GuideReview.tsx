'use client';
import { useEffect, useRef, useState } from 'react';
import { clearGuide, guideKey, guideQuestion, readGuide, saveGuide, say } from '@/lib/guide-context';
import { Listen, Mascot, useGuideHidden } from './GuidePanel';
import { askInEnglish, lines } from './voice';

type Props = { lang: string; svc: string; houseKey?: string; inRoom?: boolean };
export function GuideReview({ svc, houseKey, lang, inRoom }: Props) {
  const hidden = useGuideHidden();
  const route = guideKey(svc, houseKey);
  if (!route || hidden) return null;
  return <Question key={route} route={route} lang={lang} inRoom={inRoom}/>;
}
function Question({ route, lang, inRoom }: { route: string; lang: string; inRoom?: boolean }) {
  const q = guideQuestion(route, lang)!;
  const [current, set] = useState('');
  const [answered, markAnswered] = useState(false);
  const [edit, editAnswer] = useState(false);
  const [unavailable, warn] = useState(false);
  const group = useRef<HTMLDivElement>(null);
  const restore = () => {
    const item = readGuide();
    set(item?.key === route ? item.answer : '');
  };
  useEffect(() => {
    restore();
    window.addEventListener('pageshow', restore);
    return () => window.removeEventListener('pageshow', restore);
    // Remounted for each distinct symptom.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const answer = q.choices.find(c => c.id === current);
  const reviewing = answer && !edit;
  const english = reviewing ? current === 'unknown' ? lines.unsure : lines.thanks : askInEnglish(q.svc);
  const reply = current === 'unknown'
    ? say(lang, lines.unsure, 'Está bien. Cuéntale al profesional lo que notaste.', 'Ничего страшного. Расскажите мастеру, что заметили.')
    : say(lang, lines.thanks, 'Entendido. Veamos quién puede ayudarte.', 'Понятно. Посмотрим, кто может помочь.');
  const prompt = !edit && answer ? q.name + ' · ' + answer.label : q.question;
  function change(id: string) {
    if (id) warn(!saveGuide(route, id));
    else {
      if (readGuide()?.key === route) clearGuide();
      warn(false);
    }
    markAnswered(true); set(id); editAnswer(false);
    group.current?.focus({ preventScroll: true });
  }
  return <div className={'nf-guide-review'+(inRoom?' nf-guide-room':'')} role="group" tabIndex={-1} ref={group} aria-label={q.question}>
    <div className="nf-guide-line">
      {inRoom && <Mascot pose={answer ? 'wink' : 'still'}/>}
      <strong className="nf-guide-copy" aria-live="polite">{prompt}</strong>
      {reviewing && <button type="button" className="nf-guide-link" onClick={()=>editAnswer(true)}>{say(lang,'Edit','Editar','Изменить')}</button>}
      <Listen lang={lang} english={english} step={inRoom && (!reviewing || answered) ? english : ''}
        text={reviewing ? reply : [q.question, ...q.choices.map(c=>c.label)].join('. ')} />
    </div>
    {(!answer || edit) && <div className="nf-guide-choices">
      {q.choices.map(c=><button key={c.id} type="button" aria-pressed={current===c.id} onClick={()=>change(c.id)}>{c.label}</button>)}
      {answer && <button type="button" onClick={()=>change('')}>{say(lang,'Clear','Borrar','Очистить')}</button>}
    </div>}
    {reviewing && answered && <small role="status">{reply}</small>}
    {unavailable && <small role="status">{say(lang,'Storage off. Check your description on the form.','Sin almacenamiento. Comprueba la descripción en el formulario.','Сохранение отключено. Проверьте описание в заявке.')}</small>}
    {!inRoom && q.photo && <small>{q.photo}</small>}
  </div>;
}

// For the fixture picker the prompt belongs inside the dialog, so voice controls
// remain reachable even while the room behind it is inert.
export function ItemPrompt({ lang }: { lang: string }) {
  const hidden = useGuideHidden();
  if (hidden) return null;
  const english = 'Which problem sounds closest? You can also describe it in your own words.';
  const tip = say(lang, english, '¿Qué ocurre? También puedes describirlo con tus palabras.', 'Что случилось? Можно описать проблему своими словами.');
  return <div className="nf-item-help">
    <Mascot/><span>{tip}</span>
    <Listen lang={lang} text={tip} english={english} step={english}/>
  </div>;
}
