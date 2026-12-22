'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { useT } from './I18n';

/** The last item removed from a list, kept for 8 seconds so "Undo" can put it back in its place. */
export function useUndo<T>(ms = 8000) {
  const [gone, setGone] = useState<{ item: T; at: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const keep = (item: T, at: number) => { clearTimeout(timer.current); setGone({ item, at }); timer.current = setTimeout(() => setGone(null), ms); };
  const take = () => { clearTimeout(timer.current); const g = gone; setGone(null); return g; };
  const clear = () => { clearTimeout(timer.current); setGone(null); };
  return { gone, keep, take, clear };
}

/**
 * "Line removed. ↶ Undo": a screen reader says it too. The ✕ that was pressed is gone with its line, so the keyboard
 * moves to "Undo" (which also reads what was removed) instead of falling back to the top of the page.
 */
export function UndoBar({ text, onUndo }: { text: string; onUndo: () => void }) {
  const t = useT(); const id = useId(); const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => { btn.current?.focus({ preventScroll: true }); }, [text]);
  return <div className="undo-bar" role="status"><span id={id}>{text}</span><button ref={btn} type="button" className="btn ghost sm" aria-describedby={id} onClick={onUndo}>↶ {t('Undo')}</button></div>;
}
