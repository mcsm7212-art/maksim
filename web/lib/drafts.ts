/** Unsent texts kept in this browser: chat messages, quotes and profile forms (keys nf_msg_*, nf_quote_*, nf_draft_*). */
export const DRAFT_KEY = /^nf_(draft|msg|quote)_/;

/** Forgets every unsent text kept in this browser (on sign-out, or when another account signs in here). */
export function forgetDrafts() {
  try { for (const k of Object.keys(localStorage)) if (DRAFT_KEY.test(k)) localStorage.removeItem(k); } catch { /* storage off */ }
}
