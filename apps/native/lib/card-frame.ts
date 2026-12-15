/**
 * 발견 카드 틀 (2026-12-10 B') — RN 없는 순수 계산이라 vitest 로 검증한다. SwipeCard.cardFrame 이 탭바 높이를 넣어 부른다.
 *
 * 카드 = 포스터와 같은 2:3. 피드 영역(헤더 아래 ~ 화면 끝, 탭바 뒤 포함) 안에서 다음 카드 위 끝이
 * 탭바 위 `peek` 에 오도록 카드를 아래에 붙인다 → 엿보기 높이가 기기와 무관하게 같다.
 * 남는 높이는 카드 위 여백. 공간이 모자라면 위 여백 `minTop` 을 지키고 카드를 줄인다.
 */
export type CardFrame = { left: number; top: number; width: number; height: number };

export const CARD_GAP = 14; // 카드 사이 (2026-12-10 협의체 132 피드백, 7 → 14)
/** 필터 줄이 닫혔을 때 카드 위 끝 — 헤더 바로 아래 */
export const CARD_TOP_COLLAPSED = 7;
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
 * 필터 줄이 닫혔을 때 카드를 위로 늘리는 양 (2026-12-10 협의체 132). 아래 끝·다음 카드 위치는 그대로,
 * 위 끝만 헤더 아래(CARD_TOP_COLLAPSED)까지 → 포스터는 cover 로 좌우가 조금 잘린다. 넘김 간격도 같은 양만큼 늘어난다.
 */
export function collapsedStretch(f: CardFrame): number {
  return Math.max(0, f.top - CARD_TOP_COLLAPSED);
}

/** 늘어난 카드에서 2:3 포스터(cover)의 좌우 잘림 비율 (0~1, 양쪽 합). */
export function posterCropRatio(width: number, height: number): number {
  const posterW = (height * 2) / 3;
  return posterW > width ? 1 - width / posterW : 0;
}

/** 화면 바탕 블러용 작은 포스터 (TMDB w92). TMDB 경로가 아니면 그대로. */
export function blurPosterUrl(url: string): string {
  return url.replace(/(image\.tmdb\.org\/t\/p\/)(w\d+|original)\//, '$1w92/');
}

/**
 * 조작 힌트(GestureHint) 자리. 기본은 피드 영역의 44%, 작은 화면·긴 제목이라 제목 블록과 닿으면
 * 제목 블록 바로 위로 올린다. `infoTop` = 피드 영역 기준 제목 블록 위 끝(모르면 null).
 */
const HINT_GAP = 12;
const HINT_MAX_H = 60; // 두 줄(좁은 화면의 긴 문구)까지
export function hintPlacement(areaH: number, infoTop: number | null): { top: number } | { bottom: number } {
  const top = Math.round(areaH * 0.44);
  if (infoTop === null || top + HINT_MAX_H + HINT_GAP <= infoTop) return { top };
  // 제목 블록이 카드를 다 덮는 초대형 글자에서도 힌트(닫기 버튼)가 화면 위로 나가지 않게
  const limit = Math.max(infoTop - HINT_GAP, HINT_MAX_H + 8);
  return { bottom: Math.round(areaH - limit) };
}
