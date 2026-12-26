'use client';
import { useLayoutEffect, useRef, useState } from 'react';
import { LOST, LOST_PRESS, WENT_FIRST } from '@/lib/lost';
import { SIGNED_OUT } from '@/lib/signed-out';
import { useT } from './I18n';

/** What went wrong with a form. Signed out by now: the sign-in opens in a new tab, and what was typed stays here.
 *  No answer came: the next presses tell the server so (`nf_again`, lib/lost pressedAgain), and it looks whether the first one has done its
 *  work; also when one of them was refused meanwhile. In a form that is only a button nothing "you typed is still here". */
export default function FormError({ error, className = 'err xs' }: { error?: string; className?: string }) {
  const t = useT(), box = useRef<HTMLSpanElement>(null), [bare, setBare] = useState(false), lost = useRef(false);
  useLayoutEffect(() => { if (error === LOST) setBare(!box.current?.closest('form')?.querySelector('textarea, select, input:not([type=hidden])')); }, [error]);
  lost.current = error === LOST || error === LOST_PRESS || (lost.current && Boolean(error) && error !== WENT_FIRST);
  if (!error) return null;
  return <span ref={box} className={className} role="alert">{t(error === LOST && bare ? LOST_PRESS : error)}{lost.current && <input type="hidden" name="nf_again" value="1" />}{error === SIGNED_OUT && <> <a className="tap" href="/login" target="_blank">{t('Sign in')} ↗</a></>}</span>;
}
