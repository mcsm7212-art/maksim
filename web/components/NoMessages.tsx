import type { T } from '@/lib/i18n-base';

/** A pro who takes no messages from other pros (their own setting, see closedToMe): said in place of the button, not after a tap. */
export default function NoMessages({ tr, name }: { tr: T; name?: string }) {
  return <span className="mu xs no-msg">🔕 {name ? tr('{name} takes no messages from other pros right now', { name }) : tr('Takes no messages')}</span>;
}
