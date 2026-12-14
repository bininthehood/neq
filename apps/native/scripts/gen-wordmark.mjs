// 워드마크 파생 자산 생성 — 원본 assets/neq-wordmark-final.svg (시안 A 재드로잉, 2026-12-14).
// 원본 = 글자 path 1개(evenodd, 하위 경로 n·e+q 바깥·e 눈·q 속·e 아래 속) + 아이콘 콤마 path 1개(transform).
// 만드는 것: -light.svg, components/wordmarkPaths.ts(네이티브 <Wordmark>), 웹 neq-logo.png,
// 온보딩 Lottie n/e/q 레이어 이미지 + 콤마 착지 키프레임.
// 실행: node apps/native/scripts/gen-wordmark.mjs (레포 루트, sharp 필요).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const DARK = '#58DCCB', LIGHT = '#007B72', AMBER = '#C4A35A';
const svg = readFileSync(at('../assets/neq-wordmark-final.svg'), 'utf8');
const [vx, vy, vw, vh] = svg.match(/viewBox="([^"]+)"/)[1].split(/\s+/).map(Number);
const paths = [...svg.matchAll(/<path [^>]*?(?:transform="([^"]+)" )?d="([^"]+)"/g)].map((m) => ({ t: m[1], d: m[2] }));
if (paths.length !== 2 || paths[0].t || !paths[1].t) throw new Error(`글자 path(transform 없음) + 콤마 path(transform) 2개여야 함, ${paths.length}개`);
const [letters, comma] = paths;

// 1) 라이트 SVG — 색만 다르다
if (svg.split(DARK).length - 1 !== 2) throw new Error(`원본 SVG 에 fill ${DARK} 가 2번(글자·콤마) 있어야 함`);
writeFileSync(at('../assets/neq-wordmark-final-light.svg'), svg.replaceAll(DARK, LIGHT));

// 2) 네이티브 <Wordmark> 경로 데이터
writeFileSync(at('../components/wordmarkPaths.ts'), `// 생성 파일 — scripts/gen-wordmark.mjs 가 assets/neq-wordmark-final.svg 에서 만든다. 손으로 고치지 말 것.
export const WORDMARK_VIEWBOX = '${vx} ${vy} ${vw} ${vh}';
export const WORDMARK_LETTERS = '${letters.d}';
export const WORDMARK_COMMA = '${comma.d}';
export const WORDMARK_COMMA_TRANSFORM = '${comma.t}';
`);

// 3) PNG 692×306 (원본 상자 그대로 2배). 웹 <img> 는 PNG 색이 그대로 보여 웹 PWA 강조색(앰버)으로 굽는다.
//    앱은 PNG 를 쓰지 않는다(<Wordmark> 벡터). 웹 /en 은 mask 라 색 무관.
const W = vw * 2, H = vh * 2;
const render = (body) =>
  sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${vw} ${vh}" width="${W}" height="${H}">${body}</svg>`)).png().toBuffer();
const el = (p, fill, extra = '') => `<path fill="${fill}" fill-rule="evenodd"${p.t ? ` transform="${p.t}"` : ''}${extra} d="${p.d}"/>`;
const logo = await render(el(letters, AMBER) + el(comma, AMBER));
writeFileSync(at('../../web/public/neq-logo.png'), logo);
for (const [f, needle] of [['../components/onboarding/data.ts', `${vw} / ${vh}`], ['../../web/src/app/en/en.module.css', `${W} / ${H}`]]) {
  if (!readFileSync(at(f), 'utf8').includes(needle)) throw new Error(`${f}: 비율을 ${needle} 로 고칠 것`);
}
console.log(`neq-logo.png ${W}×${H}`);

// 4) Lottie — n/e/q 레이어(692×306, 원본 상자 좌표 그대로)를 새 글자로. e·q 는 이어진 한 덩어리라
//    x=198 세로선에서 자르되 e 쪽을 1 단위 더 남겨 겹친다 — 축소 리샘플 때 맞닿은 경계에 실선이 비치지 않게.
const subs = letters.d.split(/(?=M)/);
const startX = (s) => Number(s.match(/^M(-?[\d.]+)/)[1]);
if (subs.length !== 5) throw new Error(`글자 하위 경로 5개여야 함, ${subs.length}개`);
const nD = subs.filter((s) => startX(s) < 100).join('');
const eqD = subs.filter((s) => startX(s) >= 100).join('');
const CUT = 198;
const clip = (x, w) => `<clipPath id="c"><rect x="${x}" y="${vy}" width="${w}" height="${vh}"/></clipPath>`;
const glyph = {
  ln: (f) => el({ d: nD }, f),
  le: (f) => clip(vx, CUT + 1 - vx) + el({ d: eqD }, f, ' clip-path="url(#c)"'),
  lq: (f) => clip(CUT, vx + vw - CUT) + el({ d: eqD }, f, ' clip-path="url(#c)"'),
};

// 콤마 정적 잉크 상자(원본 좌표) — 큐빅 표본으로
const nums = comma.d.match(/-?[\d.]+/g).map(Number);
const pts = []; for (let i = 0; i < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]);
const xs = [], ys = [];
for (let i = 0; i + 3 < pts.length; i += 3) {
  const [p0, p1, p2, p3] = pts.slice(i, i + 4);
  for (let k = 0; k <= 50; k++) { const t = k / 50, u = 1 - t, b = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
    xs.push(b[0] * p0[0] + b[1] * p1[0] + b[2] * p2[0] + b[3] * p3[0]); ys.push(b[0] * p0[1] + b[1] * p1[1] + b[2] * p2[1] + b[3] * p3[1]); }
}
const [tx, ty, cs] = comma.t.match(/-?[\d.]+/g).map(Number); // translate(tx ty) scale(cs)
const inkBox = [tx + Math.min(...xs) * cs, ty + Math.min(...ys) * cs, tx + Math.max(...xs) * cs, ty + Math.max(...ys) * cs];
const OVERSHOOT = { 48: 22.3335 / 21.27, 50: 21.0573 / 21.27, 60: 1 }; // 예전 AE 착지 오버슈트 비율 그대로

for (const [mode, fill] of [['dark', DARK], ['light', LIGHT]]) {
  const file = at(`../assets/lottie/neq-absorption.${mode}.lottie.json`);
  const lot = JSON.parse(readFileSync(file, 'utf8'));
  for (const a of lot.assets) {
    if (!glyph[a.id]) continue;
    if (a.w !== W || a.h !== H) throw new Error(`Lottie ${a.id} ${a.w}×${a.h} — ${W}×${H} 가정`);
    a.p = 'data:image/png;base64,' + (await render(glyph[a.id](fill))).toString('base64');
  }
  // 원본 좌표 → 컴포지션 좌표 (글자 레이어 착지 변환: p + (2u − a)·s)
  const ln = lot.layers.find((l) => l.refId === 'ln');
  const lp = ln.ks.p.k.at(-1).s, la = ln.ks.a.k, ls = ln.ks.s.k[0] / 100;
  const comp = (x, y) => [lp[0] + (x * 2 - la[0]) * ls, lp[1] + (y * 2 - la[1]) * ls];
  const [cx0, cy0] = comp(inkBox[0], inkBox[1]), [cx1, cy1] = comp(inkBox[2], inkBox[3]);
  // 콤마 레이어 이미지의 잉크 상자 → 착지 배율·위치를 정적 워드마크 콤마와 같게
  const cl = lot.layers.find((l) => l.refId === 'comma');
  const ca = lot.assets.find((a) => a.id === 'comma');
  const { info } = await sharp(Buffer.from(ca.p.split(',')[1], 'base64')).trim({ threshold: 1 }).toBuffer({ resolveWithObject: true });
  const ink = { x: -info.trimOffsetLeft, y: -info.trimOffsetTop, w: info.width, h: info.height };
  const s = ((cy1 - cy0) / ink.h) * 100;
  const anc = cl.ks.a.k;
  const land = [+((cx0 + cx1) / 2 - (ink.x + ink.w / 2 - anc[0]) * s / 100).toFixed(2), +((cy0 + cy1) / 2 - (ink.y + ink.h / 2 - anc[1]) * s / 100).toFixed(2), 0];
  for (const kf of cl.ks.p.k) if (kf.t >= 48) kf.s = land;
  for (const kf of cl.ks.s.k) if (kf.t >= 48) { if (!OVERSHOOT[kf.t]) throw new Error(`콤마 scale 키프레임 t=${kf.t} — OVERSHOOT 에 없음`); const v = +(OVERSHOOT[kf.t] * s).toFixed(4); kf.s = [v, v, 100]; }
  writeFileSync(file, JSON.stringify(lot));
  console.log(`${mode}: comma land ${land} scale ${s.toFixed(3)}`);
}
