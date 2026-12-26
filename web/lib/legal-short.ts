// Small legal texts used in forms (kept apart from the long Terms and Privacy so pages stay light).
import type { Lang } from './i18n-core';

export const LEGAL_VERSION = '2026-12-25';
export const CONTACT_EMAIL = 'support@novafides.pro';

/** Short notice shown where a quote is sent or accepted and where a visit is booked. */
export const DISCLAIMER: Record<Lang, string> = {
  en: 'NovaFides is an information platform. It is not a party to the agreement between the client and the pro: the scope of work, price, payment, timing and warranty are agreed directly between them. Each pro and each company is an independent business responsible for its own licenses, permits and insurance.',
  es: 'NovaFides es una plataforma de información. No es parte del acuerdo entre el cliente y el profesional: el alcance del trabajo, el precio, el pago, los plazos y la garantía se acuerdan directamente entre ellos. Cada profesional y cada empresa es un negocio independiente, responsable de sus propias licencias, permisos y seguro.',
  ru: 'NovaFides — информационная площадка. Она не является стороной договора между клиентом и мастером: объём работ, цена, оплата, сроки и гарантия согласуются напрямую между ними. Каждый мастер и каждая компания — независимый исполнитель и сами отвечают за свои лицензии, разрешения и страховку.',
};

/** The same notice in one line with the Terms link, for pages seen again and again (the order page, a quote card in the
 *  chat or the order). The full text stays on the forms where a job starts: booking, asking for a quote, writing a quote. */
export const DISCLAIMER_SHORT: Record<Lang, string> = {
  en: 'You agree on the job directly with the pro; NovaFides is not a party to it.',
  es: 'El trabajo se acuerda directamente con el profesional; NovaFides no es parte del acuerdo.',
  ru: 'Работу вы согласуете напрямую с мастером; NovaFides не является стороной договора.',
};
/** …and for the other side, the pro, the technician and the office: they agree on it with the client. */
export const DISCLAIMER_SHORT_PRO: Record<Lang, string> = {
  en: 'You agree on the job directly with the client; NovaFides is not a party to it.',
  es: 'El trabajo se acuerda directamente con el cliente; NovaFides no es parte del acuerdo.',
  ru: 'Работу вы согласуете напрямую с клиентом; NovaFides не является стороной договора.',
};

/** California home-improvement rules, shown to pros when a quote is over $500. */
export const CA_PRO_NOTE: Record<Lang, string> = {
  en: 'California: for home-improvement work over $500, a licensed contractor must use a written contract with the required notices, and the down payment may not exceed 10% of the contract price or $1,000, whichever is less (Business and Professions Code §7159). This quote is not that contract.',
  es: 'California: para trabajos de mejoras del hogar de más de $500, el contratista con licencia debe usar un contrato escrito con los avisos requeridos, y el anticipo no puede superar el 10 % del precio o $1,000, lo que sea menor (Código de Negocios y Profesiones §7159). Este presupuesto no es ese contrato.',
  ru: 'Калифорния: для работ по дому дороже $500 лицензированный подрядчик обязан заключить письменный договор с обязательными уведомлениями, а предоплата не может превышать 10% цены или $1,000 — что меньше (Business and Professions Code §7159). Эта смета не заменяет такой договор.',
};

