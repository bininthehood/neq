/**
 * 발견 카드 틀 (2026-12-10 B') — RN 없는 순수 계산이라 vitest 로 검증한다. SwipeCard.cardFrame 이 탭바 높이를 넣어 부른다.
 *
 * 카드 = 포스터와 같은 2:3. 피드 영역(헤더 아래 ~ 화면 끝, 탭바 뒤 포함) 안에서 다음 카드 위 끝이
 * 탭바 위 `peek` 에 오도록 카드를 아래에 붙인다 → 엿보기 높이가 기기와 무관하게 같다.
 * 남는 높이는 카드 위 여백. 공간이 모자라면 위 여백 `minTop` 을 지키고 카드를 줄인다.
 */
export type CardFrame = { left: number; top: number; width: number; height: number };

export const CARD_GAP = 7;
export const PEEK_ABOVE_TAB = 20;
const CARD_MIN_TOP = 8;

export function computeCardFrame(w: number, h: number, tabSpace: number): CardFrame {
  const bottom = h - tabSpace - PEEK_ABOVE_TAB - CARD_GAP; // 카드 아래 끝
  // 첫 레이아웃 등 높이가 거의 없을 때 음수 크기가 Yoga·넘김 간격으로 새지 않게 0 하한
  const height = Math.max(0, Math.round(Math.min((w - 12) * 1.5, bottom - CARD_MIN_TOP)));
  const width = Math.round((height * 2) / 3);
  return { left: Math.round((w - width) / 2), top: Math.max(0, Math.round(bottom - height)), width, height };
}

/**
 * 필터 줄이 닫혔을 때 카드를 올리는 양 (2026-12-10 협의체 132). 카드는 헤더 바로 아래(CARD_GAP)로 올라가고
 * 크기·넘김 간격은 그대로라 그만큼 다음 카드 엿보기가 커진다 (15 Plus 약 96pt·17 Pro 약 77pt).
 */
export function collapsedLift(f: CardFrame): number {
  return Math.max(0, f.top - CARD_GAP);
}

/** 화면 바탕 블러용 작은 포스터 (TMDB w92). TMDB 경로가 아니면 그대로. */
export function blurPosterUrl(url: string): string {
  return url.replace(/(image\.tmdb\.org\/t\/p\/)(w\d+|original)\//, '$1w92/');
}
