/** Why the chat with a neighbor did not open. Without a script the page is another one after "Message", and that neighbor's row may be gone
 *  from it: then the reason stands at its head (?ok=gone). */
export const NO_CHAT: Record<string, string> = {
  busy: 'You opened too many new chats in the last 24 hours. You can open new ones later. The chats you already have stay open.',
  gone: 'This neighbor is no longer available for chat.',
  error: 'The chat did not open. Please try again.',
};
