import Link from 'next/link';
import { CITIES } from '@/lib/areas';
import { getLang } from '@/lib/i18n';
import { FORMS, makeT, nForm } from '@/lib/i18n-core';

// Schematic Bay Area map (SF to San Jose). Shows how many pros are online in each city. Not to scale.
const W = 600, LON0 = -122.56, LON1 = -121.82, LAT0 = 37.3, LAT1 = 37.86;
const H = Math.round(W * (LAT1 - LAT0) / ((LON1 - LON0) * 0.792));
const xy = (lat: number, lon: number) => [((lon - LON0) / (LON1 - LON0)) * W, ((LAT1 - lat) / (LAT1 - LAT0)) * H] as const;
const poly = (pts: [number, number][]) => pts.map(([la, lo]) => xy(la, lo).map((v) => v.toFixed(1)).join(',')).join(' ');
const OCEAN: [number, number][] = [[37.86, -122.56], [37.86, -122.48], [37.81, -122.48], [37.78, -122.512], [37.73, -122.507], [37.7, -122.497], [37.65, -122.497], [37.6, -122.502], [37.55, -122.512], [37.5, -122.482], [37.46, -122.442], [37.4, -122.412], [37.35, -122.402], [37.3, -122.402], [37.3, -122.56]];
const BAY: [number, number][] = [[37.81, -122.47], [37.81, -122.4], [37.78, -122.387], [37.74, -122.375], [37.71, -122.385], [37.66, -122.38], [37.63, -122.375], [37.61, -122.36], [37.59, -122.33], [37.57, -122.3], [37.555, -122.255], [37.53, -122.235], [37.5, -122.2], [37.47, -122.15], [37.45, -122.11], [37.43, -122.06], [37.42, -122.02], [37.44, -121.97], [37.48, -121.985], [37.52, -122.05], [37.57, -122.12], [37.62, -122.16], [37.68, -122.18], [37.73, -122.21], [37.77, -122.27], [37.8, -122.3], [37.835, -122.33], [37.845, -122.47]];

// Cities whose label goes to the left of the dot, so neighbors do not overlap.
const LEFT = new Set(['San Mateo', 'Belmont', 'Millbrae', 'San Bruno', 'Palo Alto', 'Los Altos', 'Cupertino', 'San Jose', 'Milpitas']);

export default async function AreaMap({ counts, selected, hrefFor }: { counts: Record<string, number>; selected?: string | null; hrefFor: (city: string | null) => string }) {
  const lang = await getLang(); const tr = makeT(lang);
  const cities = CITIES.map((c) => { const [x, y] = xy(c.lat, c.lon); return { name: c.name, x, y, n: counts[c.name] ?? 0, on: selected === c.name, left: LEFT.has(c.name) }; });
  return (
    <div className="map">
      <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label={tr('Map of Bay Area cities with the pros online now')}>
        <rect width={W} height={H} fill="#121418" />
        <polygon points={poly(OCEAN)} fill="#0E1D2B" />
        <polygon points={poly(BAY)} fill="#0E1D2B" stroke="#22384A" />
        {/* The name opens its city as the dot does. Names lie under the dots, so a name never covers a neighbor's dot; the
            dot is the link for a keyboard and a screen reader. */}
        {cities.map((c) => (
          <Link key={c.name} href={hrefFor(c.on ? null : c.name)} tabIndex={-1} aria-hidden className="map-n">
            <text x={c.left ? c.x - 15 : c.x + 15} y={c.y + 5} textAnchor={c.left ? 'end' : 'start'} fontSize={c.n || c.on ? 19 : 14.5} fill={c.on ? '#E2B48C' : c.n ? '#F3EDE7' : '#7A7068'} style={{ fontFamily: 'var(--fb)' }}>{c.name}</text>
          </Link>))}
        {cities.map((c) => (
          <Link key={c.name} href={hrefFor(c.on ? null : c.name)} aria-current={c.on ? 'true' : undefined} aria-label={c.n ? tr('{city}, online now: {pros}', { city: c.name, pros: nForm(c.n, lang, FORMS.pros) }) : tr('{city}, online now: nobody', { city: c.name })}>
            {c.n > 0 && <circle cx={c.x} cy={c.y} r={20 + Math.min(c.n, 6) * 3} fill="rgba(60,203,127,.14)" className="pulse" />}
            <circle cx={c.x} cy={c.y} r={c.n ? 11 : 5} fill={c.n ? '#3CCB7F' : '#4A4440'} stroke={c.on ? '#E2B48C' : 'none'} strokeWidth={3} />
            {c.n > 0 && <text x={c.x} y={c.y + 3.5} textAnchor="middle" fontSize="13" fontWeight="700" fill="#0C0C0E">{c.n}</text>}
          </Link>))}
      </svg>
    </div>
  );
}
