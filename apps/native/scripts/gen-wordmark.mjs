// 워드마크 PNG + 온보딩 Lottie 글자 레이어 생성 — 원본 assets/neq-wordmark-final.svg
// (Unbounded Bold 아웃라인 "neq" 자간 −24 + 아이콘 콤마, 2026-12-14 시안 B).
// 실행: node apps/native/scripts/gen-wordmark.mjs (레포 루트에서).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const assets = fileURLToPath(new URL('../assets/', import.meta.url));
const web = fileURLToPath(new URL('../../web/public/', import.meta.url));
const svg = readFileSync(assets + 'neq-wordmark-final.svg', 'utf8');
const [vx, vy, vw, vh] = svg.match(/viewBox="([^"]+)"/)[1].split(/\s+/).map(Number);
const paths = [...svg.matchAll(/<path [^>]*?(?:transform="([^"]+)" )?d="([^"]+)"/g)].map((m) => ({ t: m[1], d: m[2] }));
if (paths.length !== 2) throw new Error(`neq-wordmark-final.svg: <path> 2개(글자·콤마)여야 함, ${paths.length}개`);
const [letters, comma] = paths;

// PNG 높이 306(예전 692×306 과 같은 높이), 폭은 비율대로. 앱은 tintColor, 웹 /en 은 mask 로 색을 입히고
// 웹 <img> 는 이 색 그대로 보이므로 웹 PWA 강조색(앰버)으로 굽는다.
const H = 306;
const W = Math.round((H * vw) / vh); // 905
const box = `viewBox="${vx} ${vy} ${vw} ${vh}"`;
const render = (body) =>
  sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" ${box} width="${W}" height="${H}">${body}</svg>`), { density: 72 })
    .png()
    .toBuffer();
const pathEl = (p, fill) => `<path fill="${fill}"${p.t ? ` transform="${p.t}"` : ''} d="${p.d}"/>`;

const logo = await render(pathEl(letters, '#C4A35A') + pathEl(comma, '#C4A35A'));
writeFileSync(assets + 'neq-logo.png', logo);
writeFileSync(web + 'neq-logo.png', logo);
// 비율을 손으로 적은 두 곳이 PNG 와 맞는지 확인 (원본 viewBox 가 바뀌면 여기서 멈춘다)
for (const f of ['../components/onboarding/data.ts', '../../web/src/app/en/en.module.css']) {
  const src = readFileSync(fileURLToPath(new URL(f, import.meta.url)), 'utf8');
  if (!src.includes(`${W} / ${H}`)) throw new Error(`${f}: 비율을 ${W} / ${H} 로 고칠 것`);
}
console.log(`neq-logo.png ${W}×${H}`);

// ── Lottie: n/e/q 레이어 이미지 교체 + 콤마 착지점 이동. 콤마 레이어 이미지·앞부분(호흡) 키프레임은 그대로. ──
// 글자 하위 경로를 x 로 나눈다(n < 790 < e < 1500 < q, 폰트 단위).
const subs = letters.d.split(/(?=M)/);
const byX = (lo, hi) => subs.filter((s) => { const x = Number(s.match(/^M(-?[\d.]+)/)[1]); return x >= lo && x < hi; }).join('');
const glyph = { ln: byX(0, 790), le: byX(790, 1500), lq: byX(1500, 1e9) };
if (Object.values(glyph).some((d) => !d)) throw new Error('글자 분리 실패 — 790/1500 경계를 원본에 맞게 고칠 것');

// 컴포지션 300×133 은 그대로(스플래시 → 첫 프레임 콤마 크기 연속). 워드마크는 폭 300 에 맞추고 세로 가운데.
const CW = 300, CH = 133, k = CW / vw, oy = (CH - vh * k) / 2;
const comp = (x, y) => [(x - vx) * k, (y - vy) * k + oy];
// 콤마 착지: 콤마 레이어 이미지(220×392, 잉크 y 11~386 = 376px)를 정적 워드마크 콤마와 같은 높이·자리에 앉힌다.
const [tx, ty, cs] = comma.t.match(/-?[\d.]+/g).map(Number); // translate(tx ty) scale(cs), 아이콘 콤마 좌표계
const INK_H = 376, INK_CY = 198.5, ANCHOR_Y = 196; // 레이어 이미지 잉크 높이·세로 가운데, 레이어 anchor
const landScale = (96 * cs * k * 100) / INK_H; // 콤마 패스 높이 96 단위
const [ccx, ccy] = comp(tx + 35.75 * cs, ty + 70 * cs); // 콤마 패스 상자 가운데
const land = [+ccx.toFixed(1), +(ccy - ((INK_CY - ANCHOR_Y) * landScale) / 100).toFixed(1), 0];
const OVERSHOOT = { 48: 22.3335 / 21.27, 50: 21.0573 / 21.27, 60: 1 }; // 예전 AE 착지 오버슈트 비율 그대로

for (const [mode, fill] of [['dark', '#58DCCB'], ['light', '#007B72']]) {
  const file = `${assets}lottie/neq-absorption.${mode}.lottie.json`;
  const lot = JSON.parse(readFileSync(file, 'utf8'));
  for (const a of lot.assets) {
    if (!glyph[a.id]) continue;
    a.w = W; a.h = H;
    a.p = 'data:image/png;base64,' + (await render(pathEl({ d: glyph[a.id] }, fill))).toString('base64');
  }
  for (const l of lot.layers) {
    if (glyph[l.refId]) {
      l.ks.a.k = [W / 2, H / 2, 0];
      l.ks.s.k = [+(100 * CW / W).toFixed(3), +(100 * CW / W).toFixed(3), 100];
    } else if (l.refId === 'comma') {
      // 착지(t≥48) 키프레임만 바꾼다. 앞부분(호흡·흡수 시작)은 스플래시 연속을 위해 그대로.
      for (const kf of l.ks.p.k) if (kf.t >= 48) kf.s = land;
      for (const kf of l.ks.s.k) if (kf.t >= 48) { const v = +(OVERSHOOT[kf.t] * landScale).toFixed(4); kf.s = [v, v, 100]; }
    }
  }
  writeFileSync(file, JSON.stringify(lot));
  console.log(file, 'comma land', land, 'scale', landScale.toFixed(3));
}
