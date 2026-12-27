// The words that stand in nearly every sentence of one language and in none of the other. (Words that both have, "no", "me", "a", "favor", "era", tell nothing.)
const EN = new Set('the and for with to of in on my i i\'m i\'ll it\'s don\'t we you your an is are was were be been at by from or our it its this that these have has had will can not but so if they he she his her their us there here what when where how who which why would could should did does done do just very good great nice best bad perfect excellent sure yes thanks thank please hello hi new need needs want get got came went all any out up off back before after about than then too one two today tomorrow yesterday now again see time day week morning work works worked working job fix fixed install installed replace replaced repair repaired problem leak leaks leaking broken water sink faucet toilet pipe valve heater drain kitchen bathroom door wall light outlet house home clean price quote photo call help'.split(' '));
const ES = new Set('el la los las un una unos unas de del al y en es esta estan este esto ese eso que con para por porque muy mas pero como cuando donde cuanto mi mis se su sus nos les lo si ya tambien todo todos toda mucho mucha muchos muchas soy estoy somos tengo tiene hay fue ser hacer hizo voy hasta desde entre otro otra buenos buenas bien bueno buena buen excelente perfecto recomiendo rapido quiero puede puedo pueden trabajo trabajos servicio presupuesto solicitud casa agua llave lavabo fuga gotea funciona tuberia calentador caliente inodoro luz puerta pared techo ventana enchufe tubo roto rota instalar arreglar reparar pintar cambiar cambio cambiado nuevo nueva precio hoy ayer dia hora tiempo acuerdo'.split(' '));
/** Spanish by themselves, also as the whole message. */
const SURE = new Set('hola gracias necesito plomero grifo cocina ducha fregadero'.split(' '));

/** The language somebody's own words are written in, for the `lang` of the place that shows them: without it a screen reader reads a Russian question
 *  on an English page with an English voice. Nothing when it cannot be told (a name, a number, one word, a language that is none of these): then the
 *  language of the page counts, as if nothing were said. `short`: what one word counts as where it is nearly always English ("Labor" on a pro's bill). */
export function textLang(text: string | null | undefined, short?: 'en'): 'en' | 'es' | 'ru' | 'uk' | undefined {
  const s = (text ?? '').replace(/https?:\/\/\S+|\S*[@\d]\S*/g, ' ').toLowerCase().replace(/’/g, "'"); // (links, addresses, numbers and codes are no words)
  const cyr = s.match(/[\u0400-\u052f]/g)?.length ?? 0, latin = s.match(/[a-z\u00c0-\u024f\u1e00-\u1eff]/g)?.length ?? 0, all = s.match(/\p{L}/gu)?.length ?? 0;
  if (cyr > 1 && cyr * 2 >= latin) return /[іїєґ]/.test(s) ? 'uk' : 'ru'; // (names of parts and streets stay in Latin letters)
  if (all - cyr - latin > latin / 2) return undefined;
  const w = s.match(/[a-z\u00c0-\u024f\u1e00-\u1eff']+/g) ?? [], other = /[^a-z'áéíóúüñ]/.test(w.join('')); // (letters of a third language)
  const en = w.filter((x) => EN.has(x)).length;
  const es = w.reduce((n, x) => n + (SURE.has(x) ? 2 : ES.has(x) || /[áéíóúñ]|(cion|miento|[ai]do)s?$/.test(x) ? 1 : 0), /[¿¡]/.test(s) ? 2 : 0);
  if (en > es) return 'en';
  if (es > 1 && es > en) return other ? undefined : 'es';
  if (es || cyr || other) return undefined;
  // none of these words: a short line like "Neat pipes." is English, unless its words end as Spanish and Italian ones do, or none of them is spelled
  // as only an English word is: "Martes mejor" tells nothing
  const long = w.filter((x) => x.length > 2);
  return long.length > 1 && long.filter((x) => /[ao]s?$/.test(x)).length * 3 <= long.length && long.some((x) => /[wk']|[gpst]h|([bdfgmopstz])\1|[bcfghjkmptvwy]$|[^aeiou]s$/.test(x)) ? 'en' : short;
}
