// A pro's own jobs by the rules the database keeps (pro_custom_services): a name of 3 to 80 letters, each name once, and a job of
// $1,000 or more, or one that needs a permit, only with a CSLB license. The form says it under the job, the server before anything
// saved is replaced, so a job never goes away without a word. No server code here.
import { SERVICES } from '@/lib/catalog';

type Job = { name: string; price?: number | string | null };
const key = (name: string) => name.trim().toLowerCase();
const PERMIT = new Set(SERVICES.filter((s) => s.permit).map((s) => key(s.name)));
/** The name of a catalog job that needs a permit (public.permit_name): it needs a license at any price. */
const permitJob = (name: string) => PERMIT.has(key(name));
export const ownNeedsLicense = (x: Job) => Number(x.price ?? 0) >= 1000 || permitJob(x.name);
/** A row nobody wrote in: a place for the next job, not a job. */
export const emptyJob = (x: Job) => !x.name.trim() && !(Number(x.price ?? 0) > 0);

export const OWN_NAME = 'Write a job name of at least 3 letters, e.g. “TV mounting”.';
export const OWN_TWICE = 'Another job in your list has this name. Add a word to one of them, so that clients can tell them apart, or remove it.';
/** Why job i of the list cannot be saved as it is; null: it can. */
export function ownProblem(list: Job[], i: number): string | null {
  if (emptyJob(list[i])) return null;
  if ([...list[i].name.trim()].length < 3) return OWN_NAME;
  return list.findIndex((x) => key(x.name) === key(list[i].name)) < i ? OWN_TWICE : null;
}
/** Why the job needs a license, and what to do. `noNumber`: a handyman has no field for a license number. */
export const ownLicense = (name: string, noNumber?: boolean) => (permitJob(name)
  ? noNumber ? 'A job with a permit needs a CSLB license. Remove it.' : 'A job with a permit needs a CSLB license. Add your license number above or remove the job.'
  : noNumber ? '$1,000 or more needs a CSLB license. Lower the price.' : '$1,000 or more needs a CSLB license. Add your license number above or lower the price.');
