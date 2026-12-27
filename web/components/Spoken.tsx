import { memo } from 'react';
import { textLang } from '@/lib/text-lang';

/** The words of a message or of a request, with their language for a screen reader. The site's own lines among them (the frame of a request, the quick
 *  answers) come in the reader's language and what the person wrote stays as written, so with two languages each line says its own.
 *  `line` draws a line in another way (a chat makes links in it). */
export default memo(function Spoken({ text, line = (x) => x }: { text: string; line?: (x: string) => React.ReactNode }) {
  const rows = text.split('\n'), langs = rows.map((x) => textLang(x));
  if (new Set(langs.filter(Boolean)).size < 2) return <span lang={textLang(text)}>{line(text)}</span>;
  return <>{rows.map((x, i) => <span key={i} lang={langs[i]}>{line(x)}{i < rows.length - 1 && '\n'}</span>)}</>;
});
