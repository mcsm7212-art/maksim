import { perPiece, serviceById } from './catalog';

/** The number that stands for the pro's own price `v` of this job: a $129 job from a pro whose smallest job is $300 is $300.
 *  A price per hour or per piece stays as the pro set it (`perPiece`). `serviceId`: null for a job in the pro's own words.
 *  The one rule for every page and for the preview in the pro's form (it runs in the browser, so no server file here). */
export const atLeast = (pro: { minJob?: number | null }, v: number | null, serviceId: string | null): number | null => (v == null ? null : perPiece(serviceById(serviceId ?? '')) ? v : Math.max(v, pro.minJob ?? 0));
