// 앱 아이콘 PNG 생성 — 원본 assets/brand/icon.svg (바탕 #071B20 + 콤마 #58DCCB).
// 실행: node apps/native/scripts/gen-icons.mjs (레포 루트에서). iOS 26+ 홈 화면은 assets/neq.icon 이 그린다.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const assets = fileURLToPath(new URL('../assets/', import.meta.url));
const web = fileURLToPath(new URL('../../web/public/', import.meta.url));
const full = readFileSync(assets + 'brand/icon.svg');
// Android 적응형 전경: 바탕 없이, 안전 영역(지름 66%) 안으로 콤마를 줄인다.
const fg = Buffer.from(
  full
    .toString()
    .replace(/<!--[\s\S]*?-->/, '')
    .replace(/<rect[^>]*\/>/, '')
    .replace(/(<svg[^>]*>)/, '$1<g transform="translate(512 512) scale(0.8) translate(-512 -512)">')
    .replace('</svg>', '</g></svg>'),
);

const out = [
  [full, 1024, assets + 'icon.png'],
  [fg, 1024, assets + 'adaptive-icon.png'],
  [full, 48, assets + 'favicon.png'],
  [full, 32, web + 'favicon.png'],
  [full, 180, web + 'apple-touch-icon.png'],
  [full, 192, web + 'icon-192.png'],
  [full, 512, web + 'icon-512.png'],
];
for (const [svg, size, file] of out) {
  await sharp(svg, { density: 72 * (size / 1024) * 4 }).resize(size, size).png().toFile(file);
  console.log(size, file);
}
