// The language of somebody's own words, for a screen reader: said only when it can be told.
// Run: npx tsx --conditions=react-server tests/unit/text-lang.test.ts
import { textLang } from '../../lib/text-lang';

let bad = 0;
const is = (lang: string | undefined, ...texts: (string | null | undefined)[]) => texts.forEach((x) => { const got = textLang(x), ok = got === lang; if (!ok) bad += 1; console.log(`${ok ? 'ok  ' : `FAIL (${got})`} ${lang ?? 'not told'}: ${JSON.stringify(x)}`); });

is('en', 'The kitchen faucet drips when it is closed.', 'New lamps.', 'Neat pipes.', 'On time, clean, fair price.', 'Good work, but he came late.', 'Nice.', 'Thanks!', 'An outlet without power.', 'Quick panel fix.',
  'Bathroom faucet, chrome. 📞 (650) 555-0188', 'I’ll be there at 10:30, don’t worry', 'Can you see https://novafides.pro/pro/pete? He did it.', 'Moved from San Jose to Palo Alto, the piñata stays',
  'We used a Citroën jack for the heater', 'Delta faucet cartridge', 'Señor Lopez came on time and fixed the leak', 'De la Cruz did the job well');
is('ru', 'Почему гудит труба в стене?', 'Под раковиной мокро.', 'Поставил Moen Posi-Temp, код от ворот 1234', 'Да', 'Нужен мастер в Santa Clara', 'Тест 📞 (650) 555-0142');
is('uk', 'Потрібен електрик, вимкнулась половина кухні.');
is('es', '¿Por qué suena la tubería?', 'Muy bonito, gracias.', 'Gracias!', 'Hola', 'Cambio de grifo', 'Grifo roto', 'Llegó a tiempo y dejó todo limpio', 'El grifo de la cocina gotea.', 'Buen trabajo', 'Instalación de lámparas', 'Se rompio el tubo del bano',
  'Necesito un plomero hoy, la casa esta en Palo Alto', '📋 Solicitud de presupuesto');
// too little to go by, both at once, or another language
is(undefined, null, undefined, '', '👍', '(650) 555-0199', 'OK', 'Pete Wp', 'Delta', 'pete@test.local', 'https://novafides.pro/pro/pete', 'Vòi nước bị rò rỉ', '水龙头漏水', 'Não funciona a torneira', 'Fuite sous l’évier, très urgent', 'La puerta / the door',
  'Martes mejor', 'Llame antes', 'He llegado', 'Toilet tapado', 'Buscar profesional', 'Sin presion', 'Trae tus herramientas'); // (short Spanish without accents is not taken for English)
// one word on a pro's bill is English, unless it says otherwise
for (const [x, lang] of [['Labor', 'en'], ['Cartridge', 'en'], ['Картридж', 'ru'], ['Grifo', 'es'], ['Sửa vòi', undefined]] as const) { const got = textLang(x, 'en'), ok = got === lang; if (!ok) bad += 1; console.log(`${ok ? 'ok  ' : `FAIL (${got})`} on a bill, ${lang ?? 'not told'}: ${x}`); }
if (bad) { console.log(`${bad} failed`); process.exit(1); }
console.log('all passed');
