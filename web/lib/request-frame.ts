import { SERVICES } from './catalog';
import { svcName, type Lang, type T } from './i18n-base';
import { SVC_QUESTIONS } from './svc-questions';

/**
 * A request (an estimate, a call-back) is a chat message with a small frame around the client's words. The frame is stored
 * once, in English, and read by everyone in their own language (frameText): the client, the pro, the office, the team.
 * The client's own words stay as they were written.
 */
const HEAD = { estimate: 'Estimate request', call: 'Call-back request' };
const NOT_LISTED = 'a job that is not in the list';
const CHOSEN = /^👥 The client chose (\d+) pros to compare offers$/;
// "When: today, tomorrow, morning (8–12)": each part is a word of the call-back form.
const WHEN = ['any day', 'today', 'tomorrow', 'this week', 'on the weekend', 'morning (8–12)', 'afternoon (12–5)', 'evening (5–8)', 'any time'];
const LABELS = ['Area', 'Phone', 'When', 'Problem'];

/** An estimate request as it is stored. `svc`: the catalog job; `other`: the client said the job is not in the list. */
export function estimateBody(r: { svc?: { name: string } | null; other?: boolean; area: string; words: string; chosen?: number }): string {
  return [`📋 ${HEAD.estimate}${r.svc ? `: ${r.svc.name}` : r.other ? `: ${NOT_LISTED}` : ''}`, r.area ? `Area: ${r.area}` : '', r.words,
    (r.chosen ?? 1) > 1 ? `👥 The client chose ${r.chosen} pros to compare offers` : ''].filter(Boolean).join('\n');
}
/** A call-back request as it is stored. `when` and `part` are words of WHEN. */
export function callBody(r: { phone: string; when: string[]; part: string; problem: string }): string {
  return [`📞 ${HEAD.call}`, `Phone: ${r.phone}`, `When: ${[r.when.length ? r.when.join(', ') : 'any day', r.part].join(', ')}`, r.problem ? `Problem: ${r.problem}` : ''].filter(Boolean).join('\n');
}
/** Is this message a request with a frame? */
export const isFrame = (body: string) => body.startsWith(`📋 ${HEAD.estimate}`) || body.startsWith(`📞 ${HEAD.call}`);

// The answers to the quick questions of /book are buttons, stored in English under the client's words: "Where is the faucet? Kitchen".
const ANSWERS = new Map<string, readonly [string, string]>(Object.values(SVC_QUESTIONS).flatMap((qs) => qs.flatMap(([q, opts]) => opts.map((o) => [`${q} ${o}`, [q, o]] as const))));
const answer = (l: string, tr: T) => { const a = ANSWERS.get(l); return a ? `${tr(a[0])} ${tr(a[1])}` : l; };

/** The same words apart, as the form of a request holds them ("Pick another time" fills it in again): what the client typed, and the quick
 *  answers under it. Without the line of the phone, which has a field of its own. */
export function ownWords(notes: string): { words: string; qa: string } {
  if (isFrame(notes)) return { words: '', qa: '' };
  const lines = notes.split('\n').filter((l) => !l.startsWith('📞')); let n = lines.length;
  while (n > 0 && ANSWERS.has(lines[n - 1])) n--;
  return { words: lines.slice(0, n).join('\n').trim(), qa: lines.slice(n).join('\n') };
}

/** The lines of a request apart: the quick answers ("question answer"), and all that was typed (with the frame, when it has one). */
export function typedAndAnswered(notes: string): { typed: string; answers: string[] } {
  const lines = notes.split('\n');
  return { typed: lines.filter((l) => !ANSWERS.has(l)).join('\n'), answers: lines.filter((l) => ANSWERS.has(l)) };
}

/** What the client wrote with a visit (bookings.notes): their words as written, the quick answers in the reader's language. */
export const notesText = (notes: string, tr: T, lang: Lang): string => (isFrame(notes) ? frameText(notes, tr, lang) : notes.split('\n').map((l) => answer(l, tr)).join('\n'));

/** A message as it is read: the frame of a request in the reader's language, everything else as written. */
export function frameText(body: string, tr: T, lang: Lang): string {
  if (!isFrame(body)) return body;
  const [head, ...rest] = body.split('\n');
  const call = head.startsWith('📞'); const job = head.slice(head.indexOf(': ') + 2);
  const first = call ? `📞 ${tr(HEAD.call)}` : `📋 ${tr(HEAD.estimate)}${!head.includes(': ') ? '' : `: ${job === NOT_LISTED ? tr(NOT_LISTED) : svcName(SERVICES.find((s) => s.name === job), lang) || job}`}`;
  // only the frame's own lines: the first ones, up to the client's words, and the last line of a request sent to several pros
  let open = true;
  return [first, ...rest.map((l, i) => {
    const many = i === rest.length - 1 ? l.match(CHOSEN) : null;
    if (many) return `👥 ${tr('The client chose {n} pros to compare offers', { n: many[1] })}`;
    const label = open ? LABELS.find((x) => l.startsWith(`${x}: `)) : undefined;
    if (!label) { open = false; return answer(l, tr); }
    const v = l.slice(label.length + 2);
    if (label === 'Problem') open = false;
    return `${tr(label)}: ${label === 'When' ? v.split(', ').map((w) => (WHEN.includes(w) ? tr(w) : w)).join(', ') : v}`;
  })].join('\n');
}
