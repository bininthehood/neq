/**
 * 리퀴드 글래스 면 (Night Pool 4단계, DESIGN.md Material).
 *
 * - iOS 26 + Liquid Glass API 가용 + 투명도 줄이기 꺼짐 → `GlassView` clear 프리셋 그대로. 틴트·글자 그림자·
 *   테두리 없음 — 시스템이 그리는 그대로 둔다(2026-12-02 3차, 제임스: "세부 조정 없이 시스템 프리셋").
 *   유리 위 글자·아이콘은 `colors.label`(iOS 시스템 라벨 색, 다크·라이트 자동). 걸린 상태는 굵기·체크로만.
 *   예외 하나: 다크 모드에서만 유리 안쪽에 흰색 12% 서리층(1.1.0 OTA, 2026-12-08 제임스 — "다크에서 너무 어둡다").
 *   카드 위 유리(`onInk` — 액션바·⋮·카드 위 힌트)는 늘 어두운 포스터·잉크 위라 모드와 무관하게 다크 취급:
 *   서리층 항상 + 글자·아이콘은 `ON_INK`(흰색) 고정(빌드 63 라이트 실기기 — 검정 아이콘이 안 보임).
 * - 그 밖(iOS 26 미만, 투명도 줄이기, 대비 증가, Android) → 같은 모양의 불투명 `surfaceRaised` + 부드러운 그림자.
 *   가짜 블러로 흉내 내지 않는다.
 * - 가용성은 OS 버전이 아니라 API 로 판단(DESIGN.md 구현 메모).
 *
 * 쓰는 법: 누르는 요소 안쪽 첫 자식으로 `<GlassSurface radius={…} />` 를 깔고, 요소 자체 style 에는
 * 배경을 두지 않는다. 같은 줄의 유리는 `<GlassGroup>` 하나로 묶는다(D9, 발견 화면 4묶음 이하).
 *
 * ⚠ 유리의 조상에 opacity 애니메이션(특히 0 에서 시작)을 걸지 않는다 — 유리가 그려지지 않는다.
 *   등장·퇴장은 transform 으로. 비활성 표시는 아이콘·글자에만 opacity.
 */
import { useSyncExternalStore, type ReactNode } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, View, useColorScheme, type StyleProp, type ViewStyle } from 'react-native';
import { GlassContainer, GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { palette } from '@neq/design';
import { colors, shadowsNative } from '../lib/tokens';

// ponytail: 대체 표현 강제 스위치. 설치된 시뮬 런타임이 iOS 26.x 뿐이라
// `EXPO_PUBLIC_GLASS_FALLBACK=1 npx expo start` 로 iOS 26 미만 화면을 본다.
const FORCE_FALLBACK = process.env.EXPO_PUBLIC_GLASS_FALLBACK === '1';

function detectGlassApi(): boolean {
  if (FORCE_FALLBACK || Platform.OS !== 'ios') return false;
  try {
    return isLiquidGlassAvailable() && isGlassEffectAPIAvailable();
  } catch {
    return false;
  }
}
const GLASS_API = detectGlassApi();

// 투명도 줄이기·대비 증가 — 앱 전체 한 번만 구독. 새로 마운트되는 유리가 매번 켜졌다 꺼지는 깜빡임 방지.
// 대비 증가(iOS darkerSystemColors)가 켜지면 시스템이 clear 유리를 불투명 진회색으로 그려 라이트 모드
// 카드 밖 칩이 검정 글자 + 진회색 알약이 된다(빌드 63 실기기, 2026-12-08 시뮬 재현) → 대체 면으로.
let reduceTransparency = false;
let increaseContrast = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
if (GLASS_API) {
  const setRT = (v: boolean) => {
    reduceTransparency = v;
    notify();
  };
  const setIC = (v: boolean) => {
    increaseContrast = v;
    notify();
  };
  AccessibilityInfo.isReduceTransparencyEnabled().then(setRT).catch(() => {});
  AccessibilityInfo.addEventListener('reduceTransparencyChanged', setRT);
  AccessibilityInfo.isDarkerSystemColorsEnabled().then(setIC).catch(() => {});
  AccessibilityInfo.addEventListener('darkerSystemColorsChanged', setIC);
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** 지금 유리를 그릴지. 투명도 줄이기·대비 증가 설정을 실시간으로 따른다. */
export function useGlassEnabled(): boolean {
  const off = useSyncExternalStore(subscribe, () => reduceTransparency || increaseContrast);
  return GLASS_API && !off;
}

/** 카드 위 유리의 글자·아이콘 색. 모드 무관 흰색 고정(정적 hex — Animated 정적 style 에도 안전). */
export const ON_INK = '#FFFFFF';

/** 부모를 채우는 유리(또는 대체) 배경 층. 터치는 통과한다. */
export function GlassSurface({
  radius,
  style,
  onInk = false,
}: {
  radius: number;
  style?: StyleProp<ViewStyle>;
  /** 카드(포스터·잉크) 위 유리 — 라이트에서도 서리층. 내용 색은 `ON_INK` 로. */
  onInk?: boolean;
}) {
  const glass = useGlassEnabled();
  const dark = useColorScheme() === 'dark';
  const frost = onInk || dark;
  if (!glass) {
    // 카드 위 대체 면은 모드 무관 다크 raised — 흰 글자(ON_INK)가 라이트 raised 위에 묻히지 않게.
    return (
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, styles.fallback, onInk && styles.fallbackOnInk, { borderRadius: radius }, style]}
      />
    );
  }
  return (
    <GlassView
      pointerEvents="none"
      glassEffectStyle="clear"
      style={[StyleSheet.absoluteFill, { borderRadius: radius }, style]}
    >
      {/* 모서리 덮어쓰기(저장 탭 시트 아래 0 등)도 같이 따른다. */}
      {frost && <View style={[StyleSheet.absoluteFill, styles.frost, { borderRadius: radius }, style]} />}
    </GlassView>
  );
}

/** 같은 줄의 유리 묶음. 유리가 꺼져 있으면 평범한 View. */
export function GlassGroup({
  children,
  style,
  spacing,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  spacing?: number;
}) {
  const glass = useGlassEnabled();
  if (!glass) return <View style={style}>{children}</View>;
  return (
    <GlassContainer spacing={spacing} style={style}>
      {children}
    </GlassContainer>
  );
}

const styles = StyleSheet.create({
  // 다크 전용 서리층. 정적 hex/rgba 문자열만(DynamicColorIOS 아님) — 유리 안이라 겹침 아님.
  frost: { backgroundColor: 'rgba(255,255,255,0.12)' },
  fallback: {
    backgroundColor: colors.surfaceRaised,
    ...shadowsNative.soft,
  },
  fallbackOnInk: { backgroundColor: palette.dark.surfaceRaised },
});
