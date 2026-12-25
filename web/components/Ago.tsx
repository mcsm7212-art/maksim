import { agoWords, momentText } from '@/lib/time';

/** When it was written, in words: "5 minutes ago", "yesterday", and after a week the date. The exact time is its title. */
export default function Ago({ at, lang }: { at: string; lang: string }) {
  return <time dateTime={at} title={momentText(at, lang)}>{agoWords(at, lang)}</time>;
}
