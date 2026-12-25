'use client';
import { useEffect } from 'react';

/** After a form the answer stands at the top of the page, but the browser stays where the button was: the heading would be
 *  hidden under the menu. */
export default function ToTop() {
  useEffect(() => { window.scrollTo(0, 0); }, []);
  return null;
}
