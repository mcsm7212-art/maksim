import type { FixtureMap, FixturePart } from '@/lib/quote-parts';

// Schematic front views. A pin only appears for an actual line on the quote.
// The unmarked silhouettes provide context, never a bill of materials.
export const PIN: Record<FixturePart, [number, number]> = {
  heater: [106, 113], pan: [127, 200], connectors: [72, 27], sediment: [213, 152],
  faucet: [111, 31], valve: [212, 131], trap: [126, 189], disposal: [79, 125],
};

export default function Fixture({ map, active }: { map: FixtureMap; active: FixturePart }) {
  const copper = '#f4ab71', plain = '#96acbd', dark = '#172937';
  const edge = (part: FixturePart) => active === part ? copper : plain;
  const surface = (part: FixturePart) => active === part ? '#66402d' : '#243c4f';
  return <svg viewBox="0 0 260 230" aria-hidden="true" fill="none" stroke={plain} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    {map.fixture === 'tank' ? <>
      <g stroke={edge('connectors')}>
        <path d="M72 56V37Q72 19 54 19H43M141 56V37Q141 19 159 19H172" strokeWidth="7" />
        <path d="M72 56V37Q72 19 54 19H43M141 56V37Q141 19 159 19H172" stroke={dark} strokeWidth="2" />
        <path d="M65 47h14m55 0h14"/>
      </g>
      <g stroke={edge('heater')} fill={surface('heater')}>
        <path d="M49 66V177C49 195 164 195 164 177V66Z" />
        <ellipse cx="106.5" cy="66" rx="57.5" ry="11"/>
        <rect x="68" y="139" width="34" height="30" rx="4" fill={dark} />
        <circle cx="85" cy="151" r="6" />
        <path d="M59 89v35m8-35v15" opacity=".52"/>
      </g>
      {map.parts.includes('sediment') && <g stroke={edge('sediment')} strokeWidth="6">
        <path d="M177 103h21v44h-34m34 0v28M189 175h18"/>
      </g>}
      <path stroke={edge('pan')} fill={surface('pan')} d="M31 185q76 18 151 0l-4 17q-66 18-143 0Z"/>
    </> : <>
      <path d="M16 67h228M31 69l12 30h101l11-30" fill="#243c4f" />
      <path d="M175 121v-73" strokeWidth="5"/>
      <g stroke={edge('faucet')} strokeWidth="7">
        <path d="M174 62V30q0-14-14-14h-41q-19 0-19 18v8M162 62h25m-5-18 15-10"/>
      </g>
      <g stroke={edge('valve')}>
        <path d="M175 119v16h56" strokeWidth="7" />
        <rect x="164" y="124" width="23" height="21" rx="3" fill={surface('valve')}/>
        <path d="M175 145v8m-11 0h22" strokeWidth="5"/>
      </g>
      <path d="M94 99v67m63 0h64" strokeWidth="11"/>
      {map.parts.includes('disposal') && <path d="M72 105h44v32l-7 10H79l-7-10Z" fill={surface('disposal')} stroke={edge('disposal')} />}
      <path d="M94 165v14c0 32 44 32 44 0q0-13 19-13" stroke={edge('trap')} strokeWidth="12"/>
      <path d="M84 162h20m51-6v20" stroke={edge('trap')} strokeWidth="4"/>
    </>}
  </svg>;
}
