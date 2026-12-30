'use client';

import { useState, type ReactNode } from 'react';
import type { Lang } from '@/lib/i18n-base';
import styles from './history.module.css';

const labels = {
  en: { service: 'Type of work', year: 'Year completed', all: 'All', unknown: 'Uncategorized', undated: 'No completion date', clear: 'Clear filters', count: 'Shown', none: 'No matching jobs. Try another year or category.' },
  es: { service: 'Tipo de trabajo', year: 'Año de finalización', all: 'Todos', unknown: 'Sin categoría', undated: 'Sin fecha de finalización', clear: 'Quitar filtros', count: 'Resultados', none: 'No hay coincidencias. Prueba otro año o categoría.' },
  ru: { service: 'Вид работ', year: 'Год завершения', all: 'Все', unknown: 'Без категории', undated: 'Без даты завершения', clear: 'Сбросить фильтры', count: 'Показано', none: 'Подходящих работ нет. Выберите другой год или категорию.' },
};

type Item = { id: string; category: string | null; year: number | null; card: ReactNode };
const other = '_';
export default function HistoryFilter({ items, lang }: { items: Item[]; lang: Lang }) {
  const [category, chooseCategory] = useState(''), [year, chooseYear] = useState('');
  const t = labels[lang];
  const categories = new Set(items.map(item => item.category ?? other));
  const years = new Set(items.map(item => String(item.year ?? other)));
  // Reminders may refresh this page in place, removing a year or category.
  const group = categories.has(category) ? category : '', date = years.has(year) ? year : '';
  const matches = (item: Item) => (!group || (item.category ?? other) === group)
    && (!date || String(item.year ?? other) === date);
  const shown = items.filter(matches).length;
  return <>
    {(categories.size > 1 || years.size > 1) && <div className={styles.filters + ' noprint'}>
      {categories.size > 1 && <label>{t.service}
        <select className="inp" value={group} onChange={e => chooseCategory(e.target.value)}>
          <option value="">{t.all}</option>
          {[...categories].map(c => <option key={c} value={c}>{c === other ? t.unknown : c}</option>)}
        </select>
      </label>}
      {years.size > 1 && <label>{t.year}
        <select className="inp" value={date} onChange={e => chooseYear(e.target.value)}>
          <option value="">{t.all}</option>
          {[...years].sort((a, b) => Number(b === other ? 0 : b) - Number(a === other ? 0 : a)).map(y =>
            <option key={y} value={y}>{y === other ? t.undated : y}</option>)}
        </select>
      </label>}
      <button className="btn ghost sm" type="button" disabled={!group && !date}
        onClick={() => {chooseCategory(''); chooseYear('');}}>{t.clear}</button>
      <div className="mu sm" role="status">{shown ? t.count + ' ' + shown + ' / ' + items.length : t.none}</div>
    </div>}
    <div className="list">
      {/* Preserve expanded details, reminder drafts and the original service/order links. */}
      {items.map(item => <div className={styles.entry} key={item.id} hidden={!matches(item)}>{item.card}</div>)}
    </div>
  </>;
}
