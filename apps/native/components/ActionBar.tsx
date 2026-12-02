import { forwardRef, useEffect, type ComponentRef } from 'react';
import { View, StyleSheet } from 'react-native';
import { JellyPressable } from './JellyPressable';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import { colors, radius, spacing, easings, durations, shadowsNative, useThemeColors } from '../lib/tokens';
import { GlassGroup, GlassSurface, glassIcon, useGlassEnabled } from './GlassSurface';
import { IconArrowUp, IconShare, IconSave } from './Icons';

interface Props {
  isSaved: boolean;
  canRewind?: boolean;
  onRewind?: () => void;
  onShare: () => void;
  onToggleSave: () => void;
  /** Stage 4 D1: save 직후 번쩍 강조 (600ms 자동 해제 호출자 책임) */
  saveFlash?: boolean;
}
// 2026-12-01 협의체 — 왼쪽 4개 → 2개(공유·처음으로 ↑). 상세보기·새 추천은 카드 ⋮ 메뉴로.
// 작은 둘은 36pt(터치 44 = hitSlop), 저장 56 만 크게 — 크기 차이로 위계.
// 1.1.0 숏폼식 조작 — 아래 끌기가 저장이 아니라 이전 작품이라 끌기 비례 확대(5단계 1.14배) 삭제. 번쩍(1.15)만 남김.

const SPRING_BEZIER = Easing.bezier(...easings.spring);

const ActionBar = forwardRef<ComponentRef<typeof View>, Props>(function ActionBar(
  {
    isSaved,
    canRewind = false,
    onRewind,
    onShare,
    onToggleSave,
    saveFlash = false,
  },
  saveBtnRef,
) {
  const scale = useSharedValue(1);

  useEffect(() => {
    const target = saveFlash ? 1.15 : 1;
    scale.value = withTiming(target, {
      duration: durations.quick,
      easing: SPRING_BEZIER,
    });
  }, [saveFlash, scale]);

  const saveBtnAnimStyle = useAnimatedStyle(() => {
    'worklet';
    // 2026-05-18 — Fabric NaN/Infinity guard.
    const s = scale.value;
    return { transform: [{ scale: Number.isFinite(s) ? s : 1 }] };
  });

  const saveActive = isSaved || saveFlash;
  // Animated.View 색은 hex 만 (lib/tokens.ts Reanimated 규칙) — StyleSheet 대신 inline.
  const t = useThemeColors();
  const glass = useGlassEnabled();

  return (
    <View style={styles.wrap} pointerEvents="box-none">
      {/* 4단계 — 액션바 = 유리 묶음 1개 (D9). 비활성은 아이콘만 흐리게(유리 조상 opacity 금지). */}
      <GlassGroup style={styles.wrapInner} spacing={spacing.sm}>
      <View style={styles.left}>
        <JellyPressable style={styles.iconBtn} onPress={onShare} accessibilityRole="button" accessibilityLabel="공유" hitSlop={4}>
          <GlassSurface radius={18} />
          <View style={glassIcon}><IconShare size={17} color={colors.textPrimary} /></View>
        </JellyPressable>
        {/* 처음 작품으로 — 첫 카드에선 할 일이 없어 숨김(2번째 카드부터). 공유 오른쪽이라 나타나도 공유는 제자리. */}
        {canRewind && (
          <JellyPressable style={styles.iconBtn} onPress={onRewind} accessibilityRole="button" accessibilityLabel="처음으로" hitSlop={4}>
            <GlassSurface radius={18} />
            <View style={glassIcon}><IconArrowUp size={17} color={colors.textPrimary} /></View>
          </JellyPressable>
        )}
      </View>

      <JellyPressable
        size="large"
        onPress={onToggleSave}
        accessibilityLabel={isSaved ? '저장 해제' : '저장'}
        style={styles.saveHit}
      >
        <Animated.View
          ref={saveBtnRef}
          style={[
            styles.saveBtn,
            saveActive
              ? { backgroundColor: t.lime }
              : glass
                ? { backgroundColor: 'transparent', shadowOpacity: 0 } // 유리는 그림자 없이(투명 면 그림자 = 오프스크린 렌더)
                : { backgroundColor: t.surfaceRaised },
            saveFlash && [styles.saveBtnFlash, { shadowColor: t.lime }],
            saveBtnAnimStyle,
          ]}
        >
          {/* idle: 유리(대체 raised) 위 textPrimary / active: 라임 채움 위 textInverse */}
          {!saveActive && glass && <GlassSurface radius={radius.save} />}
          <View style={!saveActive && glassIcon}>
            <IconSave size={24} color={saveActive ? colors.textInverse : colors.textPrimary} filled={saveActive} />
          </View>
        </Animated.View>
      </JellyPressable>
      </GlassGroup>
    </View>
  );
});

export default ActionBar;

// 2026-05-19 native↔PWA 정합 (항목 1) — ActionBar 높이를 PWA 정본에 맞춤.
// web ActionBar 정본: `px-4 pb-2` — 상단 패딩 0, 하단 8px. saveBtn 56(w-14 h-14).
// → 실제 높이 = 56(saveBtn) + 8(pb) = 64.
// 기존 native 는 `paddingVertical: spacing.sm` 으로 상하 8씩 → 72px (PWA 대비 +8).
// 상단 패딩을 제거해 64 로 정합 → Discover deck 세로 공간 +8 회복.
// ACTION_BAR_HEIGHT 는 index.tsx 의 placeholder 와 공유 (조건부 렌더 jank 방지, 증상 B).
export const ACTION_BAR_HEIGHT = 64;

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingTop: 0,
    paddingBottom: spacing.sm,
  },
  wrapInner: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  left: {
    flexDirection: 'row',
    gap: spacing.sm + 4, // 36 버튼 + hitSlop 4 가 서로 겹치지 않게
    paddingLeft: 4,
  },
  // 원형 버튼 36(터치 44 = hitSlop 4). 배경은 GlassSurface(유리 또는 raised 면 + 부드러운 그림자 대체), 테두리 없음.
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveHit: {
    width: 56,
    height: 56,
  },
  // 저장 버튼 radius 16 (DESIGN.md Shape 위계). 색은 inline (Animated.View 정적 style 에 동적 색 금지).
  saveBtn: {
    width: 56,
    height: 56,
    borderRadius: radius.save,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadowsNative.md,
  },
  saveBtnFlash: {
    shadowOpacity: 0.6,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 0 },
    elevation: 8,
  },
});
