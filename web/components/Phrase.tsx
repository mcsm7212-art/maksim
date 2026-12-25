import { Fragment, type ReactNode } from 'react';

/** A sentence with a link or a button inside, kept whole for the translators (never built from pieces: the words around a
 *  link change with the language). `text` is the translated sentence, its {places} are filled with the elements of `parts`. */
export default function Phrase({ text, parts }: { text: string; parts: Record<string, ReactNode> }) {
  return <>{text.split(/(\{\w+\})/).map((x, i) => { const k = x.slice(1, -1); return <Fragment key={i}>{x[0] === '{' && k in parts ? parts[k] : x}</Fragment>; })}</>;
}
