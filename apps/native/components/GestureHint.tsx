import { View, Pressable, StyleSheet, type ViewStyle } from 'react-native';
import { Text } from './Text';
import { GlassSurface, ON_INK } from './GlassSurface';
import { IconClose } from './Icons';
import { HINT_COPY, type HintStep } from '../lib/onboarding';
import { MAX_FONT_SCALE, radius } from '../lib/tokens';
import { fontsV2 } from '@neq/design';

/**
 * 온보딩 A안 — 카드 위 조작 힌트 한 줄 (유리 알약 = 토스트와 같은 재질).
 * 글자 부분은 터치를 통과시켜 카드 조작을 막지 않는다. 닫기(44)만 받는다 → tutorial_skipped.
 * 유리 위 글자 규칙: text 색·13 이상·600 이상 (DESIGN.md Material).
 */
export default function GestureHint({
  step,
  onClose,
  placement,
}: {
  step: HintStep;
  onClose: () => void;
  /** 세로 자리 — lib/card-frame hintPlacement (제목 블록을 피한다) */
  placement: Pick<ViewStyle, 'top' | 'bottom'>;
}) {
  return (
    <View style={[styles.wrap, placement]} pointerEvents="box-none" testID={`gesture-hint-${step}`}>
      <View style={styles.pill} pointerEvents="box-none" accessibilityLiveRegion="polite">
        <GlassSurface radius={radius.toast} onInk />
        <Text style={styles.text} accessibilityRole="text" maxFontSizeMultiplier={MAX_FONT_SCALE.title}>
          {HINT_COPY[step]}
        </Text>
        <Pressable
          onPress={onClose}
          hitSlop={8}
          style={styles.close}
          accessibilityRole="button"
          accessibilityLabel="안내 닫기"
        >
          <IconClose size={16} color={ON_INK} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // 세로 자리는 placement — 카드 가운데, 자리가 모자라면 제목 블록 바로 위
  wrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 25,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    paddingLeft: 16,
    paddingRight: 4,
    gap: 4,
    maxWidth: '88%',
  },
  text: {
    flexShrink: 1,
    color: ON_INK, // 카드 위 유리 — 모드 무관 흰색 (GlassSurface onInk)
    fontSize: 15,
    fontFamily: fontsV2.bodySemi,
  },
  close: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
