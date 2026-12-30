"use client";

import posthog from "posthog-js";

import { getSaved } from "./store";

/**
 * Neko 이벤트 트래킹 헬퍼.
 *
 * - 개발 환경: console.log로 표시
 * - 프로덕션: PostHog로 전송
 *
 * 나중에 백엔드나 다른 analytics 서비스로 이관할 때 이 파일만 수정하면 됨.
 *
 * 주의: PostHog는 property로 다양한 타입을 받지만 직렬화 가능한 값만 사용.
 */

type EventProps = Record<string, string | number | boolean | null | undefined>;

const isDev = process.env.NODE_ENV === "development";

function sanitize(props?: EventProps): Record<string, string | number | boolean | null> {
  if (!props) return {};
  const out: Record<string, string | number | boolean | null> = {};
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined) continue;
    out[k] = v;
  }
  return out;
}

export function track(event: NekoEvent, props?: EventProps) {
  const payload = sanitize(props);

  if (isDev) {
    // 개발 환경: 보기 쉽게 로그
    console.log(`[track] ${event}`, payload);
  }

  // PostHog로 전송. 초기화 전에 호출되면 자동으로 queue에 쌓임.
  try {
    if (posthog.__loaded) {
      posthog.capture(event, payload);
    } else if (typeof window !== "undefined" && process.env.NEXT_PUBLIC_POSTHOG_KEY) {
      // posthog-js는 init 전 호출 시 queue로 처리하지만 안전하게 방어
      posthog.capture(event, payload);
    }
  } catch {
    // 실패해도 앱 동작에는 영향 없음
  }
}

/**
 * card_saved 공용 emit — 반드시 addSaved() 호출 *전에* 부를 것 (before 카운트 정확성).
 * saved_count_before/after + is_first_save 동봉. 호출처 3곳:
 * discover triggerSaveAbsorption / discover·saved handleDetailSaveToggle.
 */
export function trackCardSaved(props: {
  tmdb_id: number;
  title: string;
  source: "swipe_down" | "button" | "detail_save_button";
}): { isFirstSave: boolean } {
  const before = getSaved().length;
  const isFirstSave = before === 0;
  track("card_saved", {
    ...props,
    saved_count_before: before,
    saved_count_after: before + 1,
    is_first_save: isFirstSave,
  });
  return { isFirstSave };
}

/**
 * 추적 대상 이벤트 — 기획 단계 성공 지표와 연결.
 *
 * - 추천 품질: recommendation_loaded → card_swiped (save/pass 비율)
 * - 시청 리포트 전환: card_saved → watch_report
 * - 결정 시간: session_started → ott_link_clicked 소요 시간
 * - 발견감: detail_opened 비율
 * - 바이럴: card_shared 빈도
 */
export type NekoEvent =
  // 세션
  | "session_started"
  // 온보딩
  | "onboarding_started"
  | "onboarding_favorite_added"
  // 온보딩 작품 검색 실패 (결과 0건과 구분). props: reason(http_error|network_error|timeout), status(http_error 만).
  // 첫 온보딩만 — 취향 다시 설정·프로필 재설문·저장 뒤 취향 제안에서는 쏘지 않는다.
  | "onboarding_search_failed"
  | "onboarding_completed"
  // Onboarding V2 (D4a, 5단계 라우팅): 단계 진입/완료 추적
  | "onboarding_step_viewed"
  | "onboarding_step_completed"
  // 추천 로드
  | "recommendation_loaded"
  | "recommendation_load_more"
  | "recommendation_failed"
  // Onboarding V2 (Day 22, P0-2): Cold Start V2 분기 진입 카운트
  | "cold_start_v2"
  // 카드 인터랙션
  | "card_viewed" // recommendation impression in the Discover stack
  | "card_swiped"
  | "card_tapped"
  | "card_saved"
  | "card_unsaved"
  | "card_not_interested"
  // Night Pool 5단계 (2026-11-27) — 네이티브 관심 없음 (웹은 6단계에서 연결)
  | "not_interested"
  | "save_failed"
  // 네이티브 전용 (apps/native/lib/sync) — 타입만 동기화
  | "sync_failed"
  | "first_open"
  // 1.1.0 온보딩 A안 (네이티브, 협의체 정의 2026-11-27)
  | "first_card_viewed"
  | "first_save"
  | "ott_prompt_shown"
  | "ott_prompt_completed"
  | "ott_prompt_dismissed"
  | "taste_prompt_shown"
  | "taste_prompt_accepted"
  | "taste_prompt_dismissed"
  | "detail_opened"
  | "detail_related_clicked"
  // 시청 리포트
  | "watch_report_submitted"
  // OTT 전환
  | "ott_link_clicked"
  // 공유
  | "card_shared"
  | "share_saved"
  | "share_viewed"
  // 필터
  | "filter_changed"
  | "filter_bar_toggled"
  // 검색
  | "search_opened"
  // 검색 시트 실패 (결과 0건과 구분). props: reason(http_error|network_error|timeout), status(http_error 만). 검색어는 싣지 않는다.
  | "search_failed"
  | "search_item_selected"
  | "search_item_saved"
  | "search_ott_clicked"
  // 검색 — D10b (Recent / Trending / Voice)
  | "search_recent_removed"
  | "search_trending_clicked"
  | "search_voice_started"
  | "search_voice_completed"
  | "search_voice_error"
  // 위임 J — Cast / Person 검색 통합
  | "detail_cast_clicked"
  | "detail_to_search_person"
  | "search_person_selected"
  | "search_person_work_clicked"
  | "discover_open_with_q"
  // Saved
  | "saved_viewed"
  // 위임 L #6 — Saved 뷰 모드 토글
  | "saved_view_changed"
  // 프로필
  | "profile_viewed"
  | "data_reset"
  // 2026-06-15 (build 27) — Profile 구독 OTT 변경 (onboarding step 9 후속 편집 UI).
  // payload: { provider_id, on, total_selected }. 다음 추천 호출 시 자연스럽게 반영.
  | "profile_ott_toggled"
  // 페르소나
  | "persona_switched"
  | "persona_created"
  | "persona_deleted"
  // 온보딩 브릿지
  | "bridge_shown"
  | "bridge_completed"
  // TutorialFlow v3 — Discover 첫 진입 4단계 튜토리얼 (CoachMark v2 대체)
  | "tutorial_step_shown"
  | "tutorial_completed"
  | "tutorial_skipped"
  // Onboarding V2 (Day 24, P0-4): 알림 인프라
  | "notification_subscribed"
  | "notification_blocked"
  | "notification_clicked"
  // Persona v2 (2026-05-24 design) — LLM 동적 취향 설문 7 이벤트.
  // design doc Open Q3 + Success Criteria 4·7·8 측정 가능 지표.
  | "taste_survey_started"          // 컨텍스트 선택 직후 진입
  | "taste_survey_step_completed"   // step 1/2/3 답 제출 시 (step, contentType, companion 동봉)
  | "taste_survey_abandoned"        // 사용자가 도중 닫음/취소 (abandoned_step 동봉)
  | "taste_survey_completed"        // summarize 성공 + "맞아요" 수락 (전체 duration_ms)
  | "taste_summary_generated"       // summarize 응답 도착 (preview 노출 직전, fallback 여부 포함)
  | "taste_survey_fallback_triggered" // step/summarize 둘 다 — 서버 _fallback 또는 클라 static 진입
  | "persona_taste_resurveyed"      // "다시 받기" 클릭 — 기존 페르소나 재설문 + 신규 페르소나 retry
  // 입고 알림 프로브 (2026-07-21) — 미서비스(KR provider 0) 상세의 계측 전용 프로브.
  // 판정 = arrival_notify_tapped / arrival_probe_shown (person×작품 유니크 집계).
  | "arrival_probe_shown"           // 버튼 실렌더 + 타국 조회 settle 시점 (tmdb_id, media_type, pill_shown)
  | "arrival_notify_tapped"        // "알려드릴게요" 탭 (tmdb_id, media_type, foreign_countries). 로컬 dedup — 재탭 미발화
  // /go → 웹 (데스크톱·Android) 'iPhone으로 받기' 배너
  | "go_banner_shown"               // ?go=<source> 로 진입해 배너 노출 (source)
  | "go_banner_qr_opened"           // QR 펼침 (source)
  | "go_banner_store_clicked"       // iPad(데스크톱 UA) 'App Store에서 받기' 탭 (source)
  // 영어 대기 명단 (/en, 2026-12-11 글로벌 수요 검증) — 국내 지표와 분리. 이메일은 싣지 않음
  | "waitlist_joined"              // country, services(쉼표 문자열), ct(glb-* | direct), is_internal
  // 같이 고르기 (웹 프로토타입, 2026-12-21) — 공통 속성 room_id, role(host|guest), source(들어온 utm_source)
  | "cochoose_created"             // 방 만듦 (host)
  | "cochoose_opened"              // 초대 링크 첫 열람 (아직 멤버 아님·빈자리) — 브라우저·방당 1회, 1/8 기준 1 분모
  | "cochoose_joined"              // 초대받은 쪽이 방에 들어옴 (guest)
  | "cochoose_swiped"              // 카드 한 장 넘김 — swiped_count(지금까지 장 수), liked
  | "cochoose_completed"           // 20장 끝 — liked_count
  | "cochoose_match_shown"         // 겹친 작품 화면 — match_count
  | "cochoose_app_cta_clicked"     // 겹친 화면 '앱 받기'
  | "cochoose_reinvited";          // 다시 초대 — from: "waiting"(대기 화면 링크 재전송) | "match"(겹친 화면 '또 고르기')
