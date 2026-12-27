import { NextResponse } from 'next/server';
import { getMe } from '@/lib/auth';
import { getT } from '@/lib/i18n';
import { JOB_NAME_COLS, jobName } from '@/lib/job-name';
import { ownUnit, priceKind } from '@/lib/order-price';
import { cancelStep, orderEnd } from '@/lib/orders';
import { SITE } from '@/lib/seo';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { pacificToday } from '@/lib/time';
import { phoneOfNotes } from '@/lib/today-offline';
import { notInFile } from '../words';

export const dynamic = 'force-dynamic';

/** The pro's price for an hour or for one piece says so (`price_unit`), as on the pages, and so does the price of a technician
 *  who was on the visit before (`price_note`). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const unitOf = (b: any, note: string) => { const u = ownUnit(b); return { ...(u ? { price_unit: u } : {}), ...(priceKind(b) === 'shown' ? { price_note: note } : {}) }; };

const REPORT = 'id, booking_id, kind, body, status, answer, answered_at, resolution, created_at, resolved_at';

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
  // the same for a table whose rows are the person's own by one column, in the order they were made
  const own = (name: string, table: string, cols: string, by: string, tie = 'id', order = 'created_at') =>
    all(name, (a, b) => sb.from(table).select(cols).eq(by, me.id).order(order).order(tie).range(a, b) as unknown as PromiseLike<Page>);
  /** twenty at a time, when each row needs a question of its own */
  const each = async <X, R>(rows: X[], f: (x: X) => Promise<R>): Promise<R[]> => {
    const out: R[] = []; for (let i = 0; i < rows.length; i += 20) out.push(...await Promise.all(rows.slice(i, i + 20).map(f))); return out;
  };
  /** a person's name as the site shows it: "Ken T.", or the name of a pro's page */
  const nameOf = async (uid: string, how = 'public_name') => {
    const { data, error } = await sb.rpc(how, { uid }); if (error) incomplete.push('names'); return (data as string | null) ?? null;
  };
  const { data: profile, error: pe } = await sb.from('profiles').select('full_name, phone, role, lang, email_notify, quiet_from, quiet_to, notes_off, terms_version, terms_accepted_at, created_at').eq('id', me.id).maybeSingle();
  if (pe) incomplete.push('account');
  const [bookings, addresses, quotes, invoices, convs, reviews, outside, saves, lists, reminders, notes, problems, questions, comments, searches] = await Promise.all([
    all('orders', (a, b) => sb.from('bookings').select(`id, status, ${JOB_NAME_COLS}, tier, pro_id, starts_at, day_pref, address, notes, price_estimate, price_usual, price_whole, price_by, trip_fee, urgent_fee, quote_id, hours, created_at, done_at, client_confirmed_at, warranty_days, photos, photos_asked_at, photos_ok, photos_answered_at, pro_name, company_name`).eq('client_id', me.id).order('created_at').order('id').range(a, b)),
    all('job_addresses', (a, b) => sb.from('booking_address').select('booking_id, address, phone, updated_at, booking:bookings!inner(client_id)').eq('booking.client_id', me.id).order('booking_id').range(a, b)),
    all('quotes', (a, b) => sb.from('quotes').select('id, booking_id, title, lines, total, includes, notes, valid_until, status, decline_reason, created_at, decided_at').eq('client_id', me.id).order('created_at').order('id').range(a, b)),
    all('bills', (a, b) => sb.from('invoices').select('id, booking_id, number, status, items, subtotal, tax, total, notes, payment_instructions, issued_at, due_days, client_paid_at, client_paid_how, paid_at, voided_at, sent_as').eq('client_id', me.id).neq('status', 'draft').order('created_at').order('id').range(a, b)),
    all('chats', (a, b) => sb.from('conversations').select('id, client_id, peer_id, between_pros, booking_id, created_at, client_name, pro_name, company_name').or(`client_id.eq.${me.id},peer_id.eq.${me.id}${me.pro ? `,pro_id.eq.${me.id}` : ''}`).order('created_at').order('id').range(a, b)),
    all('reviews', (a, b) => sb.from('reviews').select('id, booking_id, author_name, punctuality, workmanship, cleanliness, communication, pricing, overall, office_score, body, created_at').eq('client_id', me.id).order('created_at').order('id').range(a, b)),
    all('jobs_before_novafides', (a, b) => sb.from('outside_reviews').select('id, author_name, rating, job, body, job_year, created_at').eq('client_id', me.id).order('created_at').order('id').range(a, b)),
    all('saved_pros', (a, b) => sb.from('pro_saves').select('pro_id, pro:pros(display_name, slug), status, created_at').eq('user_id', me.id).order('created_at').order('pro_id').range(a, b)),
    all('shared_lists', (a, b) => sb.from('pro_lists').select('token, created_at').eq('user_id', me.id).order('created_at').order('token').range(a, b)),
    all('reminders', (a, b) => sb.from('home_reminders').select('id, title, due, done_at, booking_id, created_at').eq('user_id', me.id).order('created_at').order('id').range(a, b)),
    all('notifications', (a, b) => sb.from('notifications').select('id, body, link, created_at, read_at').eq('user_id', me.id).order('created_at').order('id').range(a, b)),
    all('problem_reports', (a, b) => sb.from('problems').select(REPORT).eq('reporter_id', me.id).order('created_at').order('id').range(a, b)),
    all('questions', (a, b) => sb.from('questions').select('id, title, body, city, trade, photos, created_at').eq('user_id', me.id).order('created_at').order('id').range(a, b)),
    all('comments', (a, b) => sb.from('post_comments').select('id, post_id, body, created_at').eq('user_id', me.id).order('created_at').order('id').range(a, b)),
    all('saved_searches', (a, b) => sb.from('saved_searches').select('id, trade, city, created_at').eq('user_id', me.id).order('created_at').order('id').range(a, b)),
  ]);
  // projects I showed on a pro's page, what I liked and found helpful, requests from a photo or a post, a pro who passed me on,
  // trades I missed, what I reported about reviews (with the answer), what I asked an office, the teams I am in
  const [projects, likes, helpReviews, helpAnswers, helpTips, wanted, passed, trades, reviewReports, officeAsks, teams] = await Promise.all([
    own('shared_projects', 'client_projects', 'id, author_name, body, photos, status, decided_at, created_at, pro:pros(display_name, slug)', 'client_id'),
    own('likes', 'post_likes', 'post_id, created_at', 'user_id', 'post_id'),
    own('helpful_votes', 'review_helpful', 'review_id, created_at', 'user_id', 'review_id'),
    own('helpful_votes', 'answer_votes', 'answer_id, created_at', 'user_id', 'answer_id'),
    own('helpful_votes', 'pro_tip_votes', 'tip_id, created_at', 'user_id', 'tip_id'),
    own('requests_from_photos_and_posts', 'work_requests', 'id, photo_id, post_id, conversation_id, created_at, pro:pros(display_name, slug)', 'client_id'),
    own('passed_to_another_pro', 'handoffs', 'id, note, status, created_at, answered_at, from:pros!handoffs_from_pro_fkey(display_name), to:pros!handoffs_to_pro_fkey(display_name)', 'client_id'),
    own('trades_i_asked_for', 'trade_requests', 'id, name, created_at', 'user_id'),
    own('reports_about_reviews', 'review_reports', 'id, review_id, reason, details, status, answer, created_at, decided_at', 'reporter_id'),
    own('requests_to_an_office', 'office_requests', 'id, booking_id, kind, note, created_at, closed_at', 'author_id'),
    own('teams', 'company_members', 'role, created_at, company:companies(id, name, slug)', 'profile_id', 'company_id'),
  ]);
  // of the work at my home: the parts that were put in and the photos of it (whose public ones the person said yes to)
  const [parts, homePhotos] = await Promise.all([
    all('parts_in_my_home', (a, b) => sb.from('job_parts').select('booking_id, name, brand, part_no, photo_url, created_at, booking:bookings!inner(client_id)').eq('booking.client_id', me.id).order('created_at').order('id').range(a, b)),
    all('photos_of_work_at_my_home', (a, b) => sb.from('pro_photos').select('booking_id, kind, url, public, client_hidden, created_at, booking:bookings!pro_photos_booking_id_fkey!inner(client_id)').eq('booking.client_id', me.id).order('created_at').order('id').range(a, b)),
  ]);
  // what the other side reported about my orders (a report about behavior is read by the team alone), and how a cancelled order ended
  const [aboutMine, steps] = await Promise.all([
    all('problem_reports_about_my_orders', (a, b) => sb.from('problems').select(REPORT + ', booking:bookings!inner(client_id)').eq('booking.client_id', me.id).neq('reporter_id', me.id).order('created_at').order('id').range(a, b) as unknown as PromiseLike<Page>),
    all('orders', (a, b) => sb.from('booking_events').select('booking_id, type, payload, actor_role, actor_id, created_at, booking:bookings!inner(client_id, status)').eq('booking.client_id', me.id).eq('booking.status', 'cancelled').in('type', ['status', 'expired']).order('created_at').order('id').range(a, b)),
  ]);
  // (the role is written for the jobs of a company, 0088; else the person says it)
  const endedBy = (e: any, pro: string | null) => (e.payload?.stopped ? 'NovaFides' : e.actor_role ? ({ client: 'you', technician: 'the pro', office: 'the office of the company' } as Record<string, string>)[e.actor_role] ?? 'NovaFides'
    : e.actor_id === me.id ? 'you' : e.actor_id && e.actor_id === pro ? 'the pro' : 'NovaFides');
  const endOf = (o: { id: string; status: string; pro_id: string | null }) => {
    if (o.status !== 'cancelled') return {}; const ev = steps.filter((e: any) => e.booking_id === o.id), c = cancelStep(ev as any[]) as any, how = orderEnd(o.status, ev as any[]);
    return { ended_at: (c ?? (how === 'expired' ? ev.filter((e: any) => e.type === 'expired').pop() : null))?.created_at ?? null, ended_by: c ? endedBy(c, o.pro_id) : how === 'expired' ? 'nobody: it was not confirmed in time' : null };
  };
  // the page of a company is its owner's; the company's jobs, bills and chats are the company's own
  const ownedIds = me.companies.filter((c) => c.role === 'owner').map((c) => c.id);
  const [companyPages, companyPhones, companyRefusals] = !ownedIds.length ? [[], [], []] : await Promise.all([
    all('my_companies', (a, b) => sb.from('companies').select('*').in('id', ownedIds).order('id').range(a, b)),
    all('my_companies', (a, b) => sb.from('company_private').select('company_id, office_phone').in('company_id', ownedIds).order('company_id').range(a, b)),
    all('my_companies', (a, b) => sb.from('refusals').select('company_id, reason, at, again_at, again_words, asked_at').in('company_id', ownedIds).order('at').order('id').range(a, b)),
  ]);
  // the neighbors' side: what I set there, what I asked them, and whom I recommended (to one person or on the pro's page)
  const [neighbor, asks, recs] = await Promise.all([
    all('neighbor_settings', (a, b) => sb.from('neighbor_settings').select('open, city, street, scope, interests, about, updated_at').eq('user_id', me.id).order('user_id').range(a, b)),
    all('questions_to_neighbors', (a, b) => sb.from('neighbor_asks').select('id, city, trade, body, found_at, created_at').eq('user_id', me.id).order('created_at').order('id').range(a, b)),
    all('recommendations_to_neighbors', (a, b) => sb.from('neighbor_recs').select('id, ask_id, note, created_at, pro:pros(display_name, slug)').eq('user_id', me.id).order('created_at').order('id').range(a, b)),
  ]);
  // who I blocked, and what of mine was removed from the site, with the reason
  const [blocks, removed] = await Promise.all([
    all('blocked_people', (a, b) => sb.rpc('blocked_people').range(a, b)), // named as the person knows them: a neighbor stays "Ken T.
    all('removed_records', (a, b) => sb.from('removed_things').select('what, body, photos, reason, words, objection, objected_at, decision, answer, decided_at, created_at').eq('author_id', me.id).order('created_at').order('id').range(a, b)),
  ]);
  const blocked = blocks.map((x: any) => ({ name: x.name, created_at: x.since }));
  // a pro's own side of the site: what they wrote, friends and requests, the list of useful pros with the notes, invites to
  // a job both ways (without the address and the phone: those are other people's), the personal link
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
    all('job_invites', (a, b) => sb.from('job_invites').select(`id, starts_at, hours, city, task, pay, status, answer_note, answered_at, closed_at, closed_why, close_note, over_at, created_at, from:pros!job_invites_from_id_fkey(${WHO}), to:pros!job_invites_to_id_fkey(${WHO})`).order('created_at').order('id').range(a, b)),
    me.pro.status === 'verified' ? sb.rpc('my_pro_link') : null,
  ]);
  if (link?.error) incomplete.push('personal_link');
  const names = new Map<string, any>();
  for (let i = 0; i < (mates ?? []).length; i += 200) {
    const part = mates!.slice(i, i + 200).map((m: any) => m.pro_id as string);
    for (const p of await all('friends', (a, b) => sb.from('pros').select(`id, ${WHO}`).in('id', part).order('id').range(a, b))) names.set(p.id, { display_name: p.display_name, slug: p.slug });
  }
  const friends = mates?.map(({ pro_id, ...m }: any) => ({ ...m, pro: names.get(pro_id) ?? null }));
  const asPro = me.pro ? await proSide() : null;
  // "Would you hire this pro again?": only the client who answered it and NovaFides read that (my_hire_answers, 0109)
  const hires = new Map((await all('reviews', (a, b) => sb.rpc('my_hire_answers').order('booking_id').range(a, b))).map((x: any) => [x.booking_id, x.hire]));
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
  const orders = bookings.map(({ price_usual, price_whole, price_by, pro_id, quote_id, price_estimate, quote, photo, ...o }: any) => ({ job: jobName({ ...o, quote, photo }, 'en', '') || null, ...o, ...endOf({ ...o, pro_id }), ...(price_usual && !quote_id && price_estimate != null
    ? { price_estimate: null, price_note: 'The pro had set no price for this job.' }
    : { price_estimate, ...unitOf({ ...o, price_usual, price_whole, price_by, pro_id, quote_id, price_estimate, photo }, 'Shown when you asked: it was the price of another technician.'), quote_id }) }));
  // Reports about a chat: only the team keeps their words, the one who reported reads what was decided.
  const chatReports = (await each(ids, async (conv) => {
    const { data, error } = await sb.rpc('my_chat_report', { conv }); if (error) incomplete.push('reports_about_chats');
    return ((data ?? []) as any[]).map((x) => ({ chat_id: conv, status: x.status, answer: x.resolution, created_at: x.created_at }));
  })).flat();
  const tr = await getT();
  const out = {
    about: tr('A copy of the data NovaFides keeps about you, made when you asked for it. Dates are in UTC.'),
    not_in_this_file: notInFile(me).map((x) => tr(x)),
    made_at: new Date().toISOString(),
    // lists that could not be read whole this time (download again later): empty when the copy is complete
    incomplete: [...new Set(incomplete)],
    account: { email: me.email, ...(profile ?? {}) },
    orders, job_addresses: addresses.map(({ booking: _, ...a }: any) => a), quotes, bills: invoices, parts_in_my_home: parts.map(({ booking: _, ...x }: any) => x), photos_of_work_at_my_home: homePhotos.map(({ booking: _, ...x }: any) => x),
    chats: await each(convs, async ({ client_id, peer_id, between_pros, client_name, pro_name, company_name, ...c }: any) => ({ ...c,
      i_am: between_pros ? 'colleague' : peer_id ? 'neighbor' : client_id === me.id ? 'client' : 'pro',
      with: peer_id ? await nameOf(client_id === me.id ? peer_id : client_id, 'neighbor_name') : client_id === me.id ? pro_name ?? company_name : client_name, messages: byChat.get(c.id) ?? [] })),
    reports_about_chats: chatReports, reviews: reviews.map((r: any) => (hires.has(r.booking_id) ? { ...r, would_hire_again: hires.get(r.booking_id) } : r)), reports_about_reviews: reviewReports, jobs_before_novafides: outside, shared_projects: projects, requests_from_photos_and_posts: wanted, passed_to_another_pro: passed,
    likes, helpful_votes: [...helpReviews, ...helpAnswers, ...helpTips], trades_i_asked_for: trades, requests_to_an_office: officeAsks, teams: teams.map((x: any) => ({ role: x.role, since: x.created_at, company: x.company?.name ?? null })),
    ...(ownedIds.length ? { my_companies: companyPages.map(({ id, owner_id: _, ...c }: any) => ({ ...c, office_phone: companyPhones.find((x: any) => x.company_id === id)?.office_phone ?? null, refusals: companyRefusals.filter((x: any) => x.company_id === id).map(({ company_id: _c, ...x }: any) => x) })) } : {}),
    saved_pros: saves, shared_lists: lists, reminders, notifications: notes,
    problem_reports: problems, problem_reports_about_my_orders: aboutMine.map(({ booking: _, ...x }: any) => x), questions, comments, neighbor_settings: neighbor[0] ?? null, questions_to_neighbors: asks, recommendations_to_neighbors: recs, saved_searches: searches, blocked_people: blocked, removed_records: removed,
    ...(me.pro ? { as_a_pro: asPro, posts, answers, lounge_posts: lounge, lounge_replies: replies, friends, useful_pros: useful, job_invites: invites,
      personal_link: link?.data?.[0] ? `${SITE}/join/by/${link.data[0].code}` : null } : {}),
  };
  return new NextResponse(JSON.stringify(out, null, 2), { headers: {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'Content-Disposition': `attachment; filename="novafides-my-data-${pacificToday()}.json"`,
  } });

  /** The pro's work: the page as it stands, prices, hours, visits, quotes, bills, reviews about them and what they keep for
   *  themselves. A client stands here by the name the site shows ("Ken T."), without the phone and the address. */
  async function proSide() {
    const id = me!.id;
    const [page, priv, phone, handles, services, jobs, hours, busy, photos] = await Promise.all([
      all('my_page', (a, b) => sb.from('pros').select('*, company:companies(name, slug)').eq('id', id).order('id').range(a, b)),
      all('my_page', (a, b) => sb.from('pro_private').select('card_phone, busy_ics_url, busy_synced_at').eq('pro_id', id).order('pro_id').range(a, b)),
      all('my_page', (a, b) => sb.from('pro_client_phone').select('phone').eq('pro_id', id).order('pro_id').range(a, b)),
      own('my_page', 'pro_handles', 'handle, created_at', 'pro_id', 'handle'),
      all('services', (a, b) => sb.from('pro_services').select('service_id, price, active, needs_approval, service:services(name)').eq('pro_id', id).order('service_id').range(a, b)),
      own('own_services', 'pro_custom_services', 'name, category, price, needs_approval, created_at', 'pro_id'),
      own('working_hours', 'availability_rules', 'weekday, start_time, end_time', 'pro_id', 'start_time', 'weekday'),
      own('busy_times', 'pro_busy', 'starts_at, ends_at', 'pro_id', 'id', 'starts_at'),
      own('photos', 'pro_photos', 'id, url, kind, booking_id, title, caption, service_id, price, city, done_month, duration, warranty, permit, materials, public, client_hidden, created_at', 'pro_id'),
    ]);
    const [reported, visits, quotesMade, bills, partsPut, got, replies, before, shown, passedOn] = await Promise.all([
      all('problem_reports_about_my_visits', (a, b) => sb.from('problems').select(REPORT + ', booking:bookings!inner(pro_id)').eq('booking.pro_id', id).neq('reporter_id', id).order('created_at').order('id').range(a, b) as unknown as PromiseLike<Page>),
      own('visits', 'bookings', `id, status, ${JOB_NAME_COLS}, starts_at, hours, price_estimate, price_usual, price_whole, price_by, trip_fee, urgent_fee, quote_id, warranty_days, created_at, on_way_at, started_at, done_at, client_confirmed_at, notes, client_name, company_name`, 'pro_id'),
      own('quotes_i_made', 'quotes', 'id, booking_id, conversation_id, title, lines, total, includes, notes, duration, hours, permit, pro_license, valid_until, version, replaces, status, decline_reason, created_at, decided_at', 'pro_id'),
      own('bills_i_made', 'invoices', 'id, booking_id, number, status, items, tax_rate, subtotal, tax, total, notes, extra, agreed, payment_instructions, cslb_no, issued_at, due_days, sent_as, reminders, reminded_at, auto_remind, client_paid_at, client_paid_how, paid_at, voided_at, created_at, client_name', 'pro_id'),
      own('parts_i_put_in', 'job_parts', 'booking_id, name, brand, part_no, photo_url, created_at', 'pro_id'),
      own('reviews_about_me', 'reviews', 'id, booking_id, author_name, punctuality, workmanship, cleanliness, communication, pricing, overall, body, hidden, hidden_reason, publish_at, created_at', 'pro_id'),
      own('my_replies_to_reviews', 'review_replies', 'review_id, body, publish_at, edited, created_at', 'author_id', 'review_id'),
      own('jobs_before_novafides_about_me', 'outside_reviews', 'id, author_name, rating, job, body, job_year, created_at', 'pro_id'),
      own('projects_clients_showed', 'client_projects', 'id, author_name, body, photos, status, decided_at, created_at', 'pro_id'),
      own('clients_i_passed_on', 'handoffs', 'id, note, status, created_at, answered_at, to:pros!handoffs_to_pro_fkey(display_name)', 'from_pro'),
    ]);
    const [notesKept, ratings, snippets, tips, recommend, recommended, votes, views, refused, plans] = await Promise.all([
      own('my_notes_about_clients', 'pro_client_notes', 'client_id, note, updated_at', 'pro_id', 'client_id', 'updated_at'),
      own('my_ratings_of_clients', 'client_ratings', 'booking_id, agreements, access, payment, created_at', 'pro_id', 'booking_id'),
      own('my_ready_replies', 'pro_snippets', 'body, created_at', 'pro_id'),
      own('my_tips', 'pro_tips', 'kind, name, place, note, url, created_at', 'pro_id'),
      own('recommendations', 'pro_recommendations', 'note, created_at, pro:pros!pro_recommendations_colleague_id_fkey(display_name, slug)', 'pro_id', 'colleague_id'),
      own('recommendations', 'pro_recommendations', 'note, created_at, by:pros!pro_recommendations_pro_id_fkey(display_name, slug)', 'colleague_id', 'pro_id'),
      own('lounge_votes', 'lounge_votes', 'post_id, created_at', 'pro_id', 'post_id'),
      own('views_of_my_page', 'pro_views', 'day, views', 'pro_id', 'day', 'day'),
      own('refusals', 'refusals', 'reason, at, again_at, again_words, asked_at', 'pro_id', 'id', 'at'),
      own('plans', 'subscriptions', 'plan, status, current_period_end, created_at', 'pro_id'),
    ]);
    const { is_demo: _d, founding_pro: _f, ...pageRow } = page[0] ?? {};
    return {
      page: page[0] ? { ...pageRow, short_addresses: handles, phone_on_the_business_card: priv[0]?.card_phone ?? null, phone_for_my_clients: phone[0]?.phone ?? null, my_other_calendar: priv[0]?.busy_ics_url ?? null } : null,
      services: services.map(({ service, ...x }: any) => ({ name: service?.name ?? null, ...x })), own_services: jobs, working_hours: hours, busy_times: busy, photos,
      visits: visits.map(({ price_usual, price_whole, price_by, price_estimate, quote, photo, notes, ...v }: any) => ({ job: jobName({ ...v, quote, photo }, 'en', '') || null, ...v, price_estimate: price_usual && !v.quote_id ? null : price_estimate, ...unitOf({ ...v, price_usual, price_whole, price_by, pro_id: me!.id, price_estimate, photo }, 'Shown to the client when asking: it was the price of another technician.'), what_the_client_wrote: phoneOfNotes(notes).text || null })),
      problem_reports_about_my_visits: reported.map(({ booking: _, ...x }: any) => x), quotes_i_made: quotesMade, bills_i_made: bills.map(({ sent_as, ...x }: any) => ({ ...x, sent_as: sent_as && { ...sent_as, address: undefined } })), parts_i_put_in: partsPut,
      reviews_about_me: got, my_replies_to_reviews: replies, jobs_before_novafides_about_me: before, projects_clients_showed: shown, clients_i_passed_on: passedOn,
      my_notes_about_clients: await each(notesKept, async (x: any) => ({ client: await nameOf(x.client_id), note: x.note, updated_at: x.updated_at })), my_ratings_of_clients: ratings, my_ready_replies: snippets, my_tips: tips,
      recommendations: { i_recommend: recommend, recommend_me: recommended }, lounge_votes: votes, views_of_my_page: views, refusals: refused, plans,
    };
  }
}
