/**
 * What a guest pressed before signing in. Nothing is done for them behind their back: after the sign-in they are back on the
 * same page, the page finds the same button (data-again="save") and says to press it once more (components/PressAgain.tsx).
 */
export const AGAIN: Record<string, string> = {
  save: 'You are signed in. Press “Save” once more.',
  alert: 'You are signed in. Press “Tell me when a new pro joins here” once more.',
  message: 'You are signed in. Press “Message” once more to open the chat.',
  office: 'You are signed in. Press “Chat with the office” once more.',
  like: 'You are signed in. Press “Like” once more.',
  comment: 'You are signed in. Send your comment once more.',
  friend: 'You are signed in. Press “Add as a friend” once more.',
  helpful: 'You are signed in. Press “Helpful” once more.',
  hide: 'You are signed in. Press “Hide” once more.',
};
/** The sign-in page that brings the person back to `path` and reminds them of what they pressed. */
export function signInAgain(path: string, what: keyof typeof AGAIN & string): string {
  const [page, hash = ''] = path.split('#');
  return `/login?next=${encodeURIComponent(`${page}${page.includes('?') ? '&' : '?'}again=${what}${hash ? `#${hash}` : ''}`)}`;
}
