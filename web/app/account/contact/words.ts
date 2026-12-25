/** What comes to the person's email, on My account and on "Who can contact me" (database: note_emailable). A note about a post, a
 *  question, neighbors or a recommendation stays on the site; every other one goes by email too, while emails are on. */
export const emailSays = (on: boolean): string => (on
  ? 'Notifications also come to your email, in the language you chose on the site. Only news about posts, questions, neighbors and recommendations stays on the site.'
  : 'Notifications do not come to your email now, they wait for you on the site. Sign-in codes still come.');
