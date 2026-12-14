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
const [letters, comma] = [...svg.matchAll(/<path [^>]*?(?:transform="([^"]+)" )?d="([^"]+)"/g)].map((m) => ({ t: m[1], d: m[2] }));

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
console.log(`neq-logo.png ${W}×${H} — WORDMARK_ASPECT_RATIO = ${W} / ${H}`);

// ── Lottie: n/e/q 레이어 이미지 교체 + 콤마 착지점 이동. 콤마 레이어 이미지·앞부분(호흡) 키프레임은 그대로. ──
// 글자 하위 경로를 x 로 나눈다(n < 790 < e < 1500 < q, 폰트 단위).
const subs = letters.d.split(/(?=M)/);
const byX = (lo, hi) => subs.filter((s) => { const x = Number(s.match(/^M(-?[\d.]+)/)[1]); return x >= lo && x < hi; }).join('');
const glyph = { ln: byX(0, 790), le: byX(790, 1500), lq: byX(1500, 1e9) };

// 컴포지션 300×133 은 그대로(스플래시 → 첫 프레임 콤마 크기 연속). 워드마크는 폭 300 에 맞추고 세로 가운데.
const CW = 300, CH = 133, k = CW / vw, oy = (CH - vh * k) / 2;
const comp = (x, y) => [(x - vx) * k, (y - vy) * k + oy];
// 콤마 변환(translate tx ty scale s) — 아이콘 콤마 좌표계 단위 → 컴포지션 px
const [tx, ty, cs] = comma.t.match(/-?[\d.]+/g).map(Number);
// 예전 착지: 콤마 단위 1 = 0.7318px, 상자 가운데(35.75,70) 대비 레이어 위치 (−2.77, +6.89), 최종 배율 21.27.
const OLD_LAND = { 48: 22.3335, 50: 21.0573, 60: 21.27 };
const OLD_UNIT = 0.844 * (300 / 346), r = (cs * k) / OLD_UNIT;
const [ccx, ccy] = comp(tx + 35.75 * cs, ty + 70 * cs);
const land = [+(ccx - 2.77 * r - 1).toFixed(1), +(ccy + 6.89 * r).toFixed(1), 0]; // −1: 꼬리가 오른쪽 경계에 잘리지 않게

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
      // 착지(t≥48) 키프레임만: 위치 = 새 콤마 자리, 배율 = 예전 착지 배율 × r (오버슈트 비율 유지)
      for (const kf of l.ks.p.k) if (kf.t >= 48) kf.s = land;
      for (const kf of l.ks.s.k) if (kf.t >= 48) { const v = +(OLD_LAND[kf.t] * r).toFixed(4); kf.s = [v, v, 100]; }
    }
  }
  writeFileSync(file, JSON.stringify(lot));
  console.log(file, 'comma land', land, 'scale×', r.toFixed(4));
}
