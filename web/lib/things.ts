// The nine kinds of records people write where others read them, named as in the database (public.thing, 0101), and what
// the pages say about each: report it, remove it, "it was removed". Texts are keys of the dictionary.
export const THINGS = ['post', 'comment', 'question', 'answer', 'lounge', 'reply', 'project', 'ask', 'rec'] as const;
export type Thing = (typeof THINGS)[number];
export const isThing = (x: string): x is Thing => (THINGS as readonly string[]).includes(x);
export const THING_TABLE: Record<Thing, string> = { post: 'posts', comment: 'post_comments', question: 'questions', answer: 'answers', lounge: 'lounge_posts', reply: 'lounge_replies', project: 'client_projects', ask: 'neighbor_asks', rec: 'neighbor_recs' };
/** Kinds that may be gone without a press of their writer: the pro deletes a comment under their post, and what a record stands under (a post, a
 *  question, the page of a pro) takes it along. */
export const goesWith = (what: string) => ['comment', 'answer', 'reply', 'project', 'rec'].includes(what);

type Say = { /** the link beside the record */ link: string; /** the heading for the owner of the site */ remove: string; own: string; name: string; /** where such records live */ home: string; homeName: string };
export const THING_SAY: Record<Thing, Say> = {
  post: { link: 'Report this post', remove: 'Remove this post', own: 'This is your own post. You can delete it yourself.', name: 'A pro’s post', home: '/feed', homeName: 'Work & tips' },
  comment: { link: 'Report this comment', remove: 'Remove this comment', own: 'This is your own comment. You can delete it yourself.', name: 'A comment', home: '/feed', homeName: 'Work & tips' },
  question: { link: 'Report this question', remove: 'Remove this question', own: 'This is your own question. You can delete it yourself.', name: 'A question', home: '/questions', homeName: 'Questions' },
  answer: { link: 'Report this answer', remove: 'Remove this answer', own: 'This is your own answer. You can delete it yourself.', name: 'An answer', home: '/questions', homeName: 'Questions' },
  lounge: { link: 'Report this Lounge post', remove: 'Remove this Lounge post', own: 'This is your own post. You can delete it yourself.', name: 'A Lounge post', home: '/lounge', homeName: 'Pro Lounge' },
  reply: { link: 'Report this reply', remove: 'Remove this reply', own: 'This is your own reply. You can delete it yourself.', name: 'A Lounge reply', home: '/lounge', homeName: 'Pro Lounge' },
  project: { link: 'Report this project', remove: 'Remove this project', own: 'This is your own project. You can delete it yourself.', name: 'A client’s project', home: '/feed', homeName: 'Work & tips' },
  // what neighbors of one city write to each other: "Who would you recommend?" and the answers to it
  ask: { link: 'Report this question', remove: 'Remove this question', own: 'This is your own question. You can delete it yourself.', name: 'A question to neighbors', home: '/neighbors', homeName: 'Neighbors' },
  rec: { link: 'Report this recommendation', remove: 'Remove this recommendation', own: 'This is your own recommendation. You can take it back yourself.', name: 'A neighbor’s recommendation', home: '/neighbors', homeName: 'Neighbors' },
};
/** The same, once it is known who reads the post (ThingView.friends): one for friends, and the comments under it, live in
 *  "My pro friends", not in Work & tips. */
export const thingSay = (what: Thing, friends?: boolean): Say => {
  const s = THING_SAY[what];
  if (friends && (what === 'post' || what === 'comment')) return { ...s, home: '/friends', homeName: 'My pro friends', name: what === 'post' ? 'A post for friends' : s.name };
  return what === 'post' && friends === false ? { ...s, name: 'A post in Work & tips' } : s;
};

/** Why a record is reported and why it is removed: the same six reasons on both sides (user_reports.kind, removed_things.reason). */
export const REASONS = ['rude', 'spam', 'scam', 'unsafe', 'private', 'other'] as const;
export type Reason = (typeof REASONS)[number];
export const isReason = (x: string): x is Reason => (REASONS as readonly string[]).includes(x);
export const REASON_SAY: Record<Reason, string> = {
  rude: 'Rude words, threats or hate', spam: 'Advertising or spam', scam: 'A scam or a trick for money', unsafe: 'Dangerous advice',
  private: 'A phone, an address or someone’s private life', other: 'Something else',
};
export const reasonSay = (x: string): string => (isReason(x) ? REASON_SAY[x] : x);

/** A new comment, answer, request… is refused because one of the two blocked the other (database: refuse_blocked, 0094).
 *  The blocked side is not told about the block, only that it does not work now. Null: refused for another reason. */
export const blockedSay = (msg: string | null | undefined): string | null => {
  const m = msg ?? '';
  return m.includes('blocked: you blocked this person') ? 'You blocked this person. Unblock them first: My account → Who can contact me.'
    : m.includes('blocked: not available') ? 'This person does not take comments, answers or requests from you right now.' : null;
};

const DONE: Record<string, string> = { Removed: 'Removed: {a}', 'Put back': 'Put back: {a}', 'Looked again, stays removed': 'Looked again, stays removed: {a}' };
/** The journal of the owner's page: "Removed: comment", "Put back: Lounge post" (written by the database), and the note that
 *  starts with the reason's short name. In the reader's words; null: another kind of entry. */
export function journalSay(action: string, note: string, tr: (s: string, v?: Record<string, string | number>) => string): { action: string; note: string } | null {
  const m = action.match(/^(Removed|Put back|Looked again, stays removed): (.+)$/); if (!m) return null;
  const k = ({ 'Lounge post': 'lounge', 'Lounge reply': 'reply', 'question to neighbors': 'ask', recommendation: 'rec' } as Record<string, string>)[m[2]] ?? m[2]; if (!isThing(k)) return null;
  const name = tr(THING_SAY[k].name); const why = note.match(/^([a-z]+)(?:: ([\s\S]*))?$/);
  return { action: tr(DONE[m[1]], { a: name[0].toLowerCase() + name.slice(1) }), note: why && isReason(why[1]) ? [tr(REASON_SAY[why[1]]), why[2]].filter(Boolean).join(': ') : note };
}
