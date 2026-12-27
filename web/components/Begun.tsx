'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { beganAt, begun } from '@/lib/drafts';

/** A new profile or company that somebody began and did not send: one line, and the way back to the form as it was opened (`href` and what its address said). Nobody but this browser
 *  knows of it (components/FormDraft), so the line comes when the page has come alive. */
export default function Begun({ id, href, say, go }: { id: string; href: string; say: string; go: string }) {
  const [to, setTo] = useState('');
  useEffect(() => { setTo(begun(id) ? href + beganAt(id) : ''); }, [id, href]);
  return to ? <div className="note" style={{ marginBottom: 14 }}>✎ {say} <Link href={to}>{go}&nbsp;→</Link></div> : null;
}
