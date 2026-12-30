import SectionIcon from './SectionIcon';
import { setMoneyView } from '@/app/account/actions';
import type { T } from '@/lib/i18n-core';
import Press from './Press';

/** One tap to hide or show the amounts on the pro's money pages (it works before the page's scripts load, too). */
export default function MoneyToggle({ hidden, tr }: { hidden: boolean; tr: T }) {
  return (
    <Press action={setMoneyView} className="money-tg">
      <input type="hidden" name="hide" value={hidden ? '0' : '1'} />
      <button className="btn ghost sm"><SectionIcon name={hidden ? 'show' : 'hide'} size={18} />{tr(hidden ? 'Show amounts' : 'Hide amounts')}</button>
    </Press>
  );
}
