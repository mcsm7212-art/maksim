import { setMoneyView } from '@/app/account/actions';
import type { T } from '@/lib/i18n-core';

/** One tap to hide or show the amounts on the pro's money pages (a plain form: it works before the page's scripts load). */
export default function MoneyToggle({ hidden, tr }: { hidden: boolean; tr: T }) {
  return (
    <form action={setMoneyView} className="money-tg">
      <input type="hidden" name="hide" value={hidden ? '0' : '1'} />
      <button className="btn ghost sm">{hidden ? `👁 ${tr('Show amounts')}` : `🙈 ${tr('Hide amounts')}`}</button>
    </form>
  );
}
