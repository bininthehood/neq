/**
 * PostHogProvider — neko 네이티브용 wrapper.
 *
 * - 환경 변수에 키가 없으면 children만 그대로 렌더 (no-op).
 * - 키가 있으면 PostHog client를 한 번만 만들어 lib/analytics.ts 에 주입.
 *   이후 어디서든 `track('event', { ... })` 호출이 그 client 로 캡처된다.
 * - autocapture: captureScreens=false (2026-12-02 SDK 58). 자동 화면 수집은 react-navigation
 *   useNavigation 을 쓰는데 expo-router 56+ 가 그 의존을 없애 매 실행 오류가 났다. 57 까지도
 *   $screen 은 0건이었으니 수집 결과는 그대로. captureTouches=false·lifecycle=true 는 기본값.
 */
import { useEffect, useMemo } from 'react';
import {
  PostHog,
  PostHogProvider as RNPostHogProvider,
} from 'posthog-react-native';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { AccessibilityInfo, Platform } from 'react-native';
import { isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { env } from '../lib/env';
import { GESTURE_SCHEME, getOnboardingVariant } from '../lib/onboarding';
import { attachPostHogInstance, detachPostHogInstance } from '../lib/analytics';
import { installErrorCapture, scrubExceptionEvent } from '../lib/error-capture';
import { isInternalDevice } from '../lib/internal-device';

// ponytail: Intl 기본값 = Hermes 가 읽은 기기 설정. 실패하면 null (속성 비움).
function deviceIntl(): { locale: string | null; timeZone: string | null } {
  try {
    const o = Intl.DateTimeFormat().resolvedOptions();
    return { locale: o.locale || null, timeZone: o.timeZone || null };
  } catch {
    return { locale: null, timeZone: null };
  }
}

// 2026-12-21 — 로컬 Release 빌드(E2E·QA)도 내부로. 빌드 때 셸에서 EXPO_PUBLIC_INTERNAL_BUILD=1 을 주면 붙는다.
// ponytail: production 채널(EAS 스토어 빌드·그 위 OTA)에선 값이 새어 들어와도 무시 — .env.local 에 남긴 채 eas update 해도 안전.
const INTERNAL_BUILD =
  __DEV__ ||
  (process.env.EXPO_PUBLIC_INTERNAL_BUILD === '1' && Updates.channel !== 'production');

interface Props {
  children: React.ReactNode;
}

export default function PostHogProvider({ children }: Props): React.ReactElement {
  const client = useMemo<PostHog | null>(() => {
    if (!env.POSTHOG_KEY) return null;
    try {
      const ph = new PostHog(env.POSTHOG_KEY, {
        host: env.POSTHOG_HOST,
        // 익명 사용자는 person profile 생성 안 함 (web과 동일 정책 — 비용 절감)
        // 2026-11-27 (1.1.0) — 세션 리플레이. posthog-react-native-session-replay 네이티브 모듈 필요(새 빌드).
        // 마스킹은 SDK 기본값을 명시해 고정 (기본이 바뀌어도 꺼지지 않게). 콘솔 로그는 수집 안 함 —
        // 작품 제목 등 track 페이로드가 dev 로그에 찍히므로.
        enableSessionReplay: env.POSTHOG_REPLAY_SAMPLE_RATE > 0,
        sessionReplayConfig: {
          maskAllTextInputs: true,
          maskAllImages: true,
          maskAllSandboxedViews: true,
          captureLog: false,
          captureNetworkTelemetry: true,
          throttleDelayMs: 1000,
          sampleRate: env.POSTHOG_REPLAY_SAMPLE_RATE,
        },
        // 2026-11-27 — 모든 이벤트에 앱 버전·빌드. SDK 는 expo-application(미설치, 네이티브 모듈)이
        // 있을 때만 채우므로 빌드에 내장된 app.json 값으로 보강 → 1.1.0 vs 1.0.4 비교용.
        // Android 는 versionCode (2026-11-30 QA — 전에는 ios.buildNumber 만 봐서 Android 이벤트에 iOS 빌드 번호가 붙었음).
        customAppProperties: (props) => {
          const intl = deviceIntl();
          return {
            ...props,
            $app_version: props.$app_version ?? Constants.expoConfig?.version ?? null,
            $app_build:
              props.$app_build ??
              (Platform.OS === 'android'
                ? Constants.expoConfig?.android?.versionCode?.toString()
                : Constants.expoConfig?.ios?.buildNumber) ??
              null,
            // 2026-12-11 — 기기 언어·시간대. SDK 는 expo-localization(미설치)이 있을 때만 채워 비어 있었다.
            // Hermes 내장 Intl 로 보강 (새 의존성 없음). customAppProperties 라 init 직후 첫 이벤트부터 붙는다.
            $locale: props.$locale ?? intl.locale,
            $timezone: props.$timezone ?? intl.timeZone,
            // 정적 슈퍼 속성은 register 가 아니라 여기 — SDK 가 init 중 보내는 Application Installed/Updated/Opened
            // 에도 붙고, 저장된 register 값보다 우선한다 (enrichProperties: 공통 속성이 마지막).
            // 내부 사용자 표시는 dev 빌드·플래그 준 로컬 빌드(INTERNAL_BUILD)만 판별된다 (스토어·TestFlight 는 같은 production 바이너리 → 딥링크).
            // 네이티브 익명 사용자는 사람 프로필이 없어 사람 속성이 저장되지 않는다 → 모든 이벤트에 붙는 속성으로.
            ...(INTERNAL_BUILD ? { is_internal_build: true } : {}),
            // 1.1.0 — 조작 체계(card_swiped down 의 뜻이 1.0.x 저장 → 이전 작품) + 온보딩 A안 (협의체 정의).
            gesture_scheme: GESTURE_SCHEME,
          };
        },
        // 2026-11-30 — $exception 메시지·프레임에서 개인정보 제거 (lib/error-capture).
        before_send: (e) => scrubExceptionEvent(e),
      });
      // 예전 버전은 effect 에서 register 해 기기에 저장됐다 → 스토어 빌드에선 남은 dev 표시를 지운다.
      if (!INTERNAL_BUILD) ph.unregister('is_internal_build');
      // 2026-11-30 — 네이티브 JS 오류 수집 (1.1.0 출시 조건). 처리 안 된 오류·Promise 거부 → $exception.
      // 첫 렌더 오류도 잡도록 effect 가 아니라 생성 직후. 1회 가드는 installErrorCapture 안.
      installErrorCapture(ph, globalThis as never, __DEV__);
      return ph;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    if (!client) return;
    attachPostHogInstance(client);
    // onboarding_variant 는 1.1.0 신규 설치만 'A' — 없으면 기존 흐름. 첫 실행은 _layout 이 first_open 직전에 등록.
    void getOnboardingVariant().then((v) => {
      if (v) client.register({ onboarding_variant: v });
    });
    // 2026-12-14 — 내부 테스트 기기 표시 (neko://internal 딥링크로 저장). 스토어·TestFlight 빌드용.
    // 양방향 — SDK 가 register 를 기기에 저장하므로, 해제 직후 경합으로 남은 값도 다음 실행에 지운다.
    void isInternalDevice().then((on) =>
      on ? client.register({ is_internal_device: true }) : client.unregister('is_internal_device'),
    );
    // 2026-11-27 — 실기기에서 유리가 실제로 켜졌는지 (1.1.0(49) "평평해 보임" 피드백).
    // glass_available = isLiquidGlassAvailable() 원값(iOS 26 + Xcode 26 빌드), 투명도 줄이기면 대체 면이 그려진다.
    // 슈퍼 속성이라 매 실행 덮어씀 — OS 업데이트·설정 변경도 따라간다.
    if (Platform.OS === 'ios') {
      let glass = false;
      try {
        glass = isLiquidGlassAvailable();
      } catch {}
      client.register({ glass_available: glass });
      // 2026-12-01 — GlassSurface 판정의 두 번째 조건(UIGlassEffect 런타임 존재). false 면 대체 면.
      let glassApi = false;
      try {
        glassApi = isGlassEffectAPIAvailable();
      } catch {}
      client.register({ glass_effect_api: glassApi });
      AccessibilityInfo.isReduceTransparencyEnabled()
        .then((v) => client.register({ reduce_transparency: v }))
        .catch(() => {});
    }
    return () => {
      detachPostHogInstance();
    };
  }, [client]);

  if (!client) {
    // 키 미설정 → analytics no-op. provider 없이 children만 렌더.
    return <>{children}</>;
  }

  return (
    <RNPostHogProvider client={client} autocapture={{ captureScreens: false }}>
      {children}
    </RNPostHogProvider>
  );
}
