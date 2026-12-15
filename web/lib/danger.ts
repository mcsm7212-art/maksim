// An active gas leak is an emergency, not a job to price: words for it in English, Spanish and Russian.
// Planned gas work ("gas line for a stove", "seismic gas valve") is not matched and opens the normal search.
const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ');
const GAS = [
  // English
  /\bsmell(s|ed|ing)?( of| like)? (natural )?gas\b/, /\bgas (smell|odou?r|leak|is leaking|leaking|hiss)/, /\bleak(ing|s)? gas\b/, /\bhiss(ing)? (sound )?(from|of|near)? ?(the )?gas\b/,
  /\brotten eggs?\b/, /\bsulfur smell\b/,
  // Spanish (accents are removed first)
  /\bhuele a gas\b/, /\bolor a gas\b/, /\bfuga de gas\b/, /\bescape de gas\b/, /\bse (sale|escapa) (el )?gas\b/, /\bhuevo podrido\b/,
  // Russian (ё is read as е)
  /пахнет газом/, /пахнет газ/, /запах газа/, /запах газ/, /утечк[аиуе] газа/, /газ (шипит|пахнет|утекает|травит|идет)/, /травит газ/, /шипит газ/, /тухлых яиц/,
];
/** True when the words describe a gas leak happening now. */
export const gasDanger = (text: string | null | undefined) => { const t = norm(text ?? ''); return t.length > 2 && GAS.some((r) => r.test(t)); };
/** The gas-leak service itself: its page and its search results always show the warning first. */
export const GAS_SERVICES = new Set(['gas-leak-detection-and-repair']);
