"use client";

import { useEffect, useRef } from "react";
import posthog from "posthog-js";
import { getDeviceId } from "@/lib/device-id";
import { track } from "@/lib/analytics";
import { ensureSessionAnalyticsState, internalFlagFromSearch } from "@/lib/activation-analytics";
import { ensureOnboardingVariant } from "@/lib/onboarding-a";
import { isEnWaitlistPath } from "@/lib/waitlist";

/**
 * PostHog 초기화 + deviceId를 distinct_id로 연결.
 * 나중에 계정 시스템이 생기면 posthog.identify(userId)로 deviceId를 실제 사용자에 연결할 수 있음.
 */
export default function PostHogProvider({ children }: { children: React.ReactNode }) {
  const initedRef = useRef(false);

  useEffect(() => {
    if (initedRef.current) return; // React Strict Mode 이중 실행 방지
    initedRef.current = true;

    // 영어 대기 명단(/en)은 국내 신규·세션·온보딩 A안 지표에서 뺀다 — waitlist_joined 와 $pageview 로만 본다.
    const isEn = isEnWaitlistPath(window.location.pathname);
    const trackSessionStartedOnce = () => {
      if (isEn) return;
      try {
        const state = ensureSessionAnalyticsState(window.sessionStorage);
        if (state.shouldTrackSessionStarted) {
          track("session_started", {
            session_id: state.sessionId,
            path: window.location.pathname,
            referrer: document.referrer || null,
          });
        }
      } catch {
        // Private mode / storage failures should never block app boot.
      }
    };

    const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
    if (!key) {
      trackSessionStartedOnce();
      return; // 키가 없으면 초기화 안 함 (개발/테스트 환경)
    }

    posthog.init(key, {
      api_host: process.env.NEXT_PUBLIC_POSTHOG_HOST ?? "https://us.i.posthog.com",
      person_profiles: "identified_only", // 익명 사용자는 프로필 생성 안 함 (비용 절감)
      // SPA 라우트 변경(history pushState)도 자동 $pageview 캡처. true는 첫 로드만 잡음
      capture_pageview: "history_change",
      capture_pageleave: true,
      loaded: (ph) => {
        // 익명 deviceId를 distinct_id로 사용 (세션 간 유지)
        const deviceId = getDeviceId();
        if (deviceId && ph.get_distinct_id() !== deviceId) {
          ph.identify(deviceId);
        }
      },
    });

    // 내부 확인 방문 표시 — 신규 방문자 지표에서 제외용 (persist 되는 super property).
    // ponytail: 자동화(navigator.webdriver) 는 posthog-js 가 이미 전송 안 함 — 따로 표시 불필요
    const internal = internalFlagFromSearch(window.location.search);
    if (internal !== null) posthog.register({ is_internal: internal });
    // 웹 온보딩 A안 — 신규만 'A' (없으면 기존 흐름). 네이티브 1.1.0 과 같은 슈퍼 속성.
    // /en 에서는 예전 국내 방문이 남긴 슈퍼 속성도 뗀다 — 국내 화면에 돌아가면 init 때 다시 등록된다.
    if (isEn) posthog.unregister("onboarding_variant");
    const variant = isEn ? null : ensureOnboardingVariant();
    if (variant) posthog.register({ onboarding_variant: variant });

    trackSessionStartedOnce();
  }, []);

  return <>{children}</>;
}
