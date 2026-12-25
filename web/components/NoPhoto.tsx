'use client';
/* eslint-disable @next/next/no-img-element */
import { useT } from './I18n';

/** The silhouette while a pro has no photo. Figure stands on pages of the server and of the browser: here the words for a
 *  screen reader are in the language of the page, and no page has to bring them. */
export default function NoPhoto({ name, alt, big }: { name: string; alt?: string; big?: boolean }) {
  const t = useT();
  return <img src="/silhouette.webp" alt={alt ?? `${name}: ${t('photo coming soon')}`} loading={big ? 'eager' : 'lazy'} fetchPriority={big ? 'high' : undefined} />;
}
