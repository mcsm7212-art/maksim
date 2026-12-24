/**
 * Finding a pro or a company by name. People type a name the way they heard it: in Russian letters ("Максим"), with
 * another spelling ("Maxim", "Maksym"), with a slip ("Sergy") or only its start ("Maks"). Both sides are turned into one
 * simple sound key and compared word by word. Similar names all come back, the closest first; the client picks.
 * Pure text work, shared by the server and the tests (names on the site are written in Latin letters only).
 */
const CYR: Record<string, string> = { а: 'a', б: 'b', в: 'v', г: 'g', ґ: 'g', д: 'd', е: 'e', ё: 'e', є: 'e', ж: 'zh', з: 'z', и: 'i', і: 'i', ї: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'iu', я: 'ia' };
/** Lower case, Latin letters, no accents or apostrophes, single spaces. */
export const plainName = (s: string) => s.toLowerCase().replace(/[а-яёіїєґ]/g, (c) => CYR[c] ?? c).normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/['’`.]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
/** How a word sounds, roughly: x=ks, kh=h, ph=f, c=k or s, y and j=i, w=v, a double letter is one. */
export const soundKey = (w: string) => plainName(w).replace(/shch/g, 'sch').replace(/chr/g, 'kr').replace(/kh/g, 'h').replace(/ph/g, 'f').replace(/th/g, 't').replace(/x/g, 'ks').replace(/ck/g, 'k')
  .replace(/c(?=[eiy])/g, 's').replace(/c(?!h)/g, 'k').replace(/qu/g, 'k').replace(/w/g, 'v').replace(/[yj]/g, 'i').replace(/(^|\s)ie/g, '$1e').replace(/gu(?=[ei])/g, 'g')
  .replace(/i+/g, 'i').replace(/([a-z])\1+/g, '$1');

// The same name in another alphabet or its everyday short form, where the sound key alone does not meet: one line, one name.
const SAME = ['jose хосе pepe', 'juan хуан', 'jorge хорхе', 'jesus хесус', 'javier хавьер', 'julio хулио', 'jaime хайме', 'angel анхель', 'guillermo гильермо memo', 'francisco paco pancho',
  'john джон jon', 'james джеймс jim jimmy джим', 'michael майкл mike майк', 'william уильям вильям bill билл', 'robert bob боб', 'george джордж', 'joseph джозеф joe джо', 'jack джек', 'jason джейсон', 'steven stephen steve стивен стив',
  'thomas томас tom том', 'andrew эндрю andy энди drew дрю', 'charles чарльз чарли', 'matthew мэтью matt мэтт', 'david дэвид dave дейв', 'daniel дэниел даниэль dan дэн', 'anthony tony тони энтони', 'edward эдвард ed эд',
  'alexander aleksandr александр саша sasha alex алекс', 'aleksey alexey alexei алексей леша lyosha', 'mikhail михаил миша misha', 'dmitry dmitri дмитрий дима dima', 'sergey sergei сергей сережа', 'evgeny yevgeny evgeniy yevgeniy евгений женя zhenya',
  'vladimir владимир вова volodymyr vova', 'nikolay nikolai mykola николай коля kolya', 'pavel павел паша pasha pavlo', 'yuri yuriy юрий юра yura', 'ivan иван ваня vanya', 'konstantin константин костя kostya', 'maksim maxim maksym максим макс max'];
const NAME = new Map<string, number>(); SAME.forEach((l, i) => l.split(' ').forEach((w) => NAME.set(soundKey(w), i)));

/** One slip: a letter wrong, missing, extra, or two swapped. */
function oneSlip(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const x = a.slice(i), y = b.slice(i);
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x.length > 1 && x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}
/** How well a typed word fits a word of a name: 3 the same word, 2 the same sound or another form of the name, 1 its start or one slip, 0 no. */
export function wordFit(typed: string, word: string): 0 | 1 | 2 | 3 {
  const a = soundKey(typed), b = soundKey(word);
  if (!a || !b) return 0; if (plainName(typed) === plainName(word)) return 3;
  if (a === b || (NAME.has(a) && NAME.get(a) === NAME.get(b))) return 2;
  if (a.length >= 3 && b.startsWith(a)) return 1;
  return a.length >= 5 && b.length >= 5 && a[0] === b[0] && oneSlip(a, b) ? 1 : 0;
}

// Words that say a trade or a kind of business, not who: "Peninsula Pipe Co" is found by "peninsula", never by "pipe".
const COMMON = /^(plumb\w*|pipe\w*|drain\w*|root\w*|sewer|leak\w*|water|electric\w*|light\w*|power|handy\w*|construct\w*|contract\w*|build\w*|remodel\w*|roof\w*|paint\w*|floor\w*|tile|repair\w*|fix\w*|install\w*|servic\w*|solution\w*|home|homes|house|compan\w*|co|corp|inc|llc|ltd|group|works?|team|and|the|of|for|pro|pros|bay|area|test|company|мастер\w*|сантех\w*|электрик\w*|хендимен\w*|строител\w*|компани\w*|plomer\w*|electricista|empresa|maestro)$/i;
const FILLER = /^(and|the|co|corp|inc|llc|ltd|company)$/;
// Compared as the words are after plainName (Cyrillic words become Latin there).
const common = (w: string) => COMMON.test(w) || /^(master|santeh|elektrik|hendimen|stroitel|kompani)/.test(w);

// A Russian name in a sentence bends ("найти Макса", "к Максу"): tried without the ending too, unless it is a whole name ("Алексей").
const unbent = (typed: string) => typed.replace(/[а-яё]{4,}/gi, (w) => (NAME.has(soundKey(w)) ? w : w.replace(/(ом|ем|ой|ей|а|у|е|я|ю)$/i, '')));

/**
 * How well the typed words fit a pro's or a company's name: 4 the whole name; 3 every telling word is in it; 2 the same
 * by sound or in another form of the name; 1 only a start or a slip; 0 not this one. Trade and company words alone never
 * find anybody.
 */
export function nameFit(typed: string, names: (string | null | undefined)[]): 0 | 1 | 2 | 3 | 4 {
  const f = fit(typed, names); if (f > 1) return f;
  const u = unbent(typed); return u === typed ? f : (Math.max(f, Math.min(2, fit(u, names))) as 0 | 1 | 2);
}
function fit(typed: string, names: (string | null | undefined)[]): 0 | 1 | 2 | 3 | 4 {
  const T = plainName(typed).split(' ').filter(Boolean); if (!T.length || T.length > 6) return 0;
  const bare = (w: string[]) => w.filter((x) => !FILLER.test(x)).map(soundKey).join(' ');
  let best: 0 | 1 | 2 | 3 | 4 = 0;
  for (const n of names) {
    const N = plainName(n ?? '').split(' ').filter(Boolean); if (!N.length) continue;
    const whole = bare(T); if (whole.length >= 3 && whole === bare(N) && (whole.includes(' ') || plainName(typed) === plainName(n!))) return 4;
    // The telling words must all be in the name, each in its own place; a trade word may stand beside them ("plumber Max").
    const tell = T.filter((w) => !common(w)); const both = T.length > 1 && !tell.length ? T : tell; if (!both.length) continue;
    const left = [...N]; let got = 3;
    for (const w of both) {
      let at = -1, f = 0; left.forEach((x, i) => { const k = wordFit(w, x); if (k > f && !(common(x) && tell.length && k < 3)) { f = k; at = i; } });
      if (!f || (!tell.length && f < 3)) { got = 0; break; }
      left.splice(at, 1); got = Math.min(got, f);
    }
    if (got > best) best = got as 1 | 2 | 3;
  }
  return best;
}
