/**
 * Neko 네이티브 이벤트 트래킹 헬퍼.
 *
 * 웹의 `apps/web/src/lib/analytics.ts` 와 시그니처를 1:1로 맞춘다.
 * - 개발 환경: console.log
 * - 프로덕션: PostHog로 전송 (키가 있을 때만)
 *
 * 사용 패턴:
 *   import { track } from '@/lib/analytics';
 *   track('recommendation_loaded', { duration_ms: 1234 });
 *
 * PostHog 인스턴스는 `<PostHogProvider>` 가 _layout.tsx 에서 mount될 때
 * `attachPostHogInstance()` 로 모듈 레벨에 주입된다. 주입 전 호출은 자동으로 in-memory queue 에
 * 적재되며 attach 시점에 flush 된다 (ahead-of-init capture 안전망).
 *
 * 시그니처/타입은 web과 호환되어야 한다. 새 이벤트 추가 시 양쪽 동기화 필수.
 */

import type { PostHog } from 'posthog-react-native';
import {
  sanitize,
  parseServerTiming,
  timingsToProps,
  usageToProps,
  metaToProps,
  type EventProps,
} from './analytics-utils';

// 외부 호환을 위해 utils를 re-export
export {
  sanitize,
  parseServerTiming,
  timingsToProps,
  usageToProps,
  metaToProps,
} from './analytics-utils';
export type { EventProps } from './analytics-utils';

const isDev = (typeof __DEV__ !== 'undefined' && __DEV__) || process.env.NODE_ENV === 'development';

let phInstance: PostHog | null = null;
const pendingQueue: Array<{ event: NekoEvent; props: Record<string, string | number | boolean | null> }> = [];
const PENDING_MAX = 200; // 메모리 보호. 일반적으로 init 직전 1~5건 정도

/**
 * PostHogProvider 가 mount되면 호출한다.
 * 이전에 큐잉된 이벤트가 있으면 일괄 flush.
 */
export function attachPostHogInstance(instance: PostHog | null | undefined): void {
  if (!instance) return;
  phInstance = instance;
  // 큐잉된 이벤트보다 슈퍼 속성을 먼저 — 첫 실행 first_open 에도 onboarding_variant 가 붙게.
  if (pendingSuper) {
    try {
      instance.register(pendingSuper);
    } catch {}
    pendingSuper = null;
  }
  if (pendingQueue.length === 0) return;
  for (const item of pendingQueue.splice(0, pendingQueue.length)) {
    try {
      instance.capture(item.event, item.props);
    } catch {
      // 무시 — 이벤트 1건 실패가 앱 흐름을 막지 않게
    }
  }
}

let pendingSuper: Record<string, string | boolean> | null = null;

/** 슈퍼 속성 (모든 이후 이벤트에 붙음). init 전이면 attach 때 이벤트 flush 보다 먼저 등록. */
export function registerSuperProps(props: Record<string, string | boolean>): void {
  if (phInstance) {
    try {
      phInstance.register(props);
    } catch {}
    return;
  }
  pendingSuper = { ...(pendingSuper ?? {}), ...props };
}

export function detachPostHogInstance(): void {
  phInstance = null;
}

/**
 * 이벤트 전송. 키가 없거나 init 전이면 큐잉.
 */
export function track(event: NekoEvent, props?: EventProps): void {
  const payload = sanitize(props);

  if (isDev) {
    // eslint-disable-next-line no-console
    console.log(`[track] ${event}`, payload);
  }

  try {
    if (phInstance) {
      phInstance.capture(event, payload);
      return;
    }
    if (pendingQueue.length < PENDING_MAX) {
      pendingQueue.push({ event, props: payload });
    }
  } catch {
    // 트래킹 실패가 앱 동작에 영향을 주면 안 됨
  }
}

// 일부 호출부에서 직접 import 하던 유틸을 그대로 사용 가능하도록 둠
void parseServerTiming;
void timingsToProps;
void usageToProps;

/**
 * 추적 대상 이벤트 — 웹 `apps/web/src/lib/analytics.ts` 의 NekoEvent 와 동일하게 유지.
 *
 * 새 이벤트 추가 시 web/native 양쪽 동기화 필수.
 */
export type NekoEvent =
  // 세션
  | 'session_started'
  | 'app_open'
  // 온보딩
  | 'onboarding_started'
  | 'onboarding_favorite_added'
  // 1.2.0 첫 실행 '3편 고르기' 그리드 (네이티브 선행). props: picked, duration_ms (+skipped: selected_before_skip)
  | 'onboarding_grid_shown'
  | 'onboarding_grid_completed'
  | 'onboarding_grid_skipped'
  // 2026-12-30 온보딩 작품 검색 실패 (결과 0건과 구분). props: reason(http_error|network_error|timeout), status(http_error 만).
  // 첫 온보딩만 — 취향 다시 설정·프로필 재설문·저장 뒤 취향 제안에서는 쏘지 않는다.
  | 'onboarding_search_failed'
  // 2026-12-21 프로필(·발견 제안) '취향 다시 설정' — 같은 그리드를 다시 연다. onboarding_* 와 섞이지 않게 별도 이름.
  // props: from('profile'|'discover') + completed: picked·seeded·removed·duration_ms / cancelled: selected_before_cancel·duration_ms
  | 'taste_repick_started'
  | 'taste_repick_completed'
  | 'taste_repick_cancelled'
  | 'onboarding_completed'
  // Onboarding V2 (D4a, 5단계 라우팅): 단계 진입/완료 추적
  | 'onboarding_step_viewed'
  | 'onboarding_step_completed'
  // 추천 로드
  | 'recommendation_loaded'
  | 'recommendation_load_more'
  | 'recommendation_refresh'
  | 'recommendation_failed'
  // Cold Start V2
  | 'cold_start_v2'
  // 카드 인터랙션
  | 'card_viewed'
  | 'card_swiped' // props: direction, tmdb_id, title, dwell_ms(맨 위에 머문 ms, 2026-12-22~)
  | 'card_tapped'
  | 'card_saved'
  | 'card_unsaved'
  | 'card_not_interested'
  // Night Pool 5단계 (2026-11-27) — 관심 없음 숨기기/되돌리기. props: tmdb_id, media_type, title, source(swipe_up|detail_button), action(hide|undo)
  | 'not_interested'
  // 2026-11-27 — 저장 실패 (reason, error_name, tmdb_id) · 설치 후 첫 실행 (app_open 과 별개)
  | 'save_failed'
  // 2026-12-22 — 저장함 서버 동기화 실패 (lib/sync). props: table, op, code, message(짧게·식별값 제거). 세션당 상한.
  | 'sync_failed'
  | 'first_open'
  // 1.1.0 온보딩 A안 (네이티브, 협의체 정의 2026-11-27)
  | 'first_card_viewed'
  | 'first_save'
  | 'ott_prompt_shown'
  | 'ott_prompt_completed'
  | 'ott_prompt_dismissed'
  | 'taste_prompt_shown'
  | 'taste_prompt_accepted'
  | 'taste_prompt_dismissed'
  | 'detail_opened'
  | 'detail_related_clicked'
  // 2026-07-08 — Native Seeded Mix MVP (Discover 카드 MIX 버튼).
  // native 선행 도입 — web parity 작업 시 web analytics.ts 에도 추가 필요.
  | 'mix_started'
  | 'mix_item_clicked'
  // 2026-12-21 — 카드 왼쪽 스와이프 큐 시작. 노출(열림) / 버튼 클릭 분리. 클릭 뒤 mix_started(source native_card_swipe) 도 발사.
  | 'mix_swipe_revealed'
  | 'mix_swipe_start_clicked'
  // 2026-07-08 — Seeded Mix 2차 (Mix 탭 신설). native 선행 — web parity 시 동기화 필요.
  | 'mix_tab_viewed'
  | 'mix_theme_clicked'
  // 2026-06-15 (build 27) — DetailSheet history navigation (← / →)
  | 'detail_history_back'
  | 'detail_history_forward'
  // 2026-06-15 (build 27) — RelatedRow "더보기 →" 풀스크린 sub-screen 진입
  | 'detail_related_more_opened'
  // 위임 O — Cast 클릭 → 검색 진입
  | 'detail_cast_clicked'
  | 'detail_to_search_person'
  // 2026-06-15 (build 27 iter3) — Cast 클릭 → DetailSheet 내부 person-works sub-screen
  | 'detail_cast_works_opened'
  // 위임 O — Saved 뷰 모드 토글
  // 저장 목록 열기 — 웹과 같은 이름·속성 (saved_count, has_saved_items)
  | 'saved_viewed'
  | 'saved_view_changed'
  // 시청 리포트
  | 'watch_report_submitted'
  // OTT 전환
  | 'ott_link_clicked'
  // 공유
  | 'card_shared'
  | 'share_saved'
  | 'share_viewed'
  // 필터
  | 'filter_changed'
  | 'filter_bar_toggled'
  // 검색
  | 'search_opened'
  // 검색 시트 실패 (결과 0건과 구분). props: reason(http_error|network_error|timeout), status(http_error 만). 검색어는 싣지 않는다.
  | 'search_failed'
  | 'search_item_selected'
  | 'search_item_saved'
  | 'search_ott_clicked'
  | 'search_trending_clicked'
  // 프로필
  | 'profile_viewed'
  | 'data_reset'
  // 2026-06-15 (build 27) — Profile 구독 OTT 변경 (onboarding step 9 후속 편집 UI).
  // payload: { provider_id, on, total_selected }. 다음 추천 호출 시 자연스럽게 반영.
  | 'profile_ott_toggled'
  // 페르소나
  // 넛지
  | 'nudge_shown'
  | 'nudge_reported'
  | 'nudge_dismissed'
  | 'reentry_nudge_shown'
  // 온보딩 브릿지 & 코치마크 (v2 잔재 — 신규 호출처 없음. v3 는 아래 tutorial_* 사용)
  | 'bridge_shown'
  | 'bridge_completed'
  | 'coach_shown'
  | 'coach_completed'
  // TutorialFlow v3 — Discover 첫 진입 4단계 튜토리얼 (CoachMark v2 대체).
  // web `apps/web/src/lib/analytics.ts` 정합. W5 Task B 에서 native 도입.
  | 'tutorial_step_shown'
  | 'tutorial_completed'
  | 'tutorial_skipped'
  // 알림 인프라
  | 'notification_subscribed'
  | 'notification_blocked'
  | 'notification_clicked'
  // 입고 알림 프로브 (2026-07-21) — web `apps/web/src/lib/analytics.ts` 정합.
  | 'arrival_probe_shown'
  | 'arrival_notify_tapped';

/**
 * 테스트 전용 — 큐 길이를 노출하기 위함. 프로덕션 코드는 사용 X.
 * @internal
 */
export function __test_getPendingQueueSize(): number {
  return pendingQueue.length;
}

/**
 * 테스트 전용 — 큐를 비운다.
 * @internal
 */
export function __test_resetPendingQueue(): void {
  pendingQueue.length = 0;
  phInstance = null;
}
