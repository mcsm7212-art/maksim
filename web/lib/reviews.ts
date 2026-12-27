/** The five skills a client may rate (all optional since Part 6; the overall stars are the one choice needed). */
export const SKILL_KEYS = ['punctuality', 'workmanship', 'cleanliness', 'communication', 'pricing'] as const;
export type SkillKey = (typeof SKILL_KEYS)[number];
type Scored = { overall?: number | null } & Partial<Record<SkillKey, number | null>>;

/** A review's stars: the overall rating, or for an older review the average of the skills it rated (as review_score). */
export function reviewStars(r: Scored): number {
  if (r.overall != null) return Number(r.overall);
  const v = SKILL_KEYS.map((k) => r[k]).filter((x): x is number => x != null).map(Number);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
}
/** "4" or "4.2": a whole number stays whole. */
export const starText = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
/** Everyone can read it: the day it goes public has come and no moderator hid it. */
export const reviewIsPublic = (r: { publish_at?: string | null; hidden?: boolean | null }) => Boolean(r.publish_at && new Date(r.publish_at).getTime() <= Date.now() && !r.hidden);
/** The rated skills of a review, in order, for a short line under it ("Punctuality 5, Cleanliness 4"). */
export const ratedSkills = (r: Partial<Record<SkillKey, number | null>>) => SKILL_KEYS.filter((k) => r[k] != null).map((k) => [k, Number(r[k])] as const);
export const SKILL_NAMES: Record<SkillKey, string> = { punctuality: 'Punctuality', workmanship: 'Workmanship', cleanliness: 'Cleanliness', communication: 'Communication', pricing: 'Pricing transparency' };
/** Why a moderator hid a review (reviews.hidden_reason), after "A moderator hid this review: …": for its author and for the pro. */
export const HIDDEN_WHY: Record<string, string> = { not_a_customer: 'it is not about a real job with this pro', extortion: 'it was used to demand free work or money', abuse: 'it has insults or threats',
  personal_data: 'it has personal data', competitor: 'it comes from a competitor', other: 'it breaks the rules for reviews' };
