import { dropForeign, writer } from './drafts';

/** Codes, never customer-entered text. Service alone is ambiguous: the same service
 * covers a shower, tub, kitchen sink and utility sink. Keep the exact picture key. */
export const guideEnabled = process.env.NEXT_PUBLIC_NF_GUIDE !== '0';
export const say = (lang: string, en: string, es: string, ru: string) => lang === 'es' ? es : lang === 'ru' ? ru : en;
type Words = [string, string, string];
type Branch = { question: Words; first: Words; second: Words; photo?: Words };
const unknown: Words = ['Not sure', 'No sé', 'Не знаю'];
const drain: Branch = {
  question: ['Which drains are affected?', '¿Qué desagües fallan?', 'Где плохо уходит вода?'],
  first: ['Just here', 'Solo aquí', 'Только здесь'],
  second: ['Several drains', 'En varios lugares', 'В нескольких местах'],
};
const leak: Branch = {
  question: ['When do you see water?', '¿Cuándo aparece el agua?', 'Когда появляется вода?'],
  first: ['Only during use', 'Solo durante el uso', 'При использовании'],
  second: ['Even when off', 'Incluso sin usarlo', 'Даже без использования'],
  photo: ['A wide photo showing the pipes and the wet spot can help.', 'Una foto general de las tuberías y la zona mojada puede ayudar.', 'Если есть фото, полезно показать трубы и мокрое место одним кадром.'],
};
const heat: Branch = {
  question: ['Where does this happen?', '¿Dónde ocurre?', 'Где это происходит?'],
  first: ['One fixture', 'En un solo punto', 'В одной точке'],
  second: ['Whole home', 'En toda la casa', 'Во всём доме'],
  photo: ['If available, share a photo of the model label and one of the space around the heater.', 'Si las tienes, comparte una foto de la etiqueta y otra del espacio alrededor.', 'Если есть фото, пригодятся шильдик и общий вид места установки.'],
};
const tv: Branch = {
  question: ['Do you already have a wall mount?', '¿Ya tienes el soporte de pared?', 'Кронштейн уже есть?'],
  first: ['I have a mount', 'Ya tengo soporte', 'Уже есть'],
  second: ['Need a mount', 'Necesito soporte', 'Нужен кронштейн'],
};
const door: Branch = {
  question: ['When did it start rubbing?', '¿Cuándo empezó a rozar?', 'Когда дверь стала задевать пол?'],
  first: ['After flooring work', 'Tras cambiar el piso', 'После смены пола'],
  second: ['Gradually', 'Poco a poco', 'Постепенно'],
};
const toilet: Branch = {
  question: ['How often does it refill?', '¿Con qué frecuencia se llena?', 'Как часто набирается вода?'],
  first: ['Constantly', 'Sin parar', 'Постоянно'],
  second: ['Off and on', 'A ratos', 'Время от времени'],
};
const drainSvc = 'sink-tub-or-shower-drain-clearing';
const leakSvc = 'under-sink-leak-repair';
type Item = [svc: string, name: Words, branch: Branch];
// Only direct catalog matches. A symptom must never consent to a replacement.
const routes = new Map<string, Item>([
  ['kitchen.sink.under', [leakSvc, ['Water under kitchen sink', 'Agua bajo el fregadero', 'Вода под кухонной мойкой'], leak]],
  ['kitchen.sink.clog', [drainSvc, ['Kitchen sink drain', 'Desagüe del fregadero', 'Проблема со сливом кухонной мойки'], drain]],
  ['bathroom.drain.pool', [drainSvc, ['Water pooling in shower', 'Se acumula agua en la ducha', 'В душе скапливается вода'], drain]],
  ['bathroom.bathTub.slow', [drainSvc, ['Slow bathtub drain', 'La bañera desagua lentamente', 'В ванне медленно уходит вода'], drain]],
  ['bathroom.basin.under', [leakSvc, ['Water under bathroom sink', 'Agua bajo el lavabo', 'Вода под раковиной в ванной'], leak]],
  ['bathroom.basin.clog', [drainSvc, ['Bathroom sink drain', 'Desagüe del lavabo', 'Проблема со сливом раковины в ванной'], drain]],
  ['bathroom.toilet.runs', ['running-toilet-repair', ['Running toilet', 'El inodoro pierde agua', 'Унитаз постоянно пропускает воду'], toilet]],
  ['garage.utilitySink.under', [leakSvc, ['Water under utility sink', 'Agua bajo el lavadero', 'Вода под раковиной в гараже'], leak]],
  ['garage.utilitySink.clog', [drainSvc, ['Utility sink drain', 'Desagüe del lavadero', 'Проблема со сливом в гараже'], drain]],
  ['garage.heater.little', ['water-heater-repair', ['Hot water runs out quickly', 'El agua caliente se acaba pronto', 'Горячая вода быстро заканчивается'], heat]],
  ['garage.heater.cold', ['water-heater-repair', ['No hot water', 'No hay agua caliente', 'Нет горячей воды'], heat]],
  ['living-room.tv.mount', ['tv-wall-mounting', ['Mount TV on wall', 'Montar TV en la pared', 'Повесить телевизор на стену'], tv]],
  ['entryway.door.drags', ['door-repair-and-adjustment', ['Door rubs on floor', 'La puerta roza el piso', 'Дверь задевает пол'], door]],
]);
export const guideKey = (svc: string | null | undefined, h: unknown): string | undefined =>
  guideEnabled && svc && typeof h === 'string' && routes.get(h)?.[0] === svc ? h : undefined;
export function guideQuestion(key: string, lang: string) {
  const item = routes.get(key);
  if (!item || !guideEnabled) return null;
  const [svc, who, b] = item;
  return { svc, name: say(lang, ...who), question: say(lang, ...b.question),
    choices: [b.first, b.second, unknown].map((words, i) => ({ id: ['first', 'second', 'unknown'][i], label: say(lang, ...words) })),
    photo: b.photo ? say(lang, ...b.photo) : '' };
}
export type GuideContext = { key: string; svc: string; answer: string; at: number };
const KEY = 'nf_book_guide_context';
const ttl = 30 * 60_000;
export function clearGuide() {
  try { window.sessionStorage.removeItem(KEY); } catch { /* storage disabled */ }
}
export function guideSummary(c: GuideContext, lang: string): string {
  const q = guideQuestion(c.key, lang);
  const answer = q?.choices.find(v => v.id === c.answer);
  return q && q.svc === c.svc && answer ? q.name + '. ' + q.question + ' ' + answer.label + '.' : '';
}
export function readGuide(): GuideContext | null {
  if (!guideEnabled || typeof window === 'undefined') return null;
  try {
    if (dropForeign(KEY)) return null;
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return null;
    const c: GuideContext = JSON.parse(raw);
    const age = Date.now() - c.at;
    if (Number.isFinite(c.at) && age >= 0 && age < ttl && guideSummary(c, 'en')) {
      return { key: c.key, svc: c.svc, answer: c.answer, at: c.at };
    }
    clearGuide();
  } catch { clearGuide(); }
  return null;
}
export function saveGuide(key: string, answer: string): boolean {
  const svc = routes.get(key)?.[0];
  if (!guideEnabled || !svc) return false;
  const c = { key, svc, answer, at: Date.now() };
  if (!guideSummary(c, 'en')) return false;
  try {
    dropForeign(KEY);
    window.sessionStorage.setItem(KEY, JSON.stringify({ ...c, _uid: writer() }));
    return true;
  } catch { return false; }
}
