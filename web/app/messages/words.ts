import type { Lang, T } from '@/lib/i18n-base';
import { frameText, isFrame } from '@/lib/request-frame';

/** A message as it is read. The site's own words in it come in the reader's language: the frame of a request, "Passed on by …"
 *  (a job a colleague passed on) and "Take a look at this pro: …" (a page sent to a friend). What a person wrote stays as written. */
export function messageText(body: string, tr: T, lang: Lang): string {
  const passed = body.match(/^Passed on by ([^\n]+?)(?:: ([\s\S]+)|\.)$/);
  if (passed) return `${tr('Passed on by {name}', { name: passed[1] })}${passed[2] ? `: ${passed[2]}` : ''}`;
  const look = body.match(/^👍 Take a look at this pro: ([^\n]+)([\s\S]*)$/);
  if (look) return `👍 ${tr('Take a look at this pro: {name}', { name: look[1] })}${look[2]}`;
  return frameText(body, tr, lang);
}

/** The phone of a call-back request, for one tap: "(650) 555-0177". */
export function callPhone(body: string): { tel: string; text: string } | null {
  const raw = isFrame(body) ? body.match(/^📞[^\n]*\nPhone: ([^\n]+)/)?.[1].trim() : ''; const tel = (raw ?? '').replace(/[^\d+]/g, '');
  if (!raw || !/^\+?\d{7,15}$/.test(tel)) return null;
  const ten = tel.replace(/^\+?1(?=\d{10}$)/, '');
  return { tel, text: /^\d{10}$/.test(ten) ? `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}` : raw };
}

/** A technician of a company does not pass its client on: whoever comes to its visit, the office decides (offer_handoff, 0109). */
export const OFFICE_JOB = 'This visit came from your office. If you can’t make it, tell the office on the order.';
