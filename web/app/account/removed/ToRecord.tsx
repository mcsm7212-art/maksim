'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/** A note leads to one record (#r-…), and the server does not see this end of an address: a record that is not among the ones shown is
 *  asked for by its number (?r=…). */
export default function ToRecord() {
  const router = useRouter();
  useEffect(() => {
    const id = /^#r-([0-9a-f-]{36})$/.exec(location.hash)?.[1]; const q = new URLSearchParams(location.search);
    if (id && !document.getElementById(`r-${id}`) && q.get('r') !== id) { q.set('r', id); router.replace(`/account/removed?${q}#r-${id}`); }
  }, [router]);
  return null;
}
