// Launch rule: a profile looks like a simple listing (photo, experience, skills, work photos, reviews).
// Levels and the 5-skill passport appear only once a pro has enough real NovaFides history.
export const JOBS_COUNTER_MIN = 100;
export const STATS_MIN_JOBS = 20;
export const STATS_MIN_REVIEWS = 10;
export const showStats = (p: { jobs: number; reviewCount: number }) => p.jobs >= STATS_MIN_JOBS && p.reviewCount >= STATS_MIN_REVIEWS;
// A star average from one or two reviews says little (one happy or one angry client sets it). It shows from three
// reviews; before that a card shows only how many reviews there are (owner's choice, 18 Dec 2026).
export const STARS_MIN = 3;
// Only reviews that count in the rating are counted here (a review with weight 0 is shown, but adds nothing to the average):
// one real review and two that do not count are not an average of three.
export const showStars = (p: { rating: number | null; reviewCount: number; counted?: number }) => p.rating != null && (p.counted ?? p.reviewCount) >= STARS_MIN;

export function levelOf(jobs: number, rating: number | null) {
  if (jobs >= 150 && (rating ?? 0) >= 4.8) return { n: 'Gold Specialist', rule: '150+ jobs on NovaFides, rating 4.8+' };
  if (jobs >= 60 && (rating ?? 0) >= 4.6) return { n: 'Silver Pro', rule: '60+ jobs, rating 4.6+' };
  return { n: 'Rising Pro', rule: 'The first level. Silver Pro: 60+ jobs, rating 4.6+' };
}
