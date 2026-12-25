import { serviceById } from './catalog';
import { svcName, type Lang } from './i18n-base';

type Titled = { title: string | null } | { title: string | null }[] | null | undefined;
const titleOf = (x: Titled) => (Array.isArray(x) ? x[0]?.title : x?.title)?.trim() || '';

/** What jobName reads of a visit (a select of `bookings`). */
export const JOB_NAME_COLS = 'service_id, own_job, quote:quotes!bookings_quote_fk(title), photo:pro_photos!bookings_ref_photo_id_fkey(title)';

/**
 * One name of a job everywhere (order, office board, calendar file, bills, reviews, history of jobs): the title of the
 * accepted quote, else the title of the work photo the client started from, else the job of the pro's own list (0105; all
 * three are the pro's words, in English), else the catalog job in the reader's language, else the page's own words (`none`).
 */
export const jobName = (b: { service_id?: string | null; own_job?: string | null; quote?: Titled; photo?: Titled }, lang: Lang, none: string): string =>
  titleOf(b.quote) || titleOf(b.photo) || b.own_job?.trim() || svcName(serviceById(b.service_id ?? ''), lang) || none;
