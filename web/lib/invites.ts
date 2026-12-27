/** What invite_status() says about a team invite link, for the person who opened it. */
export type InviteStatus = {
  state: 'missing' | 'expired' | 'used' | 'declined' | 'member' | 'waiting' | 'other_email' | 'other_office' | 'unchecked' | 'valid';
  company?: string;
  role?: 'technician' | 'manager';
  my_role?: 'owner' | 'manager' | 'technician' | null;
  other_company?: string | null;
  /** that company's id: the page sends it back with "Join", so that no other team is left than the one it named (accept_invite, 0111) */
  other_id?: string | null;
  expires?: string;
  /** somebody used it already (0112): said to its own office too, whose state is 'member' */
  used?: boolean;
  has_pro?: boolean;
};

/** Why a link cannot be used, said plainly ({company} is filled in). */
export const INVITE_PROBLEM: Record<string, string> = {
  missing: 'This invite link does not exist. Check that the whole link was copied, or ask the office for a new one.',
  expired: 'This invite link has expired: links work for 14 days. Ask {company} for a new one.',
  used: 'This invite link was already used: each link works once. Ask {company} for a new one.',
  // a manager invite: before signing in, and for anybody but the person whom the owner declined
  used_manager: 'This invite was already used, or the owner of {company} declined it. Ask the owner for a new one.',
  declined: 'The owner of {company} declined this manager invite. If you think it is a mistake, ask the owner for a new one.',
  other_email: 'This manager invite was made for another email address. Sign in with the email the owner of {company} invited, or ask the owner for a new invite.',
  member: 'You are already on the {company} team.',
  other_office: 'You are the owner or a manager of another company on NovaFides. One account works in one company office, so this link cannot be used with this account.',
  waiting: 'You already accepted this invite. The owner of {company} has to approve it.',
  manager: 'This is an office manager invite: you do not need a pro profile. Open the invite link and accept it.',
  unchecked: 'Technicians join {company} after NovaFides checks its CSLB license: in California a company with workers needs one, even for small jobs. Open this link again later, or ask the office.',
};

/** For the office: technician links only once the company's license is checked (the database refuses them before). */
export const TEAM_WAITS = 'You can invite technicians after NovaFides checks your CSLB license: in California a company with workers needs one, even for small jobs.';

/** A technician invite that can still be used by this person. */
export const isTeamInvite = (s: InviteStatus | null | undefined) => s?.state === 'valid' && s.role === 'technician';
