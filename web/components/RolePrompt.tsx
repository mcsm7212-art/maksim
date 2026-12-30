import Link from 'next/link';
import { getMe } from '@/lib/auth';
import { getT } from '@/lib/i18n';
import { available, navKind, roleName, switchLabel, type Workspace } from '@/lib/mode';
import SectionIcon from './SectionIcon';
import ReturnPath from './ReturnPath';

/** A bookmark in another workspace should not silently change the whole site's navigation. */
export default async function RolePrompt({ kind, back }: { kind: Workspace; back: string }) {
  const [me, t] = await Promise.all([getMe(), getT()]);
  const office = (await navKind(me)) === 'company';
  const note = t.lang === 'ru' ? 'Этот раздел доступен в другом кабинете.'
    : t.lang === 'es' ? 'Esta sección corresponde a otro perfil.' : 'This section belongs to a different profile.';
  return <section className="sec pad"><div className="in" style={{ maxWidth: 560 }}>
    <h1 className="pt">{t(roleName[kind])}</h1>
    <p>{note}</p>
    <div className="chips">
      {me && available(me, kind) && <form method="post" action="/mode">
        <ReturnPath back={back} />
        <button className="btn wrapbtn" name="to" value={kind === 'client' ? 'hire' : kind}>
          <SectionIcon name="switch" />{t(switchLabel[kind])}
        </button>
      </form>}
      <Link className="btn ghost" href={office ? '/business' : '/account'}>
        <SectionIcon name="back" />{t(office ? 'Company office' : 'My account')}
      </Link>
    </div>
  </div></section>;
}
