import Link from 'next/link';
import SectionIcon from '@/components/SectionIcon';
import type { T } from '@/lib/i18n-base';
import style from './network.module.css';

type View = 'lounge' | 'feed' | 'friends' | 'mine' | 'posts' | 'photos' | 'helpers' | 'stores' | 'tools';
type Counts = { friends?: number; news?: number; posts?: number; photos?: number; helpers?: number };

/** Keep the two audiences and their publishing forms separate. Old /friends links and notifications
 *  land inside the same network as /lounge, with the matching section and subpage selected. */
export default function Network({ tr, view, counts = {}, verified }: { tr: T; view: View; counts?: Counts; verified: boolean }) {
  const words = {
    ru: { find: 'Найти коллег', friends: 'Лента друзей', work: 'Полезное', mine: 'Для мастеров', posts: 'На странице и для друзей' },
    es: { find: 'Buscar colegas', friends: 'Noticias de amigos', work: 'Recursos', mine: 'Para profesionales', posts: 'En mi perfil y para amigos' },
    en: { find: 'Find colleagues', friends: 'Friends’ feed', work: 'Resources', mine: 'For pros', posts: 'Profile and friends' },
  }[tr.lang ?? 'en'];
  const group = view === 'lounge' ? 'lounge' : view === 'feed' || view === 'friends' ? 'friends'
    : view === 'mine' || view === 'posts' || view === 'photos' ? 'mine' : 'resources';
  const news = counts.news ? (counts.news > 9 ? '9+' : `+${counts.news}`) : null;
  const sections = [
    ['lounge', '/lounge', 'feed', tr('Feed')],
    ['friends', '/friends', 'team', tr('Friends')],
    ['mine', verified ? '/lounge?view=mine' : '/friends?v=mine', 'me', tr('My posts')],
    ['resources', '/friends?tab=helpers', 'tools', words.work],
  ] as const;
  const pages = group === 'friends' ? [
    ['feed', '/friends', 'chat', words.friends],
    ['friends', '/friends?tab=friends', 'team', tr('All friends'), counts.friends],
  ] as const : group === 'mine' ? [
    ['mine', '/lounge?view=mine', 'lounge', words.mine],
    ['posts', '/friends?v=mine', 'orders', words.posts, counts.posts],
    ['photos', '/friends?v=photos', 'photo', tr('My photos for friends'), counts.photos],
  ] as const : group === 'resources' ? [
    ['helpers', '/friends?tab=helpers', 'heart', tr('Pros I need'), counts.helpers],
    ['stores', '/friends?tab=stores', 'store', tr('Stores')],
    ['tools', '/friends?tab=tools', 'tools', tr('Tools')],
  ] as const : [];
  return (
    <header className={style.network}>
      <div className={style.heading}>
        <h1 className="pt">{tr('Pro Lounge')}</h1>
        <Link href="/friends?tab=friends#find"><SectionIcon name="search" size={17} />{words.find}</Link>
      </div>
      <nav className={style.tabs} aria-label={tr('Pro network sections')}>
        {sections.map(([key, href, icon, title]) => (
          <Link key={key} href={href} aria-current={group === key ? 'true' : undefined}>
            <SectionIcon name={icon} size={20} />
            <span>{title}{key === 'friends' && news && <b className={style.news}>{news}</b>}</span>
          </Link>
        ))}
      </nav>
      {pages.length > 0 && <nav className={style.pages} aria-label={sections.find(([key]) => key === group)?.[3]}>
        {pages.map(([key, href, icon, title, count]) => (key !== 'mine' || verified) && (
          <Link key={key} href={href} aria-current={view === key ? 'page' : undefined}>
            <SectionIcon name={icon} size={17} /><span>{title}{count !== undefined && <> ({count})</>}</span>
            {key === 'friends' && !!counts.news && <b className={style.news}>+{counts.news}</b>}
          </Link>
        ))}
      </nav>}
    </header>
  );
}
