import { guideEnabled, say } from '@/lib/guide-context';
import { GuidePanel } from '@/components/guide/GuidePanel';

// Only fixed copy crosses the voice boundary. Use the current step, never a name,
// a price, a private photo caption, a draft or text from the query string.
const lines = {
  shortlist: [
    'Choose two or three pros in search. Tap Compare on each profile card to see them side by side.',
    'Elige dos o tres profesionales en la búsqueda. Pulsa Comparar en cada tarjeta para verlos juntos.',
    'Выберите двух или трёх мастеров в поиске. Нажмите «Сравнить» в каждой карточке.',
  ],
  sameJob: [
    'Let’s compare the same job. Pick a service below, then check the price and visit fee for each pro.',
    'Comparemos el mismo trabajo. Elige un servicio y revisa el precio y el costo de la visita de cada profesional.',
    'Давайте сравним одну и ту же работу. Выберите услугу и посмотрите цену и стоимость выезда у каждого мастера.',
  ],
  compare: [
    'Need help deciding? Check who can come soonest and what each pro charges for a visit.',
    '¿Te cuesta decidir? Mira quién puede venir antes y cuánto cobra cada profesional por la visita.',
    'Трудно выбрать? Посмотрите, кто может приехать раньше и сколько каждый берёт за выезд.',
  ],
  compareJobs: [
    'These pros offer different services. Check that each one handles your job before comparing prices.',
    'Estos profesionales ofrecen distintos servicios. Antes de comparar precios, revisa si todos hacen el trabajo que necesitas.',
    'У этих мастеров разные услуги. Сначала проверьте, кто берётся за вашу задачу, а потом сравните цены.',
  ],
  profile: [
    'Curious about this pro? Open “What NovaFides checked” and look for reviews of jobs like yours.',
    '¿Quieres conocer mejor a este profesional? Mira qué verificó NovaFides y busca reseñas de trabajos parecidos.',
    'Хотите узнать о мастере больше? Посмотрите, что проверил NovaFides, и поищите отзывы о похожих работах.',
  ],
  priceMissing: [
    'There’s no listed price for this job. Try asking for an estimate first.',
    'Este trabajo no tiene precio publicado. Pide un presupuesto antes de solicitar una visita.',
    'Для этой работы нет цены. Нажмите «Запросить оценку», чтобы уточнить стоимость до вызова мастера.',
  ],
  trade: [
    'Not sure who to ask? Choose “I don’t know” and describe what you noticed.',
    '¿No sabes a quién preguntar? Elige «No lo sé» y describe lo que notaste.',
    'Не уверены, кто нужен? Выберите «Не знаю» и опишите, что заметили.',
  ],
  ask: [
    'Where did it happen, and when did it start? You can add a photo and check the names before you send.',
    '¿Dónde ocurrió y cuándo empezó? Puedes añadir una foto y revisar los destinatarios antes de enviar.',
    'Где и когда вы заметили проблему? Можно приложить фото и проверить получателей перед отправкой.',
  ],
  estimate: [
    'Let’s get an estimate first. Describe what you noticed and ask what the price includes.',
    'Primero pidamos un presupuesto. Describe lo que notaste y pregunta qué incluye el precio.',
    'Сначала узнаем стоимость. Опишите, что вы заметили, и спросите, что войдёт в цену.',
  ],
  visit: [
    'Pick a time that works for you and check the visit fee. The pro still needs to confirm.',
    'Elige una hora que te convenga y revisa el costo de la visita. El profesional aún debe confirmarla.',
    'Выберите удобное время и проверьте стоимость выезда. Дождитесь подтверждения мастера.',
  ],
  noTimes: [
    'I can’t see an open time here. You can still ask for an estimate below.',
    'No veo horarios libres aquí. Puedes pedir un presupuesto más abajo.',
    'Свободного времени пока не видно. Ниже можно запросить смету.',
  ],
  office: [
    'Pick a day that works for you. The office will assign a technician, so check who’s coming once they confirm.',
    'Elige el día que te convenga. La oficina asignará a un técnico y podrás revisar quién vendrá cuando lo confirmen.',
    'Выберите удобный день. Мастера назначит офис, после подтверждения проверьте, кто приедет.',
  ],
} as const;

export default function StepHint({ lang, step }: { lang: string; step: keyof typeof lines }) {
  if (!guideEnabled) return null;
  const [english, spanish, russian] = lines[step];
  return <GuidePanel lang={lang} text={say(lang, english, spanish, russian)} english={english} autoSpeak={true} />;
}
