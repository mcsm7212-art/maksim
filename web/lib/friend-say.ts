/** What a friend button answers: the friends page (?say=…&who=…, in the row of that pro) and the pro's own page (?friend=…)
 *  show one plain line. */
export const FRIEND_SAY: Record<string, { ok: boolean; text: string }> = {
  sent: { ok: true, text: 'Request sent. You will get a notification when it is accepted.' },
  friends: { ok: true, text: 'You are friends now: you see each other’s posts for friends.' },
  declined: { ok: true, text: 'Request declined. The sender is not told.' },
  removed: { ok: true, text: 'Removed from your friends. The other person is not told.' },
  taken: { ok: true, text: 'Request taken back.' },
  added: { ok: true, text: 'Added to Pros I need.' },
  checked: { ok: false, text: 'Friend requests open once your profile is checked.' },
  unchecked: { ok: false, text: 'NovaFides has not checked this profile yet. You can add this pro after the check.' },
  blocked: { ok: false, text: 'You blocked this person. To add them, unblock them first.' },
  closed: { ok: false, text: 'This pro does not take friend requests right now.' },
  limit: { ok: false, text: 'That is 20 friend requests today, the most for one day. You can go on tomorrow.' },
  error: { ok: false, text: 'Could not save. Try again.' },
};
