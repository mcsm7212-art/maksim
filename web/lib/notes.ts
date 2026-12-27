// Notifications are stored in English by the database; this shows them in the reader's language.
import { SERVICES } from './catalog';
import { FORMS, nForm, svcName, type Forms, type Lang, type T } from './i18n-base';
import { hideSums } from './money';
import { dayWords, stampWords } from './time';
import { nameForms, nameInText } from './shown-name';

// A visit time as the database writes it (public.pacific_stamp: Pacific wall clock "YYYY-MM-DD HH:MM"), shown in the
// reader's language: "Sun, Dec 20, 2:00 PM", "dom, 20 de dic, 2:00 PM", "вс, 20 дек., 14:00".
const STAMP = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/;
const S = '(\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2})';
export function stampText(s: string, lang: Lang = 'en'): string {
  const m = s.match(STAMP); if (!m) return s;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
  return stampWords(d, lang, 'UTC');
}

// A length the database writes (visit_hours_words, 0104): "1 hour", "4 hours", "3 days".
const LEN = /^(\d+) (hour|day)s?$/;
const L = '(\\d+ (?:hour|day)s?)';

const PATTERNS: [RegExp, string][] = [
  // To the administrator, about the marks on the page of a pro (0112).
  [/^(.+) changed the name or the photo after the ID check\. Compare it again\.$/, '{a} changed the name or the photo after the ID check. Compare it again.'],
  [/^(.+) has another name now: (.+)\. The license was checked for the old name\. Compare the new one with the CSLB list\.$/, '{a} has another name now: {b}. The license was checked for the old name. Compare the new one with the CSLB list.'],
  [/^(.+) says now that they are insured\. Ask for the paper, then mark it on the page\.$/, '{a} says now that they are insured. Ask for the paper, then mark it on the page.'],
  // The last round of the big check (0109, 0111, 0112): a started job closed as not done, who answered a report, a block of the office, a word of the team.
  [new RegExp(`^(.+) closed your job for ${S}: the work was not done\\. If that is not so, say it on the order\\. You can also pick another time or another pro\\.$`), '{a} closed your job for {b}: the work was not done. If that is not so, say it on the order. You can also pick another time or another pro.'],
  [new RegExp(`^(.+) closed your job for ${S}: the work was not done\\. If that is not so, say it on the order\\. You can also write to the office for another time or technician\\.$`), '{a} closed your job for {b}: the work was not done. If that is not so, say it on the order. You can also write to the office for another time or technician.'],
  [new RegExp(`^(.+) closed your job for ${S}: the work was not done\\.$`), '{a} closed your job for {b}: the work was not done.'],
  [new RegExp(`^(.+) marked your job of ${S} done\\. Confirm it and leave a review: choose the stars and press “Post review”\\.$`), '{a} marked your job of {b} done. Confirm it and leave a review: choose the stars and press “Post review”.'],
  [/^(.+) marked your job done\. Confirm it and leave a review: choose the stars and press “Post review”\.$/, '{a} marked your job done. Confirm it and leave a review: choose the stars and press “Post review”.'],
  [/^Your job with (.+) now counts as complete: 5 days have passed since the NovaFides team answered the problem report\. You can rate the work\.$/, 'Your job with {a} now counts as complete: 5 days have passed since the NovaFides team answered the problem report. You can rate the work.'],
  [new RegExp(`^(.+) answered your problem report about the visit for ${S}\\.$`), '{a} answered your problem report about the visit for {b}.'],
  [/^(?!The NovaFides team|The other side)(.+) answered your problem report\.$/, '{a} answered your problem report.'],
  [/^(.+) answered the problem report of (.+)\.$/, '{a} answered the problem report of {b}.'],
  [/^(.+) took back your block of (.+): they can write to the office and to you again\.$/, '{a} took back your block of {b}: they can write to the office and to you again.'],
  [/^NovaFides writes to you: ([^]+)$/, 'NovaFides writes to you: {a}'],
  // The office hears of every bill its technician sends, cancels or marks paid; who left the team still hears of a review of their work (0109).
  [/^(.+) sent invoice (\S+) to (.+) \(\$([\d.,]+)\)\.$/, '{a} sent invoice {b} to {c} (${d}).'],
  [/^(.+) issued invoice (\S+) \(\$([\d.,]+)\)\. The client closed the account, so nothing went out: somebody has to send them the bill on paper or as a PDF\.$/, '{a} issued invoice {b} (${c}). The client closed the account, so nothing went out: somebody has to send them the bill on paper or as a PDF.'],
  [/^(.+) marked invoice (\S+) to (.+) \(\$([\d.,]+)\) as paid\.$/, '{a} marked invoice {b} to {c} (${d}) as paid.'],
  [/^(.+) cancelled invoice (\S+) to (.+) \(\$([\d.,]+)\)\.$/, '{a} cancelled invoice {b} to {c} (${d}).'],
  [/^(.+) left a review of your work\. You will see it on (\d{4}-\d{2}-\d{2})\.$/, '{a} left a review of your work. You will see it on {b}.'],
  // A technician on the way who cannot come after all, and one who is late for the time the client was told but not for the visit (0109).
  [/^(.+) is not on the way to you any more\. The office of (.+) will write to you about the visit\.$/, '{a} is not on the way to you any more. The office of {b} will write to you about the visit.'],
  [new RegExp(`^(.+) comes about (\\d+) min later than the client was told: around ${S}\\. The visit is at ${S}\\.$`), '{a} comes about {b} min later than the client was told: around {c}. The visit is at {d}.'],
  [new RegExp(`^(.+) is going to the visit for ${S} after all\\.$`), '{a} is going to the visit for {b} after all.'],
  [/^(.+) is doing the job after all\.$/, '{a} is doing the job after all.'],
  // The client was passed on to a colleague, and a visit with the first pro still stands (0109).
  [new RegExp(`^Your visit with (.+) on ${S} still stands\\. If you are not coming, cancel it on its page\\.$`), 'Your visit with {a} on {b} still stands. If you are not coming, cancel it on its page.'],
  [/^Your job with (.+) is still open\. If you are not doing it, cancel it on its page\.$/, 'Your job with {a} is still open. If you are not doing it, cancel it on its page.'],
  [/^(.+) will come after all: the office of (.+) kept them on your visit\.$/, '{a} will come after all: the office of {b} kept them on your visit.'],
  [/^NovaFides checked (.+): the office can give them visits now\.$/, 'NovaFides checked {a}: the office can give them visits now.'],
  // The clients of a pro who has no confirmed license any more: the visit stays open, they decide (0112).
  [new RegExp(`^(.+) cannot come on ${S} for now: the job needs a contractor license, and this pro has no confirmed one now\\. Ask them about it, or pick another pro\\.$`), '{a} cannot come on {b} for now: the job needs a contractor license, and this pro has no confirmed one now. Ask them about it, or pick another pro.'],
  [/^(.+) cannot do your job for now: it needs a contractor license, and this pro has no confirmed one now\. Ask them about it, or pick another pro\.$/, '{a} cannot do your job for now: it needs a contractor license, and this pro has no confirmed one now. Ask them about it, or pick another pro.'],
  // What stands behind the news about a license or a stopped page (TAIL below), or alone (0111, 0112).
  [/^Your own open visits that need this license: (\d+)\. They cannot start now, and their clients know\.$/, 'Your own open visits that need this license: {a}. They cannot start now, and their clients know.'],
  [/^Invites to colleagues closed: (\d+)\. Without an active contractor license nobody may work for you\.$/, 'Invites to colleagues closed: {a}. Without an active contractor license nobody may work for you.'],
  [/^Invites to colleagues closed: (\d+)\.$/, 'Invites to colleagues closed: {a}.'],
  // How long a visit takes (0104).
  [new RegExp(`^The job with (.+) takes ${L} by your quote, but your next visit starts at ${S}\\. Move one of the two visits\\.$`), 'The job with {a} takes {b} by your quote, but your next visit starts at {c}. Move one of the two visits.'],
  [new RegExp(`^The job with (.+) takes ${L} by the quote of (.+), but their next visit starts at ${S}\\. Move one of the two visits\\.$`), 'The job with {a} takes {b} by the quote of {c}, but their next visit starts at {d}. Move one of the two visits.'],
  [new RegExp(`^The job with (.+) takes ${L} by your quote, but your calendar is taken from ${S}\\. Check that both fit\\.$`), 'The job with {a} takes {b} by your quote, but your calendar is taken from {c}. Check that both fit.'],
  [new RegExp(`^The job with (.+) takes ${L} by the quote of (.+), but their calendar is taken from ${S}\\. Check that both fit\\.$`), 'The job with {a} takes {b} by the quote of {c}, but their calendar is taken from {d}. Check that both fit.'],
  [new RegExp(`^(.+): your visit on ${S} will take about ${L}\\.$`), '{a}: your visit on {b} will take about {c}.'],
  [new RegExp(`^(.+): the visit with (.+) on ${S} will take about ${L}\\. Your own calendar is taken from ${S}\\.$`), '{a}: the visit with {b} on {c} will take about {d}. Your own calendar is taken from {e}.'],
  [new RegExp(`^(.+): the visit with (.+) on ${S} will take about ${L}\\.$`), '{a}: the visit with {b} on {c} will take about {d}.'],
  // The big check (0102, 0103): who and when in every note; a stopped page and its visits, reports with their answer, photos of a
  // client's home, bills above the agreed price. They stand first: some of the older patterns below are broader.
  [/^New invoice (\S+) from (.+): \$([\d.,]+) — (.+)\. It is \$([\d.,]+) more than the agreed price\.$/, 'New invoice {a} from {b}: ${c} — {d}. It is ${e} more than the agreed price.'],
  [/^New invoice (\S+) from (.+): \$([\d.,]+) — (.+)\. With the other bills of this job it is \$([\d.,]+) more than the agreed price\.$/, 'New invoice {a} from {b}: ${c} — {d}. With the other bills of this job it is ${e} more than the agreed price.'],
  [/^New invoice (\S+) from (.+): \$([\d.,]+)\. It is \$([\d.,]+) more than the agreed price\.$/, 'New invoice {a} from {b}: ${c}. It is ${d} more than the agreed price.'],
  [/^New invoice (\S+) from (.+): \$([\d.,]+)\. With the other bills of this job it is \$([\d.,]+) more than the agreed price\.$/, 'New invoice {a} from {b}: ${c}. With the other bills of this job it is ${d} more than the agreed price.'],
  [new RegExp(`^(.+) confirmed your visit with (.+) for ${S}\\.$`), '{a} confirmed your visit with {b} for {c}.'],
  [/^(.+) confirmed your visit with (.+)\.$/, '{a} confirmed your visit with {b}.'],
  [new RegExp(`^(.+) confirmed the job is done: the visit for ${S}\\.$`), '{a} confirmed the job is done: the visit for {b}.'],
  [/^(.+) confirmed the job is done\.$/, '{a} confirmed the job is done.'],
  [/^(.+) reported a problem on your order\. You have 48 hours to answer there\.$/, '{a} reported a problem on your order. You have 48 hours to answer there.'],
  [/^(.+) reported a problem on your job\. You have 48 hours to answer on the order\.$/, '{a} reported a problem on your job. You have 48 hours to answer on the order.'],
  [/^(.+) reported a problem on your job with (.+)\. The NovaFides team will help\.$/, '{a} reported a problem on your job with {b}. The NovaFides team will help.'],
  [/^(.+) reported a problem on a job of your company\. You have 48 hours to answer on the order\.$/, '{a} reported a problem on a job of your company. You have 48 hours to answer on the order.'],
  [/^(.+) reported a problem on your company's job with (.+)\. The NovaFides team will help\.$/, "{a} reported a problem on your company's job with {b}. The NovaFides team will help."],
  [/^The NovaFides team answered your problem report about the job with (.+)\.$/, 'The NovaFides team answered your problem report about the job with {a}.'],
  [/^The NovaFides team answered the problem report on your job with (.+)\.$/, 'The NovaFides team answered the problem report on your job with {a}.'],
  [new RegExp(`^(.+) moved the visit from ${S} to ${S}\\. Please confirm the new time\\.$`), '{a} moved the visit from {b} to {c}. Please confirm the new time.'],
  [/^Your technician cannot come\. (.+) will choose another one and confirm the time with you\. You can also cancel the visit\.$/, 'Your technician cannot come. {a} will choose another one and confirm the time with you. You can also cancel the visit.'],
  [/^(.+) cannot take visits now: NovaFides stopped their page\. Choose another technician for (.+)\.$/, '{a} cannot take visits now: NovaFides stopped their page. Choose another technician for {b}.'],
  [/^(.+) cannot take your job: NovaFides stopped their page\. The request is closed\. You can pick another pro\.$/, '{a} cannot take your job: NovaFides stopped their page. The request is closed. You can pick another pro.'],
  [/^(.+) cannot take your job: NovaFides stopped their page\. Their quote is closed\. You can pick another pro\.$/, '{a} cannot take your job: NovaFides stopped their page. Their quote is closed. You can pick another pro.'],
  [new RegExp(`^(.+) cannot come on ${S}: NovaFides stopped their page\\. The visit is closed\\. You can pick another pro\\.$`), '{a} cannot come on {b}: NovaFides stopped their page. The visit is closed. You can pick another pro.'],
  [/^One of your jobs is closed: NovaFides stopped the page of (.+)\.$/, 'One of your jobs is closed: NovaFides stopped the page of {a}.'],
  [new RegExp(`^The visit for ${S} is closed: NovaFides stopped the page of (.+)\\.$`), 'The visit for {a} is closed: NovaFides stopped the page of {b}.'],
  [/^NovaFides stopped the page of your company: the CSLB license #(.+) is not active in the official list\. Your open visits are closed and their clients know\.$/, 'NovaFides stopped the page of your company: the CSLB license #{a} is not active in the official list. Your open visits are closed and their clients know.'],
  // (a technician's visits go back to the office, their own ones are closed: 0112)
  [/^NovaFides stopped your page: ([^]+)\. Your open visits went back to your office\.$/, 'NovaFides stopped your page: {a}. Your open visits went back to your office.'],
  [/^NovaFides stopped your page: ([^]+)\. Your open visits are closed or went back to your office, and their clients know\.$/, 'NovaFides stopped your page: {a}. Your open visits are closed or went back to your office, and their clients know.'],
  [/^Your profile was not approved: ([^]+)\. Your open visits went back to your office\.$/, 'Your profile was not approved: {a}. Your open visits went back to your office.'],
  [/^Your profile was not approved: ([^]+)\. Your open visits are closed or went back to your office, and their clients know\.$/, 'Your profile was not approved: {a}. Your open visits are closed or went back to your office, and their clients know.'],
  [/^NovaFides stopped your page: ([^]+)\. Your open visits are closed and their clients know\.$/, 'NovaFides stopped your page: {a}. Your open visits are closed and their clients know.'],
  [/^NovaFides stopped the page of your company: ([^]+)\. Your open visits are closed and their clients know\.$/, 'NovaFides stopped the page of your company: {a}. Your open visits are closed and their clients know.'],
  [/^Your profile was not approved: ([^]+)\. Your open visits are closed and their clients know\.$/, 'Your profile was not approved: {a}. Your open visits are closed and their clients know.'],
  [/^Your company was not approved: ([^]+)\. Your open visits are closed and their clients know\.$/, 'Your company was not approved: {a}. Your open visits are closed and their clients know.'],
  [/^NovaFides stopped the page of your company: the CSLB license #(.+) is not active in the official list\.$/, 'NovaFides stopped the page of your company: the CSLB license #{a} is not active in the official list.'],
  [/^NovaFides stopped your page: ([^]+)\.$/, 'NovaFides stopped your page: {a}.'],
  // (a page that was refused or stopped before, and asked for another check: 0112)
  [/^NovaFides looked again, and your page stays closed: ([^]+)\.$/, 'NovaFides looked again, and your page stays closed: {a}.'],
  [/^NovaFides looked again, and the page of your company stays closed: ([^]+)\.$/, 'NovaFides looked again, and the page of your company stays closed: {a}.'],
  [/^NovaFides stopped the page of your company: ([^]+)\.$/, 'NovaFides stopped the page of your company: {a}.'],
  [/^A warning from NovaFides: ([^]+)\.$/, 'A warning from NovaFides: {a}.'],
  [/^We checked your page again: it is open, and clients can ask you for visits\. We could not confirm your CSLB license number, so it was removed\. The license of (.+) still covers your jobs\.$/, 'We checked your page again: it is open, and clients can ask you for visits. We could not confirm your CSLB license number, so it was removed. The license of {a} still covers your jobs.'],
  [/^Your CSLB license #(\S+) is not active in the official list\. Jobs of \$1,000 or more and jobs with a permit are closed until you send an active number\.$/, 'Your CSLB license #{a} is not active in the official list. Jobs of $1,000 or more and jobs with a permit are closed until you send an active number.'],
  [/^Your CSLB license #(\S+) is not active in the official list\. The license of (.+) still covers your jobs\.$/, 'Your CSLB license #{a} is not active in the official list. The license of {b} still covers your jobs.'],
  [/^We checked your profile\. We could not confirm your CSLB license number, so it was removed\. The license of (.+) still covers your jobs\.$/, 'We checked your profile. We could not confirm your CSLB license number, so it was removed. The license of {a} still covers your jobs.'],
  [/^We could not confirm your CSLB license number, so it was removed\. The license of (.+) still covers your jobs\.$/, 'We could not confirm your CSLB license number, so it was removed. The license of {a} still covers your jobs.'],
  [/^The NovaFides team answered your report about the chat with (.+)\.$/, 'The NovaFides team answered your report about the chat with {a}.'],
  [/^The review from (.+) that you reported is hidden now\.$/, 'The review from {a} that you reported is hidden now.'],
  [/^We looked at the review from (.+) that you reported: it stays\.$/, 'We looked at the review from {a} that you reported: it stays.'],
  [/^Your review of (.+) is hidden: it is not about a real job with this pro\.$/, 'Your review of {a} is hidden: it is not about a real job with this pro.'],
  [/^Your review of (.+) is hidden: it was used to demand free work or money\.$/, 'Your review of {a} is hidden: it was used to demand free work or money.'],
  [/^Your review of (.+) is hidden: it does not come from a customer of this pro\.$/, 'Your review of {a} is hidden: it does not come from a customer of this pro.'],
  [/^Your review of (.+) is hidden: it was used to ask for money or a discount\.$/, 'Your review of {a} is hidden: it was used to ask for money or a discount.'],
  [/^Your review of (.+) is hidden: it has insults or threats\.$/, 'Your review of {a} is hidden: it has insults or threats.'],
  [/^Your review of (.+) is hidden: it shows private data\.$/, 'Your review of {a} is hidden: it shows private data.'],
  [/^Your review of (.+) is hidden: it comes from a competitor of this pro\.$/, 'Your review of {a} is hidden: it comes from a competitor of this pro.'],
  [/^Your review of (.+) is hidden: it breaks the rules of the site\.$/, 'Your review of {a} is hidden: it breaks the rules of the site.'],
  [new RegExp(`^(.+) assigned you a visit with (.+) for ${S}\\.$`), '{a} assigned you a visit with {b} for {c}.'],
  [/^(.+) assigned you a job with (.+)\.$/, '{a} assigned you a job with {b}.'],
  [new RegExp(`^(.+) accepted you for the visit on ${S}\\. Please confirm it\\.$`), '{a} accepted you for the visit on {b}. Please confirm it.'],
  [new RegExp(`^(.+) accepted you for the visit on ${S}\\.$`), '{a} accepted you for the visit on {b}.'],
  [/^(.+) accepted you for a job\.$/, '{a} accepted you for a job.'],
  [new RegExp(`^(.+) agreed: (.+) comes to the visit on ${S}\\.$`), '{a} agreed: {b} comes to the visit on {c}.'],
  [/^(.+) agreed: (.+) takes the job\.$/, '{a} agreed: {b} takes the job.'],
  [new RegExp(`^(.+) kept (.+) for the visit on ${S}\\.$`), '{a} kept {b} for the visit on {c}.'],
  [/^(.+) kept (.+) for the job\.$/, '{a} kept {b} for the job.'],
  [/^New visit request from (.+): choose a technician\.$/, 'New visit request from {a}: choose a technician.'],
  [new RegExp(`^New booking from (.+) for (.+) on ${S}\\.$`), 'New booking from {a} for {b} on {c}.'],
  [/^New job from (.+) for (.+)\.$/, 'New job from {a} for {b}.'],
  [new RegExp(`^(.+) picked a time: ${S}\\. Please confirm the visit\\.$`), '{a} picked a time: {b}. Please confirm the visit.'],
  [/^(.+) accepted the quote of (.+) \(\$([\d.,]+)\)\.$/, '{a} accepted the quote of {b} (${c}).'],
  [/^(.+) asks to show the photos of your job on their page\. You decide on the order\.$/, '{a} asks to show the photos of your job on their page. You decide on the order.'],
  [/^(.+) lets you show the photos of the job on your page\.$/, '{a} lets you show the photos of the job on your page.'],
  [/^(.+) asks to keep the photos of the job private\.$/, '{a} asks to keep the photos of the job private.'],
  [/^Invoice (.+) from (.+): nothing to pay\.$/, 'Invoice {a} from {b}: nothing to pay.'],
  [/^Invoice (.+) \(\$([\d.,]+)\) was cancelled\. You said you had paid it: agree with (.+) on the money\.$/, 'Invoice {a} (${b}) was cancelled. You said you had paid it: agree with {c} on the money.'],
  [/^(.+) changed the review of a past job\.$/, '{a} changed the review of a past job.'],
  [/^(.+) answered the comments on their post\.$/, '{a} answered the comments on their post.'],
  [new RegExp(`^(.+) has not answered about the job on ${S} yet\\. Call them or invite somebody else\\.$`), '{a} has not answered about the job on {b} yet. Call them or invite somebody else.'],
  [/^New message from (.+)\.$/, 'New message from {a}.'],
  // The office's assignments (0074): with the arrival time when the visit has one; the order is the link.
  [new RegExp(`^(.+) assigned (.+) to your visit for ${S}\\.$`), '{a} assigned {b} to your visit for {c}.'],
  [new RegExp(`^(.+) changed your technician: (.+) → (.+)\\. The visit: ${S}\\.$`), '{a} changed your technician: {b} → {c}. The visit: {d}.'],
  [new RegExp(`^(.+) set a new arrival time for your visit: ${S}\\.$`), '{a} set a new arrival time for your visit: {b}.'],
  [new RegExp(`^You have a new job assigned for ${S}\\.$`), 'You have a new job assigned for {a}.'],
  // The visit day (0084): "On my way" with the arrival time, and "Running late" with the new one.
  [new RegExp(`^(.+) is on the way: arriving in about (\\d+) min, around ${S}\\.$`), '{a} is on the way: arriving in about {b} min, around {c}.'],
  [new RegExp(`^(.+) is running about (\\d+) min late: new arrival around ${S}\\.$`), '{a} is running about {b} min late: new arrival around {c}.'],
  [new RegExp(`^(.+) gave your visit for ${S} to another technician\\.$`), '{a} gave your visit for {b} to another technician.'],
  [/^(.+) gave one of your jobs to another technician\.$/, '{a} gave one of your jobs to another technician.'],
  [/^(.+) assigned (.+) to your visit\.$/, '{a} assigned {b} to your visit.'],
  [/^(.+) changed your technician: (.+) → (.+)\.$/, '{a} changed your technician: {b} → {c}.'],
  [/^(.+) asks to change your technician to (.+)\. Your approval is needed\.$/, '{a} asks to change your technician to {b}. Your approval is needed.'],
  // (the technician of that question cannot come any more: 0109)
  [/^(.+) no longer asks to change your technician\. (.+) stays your technician\.$/, '{a} no longer asks to change your technician. {b} stays your technician.'],
  [/^Your question to (.+) about another technician is closed: (.+) cannot come\. (.+) stays on the visit\.$/, 'Your question to {a} about another technician is closed: {b} cannot come. {c} stays on the visit.'],
  [/^Your technician is no longer with (.+)\. The office will assign another one and confirm the time with you\. You can also cancel the visit\.$/, 'Your technician is no longer with {a}. The office will assign another one and confirm the time with you. You can also cancel the visit.'],
  [/^(.+) left the (.+) team\. Their open visits are back in Open jobs to reassign\.$/, '{a} left the {b} team. Their open visits are back in Open jobs to reassign.'],
  // (whoever leaves on the way to a visit or in the middle of one finishes it: nobody has to look for it in "Open jobs", 0109)
  [/^(.+) left the (.+) team\. Their open visits are back in Open jobs to reassign\. The visit they are on now stays with them until it is done\.$/, '{a} left the {b} team. Their open visits are back in Open jobs to reassign. The visit they are on now stays with them until it is done.'],
  [/^(.+) left the (.+) team\. The visit they are on now stays with them until it is done\.$/, '{a} left the {b} team. The visit they are on now stays with them until it is done.'],
  [/^(.+) left the (.+) team\.$/, '{a} left the {b} team.'],
  [/^You are no longer on the (.+) team\. The visit you are on now stays with you until it is done; the other company jobs are closed to you\. Your profile, reviews and job count stay yours\.$/, 'You are no longer on the {a} team. The visit you are on now stays with you until it is done; the other company jobs are closed to you. Your profile, reviews and job count stay yours.'],
  [/^You are no longer on the (.+) team\. Company jobs are closed to you\. Your profile, reviews and job count stay yours\.$/, 'You are no longer on the {a} team. Company jobs are closed to you. Your profile, reviews and job count stay yours.'],
  [/^You are no longer on the (.+) team\. The visit you are on now stays with you until it is done; the other company jobs and office chats are closed to you\. Your profile, reviews and job count stay yours\.$/, 'You are no longer on the {a} team. The visit you are on now stays with you until it is done; the other company jobs and office chats are closed to you. Your profile, reviews and job count stay yours.'],
  [/^(.+) takes no jobs for (.+) any more, so their quote is closed\. You can write to the office, or pick another pro\.$/, '{a} takes no jobs for {b} any more, so their quote is closed. You can write to the office, or pick another pro.'],
  [/^(.+) takes jobs for (.+) now, so their quote is closed\. Ask them for a new one, or pick another pro\.$/, '{a} takes jobs for {b} now, so their quote is closed. Ask them for a new one, or pick another pro.'],
  [/^You take jobs for (.+) now, so your open quotes from before are closed: (\d+)\. The clients know\. A new quote you send is for the company\.$/, 'You take jobs for {a} now, so your open quotes from before are closed: {b}. The clients know. A new quote you send is for the company.'],
  [/^You take no jobs for (.+) any more, so your open quotes for it are closed: (\d+)\. The clients know\.$/, 'You take no jobs for {a} any more, so your open quotes for it are closed: {b}. The clients know.'],
  [/^Your open quotes are closed: NovaFides stopped the page of (.+)\.$/, 'Your open quotes are closed: NovaFides stopped the page of {a}.'],
  [/^You are no longer on the (.+) team\. Company jobs and office chats are closed to you\.$/, 'You are no longer on the {a} team. Company jobs and office chats are closed to you.'],
  [/^You are no longer on the (.+) team\. Company jobs and office chats are closed to you\. Your profile, reviews and job count stay yours\.$/, 'You are no longer on the {a} team. Company jobs and office chats are closed to you. Your profile, reviews and job count stay yours.'],
  [/^(.+) accepted your manager invite to (.+)\. Approve or decline it in the office, under Team\.$/, '{a} accepted your manager invite to {b}. Approve or decline it in the office, under Team.'],
  [/^(.+) joined the (.+) team as a technician\.$/, '{a} joined the {b} team as a technician.'],
  [/^You are now a manager at (.+)\. The office is open to you\.$/, 'You are now a manager at {a}. The office is open to you.'],
  [/^The owner of (.+) declined the manager invite\.$/, 'The owner of {a} declined the manager invite.'],
  [/^Your profile was not approved: ([^]+)\.$/, 'Your profile was not approved: {a}.'],
  [/^Your company was not approved: ([^]+)\.$/, 'Your company was not approved: {a}.'],
  [/^New invoice (\S+): (\$[\d.,]+)\.$/, 'New invoice {a}: {b}.'],
  // Invoices (0076): who sent it, how much and for which job; paid, cancelled, and the client's "I've paid".
  [/^New invoice (\S+) from (.+): \$([\d.,]+) — (.+)\.$/, 'New invoice {a} from {b}: ${c} — {d}.'],
  [/^New invoice (\S+) from (.+): \$([\d.,]+)\.$/, 'New invoice {a} from {b}: ${c}.'],
  [/^Invoice (\S+) \(\$([\d.,]+)\) is marked paid\.$/, 'Invoice {a} (${b}) is marked paid.'],
  [/^Reminder: invoice (\S+) from (.+) \(\$([\d.,]+)\) is waiting for payment\.$/, 'Reminder: invoice {a} from {b} (${c}) is waiting for payment.'],
  [/^Invoice (\S+) \(\$([\d.,]+)\) was cancelled: no payment is due\.$/, 'Invoice {a} (${b}) was cancelled: no payment is due.'],
  [/^(.+) says they paid invoice (\S+) \(\$([\d.,]+)\) in cash\. Check and mark it paid\.$/, '{a} says they paid invoice {b} (${c}) in cash. Check and mark it paid.'],
  [/^(.+) says they paid invoice (\S+) \(\$([\d.,]+)\) by check\. Check and mark it paid\.$/, '{a} says they paid invoice {b} (${c}) by check. Check and mark it paid.'],
  [/^(.+) says they paid invoice (\S+) \(\$([\d.,]+)\) by card\. Check and mark it paid\.$/, '{a} says they paid invoice {b} (${c}) by card. Check and mark it paid.'],
  [/^(.+) says they paid invoice (\S+) \(\$([\d.,]+)\) by Zelle\. Check and mark it paid\.$/, '{a} says they paid invoice {b} (${c}) by Zelle. Check and mark it paid.'],
  [/^(.+) says they paid invoice (\S+) \(\$([\d.,]+)\) by Venmo\. Check and mark it paid\.$/, '{a} says they paid invoice {b} (${c}) by Venmo. Check and mark it paid.'],
  [/^(.+) says they paid invoice (\S+) \(\$([\d.,]+)\) by bank transfer\. Check and mark it paid\.$/, '{a} says they paid invoice {b} (${c}) by bank transfer. Check and mark it paid.'],
  [/^(.+) says they paid invoice (\S+) \(\$([\d.,]+)\)\. Check and mark it paid\.$/, '{a} says they paid invoice {b} (${c}). Check and mark it paid.'],
  [/^New post from (.+)\.$/, 'New post from {a}.'],
  [/^New quote from (.+): \$([\d.,]+)\.$/, 'New quote from {a}: ${b}.'],
  [/^(.+) accepted your quote \(\$([\d.,]+)\)\.$/, '{a} accepted your quote (${b}).'],
  [/^(.+) declined your quote\.$/, '{a} declined your quote.'],
  // Quotes (0075): the job's name, the old total of a new version, the reason of a decline, a withdrawn quote.
  [/^New quote from (.+): \$([\d.,]+) — (.+)\.$/, 'New quote from {a}: ${b} — {c}.'],
  [/^Updated quote from (.+): \$([\d.,]+) \(was \$([\d.,]+)\) — (.+)\.$/, 'Updated quote from {a}: ${b} (was ${c}) — {d}.'],
  [/^(.+) declined your quote for “(.+)”: the price is too high\.$/, '{a} declined your quote for “{b}”: the price is too high.'],
  [/^(.+) declined your quote for “(.+)”: the timing does not work\.$/, '{a} declined your quote for “{b}”: the timing does not work.'],
  [/^(.+) declined your quote for “(.+)”: they found another pro\.$/, '{a} declined your quote for “{b}”: they found another pro.'],
  [/^(.+) declined your quote for “(.+)”\.$/, '{a} declined your quote for “{b}”.'],
  [/^(.+) withdrew the quote for “(.+)” \(\$([\d.,]+)\)\.$/, '{a} withdrew the quote for “{b}” (${c}).'],
  [/^(.+) added you as a colleague\.$/, '{a} added you as a colleague.'],
  // Friends (0093): a request, its yes, a post only friends see.
  [/^(.+) wants to add you as a friend\.$/, '{a} wants to add you as a friend.'],
  [/^(.+) accepted your friend request\.$/, '{a} accepted your friend request.'],
  [/^(.+) shared a post with friends\.$/, '{a} shared a post with friends.'],
  // Invites to a job (0097): asked, answered, taken back after a yes, moved with the visit; and the client, told who comes.
  [new RegExp(`^(.+) invites you to a job on ${S}\\.$`), '{a} invites you to a job on {b}.'],
  [new RegExp(`^(.+) will come to the job on ${S}\\.$`), '{a} will come to the job on {b}.'],
  [new RegExp(`^(.+) cannot come to the job on ${S}\\.$`), '{a} cannot come to the job on {b}.'],
  [new RegExp(`^(.+) cannot come to the job on ${S} after all\\.$`), '{a} cannot come to the job on {b} after all.'],
  [new RegExp(`^(.+) called off the job on ${S}\\.$`), '{a} called off the job on {b}.'],
  [new RegExp(`^You do not need to come to the job with (.+) on ${S}: the work is done already\\.$`), 'You do not need to come to the job with {a} on {b}: the work is done already.'],
  [new RegExp(`^The client moved the job with (.+) to ${S}\\. Can you still come\\?$`), 'The client moved the job with {a} to {b}. Can you still come?'],
  [new RegExp(`^You do not need to come to the job with (.+) on ${S}: the visit was cancelled or changed\\.$`), 'You do not need to come to the job with {a} on {b}: the visit was cancelled or changed.'],
  [new RegExp(`^You do not need to come to the job with (.+) on ${S}: this pro has no confirmed contractor license now, and without one nobody may work for them\\.$`), 'You do not need to come to the job with {a} on {b}: this pro has no confirmed contractor license now, and without one nobody may work for them.'],
  [new RegExp(`^You do not need to come to the job with (.+) on ${S}: NovaFides stopped their page\\.$`), 'You do not need to come to the job with {a} on {b}: NovaFides stopped their page.'],
  [new RegExp(`^You do not need to come to the job with (.+) on ${S}: NovaFides stopped the page of their company\\.$`), 'You do not need to come to the job with {a} on {b}: NovaFides stopped the page of their company.'],
  [new RegExp(`^(.+) moved the job to ${S}\\. Can you still come\\?$`), '{a} moved the job to {b}. Can you still come?'],
  [new RegExp(`^(.+) will bring a helper to your visit on ${S}: (.+)\\.$`), '{a} will bring a helper to your visit on {b}: {c}.'],
  [new RegExp(`^(.+) will come to your visit on ${S} without (.+)\\.$`), '{a} will come to your visit on {b} without {c}.'],
  [new RegExp(`^(.+) will come without (.+) if the visit on ${S} is confirmed\\.$`), '{a} will come without {b} if the visit on {c} is confirmed.'],
  [new RegExp(`^(.+) will not come to help (.+) with your visit of ${S}\\.$`), '{a} will not come to help {b} with your visit of {c}.'],
  [new RegExp(`^(.+) will bring a helper if the visit on ${S} is confirmed: (.+)\\.$`), '{a} will bring a helper if the visit on {b} is confirmed: {c}.'],
  // A job passed to a colleague (0052, 0093): the client is asked, then both sides hear the answer.
  [/^(.+) cannot take your job and suggests (.+)\. Your answer is needed\.$/, '{a} cannot take your job and suggests {b}. Your answer is needed.'],
  [/^(.+) agreed: the job goes to (.+)\.$/, '{a} agreed: the job goes to {b}.'],
  [/^(.+) passed you a job\. The client agreed and is waiting for your answer\.$/, '{a} passed you a job. The client agreed and is waiting for your answer.'],
  [/^(.+) prefers not to be passed to a colleague\.$/, '{a} prefers not to be passed to a colleague.'],
  [/^New idea for the site from (.+)\.$/, 'New idea for the site from {a}.'],
  [/^(.+) confirmed a past job and left a review\.$/, '{a} confirmed a past job and left a review.'],
  [/^Home reminder: (.+)$/, 'Home reminder: {a}'],
  [/^(.+) commented on your post\.$/, '{a} commented on your post.'],
  [/^(.+) answered your question\.$/, '{a} answered your question.'],
  [/^(.+) picked your answer as the best\.$/, '{a} picked your answer as the best.'],
  [/^(.+) replied in the Lounge\.$/, '{a} replied in the Lounge.'],
  [/^(.+) recommends you on their page\.$/, '{a} recommends you on their page.'],
  // Neighbors (0101): whom they recommend, to the one who asked and to the pro (without a name).
  [/^A neighbor from (.+) recommends you\.$/, 'A neighbor from {a} recommends you.'],
  [/^(.+) shared a project with your work\. Confirm it was your job\.$/, '{a} shared a project with your work. Confirm it was your job.'],
  [/^(.+) confirmed your project\. It is now public\.$/, '{a} confirmed your project. It is now public.'],
  [/^(.+) did not confirm your project\.$/, '{a} did not confirm your project.'],
  [/^New verified pro on NovaFides: (.+)\.$/, 'New verified pro on NovaFides: {a}.'],
  [/^A verified pro now works in ([^:]+): (.+)\.$/, 'A verified pro now works in {a}: {b}.'],
  // A colleague's personal link (0098).
  [/^(.+) joined NovaFides by your link\. You are friends now\.$/, '{a} joined NovaFides by your link. You are friends now.'],
  [/^(.+) opened your link\. You are friends now\.$/, '{a} opened your link. You are friends now.'],
  [/^You and (.+) are friends now\.$/, 'You and {a} are friends now.'],
  // Booking steps (0073): who and when.
  [new RegExp(`^New booking request from (.+) for ${S}\\.$`), 'New booking request from {a} for {b}.'],
  [new RegExp(`^Request sent to (.+) for ${S}\\. It is not confirmed yet: you will get a notification when they confirm\\.$`), 'Request sent to {a} for {b}. It is not confirmed yet: you will get a notification when they confirm.'],
  [/^Request sent to (.+)\. The office will choose your technician\.$/, 'Request sent to {a}. The office will choose your technician.'],
  [new RegExp(`^(.+) confirmed your visit for ${S}\\.$`), '{a} confirmed your visit for {b}.'],
  [/^(.+) confirmed your visit\.$/, '{a} confirmed your visit.'],
  [new RegExp(`^(.+) cancelled the visit for ${S}\\.$`), '{a} cancelled the visit for {b}.'],
  [/^(.+) cancelled the request\.$/, '{a} cancelled the request.'],
  [new RegExp(`^(.+) cancelled your visit for ${S}\\. You can pick another pro\\.$`), '{a} cancelled your visit for {b}. You can pick another pro.'],
  [/^(.+) cancelled your request\. You can pick another pro\.$/, '{a} cancelled your request. You can pick another pro.'],
  // Requests nobody confirmed in time (0074 booking_upkeep): closed an hour before the visit, and one reminder before.
  [new RegExp(`^(.+) did not confirm the visit for ${S} in time, so the request was closed\\. You can pick another time or another pro\\.$`), '{a} did not confirm the visit for {b} in time, so the request was closed. You can pick another time or another pro.'],
  [new RegExp(`^The request from (.+) for ${S} closed: it was not confirmed in time\\.$`), 'The request from {a} for {b} closed: it was not confirmed in time.'],
  [new RegExp(`^Reminder: (.+) is waiting for your answer about the visit on ${S}\\.$`), 'Reminder: {a} is waiting for your answer about the visit on {b}.'],
  // Reviews (0077): when the pro will see a new review, the reply, the review gone public, the 5-day self-confirm.
  [/^(.+) left a review for the job\. You will see it when you rate the client too, or on (\d{4}-\d{2}-\d{2})\.$/, '{a} left a review for the job. You will see it when you rate the client too, or on {b}.'],
  [/^(.+) replied to your review\.$/, '{a} replied to your review.'],
  [/^Your review of (.+) is now public\.$/, 'Your review of {a} is now public.'],
  [/^The review from (.+) is now public: (\d) of 5 stars\. You can reply once\.$/, 'The review from {a} is now public: {b} of 5 stars. You can reply once.'],
  // Company work (0088): "can't make it" and "another technician" go to the office, its answer comes back, the office
  // cancels, and the office hears about delays, moves and visits nobody set off for.
  [new RegExp(`^(.+) can't make it to the visit for ${S}\\. Give it to another technician or cancel it\\.$`), "{a} can't make it to the visit for {b}. Give it to another technician or cancel it."],
  [/^(.+) can't make it to one of their jobs\. Give it to another technician or cancel it\.$/, "{a} can't make it to one of their jobs. Give it to another technician or cancel it."],
  [new RegExp(`^(.+) asks for another technician for the visit on ${S}\\.$`), '{a} asks for another technician for the visit on {b}.'],
  [/^(.+) asks for another technician for their job\.$/, '{a} asks for another technician for their job.'],
  [/^(.+) changed the note to your office\. Open the job to read it\.$/, '{a} changed the note to your office. Open the job to read it.'],
  [new RegExp(`^(.+) keeps you on the visit for ${S}\\.$`), '{a} keeps you on the visit for {b}.'],
  [/^(.+) keeps you on the job\.$/, '{a} keeps you on the job.'],
  [/^(.+) kept your technician\. You can write to the office about it\.$/, '{a} kept your technician. You can write to the office about it.'],
  [new RegExp(`^(.+) cancelled your visit for ${S}\\. You can write to the office for another time or technician\\.$`), '{a} cancelled your visit for {b}. You can write to the office for another time or technician.'],
  [/^(.+) cancelled your request\. You can write to the office for another time or technician\.$/, '{a} cancelled your request. You can write to the office for another time or technician.'],
  [new RegExp(`^(.+) cancelled your visit for ${S}\\.$`), '{a} cancelled your visit for {b}.'],
  [/^(.+) cancelled one of your jobs\.$/, '{a} cancelled one of your jobs.'],
  [new RegExp(`^(.+) is running about (\\d+) min late for the visit at ${S}: new arrival around ${S}\\.$`), '{a} is running about {b} min late for the visit at {c}: new arrival around {d}.'],
  [new RegExp(`^(.+) moved the visit with (.+) from ${S} to ${S}\\. The new time needs a confirmation\\.$`), '{a} moved the visit with {b} from {c} to {d}. The new time needs a confirmation.'],
  [new RegExp(`^(.+) picked a time for the job: ${S}\\. The visit needs a confirmation\\.$`), '{a} picked a time for the job: {b}. The visit needs a confirmation.'],
  [new RegExp(`^(.+) has not set off for the visit at ${S}\\.$`), '{a} has not set off for the visit at {b}.'],
  [/^New public review of (.+): (\d) of 5 stars\.$/, 'New public review of {a}: {b} of 5 stars.'],
  [/^Your job with (.+) now counts as complete: it was marked done 5 days ago and no problem was reported\. You can rate the work\.$/, 'Your job with {a} now counts as complete: it was marked done 5 days ago and no problem was reported. You can rate the work.'],
  // A visit followed to its end (0102): turned down, did not take place, not confirmed in time with an agreed price, without a
  // technician or a time, and not closed by anybody.
  [new RegExp(`^(.+) closed the visit for ${S}: it did not take place\\.$`), '{a} closed the visit for {b}: it did not take place.'],
  [new RegExp(`^(.+) closed your visit for ${S}: it did not take place\\.$`), '{a} closed your visit for {b}: it did not take place.'],
  [new RegExp(`^(.+) closed your visit for ${S}: it did not take place\\. If that is not so, say it on the order\\. You can also pick another time or another pro\\.$`), '{a} closed your visit for {b}: it did not take place. If that is not so, say it on the order. You can also pick another time or another pro.'],
  [new RegExp(`^(.+) closed your visit for ${S}: it did not take place\\. If that is not so, say it on the order\\. You can also write to the office for another time or technician\\.$`), '{a} closed your visit for {b}: it did not take place. If that is not so, say it on the order. You can also write to the office for another time or technician.'],
  [new RegExp(`^(.+) closed your visit for ${S}: it did not take place\\. You can pick another time or another pro\\.$`), '{a} closed your visit for {b}: it did not take place. You can pick another time or another pro.'],
  [new RegExp(`^(.+) closed your visit for ${S}: it did not take place\\. You can write to the office for another time or technician\\.$`), '{a} closed your visit for {b}: it did not take place. You can write to the office for another time or technician.'],
  [new RegExp(`^(.+) says the visit for ${S} did not take place\\. Set a new time or close it\\.$`), '{a} says the visit for {b} did not take place. Set a new time or close it.'],
  [new RegExp(`^(.+) declined your request for ${S}\\. You can pick another time or another pro\\.$`), '{a} declined your request for {b}. You can pick another time or another pro.'],
  [new RegExp(`^(.+) declined your request for ${S}\\. You can write to the office for another time or technician\\.$`), '{a} declined your request for {b}. You can write to the office for another time or technician.'],
  [/^(.+) declined your request\. You can write to the office for another time or technician\.$/, '{a} declined your request. You can write to the office for another time or technician.'],
  [new RegExp(`^(.+) did not confirm the visit for ${S} in time\\. The price you agreed on stays: pick another time\\.$`), '{a} did not confirm the visit for {b} in time. The price you agreed on stays: pick another time.'],
  [new RegExp(`^The visit with (.+) for ${S} was not confirmed in time\\. The agreed price stays, and the client picks another time\\.$`), 'The visit with {a} for {b} was not confirmed in time. The agreed price stays, and the client picks another time.'],
  [new RegExp(`^(.+) did not confirm the visit of (.+) for ${S} in time\\.$`), '{a} did not confirm the visit of {b} for {c} in time.'],
  [new RegExp(`^(.+) did not find a technician for your visit on ${S} in time\\. The office will offer another time\\. You can also cancel the visit\\.$`), '{a} did not find a technician for your visit on {b} in time. The office will offer another time. You can also cancel the visit.'],
  [new RegExp(`^No technician was assigned to the visit of (.+) for ${S}\\. Offer another time or close the request\\.$`), 'No technician was assigned to the visit of {a} for {b}. Offer another time or close the request.'],
  [new RegExp(`^Reminder: (.+) is waiting for a technician\\. The request was sent ${S}\\.$`), 'Reminder: {a} is waiting for a technician. The request was sent {b}.'],
  [/^Reminder: pick a time for your visit with (.+)\. The price is agreed\.$/, 'Reminder: pick a time for your visit with {a}. The price is agreed.'],
  [new RegExp(`^The visit with (.+) for ${S} is still open\\. Say if the work is done or the visit did not take place\\.$`), 'The visit with {a} for {b} is still open. Say if the work is done or the visit did not take place.'],
  [new RegExp(`^The job with (.+) from ${S} is still marked as in progress\\. When the work is finished, press “Job done”\\.$`), 'The job with {a} from {b} is still marked as in progress. When the work is finished, press “Job done”.'],
  [new RegExp(`^The visit of (.+) for ${S} is still open: nobody has said how it went\\.$`), 'The visit of {a} for {b} is still open: nobody has said how it went.'],
  [new RegExp(`^Is the work with (.+) finished\\? The visit was on ${S}\\. You can say so on the order\\.$`), 'Is the work with {a} finished? The visit was on {b}. You can say so on the order.'],
  [new RegExp(`^(.+) says the work is done: the visit for ${S} is closed as finished\\.$`), '{a} says the work is done: the visit for {b} is closed as finished.'],
  [/^Your job with (.+) now counts as complete: it was marked done 5 days ago\. You can rate the work\.$/, 'Your job with {a} now counts as complete: it was marked done 5 days ago. You can rate the work.'],
  [/^The job with (.+) now counts as complete: the client did not answer for 5 days\.$/, 'The job with {a} now counts as complete: the client did not answer for 5 days.'],
];
// Several of the same in one note (0100) and the daily "waiting for you" notes (0101): the number with its words in the
// right form (Russian has three).
const COUNTS: [RegExp, Forms][] = [
  [/^(\d+) new comments? on a post you commented on\.$/, { en: ['{n} new comment on a post you commented on.', '{n} new comments on a post you commented on.'], es: ['{n} comentario nuevo en una publicación que usted comentó.', '{n} comentarios nuevos en una publicación que usted comentó.'],
    ru: ['{n} новый комментарий к записи, которую вы комментировали.', '{n} новых комментария к записи, которую вы комментировали.', '{n} новых комментариев к записи, которую вы комментировали.'] }],
  [/^(\d+) new comments? on your post\.$/, { en: ['{n} new comment on your post.', '{n} new comments on your post.'], es: ['{n} comentario nuevo en su publicación.', '{n} comentarios nuevos en su publicación.'],
    ru: ['{n} новый комментарий к вашей записи.', '{n} новых комментария к вашей записи.', '{n} новых комментариев к вашей записи.'] }],
  [/^(\d+) new answers? to your question\.$/, { en: ['{n} new answer to your question.', '{n} new answers to your question.'], es: ['{n} respuesta nueva a su pregunta.', '{n} respuestas nuevas a su pregunta.'],
    ru: ['{n} новый ответ на ваш вопрос.', '{n} новых ответа на ваш вопрос.', '{n} новых ответов на ваш вопрос.'] }],
  [/^(\d+) new repl(?:y|ies) in the Lounge\.$/, { en: ['{n} new reply in the Lounge.', '{n} new replies in the Lounge.'], es: ['{n} respuesta nueva en la Sala.', '{n} respuestas nuevas en la Sala.'],
    ru: ['{n} новый ответ в Мастерской.', '{n} новых ответа в Мастерской.', '{n} новых ответов в Мастерской.'] }],
  [/^(\d+) new recommendations? from neighbors\.$/, { en: ['{n} new recommendation from neighbors.', '{n} new recommendations from neighbors.'], es: ['{n} recomendación nueva de sus vecinos.', '{n} recomendaciones nuevas de sus vecinos.'],
    ru: ['{n} новая рекомендация от соседей.', '{n} новые рекомендации от соседей.', '{n} новых рекомендаций от соседей.'] }],
  [/^(\d+) questions? waits? for an answer in your trade\.$/, { en: ['{n} question waits for an answer in your trade.', '{n} questions wait for an answer in your trade.'], es: ['{n} pregunta de su oficio espera respuesta.', '{n} preguntas de su oficio esperan respuesta.'],
    ru: ['{n} вопрос по вашей профессии ждёт ответа.', '{n} вопроса по вашей профессии ждут ответа.', '{n} вопросов по вашей профессии ждут ответа.'] }],
  [/^(\d+) neighbors? asks? whom you recommend\.$/, { en: ['{n} neighbor asks whom you recommend.', '{n} neighbors ask whom you recommend.'], es: ['{n} vecino pregunta a quién recomienda usted.', '{n} vecinos preguntan a quién recomienda usted.'],
    ru: ['{n} сосед спрашивает, кого вы посоветуете.', '{n} соседа спрашивают, кого вы посоветуете.', '{n} соседей спрашивают, кого вы посоветуете.'] }],
];
// A day the database writes as "YYYY-MM-DD" (the day a review goes public), in words in the reader's language.
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Behind the news of a license that ended, or of a stopped page, stands what it closed, each in a sentence of its own (0112: license_tail, refuse_check).
 *  They are worded one by one, so the news in front needs no second form for every one of them. */
const TAIL = / (?:Your own open visits that need this license: \d+\. They cannot start now, and their clients know\.|Invites to colleagues closed: \d+\.(?: Without an active contractor license nobody may work for you\.)?)$/;
/** A note to somebody as a client: its sum is what they were asked to pay. */
const TO_PAY = /^(?:New invoice|Invoice|Reminder: invoice|New quote from|Updated quote from) \S|^.+ withdrew the quote for “/;
/** The words of a note (`said`: in the reader's language) while "Hide amounts" is on: dots for the sums of one's work, not for what one was asked to pay as a client. */
export const hiddenText = (body: string, said = body): string => (TO_PAY.test(body) ? said : hideSums(said));
export function noteText(body: string, tr: T, lang: Lang = 'en'): string {
  const direct = tr(body);
  if (direct !== body) return direct;
  const tail = TAIL.exec(body); if (tail) return `${noteText(body.slice(0, tail.index), tr, lang)} ${noteText(tail[0].slice(1), tr, lang)}`;
  for (const [re, f] of COUNTS) { const m = body.match(re); if (m) return nForm(Number(m[1]), lang, f); }
  const long = (x: string) => { const m = x.match(LEN); return m ? nForm(Number(m[1]), lang, m[2] === 'day' ? FORMS.days : FORMS.hours) : x; };
  const v = (x: string | undefined) => (x && STAMP.test(x) ? stampText(x, lang) : x && DAY.test(x) ? dayWords(x, lang) : nameInText(long(x ?? ''), tr, lang));
  for (const [re, key] of PATTERNS) {
    const m = body.match(re);
    // a time that ends in a period ("2:00 p.m.") does not get a second one from the sentence
    // (a job named as in the catalog is named as the catalog calls it in the reader's language: "— {d}", “{b}”)
    const job = key.match(/(?:— |“)\{([a-e])\}/)?.[1];
    if (m) return (/Former client|NovaFides member/.test(body) ? (x: string) => nameForms(x, lang) : String)(tr(key, Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map((l, i) => [l, l === job ? svcName(SERVICES.find((s) => s.name === m[i + 1]), lang) || (m[i + 1] ?? '') : v(m[i + 1])]))).replace(/\.\.(\s|$)/g, '.$1'));
  }
  return body;
}
