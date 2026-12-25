import { NextResponse } from 'next/server';
import { getMe } from '@/lib/auth';
import { SITE } from '@/lib/seo';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { pacificToday } from '@/lib/time';

export const dynamic = 'force-dynamic';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Page = { data: any[] | null; error: unknown };
/** "Download my data": one JSON file of what the person can see about themselves, read with their own session (the
 *  database's rules decide what is theirs), never with a service key. The database answers at most 1,000 rows at a
 *  time, so every list is read page by page; a list that could not be read whole is named in "incomplete". */
export async function GET(req: Request) {
  if (!isLive()) return new NextResponse('Demo mode', { status: 404 });
  const me = await getMe(); if (!me) return NextResponse.redirect(new URL('/login?next=/account/privacy', req.url), 303);
  const sb = await supabaseServer();
  const incomplete: string[] = [];
  const all = async (name: string, page: (from: number, to: number) => PromiseLike<Page>): Promise<any[]> => {
    const out: any[] = [];
    for (let from = 0; ; from += 1000) {
      // a list longer than 200,000 rows is cut there and named in "incomplete", as a list that failed is
      if (from >= 200000) { if (!incomplete.includes(name)) incomplete.push(name); break; }
      const { data, error } = await page(from, from + 999);
      if (error) { if (!incomplete.includes(name)) incomplete.push(name); break; }
      out.push(...(data ?? []));
      if ((data ?? []).length < 1000) break;
    }
    return out;
  };
  const { data: profile, error: pe } = await sb.from('profiles').select('full_name, phone, role, lang, email_notify, quiet_from, quiet_to, notes_off, created_at').eq('id', me.id).maybeSingle();
  if (pe) incomplete.push('account');
  const [bookings, addresses, quotes, invoices, convs, reviews, outside, saves, lists, reminders, notes, problems, questions, comments, searches] = await Promise.all([
    all('orders', (a, b) => sb.from('bookings').select('id, status, service_id, own_job, tier, starts_at, day_pref, address, notes, price_estimate, price_usual, quote_id, hours, created_at, done_at, client_confirmed_at, warranty_days, photos, pro:pros!bookings_pro_id_fkey(display_name, slug), company:companies(name, slug)').eq('client_id', me.id).order('created_at').order('id').range(a, b)),
    all('job_addresses', (a, b) => sb.from('booking_address').select('booking_id, address, updated_at, booking:bookings!inner(client_id)').eq('booking.client_id', me.id).order('booking_id').range(a, b)),
    all('quotes', (a, b) => sb.from('quotes').select('id, booking_id, title, lines, total, includes, notes, valid_until, status, created_at, decided_at').eq('client_id', me.id).order('created_at').order('id').range(a, b)),
    all('bills', (a, b) => sb.from('invoices').select('id, booking_id, number, status, items, subtotal, tax, total, issued_at, due_days, client_paid_at, client_paid_how, paid_at, voided_at, sent_as').eq('client_id', me.id).neq('status', 'draft').order('created_at').order('id').range(a, b)),
    all('chats', (a, b) => sb.from('conversations').select('id, booking_id, created_at, pro:pros(display_name), company:companies(name)').or(`client_id.eq.${me.id},peer_id.eq.${me.id}${me.pro ? `,and(pro_id.eq.${me.id},between_pros.is.true)` : ''}`).order('created_at').order('id').range(a, b)),
    all('reviews', (a, b) => sb.from('reviews').select('id, booking_id, author_name, punctuality, workmanship, cleanliness, communication, pricing, overall, body, created_at').eq('client_id', me.id).order('created_at').order('id').range(a, b)),
    all('jobs_before_novafides', (a, b) => sb.from('outside_reviews').select('id, author_name, rating, job, body, job_year, created_at').eq('client_id', me.id).order('created_at').order('id').range(a, b)),
    all('saved_pros', (a, b) => sb.from('pro_saves').select('pro_id, status, created_at').eq('user_id', me.id).order('created_at').order('pro_id').range(a, b)),
    all('shared_lists', (a, b) => sb.from('pro_lists').select('token, created_at').eq('user_id', me.id).order('created_at').order('token').range(a, b)),
    all('reminders', (a, b) => sb.from('home_reminders').select('id, title, due, done_at, booking_id, created_at').eq('user_id', me.id).order('created_at').order('id').range(a, b)),
    all('notifications', (a, b) => sb.from('notifications').select('id, body, link, created_at, read_at').eq('user_id', me.id).order('created_at').order('id').range(a, b)),
    all('problem_reports', (a, b) => sb.from('problems').select('id, booking_id, kind, body, status, resolution, created_at, resolved_at').eq('reporter_id', me.id).order('created_at').order('id').range(a, b)),
    all('questions', (a, b) => sb.from('questions').select('id, title, body, city, trade, photos, created_at').eq('user_id', me.id).order('created_at').order('id').range(a, b)),
    all('comments', (a, b) => sb.from('post_comments').select('id, post_id, body, created_at').eq('user_id', me.id).order('created_at').order('id').range(a, b)),
    all('saved_searches', (a, b) => sb.from('saved_searches').select('id, trade, city, created_at').eq('user_id', me.id).order('created_at').order('id').range(a, b)),
  ]);
  // the neighbors' side: what I set there, what I asked them, and whom I recommended (to one person or on the pro's page)
  const [neighbor, asks, recs] = await Promise.all([
    all('neighbor_settings', (a, b) => sb.from('neighbor_settings').select('open, city, street, scope, interests, about, updated_at').eq('user_id', me.id).order('user_id').range(a, b)),
    all('questions_to_neighbors', (a, b) => sb.from('neighbor_asks').select('id, city, trade, body, found_at, created_at').eq('user_id', me.id).order('created_at').order('id').range(a, b)),
    all('recommendations_to_neighbors', (a, b) => sb.from('neighbor_recs').select('id, ask_id, note, created_at, pro:pros(display_name, slug)').eq('user_id', me.id).order('created_at').order('id').range(a, b)),
  ]);
  // who I blocked, and what of mine was removed from the site, with the reason
  const [blocks, removed] = await Promise.all([
    all('blocked_people', (a, b) => sb.from('user_blocks').select('blocked_id, created_at').eq('user_id', me.id).order('created_at').order('blocked_id').range(a, b)),
    all('removed_records', (a, b) => sb.from('removed_things').select('what, body, photos, reason, words, objection, objected_at, decision, answer, decided_at, created_at').eq('author_id', me.id).order('created_at').order('id').range(a, b)),
  ]);
  const blocked: any[] = [];
  for (let i = 0; i < blocks.length; i += 20) blocked.push(...await Promise.all(blocks.slice(i, i + 20).map(async (x: any) => ({ name: (await sb.rpc('public_name', { uid: x.blocked_id })).data ?? null, created_at: x.created_at }))));
  // a pro's own side of the site: what they wrote, friends and requests, the list of useful pros with the notes, invites to
  // a job both ways (with the address and the phone, as long as the person may see them), the personal link
  const WHO = 'display_name, slug';
  const [posts, answers, lounge, replies] = !me.pro ? [] : await Promise.all([
    all('posts', (a, b) => sb.from('posts').select('id, body, photos, tag, audience, created_at').eq('pro_id', me.id).order('created_at').order('id').range(a, b)),
    all('answers', (a, b) => sb.from('answers').select('id, question_id, body, created_at').eq('pro_id', me.id).order('created_at').order('id').range(a, b)),
    all('lounge_posts', (a, b) => sb.from('lounge_posts').select('id, kind, trade, city, body, photos, need_on, found_at, created_at').eq('pro_id', me.id).order('created_at').order('id').range(a, b)),
    all('lounge_replies', (a, b) => sb.from('lounge_replies').select('id, post_id, body, created_at').eq('pro_id', me.id).order('created_at').order('id').range(a, b)),
  ]);
  const [mates, useful, invites, link] = !me.pro ? [] : await Promise.all([
    all('friends', (a, b) => sb.rpc('my_friends').range(a, b)),
    all('useful_pros', (a, b) => sb.from('pro_helpers').select(`helper_id, note, created_at, pro:pros!pro_helpers_helper_id_fkey(${WHO})`).eq('pro_id', me.id).order('created_at').order('helper_id').range(a, b)),
    all('job_invites', (a, b) => sb.from('job_invites').select(`id, starts_at, hours, city, task, pay, status, answer_note, answered_at, closed_at, close_note, created_at, from:pros!job_invites_from_id_fkey(${WHO}), to:pros!job_invites_to_id_fkey(${WHO})`).order('created_at').order('id').range(a, b)),
    me.pro.status === 'verified' ? sb.rpc('my_pro_link') : null,
  ]);
  if (link?.error) incomplete.push('personal_link');
  for (let i = 0; i < (invites ?? []).length; i += 20) await Promise.all(invites!.slice(i, i + 20).map(async (v: any) => {
    const { data, error } = await sb.rpc('invite_place', { i: v.id });
    if (error && !incomplete.includes('job_invites')) incomplete.push('job_invites'); else if (data?.[0]) Object.assign(v, { address: data[0].address, phone: data[0].phone });
  }));
  const names = new Map<string, any>();
  for (let i = 0; i < (mates ?? []).length; i += 200) {
    const part = mates!.slice(i, i + 200).map((m: any) => m.pro_id as string);
    for (const p of await all('friends', (a, b) => sb.from('pros').select(`id, ${WHO}`).in('id', part).order('id').range(a, b))) names.set(p.id, { display_name: p.display_name, slug: p.slug });
  }
  const friends = mates?.map(({ pro_id, ...m }: any) => ({ ...m, pro: names.get(pro_id) ?? null }));
  // the messages of those chats, 50 chats at a time, each batch read page by page
  const ids = convs.map((c: any) => c.id as string);
  const messages: any[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const part = ids.slice(i, i + 50);
    for (const m of await all('chat_messages', (a, b) => sb.from('messages').select('conversation_id, sender_id, body, photo_url, created_at').in('conversation_id', part).order('created_at').order('id').range(a, b))) messages.push(m);
  }
  const byChat = new Map<string, any[]>();
  for (const { conversation_id, sender_id, ...m } of messages) {
    const list = byChat.get(conversation_id) ?? []; list.push({ ...m, from_me: sender_id === me.id }); byChat.set(conversation_id, list);
  }
  // A request to a pro who set no price keeps the usual price of the area for the license rule (0090). Nobody named that
  // number, so it stands here as on the pages: no price, with a word why.
  const orders = bookings.map(({ price_usual, quote_id, price_estimate, ...o }: any) => (price_usual && !quote_id && price_estimate != null
    ? { ...o, price_estimate: null, price_note: 'The pro had set no price for this job.' }
    : { ...o, price_estimate, quote_id }));
  const out = {
    about: 'A copy of the data NovaFides keeps about you, made when you asked for it. Dates are in UTC. Reports you sent to the team are not in this file: write to support@novafides.pro to get them.',
    made_at: new Date().toISOString(),
    // lists that could not be read whole this time (download again later): empty when the copy is complete
    incomplete: [...new Set(incomplete)],
    account: { email: me.email, ...(profile ?? {}) },
    orders, job_addresses: addresses.map((a: any) => ({ booking_id: a.booking_id, address: a.address, updated_at: a.updated_at })), quotes, bills: invoices,
    chats: convs.map((c: any) => ({ ...c, messages: byChat.get(c.id) ?? [] })),
    reviews, jobs_before_novafides: outside, saved_pros: saves, shared_lists: lists, reminders, notifications: notes,
    problem_reports: problems, questions, comments, neighbor_settings: neighbor[0] ?? null, questions_to_neighbors: asks, recommendations_to_neighbors: recs, saved_searches: searches, blocked_people: blocked, removed_records: removed,
    ...(me.pro ? { posts, answers, lounge_posts: lounge, lounge_replies: replies, friends, useful_pros: useful, job_invites: invites,
      personal_link: link?.data?.[0] ? `${SITE}/join/by/${link.data[0].code}` : null } : {}),
  };
  return new NextResponse(JSON.stringify(out, null, 2), { headers: {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'Content-Disposition': `attachment; filename="novafides-my-data-${pacificToday()}.json"`,
  } });
}
