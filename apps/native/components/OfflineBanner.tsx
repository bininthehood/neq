/**
 * 오프라인 배너 (CDO B, 2026-12-01). 네트워크가 끊기면 화면 위에 비차단 한 줄 + "다시 시도".
 * - 판정: NetInfo `isConnected === false` 또는 `isInternetReachable === false` (null = 아직 모름 → 안 띄움).
 * - 다시 시도: NetInfo.refresh() 로 즉시 재확인. 연결이 돌아오면 배너는 저절로 사라지고,
 *   발견 화면은 오류 상태였다면 스스로 다시 불러온다(useOnlineAgain).
 * - 이벤트 없음. 에러라 진동 없음(DESIGN.md 햅틱).
 */
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from './Text';
import { Button } from './Button';
import { GlassSurface, useGlassEnabled } from './GlassSurface';
import { colors, fontsV2, radius, spacing, useThemeColors } from '../lib/tokens';

const isOffline = (s: NetInfoState) => s.isConnected === false || s.isInternetReachable === false;

export function useOffline(): boolean {
  const [offline, setOffline] = useState(false);
  useEffect(() => NetInfo.addEventListener((s) => setOffline(isOffline(s))), []);
  return offline;
}

/** 오프라인 → 온라인으로 돌아온 순간 한 번 cb. */
export function useOnlineAgain(cb: () => void) {
  const offline = useOffline();
  const was = useRef(false);
  const cbRef = useRef(cb);
  cbRef.current = cb;
  useEffect(() => {
    if (was.current && !offline) cbRef.current();
    was.current = offline;
  }, [offline]);
}

export function OfflineBanner() {
  const offline = useOffline();
  const insets = useSafeAreaInsets();
  const glass = useGlassEnabled();
  const t = useThemeColors();
  if (!offline) return null;
  return (
    <View pointerEvents="box-none" style={[styles.viewport, { top: insets.top + 4 }]}>
      <View
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        testID="offline-banner"
        style={[styles.card, !glass && { backgroundColor: t.surfaceRaised, borderColor: t.border, borderWidth: 1 }]}
      >
        {glass && <GlassSurface radius={radius.toast} />}
        <View style={styles.dot} />
        <Text style={[styles.text, { color: t.textPrimary }]} numberOfLines={1}>
          인터넷 연결이 끊겼어요
        </Text>
        <Button label="다시 시도" size="sm" variant="ghost" onPress={() => void NetInfo.refresh()} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  viewport: { position: 'absolute', left: spacing.md, right: spacing.md, zIndex: 50 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    paddingLeft: spacing.md,
    paddingRight: spacing.xs,
    borderRadius: radius.toast,
    overflow: 'hidden',
    gap: spacing.sm,
  },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.danger },
  text: { flex: 1, fontSize: 15, fontFamily: fontsV2.bodySemi },
});
