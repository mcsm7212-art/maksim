// Drawings of the house picture: problem icons, and arrows and parts drawn over the photos. Plain SVG text, no React.
export const PICS = '/house/v1/';
const W = '#fff', DK = '#2a211c', BL = '#1f7fc4', RD = '#c2321f', CU = '#b86f41';
const line = (d: string, w = 2) => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const DROP = '<path d="M12 2.4c3.9 5 6.6 8.4 6.6 12.1a6.6 6.6 0 0 1-13.2 0C5.4 10.8 8.1 7.4 12 2.4z" fill="currentColor"/>';
const FLAME = '<path d="M12.6 2.2c.6 3.4-1.4 4.9-3 6.9-1.5 1.9-2.9 3.7-2.9 6.1A5.7 5.7 0 0 0 12.4 21c3.3 0 5.6-2.5 5.6-5.7 0-2.7-1.3-4.5-2.4-5.9-.1 1.3-.6 2.2-1.5 2.7.3-3.7-.4-7.2-1.5-9.9z" fill="currentColor"/>';
/** Icon: [background, colour, drawing]. */
const ICONS: Record<string, [string, string, string]> = {
  drop: [W, BL, DROP], cold: [W, BL, `${DROP}<path d="M12 10.5v7M9 12.2l6 3.6M15 12.2l-6 3.6" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/>`],
  rust: [W, '#a34d12', DROP], snow: [W, BL, line('M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M9.5 4.5L12 7l2.5-2.5M9.5 19.5L12 17l2.5 2.5')],
  flame: [W, '#d9731a', FLAME], gas: [RD, W, FLAME], bolt: [RD, W, '<path d="M13.5 2.5L5.5 13.5h5l-1 8 8.5-11.5h-5.3z" fill="currentColor"/>'],
  power: [W, DK, line('M12 3.5v8M7.3 6.3a7.5 7.5 0 1 0 9.4 0')], sound: [W, DK, line('M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4.3 4.3 0 0 1 0 6M18.2 6.3a8 8 0 0 1 0 11.4')],
  clog: [W, '#7a4a1e', line('M4 7h16l-2.2 8.5a2 2 0 0 1-2 1.5H8.2a2 2 0 0 1-2-1.5zM12 17v4M8 11c1.3-1.3 2.7 1.3 4 0s2.7 1.3 4 0')],
  swap: [CU, W, line('M4.5 11A7.7 7.7 0 0 1 18.6 7.5M19.5 13A7.7 7.7 0 0 1 5.4 16.5M19 3.5v4.3h-4.3M5 20.5v-4.3h4.3', 2.2)],
  plus: [CU, W, line('M12 5v14M5 12h14', 2.6)],
  wrench: [W, DK, line('M14.5 6.7a4.3 4.3 0 0 1 5.3-2.4l-2.6 2.7.5 1.8 1.9.5 2.5-2.6a4.3 4.3 0 0 1-5.7 5.2L8 20.3a2.2 2.2 0 0 1-3.2-3.2l8.4-8.3a4.3 4.3 0 0 1 1.3-2.1z', 1.8)],
  clean: [W, '#1c7a6a', '<path d="M11 3l1.7 5.3L18 10l-5.3 1.7L11 17l-1.7-5.3L4 10l5.3-1.7zM18.5 14.5l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9z" fill="currentColor"/>'],
  gauge: [W, DK, line('M4.5 17a8.5 8.5 0 1 1 15 0M12 14.5l3.5-5')], therm: [W, RD, line('M10 13.5V5.5a2 2 0 1 1 4 0v8a4 4 0 1 1-4 0zM12 9v8')],
  door: [W, DK, line('M6 21V4h11v17M3.5 21h17M13.5 12.5v.1')], lock: [W, DK, line('M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3')],
  crack: [W, DK, line('M13 3l-3 6 4 3-4 4 2 5M4 5v14M20 5v14')], paint: [W, CU, line('M5 4h13v5H5zM18 6.5h2.5v5H12V15M10.5 15h3v6h-3z')],
  smell: [W, '#7a6a1e', line('M7 20c-2.5-3 2.5-5 0-8s2.5-5 0-8M12 20c-2.5-3 2.5-5 0-8s2.5-5 0-8M17 20c-2.5-3 2.5-5 0-8s2.5-5 0-8')],
  salt: [W, '#5b6b78', line('M4 13h6v6H4zM12 13h6v6h-6zM8 5h6v6H8z', 1.8)], hard: [W, '#5b6b78', line('M12 3l7 6-7 12L5 9zM5 9h14M9 9l3 12 3-12', 1.6)],
  pen: [W, DK, line('M4 20l1-4.5L16 4.5l3.5 3.5L8.5 19z')], valve: [RD, W, line('M12 12v9M7 21h10M12 12m-4 0a4 4 0 1 0 8 0a4 4 0 1 0-8 0M12 3v5M5.5 6.500l3 3M18.500 6.500l-3 3', 2)],
};
/** `no`: the number of its row. A phone shows it instead of the drawing: the point in the picture has no room for a word. */
export const iconHtml = (k: string, size = 22, no = 0) => {
  const [b, c, d] = ICONS[k] ?? ICONS.wrench;
  return `<i class="hs-ic${no ? ' hs-no' : ''}" aria-hidden="true" style="background:${b};color:${c}"><svg viewBox="0 0 24 24" width="${size}" height="${size}">${d}</svg>${no ? `<em>${no}</em>` : ''}</i>`;
};

const ring = (x: number, y: number, r: number) => `<circle class="hs-ring" cx="${x}" cy="${y}" r="${r}"/>`;
const label = (x: number, y: number, t: string, a = 'start') => `<text x="${x}" y="${y}" text-anchor="${a}" class="hs-tx">${t}</text>`;
const lead = (x1: number, y1: number, x2: number, y2: number, t: string, left = false) => `<path class="hs-ld2" d="M${x1} ${y1}L${x2} ${y2}"/><path class="hs-ld" d="M${x1} ${y1}L${x2} ${y2}"/>${label(x2 + (left ? -8 : 8), y2 + 6.5, t, left ? 'end' : 'start')}`;
const image = (href: string, x: number, y: number, w: number, h: number, more = '') => `<image href="${PICS}${href}.webp" x="${x}" y="${y}" width="${w}" height="${h}" ${more}/>`;
/** A round arrow: turn clockwise. */
const turn = (x: number, y: number, r: number, c = '#d5311c', th = 0.19) => {
  const w = r * th, ex = x + r * 0.174, ey = y + r * 0.985, f = (v: number) => v.toFixed(1);
  const arc = `M${f(x - r)} ${y}A${r} ${r} 0 1 1 ${f(ex)} ${f(ey)}`;
  return `<g class="hs-spin" style="transform-origin:${x}px ${y}px"><path d="${arc}" fill="none" stroke="#fff" stroke-opacity=".85" stroke-width="${f(w * 1.7)}" stroke-linecap="round"/><path d="${arc}" fill="none" stroke="${c}" stroke-width="${f(w)}" stroke-linecap="round"/><path d="M${f(ex - r * 0.55)} ${f(ey + r * 0.1)}L${f(ex + r * 0.1)} ${f(ey - r * 0.36)}L${f(ex + r * 0.2)} ${f(ey + r * 0.32)}z" fill="${c}" stroke="#fff" stroke-opacity=".85" stroke-width="${f(w * 0.35)}" stroke-linejoin="round"/></g>`;
};
/** A quarter-turn lever: the old place faint, the lever turning, and a curved arrow. */
const lever = (pic: string, x: number, y: number, cx: number, cy: number, deg: number, arrow: string, head: string) => `${image(`cu/${pic}-bg`, x - 5.4, y - 4.6, 28, 92)}${image(`cu/${pic}`, x, y, 18, 84, 'opacity=".34"')}<g class="hs-turn" style="--r:${deg}deg;transform-origin:${cx}px ${cy}px">${image(`cu/${pic}`, x, y, 18, 84)}</g><path d="${arrow}" fill="none" stroke="#fff" stroke-opacity=".9" stroke-width="8.5" stroke-linecap="round"/><path d="${arrow}" fill="none" stroke="#d5311c" stroke-width="5.2" stroke-linecap="round"/><path d="${head}" fill="#d5311c" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/>`;

/** What is drawn over a photo; `L` holds the labels in the visitor's language. */
export function overlay(k: string, L: Record<string, string>): string {
  const part = (h: string) => `<g class="hs-part">${h}</g>`;
  switch (k) {
    case 'tank': return `<g class="hs-tank">${image('img/toilet-wall', 538, 509, 136, 22, 'preserveAspectRatio="none"')}${image('cu/tank', 542.3, 522.4, 125.8, 94.5, 'preserveAspectRatio="none"')}<g class="hs-lid">${image('img/toilet-lid', 536, 508, 140, 24)}</g></g>`;
    case 'tFlush': return ring(934, 236, 40) + ring(915, 338, 56) + part(lead(974, 236, 1062, 236, L.chain) + lead(971, 338, 1062, 338, L.flapper) + lead(719, 204, 614, 204, L.fill, true));
    case 'tRun': return `${ring(915, 338, 56)}${ring(748, 204, 46)}<path class="hs-fl" d="M885 352q12 8 14 22M948 352q-12 8-14 22"/><path class="hs-fl" d="M867 176v170"/>${part(lead(971, 338, 1062, 338, L.flapper) + lead(882, 196, 1062, 196, L.overflow) + lead(702, 204, 614, 204, L.fill, true))}`;
    case 'tFill': return ring(748, 204, 46) + part(lead(702, 204, 614, 204, L.fill, true) + lead(994, 304, 1062, 304, L.low) + lead(971, 342, 1062, 342, L.flapper));
    case 'stopT': return turn(491, 560, 52);
    // The two valves under a sink stand side by side: their names go one above the other, so they never run together.
    case 'stopS': return turn(727.2, 674, 14) + turn(750, 674, 14) + part(label(722, 640, L.hot, 'middle') + label(758, 653, L.cold, 'middle'));
    case 'stopB': return turn(846, 611, 16) + turn(985, 612, 16) + part(label(846, 640, L.hot, 'middle') + label(985, 640, L.cold, 'middle'));
    case 'stopG': return turn(600, 665, 15) + turn(690, 665, 15) + part(label(600, 694, L.hot, 'middle') + label(690, 694, L.cold, 'middle'));
    case 'stopW': return turn(743, 431.5, 12.5) + turn(771, 431.5, 12.5);
    case 'stopH': return lever('lev-b', 910.5, 52.5, 919.5, 122.5, 90, 'M936 66a52 52 0 0 1 32 30', 'M974 109l-13.5-11.5 16-7.5z') + part(label(896, 92, L.open, 'end') + label(990, 128, L.closed));
    case 'gasH': return lever('lev-g', 574.4, 396.6, 583.4, 466.6, -90, 'M568 410a52 52 0 0 0-32 30', 'M530 453l-2.5-19 16 7.5z') + part(label(604, 436, L.open) + label(506, 472, L.closed, 'end'));
    case 'byp': return turn(801, 152, 18.5) + turn(843.5, 152, 18.5) + part(label(822, 122, L.bypass, 'middle'));
    case 'brk': return '<rect class="hs-ring hs-ring-r" x="230" y="345" width="56" height="139" rx="5"/>';
    // full-screen photos of 1024 × 1024
    case 'm_angle': return turn(640, 638, 150, '#d5311c', 0.115);
    case 'm_main': return `${image('mac/lever', 138, 612, 312, 72, 'opacity=".3" transform="rotate(-90 409 646)"')}<g class="hs-sw" style="transform-origin:409px 646px">${image('mac/lever', 138, 612, 312, 72)}</g><path d="M356 838A198 198 0 0 1 217 697" fill="none" stroke="#fff" stroke-opacity=".9" stroke-width="17" stroke-linecap="round"/><path d="M356 838A198 198 0 0 1 217 697" fill="none" stroke="#d5311c" stroke-width="10.5" stroke-linecap="round"/><path d="M206 660l-13 40 44-13z" fill="#d5311c" stroke="#fff" stroke-width="3.5" stroke-linejoin="round"/>${label(502, 654, L.main)}${label(372, 330, L.regulator, 'end')}${label(250, 600, L.closed, 'middle')}${label(486, 812, L.open)}`;
    default: return '';
  }
}
