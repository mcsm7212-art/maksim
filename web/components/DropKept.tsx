'use client';
import { useEffect } from 'react';
import { dropKept } from '@/lib/today-offline';

/** On the page of a visit or a job with a colleague that is off: it leaves the visits kept on this phone for a day with no
 *  signal, with its address (lib/today-offline.ts). Nothing is shown. */
export default function DropKept({ id }: { id: string }) {
  useEffect(() => dropKept(id), [id]);
  return null;
}
