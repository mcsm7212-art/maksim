/** NovaFides stopped a pro's page: their quotes for new jobs do not go out, and the open ones cannot be accepted (send_quote and accept_quote in
 *  the database). The words for the two; where they are shown a link stands beside them: to the pro's own profile, to the search for another pro. */
export const PAGE_STOPPED = 'NovaFides stopped your page, so new quotes do not go out. Your profile says why and how to ask for another check.';
export const PRO_STOPPED = 'This pro takes no jobs on NovaFides now, so the quote cannot be accepted.';
/** Why a quote for a job nobody has booked yet is not open any more (quotes.closed_why, 0109), for the client who presses “Accept” on a page from before
 *  that. A link to other pros stands beside each of them. */
export const QUOTE_CLOSED: Record<string, string> = {
  stopped: PRO_STOPPED, company: 'NovaFides stopped the page of this company, so the quote cannot be accepted.',
  left: 'This pro takes no jobs for the company of this quote any more, so the quote cannot be accepted. You can write to the office, or pick another pro.',
  joined: 'This pro takes jobs for a company now, so this quote cannot be accepted. Ask them for a new one, or pick another pro.',
};
