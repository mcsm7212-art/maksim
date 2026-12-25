'use client';
import type { ComponentPropsWithoutRef } from 'react';

/** A submit button that asks "Are you sure?" first (only when `ask` is set). Everything else a button takes goes to the button
 *  itself (data-again="message": the button a person who had to sign in first is brought back to). */
export default function ConfirmButton({ ask, onClick, children, ...rest }: { ask?: string | null } & ComponentPropsWithoutRef<'button'>) {
  return <button {...rest} onClick={(e) => { if (ask && !window.confirm(ask)) e.preventDefault(); else onClick?.(e); }}>{children}</button>;
}
