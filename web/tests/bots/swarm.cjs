#!/usr/bin/env node
/* NovaFides bot swarm: 100 pros and 100 clients use the site through a real browser, the way people do,
 * and talk to each other: clients ask and book, pros answer, quote and do the jobs, clients confirm and review;
 * pros talk in the Lounge, add friends and "Pros I need", send each other photos, pros and requests for help on a job, share
 * photos for friends only and tips on stores and tools; clients answer each other's questions, meet neighbors and send them pros.
 * Every bot also wanders the site, presses buttons and fills forms with odd input. Everything that breaks,
 * does nothing, is slow, sticks out of a phone screen or is left untranslated is written down in a report.
 * On every kind of page an inspector (inspect.cjs) also checks covered, small or crowded buttons, cut text, contrast and jumps.
 *
 * ONLY for the local copy (tests/e2e/local-stack.sh + `next start`): it refuses to run against the live site.
 *   node tests/bots/swarm.cjs seed     create the bot accounts (needs KEYS=<stack>/keys.env)
 *   node tests/bots/swarm.cjs run      play ROUNDS rounds (each bot takes a turn per round), then write the report
 *   node tests/bots/swarm.cjs sweep    inspector bots only look: guest, busiest client and pro, phone and computer, 3 languages
 *   node tests/bots/swarm.cjs report   rebuild report.html from the saved findings
 * Env: BASE (http://localhost:3100), SB_URL (http://localhost:54321), PROS=100, CLIENTS=100, CONC=8, ROUNDS=6, OUT=tests/bots/out
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const P = require('./people.cjs');
const { INIT: INSPECT_INIT, inspectPage } = require('./inspect.cjs');
const { nestErrors } = require('./nesting.cjs');
let htmlN = 0;
const { pick, chance } = P;

const WEB = path.resolve(__dirname, '../..');
const BASE = (process.env.BASE || 'http://localhost:3100').replace(/\/$/, '');
const SB = (process.env.SB_URL || 'http://localhost:54321').replace(/\/$/, '');
const OUT = path.resolve(process.env.OUT || path.join(__dirname, 'out'));
const N_PRO = Number(process.env.PROS || 100), N_CLI = Number(process.env.CLIENTS || 100);
const CONC = Number(process.env.CONC || 8), ROUNDS = Number(process.env.ROUNDS || 6);
const TURN_MS = Number(process.env.TURN_MS || 240000), SLOW_MS = Number(process.env.SLOW_MS || 6000);
const PW = 'bot-swarm-Pass-2026';

// ───────── safety: never touch the live site or the live database ─────────
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
function guard() {
  const envFile = path.join(WEB, '.env.local');
  const built = fs.existsSync(envFile) ? (fs.readFileSync(envFile, 'utf8').match(/^NEXT_PUBLIC_SUPABASE_URL=(.*)$/m) || [])[1] : '';
  for (const [k, v] of [['BASE', BASE], ['SB_URL', SB], ['NEXT_PUBLIC_SUPABASE_URL in .env.local', (built || '').trim()]]) {
    if (!LOCAL.test(v)) { console.error(`Refusing to run: ${k} is ${v || 'empty'}. The bots work only with the local copy, never with the live site.`); process.exit(1); }
  }
}

const sql = (q) => execFileSync('psql', ['-h', '127.0.0.1', '-U', 'postgres', '-tA', '-v', 'ON_ERROR_STOP=1', '-c', q], { env: { ...process.env, PGPASSWORD: 'postgres' } }).toString().trim();
const sqlFile = (f) => execFileSync('psql', ['-h', '127.0.0.1', '-U', 'postgres', '-q', '-v', 'ON_ERROR_STOP=1', '-f', f], { env: { ...process.env, PGPASSWORD: 'postgres' } });
const q$ = (s) => (s == null ? 'null' : `'${String(s).replace(/'/g, "''")}'`);
function keys() {
  const f = process.env.KEYS || path.join(OUT, 'keys.env');
  if (!fs.existsSync(f)) { console.error('Set KEYS to the keys.env written by tests/e2e/local-stack.sh'); process.exit(1); }
  return Object.fromEntries(fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
}
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const it = items[i++]; try { await fn(it); } catch (e) { console.log('  worker:', e.message.split('\n')[0]); } } }));
}
const shuffle = (a) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ───────── seed: accounts, pro profiles, prices, hours ─────────
function cities() {
  const s = fs.readFileSync(path.join(WEB, 'lib/areas.ts'), 'utf8'); const out = [];
  for (const m of s.matchAll(/\{ name: '([^']+)', lat: ([\d.-]+), lon: ([\d.-]+) \}/g)) out.push({ name: m[1], lat: +m[2], lon: +m[3] });
  return out;
}
async function seed() {
  guard(); fs.mkdirSync(OUT, { recursive: true });
  const { SERVICE } = keys();
  const legal = (fs.readFileSync(path.join(WEB, 'lib/legal-short.ts'), 'utf8').match(/LEGAL_VERSION = '([^']+)'/) || [])[1];
  const C = cities(); const used = new Set(); const bots = [];
  const TRADES = [...Array(35).fill('plumbing'), ...Array(25).fill('electrical'), ...Array(30).fill('handyman'), ...Array(10).fill('construction')];
  for (let i = 0; i < N_PRO + N_CLI; i++) {
    const role = i < N_PRO ? 'pro' : 'client';
    let name; do { name = `${pick(P.FIRST)} ${pick(P.LAST)}`; } while (used.has(name)); used.add(name);
    const city = pick(C.slice(0, 30));
    bots.push({ n: i, role, name, email: `${role}${i}@bots.local`, city: city.name, lat: city.lat, lon: city.lon,
      lang: chance(role === 'pro' ? 0.2 : 0.3) ? 'ru' : chance(0.25) ? 'es' : 'en', mobile: chance(0.55),
      trade: role === 'pro' ? TRADES[Math.floor((i / N_PRO) * TRADES.length)] : pick(['plumbing', 'plumbing', 'electrical', 'handyman', 'handyman', 'construction']),
      lazy: chance(0.12), edgy: chance(0.15), licensed: role === 'pro' && chance(0.35),
      slug: role === 'pro' ? `${name.toLowerCase().replace(/[^a-z]+/g, '-')}-${i}` : null });
  }
  await pool(bots, 10, async (b) => {
    const r = await fetch(`${SB}/auth/v1/admin/users`, { method: 'POST', headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: b.email, password: PW, email_confirm: true, user_metadata: { full_name: b.name, role: b.role, terms_version: legal } }) });
    const j = await r.json();
    b.id = j.id || sql(`select id from auth.users where email = ${q$(b.email)}`);
    if (!b.id) throw new Error(`could not create ${b.email}: ${JSON.stringify(j).slice(0, 200)}`);
  });
  let s = 'begin;\n';
  for (const b of bots.filter((x) => x.role === 'pro')) {
    const langs = ['English', ...(b.lang === 'ru' ? ['Russian'] : b.lang === 'es' ? ['Spanish'] : [])];
    s += `insert into public.pros (id, slug, display_name, trade, years_exp, area, bio, languages, status, id_verified, insured, base_lat, base_lng, service_radius_mi, license_no, license_status, license_checked_at, urgent_ok, urgent_fee, response_minutes)
values (${q$(b.id)}, ${q$(b.slug)}, ${q$(b.name)}, ${q$(b.trade)}, ${3 + (b.n % 25)}, ${q$(b.city)}, ${q$(pick(P.PRO_BIO[b.trade]))}, array[${langs.map(q$).join(',')}], 'verified', true, ${chance(0.6)},
  ${b.lat}, ${b.lon}, ${15 + (b.n % 4) * 10}, ${b.licensed ? q$(String(100000 + b.n * 7919 % 899999)) : 'null'}, ${b.licensed ? "'verified', now()" : "'none', null"}, ${chance(0.3)}, 75, ${pick([15, 30, 60, 120])});
insert into public.pro_services (pro_id, service_id, price, active) select ${q$(b.id)}, id, round((price_low + random() * (coalesce(price_high, price_low) - price_low)) / 5) * 5, true
  from public.services where trade = ${q$(b.trade)} and not is_custom ${b.licensed ? '' : 'and not needs_permit and coalesce(price_high, price_low) < 1000'} order by random() limit ${4 + (b.n % 5)};
insert into public.availability_rules (pro_id, weekday, start_time, end_time) select ${q$(b.id)}, d, '08:00', '18:00' from generate_series(1, 6) d;\n`;
  }
  s += 'commit;\n';
  fs.writeFileSync(path.join(OUT, 'seed.sql'), s); sqlFile(path.join(OUT, 'seed.sql'));
  fs.writeFileSync(path.join(OUT, 'bots.json'), JSON.stringify(bots, null, 1));
  console.log(`seeded ${bots.filter((b) => b.role === 'pro').length} pros and ${bots.filter((b) => b.role === 'client').length} clients; ${sql("select count(*) from pro_services")} prices`);
}

// ───────── translations: bots that use the site in Russian or Spanish look for the translated button ─────────
let DICT = null;
function dict() {
  if (DICT) return DICT;
  const read = (lang) => fs.readFileSync(path.join(WEB, `lib/i18n-${lang}.ts`), 'utf8');
  const parse = (t) => { const m = {}; for (const l of t.split('\n')) { const x = l.match(/^("(?:[^"\\]|\\.)*"):\s*("(?:[^"\\]|\\.)*"),?\s*$/); if (x) try { m[JSON.parse(x[1])] = JSON.parse(x[2]); } catch { /* skip */ } } return m; };
  return (DICT = { es: parse(read('es')), ru: parse(read('ru')) });
}
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const tr = (lang, en) => (lang === 'en' ? en : dict()[lang][en] ?? en);
/** A regex that matches the label in the bot's language (and in English, in case the text was never translated). */
const rx = (lang, ...ens) => new RegExp(ens.flatMap((en) => [...new Set([tr(lang, en), en])]).map((t) => esc(t).replace(/\\\{\w+\\\}/g, '.*')).join('|'), 'i');

// ───────── findings ─────────
const SKIP = Symbol('skip');
const FINDINGS = new Map(); const STATS = {}; let shotN = 0; const INSPECTED = new Set(); const PAGES = new Map();
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
let SLUGS = new Set();
function normPath(u) {
  let p = u.startsWith('http') ? (() => { try { const x = new URL(u); return x.pathname + x.search; } catch { return u; } })() : u;
  p = p.replace(UUID, ':id').replace(/=[^&]*/g, '=…');
  return p.split('/').map((seg) => (SLUGS.has(seg) ? ':pro' : seg)).join('/');
}
const normMsg = (m) => String(m).replace(UUID, ':id').replace(/\d+(\.\d+)?/g, '#').replace(/\s+/g, ' ').slice(0, 300);
function addFinding(f) {
  const key = `${f.kind}|${normPath(f.url || '')}|${normMsg(f.msg)}`;
  const g = FINDINGS.get(key) || { kind: f.kind, page: normPath(f.url || ''), msg: normMsg(f.msg), count: 0, bots: new Set(), langs: new Set(), devices: new Set(), examples: [] };
  g.count++; g.bots.add(f.bot); g.langs.add(f.lang); g.devices.add(f.mobile ? 'phone' : 'computer');
  if (g.examples.length < 3) g.examples.push({ bot: f.bot, url: f.url, shot: f.shot || null, html: f.html || null, round: f.round, msg: String(f.msg).slice(0, 400), steps: f.steps || [] });
  FINDINGS.set(key, g);
}
const stat = (label, ok, ms = 0) => { const s = (STATS[label] ||= { ok: 0, fail: 0, ms: 0 }); ok ? s.ok++ : s.fail++; s.ms = (s.ms || 0) + ms; };

const BOT_TEXT = [...Object.values(P.PRO_BIO).flat(), ...P.PRO_REPLY, ...Object.values(P.REVIEW).flat(), ...Object.values(P.LOUNGE).flat(), ...P.ANSWERS, ...P.QUESTIONS.flat(), ...P.EDGE.filter((x) => x.trim().length > 5),
  ...Object.values(P.PROBLEMS).flatMap((x) => Object.values(x).flat()), ...Object.values(P.CLIENT_FOLLOW).flat(), 'Short note from a bot',
  // social steps (pro network, neighbors, tips)
  'Here is how I did it.', 'Booked this week, my colleague is great with this.', 'the pro counter is fast',
  'Before and after, not for clients yet.', 'Busy this week, try next Monday?', 'Did great work for me last month.', 'Fast on tile, fair price', 'Finished a panel upgrade, clean labels on every breaker.', 'Good with panels, call after 5pm', 'Have you seen a valve like this before?', 'Hi neighbor! Who fixed your water heater?', 'Hi! Can you help me with a job next week? Photo attached.', 'I can help, sending you a message.', 'Lasts for years, worth the price.', 'Look at this crack in my ceiling, who can fix it?', 'Look how this panel came out!', 'My go-to pro, fair price.', 'Open early, parking for trucks.', 'Replaced a water heater in ', 'Roofer, ask for the crew lead', 'Sure, I can help on Friday.', 'TV mounted, cables hidden in the wall.', 'Thanks for the tip!', 'Try the supply house on El Camino.', 'Kitchen faucet leaks under the handle', 'Works for me, thanks', 'Need it before Friday', 'Replaced a water heater', 'Finished a panel upgrade', 'TV mounted'];
const IGNORE_CONSOLE = /ERR_TUNNEL|ERR_NAME_NOT_RESOLVED|ERR_INTERNET|ERR_PROXY|Failed to load resource|tile\.openstreetmap|openstreetmap|photon\.komoot|unpkg|cdn\.jsdelivr/i;

class Bot {
  constructor(b, page, round) { this.b = b; this.page = page; this.round = round; this.steps = []; this.L = (...en) => rx(b.lang, ...en); }
  log(s) { this.steps.push(s); fs.appendFileSync(path.join(OUT, 'journal', `${this.b.email}.txt`), `[r${this.round}] ${s}\n`); }
  find(kind, msg, extra = {}) { addFinding({ kind, msg, bot: this.b.email, lang: this.b.lang, mobile: this.b.mobile, url: this.page.url(), round: this.round, steps: this.steps.slice(-6), ...extra }); }
  async shot() {
    if (shotN > 400) return null; const f = `shots/${++shotN}.png`;
    try { await this.page.screenshot({ path: path.join(OUT, f), timeout: 8000 }); return f; } catch { return null; }
  }
  async go(p) {
    const t0 = Date.now(); let resp;
    try { resp = await this.page.goto(BASE + p, { waitUntil: 'domcontentloaded', timeout: 45000 }); }
    catch (e) { this.find('nav_fail', `${normPath(p)}: ${e.message.split('\n')[0]}`); return false; }
    const ms = Date.now() - t0; this.log(`open ${p} (${ms} ms)`);
    if (ms > SLOW_MS) this.find('slow_page', `${normPath(p)} took ${(ms / 1000).toFixed(1)}s`);
    if (resp && resp.status() >= 500) { this.find('server_error', `${resp.status()} on open ${normPath(p)}`, { shot: await this.shot() }); return false; }
    await this.page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
    await this.check(); await this.inspect(); return true;
  }
  /** The inspector looks at each kind of page once per device and language: covered buttons, small or crowded taps, cut text, contrast. */
  async inspect() {
    if (process.env.INSPECT === '0') return;
    const where = normPath(this.page.url()); const dev = this.b.mobile ? 'phone' : 'computer';
    const key = `${where}|${dev}|${this.b.lang}|${this.b.role}`; if (INSPECTED.has(key)) return; INSPECTED.add(key);
    let r; try { r = await inspectPage(this.page, { phone: this.b.mobile, shotPath: shotN < 400 ? path.join(OUT, `shots/${++shotN}.png`) : null }); } catch { return; }
    const pg = PAGES.get(where) || { page: where, phone: 0, computer: 0, controls: 0, looks: 0, kinds: {} }; pg.looks++; pg.controls = Math.max(pg.controls, r.checked);
    for (const f of r.found) { pg[dev]++; pg.kinds[f.kind] = (pg.kinds[f.kind] || 0) + 1; this.find(f.kind, f.msg, { shot: r.shot ? path.relative(OUT, r.shot) : null }); }
    PAGES.set(where, pg);
  }
  /** Looks at the page the way a picky person would: errors on screen, things wider than the phone, broken pictures, English left in a Russian/Spanish page. */
  async check() {
    let r;
    try {
      r = await this.page.evaluate((lang) => {
        // On a phone a too-wide page grows the layout viewport, so innerWidth grows with it: compare with the screen.
        const o = {}; const W = Math.min(window.innerWidth, document.documentElement.clientWidth, screen.width || 1e9); const vis = (e) => e.offsetParent !== null || getComputedStyle(e).position === 'fixed';
        o.overflow = document.documentElement.scrollWidth - W;
        if (o.overflow > 4) { const el = [...document.querySelectorAll('body *')].find((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.right > W + 4 && getComputedStyle(e).position !== 'fixed' && !(() => { for (let a = e.parentElement; a; a = a.parentElement) if (/hidden|auto|scroll|clip/.test(getComputedStyle(a).overflowX)) return true; return false; })(); });
          o.overEl = el ? el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.') : '') + ' “' + (el.innerText || '').trim().slice(0, 40) + '”' : ''; }
        o.errs = [...document.querySelectorAll('.err')].filter((e) => vis(e) && e.textContent.trim()).map((e) => e.textContent.trim().slice(0, 200));
        o.broken = [...document.images].filter((i) => i.complete && i.naturalWidth === 0 && i.src && i.src.startsWith(location.origin)).map((i) => i.getAttribute('src').slice(0, 120));
        const txt = document.body ? document.body.innerText : '';
        o.crash = /Application error|Unhandled Runtime Error|Internal Server Error|server-side exception/.test(txt) ? txt.slice(0, 200) : '';
        o.raw = (txt.match(/\b(undefined|NaN|null|\[object Object\]|Invalid Date)\b/g) || []).slice(0, 3);
        o.rawKey = (txt.match(/\{(name|n|count|price|fee|date)\}/g) || []).slice(0, 3);
        if (lang !== 'en') {
          const own = lang === 'ru' ? /[а-яё]/i : /[áéíóúñ¿¡]|\b(el|la|los|las|de|del|que|y|en|su|para|con|por|un|una|es|no|sus|mis|al)\b/i;
          const eng = /\b(the|your|you|and|with|for|this|from|to|of|is|are|not|on|in|my|now|here|what|how|will|can|be)\b/gi;
          const skip = '.post, .msg, .bubble, .cmt, .lpost p, .review, .rv, .bio, .quote, code, .reply, .q-body, .ans, [data-user], [lang="en"]:not(html)';
          o.untr = [...new Set([...document.querySelectorAll('button, label, summary, h1, h2, h3, .eyebrow, th, a.btn, .chip, .note, legend, .mu, p')]
            .filter((e) => vis(e) && !e.closest(skip)).map((e) => (e.innerText || '').trim().split('\n')[0])
            .filter((s) => s.length > 6 && s.length < 140 && !own.test(s) && (s.match(eng) || []).length >= 2))].slice(0, 4);
        }
        if (W < 500) o.tiny = [...document.querySelectorAll('main a, main button, main select, main input[type=checkbox], main input[type=radio]')].map((e) => (e.matches('input') && e.closest('label') ? e.closest('label') : e)).filter((e) => { const b = e.getBoundingClientRect(); return e.offsetParent && b.width > 0 && b.height > 0 && b.height < 22 && !e.closest('p, li, .mu, .xs, .sm, span, .leaflet-control-container'); })
          .slice(0, 2).map((e) => `${e.tagName.toLowerCase()} “${(e.innerText || e.getAttribute('aria-label') || e.name || '').trim().slice(0, 30)}”`);
        return o;
      }, this.b.lang);
    } catch { return; }
    if (r.crash) this.find('crash_page', r.crash, { shot: await this.shot() });
    if (r.overflow > 4) this.find('phone_overflow', `page is ${r.overflow}px wider than the screen; first wide element: ${r.overEl}`, { shot: await this.shot() });
    for (const e of r.errs) this.find('error_shown', e, { edge: this.edgeNow });
    for (const i of r.broken) this.find('broken_image', i);
    for (const x of r.raw) this.find('raw_value', `“${x}” shown on the page`, { shot: await this.shot() });
    for (const x of r.rawKey) this.find('raw_value', `template key ${x} shown on the page`);
    for (const x of r.untr || []) if (!BOT_TEXT.some((s) => x.includes(s.slice(0, 30)))) this.find('untranslated', x);
    for (const x of r.tiny || []) this.find('tiny_tap_target', x);
  }
  /** One named step. A step that cannot be done is the most useful finding: a real person would be stuck there too. */
  async act(label, fn) {
    const t0 = Date.now();
    // A step may return SKIP when there was nothing to do (no friends yet, no free day): not counted either way.
    try { if ((await fn()) === SKIP) return false; this.log(`✓ ${label}`); stat(label, true, Date.now() - t0); return true; }
    catch (e) {
      const lines = e.message.split('\n'); const why = lines.find((l) => /intercepts pointer events|not visible|not enabled|not stable|detached|outside of the viewport/.test(l)) || (/Timeout/.test(lines[0]) ? (lines.filter((l) => /^\s+-/.test(l)).pop() || '') : '');
      const msg = (lines[0] + (why ? ' — ' + why.trim() : '')).replace(/\s+/g, ' ').replace(/<[^>]{60,}>/g, (m) => m.slice(0, 60) + '…>').slice(0, 300);
      this.log(`✗ ${label} — ${msg}`); stat(label, false, Date.now() - t0);
      if (!/Target page, context or browser has been closed/.test(msg)) this.find('stuck', `${label}: ${msg}`, { shot: await this.shot() });
      return false;
    }
  }
  btn(re, scope = 'main') { return this.page.locator(`${scope} button:visible, ${scope} a.btn:visible, ${scope} summary:visible`).filter({ hasText: re }).first(); }
  async has(sel) { return (await this.page.locator(sel).filter({ visible: true }).count()) > 0; }
  // People scroll a button to the middle of the screen before tapping it, clear of the bars fixed at the top and bottom of a phone.
  async click(loc, { wait = 900 } = {}) { await loc.evaluate((e) => e.scrollIntoView({ block: 'center' }), null, { timeout: 6000 }).catch(() => {}); await this.page.waitForTimeout(150); await loc.click({ timeout: 8000 }); await this.page.waitForTimeout(wait); await this.page.waitForLoadState('domcontentloaded').catch(() => {}); }
  text(kind) {
    this.edgeNow = this.b.edgy && chance(0.3);
    if (this.edgeNow) return pick(P.EDGE);
    if (kind === 'problem') return pick(P.PROBLEMS[this.b.trade][this.b.lang] || P.PROBLEMS[this.b.trade].en);
    if (kind === 'follow') return pick(P.CLIENT_FOLLOW[this.b.lang] || P.CLIENT_FOLLOW.en);
    if (kind === 'pro') return pick(P.PRO_REPLY);
    return kind;
  }
}

// ───────── shared steps ─────────
function others(bots, me, role, f = () => true) { return bots.filter((x) => x.role === role && x.id !== me.id && f(x)); }
async function sendInChat(t, body) {
  const box = t.page.locator('textarea[name=body]:visible').last();
  await box.fill(body);
  await t.click(t.page.locator('form:has(textarea[name=body]) button:visible').filter({ hasText: t.L('Send') }).last(), { wait: 1200 });
  if (body.trim() && body.length < 400 && !t.edgeNow) {
    // Under load the refresh can take a few seconds: wait up to 6 s before calling it lost.
    const seen = await t.page.getByText(body.slice(0, 40), { exact: false }).first().waitFor({ state: 'attached', timeout: 6000 }).then(() => true, () => false);
    if (!seen && !(await refused(t))) throw new Error('my message did not appear in the chat within 6 s');
  }
}
// Work photos the bots send in chats and posts (the e2e test photos): IMG_DIR, or ../img next to OUT.
const PHOTOS = (() => { const d = process.env.IMG_DIR || path.join(OUT, '..', 'img'); try { return fs.readdirSync(d).filter((f) => /^w\d*\.jpe?g$/i.test(f)).map((f) => path.join(d, f)); } catch { return []; } })();
/** A chat that says no (colleague chat off, neighbor gone) is an answer, not a stuck step. */
async function refused(t) {
  const e = t.page.locator('form:has(textarea[name=body]) .err, main .err').filter({ visible: true });
  if (!(await e.count())) return false; t.log(`chat said: ${(await e.first().innerText()).trim().slice(0, 120)}`); return true;
}
async function sendPhotoInChat(t, body) {
  if (!PHOTOS.length) return sendInChat(t, body);
  const form = t.page.locator('form:has(textarea[name=body])').last();
  await form.locator('input[type=file]').setInputFiles(pick(PHOTOS));
  await form.locator('input[type=hidden][name=photo_url]').first().waitFor({ state: 'attached', timeout: 20000 }).catch(() => { throw new Error('the photo did not upload within 20 s'); });
  const before = await t.page.locator('img[alt="Photo"]').count();
  await form.locator('textarea[name=body]').fill(body);
  await t.click(form.locator('button:visible').filter({ hasText: t.L('Send') }).last(), { wait: 1500 });
  if (await refused(t)) return;
  const ok = await t.page.waitForFunction((n) => document.querySelectorAll('img[alt="Photo"]').length > n, before, { timeout: 8000 }).then(() => true, () => false);
  if (!ok) throw new Error('my photo did not appear in the chat within 8 s');
}
async function openChatWith(t, slug) {
  if (!(await t.go(`/pro/${slug}`))) throw new Error('profile did not open');
  const b = t.btn(t.L('Message {name}', 'Message', 'Write'), 'body');
  await t.click(b, { wait: 400 }); await t.page.waitForURL(/\/messages\/[0-9a-f-]{36}/, { timeout: 15000 });
}
async function pickTime(t) {
  const day = t.page.locator('.daypick .day:not(:disabled)').filter({ visible: true });
  if (!(await day.count())) return false;
  await t.click(day.nth(Math.floor(Math.random() * Math.min(5, await day.count()))), { wait: 500 });
  const slot = t.page.locator('.daypick .tbtn label').filter({ visible: true });
  if (!(await slot.count())) throw new Error('a day has no times to pick');
  await t.click(slot.nth(Math.floor(Math.random() * (await slot.count()))), { wait: 300 });
  const addr = t.page.locator('input[name=address]:visible');
  if (await addr.count()) {
    await addr.fill(`${10 + Math.floor(Math.random() * 900)} ${pick(['Oak', 'Elm', 'Main', 'Pine', 'Cedar'])} St, ${t.b.city}`);
    const opt = t.page.locator('.addr-list li').first();
    await opt.waitFor({ timeout: 8000 }).then(() => opt.click()).catch(() => { throw new Error('no address suggestions after typing a street'); });
  }
  return true;
}
async function fillForm(t, form) {
  const fields = form.locator('input:visible, textarea:visible, select:visible');
  const n = Math.min(await fields.count(), 15);
  for (let i = 0; i < n; i++) {
    const f = fields.nth(i);
    const [tag, type, name, val] = await f.evaluate((e) => [e.tagName.toLowerCase(), (e.getAttribute('type') || '').toLowerCase(), e.getAttribute('name') || '', e.value]).catch(() => ['', '', '', 'x']);
    if (['hidden', 'submit', 'button', 'file', 'image'].includes(type)) continue;
    try {
      if (tag === 'select') { const opts = await f.locator('option').evaluateAll((os) => os.map((o) => o.value).filter(Boolean)); if (opts.length) await f.selectOption(pick(opts)); continue; }
      if (type === 'checkbox') { if (chance(0.5)) await f.check(); continue; }
      if (type === 'radio') { if (chance(0.4)) await f.check(); continue; }
      if (val) continue;
      const v = type === 'email' || /email/.test(name) ? 'someone@example.com' : type === 'tel' || /phone/.test(name) ? '6505550142' : type === 'number' || /price|amount|fee|min|years/.test(name) ? String(20 + Math.floor(Math.random() * 400))
        : type === 'url' || /yelp|google|thumbtack|link|url/.test(name) ? 'https://www.yelp.com/biz/bot-test' : type === 'date' ? new Date(Date.now() + 864e5 * 3).toISOString().slice(0, 10)
        : type === 'time' ? '10:00' : type === 'datetime-local' ? new Date(Date.now() + 864e5 * 3).toISOString().slice(0, 16) : /zip/.test(name) ? '94401'
        : t.text(pick(['Short note from a bot.', 'Kitchen faucet leaks under the handle.', 'Works for me, thanks!', 'Need it before Friday.']));
      await f.fill(v);
    } catch { /* a field that cannot be filled is not a finding by itself */ }
  }
}
const DENY_BTN = /delete|remove|sign ?out|log ?out|block|report|cancel|withdraw|turn .*off|pause|unpublish|hide|leave|reset|become|switch|english|español|русский|удал|выйти|заблок|отмен|пожал|скры|elimin|bloque|salir|reportar|ocultar|take it back|отозвать|retirar|no, thanks|нет, спасибо/i;
const BROWSER_UI = /print|pdf|share|поделиться|печат|compartir|imprimir|copy|скопир|copiar|qr/i;
const DENY_LINK = /^\/(login|auth|lang|admin|join|invite|api|callback|demo)\b|logout|sign-?out|\.(pdf|ics|csv|xlsx)$/i;
/** Wandering: open a random link, sometimes press a random button (after filling its form). A button that changes nothing is written down.
 *  The four orders and the switch over the list of pros are links that act like buttons: they stay on the page and move the mark
 *  aria-current. They are pressed too; the one that is on already is left alone (pressing it rightly changes nothing). */
async function explore(t, n) {
  for (let i = 0; i < n; i++) {
    const links = await t.page.$$eval('a[href^="/"]', (as) => as.filter((a) => a.offsetParent).map((a) => a.getAttribute('href'))).catch(() => []);
    const ok = links.filter((h) => !DENY_LINK.test(h));
    if (ok.length) await t.go(pick(ok));
    if (!chance(0.6)) continue;
    const btns = t.page.locator('main button:visible, main summary:visible, main .sctl-sort a:not([aria-current]):visible, main .sctl-kind a:not([aria-current]):visible');
    const c = await btns.count(); if (!c) continue;
    const k = Math.floor(Math.random() * c); const btn = btns.nth(k);
    const label = ((await btn.innerText().catch(() => '')) || (await btn.getAttribute('aria-label').catch(() => '')) || '').trim().slice(0, 50);
    if (!label || DENY_BTN.test(label) || BROWSER_UI.test(label) || (await btn.isDisabled().catch(() => true))) continue;
    const form = btn.locator('xpath=ancestor::form[1]');
    if (await form.count()) await fillForm(t, form);
    // Filling the form can change the button (another job → that day is full): check it again before pressing.
    if (!(await btn.isVisible().catch(() => false)) || (await btn.isDisabled().catch(() => true))) continue;
    const sig = () => t.page.evaluate(() => { let h = 0; const x = document.body.innerText; for (let i = 0; i < x.length; i++) h = (h * 31 + x.charCodeAt(i)) | 0; const on = [...document.querySelectorAll('[aria-pressed="true"], [aria-selected="true"], [aria-checked="true"], [aria-expanded="true"], [aria-current="true"], [aria-current="page"], :checked')].map((e) => e.name || e.id || e.textContent.slice(0, 20)).join('|');
      return `${h}:${document.querySelectorAll('*').length}:${document.querySelectorAll('[open]').length}:${on}:${scrollY > 0 ? Math.round(scrollY / 50) : 0}:${location.href}`; }).catch(() => 'x');
    const before = await sig();
    await t.act(`press “${label}”`, async () => {
      await btn.evaluate((e) => e.scrollIntoView({ block: 'center' })).catch(() => {}); await btn.click({ timeout: 6000 }); await t.page.waitForTimeout(600); await t.page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}); await t.page.waitForTimeout(600);
      const after = await sig();
      if (after === before && !(await btn.evaluate((e) => e.type === 'submit' && e.form && !e.form.checkValidity()).catch(() => false))) t.find('no_effect', `“${label}” changed nothing`);
    });
    await t.check();
  }
}

// ───────── clients ─────────
/** The three ways from the home page to a list of pros: words in the search box, the tile of a trade, a thing in the house. */
async function fromHome(t) {
  await t.go('/');
  const way = pick(['words', 'words', 'trade', 'house']); let what = '';
  const ok = await t.act(`from home to the list: ${way}`, async () => {
    if (way === 'words') {
      what = pick(P.SEARCH[t.b.trade]); await t.page.fill('form.sbox input[name=q]', what);
      await t.click(t.page.locator('form.sbox button.sbox-go'), { wait: 300 });
    } else if (way === 'trade') {
      what = t.b.trade; await t.click(t.page.locator(`.tstart-row a.tstart-t[href*="trade=${what}"]:visible`).first(), { wait: 300 });
    } else {
      // a thing by its word (on the picture of a phone, under it on a computer), then a row: what to replace or what is wrong
      const things = t.page.locator('section.house a[data-h]:visible'); const n = await things.count(); if (!n) throw new Error('the house shows nothing to tap');
      const one = things.nth(Math.floor(Math.random() * n)); what = await one.getAttribute('data-h');
      // before the picture's script is there the same words are plain links to a page with the same rows
      await t.click(one, { wait: 700 });
      const rows = t.page.locator('.hs-pane .hs-row[data-p]:visible, .hs-nojs details summary:visible'); await rows.first().waitFor({ timeout: 10000 });
      await t.click(rows.nth(Math.floor(Math.random() * (await rows.count()))), { wait: 300 });
      if (new URL(t.page.url()).pathname === '/search') throw new Error('A problem opened search without showing its preview');
      const results = t.page.locator('.hs-pane .hs-results[href]:visible, .hs-nojs details[open] a:visible');
      await results.first().waitFor({ timeout: 10000 });
      await t.click(results.first(), { wait: 300 });
    }
    await t.page.waitForURL(/\/search\?/, { timeout: 15000 }); await t.page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
  });
  await t.check(); await t.inspect();
  return { ok, what };
}
/** What people do with the list: another order, only companies or only independent pros. The mark (aria-current) must follow the tap. */
async function useList(t) {
  if (chance(0.5)) await t.act('change the order of the list', async () => {
    const free = t.page.locator('.sctl-sort a.chip:not([aria-current]):visible'); const n = await free.count();
    if (!n) return SKIP; // one line or none: there is nothing to put first
    const one = free.nth(Math.floor(Math.random() * n)); const label = (await one.locator('span').first().innerText()).trim();
    await t.click(one, { wait: 300 });
    // "Nearest" first asks for the place when the site does not know it
    const ask = t.page.locator('form.where1.asked:visible');
    if (await ask.count()) { await ask.locator('input[name=loc]').fill(t.b.city); await t.click(ask.locator('button'), { wait: 300 }); }
    await t.page.waitForFunction((l) => document.querySelector('.sctl-sort a.chip[aria-current="true"] > span')?.textContent.trim() === l, label, { timeout: 12000 })
      .catch(() => { throw new Error(`“${label}” was pressed, but it is not the marked order`); });
  });
  if (chance(0.35)) await t.act('only companies or only independent pros', async () => {
    const free = t.page.locator('.sctl-kind a:not([aria-current]):visible'); const n = await free.count(); if (!n) return SKIP;
    const one = free.nth(Math.floor(Math.random() * n)); const kind = /[?&]f=([^&]*,|[^&]*%2C)?co\b/.test(await one.getAttribute('href')) ? 'co' : /[?&]f=([^&]*,|[^&]*%2C)?solo\b/.test(await one.getAttribute('href')) ? 'pro' : '';
    await t.click(one, { wait: 300 });
    await t.page.waitForFunction((k) => { const l = [...document.querySelectorAll('.list .pc-wrap')]; return l.length > 0 && (!k || l.every((e) => e.dataset.kind === k)); }, kind, { timeout: 12000 })
      .catch(() => { throw new Error(`the switch was pressed (${kind || 'all'}), but the list does not follow it`); });
  });
}
async function findPros(t) {
  const { ok, what: q } = await fromHome(t);
  if (!ok) return [];
  await useList(t);
  const hrefs = await t.page.$$eval('a[href]', (as) => as.map((a) => a.getAttribute('href'))).catch(() => []);
  const found = [...new Set(hrefs.map((h) => h.split('?')[0].split('/').filter(Boolean)).map((s) => (s[0] === 'pro' ? s[1] : s.length === 1 ? s[0] : '')).filter((s) => SLUGS.has(s)))];
  t.log(`search “${q}” → ${found.length} bot pros`);
  if (!found.length) t.find('empty_search', `search “${q}” showed none of the ${SLUGS.size} pros`, { shot: await t.shot() });
  for (const slug of found.slice(0, 1 + Math.floor(Math.random() * 3))) {
    await t.go(`/pro/${slug}`);
    if (chance(0.35)) await t.act('save a pro', async () => {
      const btn = t.page.locator('button[aria-pressed=false]:visible').filter({ hasText: t.L('Save') }).first();
      if (!(await btn.count())) return SKIP; // saved in an earlier round
      await t.click(btn);
    });
  }
  return found;
}
async function clientContact(t, bots, found) {
  const fit = others(bots, t.b, 'pro', (x) => x.trade === t.b.trade);
  const target = found.length && chance(0.7) ? bots.find((x) => x.slug === pick(found)) : pick(fit.length ? fit : others(bots, t.b, 'pro'));
  if (!target) return;
  if (chance(0.55)) {
    await t.act('message a pro', async () => { await openChatWith(t, target.slug); await (chance(0.3) ? sendPhotoInChat(t, t.text('problem')) : sendInChat(t, t.text('problem'))); });
  } else {
    await t.act('send a booking request', async () => {
      if (!(await t.go(`/book?pro=${target.slug}`))) throw new Error('booking page did not open');
      const svc = t.page.locator('select[name=svc]:visible');
      if (await svc.count()) { const opts = await svc.locator('option').evaluateAll((os) => os.map((o) => o.value).filter((v) => v && v !== '__other')); if (opts.length) await svc.selectOption(pick(opts)); await t.page.waitForTimeout(400); }
      if (await t.has('.paused-book')) { t.log('this pro is not taking new jobs: the page says so and offers another pro'); return SKIP; }
      if (!(await pickTime(t))) throw new Error('no free day to pick');
      const notes = t.page.locator('textarea[name=notes]:visible'); if (await notes.count()) await notes.fill(t.text('problem'));
      const send = t.btn(t.L('Send booking request'));
      if (await send.isDisabled()) throw new Error('“Send booking request” stays disabled after day, time and address are chosen');
      await t.click(send, { wait: 500 }); await t.page.waitForURL(/\/orders\/[0-9a-f-]{36}/, { timeout: 20000 });
    });
  }
}
async function clientInbox(t) {
  await t.go('/messages');
  const chats = await t.page.$$eval('a[href^="/messages/"]', (as) => [...new Set(as.map((a) => a.getAttribute('href').split('?')[0]))]).catch(() => []);
  for (const c of shuffle(chats).slice(0, 3)) {
    await t.go(c);
    if (await t.has('.card.handoff')) {
      const yes = chance(0.7);
      await t.act(yes ? 'agree to be passed to a colleague' : 'say no to a colleague', async () => { await t.click(t.btn(yes ? t.L('Yes, open a chat with {name}') : t.L('No, thanks'))); });
      continue;
    }
    const accept = t.btn(t.L('Accept quote'));
    if (await accept.count() && chance(0.7)) {
      await t.act('accept a quote and pick a time', async () => {
        await t.click(accept, { wait: 500 }); await t.click(t.btn(t.L('Yes, accept')), { wait: 500 }); await t.page.waitForURL(/\/orders\//, { timeout: 15000 });
        if (await pickTime(t)) await t.click(t.btn(t.L('Send time to the pro', 'Pick a time', 'Send booking request')), { wait: 1200 });
      });
      continue;
    }
    if (chance(0.5)) await t.act('reply in a chat', () => sendInChat(t, t.text('follow')));
  }
}
async function clientOrders(t) {
  await t.go('/orders');
  const orders = await t.page.$$eval('a[href^="/orders/"]', (as) => [...new Set(as.map((a) => a.getAttribute('href').split('?')[0]))]).catch(() => []);
  for (const o of shuffle(orders).slice(0, 4)) {
    await t.go(o);
    if (await t.has('.daypick .day')) await t.act('pick a time for an accepted quote', async () => { if (await pickTime(t)) await t.click(t.btn(t.L('Send time to the pro', 'Pick a time')), { wait: 1200 }); });
    const done = t.btn(t.L('Confirm the job is complete'));
    if (await done.count()) {
      if (chance(0.88)) await t.act('confirm the job is complete', () => t.click(done, { wait: 1200 }));
      else await t.act('report a problem', async () => {
        await t.click(t.btn(t.L('Report a problem')), { wait: 300 });
        const kind = t.page.locator('details[open] select[name=kind], select[name=kind]').filter({ visible: true }).first(); if (await kind.count()) await kind.selectOption({ index: 1 });
        await t.page.locator('details[open] textarea[name=body]:visible').first().fill('The leak came back the next day.');
        await t.click(t.btn(t.L('Send to NovaFides')), { wait: 1200 });
      });
    }
    // five stars, each a radio button inside its label; the office of a company has a second, optional row
    if (await t.has('.quick-review .star-pick label')) {
      const mood = chance(0.7) ? 'good' : chance(0.6) ? 'mid' : 'bad';
      await t.act('leave a review', async () => {
        await t.click(t.page.locator('.quick-review .star-pick').first().locator('label').nth(mood === 'good' ? 4 : mood === 'mid' ? 2 : 0), { wait: 300 });
        const body = t.page.locator('.quick-review textarea:visible'); if (await body.count()) await body.fill(pick(P.REVIEW[mood]));
        await t.click(t.btn(t.L('Post review')), { wait: 1200 });
      });
    }
  }
}
async function clientSocial(t, bots, round) {
  if (chance(0.25)) {
    if (round <= 2 && chance(0.5)) {
      const [title, body, trade] = pick(P.QUESTIONS);
      await t.act('ask the pros a question', async () => {
        await t.go('/questions'); if (!(await t.has('input[name=title]'))) await t.click(t.page.locator('details.askbox > summary'), { wait: 300 });
        await t.page.fill('input[name=title]', `${title} (${t.b.city})`); await t.page.fill('.askbox textarea[name=body], textarea[name=body]', body);
        const sel = t.page.locator('select[name=trade]:visible'); if (await sel.count()) await sel.selectOption(trade);
        await t.click(t.btn(t.L('Post the question')), { wait: 500 }); await t.page.waitForURL(/questions\/[0-9a-f-]{36}/, { timeout: 15000 });
      });
    } else await readQuestions(t);
  }
  if (chance(0.25)) {
    await t.go('/neighbors');
    const open = t.page.locator('input[name=open]:visible');
    if (await open.count() && !(await open.isChecked())) {
      await t.act('join neighbors', async () => {
        await open.check(); const city = t.page.locator('select[name=city]:visible'); if (await city.count()) await city.selectOption(t.b.city).catch(() => city.selectOption({ index: 1 }));
        const scope = t.page.locator('input[name=scope]:visible'); if (await scope.count()) await scope.nth(Math.floor(Math.random() * (await scope.count()))).check();
        await t.click(t.btn(t.L('Save')), { wait: 1200 });
      });
    } else {
      const msg = t.page.locator('.card.bk button:visible').filter({ hasText: t.L('Message') });
      if (await msg.count()) await t.act('message a neighbor', async () => { await t.click(msg.nth(Math.floor(Math.random() * (await msg.count()))), { wait: 400 }); await t.page.waitForURL(/messages\//, { timeout: 15000 }); const say = t.text(pick(['Hi neighbor! Who fixed your water heater?', 'Привет, сосед! Кого посоветуете из сантехников?', 'Hola vecino, ¿a quién recomiendas?', 'Look at this crack in my ceiling, who can fix it?'])); await (chance(0.35) ? sendPhotoInChat(t, say) : sendInChat(t, say)); });
    }
  }
  if (chance(0.25)) {
    await t.go('/feed');
    const like = t.page.locator('.post button[aria-label=Like][aria-pressed=false]').filter({ visible: true });
    const nl = await like.count(); if (nl) await t.act('like a post', () => t.click(like.nth(Math.floor(Math.random() * Math.min(5, nl))), { wait: 700 }));
    const cmt = t.page.locator('.post .cmt-form input[name=body]').filter({ visible: true });
    if (await cmt.count() && chance(0.5)) await t.act('comment a post', async () => { const k = Math.floor(Math.random() * Math.min(5, await cmt.count())); await cmt.nth(k).fill(t.text(pick(['Nice clean job!', 'Сколько это стоило?', 'Great work 👍']))); await t.click(t.page.locator('.post .cmt-form button').filter({ visible: true }).nth(k), { wait: 900 }); });
  }
  if (chance(0.18)) await sendProTo(t, bots);
  if (chance(0.12)) await t.act('share my pros by link', async () => {
    await t.go('/my-pros'); const mk = t.btn(t.L('Create a link'));
    if (await mk.count()) { await t.click(mk, { wait: 1200 }); }
    const code = t.page.locator('.share-list code'); if (await code.count()) { const link = (await code.innerText()).trim(); t.b.shared = link; await t.go('/' + link.split('/').slice(1).join('/')); }
  });
}
/** "Send to a friend" on a pro page: a pro goes to a friend, a pro I need or a neighbor, as a chat message with a link. */
async function sendProTo(t, bots) {
  const c = pick(others(bots, t.b, 'pro'));
  await t.act('send a pro to a friend', async () => {
    await t.go(`/pro/${c.slug}`);
    const sum = t.page.locator('details.send-pro > summary');
    if (!(await sum.count())) throw new Error('no “Send to a friend” on a pro page');
    await t.click(sum, { wait: 300 });
    const sel = t.page.locator('details.send-pro select[name=to]');
    if (!(await sel.count())) { t.log('nobody to send to yet'); return SKIP; }
    const opts = await sel.locator('option').evaluateAll((os) => os.map((o) => o.value).filter(Boolean));
    if (!opts.length) throw new Error('the “Who gets it” list is empty');
    await sel.selectOption(pick(opts));
    await t.page.fill('details.send-pro input[name=note]', pick(['My go-to pro, fair price.', 'Did great work for me last month.', 'Рекомендую, работает аккуратно.', 'Muy recomendado, puntual.']));
    await t.click(t.btn(t.L('Send in a chat'), 'details.send-pro'), { wait: 800 });
    // Either the chat opens or the form says why not (a refusal with a clear reason is the site working).
    await Promise.race([t.page.waitForURL(/\/messages\/[0-9a-f-]{36}/, { timeout: 15000 }), t.page.locator('details.send-pro .err').first().waitFor({ timeout: 15000 })]).catch(() => {});
    if (await t.has('details.send-pro .err')) { t.log(`send said: ${(await t.page.locator('details.send-pro .err').first().innerText()).trim()}`); return; }
    await t.page.waitForURL(/\/messages\/[0-9a-f-]{36}/, { timeout: 3000 });
    if (!(await t.has('a.chat-link'))) throw new Error('the pro link did not show in the chat');
  });
}
async function readQuestions(t) {
  await t.go('/questions');
  const qs = await t.page.$$eval('a[href^="/questions/"]', (as) => [...new Set(as.map((a) => a.getAttribute('href')))]).catch(() => []);
  if (qs.length) await t.go(pick(qs.slice(0, 8)));
}
async function answerQuestion(t) {
  await t.go('/questions');
  const qs = await t.page.$$eval('a[href^="/questions/"]', (as) => [...new Set(as.map((a) => a.getAttribute('href')))]).catch(() => []);
  if (!qs.length) return;
  await t.act('answer a question', async () => {
    await t.go(pick(qs.slice(0, 8)));
    const box = t.page.locator('textarea[name=body]:visible').last();
    if (!(await box.count())) throw new Error('no answer box on a question page');
    await box.fill(t.text(pick(P.ANSWERS)));
    await t.click(t.page.locator('form:has(textarea[name=body]) button:visible').last(), { wait: 1200 });
  });
}
async function clientTurn(t, bots, round) {
  await t.go('/');
  const found = round === 1 || chance(0.25) ? await findPros(t) : [];
  if (round === 1 || chance(0.2)) await clientContact(t, bots, found);
  if (round > 1) { await clientInbox(t); await clientOrders(t); }
  await clientSocial(t, bots, round);
  await explore(t, 2 + Math.floor(Math.random() * 3));
}

// ───────── pros ─────────
async function proTurn(t, bots, round) {
  await t.go('/account');
  if (round === 1) {
    for (const c of shuffle(others(bots, t.b, 'pro', (x) => x.city === t.b.city || x.trade === t.b.trade)).slice(0, 2)) {
      await t.act('add a colleague', async () => { await t.go(`/pro/${c.slug}`); await t.click(t.btn(t.L('Add as a friend'), 'body'), { wait: 900 }); });
    }
    if (chance(0.3)) {
      const f = pick(others(bots, t.b, 'pro'));
      await t.act('send a friend request', async () => { await t.go(`/friends?tab=friends&find=${encodeURIComponent(f.name.split(' ')[0])}`); await t.click(t.page.locator('.fr-row:visible button').filter({ hasText: t.L('Add as a friend') }).first()); });
    }
  }
  if (!t.b.lazy || chance(0.25)) { await proInbox(t); await proOrders(t); }
  await proSocial(t, bots, round);
  await proNetwork(t, bots, round);
  await explore(t, 2 + Math.floor(Math.random() * 3));
}
async function proInbox(t) {
  const chats = [];
  for (const shelf of ['new', 'mine']) {
    await t.go(`/messages?shelf=${shelf}`);
    chats.push(...(await t.page.$$eval('a[href^="/messages/"]', (as) => as.map((a) => a.getAttribute('href').split('?')[0])).catch(() => [])));
  }
  for (const c of [...new Set(chats)].slice(0, 5)) {
    await t.go(c);
    const clientChat = await t.btn(t.L('Send a quote')).count();
    await t.act('answer a message', () => sendInChat(t, t.text('pro')));
    if (clientChat && !(await t.has('.quote')) && chance(0.65)) {
      await t.act('send a quote', async () => {
        await t.click(t.btn(t.L('Send a quote')), { wait: 300 });
        const svc = t.page.locator('.quoteform select[name=service]');
        const opts = await svc.locator('option').evaluateAll((os) => os.map((o) => o.value).filter(Boolean)).catch(() => []);
        if (opts.length && chance(0.7)) await svc.selectOption(pick(opts));
        const title = t.page.locator('.quoteform input[name=title]'); if (!(await title.inputValue())) await title.fill('Repair visit');
        const lab = t.page.locator('.quoteform input[name=label]').first(); if (!(await lab.inputValue())) await lab.fill('Labor');
        const amt = t.page.locator('.quoteform input[name=amount]').first(); if (!(await amt.inputValue())) await amt.fill(String(120 + Math.floor(Math.random() * 500)));
        // how long the visit takes (0104): a choice, not a free text any more
        const dur = t.page.locator('.quoteform select[name=hrs]');
        if (await dur.count()) { const hs = await dur.locator('option').evaluateAll((os) => os.map((o) => o.value).filter(Boolean)); if (hs.length) await dur.selectOption(pick(hs.slice(0, 6))); }
        // without a license and without a service that says it, the form asks about a city permit and waits for the answer
        const permit = t.page.locator('.quoteform input[name=permit][value=no]'); if (await permit.count()) await permit.check();
        await t.click(t.btn(t.L('Send quote'), '.quoteform'), { wait: 1500 });
        if (!(await t.has('.quote'))) throw new Error('the quote did not appear in the chat after sending');
      });
    } else if (clientChat && chance(0.12) && (await t.has('#help'))) {
      await t.act('invite a colleague to a job', async () => {
        await t.click(t.page.locator('#help > summary'), { wait: 300 });
        const link = t.page.locator('#help a[href^="/friends/invite"]'); // no link: no license, or the office staffs the jobs, and the box says so
        if (!(await link.count())) { t.log('may not invite anyone to a job'); return SKIP; }
        await t.click(link.first(), { wait: 800 });
        const who = t.page.locator('main select[name=who]');
        if (!(await who.count()) || (await who.locator('option').count()) < 2) { t.log('no friends or Pros I need to invite yet'); return SKIP; }
        await who.selectOption({ index: 1 });
        const day = t.page.locator('main input[name=day]'); if (!(await day.inputValue())) await day.fill(new Date(Date.now() + (2 + Math.floor(Math.random() * 5)) * 864e5).toISOString().slice(0, 10));
        await t.page.fill('main textarea[name=task]', pick(['Bathroom remodel, need an electrician for two hours.', 'Water heater swap, need a second pair of hands.', 'Нужна помощь с плиткой, полдня работы.']));
        await t.page.fill('main input[name=pay]', pick(['$150, paid the same day', '$60 an hour', '200 долларов за утро']));
        const addr = t.page.locator('main input[name=address]'); if (await addr.count()) await addr.fill(`12 Oak St, ${t.b.city}, CA`);
        await t.click(t.btn(t.L('Send the invite')), { wait: 1200 });
        if (await t.has('main .err')) { t.log(`the invite said: ${(await t.page.locator('main .err').first().innerText()).trim()}`); return; }
        await t.page.waitForURL(/\/friends\/job\//, { timeout: 15000 });
      });
    } else if (clientChat && chance(0.06) && (await t.has('.handoff-box'))) {
      await t.act('pass the job to a colleague', async () => {
        await t.click(t.page.locator('.handoff-box summary'), { wait: 300 });
        const sel = t.page.locator('.handoff-box select[name=colleague]');
        if (!(await sel.count())) throw new Error('no colleagues to pick from');
        await sel.selectOption({ index: 1 }); await t.page.fill('.handoff-box textarea[name=note]', 'Booked this week, my colleague is great with this.');
        await t.click(t.btn(t.L('Ask the client'), '.handoff-box'), { wait: 1200 });
      });
    }
  }
}
async function proOrders(t) {
  await t.go('/orders');
  const orders = await t.page.$$eval('a[href^="/orders/"]', (as) => [...new Set(as.map((a) => a.getAttribute('href').split('?')[0]))]).catch(() => []);
  for (const o of shuffle(orders).slice(0, 4)) {
    await t.go(o);
    for (let k = 0; k < 2; k++) {
      const next = t.btn(t.L('Confirm visit', 'On my way', 'Start work', 'Job done'));
      if (!(await next.count())) break;
      const label = (await next.innerText()).trim();
      await t.act(`order: ${label}`, () => t.click(next, { wait: 1200 }));
    }
    if (await t.has('select[name=stars], .rate-client')) await t.act('rate the client', async () => { const s = t.page.locator('select:visible').first(); await s.selectOption({ index: 4 }).catch(() => {}); await t.click(t.btn(t.L('Rate this client', 'Save', 'Post')), { wait: 1000 }); });
  }
  if (chance(0.4)) {
    await t.go('/account/reviews');
    const box = t.page.locator('textarea[name=body]:visible');
    if (await box.count()) await t.act('reply to a review', async () => { await box.first().fill('Thank you! Glad I could help.'); await t.click(t.btn(t.L('Post reply')), { wait: 1200 }); });
  }
}
async function proSocial(t, bots, round) {
  if (chance(0.35)) {
    const kind = pick(['talk', 'talk', 'help', 'handoff', 'idea']);
    await t.act(`lounge post (${kind})`, async () => {
      await t.go(`/lounge${kind === 'idea' ? '?kind=idea' : ''}`);
      await t.page.locator(`input[name=kind][value=${kind}]`).check();
      await t.page.fill('.formcard textarea[name=body]', t.text(pick(P.LOUNGE[kind])));
      await t.click(t.btn(t.L('Post'), '.formcard'), { wait: 1500 });
    });
  }
  if (chance(0.35)) {
    await t.go('/lounge');
    const r = t.page.locator('.lpost .cmt-form input[name=body]').filter({ visible: true });
    if (await r.count()) await t.act('reply in the lounge', async () => { const k = Math.floor(Math.random() * Math.min(6, await r.count())); await r.nth(k).fill(t.text(pick(['I can help, sending you a message.', 'Same here, prices went up 20%.', 'Try the supply house on El Camino.']))); await t.click(t.page.locator('.lpost .cmt-form button').filter({ visible: true }).nth(k), { wait: 1200 }); });
  }
  if (chance(0.3)) {
    await t.go('/lounge?kind=idea');
    const v = t.page.locator('button.vote[aria-pressed=false]').filter({ visible: true });
    const nv = await v.count(); if (nv) await t.act('vote for an idea', () => t.click(v.nth(Math.floor(Math.random() * Math.min(4, nv))), { wait: 1000 }));
  }
  if (chance(0.35)) await answerQuestion(t);
  if (chance(0.3)) {
    await t.go('/friends?tab=friends');
    const acc = t.page.locator('.fr-box').filter({ hasText: t.L('Friend requests') }).locator('.fr-row button:visible');
    if (await acc.count()) await t.act('accept a friend request', () => t.click(acc.first(), { wait: 1000 }));
  }
  if (chance(0.12)) await t.act('post in the feed', async () => {
    await t.go('/feed'); await t.page.fill('textarea[name=body]', t.text(pick(['Replaced a water heater in ' + t.b.city + ' today.', 'Finished a panel upgrade, clean labels on every breaker.', 'TV mounted, cables hidden in the wall.'])));
    await t.click(t.page.locator('form:has(textarea[name=body]) button:visible').filter({ hasText: t.L('Post', 'Publish') }).first(), { wait: 1500 });
  });
}

/** Pro to pro: friends, "Pros I need" kept for later, photos for friends only, help on jobs, advice on stores and tools. */
async function proNetwork(t, bots, round) {
  if (chance(round === 1 ? 0.6 : 0.2)) {
    const c = pick(others(bots, t.b, 'pro', (x) => x.trade !== t.b.trade));
    await t.act('add to Pros I need', async () => {
      await t.go(`/pro/${c.slug}`);
      if (await t.btn(t.L('In my Pros I need'), 'body').count()) { t.log('already in my Pros I need'); return SKIP; }
      const b = t.btn(t.L('Add to Pros I need'), 'body');
      if (!(await b.count())) throw new Error('no “Add to Pros I need” button on another pro’s page');
      await t.click(b, { wait: 300 });
      await t.page.waitForURL(/[?&]helper=1/, { timeout: 15000 }).catch(() => {});
      if (!(await t.btn(t.L('In my Pros I need'), 'body').count())) throw new Error('after adding, the page does not say “In my Pros I need”');
    });
  }
  if (chance(0.35)) {
    await t.go('/friends?tab=helpers');
    const notes = t.page.locator('.fr-note input[name=note]').filter({ visible: true }); const n = await notes.count();
    if (n && chance(0.5)) await t.act('note on a pro I need', async () => {
      const k = Math.floor(Math.random() * n); await notes.nth(k).fill(pick(['Good with panels, call after 5pm', 'Fast on tile, fair price', 'Roofer, ask for the crew lead', 'Хорош по щиткам, звонить после 17']));
      await t.click(t.page.locator('.fr-note').filter({ visible: true }).nth(k).locator('button'), { wait: 300 });
      await t.page.waitForSelector('.fr-note .okmsg', { timeout: 15000 }).catch(() => {});
      if (!(await t.has('.fr-note .okmsg'))) throw new Error('no “Saved” after saving a note');
    });
    const msg = t.page.locator('.fr-helper .fr-row button').filter({ visible: true, hasText: t.L('Message') });
    if (await msg.count() && chance(0.6)) await t.act('ask a pro I need for help', async () => {
      await t.click(msg.nth(Math.floor(Math.random() * (await msg.count()))), { wait: 400 }); await t.page.waitForURL(/\/messages\/[0-9a-f-]{36}/, { timeout: 15000 });
      await sendPhotoInChat(t, pick(['Hi! Can you help me with a job next week? Photo attached.', 'Привет! Поможешь с проводкой на объекте? Фото прикрепил.', 'Hola, ¿me ayudas con un trabajo? Adjunto foto.']));
    });
  }
  if (chance(0.35)) {
    await t.go('/friends?tab=friends');
    const chat = t.page.locator('.fr-box .fr-row button').filter({ visible: true, hasText: '💬' });
    if (await chat.count()) await t.act('message a friend with a photo', async () => {
      await t.click(chat.nth(Math.floor(Math.random() * (await chat.count()))), { wait: 400 }); await t.page.waitForURL(/\/messages\/[0-9a-f-]{36}/, { timeout: 15000 });
      await sendPhotoInChat(t, pick(['Look how this panel came out!', 'Смотри, что сегодня сделали.', 'Mira este trabajo de hoy.', 'Have you seen a valve like this before?']));
    });
  }
  if (chance(0.3)) {
    // Colleague chats: answer what friends and colleagues wrote
    await t.go('/messages?shelf=other');
    const chats = await t.page.$$eval('a[href^="/messages/"]', (as) => as.map((a) => a.getAttribute('href').split('?')[0])).catch(() => []);
    for (const c of shuffle(chats).slice(0, 2)) { await t.go(c); await t.act('answer a colleague', () => (chance(0.3) ? sendPhotoInChat(t, 'Here is how I did it.') : sendInChat(t, pick(['Sure, I can help on Friday.', 'Busy this week, try next Monday?', 'Да, смогу во вторник.', 'Thanks for the tip!'])))); }
  }
  if (chance(0.25)) await sendProTo(t, bots);
  if (chance(0.2)) await t.act('post a photo for friends only', async () => {
    await t.go('/friends');
    const form = t.page.locator('form:has(input[name=audience])').first();
    await form.locator('input[name=audience][value=friends]').check();
    const body = pick(['Job site today, friends only.', 'Before and after, not for clients yet.', 'Фото с объекта, только для друзей.']) + ' #' + Math.floor(Math.random() * 1e4);
    await form.locator('textarea[name=body]').fill(body);
    if (PHOTOS.length) { await form.locator('input[type=file]').setInputFiles(pick(PHOTOS)); await form.locator('input[type=hidden][name=work_url]').first().waitFor({ state: 'attached', timeout: 20000 }).catch(() => { throw new Error('the photo did not upload within 20 s'); }); }
    await t.click(form.locator('button:visible').filter({ hasText: t.L('Post') }).last(), { wait: 1500 });
    const seen = await t.page.getByText(body.slice(-8)).first().waitFor({ state: 'attached', timeout: 8000 }).then(() => true, () => false);
    if (!seen) throw new Error('my friends-only post did not appear in the feed');
  });
  if (chance(0.25)) {
    await t.go('/friends');
    const like = t.page.locator('.post button[aria-label=Like][aria-pressed=false]').filter({ visible: true });
    if (await like.count()) await t.act('like a friend’s post', () => t.click(like.first(), { wait: 700 }));
    const cmt = t.page.locator('.post .cmt-form input[name=body]').filter({ visible: true });
    if (await cmt.count() && chance(0.5)) await t.act('comment a friend’s post', async () => { await cmt.first().fill(pick(['Clean work!', 'Где брал такой фитинг?', 'Nice, what brand?'])); await t.click(t.page.locator('.post .cmt-form button').filter({ visible: true }).first(), { wait: 900 }); });
  }
  if (chance(0.15)) {
    const kind = pick(['stores', 'tools']);
    await t.go(`/friends?tab=${kind}`);
    const vote = t.page.locator('.fr-main button[aria-pressed=false]').filter({ visible: true, hasText: '👍' });
    if (await vote.count() && chance(0.6)) await t.act('vote for a store or tool tip', () => t.click(vote.first(), { wait: 900 }));
    else if (await t.has('summary.add-own')) await t.act(`share a ${kind === 'stores' ? 'store' : 'tool'} tip`, async () => {
      await t.click(t.page.locator('summary.add-own'), { wait: 300 });
      const f = t.page.locator('form:has(input[name=kind])');
      await f.locator('input[name=name]').fill(kind === 'stores' ? pick(['Ferguson Plumbing Supply', 'Home Depot Pro Desk', 'City Electric Supply', 'Lowe’s Pro']) : pick(['Milwaukee M18 press tool', 'Klein multimeter', 'RIDGID drain snake', 'DeWalt oscillating tool']));
      await f.locator('input[name=place]').fill(t.b.city);
      await f.locator('textarea[name=note]').fill(pick(['Good stock, helpful counter staff.', 'Lasts for years, worth the price.', 'Open early, parking for trucks.']));
      await t.click(f.locator('button:visible'), { wait: 1200 });
    });
  }
}

// ───────── run ─────────
async function cookiesFor(b, K) {
  const r = await fetch(`${SB}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: K.ANON, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: b.email, password: PW }) });
  const s = await r.json(); if (!s.access_token) throw new Error(`sign-in failed for ${b.email}: ${JSON.stringify(s).slice(0, 160)}`);
  const { createServerClient } = require(path.join(WEB, 'node_modules/@supabase/ssr'));
  let jar = [];
  const c = createServerClient(SB, K.ANON, { cookies: { getAll: () => jar.map(({ name, value }) => ({ name, value })), setAll: (l) => { for (const x of l) { jar = jar.filter((y) => y.name !== x.name); if (x.value) jar.push(x); } } } });
  await c.auth.setSession({ access_token: s.access_token, refresh_token: s.refresh_token }); await sleep(30);
  if (!jar.length) throw new Error('no session cookie was made');
  return jar.map(({ name, value }) => ({ name, value, domain: 'localhost', path: '/', sameSite: 'Lax' }));
}
async function turn(browser, devices, b, bots, round, K) {
  // Most people allow location on a phone; some say no. Bots near their own city, with a few hundred meters of drift.
  const geo = b.n % 4 !== 0 && b.lat ? { geolocation: { latitude: b.lat + (Math.random() - 0.5) * 0.01, longitude: b.lon + (Math.random() - 0.5) * 0.01 }, permissions: ['geolocation'] } : {};
  const ctx = await browser.newContext({ ...(b.mobile ? { ...devices['iPhone 13'] } : { viewport: { width: 1280, height: 900 } }), ...geo });
  await ctx.addCookies([...(await cookiesFor(b, K)), { name: 'lang', value: b.lang, domain: 'localhost', path: '/', sameSite: 'Lax' }]);
  ctx.setDefaultTimeout(10000); ctx.setDefaultNavigationTimeout(45000); await ctx.addInitScript(INSPECT_INIT);
  // The local copy has no internet: map tiles and outside scripts would only time out and eat memory.
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(u.href), (r) => r.abort());
  const page = await ctx.newPage(); const t = new Bot(b, page, round);
  page.on('pageerror', (e) => {
    const extra = {};
    // A hydration error: keep the server HTML of that page so the cause can be found without the minified message.
    if (/#41[89]|#42[35]/.test(e.message) && t.lastHtml && htmlN < 30) { const f = `shots/hydration-${++htmlN}.html`; try { fs.writeFileSync(path.join(OUT, f), t.lastHtml); extra.html = f; } catch {} }
    t.find('js_error', e.message.split('\n')[0], extra);
  });
  page.on('console', (m) => { if (m.type() === 'error' && !IGNORE_CONSOLE.test(m.text())) t.find('console_error', m.text().slice(0, 300)); });
  page.on('response', (r) => {
    const u = r.url(); if (!u.startsWith(BASE)) return; const st = r.status(); const ty = r.request().resourceType();
    if (st >= 500) t.find('server_error', `${st} ${r.request().method()} ${normPath(u)}`);
    else if (st === 404 && ty === 'document') t.find('not_found', normPath(u));
    if (ty === 'document' && st === 200 && (r.headers()['content-type'] || '').includes('text/html')) {
      r.text().then((html) => { t.lastHtml = html; for (const e of nestErrors(html)) t.find('bad_html', e); }).catch(() => {});
    }
    else if (st >= 400 && st !== 404 && ['fetch', 'xhr'].includes(ty)) t.find('http_4xx', `${st} ${r.request().method()} ${normPath(u)}`);
  });
  page.on('dialog', (d) => { t.log(`dialog: ${d.message()}`); d.accept().catch(() => {}); });
  const timer = new Promise((res) => setTimeout(() => res('timeout'), TURN_MS));
  try {
    const r = await Promise.race([(b.role === 'pro' ? proTurn : clientTurn)(t, bots, round).then(() => 'ok'), timer]);
    if (r === 'timeout') t.find('turn_timeout', `a ${b.role} turn took longer than ${TURN_MS / 1000}s`);
  } catch (e) { t.find('bot_crash', e.message.split('\n')[0]); }
  finally { await ctx.close().catch(() => {}); }
}
function activity() {
  const out = {};
  const Q = { 'chats': 'select count(*) from conversations', 'messages': 'select count(*) from messages', 'quotes sent': 'select count(*) from quotes', 'quotes accepted': "select count(*) from quotes where status = 'accepted'",
    'orders': 'select count(*) from bookings', 'orders done': "select count(*) from bookings where status = 'done'", 'orders confirmed by client': 'select count(*) from bookings where client_confirmed_at is not null',
    'reviews': 'select count(*) from reviews', 'problems reported': 'select count(*) from problems', 'saved pros': "select count(*) from pro_saves where status = 'saved'", 'colleague links': 'select count(*) from pro_contacts',
    'lounge posts': 'select count(*) from lounge_posts', 'lounge replies': 'select count(*) from lounge_replies', 'idea votes': 'select count(*) from lounge_votes', 'jobs passed to a colleague': 'select count(*) from handoffs',
    'questions': 'select count(*) from questions', 'answers': 'select count(*) from answers', 'neighbors open': 'select count(*) from neighbor_settings', 'feed posts': 'select count(*) from posts', 'likes': 'select count(*) from post_likes',
    'comments': 'select count(*) from post_comments', 'shared pro lists': 'select count(*) from pro_lists', 'notifications': 'select count(*) from notifications',
    'pro friends (both ways)': 'select count(*) from pro_contacts a where exists (select 1 from pro_contacts b where b.pro_id = a.colleague_id and b.colleague_id = a.pro_id) and a.pro_id < a.colleague_id',
    'pros I need': 'select count(*) from pro_helpers', 'notes on pros I need': "select count(*) from pro_helpers where coalesce(note, '') <> ''", 'friends-only posts': "select count(*) from posts where audience = 'friends'",
    'photos in chats': 'select count(*) from messages where photo_url is not null', 'pros sent to a friend': "select count(*) from messages where body like '👍 %novafides.pro/%'",
    'help asked on a job': "select count(*) from messages where body like '🧰 %'", 'colleague chats': 'select count(*) from conversations c where c.pro_id is not null and c.peer_id is null and exists (select 1 from pros p where p.id = c.client_id)',
    'neighbor chats': 'select count(*) from conversations where peer_id is not null', 'store and tool tips': 'select count(*) from pro_tips', 'tip votes': 'select count(*) from pro_tip_votes' };
  for (const [k, q] of Object.entries(Q)) { try { out[k] = Number(sql(q)); } catch { out[k] = '—'; } }
  return out;
}
/** Where client↔pro conversations stop: unanswered chats, quotes nobody accepted, finished jobs without a review. */
function funnel() {
  try {
    return execFileSync('psql', ['-h', '127.0.0.1', '-U', 'postgres', '-tA', '-F', '\t', '-f', path.join(__dirname, 'funnel.sql')], { env: { ...process.env, PGPASSWORD: 'postgres' } })
      .toString().trim().split('\n').map((l) => l.split('\t'));
  } catch { return []; }
}
function save(extra = {}) {
  const groups = [...FINDINGS.values()].map((g) => ({ ...g, bots: [...g.bots], langs: [...g.langs], devices: [...g.devices] }));
  const data = { at: new Date().toISOString(), stats: STATS, groups, pages: [...PAGES.values()], ...extra };
  fs.writeFileSync(path.join(OUT, 'findings.json'), JSON.stringify(data, null, 1));
  report(data);
}
async function run() {
  guard();
  const { chromium, devices } = require('playwright');
  const K = keys(); const bots = JSON.parse(fs.readFileSync(path.join(OUT, 'bots.json'), 'utf8'));
  SLUGS = new Set(bots.filter((b) => b.slug).map((b) => b.slug));
  fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true }); fs.mkdirSync(path.join(OUT, 'journal'), { recursive: true });
  const browser = await chromium.launch(); const rounds = []; const t0 = Date.now();
  for (let round = 1; round <= ROUNDS; round++) {
    const r0 = Date.now();
    await pool(shuffle(bots), CONC, (b) => turn(browser, devices, b, bots, round, K));
    const act = activity(); rounds.push({ round, seconds: Math.round((Date.now() - r0) / 1000), activity: act, funnel: funnel() });
    console.log(`round ${round}: ${Math.round((Date.now() - r0) / 1000)}s · ${FINDINGS.size} kinds of findings · ${Object.entries(act).map(([k, v]) => `${k} ${v}`).join(', ')}`);
    save({ rounds, minutes: Math.round((Date.now() - t0) / 60000) });
  }
  await browser.close();
  console.log(`report: ${path.join(OUT, 'report.html')}`);
}

// ───────── report ─────────
const KIND = {
  server_error: ['Server error (500)', 1], crash_page: ['Error page instead of content', 1], js_error: ['Script error in the browser', 1], bad_html: ['Page HTML the browser has to rebuild', 1], bot_crash: ['Bot crashed', 1],
  stuck: ['A step could not be done', 2], no_effect: ['A button did nothing', 2], nav_fail: ['A page did not open', 2], not_found: ['Link to a missing page', 2], turn_timeout: ['Too slow to finish a visit', 2],
  empty_search: ['Search found nobody', 2], raw_value: ['Technical value shown to people', 2], error_shown: ['Error message shown', 3], phone_overflow: ['Wider than a phone screen', 3],
  broken_image: ['Broken picture', 3], slow_page: ['Slow page', 3], http_4xx: ['Request refused', 3], untranslated: ['Not translated', 4], console_error: ['Browser console error', 4], tiny_tap_target: ['Too small to tap on a phone', 4],
  // inspector
  covered: ['Inspector: button covered by something else', 1], overlap: ['Inspector: two buttons on top of each other', 2], layout_shift: ['Inspector: page jumps while loading', 3],
  small_tap: ['Inspector: small to tap on a phone', 3], crowded: ['Inspector: buttons too close on a phone', 3], cut_text: ['Inspector: text cut off', 3], sticks_out: ['Inspector: button pokes out of its card', 2],
  low_contrast: ['Inspector: text hard to read (contrast)', 4], unnamed: ['Inspector: control without a name', 4], tiny_text: ['Inspector: tiny text on a phone', 4],
};
const RU = { 1: 'мешает работать', 2: 'заметная проблема', 3: 'неудобство', 4: 'мелочь' };
const h = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
function report(data) {
  const groups = [...data.groups].sort((a, b) => (KIND[a.kind]?.[1] ?? 9) - (KIND[b.kind]?.[1] ?? 9) || b.count - a.count);
  const steps = Object.entries(data.stats).sort((a, b) => b[1].fail / (b[1].ok + b[1].fail) - a[1].fail / (a[1].ok + a[1].fail));
  const last = (data.rounds || []).at(-1)?.activity || {};
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Bot swarm report</title>
<style>:root{--bg:#fbfaf7;--fg:#1d1b17;--mu:#6b655a;--line:#e5e0d6;--bad:#b3261e;--warn:#9a6700;--ok:#1f7a3a}
body{font:15px/1.45 system-ui,sans-serif;background:var(--bg);color:var(--fg);margin:0;padding:16px}main{max-width:1100px;margin:auto}
h1{font-size:24px}table{border-collapse:collapse;width:100%;font-size:13px}td,th{border-bottom:1px solid var(--line);padding:6px;text-align:left;vertical-align:top}
.k1{color:var(--bad)}.k2{color:var(--warn)}.mu{color:var(--mu)}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:8px}
.tile{border:1px solid var(--line);border-radius:10px;padding:8px}.tile b{font-size:20px;display:block}details{margin:2px 0}code{font-size:12px;word-break:break-all}</style></head><body><main>
<h1>Bot swarm report</h1><p class="mu">${h(data.at)} · ${N_PRO} pros and ${N_CLI} clients · ${(data.rounds || []).length} rounds · ${data.minutes ?? '?'} min</p>
<h2>What the bots did together</h2><div class="grid">${Object.entries(last).map(([k, v]) => `<div class="tile"><b>${h(v)}</b>${h(k)}</div>`).join('')}</div>
${(data.rounds || []).at(-1)?.funnel?.length ? `<h2>Where client–pro talks stop</h2><table>${data.rounds.at(-1).funnel.map(([k, v]) => `<tr><td>${h(k)}</td><td>${h(v ?? '')}</td></tr>`).join('')}</table>` : ''}
<h2>Сводка для владельца</h2><table>${[1, 2, 3, 4].map((lv) => { const gs = groups.filter((g) => (KIND[g.kind]?.[1] ?? 4) === lv); return `<tr><td class="k${lv}">${RU[lv]}</td><td>${gs.length} видов</td><td>${gs.reduce((s, g) => s + g.count, 0)} раз</td></tr>`; }).join('')}</table>
<h2>Findings (${groups.length} kinds, ${groups.reduce((s, g) => s + g.count, 0)} times)</h2>
<table><tr><th>Kind</th><th>Where</th><th>What</th><th>Times</th><th>Bots</th><th>Seen by</th></tr>
${groups.map((g) => `<tr><td class="k${KIND[g.kind]?.[1] ?? 4}">${h(KIND[g.kind]?.[0] ?? g.kind)}</td><td><code>${h(g.page)}</code></td><td>${h(g.msg)}
<details><summary class="mu">examples</summary>${g.examples.map((e) => `<div class="mu">${h(e.bot)} · round ${e.round} · <code>${h(e.url)}</code>${e.shot ? ` · <a href="${h(e.shot)}">screenshot</a>` : ''}${e.html ? ` · <a href="${h(e.html)}">server HTML</a>` : ''}<br>${e.steps.map(h).join('<br>')}</div>`).join('<hr>')}</details></td>
<td>${g.count}</td><td>${g.bots.length}</td><td class="mu">${h(g.langs.join(' '))} · ${h(g.devices.join(' '))}</td></tr>`).join('\n')}</table>
${(data.pages || []).length ? `<h2>Inspector: pages with the most problems</h2><p class="mu">Each kind of page is looked at once per device and language: what is covered, too small or close to tap, cut off, pale or nameless. Screenshots outline the bad elements in red.</p>
<table><tr><th>Page</th><th>Phone</th><th>Computer</th><th>Controls</th><th>What</th></tr>${[...data.pages].sort((a, b) => b.phone + b.computer - a.phone - a.computer).slice(0, 40).map((p) => `<tr><td><code>${h(p.page)}</code></td><td class="${p.phone ? 'k2' : ''}">${p.phone}</td><td class="${p.computer ? 'k2' : ''}">${p.computer}</td><td class="mu">${p.controls}</td><td class="mu">${h(Object.entries(p.kinds).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${(KIND[k] || [k])[0].replace('Inspector: ', '')} ${v}`).join(' · '))}</td></tr>`).join('')}</table>
<p class="mu">${data.pages.length} kinds of pages looked at · ${data.pages.filter((p) => !p.phone && !p.computer).length} with nothing found</p>` : ''}
<h2>Slowest steps</h2><table><tr><th>Step</th><th>Average</th><th>Times</th></tr>${Object.entries(data.stats).filter(([, v]) => v.ms).map(([k, v]) => [k, v.ms / (v.ok + v.fail), v.ok + v.fail]).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, a, n]) => `<tr><td>${h(k)}</td><td class="${a > 8000 ? 'k2' : ''}">${(a / 1000).toFixed(1)} s</td><td>${n}</td></tr>`).join('')}</table>
<h2>Steps: how often they worked</h2><table><tr><th>Step</th><th>Worked</th><th>Failed</th></tr>${steps.map(([k, v]) => `<tr><td>${h(k)}</td><td>${v.ok}</td><td class="${v.fail ? 'k1' : ''}">${v.fail}</td></tr>`).join('')}</table>
<h2>Rounds</h2><table><tr><th>Round</th><th>Seconds</th><th>Messages</th><th>Orders</th><th>Done</th><th>Reviews</th></tr>${(data.rounds || []).map((r) => `<tr><td>${r.round}</td><td>${r.seconds}</td><td>${r.activity.messages}</td><td>${r.activity.orders}</td><td>${r.activity['orders done']}</td><td>${r.activity.reviews}</td></tr>`).join('')}</table>
</main></body></html>`;
  fs.writeFileSync(path.join(OUT, 'report.html'), html);
}

/**
 * Inspector bots: they only look. A guest, the busiest client and the busiest pro open their main pages and the pages
 * one or two clicks away, on a phone and a computer, in English, Russian and Spanish; every page goes through the inspector.
 */
async function sweep() {
  guard();
  const { chromium, devices } = require('playwright');
  const K = keys(); const bots = JSON.parse(fs.readFileSync(path.join(OUT, 'bots.json'), 'utf8'));
  SLUGS = new Set(bots.filter((b) => b.slug).map((b) => b.slug));
  fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true }); fs.mkdirSync(path.join(OUT, 'journal'), { recursive: true });
  const busy = sql('select sender_id from messages group by sender_id order by count(*) desc limit 400').split('\n');
  const top = (role) => bots.filter((b) => b.role === role).sort((a, b) => (busy.indexOf(a.id) + 1 || 1e4) - (busy.indexOf(b.id) + 1 || 1e4))[0];
  const pro = top('pro'), client = top('client'); const LIMIT = Number(process.env.PAGES || 45);
  const START = {
    guest: ['/', `/search?q=${encodeURIComponent('leak')}`, `/pro/${pro.slug}`, `/${pro.slug}`, '/questions', '/feed', '/companies', '/join', '/login', '/rules', '/compare'],
    client: ['/', '/my-pros', '/messages', '/orders', '/account', '/neighbors', '/my-home', '/feed', '/questions', '/account/contact', `/pro/${pro.slug}`, `/book?pro=${pro.slug}&estimate=1`, '/ask'],
    pro: ['/account', '/orders', '/account/calendar', '/messages', '/messages?shelf=other', '/account/profile', '/friends', '/friends?tab=friends', '/friends?tab=helpers', '/friends?tab=stores', '/friends?tab=tools', '/lounge', '/account/work', '/account/reviews', '/account/clients', `/pro/${bots.find((x) => x.role === 'pro' && x.id !== pro.id && x.trade !== pro.trade).slug}`],
  };
  const combos = [['phone', 'en'], ['computer', 'en'], ['phone', 'ru'], ['phone', 'es'], ['computer', 'ru'], ['phone', 'en', 'light'], ['computer', 'es', 'light']];
  // COMBOS=phone-en,phone-en-light limits the sweep to those device-language(-theme) mixes
  const only = process.env.COMBOS ? process.env.COMBOS.split(',') : null;
  const jobs = []; for (const who of ['guest', 'client', 'pro']) for (const [dev, lang, theme] of combos) if (!only || only.includes([dev, lang, theme].filter(Boolean).join('-'))) jobs.push({ who, dev, lang, theme });
  const browser = await chromium.launch(); const t0 = Date.now();
  await pool(jobs, Number(process.env.CONC || 3), async ({ who, dev, lang, theme }) => {
    const base = who === 'pro' ? pro : who === 'client' ? client : { email: 'guest', role: 'guest', n: 0 };
    const b = { ...base, lang, mobile: dev === 'phone', role: theme ? `${who} (light theme)` : who };
    const ctx = await browser.newContext(dev === 'phone' ? { ...devices['iPhone 13'] } : { viewport: { width: 1280, height: 900 } });
    await ctx.addCookies([...(who === 'guest' ? [] : await cookiesFor(base, K)), { name: 'lang', value: lang, domain: 'localhost', path: '/', sameSite: 'Lax' },
      ...(theme ? [{ name: 'theme', value: theme, domain: 'localhost', path: '/', sameSite: 'Lax' }] : [])]);
    ctx.setDefaultTimeout(10000); await ctx.addInitScript(INSPECT_INIT);
    await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(u.href), (r) => r.abort());
    const page = await ctx.newPage(); const t = new Bot(b, page, 0);
    page.on('pageerror', (e) => t.find('js_error', e.message.split('\n')[0]));
    const queue = [...START[who]]; const done = new Set();
    while (queue.length && done.size < LIMIT) {
      const u = queue.shift(); const k = normPath(u); if (done.has(k)) continue; done.add(k);
      if (!(await t.go(u))) continue;
      const links = await page.$$eval('a[href^="/"]', (as) => as.filter((a) => a.offsetParent).map((a) => a.getAttribute('href'))).catch(() => []);
      for (const l of links) if (!DENY_LINK.test(l) && !done.has(normPath(l))) queue.push(l.split('#')[0]);
    }
    console.log(`${who} · ${dev} · ${lang}${theme ? ' · ' + theme : ''}: ${done.size} pages`);
    await ctx.close().catch(() => {});
  });
  await browser.close();
  save({ rounds: [], minutes: Math.round((Date.now() - t0) / 60000), sweep: true });
  console.log(`inspector report: ${path.join(OUT, 'report.html')} · ${PAGES.size} kinds of pages · ${FINDINGS.size} kinds of findings`);
}

const cmd = process.argv[2];
if (cmd === 'seed') seed().catch((e) => { console.error(e); process.exit(1); });
else if (cmd === 'run') run().catch((e) => { console.error(e); process.exit(1); });
else if (cmd === 'report') { const d = JSON.parse(fs.readFileSync(path.join(OUT, 'findings.json'), 'utf8')); report(d); console.log(path.join(OUT, 'report.html')); }
else if (cmd === 'sweep') sweep().catch((e) => { console.error(e); process.exit(1); });
else if (cmd === 'probe') probe(...process.argv.slice(3)).catch((e) => { console.error(e); process.exit(1); });
else if (cmd === 'links') links().catch((e) => { console.error(e); process.exit(1); });
else console.log('usage: node tests/bots/swarm.cjs seed|run|sweep|links|report|probe <bot email> <path> [button text] [phone]');

/**
 * Link checker: no browser, plain requests. As a guest, a client and a pro it follows every link it finds on the site
 * (up to LINKS addresses each, at most 6 of one kind, e.g. 6 pro pages) and writes down pages that answer with an error
 * (404, 500), slow pages, pages without a title, and pictures that do not load. Results: OUT/links.json.
 */
async function links() {
  guard();
  const K = keys(); const bots = JSON.parse(fs.readFileSync(path.join(OUT, 'bots.json'), 'utf8'));
  const LIMIT = Number(process.env.LINKS || 400);
  const kindOf = (u) => { const [p, q = ''] = u.split('?'); return p.split('/').map((x) => (/\d|^[0-9a-f-]{20,}$/.test(x) ? ':x' : x)).join('/') + (q ? '?' + q.split('&').map((kv) => kv.split('=')[0]).sort().join('&') : ''); };
  const SKIP = /^\/(_next|auth\/(signout|logout)|logout|signout)|\/unsubscribe/;
  const START = ['/', '/search', '/search?trade=plumbing', '/feed', '/questions', '/lounge', '/neighbors', '/friends', '/friends?tab=helpers', '/messages', '/account', '/account/profile', '/account/work', '/account/calendar', '/orders', '/my-pros', '/my-home', '/companies', '/join', '/login', '/rules', '/terms', '/privacy', '/photo'];
  const out = { at: new Date().toISOString(), bad: [], slow: [], noTitle: [], badImages: [], nesting: [], checked: {} };
  const pick = (r) => bots.filter((b) => b.role === r).sort((a, b) => a.n - b.n)[1];
  for (const [role, b] of [['guest', null], ['client', pick('client')], ['pro', pick('pro')]]) {
    const cookie = b ? (await cookiesFor(b, K)).map((c) => `${c.name}=${c.value}`).join('; ') : '';
    const q = [...START]; const from = new Map(); const done = new Set(); const perKind = new Map(); const imgs = new Map();
    const add = (u, src) => { u = u.replace(/&amp;/g, '&'); if (SKIP.test(u) || done.has(u)) return; const k = kindOf(u); if ((perKind.get(k) || 0) >= 6) return; perKind.set(k, (perKind.get(k) || 0) + 1); if (!from.has(u)) from.set(u, src); q.push(u); };
    while (q.length && done.size < LIMIT) {
      const u = q.shift(); if (done.has(u)) continue; done.add(u);
      const t0 = Date.now(); let r; let html = '';
      try {
        r = await fetch(BASE + u, { headers: { cookie: `lang=en${cookie ? '; ' + cookie : ''}` }, redirect: 'manual', signal: AbortSignal.timeout(20000) });
        if ((r.headers.get('content-type') || '').includes('text/html')) html = await r.text(); else await r.arrayBuffer();
      } catch (e) { out.bad.push({ role, url: u, status: 'no answer: ' + e.message.slice(0, 60), from: from.get(u) }); continue; }
      const ms = Date.now() - t0;
      if (r.status >= 400) { out.bad.push({ role, url: u, status: r.status, from: from.get(u) }); continue; }
      if (r.status >= 300) { const loc = r.headers.get('location') || ''; const l = loc.startsWith(BASE) ? loc.slice(BASE.length) : loc; if (l.startsWith('/')) add(l, u); continue; }
      if (ms > 1500) out.slow.push({ role, url: u, ms });
      if (html && !/<title>[^<]{3,}<\/title>/.test(html)) out.noTitle.push({ role, url: u });
      for (const n of badNesting(html)) if (!out.nesting.some((x) => x.what === n.what && kindOf(x.url) === kindOf(u))) out.nesting.push({ role, url: u, ...n });
      for (const m of html.matchAll(/href="(\/[^"#]*)/g)) add(m[1], u);
      for (const m of html.matchAll(/src="((?:\/|https?:\/\/(?:localhost|127\.0\.0\.1):54321\/)[^"]+)"/g)) { const s = m[1].replace(/&amp;/g, '&'); if (!s.startsWith('/_next') && !imgs.has(s) && imgs.size < 80) imgs.set(s, u); }
    }
    for (const [src, page] of imgs) {
      try { const r = await fetch(src.startsWith('/') ? BASE + src : src, { signal: AbortSignal.timeout(15000) }); await r.arrayBuffer(); if (r.status >= 400) out.badImages.push({ role, src, status: r.status, page }); }
      catch (e) { out.badImages.push({ role, src, status: 'no answer', page }); }
    }
    out.checked[role] = { pages: done.size, images: imgs.size };
    console.log(`${role}: ${done.size} addresses, ${imgs.size} pictures checked`);
  }
  fs.writeFileSync(path.join(OUT, 'links.json'), JSON.stringify(out, null, 1));
  console.log(`errors ${out.bad.length} · slow ${out.slow.length} · no title ${out.noTitle.length} · broken pictures ${out.badImages.length} · bad nesting ${out.nesting.length} → ${path.join(OUT, 'links.json')}`);
}

/**
 * Markup the browser rebuilds on its own: a link inside a link, a form inside a form, a button inside a button, a block
 * inside a paragraph. The browser's page then differs from what React expects ("hydration failed", React error 418),
 * and the page is redrawn or a control ends up outside its card.
 */
function badNesting(html) {
  const found = []; const open = { a: [], form: [], button: [], p: [] };
  const BLOCK = /^(div|p|ul|ol|li|section|h[1-6]|table|form|figure|details|header|footer|nav|article|aside|blockquote|pre|hr|dl|fieldset|address|main)$/;
  const body = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->|<template[\s\S]*?<\/template>/g, '');
  for (const m of body.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>/g)) {
    const [, close, tag0, attrs] = m; const tag = tag0.toLowerCase();
    const label = () => `${tag}${(attrs.match(/class="([^"]{0,40})/) || [])[1] ? '.' + attrs.match(/class="([^"]{0,40})/)[1].split(' ')[0] : ''}${(attrs.match(/href="([^"]{0,50})/) || [])[1] ? ' → ' + attrs.match(/href="([^"]{0,50})/)[1] : ''}`;
    if (close) { if (open[tag] && open[tag].length) open[tag].pop(); continue; }
    if (tag === 'a' && open.a.length) found.push({ what: 'link inside a link', inner: label(), outer: open.a[open.a.length - 1] });
    if (tag === 'form' && open.form.length) found.push({ what: 'form inside a form', inner: label(), outer: open.form[open.form.length - 1] });
    if (tag === 'button' && open.button.length) found.push({ what: 'button inside a button', inner: label(), outer: open.button[open.button.length - 1] });
    if (BLOCK.test(tag) && open.p.length) found.push({ what: `${tag} inside a paragraph`, inner: label(), outer: open.p[open.p.length - 1] });
    if (open[tag] && !/\/\s*$/.test(attrs)) open[tag].push(label());
  }
  return found;
}

/** Look at one finding by hand: open a page as one bot, optionally press a button, print what changed and save a screenshot. */
async function probe(email, url, press, phone) {
  guard();
  const { chromium, devices } = require('playwright');
  const K = keys(); const bots = JSON.parse(fs.readFileSync(path.join(OUT, 'bots.json'), 'utf8'));
  const b = bots.find((x) => x.email === email || x.email.startsWith(email + '@')); if (!b) throw new Error('no such bot: ' + email);
  const browser = await chromium.launch();
  const ctx = await browser.newContext(phone ? { ...devices['iPhone 13'] } : { viewport: { width: 1280, height: 900 } });
  await ctx.addCookies([...(await cookiesFor(b, K)), { name: 'lang', value: process.env.PROBE_LANG || 'en', domain: 'localhost', path: '/', sameSite: 'Lax' },
    ...(process.env.PROBE_THEME ? [{ name: 'theme', value: process.env.PROBE_THEME, domain: 'localhost', path: '/', sameSite: 'Lax' }] : [])]);
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto(BASE + url, { waitUntil: 'networkidle' });
  const text = () => page.evaluate(() => document.querySelector('main')?.innerText ?? '');
  const before = await text();
  // PROBE_FILL: {"selector": "value"} typed in before pressing (a select gets selectOption, a checkbox gets checked)
  if (process.env.PROBE_FILL) for (const [sel, v] of Object.entries(JSON.parse(process.env.PROBE_FILL))) {
    const el = page.locator(sel).first(); const tag = await el.evaluate((e) => e.tagName + ':' + (e.type || '')).catch(() => '?');
    if (tag.startsWith('SELECT')) await el.selectOption(v); else if (/checkbox|radio/.test(tag)) await el.check(); else await el.fill(v);
  }
  if (press) {
    const btn = page.locator(process.env.PROBE_SEL || 'main button:visible, main a:visible').filter({ hasText: press }).first(); // PROBE_SEL: the exact selector a bot used
    console.log('pressing:', await btn.count() ? (await btn.innerText()).trim() : '(not found)');
    if (await btn.count()) { await btn.click({ timeout: 8000 }).catch((e) => console.log('click failed:', e.message.split('\n')[0])); await page.waitForTimeout(1500); await page.waitForLoadState('networkidle').catch(() => {}); }
  }
  const after = await text();
  console.log('width:', await page.evaluate(() => { const W = document.documentElement.clientWidth; const wide = [...document.querySelectorAll('main *')].filter((e) => e.getBoundingClientRect().right > W + 2 && !e.closest('[style*=overflow],.cmp-scroll,.snips')).slice(0, 4).map((e) => `${e.tagName.toLowerCase()}.${String(e.className).slice(0, 40)} right=${Math.round(e.getBoundingClientRect().right)} “${(e.innerText || '').slice(0, 50).replace(/\n/g, ' ')}”`); return { page: document.documentElement.scrollWidth, screen: W, wide }; }));
  const bl = new Set(before.split('\n')); console.log('url:', page.url()); console.log('new lines:', after.split('\n').filter((l) => l.trim() && !bl.has(l)).slice(0, 15));
  console.log('messages:', await page.$$eval('.err,.note,.okmsg,[role=status],[role=alert]', (es) => es.map((e) => e.textContent.trim()).filter(Boolean).slice(0, 8)));
  console.log('page errors:', errs.slice(0, 5));
  console.log('small tap targets:', await page.evaluate(() => [...document.querySelectorAll('main a, main button')].filter((e) => { const r = e.getBoundingClientRect(); return e.offsetParent && r.height > 0 && r.height < 22; }).map((e) => `${e.tagName.toLowerCase()}.${e.className} “${e.innerText.trim().slice(0, 30)}” ${Math.round(e.getBoundingClientRect().height)}px in ${e.parentElement.tagName.toLowerCase()}.${e.parentElement.className}`).slice(0, 12)));
  const shot = path.join(OUT, 'probe.png'); await page.screenshot({ path: shot, fullPage: false }); console.log('screenshot:', shot);
  await browser.close();
}
