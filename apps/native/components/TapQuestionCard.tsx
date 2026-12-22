import { Pressable, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { VIBE_AXES } from '@neq/core';
import { Text } from './Text';
import { Button } from './Button';
import { GlassSurface, ON_INK } from './GlassSurface';
import {
  colors,
  fontsV2,
  MAX_FONT_SCALE,
  radius,
  spacing,
} from '../lib/tokens';
import type { CardFrame } from '../lib/card-frame';
import type { TapQuestion } from '../hooks/useTapQuestion';

/** 위로 이만큼 밀면 건너뛰기 (카드 넘김과 같은 손짓). */
const SKIP_DY = -60;

const phrase = (axis: number, target: number) =>
  VIBE_AXES[axis][target < 0 ? 'low' : 'high'];

function prompt(q: TapQuestion): string {
  if (q.type === 'saved') return `방금 담은 「${q.title}」,\n어디에 끌렸어요?`;
  if (q.type === 'ending') return '요즘은 어떤 결말이\n더 끌려요?';
  return '지금 더 당기는 쪽은요?';
}

/**
 * 한 번 탭 질문 카드 (항목 258 D) — 발견 덱 맨 위 카드 자리에 한 장처럼 얹힌다.
 * 보기 하나 탭 = 답, 위로 밀기·'넘기기' = 건너뛰기. 화면에 'AI' 표현 금지 — 말하는 주체는 '큐레이터'.
 */
export function TapQuestionCard({
  q,
  frame,
  onAnswer,
  onSkip,
}: {
  q: TapQuestion;
  frame: CardFrame;
  onAnswer: (target: number) => void;
  onSkip: (method: 'swipe' | 'button') => void;
}) {
  const pan = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetY([-12, 12])
    .onEnd((e) => {
      if (e.translationY < SKIP_DY) onSkip('swipe');
    });
  const pos = {
    top: frame.top,
    left: frame.left,
    width: frame.width,
    height: frame.height,
  };

  return (
    <GestureDetector gesture={pan}>
      {/* Animated 래퍼는 투명, 동적 색 면은 안쪽 정적 View (Reanimated × DynamicColorIOS 금지) */}
      <Animated.View
        entering={FadeIn.duration(200)}
        exiting={FadeOut.duration(150)}
        style={[styles.wrap, pos]}
      >
        <View style={styles.card} testID='tap-question'>
          <Text style={styles.who}>큐레이터</Text>
          <Text
            style={styles.prompt}
            maxFontSizeMultiplier={MAX_FONT_SCALE.title}
            accessibilityRole='header'
          lineBreakStrategyIOS='hangul-word'
          >
            {prompt(q)}
          </Text>

          {q.type === 'pair' ? (
            <View style={styles.pair}>
              {[q.a, q.b].map((o) => (
                <Pressable
                  key={o.item.tmdbId}
                  style={styles.tile}
                  onPress={() => onAnswer(o.target)}
                  accessibilityRole='button'
                  accessibilityLabel={o.item.title}
                >
                  <Image
                    source={o.item.posterUrl ?? undefined}
                    style={styles.poster}
                    contentFit='cover'
                  />
                  <Text style={styles.tileTitle} numberOfLines={2}>
                    {o.item.title}
                  </Text>
                  <Text style={styles.tileVibe} numberOfLines={1}>
                    {phrase(q.axis, o.target)}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : (
            <View style={styles.options}>
              {q.type === 'saved' ? (
                <>
                  <Button
                    label='이야기'
                    onPress={() => onAnswer(-1)}
                    testID='tap-question-a'
                  />
                  <Button
                    label='분위기'
                    onPress={() => onAnswer(1)}
                    testID='tap-question-b'
                  />
                </>
              ) : (
                <>
                  <Button
                    label={`${phrase(q.axis, -1)} 결말`}
                    onPress={() => onAnswer(-1)}
                    testID='tap-question-a'
                  />
                  <Button
                    label={`${phrase(q.axis, 1)} 결말`}
                    onPress={() => onAnswer(1)}
                    testID='tap-question-b'
                  />
                </>
              )}
            </View>
          )}

          <View style={styles.foot}>
            <Button
              label='넘기기'
              variant='ghost'
              size='sm'
              onPress={() => onSkip('button')}
              testID='tap-question-skip'
            />
            <Text style={styles.footHint}>위로 밀어도 넘어가요</Text>
          </View>
        </View>
      </Animated.View>
    </GestureDetector>
  );
}

/** 답한 직후 0.8초 — 답이 어떻게 쓰일지 한 줄. */
export function TapQuestionReaction({
  axis,
  target,
  frame,
}: {
  axis: number;
  target: number;
  frame: CardFrame;
}) {
  return (
    <View
      style={[styles.reactionWrap, { top: frame.top + frame.height / 2 - 28 }]}
      pointerEvents='none'
    >
      <View style={styles.reaction} accessibilityLiveRegion='polite'>
        <GlassSurface radius={radius.toast} onInk />
        <Text
          style={styles.reactionText}
          maxFontSizeMultiplier={MAX_FONT_SCALE.title}
        >
          {`알겠어요. 다음 몇 장은 ${phrase(axis, target)} 쪽으로 가져올게요.`}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', zIndex: 30 },
  card: {
    flex: 1,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    padding: spacing.lg,
    gap: spacing.md,
    justifyContent: 'center',
  },
  who: { color: colors.textMeta, fontSize: 13, fontFamily: fontsV2.bodySemi },
  prompt: {
    color: colors.textPrimary,
    fontSize: 24,
    lineHeight: 32,
    fontFamily: fontsV2.bodyHeavy,
  },
  options: { gap: spacing.sm, marginTop: spacing.sm },
  pair: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.sm },
  tile: { flex: 1, gap: spacing.xs },
  poster: {
    width: '100%',
    aspectRatio: 2 / 3,
    borderRadius: radius.thumb,
    backgroundColor: colors.surfaceRaised,
  },
  tileTitle: {
    color: colors.textPrimary,
    fontSize: 15,
    fontFamily: fontsV2.bodySemi,
  },
  tileVibe: {
    color: colors.textSecondary,
    fontSize: 13,
    fontFamily: fontsV2.body,
  },
  foot: { alignItems: 'center', gap: spacing['2xs'], marginTop: spacing.sm },
  footHint: { color: colors.textMeta, fontSize: 13, fontFamily: fontsV2.body },
  reactionWrap: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
    zIndex: 31,
  },
  reaction: {
    borderRadius: radius.toast,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
  },
  reactionText: {
    color: ON_INK,
    fontSize: 15,
    fontFamily: fontsV2.bodySemi,
    textAlign: 'center',
  },
});
