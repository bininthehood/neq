import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { koreanParticle, VIBE_AXES } from '@neq/core';
import { Text } from './Text';
import { track } from '../lib/analytics';
import { axisStates, strongAxes } from '../lib/taste-pool';
import { confirmPoolAxis, getConfirmed, loadPool, resetPoolAxis } from '../lib/taste-pool-store';
import { colors, fontsV2, spacing } from '../lib/tokens';

type Line = { axis: number; target: number; text: string };

function noteLines(pool: Parameters<typeof axisStates>[0]): Line[] {
  return strongAxes(axisStates(pool), 3).map(({ axis, pos }) => {
    const { label, low, high } = VIBE_AXES[axis];
    return { axis, target: pos < 0 ? -1 : 1, text: `${label}${koreanParticle(label, '은/는')} ${pos < 0 ? low : high} 쪽이 끌려요` };
  });
}

/**
 * 취향 노트 (항목 258 F) — 기기 안 취향 풀에서 확신 있는 결 최대 3줄. 줄마다 [맞아요]/[아니에요].
 * 아니에요 = 그 축을 처음부터 다시 배운다(줄이 사라짐). 맞아요 = 탭 답과 같은 무게로 굳히고 버튼을 접는다(기억됨).
 */
export function TasteNote() {
  const [lines, setLines] = useState<Line[] | null>(null);
  const [confirmed, setConfirmed] = useState<Record<number, number>>({});

  useFocusEffect(
    useCallback(() => {
      void Promise.all([loadPool(), getConfirmed()]).then(([p, c]) => {
        setConfirmed(c);
        setLines(noteLines(p));
      });
    }, []),
  );

  if (!lines) return null;
  if (lines.length === 0) {
    return <Text style={styles.empty}>저장하고 넘기다 보면 끌리는 결이 여기 적혀요</Text>;
  }

  return (
    <View style={styles.wrap} testID="taste-note">
      {lines.map((l) => (
        <View key={l.axis} style={styles.row}>
          <Text style={styles.text} lineBreakStrategyIOS="hangul-word">
            {l.text}
          </Text>
          {confirmed[l.axis] !== l.target && (
            <View style={styles.actions}>
              <Pressable
                style={styles.act}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`${l.text}, 맞아요`}
                onPress={() => {
                  track('taste_note_corrected', { axis: l.axis, verdict: 'right' });
                  setConfirmed((c) => ({ ...c, [l.axis]: l.target }));
                  void confirmPoolAxis(l.axis, l.target).then((p) => setLines(noteLines(p)));
                }}
              >
                <Text style={styles.actText}>맞아요</Text>
              </Pressable>
              <Pressable
                style={styles.act}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`${l.text}, 아니에요`}
                onPress={() => {
                  track('taste_note_corrected', { axis: l.axis, verdict: 'wrong' });
                  void resetPoolAxis(l.axis).then((p) => setLines(noteLines(p)));
                }}
              >
                <Text style={styles.actText}>아니에요</Text>
              </Pressable>
            </View>
          )}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xs, marginBottom: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, minHeight: 44 },
  text: { flex: 1, color: colors.textPrimary, fontSize: 15, fontFamily: fontsV2.bodySemi },
  actions: { flexDirection: 'row', gap: spacing.xs },
  act: { minHeight: 36, justifyContent: 'center', paddingHorizontal: spacing.sm },
  actText: { color: colors.textSecondary, fontSize: 13, fontFamily: fontsV2.bodySemi },
  empty: { color: colors.textMeta, fontSize: 14, fontFamily: fontsV2.body, marginBottom: spacing.sm },
});
