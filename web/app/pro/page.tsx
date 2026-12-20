import { redirect } from 'next/navigation';

/** Notes and emails to a technician link to /pro ("You have a new job assigned.", "… gave your visit to another
 *  technician."): their jobs are on the orders page. */
export default function ProHome() { redirect('/orders'); }
