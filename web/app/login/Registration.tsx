import Link from 'next/link';
import SectionIcon from '@/components/SectionIcon';
import type { T } from '@/lib/i18n-base';
import { entryQuery } from './entry';
import styles from './registration.module.css';

export default function Registration({ next, tr }: { next: string; tr: T }) {
  const say = (en: string, es: string, ru: string) => tr.lang === 'ru' ? ru : tr.lang === 'es' ? es : en;
  // A guest can arrive from a bookmark for a business page. A new client should start in their own account.
  const clientNext = /^\/(?:business|join|admin|friends|lounge|invoice\/new|account\/(?:calendar|card|clients|invoices|profile|projects|reviews|work))(?:[/?#]|$)/.test(next) ? '/account' : next;
  const items = [
    ['me', entryQuery(clientNext, 'client'), 'Client', say('Find a pro and track my orders', 'Buscar profesionales y ver mis pedidos', 'Найти мастера и следить за заказами')],
    ['tools', entryQuery('/join/pro'), 'Independent pro', say('Offer services and receive requests', 'Ofrecer servicios y recibir solicitudes', 'Предлагать услуги и получать заявки')],
    ['co', entryQuery('/join/company'), 'Company', say('Manage a team and assign jobs', 'Gestionar un equipo y asignar trabajos', 'Управлять командой и назначать мастеров')],
  ] as const;
  return <>
    <nav className={styles.choices} aria-labelledby="registration">
      <h2 id="registration" className={styles.heading}>{say('New here? Choose a role', '¿Es nuevo? Elija un rol', 'Кем вы регистрируетесь?')}</h2>
      {items.map(([icon, query, name, caption]) => <Link key={icon} href={`/login?${query}`} className={`card ${styles.choice}`}>
        <SectionIcon name={icon} size={22} />
        <span><b>{tr(name)}</b><small className="mu sm">{caption}</small></span>
        <SectionIcon name="next" size={17} />
      </Link>)}
    </nav>
    <p className="sm mu">{say('Joining a team? Open the invitation from your office.', '¿Se une a un equipo? Abra la invitación de su empresa.', 'Работаете мастером в компании? Откройте ссылку-приглашение от своего офиса.')}</p>
    <h2 className={styles.heading}>{tr('Already have an account? Sign in')}</h2>
  </>;
}
