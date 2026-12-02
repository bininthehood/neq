/**
 * 공용 칩 (Night Pool, DESIGN.md Layout & Shape / Color).
 * - 알약형(높이 32, hitSlop 으로 터치 44), SUIT 600 13px.
 * - 2026-12-02 유리 2차 — 모든 칩은 clear 유리(대체 시 raised 면). 선택 = glassTintActive 채움 + aquaText ExtraBold
 *   (발견 필터 칩과 같은 규칙). 글자·아이콘은 glassText 그림자.
 * - 젤리 프레스.
 */
import { type ReactNode } from 'react';
import { StyleSheet, View, type AccessibilityRole, type AccessibilityState } from 'react-native';
import { Text } from './Text';
import { GlassSurface, glassText } from './GlassSurface';
import { JellyPressable } from './JellyPressable';
import { colors, fontsV2, radius, spacing, useThemeColors } from '../lib/tokens';

type Props = {
  label: string;
  selected?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  leading?: ReactNode;
  trailing?: ReactNode;
  accessibilityLabel?: string;
  accessibilityRole?: AccessibilityRole;
  accessibilityState?: AccessibilityState;
  testID?: string;
};

export function Chip({ label, selected = false, disabled, onPress, leading, trailing, ...a11y }: Props) {
  const t = useThemeColors();
  return (
    <JellyPressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={6}
      accessibilityRole={a11y.accessibilityRole ?? 'button'}
      accessibilityState={a11y.accessibilityState ?? { selected, disabled }}
      accessibilityLabel={a11y.accessibilityLabel}
      testID={a11y.testID}
      style={styles.chip}
    >
      <GlassSurface radius={CHIP_HEIGHT / 2} tint={selected ? t.glassTintActive : undefined} />
      {leading && <View style={disabled && styles.textDisabled}>{leading}</View>}
      <Text style={[styles.text, selected && styles.textSelected, disabled && styles.textDisabled]} numberOfLines={1}>
        {label}
      </Text>
      {trailing && <View style={disabled && styles.textDisabled}>{trailing}</View>}
    </JellyPressable>
  );
}

/** 선택 칩 위 아이콘 색 / 기본 칩 위 아이콘 색 (유리 위는 text 색 — DESIGN.md Material) */
export const chipIconColor = (selected: boolean) => (selected ? colors.aquaText : colors.textPrimary);

const CHIP_HEIGHT = 32;

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: CHIP_HEIGHT,
    paddingHorizontal: spacing.sm + 4,
    borderRadius: radius.full,
    // 배경은 GlassSurface 가 그린다
  },
  // 비활성은 글자만 흐리게 — 유리 조상에 opacity 를 걸면 유리가 안 그려진다(GlassSurface 주석)
  textDisabled: { opacity: 0.5 },
  text: {
    fontFamily: fontsV2.bodySemi,
    fontSize: 13,
    color: colors.textPrimary,
    ...glassText,
  },
  textSelected: { color: colors.aquaText, fontFamily: fontsV2.bodyHeavy },
});
