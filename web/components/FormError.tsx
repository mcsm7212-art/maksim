'use client';
import { SIGNED_OUT } from '@/lib/signed-out';
import { useT } from './I18n';

/** What went wrong with a form. Signed out by now: the sign-in opens in a new tab, and what was typed stays here. */
export default function FormError({ error, className = 'err xs' }: { error?: string; className?: string }) {
  const t = useT(); if (!error) return null;
  return <span className={className} role="alert">{t(error)}{error === SIGNED_OUT && <> <a className="tap" href="/login" target="_blank">{t('Sign in')} ↗</a></>}</span>;
}
