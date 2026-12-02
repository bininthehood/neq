import { useEffect } from 'react';
import { Stack } from 'expo-router';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Platform } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';
import Constants from 'expo-constants';
import { consumeFirstOpen } from '../lib/store';
import { countTap, markAppOpen } from '../lib/onboarding';
import { colors } from '../lib/tokens';
import { useSync } from '../hooks/useSync';
import PostHogProvider from '../components/PostHogProvider';
import { PersonaProvider } from '../contexts/PersonaContext';
import { ToastProvider } from '../contexts/ToastContext';
import { OfflineBanner } from '../components/OfflineBanner';
import { registerSuperProps, track } from '../lib/analytics';

SplashScreen.preventAutoHideAsync().catch(() => {});
// 2026-06-01 splash → Welcome (Lottie frame 0) 자연 연결.
// 250ms fade 로 splash 콤마가 사라지는 동안 Welcome 의 Vignette + Lottie 콤마가
// 자리에 떠 시각 점프를 가린다. BRAND-EXTRAS-SPEC.md A "정적 런치스크린의 콤마
// 위치를 흡수 0ms 프레임과 일치 → 이음매 없는 진입" 정합.
// fade duration > Lottie startDelayMs (Welcome 에서 180ms) 라 splash 가 거의 끝나는
// 시점에 Lottie 호흡이 시작 → 페이드 중 콤마 두 개가 겹쳐 보이지 않는다.
SplashScreen.setOptions({ duration: 250, fade: true });

export default function RootLayout() {
  useSync();

  // Night Pool 폰트(SUIT·Unbounded·Recursive)는 app.json expo-font 플러그인으로 빌드에 내장 —
  // 실행 즉시 등록돼 있어 런타임 useFonts·로딩 게이트가 없다 (2026-05 mount race 이력, 계획 D2).

  // 2026-05-28 mount race fix (build 9 회귀):
  // splash dismiss 는 더 이상 `fontsLoaded` 를 기다리지 않는다. root mount 직후
  // 즉시 hide → Tabs/헤더가 첫 frame 에 a11y tree 에 노출되어 E2E 의 5s 폴 안에
  // 잡힌다 (build 9: 4 regression + hybrid + persona 6 케이스 mount race FAIL 원인).
  //
  // 이전 구조: `if (!fontsLoaded && !fontError) return <View />` 가 PostHogProvider
  // → PersonaProvider → Tabs 전체 mount 를 차단. 폰트 8개 디코드/등록이 Hermes init
  // + Reanimated init 동시 진행 시 5~7s+ 걸려 E2E retry 한도(`tapByLabel` 5s) 초과.
  useEffect(() => {
    SplashScreen.hideAsync().catch(() => {});
  }, []);

  // app_open — root mount 1회 발사. PostHog 미초기화 상태에서도 큐잉되어 안전.
  useEffect(() => {
    markAppOpen();
    track('app_open', { platform: 'native' });
    // 2026-11-27 — 설치 후 첫 실행 1회 (app_open 과 별개 이벤트). 업데이트로 들어온 기존 사용자는 제외.
    // 1.1.0 — 신규면 온보딩 A안 표시(neq_onboarding_variant) 도 여기서 (store.consumeFirstOpen).
    void consumeFirstOpen().then((kind) => {
      if (kind === 'new') {
        registerSuperProps({ onboarding_variant: 'A' });
        track('first_open', { platform: 'native', app_version: Constants.expoConfig?.version ?? null });
      }
    });
  }, []);

  // 1.1.0 온보딩 A안 (2026-11-27) — 루트의 강제 온보딩 진입(router.replace('/onboarding')) 제거.
  // 신규도 바로 발견 카드. neq_onboarded 는 읽지도 쓰지도 않으므로 기존 사용자 상태는 그대로.

  // 2026-05-28 mount race fix — `if (!fontsLoaded) return <View />` 게이트 제거.
  // 위 useEffect 주석 참조. Tabs 즉시 mount → 첫 frame a11y tree 노출 보장.
  // 2026-11-27 — 폰트 빌드 내장으로 FOUT 자체가 없다. 게이트를 다시 만들지 말 것.

  return (
    <PostHogProvider>
      <PersonaProvider>
        {/* onTouchStart — first_card_viewed 의 taps_since_open (버블링 관찰만, 터치를 가로채지 않음) */}
        <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg }} onTouchStart={countTap}>
          {/* initialMetrics — useSafeAreaInsets 측정 race 차단. splash 직후
              SafeAreaView 마진이 늦게 적용되어 콘텐츠가 줄어드는 reflow 방지. */}
          <SafeAreaProvider initialMetrics={initialWindowMetrics}>
            {/* Android 는 다크 고정(lib/tokens useThemeColors) — 상태 표시줄 아이콘도 밝게 */}
            <StatusBar style={Platform.OS === 'android' ? 'light' : 'auto'} />
            {/* ToastProvider — SafeAreaProvider 내부 마운트 (toast viewport 가
                useSafeAreaInsets 사용). 탭 화면 전역에서 useToast() 접근 가능. */}
            <ToastProvider>
              <TabsWithGuard />
              {/* 2026-12-01 오프라인 배너 (CDO B) — 탭·시트 아래 모든 화면 위 */}
              <OfflineBanner />
            </ToastProvider>
          </SafeAreaProvider>
        </GestureHandlerRootView>
      </PersonaProvider>
    </PostHogProvider>
  );
}

// 2026-12-01 — 탭은 (tabs)/_layout.tsx 의 시스템 탭바(NativeTabs). 온보딩·공유는 탭 밖 Stack 화면이라
// 탭바가 자연히 안 보인다(옛 W5 Task A 의 useSegments 숨김 가드 대체). URL 은 그룹이라 그대로(/, /saved, /onboarding).
function TabsWithGuard() {
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, animation: 'none' }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="onboarding" />
      <Stack.Screen name="share/[id]" />
      <Stack.Screen name="glass-diag" />
    </Stack>
  );
}
