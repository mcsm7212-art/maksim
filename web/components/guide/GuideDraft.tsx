'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLang } from '@/components/I18n';
import { clearGuide, guideSummary, readGuide } from '@/lib/guide-context';

const labels = {
  en: { heading: 'What you told the guide', include: 'Add to description', omit: 'Dismiss', long: 'Shorten the description first. Nothing was changed.' },
  es: { heading: 'Lo que le dijiste al asistente', include: 'Añadir a la descripción', omit: 'Descartar', long: 'Acorta la descripción primero. El texto sigue igual.' },
  ru: { heading: 'Что вы рассказали помощнику', include: 'Добавить в описание', omit: 'Пропустить', long: 'Сначала сократите описание. Текст сохранился без изменений.' },
};

/** A suggestion, never a submitted field. The original textarea remains the only source
 * of request text, including restored drafts, length checks and the client's own edits. */
export default function GuideDraft({ svc, houseKey, field, limit }: {
  svc: string; houseKey: string; field: 'text' | 'notes'; limit: number;
}) {
  const lang = useLang(), copy = labels[lang];
  const anchor = useRef<HTMLDivElement>(null);
  const [suggestion, setSuggestion] = useState<ReturnType<typeof readGuide>>(null);
  const [tooLong, setTooLong] = useState(false);
  const current = useCallback(() => {
    const form = anchor.current?.closest('form');
    if (!form || process.env.NEXT_PUBLIC_NF_GUIDE === '0') return null;
    // A booking can be changed to another job in place (also by a restored draft).
    if (field === 'notes' && form.querySelector<HTMLSelectElement>('select[name="svc"]')?.value !== svc) return null;
    const item = readGuide();
    return item?.key === houseKey && item.svc === svc ? item : null;
  }, [svc, houseKey, field]);
  useEffect(() => {
    const form = anchor.current?.closest('form');
    const refresh = () => { setTooLong(false); setSuggestion(current()); };
    const check = (event: Event) => { if (event.target instanceof HTMLSelectElement && event.target.name === 'svc') refresh(); };
    const owner = (e: StorageEvent) => { if (!e.key || e.key === 'nf_owner') refresh(); };
    refresh();
    form?.addEventListener('change', check);
    window.addEventListener('pageshow', refresh);
    window.addEventListener('storage', owner);
    return () => {
      form?.removeEventListener('change', check);
      window.removeEventListener('pageshow', refresh);
      window.removeEventListener('storage', owner);
    };
  }, [current]);
  const summary = suggestion && suggestion.svc === svc && suggestion.key === houseKey ? guideSummary(suggestion, lang) : '';
  const choose = (include: boolean) => {
    // Re-check on click. A newer answer, sign-out or expiry may have happened while away.
    const item = current();
    if (!item || item.at !== suggestion?.at || item.answer !== suggestion.answer) {
      setSuggestion(item); setTooLong(false); return;
    }
    const box = anchor.current?.closest('form')?.querySelector<HTMLTextAreaElement>(`textarea[name="${field}"]`);
    if (!box || box.matches(':disabled') || box.readOnly) return;
    if (include && !box.value.includes(summary)) {
      const suffix = (box.value && !box.value.endsWith('\n') ? '\n' : '') + summary;
      if (box.value.length + suffix.length > limit) { setTooLong(true); box.focus(); return; }
      box.setRangeText(suffix, box.value.length, box.value.length, 'end');
      box.dispatchEvent(new Event('input', { bubbles: true }));
    }
    clearGuide(); setSuggestion(null); setTooLong(false);
    box.focus();
  };
  return (
    <div ref={anchor} hidden={!summary}>
      {summary && <div className="note sm" style={{ margin: 0 }} role="group" aria-label={copy.heading}>
        <b>{copy.heading}</b>
        <p style={{ whiteSpace: 'pre-line', margin: '5px 0 10px' }}>{summary}</p>
        <div className="chips">
          <button type="button" className="btn sm wrapbtn" onClick={() => choose(true)}>{copy.include}</button>
          <button type="button" className="btn sm ghost" onClick={() => choose(false)}>{copy.omit}</button>
        </div>
        {tooLong && <p role="alert" className="err">{copy.long}</p>}
      </div>}
    </div>
  );
}
