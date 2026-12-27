import { worstDanger } from './danger';
import { isDry, jobDanger, worst, type Danger } from './job-danger';
import { typedAndAnswered } from './request-frame';

/** What a request tells of danger: the chosen job, the quick answers and the client's own words, each read for itself. So "Any
 *  sparks or heat? No" is no alarm, and "Burst pipe emergency" is one also when nothing was typed. */
export function requestDanger(job: string | null | undefined, notes: string | null | undefined): Danger | null {
  const { typed, answers } = typedAndAnswered(notes ?? ''), d = worst(jobDanger(job, answers), worstDanger(typed));
  return d === 'flood' && isDry(answers) ? null : d;
}
