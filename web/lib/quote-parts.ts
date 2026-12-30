import type { QuoteLine } from './orders';

// Only link a named fixture to its own drawing. Free-form remarks, bundles and
// exclusions remain plain quote lines. Never infer a scope of work from a title.
export type FixturePart = 'heater' | 'pan' | 'connectors' | 'sediment' | 'faucet' | 'valve' | 'trap' | 'disposal';
export type FixtureMap = {
  fixture: 'tank' | 'sink';
  byLine: (FixturePart | null)[];
  parts: FixturePart[];
};
const normalize = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0301]/g, '').normalize('NFC')
  .replace(/[\s–—‑-]+/g, ' ').trim();
const labels: Record<FixturePart, readonly string[]> = {
  heater: ['tank water heater', 'water heater', 'tank water heater replacement', 'water heater replacement',
    'replacement of tank water heater', 'replace water heater', 'водонагреватель', 'накопительный водонагреватель',
    'замена водонагревателя', 'calentador de agua', 'calentador de agua con tanque', 'cambio de calentador de agua'],
  pan: ['drain pan', 'water heater pan', 'water heater drain pan', 'поддон', 'поддон водонагревателя',
    'поддон для водонагревателя', 'bandeja de drenaje', 'bandeja para calentador'],
  connectors: ['water supply hoses', 'water heater hoses', 'water heater connectors', 'flexible water connectors',
    'water supply connectors', 'гибкая подводка воды', 'шланги для воды', 'гибкая подводка водонагревателя',
    'mangueras de agua', 'conectores de agua'],
  sediment: ['gas sediment trap', 'gas line sediment trap', 'sediment trap', 'грязеуловитель газовой линии',
    'trampa de sedimentos de gas', 'trampa de sedimentos'],
  trap: ['p trap', 'p trap replacement', 'drain trap', 'sink trap', 'sink p trap', 'replace drain trap',
    'сифон', 'сифон мойки', 'замена сифона', 'сифон раковины', 'sifón', 'sifón del fregadero', 'cambio de sifón'],
  valve: ['angle stop', 'angle stops', 'angle stop valve', 'angle stop replacement', 'sink shutoff valve',
    'угловой кран', 'запорный кран', 'llave de paso', 'válvula angular'],
  faucet: ['faucet', 'kitchen faucet', 'faucet replacement', 'replace faucet', 'смеситель', 'замена смесителя',
    'grifo', 'cambio de grifo'],
  disposal: ['garbage disposal', 'garbage disposal installation', 'garbage disposal repair', 'garbage disposer',
    'измельчитель', 'измельчитель отходов', 'triturador de basura', 'triturador de residuos'],
};
const dictionary = new Map(Object.entries(labels).flatMap(([part, names]) =>
  names.map(name => [normalize(name), part as FixturePart] as const)));
const sinkServices = new Set(['under-sink-leak-repair', 'kitchen-sink-installation', 'bathroom-vanity-and-sink-installation',
  'garbage-disposal-installation', 'garbage-disposal-repair', 'faucet-replacement']);
const tankParts = new Set<FixturePart>(['heater', 'pan', 'connectors', 'sediment']);

export function quoteParts(service: string | null | undefined, lines: readonly QuoteLine[]): FixtureMap | null {
  if (!service) return null;
  // The general repair service can cover a tankless unit too.
  const tank = service === 'tank-water-heater-replacement' ||
    (service === 'water-heater-repair' && lines.some(l => (l.kind === 'labor' || l.kind === 'material')
      && ['tank water heater', 'tank water heater replacement', 'накопительный водонагреватель', 'calentador de agua con tanque'].includes(normalize(l.label))));
  if (!tank && !sinkServices.has(service)) return null;
  const byLine = lines.map(line => {
    if (line.kind !== 'material' && line.kind !== 'labor') return null;
    const part = dictionary.get(normalize(line.label));
    if (!part || tankParts.has(part) !== tank || (part === 'disposal' && service === 'bathroom-vanity-and-sink-installation')) return null;
    return part;
  });
  const parts = [...new Set(byLine.filter((p): p is FixturePart => p !== null))];
  return parts.length ? { fixture: tank ? 'tank' : 'sink', byLine, parts } : null;
}
