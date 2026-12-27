// What a price on an order is for (lib/order-price.ts): an hour, one piece or the whole job, for a request from the list and from a work photo.
// Run: npx tsx --conditions=react-server tests/unit/order-price.test.ts
import { askedPrice, namedPrice, noPriceWords, ownPriceWords, ownUnit, priceFrom, priceKind, proPrice, stepAsk, wholePrice } from '../../lib/order-price';
import { serviceById, perPiece, SERVICES } from '../../lib/catalog';
let bad = 0, n = 0; const is = (what: string, got: unknown, want: unknown) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log(`FAIL ${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); } };
const tr = (s: string, v?: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v?.[k] ?? `{${k}}`));
const hourly = SERVICES.find((s) => s.unit === 'per hour')!.id, light = SERVICES.find((s) => s.unit === 'per light')!.id, visit = SERVICES.find((s) => s.unit === 'visit')!.id, job = 'faucet-replacement';
is('the catalog has the kinds', [perPiece(serviceById(hourly)), perPiece(serviceById(light)), perPiece(serviceById(visit)), perPiece(serviceById(job))], [true, true, false, false]);
const b = (x: object) => ({ status: 'confirmed', service_id: hourly, own_job: null, price_estimate: 80, quote_id: null, price_usual: false, ref_photo_id: null, ...x });
const sum = (x: object) => { const j = b(x) as any; const e = askedPrice(j), u = ownUnit(j); return stepAsk('in_progress', j, false, e != null ? `$${e}${u ? ` ${u}` : ''}` : null, tr); };
const all = (x: object) => { const j = b(x) as any; return [priceFrom(j), ownUnit(j), namedPrice(j), wholePrice(j), sum(x)?.sum ?? null]; };
// [the pages say "from", the unit, the number, the number of the whole job, what "Agreed in person?" is filled in with]
is('list price per hour', all({}), [true, 'per hour', 80, null, '']);
is('list price per light', all({ service_id: light }), [true, 'per light', 80, null, '']);
is('photo without a price, the page read it', all({ ref_photo_id: 'x', photo: { title: 'A', price: null } }), [true, 'per hour', 80, null, '']);
is('photo with its own price, the page read it', all({ ref_photo_id: 'x', price_estimate: 450, photo: { title: 'A', price: 450 } }), [false, null, 450, 450, '450']);
is('the same, numbers as text (the database sends numeric as text at times)', all({ ref_photo_id: 'x', price_estimate: '450.00', photo: { price: '450' } }), [false, null, 450, 450, '450']);
is('photo, the page did not read its price', all({ ref_photo_id: 'x' }), [true, null, 80, null, '']);
is('photo, only its title was read', all({ ref_photo_id: 'x', photo: { title: 'A' } }), [true, null, 80, null, '']);
is('photo that cannot be read any more', all({ ref_photo_id: 'x', photo: null }), [true, null, 80, null, '']);
is('photo whose price was set after the request ($450; the order kept $80 per hour)', all({ ref_photo_id: 'x', photo: { price: 450 } }), [true, null, 80, null, '']);
// the order says itself what its price is for (0109, price_whole), whatever the photo says now
is('photo with a price of the whole job, the price was taken off the photo since', all({ ref_photo_id: 'x', price_estimate: 450, price_whole: true, photo: { price: null } }), [false, null, 450, 450, '450']);
is('the same, the photo is gone', [all({ price_estimate: 450, price_whole: true }), all({ ref_photo_id: 'x', price_estimate: 450, price_whole: true, photo: null })], [[false, null, 450, 450, '450'], [false, null, 450, 450, '450']]);
is('a photo of $100 with a smallest job of $300', all({ ref_photo_id: 'x', price_estimate: 300, price_whole: true, photo: { price: 100 } }), [false, null, 300, 300, '300']);
is('a price per hour, the photo got a price of the same number since', all({ ref_photo_id: 'x', price_whole: false, photo: { price: 80 } }), [true, 'per hour', 80, null, '']);
is('an order from before the mark is judged by its photo', all({ ref_photo_id: 'x', price_estimate: 450, price_whole: null, photo: { price: 450 } }), [false, null, 450, 450, '450']);
is('a job with one price (from a photo or the list)', [all({ service_id: job, price_estimate: 180 }), all({ service_id: job, price_estimate: 180, ref_photo_id: 'x' })], [[false, null, 180, 180, '180'], [false, null, 180, 180, '180']]);
is('a diagnostic visit', all({ service_id: visit, price_estimate: 95 }), [false, 'per visit', 95, 95, '95']);
is('a diagnostic visit from a work photo with a price', all({ service_id: visit, price_estimate: 95, ref_photo_id: 'x', photo: { price: 95 } }), [false, null, 95, 95, '95']);
is('a job of the pro’s own list', all({ service_id: null, own_job: 'Hang a TV', price_estimate: 120 }), [false, null, 120, 120, '120']);
is('nobody’s price', all({ price_usual: true }), [false, null, null, null, '']);
is('the accepted quote of an hourly job', [priceFrom(b({ quote_id: 'q', price_estimate: 240 })), ownUnit(b({ quote_id: 'q', price_estimate: 240 })), wholePrice(b({ quote_id: 'q', price_estimate: 240 })), sum({ quote_id: 'q', price_estimate: 240 })], [false, null, 240, null]);
is('the sentence names the unit', sum({ ref_photo_id: 'x', photo: { price: null } })?.text, 'The client saw your price, $80 per hour, but has not accepted a quote yet.');
// the office sent somebody else: the number stays, as the price of the one the client asked, and is nobody's to fill in
const tia = { service_id: job, price_estimate: 190, pro_id: 'tia', price_by: 'tim' };
is('the price of a replaced technician', all(tia), [false, null, 190, null, '']);
is('the same, per hour', all({ pro_id: 'tia', price_by: 'tim' }), [true, 'per hour', 80, null, '']);
is('whose it is', [priceKind(b(tia)), priceKind(b({ ...tia, pro_id: 'tim' })), priceKind(b({ ...tia, pro_id: null })), priceKind(b({ ...tia, pro_id: undefined })), priceKind(b({ ...tia, quote_id: 'q' })), priceKind(b({ ...tia, price_usual: true }))], ['shown', 'own', 'shown', 'own', 'agreed', null]);
is('for a bill and a quote', [proPrice(b(tia)), proPrice(b({ ...tia, pro_id: 'tim' })), proPrice(b({ ...tia, quote_id: 'q' }))], [null, 190, 190]);
is('the sentence says whose price it was', sum(tia)?.text, 'The client saw $190 when asking: that was the price of another technician. No quote is accepted yet.');
is('the quote is still to come', [noPriceWords(b(tia), 'pro'), noPriceWords(b({ ...tia, pro_id: 'tim' }), 'pro')], ['No price agreed yet: send a quote.', '']);
is('the day of the visit has passed: no advice for before the work', [noPriceWords(b({ price_usual: true }), 'client'), noPriceWords(b({ price_usual: true }), 'client', false, true)], ['No price agreed yet. Agree on it in a quote before work starts.', 'No price agreed yet: ask the pro for a quote.']);
is('small words', [ownPriceWords('client', true, 'shown'), ownPriceWords('pro', true, 'shown'), ownPriceWords('pro', true)], ['shown when you asked', 'shown to the client when asking', 'your price']);
is('a quote waits: no field for a sum', stepAsk('in_progress', b({}) as any, true, '$80 per hour', tr)?.sum, undefined);
// the extra for an urgent visit the client saw belongs into the sum: it is named, and no sum is filled in that leaves it out
{ const j = b({ service_id: 'faucet-replacement' }) as any, a = stepAsk('in_progress', j, false, '$210', tr, '+$90'), z = stepAsk('in_progress', j, false, '$210', tr);
  is('an urgent visit: the fee is named', /\+\$90/.test(a?.text ?? ''), true); is('an urgent visit: no sum is filled in', a?.sum, ''); is('no urgent fee: the price of the whole job is filled in', z?.sum !== '' && z?.sum !== undefined, true);
  is('a quote waits: the fee is not said again', /\$90/.test(stepAsk('in_progress', j, true, '$210', tr, '+$90')?.text ?? ''), false); }
console.log(bad ? `${bad} of ${n} wrong` : `all ${n} right`); process.exit(bad ? 1 : 0);
