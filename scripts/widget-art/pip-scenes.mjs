// Draws Pip's home-screen widget scenes as PNGs in assets/widget/.
// Widgets can only show still images, so each scene is Pip from src/components/pip/pip.tsx
// (same shapes and colours, no motion) plus a prop. Run: bun scripts/widget-art/pip-scenes.mjs
import { Resvg } from '@resvg/resvg-js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const INK = '#171A2F';
const IRIS = '#5257E8';
const BEAK = '#FFC23D';
const CHEEK = '#FF9FB2';
const EFFECT = '#3F43C9';
const CORAL = '#FF7A59';
const MINT = '#3CC9A7';
const SKY = '#8FD3FF';
const PAPER = '#FFFDF6';

const BEAK_SMILE = 'M52 55q8-5 16 0q-8 10-16 0z';
const BEAK_SMILE_LOW = 'M52 57q8-5 16 0q-8 10-16 0z';
const BEAK_OPEN = 'M51 54q9-6 18 0q-9 14-18 0z';
const BODY = 'M60 6c25 0 42 22 42 54s-17 56-42 56-42-24-42-56S35 6 60 6z';
const SCARF = 'M27 68q33 12 66 0l2 9q-35 13-70 0z';
const SCARF_LOW = 'M27 70q33 12 66 0l2 9q-35 13-70 0z';
const FLIP_L_UP = 'M30 70C20 62 10 48 4 30C2 24 7 22 11 26C18 34 24 44 30 52Z';
const FLIP_R_UP = 'M90 70C100 62 110 48 116 30C118 24 113 22 109 26C102 34 96 44 90 52Z';
const TAIL = 'M76 77l8 17-9 3-5-18z';

/**
 * Pip in his own 120×124 box, as in pip.tsx with crop "full".
 * eyes: open | closed | shades. look: where the pupils sit. arms: down | wave | hello | yay.
 */
function pip({ eyes = 'open', look = 'ahead', arms = 'down', beak = 'smile', scarf = IRIS } = {}) {
  const upL = arms === 'yay';
  const upR = arms === 'hello' || arms === 'yay';
  const shades = eyes === 'shades';
  const pupils = { ahead: [48, 72, 47], up: [49, 73, 42], down: [47, 71, 51], side: [51, 75, 46] }[look];
  const whites = `<circle cx="46" cy="47" r="16" fill="#fff"/><circle cx="74" cy="47" r="16" fill="#fff"/>`;
  const drop = shades ? 2 : 0;
  const beakPath = beak === 'open' ? BEAK_OPEN : shades ? BEAK_SMILE_LOW : BEAK_SMILE;
  return [
    `<ellipse cx="45" cy="117" rx="12" ry="5" fill="${BEAK}"/>`,
    `<ellipse cx="75" cy="117" rx="12" ry="5" fill="${BEAK}"/>`,
    upL ? '' : `<ellipse cx="20" cy="76" rx="8" ry="19" fill="${INK}" transform="rotate(14 20 76)"/>`,
    upR
      ? ''
      : arms === 'wave'
        ? `<ellipse cx="106" cy="50" rx="8" ry="19" fill="${INK}" transform="rotate(40 106 50)"/>`
        : `<ellipse cx="100" cy="76" rx="8" ry="19" fill="${INK}" transform="rotate(-14 100 76)"/>`,
    upL ? `<path d="${FLIP_L_UP}" fill="${INK}"/>` : '',
    upR ? `<path d="${FLIP_R_UP}" fill="${INK}"/>` : '',
    `<path d="${BODY}" fill="${INK}"/>`,
    `<ellipse cx="60" cy="80" rx="27" ry="32" fill="#fff"/>`,
    whites,
    eyes === 'closed'
      ? `<path d="M41 48q5 4 10 0M69 48q5 4 10 0" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`
      : shades
        ? `<rect x="34" y="40" width="23" height="14" rx="6" fill="${INK}"/><rect x="63" y="40" width="23" height="14" rx="6" fill="${INK}"/><path d="M57 45h6" stroke="${INK}" stroke-width="3"/>`
        : `<circle cx="${pupils[0]}" cy="${pupils[2]}" r="4.5" fill="${INK}"/><circle cx="${pupils[1]}" cy="${pupils[2]}" r="4.5" fill="${INK}"/>` +
          `<circle cx="${pupils[0] + 1.6}" cy="${pupils[2] - 1.6}" r="1.5" fill="#fff"/><circle cx="${pupils[1] + 1.6}" cy="${pupils[2] - 1.6}" r="1.5" fill="#fff"/>`,
    `<circle cx="37" cy="${57 + drop}" r="4.5" fill="${CHEEK}"/><circle cx="83" cy="${57 + drop}" r="4.5" fill="${CHEEK}"/>`,
    `<path d="${beakPath}" fill="${BEAK}"/>`,
    `<path d="${shades ? SCARF_LOW : SCARF}" fill="${scarf}"/>`,
    `<path d="${TAIL}" fill="${scarf}"/>`,
  ].join('');
}

const at = (x, y, s = 1, extra = '') => `transform="translate(${x} ${y}) scale(${s})${extra ? ` ${extra}` : ''}"`;
/** Pip centred on the 160×140 canvas, or placed with x/y/s. */
const place = (opts, x = 20, y = 10, s = 1) => `<g ${at(x, y, s)}>${pip(opts)}</g>`;

const star = (x, y, r, fill = BEAK) => {
  const pts = Array.from({ length: 10 }, (_, i) => {
    const a = (Math.PI / 5) * i - Math.PI / 2;
    const rr = i % 2 ? r * 0.45 : r;
    return `${(x + rr * Math.cos(a)).toFixed(1)},${(y + rr * Math.sin(a)).toFixed(1)}`;
  });
  return `<polygon points="${pts.join(' ')}" fill="${fill}"/>`;
};
const heart = (x, y, s, fill = CORAL) =>
  `<path ${at(x, y, s)} d="M0 4C0 -1 6 -2 7 2C8 -2 14 -1 14 4C14 9 7 13 7 13C7 13 0 9 0 4Z" fill="${fill}"/>`;
const z = (x, y, size) => `<text x="${x}" y="${y}" font-family="sans-serif" font-weight="800" font-size="${size}" fill="${EFFECT}">z</text>`;
const suitcase = (x, y, s = 1) =>
  `<g ${at(x, y, s)}>
    <rect x="10" y="0" width="16" height="9" rx="4" fill="none" stroke="${INK}" stroke-width="3"/>
    <rect x="0" y="7" width="36" height="32" rx="6" fill="${CORAL}"/>
    <path d="M10 7v32M26 7v32" stroke="#E0603F" stroke-width="3"/>
    <circle cx="18" cy="20" r="5" fill="${BEAK}"/>
    <rect x="3" y="27" width="10" height="7" rx="2" fill="${SKY}"/>
  </g>`;

const SCENES = {
  // Morning
  stretch: `${place({ eyes: 'closed', arms: 'yay', beak: 'open' })}
    <g stroke="${BEAK}" stroke-width="3" stroke-linecap="round"><path d="M14 22l-8-4M18 12l-4-8M8 34H0"/></g>
    <circle cx="20" cy="22" r="6" fill="${BEAK}"/>`,
  coffee: `${place({ eyes: 'closed' })}
    <g ${at(96, 74)}>
      <path d="M8 -4q4 -5 0 -10M16 -4q4 -5 0 -10" fill="none" stroke="#B9BCD6" stroke-width="2.5" stroke-linecap="round"/>
      <rect x="0" y="0" width="22" height="22" rx="5" fill="${CORAL}"/>
      <path d="M22 6h4a5 5 0 0 1 0 10h-4" fill="none" stroke="${CORAL}" stroke-width="4"/>
      <rect x="3" y="3" width="16" height="4" rx="2" fill="#7A4A2E"/>
    </g>`,
  // Day
  map: `${place({ look: 'down' })}
    <g ${at(30, 80)}>
      <path d="M0 4l20-4 20 4 20-4v28l-20 4-20-4-20 4z" fill="${PAPER}" stroke="#D9D3BF" stroke-width="1.5"/>
      <path d="M20 0v28M40 4v28" stroke="#D9D3BF" stroke-width="1.5"/>
      <path d="M6 22q10-14 22-6t24-10" fill="none" stroke="${CORAL}" stroke-width="2" stroke-dasharray="3 3"/>
      <path d="M48 4l6 6M54 4l-6 6" stroke="${CORAL}" stroke-width="2.5" stroke-linecap="round"/>
    </g>`,
  suitcase: `${place({ arms: 'hello', beak: 'open' }, 2, 12, 0.94)}${suitcase(114, 88, 1.15)}`,
  snowman: `${place({ look: 'side' }, 0, 12, 0.92)}
    <g ${at(116, 60)}>
      <circle cx="18" cy="58" r="16" fill="#fff" stroke="#DDE3F2" stroke-width="2"/>
      <circle cx="18" cy="32" r="12" fill="#fff" stroke="#DDE3F2" stroke-width="2"/>
      <circle cx="14" cy="29" r="1.8" fill="${INK}"/><circle cx="22" cy="29" r="1.8" fill="${INK}"/>
      <path d="M18 33l9 2-9 2z" fill="${CORAL}"/>
      <path d="M7 41q11 5 22 0l1 4q-12 5-24 0z" fill="${IRIS}"/>
      <path d="M8 22h20M12 22V12h12v10" fill="${INK}" stroke="${INK}" stroke-width="3"/>
    </g>`,
  slide: `<ellipse cx="86" cy="128" rx="66" ry="7" fill="${SKY}" opacity="0.55"/>
    <g stroke="${SKY}" stroke-width="3" stroke-linecap="round"><path d="M4 92h20M0 106h28M8 120h18"/></g>
    <g transform="translate(144 26) rotate(90) scale(0.82)">${pip({ arms: 'yay', beak: 'open' })}</g>`,
  camera: `${place({})}
    <g ${at(38, 76)}>
      <rect x="0" y="6" width="44" height="30" rx="6" fill="${INK}"/>
      <rect x="8" y="0" width="14" height="9" rx="3" fill="${INK}"/>
      <circle cx="22" cy="21" r="10" fill="#3A3F66"/><circle cx="22" cy="21" r="6" fill="${SKY}"/>
      <circle cx="25" cy="18" r="2" fill="#fff"/>
      <rect x="34" y="10" width="6" height="4" rx="1" fill="${BEAK}"/>
    </g>
    ${star(130, 30, 9)}${star(142, 52, 5)}`,
  reading: `${place({ look: 'down' })}
    <g ${at(32, 84)}>
      <path d="M28 4Q14 -2 0 2v28q14 -4 28 2z" fill="${MINT}"/>
      <path d="M28 4Q42 -2 56 2v28q-14 -4 -28 2z" fill="#2FB394"/>
      <path d="M6 10h16M6 16h16M6 22h12M34 10h16M34 16h16M34 22h12" stroke="#fff" stroke-width="1.8" stroke-linecap="round" opacity="0.8"/>
    </g>`,
  // Evening and night
  sunset: `<circle cx="80" cy="96" r="58" fill="${CORAL}" opacity="0.35"/>
    <circle cx="80" cy="96" r="40" fill="${BEAK}" opacity="0.55"/>
    ${place({ eyes: 'shades' })}`,
  stars: `${place({ look: 'up' })}
    <path d="M140 18a14 14 0 1 0 10 24a11 11 0 1 1 -10 -24z" fill="${BEAK}"/>
    ${star(14, 20, 7)}${star(30, 6, 4)}${star(128, 62, 4)}${star(6, 50, 4)}`,
  sleep: `${place({ eyes: 'closed' })}
    <g ${at(20, 10)}>
      <path d="M26 22Q40 -6 76 4Q92 10 98 34Q70 14 26 22z" fill="${IRIS}"/>
      <circle cx="100" cy="36" r="7" fill="#fff"/>
    </g>
    ${z(124, 34, 20)}${z(140, 16, 14)}`,
  // Asking for something
  wave: `${place({ arms: 'hello', beak: 'open' })}
    <g ${at(4, 10)}>
      <rect x="0" y="0" width="30" height="30" rx="15" fill="${BEAK}"/>
      <path d="M15 7v10" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>
      <circle cx="15" cy="23" r="2.5" fill="${INK}"/>
    </g>`,
  // Counting down
  calendar: `${place({ beak: 'open' })}
    <g ${at(34, 72)}>
      <rect x="0" y="0" width="52" height="46" rx="7" fill="${PAPER}" stroke="#E2DCC8" stroke-width="1.5"/>
      <path d="M0 7a7 7 0 0 1 7 -7h38a7 7 0 0 1 7 7v7H0z" fill="${CORAL}"/>
      <circle cx="14" cy="4" r="2" fill="#fff"/><circle cx="38" cy="4" r="2" fill="#fff"/>
      <g fill="#D9D3BF">
        <rect x="6" y="20" width="8" height="7" rx="2"/><rect x="17" y="20" width="8" height="7" rx="2"/><rect x="28" y="20" width="8" height="7" rx="2"/>
        <rect x="6" y="31" width="8" height="7" rx="2"/><rect x="17" y="31" width="8" height="7" rx="2"/>
      </g>
      <rect x="28" y="31" width="8" height="7" rx="2" fill="${IRIS}"/>
      <path d="M40 18l4 4 6-8" fill="none" stroke="${MINT}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    </g>`,
  packing: `${place({ look: 'side' }, 0, 12, 0.92)}
    <path d="M118 92q6 -14 16 -10l2 8q-8 -2 -12 6z" fill="${MINT}"/>${suitcase(110, 84, 1.25)}`,
  tomorrow: `${place({ arms: 'yay', beak: 'open' }, 2, 10, 0.94)}${suitcase(118, 90, 1.05)}
    <rect x="8" y="6" width="7" height="12" rx="2" fill="${IRIS}" transform="rotate(20 11 12)"/>
    <rect x="142" y="10" width="7" height="12" rx="2" fill="${CHEEK}" transform="rotate(-25 145 16)"/>
    <rect x="128" y="40" width="7" height="12" rx="2" fill="${MINT}" transform="rotate(40 131 46)"/>`,
  beach: `<g ${at(116, 30)}>
      <path d="M14 100Q20 60 12 28" fill="none" stroke="#B8875A" stroke-width="6" stroke-linecap="round"/>
      <path d="M12 28q-20 -10 -30 6q18 -6 30 -6zM12 28q20 -12 32 4q-18 -6 -32 -4zM12 28q-4 -22 14 -26q-12 10 -14 26z" fill="${MINT}"/>
    </g>
    ${place({ eyes: 'shades', arms: 'wave' }, 4, 10)}
    <g ${at(10, 84)}>
      <path d="M0 0h20l-4 26h-12z" fill="${SKY}" opacity="0.9"/>
      <path d="M2 6h16l-1 6h-14z" fill="${CORAL}"/>
      <path d="M12 0l8 -14" stroke="${INK}" stroke-width="2.5" stroke-linecap="round"/>
    </g>`,
  // Reactions
  happy: `${place({ eyes: 'closed', arms: 'yay', beak: 'open' })}
    ${heart(4, 20, 1.4)}${heart(132, 10, 1.2, CHEEK)}${heart(140, 50, 0.9)}`,
  hello: `${place({ arms: 'wave', beak: 'open' })}`,
};

const W = 160;
const H = 140;
const SCALE = 2.25; // 360×315 px: sharp at widget sizes, small enough for Android's bitmap budget.

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '..', '..', 'assets', 'widget');
mkdirSync(out, { recursive: true });

for (const [id, body] of Object.entries(SCENES)) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${body}</svg>`;
  const png = new Resvg(svg, { fitTo: { mode: 'zoom', value: SCALE }, font: { loadSystemFonts: true } }).render().asPng();
  writeFileSync(join(out, `pip-${id}.png`), png);
}
console.log(`Wrote ${Object.keys(SCENES).length} scenes to assets/widget/`);
