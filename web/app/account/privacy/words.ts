import type { Me } from '@/lib/auth';

/** What the file "Download my data" holds and what it does not: the page says it before the download, the file says it itself. */
export const inFile = (me: Me): string[] => [
  'One file with what NovaFides keeps about you: profile, orders and their addresses, quotes, bills, chats, reviews, projects you shared, saved pros, likes, questions and comments, your questions to neighbors and your recommendations, reminders and notifications. It opens in any text editor.',
  ...(me.pro ? ['Your side as a pro is in it too: your page, license, services, prices, hours and photos, your visits, quotes and bills, reviews about you, your notes about clients, friends, posts and answers.'] : []),
];
export const notInFile = (me: Me): string[] => [
  'Phones and addresses of other people are not in it. What was written in chats and requests stays as it was written.',
  'Private notes and ratings that pros keep about you are not in it, nor the words of your reports about people and posts. To ask for them, write to support@novafides.pro.',
  ...(me.companies.some((c) => c.role !== 'technician') ? ['The jobs, bills and chats of your company are not in it: they are on the pages of its office.'] : []),
];
