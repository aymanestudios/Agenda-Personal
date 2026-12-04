// Genera los iconos PNG de la PWA a partir del isotipo SVG.
// Uso: node scripts/generate-icons.mjs  (requiere `npm i -D sharp` si quieres regenerarlos)
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';

const mark = (rx, pad) => `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#9B8FF0"/><stop offset="55%" stop-color="#6553C7"/><stop offset="100%" stop-color="#52C5AB"/>
  </linearGradient></defs>
  <rect width="48" height="48" rx="${rx}" fill="url(#g)"/>
  <g transform="translate(24 24) scale(${pad}) translate(-24 -24)">
    <path d="M24 11a13 13 0 1 1-12.4 9" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/>
    <circle cx="24" cy="24" r="4.2" fill="#F6D779"/>
  </g>
</svg>`;

mkdirSync('public/icons', { recursive: true });
const jobs = [
  ['public/icons/icon-192.png', 192, mark(11, 1)],
  ['public/icons/icon-512.png', 512, mark(11, 1)],
  // Maskable: sin esquinas redondeadas y con zona segura (el sistema recorta).
  ['public/icons/icon-maskable-512.png', 512, mark(0, 0.78)],
  ['public/icons/apple-touch-icon.png', 180, mark(0, 0.9)],
];
for (const [file, size, svg] of jobs) {
  await sharp(Buffer.from(svg)).resize(size, size).png().toFile(file);
  console.log('✓', file);
}
