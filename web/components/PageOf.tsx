'use client';
import { useEffect, useState } from 'react';
import { formFor, onCameIn } from '@/lib/drafts';

/** The hidden field `as` of a request form: for whose account it was opened (lib/signed-out otherNow). A guest's form is of the
 *  account that confirms a code on it; a form opened for one account stays its own, also when the page around it is drawn again
 *  for another one: the words in it are still those of before. */
export default function PageOf({ uid = '' }: { uid?: string }) {
  const [as, setAs] = useState(uid);
  useEffect(() => { formFor(uid); return () => formFor(null); }, [uid]); // (before the form around it reads its drafts)
  useEffect(() => onCameIn((x) => setAs((a) => a || x)), []);
  return as ? <input type="hidden" name="as" value={as} /> : null;
}
