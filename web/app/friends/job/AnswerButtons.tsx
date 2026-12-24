'use client';
import { useRef } from 'react';
import { useT } from '@/components/I18n';

/** "Yes, I'll come" and "Can't make it". The answer is the button that was pressed, and it goes twice: as the button itself
 *  and in a field beside it, because Safari before 15.4 does not say which button sent the form. Without either of the two
 *  the server asks again (answerInvite): a "Yes" is never guessed. */
export default function AnswerButtons() {
  const t = useT(); const said = useRef<HTMLInputElement>(null);
  const say = (v: string) => () => { if (said.current) said.current.value = v; };
  return (
    <div className="chips">
      <input ref={said} type="hidden" name="pressed" defaultValue="" />
      <button className="btn" name="yes" value="1" onClick={say('1')}>✓ {t('Yes, I’ll come')}</button>
      <button className="btn ghost" name="yes" value="0" onClick={say('0')}>{t('Can’t make it')}</button>
    </div>
  );
}
