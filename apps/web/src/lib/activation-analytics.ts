"use client";

/**
 * Activation analytics helpers.
 *
 * Keep session-id generation and first-session-start gating outside React so it
 * can be tested without mounting the full app shell. This powers the startup
 * funnel: session_started → onboarding_started/completed → recommendation_loaded
 * → card_viewed/detail_opened/card_saved/card_shared.
 */

export const NEQ_SESSION_ID_KEY = "neq_session_id";
export const NEQ_SESSION_STARTED_KEY = "neq_session_started";

export type SessionAnalyticsState = {
  sessionId: string;
  shouldTrackSessionStarted: boolean;
};

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function createSessionId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Ensure a browser-session id exists and return whether `session_started`
 * should be emitted. Uses sessionStorage on purpose: a new browser/app session
 * should produce a new activation funnel row, while route changes should not.
 */
export function ensureSessionAnalyticsState(storage: StorageLike): SessionAnalyticsState {
  let sessionId = storage.getItem(NEQ_SESSION_ID_KEY);
  if (!sessionId) {
    sessionId = createSessionId();
    storage.setItem(NEQ_SESSION_ID_KEY, sessionId);
  }

  const alreadyTracked = storage.getItem(NEQ_SESSION_STARTED_KEY) === "1";
  if (!alreadyTracked) {
    storage.setItem(NEQ_SESSION_STARTED_KEY, "1");
  }

  return {
    sessionId,
    shouldTrackSessionStarted: !alreadyTracked,
  };
}

/**
 * `?internal=1` → true, `?internal=0` → false, 그 외 null (기존 표시 유지).
 * /go 의 internal=1 과 같은 약속. PostHog super property `is_internal` 로 저장돼
 * 같은 브라우저의 이후 이벤트 전부에 붙음 — 내부 확인 방문을 지표에서 뺄 때 사용.
 */
export function internalFlagFromSearch(search: string): boolean | null {
  const v = new URLSearchParams(search).get("internal");
  if (v === "1") return true;
  if (v === "0") return false;
  return null;
}
