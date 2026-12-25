/** Why a job cannot be billed now, or null when it can: a bill opens once the work has started, and never for a cancelled order
 *  (the database keeps to it, 0109). The page of a new bill says it instead of the form, the save and the send answer with it. */
export const billWait = (status: string | null | undefined): string | null => (['in_progress', 'done'].includes(status ?? '') ? null
  : status === 'cancelled' ? 'This order is cancelled, so a bill cannot be written for it.' : 'A bill can be written and sent once the work has started.');
