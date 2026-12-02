/**
 * 리퀴드 글래스 면 (Night Pool 4단계, DESIGN.md Material).
 *
 * - iOS 26 + Liquid Glass API 가용 + 투명도 줄이기 꺼짐 → `GlassView` clear (틴트 = palette glassTint). 테두리 없음 —
 *   2026-12-02 regular → clear: 실기기 iOS 27.2 에서 regular·기본·interactive·Container 모두 우윳빛 불투명 알약,
 *   clear 만 뒤가 비침(진단 화면 app/glass-diag.tsx). 2차(같은 날): 틴트는 옅게(다크 0.16·라이트 0.32) 두고
 *   글자·아이콘 대비는 아래 `glassText`·`glassIcon` 그림자(glassInk)가 맡는다 — 유리 위 글자에는 반드시 건다.
 *   가장자리 하이라이트·굴절은 유리 자체가 그린다 (2026-12-01 "테두리가 PWA 같다").
 * - 그 밖(iOS 26 미만, 투명도 줄이기, Android) → 같은 모양의 불투명 `surfaceRaised` + 부드러운 그림자.
 *   가짜 블러로 흉내 내지 않는다.
 * - 가용성은 OS 버전이 아니라 API 로 판단(DESIGN.md 구현 메모).
 *
 * 쓰는 법: 누르는 요소 안쪽 첫 자식으로 `<GlassSurface radius={…} />` 를 깔고, 요소 자체 style 에는
 * 배경을 두지 않는다. 같은 줄의 유리는 `<GlassGroup>` 하나로 묶는다(D9, 발견 화면 4묶음 이하).
 *
 * ⚠ 유리의 조상에 opacity 애니메이션(특히 0 에서 시작)을 걸지 않는다 — 유리가 그려지지 않는다.
 *   등장·퇴장은 transform 으로. 비활성 표시는 아이콘·글자에만 opacity.
 * ⚠ 색은 useThemeColors() hex — GlassView tintColor 는 문자열만 받는다.
 */
import { useSyncExternalStore, type ReactNode } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { GlassContainer, GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { colors, shadowsNative, useThemeColors } from '../lib/tokens';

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

// 투명도 줄이기 — 앱 전체 한 번만 구독. 새로 마운트되는 유리가 매번 켜졌다 꺼지는 깜빡임 방지.
let reduceTransparency = false;
const listeners = new Set<() => void>();
if (GLASS_API) {
  const set = (v: boolean) => {
    reduceTransparency = v;
    listeners.forEach((l) => l());
  };
  AccessibilityInfo.isReduceTransparencyEnabled().then(set).catch(() => {});
  AccessibilityInfo.addEventListener('reduceTransparencyChanged', set);
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** 지금 유리를 그릴지. 투명도 줄이기 설정을 실시간으로 따른다. */
export function useGlassEnabled(): boolean {
  const reduced = useSyncExternalStore(subscribe, () => reduceTransparency);
  return GLASS_API && !reduced;
}

/**
 * 부모를 채우는 유리(또는 대체) 배경 층. 터치는 통과한다.
 * `tint` — 기본 유리 틴트 대신 쓸 색(예: 걸린 필터의 aquaDim). 대체 표현에선 불투명 면 위에 한 겹 덮는다.
 */
export function GlassSurface({ radius, style, tint }: { radius: number; style?: StyleProp<ViewStyle>; tint?: string }) {
  const glass = useGlassEnabled();
  const t = useThemeColors();
  if (!glass) {
    return (
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.fallback, { borderRadius: radius }, style]}>
        {tint ? <View style={[StyleSheet.absoluteFill, { borderRadius: radius, backgroundColor: tint }]} /> : null}
      </View>
    );
  }
  return (
    <GlassView
      pointerEvents="none"
      glassEffectStyle="clear"
      tintColor={tint ?? t.glassTint}
      style={[StyleSheet.absoluteFill, { borderRadius: radius }, style]}
    />
  );
}

/**
 * 유리 위 글자 그림자 — 밝은 포스터 위에서도 글자가 읽히게(다크 = 어두운 번짐, 라이트 = 밝은 번짐).
 * 대체(불투명) 면에선 면과 같은 계열 색이라 보이지 않는다. ⚠ Animated.* 정적 style 에 넣지 말 것(DynamicColorIOS).
 */
export const glassText = {
  textShadowColor: colors.glassInk,
  textShadowOffset: { width: 0, height: 0.5 },
  textShadowRadius: 5,
} as const;

/** 유리 위 아이콘 그림자 — 아이콘을 감싼 View 에 건다(svg 윤곽을 따라 번짐). */
export const glassIcon = {
  shadowColor: colors.glassInk,
  shadowOpacity: 1,
  shadowRadius: 4,
  shadowOffset: { width: 0, height: 0.5 },
} as const;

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
  fallback: {
    backgroundColor: colors.surfaceRaised,
    ...shadowsNative.soft,
  },
});
