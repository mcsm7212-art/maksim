// Language helpers with no dictionary inside, safe to use in code that runs on the visitor's phone.
// The English text is the key; missing translations fall back to English.
import type { Service } from './catalog';

export type Lang = 'en' | 'es' | 'ru';
export const LANGS: { code: Lang; label: string }[] = [{ code: 'en', label: 'EN' }, { code: 'es', label: 'ES' }, { code: 'ru', label: 'RU' }];
/** Each language in its own words, so a reader finds theirs even when the page is in another one. */
export const LANG_NAME: Record<Lang, string> = { en: 'English', es: 'Español', ru: 'Русский' };
export const isLang = (x: unknown): x is Lang => x === 'en' || x === 'es' || x === 'ru';
/** A translate function; it also knows its language, so dates and clock times can follow it (24-hour in Russian). */
export type T = ((s: string, v?: Record<string, string | number>) => string) & { lang?: Lang };

/** A translate function over one language's dictionary ({} for English). */
export function tFrom(d: Record<string, string>, lang: Lang = 'en'): T {
  const t: T = (s, v) => {
    let r = d[s] ?? s;
    if (v) for (const [k, x] of Object.entries(v)) {
      const w = String(x);
      if (w.endsWith('.')) r = r.split(`{${k}}.`).join(w); // "27 дек." ends the sentence itself: never two periods
      r = r.split(`{${k}}`).join(w);
    }
    // One o'clock is "la 1:00", every other hour "las 2:00"; the day after such a time has its own word: "las 5:00 PM de hoy", "del lun 28/12".
    if (v && lang === 'es') r = r.replace(/\b([Ll])as (?=1:\d\d\b)/g, '$1a ')
      .replace(/\b([Ll]as? \d{1,2}:\d\d\u00a0[AP]M) (?=(?:hoy|mañana)\b)/g, '$1 de ').replace(/\b([Ll]as? \d{1,2}:\d\d\u00a0[AP]M) (?=(?:lun|mar|mié|jue|vie|sáb|dom) \d)/g, '$1 del ');
    return r;
  };
  t.lang = lang;
  return t;
}
/** Service name in the chosen language (Russian from the catalog, Spanish from data/services-es.json). */
export const svcName = (s: Pick<Service, 'name' | 'ru' | 'es'> | undefined, lang: Lang) => (!s ? '' : lang === 'ru' && s.ru ? s.ru : lang === 'es' && s.es ? s.es : s.name);
export const groupName = (s: Pick<Service, 'group' | 'groupRu' | 'groupEs'>, lang: Lang) => (lang === 'ru' ? s.groupRu : lang === 'es' ? s.groupEs : s.group);
/** Word forms for a count: English and Spanish have two (one, other), Russian three (1 год, 2 года, 5 лет). Forms hold {n}. */
export type Forms = { en: [string, string]; es: [string, string]; ru: [string, string, string] };
/** A count with its words in the right form: nForm(22, 'ru', FORMS.yrs) → "22 года", nForm(1, 'es', FORMS.yrs) → "1 año". */
export function nForm(n: number, lang: Lang, f: Forms): string {
  const a = Math.abs(n) % 10, b = Math.abs(n) % 100;
  const s = lang === 'ru' ? f.ru[a === 1 && b !== 11 ? 0 : a >= 2 && a <= 4 && (b < 12 || b > 14) ? 1 : 2] : f[lang === 'es' ? 'es' : 'en'][n === 1 ? 0 : 1];
  return s.split('{n}').join(String(n));
}
/** Only the word of a count, for places where the number stands apart: nWord(2, 'ru', FORMS.friends) → "друга". */
export const nWord = (n: number, lang: Lang, f: Forms) => nForm(n, lang, f).replace(String(n), '').trim();
export const FORMS = {
  yrs: { en: ['{n} yr', '{n} yrs'], es: ['{n} año', '{n} años'], ru: ['{n} год', '{n} года', '{n} лет'] },
  mi: { en: ['📍 {n} mi from you', '📍 {n} mi from you'], es: ['📍 A {n} mi de usted', '📍 A {n} mi de usted'], ru: ['📍 {n} миля от вас', '📍 {n} мили от вас', '📍 {n} миль от вас'] },
  jobs: { en: ['🔧 {n} job on NovaFides', '🔧 {n} jobs on NovaFides'], es: ['🔧 {n} trabajo en NovaFides', '🔧 {n} trabajos en NovaFides'], ru: ['🔧 {n} работа на NovaFides', '🔧 {n} работы на NovaFides', '🔧 {n} работ на NovaFides'] },
  suchJobs: { en: ['🔧 {n} such job on NovaFides', '🔧 {n} such jobs on NovaFides'], es: ['🔧 {n} trabajo así en NovaFides', '🔧 {n} trabajos así en NovaFides'], ru: ['🔧 {n} такая работа на NovaFides', '🔧 {n} такие работы на NovaFides', '🔧 {n} таких работ на NovaFides'] },
  // An unpaid invoice past its due day (the pro's account page and job page).
  late: { en: ['Overdue by {n} day', 'Overdue by {n} days'], es: ['Vencida hace {n} día', 'Vencida hace {n} días'], ru: ['Просрочен на {n} день', 'Просрочен на {n} дня', 'Просрочен на {n} дней'] },
  // The oldest of several overdue invoices (Money on Today): "the oldest by 13 days".
  lateOld: { en: ['the oldest by {n} day', 'the oldest by {n} days'], es: ['la más antigua, hace {n} día', 'la más antigua, hace {n} días'], ru: ['самый старый — на {n} день', 'самый старый — на {n} дня', 'самый старый — на {n} дней'] },
  invoices: { en: ['{n} invoice', '{n} invoices'], es: ['{n} factura', '{n} facturas'], ru: ['{n} счёт', '{n} счёта', '{n} счетов'] },
  // The client's words for the same thing (My bills), and the client's orders that wait for their step (Profile).
  days: { en: ['{n} day', '{n} days'], es: ['{n} día', '{n} días'], ru: ['{n} день', '{n} дня', '{n} дней'] },
  months: { en: ['{n} month', '{n} months'], es: ['{n} mes', '{n} meses'], ru: ['{n} месяц', '{n} месяца', '{n} месяцев'] },
  hours: { en: ['{n} hour', '{n} hours'], es: ['{n} hora', '{n} horas'], ru: ['{n} час', '{n} часа', '{n} часов'] },
  bills: { en: ['{n} bill', '{n} bills'], es: ['{n} factura', '{n} facturas'], ru: ['{n} счёт', '{n} счёта', '{n} счетов'] },
  waitYou: { en: ['{n} waits for you', '{n} wait for you'], es: ['{n} pedido le espera', '{n} pedidos le esperan'], ru: ['{n} заказ ждёт вас', '{n} заказа ждут вас', '{n} заказов ждут вас'] },
  // Reminders about an unpaid invoice that went out to the client (automatic ones and the pro's "Remind now").
  reminders: { en: ['{n} reminder sent', '{n} reminders sent'], es: ['{n} recordatorio enviado', '{n} recordatorios enviados'], ru: ['отправлено напоминаний: {n}', 'отправлено напоминаний: {n}', 'отправлено напоминаний: {n}'] },
  pros: { en: ['{n} pro', '{n} pros'], es: ['{n} profesional', '{n} profesionales'], ru: ['{n} мастер', '{n} мастера', '{n} мастеров'] },
  // The Calendar tab: visits in the next 7 days, and busy times read from the pro's own calendar.
  visits: { en: ['{n} visit', '{n} visits'], es: ['{n} visita', '{n} visitas'], ru: ['{n} визит', '{n} визита', '{n} визитов'] },
  reviewsN: { en: ['{n} review', '{n} reviews'], es: ['{n} reseña', '{n} reseñas'], ru: ['{n} отзыв', '{n} отзыва', '{n} отзывов'] },
  // A pro page shows the 5 newest reviews first; this opens the rest (shown only from 7 reviews).
  allReviews: { en: ['Show {n} review', 'Show all {n} reviews'], es: ['Ver {n} reseña', 'Ver las {n} reseñas'], ru: ['Показать все отзывы: {n}', 'Показать все {n} отзыва', 'Показать все {n} отзывов'] },
  // A pro's service area in words; {city} is filled in after (the pro's town, in English).
  withinMi: { en: ['Within {n} mile of {city}.', 'Within {n} miles of {city}.'], es: ['Hasta {n} milla de {city}.', 'Hasta {n} millas de {city}.'], ru: ['В пределах {n} мили от {city}.', 'В пределах {n} миль от {city}.', 'В пределах {n} миль от {city}.'] },
  withinMiOnly: { en: ['Within {n} mile.', 'Within {n} miles.'], es: ['Hasta {n} milla.', 'Hasta {n} millas.'], ru: ['В пределах {n} мили.', 'В пределах {n} миль.', 'В пределах {n} миль.'] },
  // How fast a pro usually answers a new client's first message.
  // A company page: its checked technicians, and the office's own ratings (how visits were organized).
  techs: { en: ['{n} technician', '{n} technicians'], es: ['{n} técnico', '{n} técnicos'], ru: ['{n} мастер', '{n} мастера', '{n} мастеров'] },
  /** The technicians of a company who do the job searched for. */
  techsDo: { en: ['{n} technician does this job', '{n} technicians do this job'], es: ['{n} técnico hace este trabajo', '{n} técnicos hacen este trabajo'], ru: ['эту работу делает {n} мастер', 'эту работу делают {n} мастера', 'эту работу делают {n} мастеров'] },
  /** Companies and pros together in one list. */
  lines: { en: ['{n} found', '{n} found'], es: ['{n} encontrado', '{n} encontrados'], ru: ['Найдено: {n}', 'Найдено: {n}', 'Найдено: {n}'] },
  miles: { en: ['{n} mi', '{n} mi'], es: ['{n} mi', '{n} mi'], ru: ['{n} миля', '{n} мили', '{n} миль'] },
  ratings: { en: ['{n} rating', '{n} ratings'], es: ['{n} calificación', '{n} calificaciones'], ru: ['{n} оценка', '{n} оценки', '{n} оценок'] },
  busyBlocks: { en: ['{n} busy block ahead', '{n} busy blocks ahead'], es: ['{n} bloque ocupado por delante', '{n} bloques ocupados por delante'], ru: ['впереди {n} занятый отрезок', 'впереди {n} занятых отрезка', 'впереди {n} занятых отрезков'] },
  // The line at the top of the home page for a returning client: "Your requests: 2 open · 1 new message".
  openReqs: { en: ['{n} open', '{n} open'], es: ['{n} abierta', '{n} abiertas'], ru: ['{n} открытая', '{n} открытые', '{n} открытых'] },
  newMsgs: { en: ['{n} new message', '{n} new messages'], es: ['{n} mensaje nuevo', '{n} mensajes nuevos'], ru: ['{n} новое сообщение', '{n} новых сообщения', '{n} новых сообщений'] },
  // Unread messages and quotes in one chat of the chat list.
  fresh: { en: ['{n} new', '{n} new'], es: ['{n} nuevo', '{n} nuevos'], ru: ['{n} новое', '{n} новых', '{n} новых'] },
  // The social pages: friends, posts, answers, projects, people who asked after seeing a work.
  friends: { en: ['{n} friend', '{n} friends'], es: ['{n} amigo', '{n} amigos'], ru: ['{n} друг', '{n} друга', '{n} друзей'] },
  common: { en: ['{n} friend in common', '{n} friends in common'], es: ['{n} amigo en común', '{n} amigos en común'], ru: ['{n} общий друг', '{n} общих друга', '{n} общих друзей'] },
  // The public record of a pro: the number stands apart, over these words.
  addedBy: { en: ['pro added this pro as a friend', 'pros added this pro as a friend'], es: ['profesional agregó este perfil a sus amigos', 'profesionales agregaron este perfil a sus amigos'], ru: ['мастер добавил в друзья', 'мастера добавили в друзья', 'мастеров добавили в друзья'] },
  // Colleagues who joined by the pro's own link; how far a pro is from a town that was searched ({city} is filled in after).
  cameBy: { en: ['{n} colleague came by your link', '{n} colleagues came by your link'], es: ['{n} colega llegó por su enlace', '{n} colegas llegaron por su enlace'], ru: ['По вашей ссылке пришёл {n} коллега', 'По вашей ссылке пришли {n} коллеги', 'По вашей ссылке пришли {n} коллег'] },
  miFrom: { en: ['{n} mi from {city}', '{n} mi from {city}'], es: ['A {n} mi de {city}', 'A {n} mi de {city}'], ru: ['{n} миля от {city}', '{n} мили от {city}', '{n} миль от {city}'] },
  posts: { en: ['{n} post', '{n} posts'], es: ['{n} publicación', '{n} publicaciones'], ru: ['{n} запись', '{n} записи', '{n} записей'] },
  friendPhotos: { en: ['{n} photo for friends', '{n} photos for friends'], es: ['{n} foto para amigos', '{n} fotos para amigos'], ru: ['{n} фото для друзей', '{n} фото для друзей', '{n} фото для друзей'] },
  answers: { en: ['{n} answer', '{n} answers'], es: ['{n} respuesta', '{n} respuestas'], ru: ['{n} ответ', '{n} ответа', '{n} ответов'] },
  comments: { en: ['{n} comment', '{n} comments'], es: ['{n} comentario', '{n} comentarios'], ru: ['{n} комментарий', '{n} комментария', '{n} комментариев'] },
  replies: { en: ['{n} reply', '{n} replies'], es: ['{n} respuesta', '{n} respuestas'], ru: ['{n} ответ', '{n} ответа', '{n} ответов'] },
  // Neighbors: who would see my question, what came in answer, and the line on a pro's page ({who}: the pro's first name).
  nbSee: { en: ['{n} neighbor from {city} will see it.', '{n} neighbors from {city} will see it.'], es: ['La verá {n} vecino de {city}.', 'La verán {n} vecinos de {city}.'], ru: ['Вопрос увидит {n} сосед из {city}.', 'Вопрос увидят {n} соседа из {city}.', 'Вопрос увидят {n} соседей из {city}.'] },
  nbRecs: { en: ['{n} recommendation', '{n} recommendations'], es: ['{n} recomendación', '{n} recomendaciones'], ru: ['{n} рекомендация', '{n} рекомендации', '{n} рекомендаций'] },
  nbFor: { en: ['{n} neighbor recommends {who}', '{n} neighbors recommend {who}'], es: ['{n} vecino recomienda a {who}', '{n} vecinos recomiendan a {who}'], ru: ['{n} сосед советует {who}', '{n} соседа советуют {who}', '{n} соседей советуют {who}'] },
  projects: { en: ['{n} project', '{n} projects'], es: ['{n} proyecto', '{n} proyectos'], ru: ['{n} проект', '{n} проекта', '{n} проектов'] },
  doneJobs: { en: ['{n} finished job', '{n} finished jobs'], es: ['{n} trabajo terminado', '{n} trabajos terminados'], ru: ['{n} завершённый заказ', '{n} завершённых заказа', '{n} завершённых заказов'] },
  workAsks: { en: ['{n} request from this work', '{n} requests from this work'], es: ['{n} solicitud por este trabajo', '{n} solicitudes por este trabajo'], ru: ['{n} запрос по этой работе', '{n} запроса по этой работе', '{n} запросов по этой работе'] },
  savedYou: { en: ['{n} person saved you', '{n} people saved you'], es: ['{n} persona le guardó', '{n} personas le guardaron'], ru: ['вас сохранил {n} человек', 'вас сохранили {n} человека', 'вас сохранили {n} человек'] },
  more: { en: ['+{n} pro', '+{n} pros'], es: ['+{n} profesional', '+{n} profesionales'], ru: ['ещё {n} мастер', 'ещё {n} мастера', 'ещё {n} мастеров'] },
  found: { en: ['{n} pro found', '{n} pros found'], es: ['{n} profesional encontrado', '{n} profesionales encontrados'], ru: ['Найден {n} мастер', 'Найдено {n} мастера', 'Найдено {n} мастеров'] },
  // Pros who do not list the client's area: "other", never "nearby" (they may work far away or have no area set).
  travel: { en: ['{n} other pro may still travel to you: ask.', '{n} other pros may still travel to you: ask.'], es: ['{n} profesional más quizá vaya a su domicilio: pregunte.', '{n} profesionales más quizá vayan a su domicilio: pregunte.'], ru: ['Ещё {n} мастер, возможно, приедет к вам: спросите.', 'Ещё {n} мастера, возможно, приедут к вам: спросите.', 'Ещё {n} мастеров, возможно, приедут к вам: спросите.'] },
  milesNow: { en: ['about {n} mi from the job now', 'about {n} mi from the job now'], es: ['a cerca de {n} milla del trabajo ahora', 'a unas {n} millas del trabajo ahora'], ru: ['сейчас около {n} мили до заказа', 'сейчас около {n} миль до заказа', 'сейчас около {n} миль до заказа'] },
  milesWork: { en: ['works about {n} mi from the job', 'works about {n} mi from the job'], es: ['trabaja a cerca de {n} milla del trabajo', 'trabaja a unas {n} millas del trabajo'], ru: ['работает примерно в {n} миле от заказа', 'работает примерно в {n} милях от заказа', 'работает примерно в {n} милях от заказа'] },
  unpaidFor: { en: ['Unpaid for {n} day', 'Unpaid for {n} days'], es: ['Sin pagar desde hace {n} día', 'Sin pagar desde hace {n} días'], ru: ['Не оплачен {n} день', 'Не оплачен {n} дня', 'Не оплачен {n} дней'] },
  unpaidOld: { en: ['the oldest unpaid for {n} day', 'the oldest unpaid for {n} days'], es: ['la más antigua, sin pagar desde hace {n} día', 'la más antigua, sin pagar desde hace {n} días'], ru: ['самый старый не оплачен {n} день', 'самый старый не оплачен {n} дня', 'самый старый не оплачен {n} дней'] },
  cameBack: { en: ['{n} client who came back', '{n} clients who came back'], es: ['{n} cliente que volvió', '{n} clientes que volvieron'], ru: ['{n} клиент вернулся', '{n} клиента вернулись', '{n} клиентов вернулись'] },
  withWarranty: { en: ['{n} job with a warranty from the pro', '{n} jobs with a warranty from the pro'], es: ['{n} trabajo con garantía del profesional', '{n} trabajos con garantía del profesional'], ru: ['{n} работа с гарантией мастера', '{n} работы с гарантией мастера', '{n} работ с гарантией мастера'] },
  outsideRev: { en: ['Also: {n} review from a past client for work outside NovaFides. It is kept apart and is not part of the numbers above.', 'Also: {n} reviews from past clients for work outside NovaFides. They are kept apart and are not part of the numbers above.'], es: ['Además: {n} reseña de un cliente anterior por un trabajo fuera de NovaFides. Se guarda aparte y no forma parte de los números de arriba.', 'Además: {n} reseñas de clientes anteriores por trabajos fuera de NovaFides. Se guardan aparte y no forman parte de los números de arriba.'], ru: ['Ещё {n} отзыв от прежних клиентов о работе вне NovaFides. Он хранится отдельно и не входит в числа выше.', 'Ещё {n} отзыва от прежних клиентов о работе вне NovaFides. Они хранятся отдельно и не входят в числа выше.', 'Ещё {n} отзывов от прежних клиентов о работе вне NovaFides. Они хранятся отдельно и не входят в числа выше.'] },
  jobsN: { en: ['{n} job', '{n} jobs'], es: ['{n} trabajo', '{n} trabajos'], ru: ['{n} работа', '{n} работы', '{n} работ'] },
  cameAgain: { en: ['{n} client booked you more than once.', '{n} clients booked you more than once.'], es: ['{n} cliente le contrató más de una vez.', '{n} clientes le contrataron más de una vez.'], ru: ['{n} клиент обращался к вам не один раз.', '{n} клиента обращались к вам не один раз.', '{n} клиентов обращались к вам не один раз.'] },
  pageViews: { en: ['{n} page view', '{n} page views'], es: ['{n} visita a la página', '{n} visitas a la página'], ru: ['{n} просмотр страницы', '{n} просмотра страницы', '{n} просмотров страницы'] },
  newChats: { en: ['{n} new chat', '{n} new chats'], es: ['{n} chat nuevo', '{n} chats nuevos'], ru: ['{n} новый чат', '{n} новых чата', '{n} новых чатов'] },
  jobsBooked: { en: ['{n} job booked', '{n} jobs booked'], es: ['{n} trabajo reservado', '{n} trabajos reservados'], ru: ['{n} заказ записан', '{n} заказа записано', '{n} заказов записано'] },
  jobsDone: { en: ['{n} job done', '{n} jobs done'], es: ['{n} trabajo hecho', '{n} trabajos hechos'], ru: ['{n} заказ выполнен', '{n} заказа выполнено', '{n} заказов выполнено'] },
  chatsWait: { en: ['Messages: {n} chat waiting for you', 'Messages: {n} chats waiting for you'], es: ['Mensajes: {n} chat espera su respuesta', 'Mensajes: {n} chats esperan su respuesta'], ru: ['Сообщения: {n} чат ждёт вашего ответа', 'Сообщения: {n} чата ждут вашего ответа', 'Сообщения: {n} чатов ждут вашего ответа'] },
} satisfies Record<string, Forms>;
/** "2 years of experience" with the right word form: Russian has three (1 год, 2 года, 5 лет). */
export function yearsWord(n: number, lang: Lang): string {
  if (lang === 'ru') { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? 'год опыта' : a >= 2 && a <= 4 && (b < 12 || b > 14) ? 'года опыта' : 'лет опыта'; }
  if (lang === 'es') return n === 1 ? 'año de experiencia' : 'años de experiencia';
  return n === 1 ? 'year of experience' : 'years of experience';
}
