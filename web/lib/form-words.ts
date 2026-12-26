/** Words of a form, up to `max` signs (the limit of its field). A browser counts a line break as one sign while somebody types and sends it as
 *  two: cut at the limit as it came, a text with paragraphs lost its end without a word, half an account number or the last words of a
 *  warranty. */
export const formText = (v: unknown, max: number): string => String(v ?? '').replace(/\r\n?/g, '\n').trim().slice(0, max);
