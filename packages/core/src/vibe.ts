/**
 * 작품 '결' 6축 (2026-12-22 제임스 결정, 항목 258 취향 풀). 미러 tmdb_vibe 저장값, /api/tmdb/vibe 로 읽는다.
 * 값 v: -2..+2 (음수 = low 쪽, 양수 = high 쪽), 확신도 c: 1..3. 배열 순서 = VIBE_AXES 순서.
 * 정의·지시문: docs/vibe-tagging.md
 */
export const VIBE_AXES = [
  { key: 'pace', label: '속도', low: '느긋하게 쌓이는', high: '몰아치는' },
  { key: 'temp', label: '온도', low: '따뜻한', high: '서늘한' },
  { key: 'weight', label: '무게', low: '가벼운', high: '묵직한' },
  { key: 'focus', label: '중심', low: '이야기가 끌고 가는', high: '분위기가 끌고 가는' },
  { key: 'ending', label: '결말', low: '깔끔하게 닫히는', high: '여운이 남는' },
  { key: 'realism', label: '현실감', low: '일상에 가까운', high: '장르적으로 과장된' },
] as const;

export type VibeAxisKey = (typeof VIBE_AXES)[number]['key'];

export interface Vibe {
  v: number[];
  c: number[];
}
