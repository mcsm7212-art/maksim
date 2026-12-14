// Names, problems and messages for the bot swarm. Plain data, no logic beyond small pickers.
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const chance = (p) => Math.random() < p;

const FIRST = ['James', 'Maria', 'Wei', 'Olga', 'Carlos', 'Aisha', 'Dmitri', 'Linh', 'Rosa', 'Igor', 'Priya', 'Tom', 'Ana', 'Sergei', 'Kenji', 'Fatima',
  'Luis', 'Natalia', 'Hiro', 'Elena', 'David', 'Svetlana', 'Miguel', 'Grace', 'Pavel', 'Sofia', 'Andre', 'Yuki', 'Omar', 'Irina', 'Jorge', 'Mei',
  'Viktor', 'Lucia', 'Ahmed', 'Tatiana', 'Diego', 'Nora', 'Alexei', 'Carmen', 'Raj', 'Anya', 'Pedro', 'Hana', 'Boris', 'Isabel', 'Minh', 'Lena'];
const LAST = ['Smith', 'Garcia', 'Chen', 'Ivanova', 'Lopez', 'Khan', 'Petrov', 'Nguyen', 'Martinez', 'Sokolov', 'Patel', 'Brown', 'Silva', 'Volkov',
  'Tanaka', 'Hassan', 'Hernandez', 'Kuznetsova', 'Sato', 'Popova', 'Wilson', 'Morozova', 'Ramirez', 'Kim', 'Novak', 'Rossi', 'Lee', 'Orlov', 'Diaz', 'Park'];

const PRO_BIO = {
  plumbing: ['Leaks, drains, water heaters. Clean work, fair price.', 'Residential plumber, 15 years in the Bay Area.', 'Fast repairs, I explain every step before I start.'],
  electrical: ['Outlets, panels, EV chargers. Safe and tidy.', 'Licensed electrician for homes and small offices.', 'Lighting and wiring fixes, same week.'],
  handyman: ['Small jobs done right: mounting, doors, drywall.', 'Your to-do list in one visit.', 'Furniture assembly, TV mounting, minor repairs.'],
  construction: ['Bathroom and kitchen remodels from start to finish.', 'Decks, fences and room additions.', 'Remodeling with clear estimates and timelines.'],
};

// What a client needs, per trade, in the client's language.
const PROBLEMS = {
  plumbing: {
    en: ['Kitchen sink is clogged and water backs up', 'Water heater makes a popping noise', 'Toilet runs all the time', 'Leak under the bathroom sink', 'Low water pressure in the shower', 'Garbage disposal hums but does not spin'],
    ru: ['Засорилась раковина на кухне, вода стоит', 'Бойлер щёлкает и шумит', 'Унитаз постоянно подтекает', 'Течёт под раковиной в ванной', 'Слабый напор в душе'],
    es: ['El fregadero está tapado', 'El calentador de agua hace ruido', 'El inodoro no deja de correr', 'Hay una fuga debajo del lavabo'],
  },
  electrical: {
    en: ['Half the outlets in the living room stopped working', 'Need an EV charger in the garage', 'Breaker trips when the microwave runs', 'Want to replace old light fixtures', 'Ceiling fan wobbles and buzzes'],
    ru: ['Половина розеток в гостиной не работает', 'Нужна зарядка для электромобиля в гараже', 'Выбивает автомат, когда включаю микроволновку'],
    es: ['Varios enchufes dejaron de funcionar', 'Necesito un cargador para auto eléctrico', 'Se bota el breaker con el microondas'],
  },
  handyman: {
    en: ['Need to mount a 65 inch TV on drywall', 'Front door does not close properly', 'Hole in the drywall after moving furniture', 'Assemble two IKEA wardrobes', 'Replace a broken fence board'],
    ru: ['Повесить телевизор 65 дюймов на стену', 'Входная дверь плохо закрывается', 'Дыра в гипсокартоне, нужно заделать', 'Собрать два шкафа ИКЕА'],
    es: ['Necesito colgar una TV de 65 pulgadas', 'La puerta no cierra bien', 'Hay un hoyo en la pared'],
  },
  construction: {
    en: ['Want to remodel a small bathroom', 'Planning a new deck in the backyard', 'Kitchen remodel, need an estimate', 'Add a small room above the garage'],
    ru: ['Хочу переделать маленькую ванную', 'Нужна новая терраса во дворе', 'Ремонт кухни, нужна смета'],
    es: ['Quiero remodelar un baño pequeño', 'Necesito una terraza nueva', 'Remodelación de cocina, necesito presupuesto'],
  },
};
const SEARCH = { plumbing: ['leaking faucet', 'clogged drain', 'water heater', 'toilet', 'течёт кран', 'fuga de agua'], electrical: ['outlet not working', 'ev charger', 'light fixture', 'не работает розетка'],
  handyman: ['tv mounting', 'drywall repair', 'furniture assembly', 'повесить телевизор'], construction: ['bathroom remodel', 'deck', 'kitchen remodel', 'ремонт ванной'] };

const CLIENT_FOLLOW = {
  en: ['Thanks! When can you come?', 'Is the price final or can it change on site?', 'Can you come on Saturday morning?', 'Here is more detail: it started two days ago.', 'Do you need a photo?', 'Ok, sounds good.'],
  ru: ['Спасибо! Когда сможете прийти?', 'Цена окончательная или может измениться?', 'Можно в субботу утром?', 'Началось два дня назад.', 'Нужно фото?', 'Хорошо, договорились.'],
  es: ['¡Gracias! ¿Cuándo puede venir?', '¿El precio es final?', '¿Puede venir el sábado por la mañana?', 'Empezó hace dos días.'],
};
const PRO_REPLY = ['Hi! I can take a look this week. Could you send a photo?', 'Hello, thanks for reaching out. I will send you a quote now.', 'I can come tomorrow morning. Does 9 am work?',
  'Sounds like a quick fix. Price depends on the part, I will bring a few options.', 'Thanks for the details. Is there easy access to the shut-off valve?', 'Got it. I sent a quote, accept it and pick a time that works.'];
const REVIEW = {
  good: ['On time, clean work, fair price. Would hire again.', 'Explained everything and fixed it fast.', 'Very polite and careful in our home.'],
  mid: ['Job is done, but he was 40 minutes late.', 'Good work, the price was a bit higher than the quote.'],
  bad: ['Did not fix the leak on the first visit, had to come back.', 'Left a mess and did not answer messages for two days.'],
};
const LOUNGE = {
  talk: ['Anyone else seeing longer wait times for water heater parts this month?', 'Best supply house on the Peninsula for PEX fittings?', 'How do you handle clients who cancel at the last minute?'],
  help: ['Need a second pair of hands for a panel swap in San Mateo on Friday.', 'Looking for someone with a drain camera for a job next week.'],
  handoff: ['Booked solid this week, have a toilet replacement in Palo Alto to pass on.', 'Have a small drywall job in Daly City, I cannot take it.'],
  idea: ['Let me copy last week in the calendar with one tap.', 'Show the client address on a map in the order page.', 'Let me attach a PDF to a quote.', 'Remind me a day before each visit.'],
};
const QUESTIONS = [['Why does my faucet drip at night?', 'Kitchen faucet, about 10 years old.', 'plumbing'], ['Is it safe to reset a breaker that keeps tripping?', 'It trips when the dryer runs.', 'electrical'],
  ['What anchors hold a heavy mirror on drywall?', 'The mirror is about 40 lbs.', 'handyman'], ['How long does a small bathroom remodel take?', 'Just shower, vanity and floor.', 'construction']];
const ANSWERS = ['Usually it is a worn cartridge. Turn off the valve under the sink before you open it.', 'Do not keep resetting it. Call an electrician to check the circuit load.',
  'Use toggle bolts or find a stud. Plastic anchors will not hold that weight.', 'Plan for 2 to 4 weeks, depending on permits and tile.', 'Same thing happened to us, a pro fixed it in an hour.'];

// Odd input real people send: very long, emoji, contacts, markup, other scripts, blank.
const EDGE = ['🙂🙂🙂', 'Call me 650-555-0123', 'my email is bot@example.com', 'see https://example.com/photo.jpg', '<b>urgent</b> <script>alert(1)</script>',
  "It's the 2nd floor; door code is 12'34\"", 'مرحبا، أحتاج سباك', '   ', 'x'.repeat(1600), 'Нужен мастер СРОЧНО!!! вода везде 😱😱😱'];

module.exports = { pick, chance, FIRST, LAST, PRO_BIO, PROBLEMS, SEARCH, CLIENT_FOLLOW, PRO_REPLY, REVIEW, LOUNGE, QUESTIONS, ANSWERS, EDGE };
