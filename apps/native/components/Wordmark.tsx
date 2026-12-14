import { View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { colors } from '../lib/tokens';
import { WORDMARK_ASPECT_RATIO } from './onboarding/data';
import { WORDMARK_COMMA, WORDMARK_COMMA_TRANSFORM, WORDMARK_LETTERS, WORDMARK_VIEWBOX } from './wordmarkPaths';

/**
 * "neq," 워드마크 — 벡터(assets/neq-wordmark-final.svg 정본, 2026-12-14 시안 A 재드로잉).
 * 색은 colors.wordmark(다크 #58DCCB / 라이트 #007B72, DynamicColorIOS) 를 fill 로 직접 — tintColor·PNG 불필요.
 * Animated.* 의 정적 style 에 넣지 말 것(DynamicColorIOS 크래시) — 일반 View 안에서만 쓴다.
 */
export function Wordmark({ height, style }: { height: number; style?: StyleProp<ViewStyle> }) {
  const width = height * WORDMARK_ASPECT_RATIO;
  return (
    // 예전 <Image accessibilityLabel> 와 같은 접근성 동작(라벨만, VoiceOver 정지점 추가 안 함)
    <View style={[{ width, height }, style]} accessibilityLabel="neq,">
      <Svg width={width} height={height} viewBox={WORDMARK_VIEWBOX}>
        <Path fill={colors.wordmark} fillRule="evenodd" d={WORDMARK_LETTERS} />
        <Path fill={colors.wordmark} transform={WORDMARK_COMMA_TRANSFORM} d={WORDMARK_COMMA} />
      </Svg>
    </View>
  );
}
