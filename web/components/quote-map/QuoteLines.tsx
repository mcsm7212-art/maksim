'use client';

import { useId, useState } from 'react';
import type { Lang } from '@/lib/i18n-base';
import { quoteParts, type FixturePart } from '@/lib/quote-parts';
import type { QuoteLine } from '@/lib/orders';
import Fixture, { PIN } from './Fixture';
import styles from './parts.module.css';

const names: Record<FixturePart, [string, string, string]> = {
  heater: ['Tank water heater', 'Calentador de agua con tanque', 'Накопительный водонагреватель'],
  pan: ['Drain pan', 'Bandeja de drenaje', 'Поддон'],
  connectors: ['Water connectors', 'Conectores de agua', 'Подводка воды'],
  sediment: ['Gas sediment trap', 'Trampa de sedimentos de gas', 'Грязеуловитель газовой линии'],
  faucet: ['Faucet', 'Grifo', 'Смеситель'],
  valve: ['Shutoff valve', 'Llave de paso', 'Запорный кран'],
  trap: ['Drain trap', 'Sifón', 'Сифон'],
  disposal: ['Garbage disposal', 'Triturador de residuos', 'Измельчитель отходов'],
};
const copy = {
  en: { show: 'Show parts on the diagram', hide: 'Hide diagram', hint: 'Only numbered parts match quote lines. Viewing them leaves the quote unchanged.' },
  es: { show: 'Ver piezas en el dibujo', hide: 'Ocultar dibujo', hint: 'Solo las piezas numeradas corresponden a partidas del presupuesto. Consultarlas no cambia el presupuesto.' },
  ru: { show: 'Показать детали на схеме', hide: 'Скрыть схему', hint: 'Номера связывают детали со строками сметы. Просмотр не меняет цену и состав работ.' },
};

// Keep the pro’s original rows, their order and all amounts, including discounts.
// A number relates a row to a fixture. Several rows may name the very same part.
type PresentedLine = QuoteLine & { name: string; kindName: string; nameLang?: string; amountText: string };
type Props = { service?: string | null; lang: Lang; lines: PresentedLine[]; total: string; totalName: string };
export default function QuoteLines({ service, lang, lines, total, totalName }: Props) {
  const map = quoteParts(service, lines);
  const [selected, select] = useState<FixturePart | null>(null);
  const active = selected && map?.parts.includes(selected) ? selected : null;
  const id = useId(), words = copy[lang], index = lang === 'ru' ? 2 : lang === 'es' ? 1 : 0;
  return <>
    <table className="qtable"><tbody>
      {lines.map((line, i) => {
        const part = map?.byLine[i];
        return <tr key={i} className={part && part === active ? styles.selected : undefined}>
          <td className="mu xs qk">{line.kindName}</td>
          <td>
            {map && part && <button type="button" className={styles.link} aria-controls={id}
              aria-label={words.show + ' · ' + line.name} aria-pressed={active === part}
              onClick={() => select(part)}>{map.parts.indexOf(part) + 1}</button>}
            <span lang={line.nameLang}>{line.name}</span>
            <span className="qk2 mu xs">{line.kindName}</span>
          </td>
          <td className="r">{line.amountText}</td>
        </tr>;
      })}
      <tr className="tot"><td className="qk" /><td>{totalName}</td><td className="r">{total}</td></tr>
    </tbody></table>
    {map && <div className={styles.viewer}>
      <button type="button" className={styles.switcher} aria-expanded={!!active} aria-controls={id}
        onClick={() => select(active ? null : map.parts[0])}>
        <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
          <path d="M2 7l10-5 10 5-10 5-10-5zm0 5 10 5 10-5M2 17l10 5 10-5" />
        </svg>
        {active ? words.hide : words.show}
      </button>
      <div id={id} hidden={!active}>
        {active && <>
          <div className={styles.picture}>
            <Fixture map={map} active={active}/>
            {map.parts.map((part, i) => <button key={part} type="button" className={styles.pin}
              aria-label={(i + 1) + ' · ' + names[part][index]} aria-pressed={part === active}
              style={{ left: PIN[part][0] / 2.6 + '%', top: PIN[part][1] / 2.3 + '%' }}
              onClick={() => select(part)}>{i + 1}</button>)}
          </div>
          <div className={styles.explainer} aria-live="polite" aria-atomic="true">
            <b>{map.parts.indexOf(active) + 1} · {names[active][index]}</b>
            {lines.map((line, i) => map.byLine[i] !== active ? null : <div key={i} className={styles.row}>
              <span><span lang={line.nameLang}>{line.name}</span> · {line.kindName}</span>
              <span>{line.amountText}</span>
            </div>)}
          </div>
          <p className="mu sm">{words.hint}</p>
        </>}
      </div>
    </div>}
  </>;
}
