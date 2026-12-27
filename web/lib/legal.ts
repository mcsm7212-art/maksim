// Terms of Use and Privacy Policy in English, Spanish and Russian.
// DRAFT prepared for review by a California attorney (see docs/legal-notes-for-lawyer.md). English is the controlling version.
import type { Lang } from './i18n-core';

import { CONTACT_EMAIL, LEGAL_VERSION } from './legal-short';
/** The Privacy Policy's own date: it changes without a new version of the Terms people accepted at sign-in. */
const PRIVACY_UPDATED = '2026-12-26';

export type LegalDoc = { title: string; updated: string; intro: string; sections: { h: string; p: string[] }[] };
export { CA_PRO_NOTE, CONTACT_EMAIL, DISCLAIMER, LEGAL_VERSION } from './legal-short';

const C = CONTACT_EMAIL;

const TERMS_EN: LegalDoc = {
  title: 'Terms of Use',
  updated: `Last updated: ${LEGAL_VERSION}`,
  intro: 'These Terms are an agreement between you and NovaFides Marketplace ("NovaFides", "we", "us") about using novafides.pro. By creating an account or using the site you agree to these Terms and to our Privacy Policy. If you do not agree, please do not use the site.',
  sections: [
    { h: '1. What NovaFides is', p: [
      'NovaFides is an information platform. It helps people in the San Francisco Bay Area find independent home-service professionals ("pros") and companies, see their profiles, prices, photos and reviews, send them requests, chat, and keep a record of the work.',
      'NovaFides is not a contractor and does not perform any work. Pros are independent businesses, not our employees, agents or partners. NovaFides is not a party to any agreement between a client and a pro.',
    ] },
    { h: '2. Agreements between clients and pros', p: [
      'The scope of work, price, payment method, schedule, materials, permits and any warranty are agreed directly between the client and the pro. Prices shown on the site, including usual prices and quotes in chat, are information from the pro or market ranges; the final price is what the client and the pro agree.',
      'NovaFides does not process payments between clients and pros, does not hold deposits and does not guarantee the quality, safety, legality or timing of any work.',
      'In California, home-improvement work over $500 by a licensed contractor requires a written contract with the notices required by law, and the down payment may not exceed 10% of the price or $1,000, whichever is less. Unlicensed persons may only take jobs under the limit set by law (currently under $1,000 including labor and materials, with no building permit and no hired workers; a larger job may not be split). Pros are responsible for following these rules.',
    ] },
    { h: '3. Checks and badges', p: [
      'When a badge says that a license, identity or insurance was checked, it means we looked at the information available on the date shown. It is not a guarantee, an endorsement or insurance. You can verify a California license yourself at cslb.ca.gov.',
      'Demo profiles are marked "Demo profile" and are examples only; they cannot be booked.',
    ] },
    { h: '4. Accounts', p: [
      'You must be at least 18 years old. Give accurate information and keep your email account secure, because sign-in codes are sent there. One person may have only one pro profile. You are responsible for activity in your account.',
    ] },
    { h: '5. Rules for pros', p: [
      'Pros must hold every license, registration, permit and insurance required for the work they offer, describe their services and prices honestly, use their own real photos, and post only photos of work they did. Before-and-after photos must not show faces, house numbers, addresses or personal items without the client\'s consent.',
      'NovaFides is free for pros during the launch. If a paid subscription is introduced, we will announce it at least 30 days in advance by email and in the pro account, with the price and start date. Nothing is charged without that notice. NovaFides does not sell leads.',
    ] },
    { h: '6. Reviews', p: [
      'Only a client with a finished job booked through NovaFides can review that job. Reviews must be honest and about the client\'s own experience. We do not remove or hide honest negative reviews and we do not accept payment for reviews. Reviews of work done before or outside NovaFides stand apart on the pro\'s page, are marked so and do not change the rating.',
      'To protect the rating from manipulation, a review whose author follows an unusual pattern may count less in the rating; it stays visible with the reason, and a person reviews it. Reviews that are fake, threatening, abusive, contain personal data or are not about the job may be hidden after a report.',
    ] },
    { h: '7. Content you post', p: [
      'You keep ownership of the photos, texts and other content you post. You give NovaFides a non-exclusive, worldwide, royalty-free license to host, show, resize and share that content on the site and in its promotion of your profile, for as long as it is on the site. You confirm you have the right to post it.',
    ] },
    { h: '8. Prohibited conduct', p: [
      'Do not: post false information; impersonate anyone; harass, threaten or discriminate; post others\' personal data; offer or request payment for reviews; spam; scrape the site; break its security; or use it for anything illegal.',
    ] },
    { h: '9. Links and affiliate links', p: [
      'The site links to other websites, such as stores where a part can be bought. Some Amazon links are affiliate links: as an Amazon Associate, NovaFides earns from qualifying purchases. This does not change the price you pay. We are not responsible for other websites.',
    ] },
    { h: '10. AI features', p: [
      'Some features use artificial intelligence when they are switched on: photo search, part identification and the reply tone check. Their results can be wrong. Check a part number on the old part or ask a pro before buying, and let a pro confirm the job on site.',
    ] },
    { h: '11. Disclaimers', p: [
      'The site is provided "as is" and "as available". To the fullest extent permitted by law, NovaFides disclaims all warranties, express or implied, including merchantability, fitness for a particular purpose and non-infringement, and does not warrant the work, conduct, licenses or insurance of any pro or client.',
    ] },
    { h: '12. Limitation of liability', p: [
      'To the fullest extent permitted by law, NovaFides is not liable for indirect, incidental, special, consequential or punitive damages, or for property damage, personal injury or losses arising from work performed or agreements made between users. Our total liability for any claim relating to the site is limited to $100. Some laws do not allow these limits, so they may not apply to you.',
    ] },
    { h: '13. Indemnity', p: [
      'If you are a pro or company, you agree to defend and indemnify NovaFides against claims arising from your work, your agreements with clients, your content, or your breach of these Terms or the law.',
    ] },
    { h: '14. Disputes between users', p: [
      'Disputes about work, price or payment are between the client and the pro. NovaFides may help: use "Report a problem" inside the order. We may suspend accounts that break these Terms.',
    ] },
    { h: '15. Ending your use', p: [
      'You may stop using the site at any time. A client can delete the account on the My data page; a pro or company account is closed through support. We may suspend or close an account that breaks these Terms. Reviews already published about a pro\'s work stay on the platform.',
    ] },
    { h: '16. Changes', p: [
      'We may update these Terms. For important changes we will notify you by email or on the site before they take effect. If you keep using the site after that, the updated Terms apply.',
    ] },
    { h: '17. Law', p: [
      'These Terms are governed by the laws of the State of California, without regard to conflict-of-laws rules. Translations are provided for convenience; the English version controls.',
    ] },
    { h: '18. Contact', p: [`Questions: ${C}.`] },
  ],
};

const TERMS_ES: LegalDoc = {
  title: 'Términos de uso',
  updated: `Última actualización: ${LEGAL_VERSION}`,
  intro: 'Estos Términos son un acuerdo entre usted y NovaFides Marketplace ("NovaFides", "nosotros") sobre el uso de novafides.pro. Al crear una cuenta o usar el sitio, acepta estos Términos y nuestra Política de privacidad. Si no está de acuerdo, no use el sitio.',
  sections: [
    { h: '1. Qué es NovaFides', p: [
      'NovaFides es una plataforma de información. Ayuda a las personas del Área de la Bahía de San Francisco a encontrar profesionales independientes de servicios para el hogar ("profesionales") y empresas, ver sus perfiles, precios, fotos y reseñas, enviarles solicitudes, chatear y guardar un registro del trabajo.',
      'NovaFides no es contratista y no realiza ningún trabajo. Los profesionales son negocios independientes, no nuestros empleados, agentes ni socios. NovaFides no es parte de ningún acuerdo entre un cliente y un profesional.',
    ] },
    { h: '2. Acuerdos entre clientes y profesionales', p: [
      'El alcance del trabajo, el precio, la forma de pago, el horario, los materiales, los permisos y cualquier garantía se acuerdan directamente entre el cliente y el profesional. Los precios del sitio, incluidos los precios habituales y los presupuestos en el chat, son información del profesional o rangos del mercado; el precio final es el que acuerden el cliente y el profesional.',
      'NovaFides no procesa pagos entre clientes y profesionales, no guarda anticipos y no garantiza la calidad, seguridad, legalidad ni los plazos de ningún trabajo.',
      'En California, los trabajos de mejoras del hogar de más de $500 hechos por un contratista con licencia requieren un contrato escrito con los avisos exigidos por ley, y el anticipo no puede superar el 10 % del precio o $1,000, lo que sea menor. Las personas sin licencia solo pueden aceptar trabajos por debajo del límite legal (actualmente menos de $1,000 con mano de obra y materiales, sin permiso de construcción y sin empleados; un trabajo grande no puede dividirse). Los profesionales son responsables de cumplir estas reglas.',
    ] },
    { h: '3. Verificaciones e insignias', p: [
      'Cuando una insignia indica que se verificó una licencia, identidad o seguro, significa que revisamos la información disponible en la fecha indicada. No es una garantía, un respaldo ni un seguro. Puede verificar una licencia de California en cslb.ca.gov.',
      'Los perfiles de demostración están marcados como "Perfil de ejemplo", son solo ejemplos y no se pueden reservar.',
    ] },
    { h: '4. Cuentas', p: [
      'Debe tener al menos 18 años. Proporcione información verdadera y mantenga segura su cuenta de correo, porque allí se envían los códigos de acceso. Una persona solo puede tener un perfil de profesional. Usted es responsable de la actividad en su cuenta.',
    ] },
    { h: '5. Reglas para profesionales', p: [
      'Los profesionales deben tener todas las licencias, registros, permisos y seguros que exige el trabajo que ofrecen, describir con honestidad sus servicios y precios, usar fotos reales propias y publicar solo fotos de trabajos que hicieron. Las fotos de antes y después no deben mostrar caras, números de casa, direcciones ni objetos personales sin el consentimiento del cliente.',
      'NovaFides es gratis para los profesionales durante el lanzamiento. Si se introduce una suscripción de pago, la anunciaremos con al menos 30 días de anticipación por correo y en la cuenta del profesional, con el precio y la fecha de inicio. No se cobra nada sin ese aviso. NovaFides no vende contactos.',
    ] },
    { h: '6. Reseñas', p: [
      'Solo un cliente con un trabajo terminado reservado en NovaFides puede reseñar ese trabajo. Las reseñas deben ser honestas y sobre su propia experiencia. No eliminamos ni ocultamos reseñas negativas honestas y no aceptamos pagos por reseñas. Las reseñas de trabajos hechos antes o fuera de NovaFides van aparte en la página del profesional, están marcadas así y no cambian la calificación.',
      'Para proteger la calificación de manipulaciones, una reseña cuyo autor sigue un patrón inusual puede contar menos; sigue visible con el motivo, y una persona la revisa. Las reseñas falsas, amenazantes, ofensivas, con datos personales o que no tratan del trabajo pueden ocultarse tras una denuncia.',
    ] },
    { h: '7. Contenido que publica', p: [
      'Usted conserva la propiedad de las fotos, textos y demás contenido que publica. Otorga a NovaFides una licencia no exclusiva, mundial y gratuita para alojar, mostrar, redimensionar y compartir ese contenido en el sitio y en la promoción de su perfil, mientras esté en el sitio. Confirma que tiene derecho a publicarlo.',
    ] },
    { h: '8. Conductas prohibidas', p: [
      'No: publique información falsa; se haga pasar por otra persona; acose, amenace o discrimine; publique datos personales de otros; ofrezca o pida pagos por reseñas; envíe spam; extraiga datos del sitio; vulnere su seguridad; ni lo use para algo ilegal.',
    ] },
    { h: '9. Enlaces y enlaces de afiliado', p: [
      'El sitio enlaza a otros sitios web, como tiendas donde se puede comprar una pieza. Algunos enlaces de Amazon son de afiliado: como Asociado de Amazon, NovaFides gana con las compras que califican. Esto no cambia el precio que usted paga. No somos responsables de otros sitios.',
    ] },
    { h: '10. Funciones de IA', p: [
      'Algunas funciones usan inteligencia artificial cuando están activadas: la búsqueda por foto, la identificación de piezas y la revisión del tono de las respuestas. Sus resultados pueden ser incorrectos. Confirme el número en la pieza vieja o pregunte a un profesional antes de comprar, y deje que un profesional confirme el trabajo en el lugar.',
    ] },
    { h: '11. Exención de garantías', p: [
      'El sitio se ofrece "tal cual" y "según disponibilidad". En la máxima medida permitida por la ley, NovaFides rechaza toda garantía, expresa o implícita, incluidas las de comerciabilidad, idoneidad para un fin determinado y no infracción, y no garantiza el trabajo, la conducta, las licencias ni el seguro de ningún profesional o cliente.',
    ] },
    { h: '12. Limitación de responsabilidad', p: [
      'En la máxima medida permitida por la ley, NovaFides no responde por daños indirectos, incidentales, especiales, consecuentes o punitivos, ni por daños a la propiedad, lesiones o pérdidas derivadas de trabajos realizados o acuerdos entre usuarios. Nuestra responsabilidad total por cualquier reclamo relacionado con el sitio se limita a $100. Algunas leyes no permiten estos límites, por lo que podrían no aplicarse a usted.',
    ] },
    { h: '13. Indemnización', p: [
      'Si usted es profesional o empresa, acepta defender e indemnizar a NovaFides frente a reclamos derivados de su trabajo, sus acuerdos con clientes, su contenido o el incumplimiento de estos Términos o de la ley.',
    ] },
    { h: '14. Disputas entre usuarios', p: [
      'Las disputas sobre el trabajo, el precio o el pago son entre el cliente y el profesional. NovaFides puede ayudar: use "Reportar un problema" dentro del pedido. Podemos suspender cuentas que incumplan estos Términos.',
    ] },
    { h: '15. Fin del uso', p: [
      'Puede dejar de usar el sitio en cualquier momento. Un cliente puede eliminar la cuenta en la página Mis datos; la cuenta de un profesional o de una empresa se cierra a través de soporte. Podemos suspender o cerrar una cuenta que incumpla estos Términos. Las reseñas ya publicadas sobre el trabajo de un profesional permanecen en la plataforma.',
    ] },
    { h: '16. Cambios', p: [
      'Podemos actualizar estos Términos. Para cambios importantes le avisaremos por correo o en el sitio antes de que entren en vigor. Si sigue usando el sitio después, se aplican los Términos actualizados.',
    ] },
    { h: '17. Ley aplicable', p: [
      'Estos Términos se rigen por las leyes del Estado de California, sin tener en cuenta sus normas de conflicto de leyes. Las traducciones son por conveniencia; prevalece la versión en inglés.',
    ] },
    { h: '18. Contacto', p: [`Preguntas: ${C}.`] },
  ],
};

const TERMS_RU: LegalDoc = {
  title: 'Условия использования',
  updated: `Обновлено: ${LEGAL_VERSION}`,
  intro: 'Эти Условия — соглашение между вами и NovaFides Marketplace («NovaFides», «мы») об использовании сайта novafides.pro. Создавая аккаунт или пользуясь сайтом, вы соглашаетесь с этими Условиями и с Политикой конфиденциальности. Если вы не согласны, пожалуйста, не пользуйтесь сайтом.',
  sections: [
    { h: '1. Что такое NovaFides', p: [
      'NovaFides — информационная площадка. Она помогает жителям района залива Сан-Франциско находить независимых мастеров и компании по обслуживанию дома, смотреть их профили, цены, фото и отзывы, отправлять запросы, переписываться и хранить историю работ.',
      'NovaFides не является подрядчиком и не выполняет работы. Мастера — независимые исполнители, а не наши сотрудники, агенты или партнёры. NovaFides не является стороной договора между клиентом и мастером.',
    ] },
    { h: '2. Договорённости между клиентом и мастером', p: [
      'Объём работ, цена, способ оплаты, сроки, материалы, разрешения и гарантия согласуются напрямую между клиентом и мастером. Цены на сайте, включая обычные цены и сметы в чате, — информация от мастера или средние по рынку; окончательная цена — та, о которой договорились клиент и мастер.',
      'NovaFides не принимает и не передаёт платежи между клиентами и мастерами, не хранит предоплату и не гарантирует качество, безопасность, законность и сроки работ.',
      'В Калифорнии для работ по дому дороже $500 лицензированный подрядчик обязан заключить письменный договор с обязательными уведомлениями, а предоплата не может превышать 10% цены или $1,000 — что меньше. Без лицензии можно браться только за работы до установленного законом предела (сейчас до $1,000 вместе с работой и материалами, без разрешения на строительство и без наёмных работников; большую работу нельзя делить на части). За соблюдение этих правил отвечают мастера.',
    ] },
    { h: '3. Проверки и значки', p: [
      'Если значок говорит, что лицензия, личность или страховка проверены, это значит, что мы посмотрели доступную информацию на указанную дату. Это не гарантия, не рекомендация и не страховка. Калифорнийскую лицензию можно проверить самостоятельно на cslb.ca.gov.',
      'Демо-профили отмечены «Демо-профиль», это только примеры, их нельзя забронировать.',
    ] },
    { h: '4. Аккаунт', p: [
      'Вам должно быть не меньше 18 лет. Указывайте правдивые данные и берегите доступ к своей почте: туда приходят коды для входа. У одного человека может быть только один профиль мастера. Вы отвечаете за действия в своём аккаунте.',
    ] },
    { h: '5. Правила для мастеров', p: [
      'Мастер обязан иметь все лицензии, регистрации, разрешения и страховку, которые нужны для его работ, честно описывать услуги и цены, использовать свои настоящие фото и выкладывать только фото своих работ. На фото «до/после» не должно быть лиц, номеров домов, адресов и личных вещей без согласия клиента.',
      'На время запуска NovaFides бесплатна для мастеров. Если появится платная подписка, мы объявим её не меньше чем за 30 дней по почте и в кабинете мастера, с ценой и датой начала. Без такого уведомления ничего не списывается. NovaFides не продаёт заявки.',
    ] },
    { h: '6. Отзывы', p: [
      'Оставить отзыв может только клиент, у которого есть завершённый заказ через NovaFides. Отзыв должен быть честным и о собственном опыте. Мы не удаляем и не скрываем честные негативные отзывы и не берём деньги за отзывы. Отзывы о работах, сделанных до NovaFides или вне его, стоят на странице мастера отдельно, так и подписаны и не меняют рейтинг.',
      'Чтобы защитить рейтинг от накруток, отзыв автора с необычной закономерностью может меньше влиять на рейтинг; он остаётся на виду с причиной, и его проверяет человек. Фейковые, угрожающие, оскорбительные отзывы, отзывы с личными данными или не о работе могут быть скрыты после жалобы.',
    ] },
    { h: '7. Ваш контент', p: [
      'Фото, тексты и другой контент, который вы публикуете, остаются вашими. Вы даёте NovaFides неисключительную, бесплатную, действующую во всём мире лицензию хранить, показывать, уменьшать и распространять этот контент на сайте и при продвижении вашего профиля, пока он находится на сайте. Вы подтверждаете, что имеете право его публиковать.',
    ] },
    { h: '8. Запрещено', p: [
      'Нельзя: публиковать ложную информацию; выдавать себя за другого; оскорблять, угрожать, дискриминировать; публиковать чужие личные данные; предлагать или просить деньги за отзывы; рассылать спам; массово копировать данные сайта; взламывать его; использовать сайт для незаконных целей.',
    ] },
    { h: '9. Ссылки и партнёрские ссылки', p: [
      'На сайте есть ссылки на другие сайты, например магазины, где можно купить деталь. Некоторые ссылки на Amazon — партнёрские: как участник программы Amazon Associates, NovaFides получает вознаграждение с подходящих покупок. Цена для вас от этого не меняется. Мы не отвечаем за другие сайты.',
    ] },
    { h: '10. Функции ИИ', p: [
      'Некоторые функции, когда они включены, используют искусственный интеллект: поиск по фото, определение детали, проверка тона ответа. Их результаты могут быть ошибочными. Сверяйте номер на старой детали или спросите мастера перед покупкой; точную работу подтверждает мастер на месте.',
    ] },
    { h: '11. Отказ от гарантий', p: [
      'Сайт предоставляется «как есть» и «по мере доступности». В максимальной степени, разрешённой законом, NovaFides отказывается от любых явных и подразумеваемых гарантий, включая пригодность для продажи, для определённой цели и ненарушение прав, и не гарантирует работу, поведение, лицензии или страховку любого мастера или клиента.',
    ] },
    { h: '12. Ограничение ответственности', p: [
      'В максимальной степени, разрешённой законом, NovaFides не отвечает за косвенные, случайные, особые, последующие или штрафные убытки, а также за ущерб имуществу, травмы или потери, связанные с работами или договорённостями между пользователями. Наша общая ответственность по любому требованию, связанному с сайтом, ограничена суммой $100. Некоторые законы не допускают таких ограничений, поэтому они могут к вам не применяться.',
    ] },
    { h: '13. Возмещение', p: [
      'Если вы мастер или компания, вы обязуетесь защищать NovaFides и возмещать её расходы по требованиям, связанным с вашей работой, вашими договорённостями с клиентами, вашим контентом или нарушением вами этих Условий или закона.',
    ] },
    { h: '14. Споры между пользователями', p: [
      'Споры о работе, цене или оплате решаются между клиентом и мастером. NovaFides может помочь: нажмите «Сообщить о проблеме» в заказе. Мы можем приостановить аккаунты, нарушающие эти Условия.',
    ] },
    { h: '15. Прекращение использования', p: [
      'Вы можете в любой момент перестать пользоваться сайтом. Клиент может удалить аккаунт на странице «Мои данные»; аккаунт мастера или компании закрывается через поддержку. Мы можем приостановить или закрыть аккаунт, нарушающий эти Условия. Уже опубликованные отзывы о работе мастера остаются на площадке.',
    ] },
    { h: '16. Изменения', p: [
      'Мы можем обновлять эти Условия. О важных изменениях мы сообщим по почте или на сайте до того, как они вступят в силу. Если вы продолжаете пользоваться сайтом после этого, действуют обновлённые Условия.',
    ] },
    { h: '17. Право', p: [
      'Эти Условия регулируются законами штата Калифорния без учёта коллизионных норм. Переводы даны для удобства; основной является английская версия.',
    ] },
    { h: '18. Связь', p: [`Вопросы: ${C}.`] },
  ],
};

const PRIVACY_EN: LegalDoc = {
  title: 'Privacy Policy',
  updated: `Last updated: ${PRIVACY_UPDATED}`,
  intro: 'This policy explains what personal information NovaFides collects, why, who receives it and what rights you have, including under the California Consumer Privacy Act (CCPA) as amended by the CPRA.',
  sections: [
    { h: '1. What we collect', p: [
      'Account: email, name, role (client, pro, company). Pros and companies: business name, trade, CSLB license number, photo, service area, prices, schedule, work photos and, for verification, identity and insurance information.',
      'Phone and location: a phone number is optional. A client\'s number goes only to the one pro or company the client chooses: at once in a call-back request, and in a booking only after the visit is confirmed (in a company, to its office and the technician who comes). A pro chooses who sees their number: everyone, or only clients whose job they confirmed. When a pro goes online with location, the position is rounded to about 2 miles before it is saved; the exact position is never stored or shown. An address you type in a booking form or in a job invite is sent by our server, without your name, to a search service that uses OpenStreetMap data, to suggest matching addresses. When you open a map, your browser loads its pictures from OpenStreetMap, which then sees your IP address and the part of the map you look at. The phone and the address a pro writes in a job invite are shown to the invited colleague after they say yes and until 3 days after the job.',
      'Requests and jobs: the service, notes, photos you attach, city and ZIP, the address for a booked visit, quotes, order status, invoices, parts installed, reviews and ratings.',
      'Messages and community: chats, posts, comments, questions, answers, saved pros and, if you turn it on, neighbor settings (city, street without house number, interests), your questions to neighbors and the pros you recommend to them. We also remember which notifications you switched off. For pros also: friends, friend requests, the list of useful pros with your notes, invites to a job (day, town, task, pay, address and phone), and the personal link you send to a colleague together with who came by it. We also keep the list of people you blocked, the reports you send (your words and a copy of what you reported) and a copy of what was removed from the site, with the reason and your request to look again.',
      'Technical: device and browser data, pages viewed, and cookies: to keep you signed in and to remember your choices (language, theme, sound; for a year, the filters and the last city or ZIP of your search, whether you are here to hire or to work, and whether amounts are hidden; for 30 days, that example pages are switched on; for pros, for 90 days, a yes to a colleague\'s link; for ten minutes after an account is closed, whether files of it were left; after you sign out, until the next page is open, that this browser has to forget what was typed here).',
      'Kept in your own browser: drafts of forms and messages you have not sent yet (they can hold an address, a phone or photos), the email you last signed in with and, for pros, a copy of the next visits for places with no signal (3 days at most). When another account signs in on the same browser, the drafts of the account before it are deleted.',
      'Photo search, when it is switched on: a photo you upload for search is analyzed and not stored.',
    ] },
    { h: '2. Why we use it', p: [
      'To run the platform: accounts and sign-in, showing profiles, sending your request to the pro you choose, chat, orders, invoices, reviews and notifications; to check pros; to keep the site safe and prevent fraud and fake reviews; to answer support requests; to improve the site; and to meet legal obligations.',
    ] },
    { h: '3. Who receives it', p: [
      'The pro or company you choose receives your request, photos and messages. Until a visit is confirmed they see your first name with one letter of the last name, your city and ZIP; your full name, phone and full address open with the confirmed visit. Photos a pro takes during the job are seen by you, the pro, the company\'s office and our team; they go on the pro\'s page only if you say yes, and you can take that back. If your pro brings a helper, the helper gets the address of the visit after they agree to come, and you see who it is on the visit\'s page. Your public review shows your first name and last initial. A pro or a company office that has a visit of yours sees the average of the private ratings pros gave you, without names, as described in our rules. A checked pro who looks at another pro sees how many friends they have in common and up to two of their names; your list of useful pros is seen only by you.',
      // app/client/[id]/page.tsx: what the page shows, to whom, and where the link to it stands (components/ProjectCard.tsx)
      'A client has a small public page here too. Anyone who opens its address, also without an account, sees your first name with the first letter of your last name, since what day you are on NovaFides, how many finished jobs and how many projects you have here, the projects you shared once the pro confirmed them (your words, your photos and the pro who did the work), and the titles of your latest questions to pros. Your address, phone, email and the list of your jobs are not there. The link to this page stands beside your projects, and we ask search engines not to list it.',
      'A post for friends and its photos are seen only by your friends and the NovaFides team; a Pro Lounge post and its photos, only by checked pros and the team. A question to your neighbors and the answers to it are read only by neighbors of your city who turned Neighbors on, and by the team; your name under an answer is seen by the person who asked and by those who are your neighbors here too. A pro\'s page shows how many neighbors recommend the pro, from which cities, and how many of them had a finished job with the pro, without names. A report about a post, comment, question, answer, recommendation or project is read only by the team, and the writer is not told who sent it. What was removed is seen only by its writer and the team. The people you block are not told about the block. When somebody in a company\'s office blocks a client in the company\'s chat, the owner and the managers of that office see who did it and can take the block back.',
      'Service providers that work for us under contract: Supabase (database, storage, sign-in), Vercel (hosting), Resend (email notifications), Anthropic (AI photo analysis and reply tone check, when they are switched on). Two outside services are used without a contract: Google (the background-removal model a pro\'s device downloads) and OpenStreetMap (maps and address search, see section 1). Authorities, when the law requires.',
      'We do not sell your personal information and do not share it for cross-context behavioral advertising. When you click an Amazon or other store link, that store may collect information under its own policy.',
      'When you report a problem on a job, the NovaFides team reads that job\'s quote and the chat between the client and the pro or company of that job to help. A report about behavior is seen only by the team and the person who wrote it, not by the other side of the job.',
    ] },
    { h: '4. How long we keep it', p: [
      'Account data while your account is open. Jobs, invoices and reviews as long as needed for the record of the work, disputes and legal obligations; published reviews stay on the pro\'s profile. Photo-search uploads are not kept.',
      'When you delete a client account, your name, email and phone in your profile, your sign-in, saved pros, neighbor settings, your questions to neighbors and your recommendations, your projects, reminders, notifications, the photos you attached to visit requests and questions, the full address of requests that never became a visit, and the notes and private ratings pros kept about you are removed. What the pros already have stays with them as their business and tax records: the jobs and the invoices as issued, with the name and the address of each visit, your chat messages and their photos (also photos sent with an estimate request and the phone number in a call-back request), and the notifications they got. Your reviews, your questions to pros and your comments stay under "Former client". Your list of blocked people is removed too, and the copies of your words and photos kept with reports and removals are erased; those kept with a report that is still open are erased once the team has decided about it.',
    ] },
    { h: '5. Your California privacy rights', p: [
      'You have the right to know what personal information we collect, use and disclose; to get a copy; to delete it; to correct it; to opt out of sale or sharing (we do not sell or share); to limit the use of sensitive personal information (we use it only to provide the service and to verify pros); and not to be discriminated against for using these rights.',
      `To make a request, email ${C} from the email of your account. We will verify your identity and answer within 45 days. An authorized agent may make a request for you with your written permission.`,
      'You can download a copy of your data and delete a client account yourself on the My data page (My account → My data); the deletion is confirmed with a code sent to your email. Pro and company accounts are closed through support, because they have a public page, clients and sometimes a team.',
    ] },
    { h: '6. Children', p: ['NovaFides is not for people under 18, and we do not knowingly collect information from children.'] },
    { h: '7. Security', p: ['We use encryption in transit, access rules on every database table, and sign-in codes instead of passwords. No system is perfectly secure; please keep your email account safe.'] },
    { h: '8. Changes', p: ['We will post updates here with a new date and tell you about important changes before they take effect.'] },
    { h: '9. Contact', p: [`Privacy questions and requests: ${C}.`] },
  ],
};

const PRIVACY_ES: LegalDoc = {
  title: 'Política de privacidad',
  updated: `Última actualización: ${PRIVACY_UPDATED}`,
  intro: 'Esta política explica qué información personal recopila NovaFides, para qué, quién la recibe y qué derechos tiene, incluidos los de la Ley de Privacidad del Consumidor de California (CCPA), modificada por la CPRA.',
  sections: [
    { h: '1. Qué recopilamos', p: [
      'Cuenta: correo, nombre, función (cliente, profesional, empresa). Profesionales y empresas: nombre comercial, oficio, número de licencia CSLB, foto, zona de servicio, precios, horario, fotos de trabajos y, para la verificación, datos de identidad y seguro.',
      'Teléfono y ubicación: el número de teléfono es opcional. El número de un cliente llega solo al profesional o a la empresa que el cliente elige: de inmediato en una solicitud de llamada y, en una reserva, solo después de confirmarse la visita (en una empresa, a su oficina y al técnico que va). El profesional elige quién ve su número: todos, o solo los clientes cuyo trabajo confirmó. Cuando un profesional se conecta con ubicación, la posición se redondea a unas 2 millas (3 km) antes de guardarse; la posición exacta nunca se guarda ni se muestra. La dirección que escribe en un formulario de reserva o en una invitación a un trabajo la envía nuestro servidor, sin su nombre, a un servicio de búsqueda con datos de OpenStreetMap para sugerir direcciones. Cuando abre un mapa, su navegador carga sus imágenes de OpenStreetMap, que ve entonces su dirección IP y la parte del mapa que mira. El teléfono y la dirección que un profesional escribe en una invitación a un trabajo los ve el colega invitado después de decir que sí y hasta 3 días después del trabajo.',
      'Solicitudes y trabajos: el servicio, notas, fotos adjuntas, ciudad y código postal, la dirección de una visita reservada, presupuestos, estado del pedido, facturas, piezas instaladas, reseñas y calificaciones.',
      'Mensajes y comunidad: chats, publicaciones, comentarios, preguntas, respuestas, profesionales guardados y, si lo activa, ajustes de vecinos (ciudad, calle sin número, intereses), sus preguntas a los vecinos y los profesionales que les recomienda. También recordamos qué avisos desactivó. De los profesionales, además: amigos, solicitudes de amistad, la lista de profesionales útiles con sus notas, invitaciones a trabajos (día, ciudad, tarea, pago, dirección y teléfono) y el enlace personal que envían a un colega, con quién llegó por él. También guardamos la lista de personas que bloqueó, las denuncias que envía (sus palabras y una copia de lo denunciado) y una copia de lo que se quitó del sitio, con el motivo y su petición de otra revisión.',
      'Datos técnicos: dispositivo y navegador, páginas vistas y cookies: para mantener la sesión y recordar lo que eligió (idioma, tema, sonido; durante un año, los filtros y la última ciudad o ZIP de su búsqueda, si está aquí para contratar o para trabajar y si las cantidades están ocultas; durante 30 días, que las páginas de ejemplo están activadas; para los profesionales, durante 90 días, el sí al enlace de un colega; durante diez minutos después de cerrar una cuenta, si quedaron archivos de ella; después de cerrar la sesión y hasta que se abra la página siguiente, que este navegador debe olvidar lo que se escribió aquí).',
      'Guardado en su propio navegador: borradores de formularios y mensajes que aún no envió (pueden contener una dirección, un teléfono o fotos), el último correo con el que entró y, para los profesionales, una copia de las próximas visitas para lugares sin señal (3 días como máximo). Cuando otra cuenta entra en el mismo navegador, los borradores de la cuenta anterior se borran.',
      'Búsqueda por foto, cuando está activada: la foto que sube para buscar se analiza y no se guarda.',
    ] },
    { h: '2. Para qué la usamos', p: [
      'Para operar la plataforma: cuentas y acceso, mostrar perfiles, enviar su solicitud al profesional que elija, chat, pedidos, facturas, reseñas y avisos; para verificar profesionales; para mantener el sitio seguro y evitar fraudes y reseñas falsas; para atender soporte; para mejorar el sitio; y para cumplir obligaciones legales.',
    ] },
    { h: '3. Quién la recibe', p: [
      'El profesional o la empresa que usted elija recibe su solicitud, fotos y mensajes. Hasta que se confirma una visita ven su nombre con la inicial del apellido, la ciudad y el ZIP; su nombre completo, teléfono y dirección completa se abren con la visita confirmada. Las fotos que un profesional toma durante el trabajo las ven usted, el profesional, la oficina de la empresa y nuestro equipo; van a la página del profesional solo si usted dice que sí, y puede retirar ese permiso. Si su profesional trae a un ayudante, este recibe la dirección de la visita después de aceptar ir, y usted ve quién es en la página de la visita. Su reseña pública muestra su nombre y la inicial del apellido. Un profesional o la oficina de una empresa que tiene una visita suya ve el promedio de las calificaciones privadas que le dieron los profesionales, sin nombres, como se describe en nuestras reglas. Un profesional verificado que mira a otro profesional ve cuántos amigos tienen en común y hasta dos nombres; su lista de profesionales útiles solo la ve usted.',
      'Un cliente también tiene aquí una pequeña página pública. Cualquiera que abra su dirección, también sin cuenta, ve su nombre con la inicial del apellido, desde qué día está en NovaFides, cuántos trabajos terminados y cuántos proyectos tiene aquí, los proyectos que compartió, una vez que el profesional los confirmó (sus palabras, sus fotos y el profesional que hizo el trabajo), y los títulos de sus últimas preguntas a los profesionales. Su dirección, su teléfono, su correo y la lista de sus trabajos no están ahí. El enlace a esta página está junto a sus proyectos, y pedimos a los buscadores que no la muestren.',
      'Una publicación para amigos y sus fotos las ven solo sus amigos y el equipo de NovaFides; una publicación de la Sala de profesionales y sus fotos, solo los profesionales verificados y el equipo. Una pregunta a sus vecinos y las respuestas las leen solo los vecinos de su ciudad que activaron Vecinos, y el equipo; su nombre bajo una respuesta lo ven quien preguntó y quienes también son sus vecinos aquí. La página de un profesional muestra cuántos vecinos lo recomiendan, de qué ciudades y cuántos de ellos tuvieron un trabajo terminado con él, sin nombres. Una denuncia sobre una publicación, un comentario, una pregunta, una respuesta, una recomendación o un proyecto la lee solo el equipo, y al autor no se le dice quién la envió. Lo que se quitó lo ven solo su autor y el equipo. A las personas que usted bloquea no se les avisa del bloqueo. Cuando alguien de la oficina de una empresa bloquea a un cliente en el chat de la empresa, el dueño y los gerentes de esa oficina ven quién lo hizo y pueden quitar el bloqueo.',
      'Proveedores que trabajan para nosotros por contrato: Supabase (base de datos, almacenamiento, acceso), Vercel (alojamiento), Resend (notificaciones por correo), Anthropic (análisis de fotos con IA y revisión del tono, cuando están activados). Se usan dos servicios externos sin contrato: Google (el modelo para quitar el fondo, que descarga el dispositivo de un profesional) y OpenStreetMap (mapas y búsqueda de direcciones, vea la sección 1). Autoridades, cuando la ley lo exija.',
      'No vendemos su información personal ni la compartimos para publicidad conductual entre contextos. Si hace clic en un enlace de Amazon u otra tienda, esa tienda puede recopilar información según su propia política.',
      'Cuando informa un problema en un trabajo, el equipo de NovaFides lee el presupuesto de ese trabajo y el chat entre el cliente y el profesional o la empresa de ese trabajo para ayudar. Un informe sobre el comportamiento lo ven solo el equipo y la persona que lo escribió, no la otra parte del trabajo.',
    ] },
    { h: '4. Cuánto tiempo la guardamos', p: [
      'Los datos de la cuenta mientras esté abierta. Trabajos, facturas y reseñas el tiempo necesario para el registro del trabajo, disputas y obligaciones legales; las reseñas publicadas permanecen en el perfil del profesional. Las fotos de búsqueda no se guardan.',
      'Cuando elimina una cuenta de cliente, se borran su nombre, correo y teléfono de su perfil, su acceso, profesionales guardados, ajustes de vecinos, sus preguntas a los vecinos y sus recomendaciones, sus proyectos, recordatorios, avisos, las fotos que adjuntó a solicitudes de visita y preguntas, la dirección completa de las solicitudes que nunca se convirtieron en visita y las notas y calificaciones privadas que los profesionales guardaban sobre usted. Lo que los profesionales ya tienen se queda con ellos como sus registros comerciales y fiscales: los trabajos y las facturas tal como se emitieron, con el nombre y la dirección de cada visita, sus mensajes de chat y sus fotos (también las fotos enviadas con una solicitud de presupuesto y el teléfono de una solicitud de llamada) y los avisos que recibieron. Sus reseñas, sus preguntas a los profesionales y sus comentarios quedan con la firma "Former client" (antiguo cliente). También se borra su lista de personas bloqueadas y se eliminan las copias de sus palabras y fotos guardadas con las denuncias y con lo que se quitó; las guardadas con una denuncia que sigue abierta se eliminan cuando el equipo haya decidido sobre ella.',
    ] },
    { h: '5. Sus derechos de privacidad en California', p: [
      'Tiene derecho a saber qué información personal recopilamos, usamos y divulgamos; a obtener una copia; a eliminarla; a corregirla; a excluirse de la venta o el intercambio (no vendemos ni compartimos); a limitar el uso de información sensible (solo la usamos para prestar el servicio y verificar profesionales); y a no ser discriminado por ejercer estos derechos.',
      `Para hacer una solicitud, escriba a ${C} desde el correo de su cuenta. Verificaremos su identidad y responderemos en un plazo de 45 días. Un agente autorizado puede hacer la solicitud por usted con su permiso por escrito.`,
      'Puede descargar una copia de sus datos y eliminar una cuenta de cliente, sin pasar por soporte, en la página Mis datos (Mi cuenta → Mis datos); la eliminación se confirma con un código enviado a su correo. Las cuentas de profesionales y empresas se cierran a través de soporte, porque tienen una página pública, clientes y a veces un equipo.',
    ] },
    { h: '6. Menores', p: ['NovaFides no es para menores de 18 años y no recopilamos a sabiendas información de menores.'] },
    { h: '7. Seguridad', p: ['Usamos cifrado en tránsito, reglas de acceso en cada tabla de la base de datos y códigos de acceso en lugar de contraseñas. Ningún sistema es perfectamente seguro; mantenga segura su cuenta de correo.'] },
    { h: '8. Cambios', p: ['Publicaremos aquí las actualizaciones con una nueva fecha y le avisaremos de los cambios importantes antes de que entren en vigor.'] },
    { h: '9. Contacto', p: [`Preguntas y solicitudes de privacidad: ${C}.`] },
  ],
};

const PRIVACY_RU: LegalDoc = {
  title: 'Политика конфиденциальности',
  updated: `Обновлено: ${PRIVACY_UPDATED}`,
  intro: 'Здесь объясняется, какие личные данные собирает NovaFides, зачем, кто их получает и какие у вас права, в том числе по калифорнийскому закону о защите данных потребителей (CCPA с поправками CPRA).',
  sections: [
    { h: '1. Что мы собираем', p: [
      'Аккаунт: почта, имя, роль (клиент, мастер, компания). Мастера и компании: название, специальность, номер лицензии CSLB, фото, район работы, цены, расписание, фото работ и, для проверки, данные о личности и страховке.',
      'Телефон и местоположение: номер телефона необязателен. Номер клиента получает только тот мастер или та компания, кого клиент выбрал: в заказе звонка сразу, а при записи только после подтверждения визита (в компании — офис и мастер, который приедет). Мастер сам выбирает, кто видит его номер: все или только клиенты, чей заказ он подтвердил. Когда мастер выходит онлайн с геолокацией, место округляется примерно до 3 километров (2 миль) перед сохранением; точное место не хранится и не показывается. Адрес, который вы вводите в форме записи или в приглашении на работу, наш сервер отправляет без вашего имени в поисковый сервис на данных OpenStreetMap, чтобы подсказать подходящие адреса. Когда вы открываете карту, браузер загружает её картинки с OpenStreetMap, и этот сервис видит ваш IP-адрес и ту часть карты, на которую вы смотрите. Телефон и адрес, которые мастер указал в приглашении на работу, видит приглашённый коллега: после ответа «Да» и ещё 3 дня после работы.',
      'Запросы и заказы: услуга, описание, приложенные фото, город и ZIP, адрес забронированного визита, сметы, статус заказа, счета, установленные детали, отзывы и оценки.',
      'Сообщения и сообщество: чаты, записи, комментарии, вопросы, ответы, сохранённые мастера и, если вы включили, настройки «Соседи» (город, улица без номера дома, интересы), ваши вопросы соседям и мастера, которых вы им советуете. Мы также помним, какие уведомления вы выключили. У мастеров также: друзья, заявки в друзья, список полезных мастеров с вашими заметками, приглашения на работу (день, город, что сделать, оплата, адрес и телефон) и личная ссылка для коллеги, а также кто по ней пришёл. Мы также храним список тех, кого вы заблокировали, ваши жалобы (ваши слова и копию того, на что вы пожаловались) и копию того, что убрали с сайта, с причиной и вашей просьбой посмотреть ещё раз.',
      'Технические данные: устройство и браузер, просмотренные страницы и cookie: чтобы вы оставались в аккаунте и чтобы запомнить ваш выбор (язык, тему, звук; на год — фильтры и последний город или ZIP вашего поиска, ищете ли вы мастера или работаете сами, скрыты ли суммы; на 30 дней — что включены страницы-примеры; у мастеров на 90 дней — согласие по ссылке коллеги; на десять минут после закрытия аккаунта — остались ли его файлы; после выхода и до следующей открытой страницы — что этот браузер должен забыть всё, что здесь было набрано).',
      'Хранится в вашем браузере: черновики форм и сообщений, которые вы ещё не отправили (в них могут быть адрес, телефон и фотографии), почта, с которой вы входили в последний раз, а у мастеров — копия ближайших визитов для мест без связи (не дольше 3 дней). Когда в том же браузере входит другой аккаунт, черновики прежнего удаляются.',
      'Поиск по фото, когда он включён: фото, загруженное для поиска, анализируется и не сохраняется.',
    ] },
    { h: '2. Зачем мы их используем', p: [
      'Чтобы площадка работала: аккаунт и вход, показ профилей, отправка вашего запроса выбранному мастеру, чат, заказы, счета, отзывы и уведомления; чтобы проверять мастеров; чтобы защищать сайт от мошенничества и фейковых отзывов; чтобы отвечать в поддержке; чтобы улучшать сайт; и чтобы выполнять требования закона.',
    ] },
    { h: '3. Кто их получает', p: [
      'Выбранный вами мастер или компания получают ваш запрос, фото и сообщения. Пока визит не подтверждён, они видят ваше имя с одной буквой фамилии, город и ZIP; полное имя, телефон и полный адрес открываются вместе с подтверждённым визитом. Фото, которые мастер сделал во время работы, видят вы, мастер, офис компании и наша команда; на страницу мастера они попадают только с вашего согласия, и его можно отозвать. Если мастер берёт с собой помощника, тот получает адрес визита после того, как согласился прийти, а вы видите на странице визита, кто это. В публичном отзыве видны ваше имя и первая буква фамилии. Мастер или офис компании, у которых есть ваш визит, видят среднее закрытых оценок, которые вам поставили мастера, без имён — так, как описано в наших правилах. Проверенный мастер, который смотрит на другого мастера, видит, сколько у них общих друзей, и до двух имён; ваш список полезных мастеров видите только вы.',
      'У клиента тоже есть здесь небольшая публичная страница. Каждый, кто откроет её адрес, даже без аккаунта, видит ваше имя с первой буквой фамилии, с какого дня вы на NovaFides, сколько у вас здесь завершённых заказов и проектов, сами проекты, которыми вы поделились и которые подтвердил мастер (ваши слова, фото и мастера, который сделал работу), и заголовки ваших последних вопросов мастерам. Адреса, телефона, почты и списка ваших заказов там нет. Ссылка на эту страницу стоит рядом с вашими проектами, и мы просим поисковые системы её не показывать.',
      'Запись для друзей и её фото видят только ваши друзья и команда NovaFides, запись в Мастерской и её фото — только проверенные мастера и команда. Вопрос соседям и ответы на него читают только соседи вашего города, которые включили «Соседей», и команда; ваше имя под ответом видят тот, кто спросил, и те, кто здесь тоже ваши соседи. На странице мастера видно, сколько соседей его советуют, из каких городов и у скольких из них был завершённый заказ у этого мастера, без имён. Жалобу на запись, комментарий, вопрос, ответ, рекомендацию или проект читает только команда; автору не сообщается, кто её отправил. То, что убрали с сайта, видят только автор и команда. Людям, которых вы заблокировали, о блокировке не сообщается. Если кто-то из офиса компании блокирует клиента в чате компании, владелец и менеджеры этого офиса видят, кто это сделал, и могут снять блокировку.',
      'Сервисы, которые работают на нас по договору: Supabase (база данных, хранение файлов, вход), Vercel (хостинг), Resend (письма-уведомления), Anthropic (анализ фото с помощью ИИ и проверка тона ответа, когда они включены). Два внешних сервиса используются без договора: Google (модель для удаления фона, её скачивает устройство мастера) и OpenStreetMap (карты и поиск адресов, см. раздел 1). Государственные органы — когда этого требует закон.',
      'Мы не продаём ваши личные данные и не передаём их для поведенческой рекламы. Если вы переходите по ссылке на Amazon или в другой магазин, этот магазин может собирать данные по своим правилам.',
      'Когда вы сообщаете о проблеме с заказом, команда NovaFides читает смету этого заказа и чат между клиентом и мастером или компанией этого заказа, чтобы помочь. Жалобу на поведение видят только команда и тот, кто её написал, но не другая сторона заказа.',
    ] },
    { h: '4. Сколько мы их храним', p: [
      'Данные аккаунта — пока аккаунт открыт. Заказы, счета и отзывы — сколько нужно для истории работ, споров и требований закона; опубликованные отзывы остаются в профиле мастера. Фото для поиска не хранятся.',
      'Когда вы удаляете аккаунт клиента, удаляются ваше имя, почта и телефон в профиле, вход, сохранённые мастера, настройки «Соседи», ваши вопросы соседям и рекомендации, ваши проекты, напоминания, уведомления, фото, приложенные к заявкам на визит и вопросам, полный адрес заявок, которые так и не стали визитом, и заметки и закрытые оценки мастеров о вас. То, что уже есть у мастеров, остаётся у них как деловые и налоговые записи: заказы и выставленные счета с именем и адресом каждого визита, ваши сообщения в чатах и их фото (и фото, отправленные с запросом сметы, и телефон из заказа звонка), и уведомления, которые они получили. Ваши отзывы, вопросы мастерам и комментарии остаются с подписью «Former client» (бывший клиент). Список заблокированных людей тоже удаляется, а копии ваших слов и фото, сохранённые с жалобами и с тем, что убрали с сайта, стираются; те, что хранятся с жалобой, по которой ещё нет решения, стираются после решения команды.',
    ] },
    { h: '5. Ваши права в Калифорнии', p: [
      'Вы вправе узнать, какие личные данные мы собираем, используем и передаём; получить копию; удалить их; исправить; отказаться от продажи или передачи (мы не продаём и не передаём); ограничить использование чувствительных данных (мы используем их только для работы сервиса и проверки мастеров); и не подвергаться дискриминации за использование этих прав.',
      `Чтобы отправить запрос, напишите на ${C} с почты вашего аккаунта. Мы проверим, что это вы, и ответим в течение 45 дней. Уполномоченный представитель может подать запрос за вас с вашего письменного разрешения.`,
      'Скачать копию своих данных и удалить аккаунт клиента можно самостоятельно на странице «Мои данные» (Мой кабинет → Мои данные); удаление подтверждается кодом из письма на вашу почту. Аккаунты мастеров и компаний закрываются через поддержку: у них есть публичная страница, клиенты, а иногда и команда.',
    ] },
    { h: '6. Дети', p: ['NovaFides не предназначена для лиц младше 18 лет, и мы сознательно не собираем данные детей.'] },
    { h: '7. Безопасность', p: ['Мы используем шифрование при передаче, правила доступа к каждой таблице базы данных и коды для входа вместо паролей. Абсолютно защищённых систем не бывает; берегите доступ к своей почте.'] },
    { h: '8. Изменения', p: ['Обновления будут публиковаться здесь с новой датой, а о важных изменениях мы сообщим заранее.'] },
    { h: '9. Связь', p: [`Вопросы и запросы о данных: ${C}.`] },
  ],
};

export const TERMS: Record<Lang, LegalDoc> = { en: TERMS_EN, es: TERMS_ES, ru: TERMS_RU };
export const PRIVACY: Record<Lang, LegalDoc> = { en: PRIVACY_EN, es: PRIVACY_ES, ru: PRIVACY_RU };
