/**
 * Seeded Mix 2차 (2026-07-08) — Mix 탭 → Discover 믹스 시작 브리지.
 *
 * expo-router 탭 params 는 string 만 지원 — 풀 Recommendation seed 를 넘기기 위해
 * module-level mailbox 사용 (prefetch 캐시와 동일 패턴). Mix 탭이 set 후
 * router.push('/') → Discover 의 useFocusEffect 가 consume 해 믹스 시작.
 *
 * 3차 — theme 동반 전달 (장르 큐 하이브리드 후보 조회 키) + detail_sheet source 신설.
 */
import type { Recommendation, RelatedWork } from './types';
import type { MixThemeKind } from './mix-themes';

export type MixStartSource =
  | 'native_card_menu'
  | 'native_mix_tab'
  | 'native_detail_sheet'
  // 2026-12-21 — 카드 왼쪽 스와이프로 드러난 '이 작품으로 큐 시작' 버튼
  | 'native_card_swipe';

/** 테마 큐 정보 — 큐 바 라벨(title) + 장르 큐 하이브리드 조회 키(genreId). */
export interface MixThemeInfo {
  kind: MixThemeKind;
  title: string;
  genreId?: number;
  /** 시작 테마 — 큐 후보 목록 (있으면 related 조회 대신 이 목록 사용). */
  items?: RelatedWork[];
}

interface PendingMixSeed {
  seed: Recommendation;
  source: MixStartSource;
  theme?: MixThemeInfo;
}

let pending: PendingMixSeed | null = null;

export function setPendingMixSeed(
  seed: Recommendation,
  source: MixStartSource,
  theme?: MixThemeInfo,
): void {
  pending = { seed, source, theme };
}

/** 1회 소비 — 재focus 시 중복 믹스 시작 방지. */
export function consumePendingMixSeed(): PendingMixSeed | null {
  const p = pending;
  pending = null;
  return p;
}
