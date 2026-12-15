import { useRef, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, Stack } from 'expo-router';
import { Image } from 'expo-image';
import { Text } from '../../components/Text';
import ApertureBreathLoader from '../../components/feedback/ApertureBreathLoader';
import OnboardingStepFavorites, { type PickItem } from '../../components/onboarding/OnboardingStepFavorites';
import { colors, spacing, radius, fontSizePx, fontsV2, MAX_FONT_SCALE } from '../../lib/tokens';
import { track } from '../../lib/analytics';
import { env } from '../../lib/env';
import { markPickGridDone, seedPickedFavorites } from '../../lib/store';
import { setPickSeeds } from '../../lib/onboarding';
import type { Recommendation } from '../../lib/types';

/**
 * 1.2.0 첫 실행 온보딩 — '재밌게 본 작품 3편 고르기' 한 화면 → 짧은 전환 → 발견 첫 카드.
 *
 * 진입: 발견 화면이 `pickGridPending()`(신규 설치만, lib/store)이면 여기로 replace. 기존 사용자
 * (neq_onboarded·저장 있음·1.1.x 에서 이미 첫 실행)는 안 본다.
 * 끝: 고른 작품을 저장함에 숨김으로 시드(seedPickedFavorites — card_saved 안 쏨) + 첫 카드 이유 재료
 * (setPickSeeds) → `markPickGridDone` → `/`.
 *
 * 옛 5단계(이름·장르·LLM 설문·OTT, 통합 10단계 진행)와 완료 화면(complete.tsx)은 지웠다 —
 * 취향 설문은 프로필 '취향 다시 설정'(onboarding/taste-survey)에 그대로.
 */

const BRIDGE_MIN_MS = 1800;
const HYDRATE_LIMIT_MS = 8000; // hydrate 는 실시간 TMDB 순차 호출 — cold start 여유

async function hydrate(items: PickItem[]): Promise<Recommendation[]> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), HYDRATE_LIMIT_MS);
  const recs = await Promise.all(
    items.map(async (w) => {
      try {
        const type = w.mediaType === 'tv' ? 'series' : 'movie';
        const res = await fetch(`${env.API_BASE_URL}/api/tmdb/hydrate?id=${w.id}&type=${type}`, { signal: ac.signal });
        return res.ok ? ((await res.json()) as Recommendation) : null;
      } catch {
        return null; // 일부 실패해도 첫 카드로 간다
      }
    }),
  );
  clearTimeout(timer);
  return recs.filter((r): r is Recommendation => !!r?.tmdbId);
}

export default function OnboardingScreen() {
  const [picked, setPicked] = useState<PickItem[] | null>(null);
  // 연타·완료 뒤 건너뛰기 — 시드가 두 번 돌면 AsyncStorage 읽고-쓰기가 겹친다
  const doneRef = useRef(false);

  async function finish() {
    await markPickGridDone();
    router.replace('/');
  }

  async function handleDone(items: PickItem[], durationMs: number) {
    if (doneRef.current) return;
    doneRef.current = true;
    setPicked(items);
    const t0 = Date.now();
    let seeded = 0;
    try {
      const recs = await hydrate(items);
      await seedPickedFavorites(recs);
      await setPickSeeds(recs.map((r) => ({ title: r.title, genres: r.genres ?? [] })));
      seeded = recs.length;
    } catch {
      /* 시드 실패해도 trending 으로 시작 */
    }
    // seeded < picked = hydrate 실패분 (고른 작품이 첫 추천에 반영 안 됨) — 성공으로 부풀리지 않게 같이 남긴다
    track('onboarding_grid_completed', { picked: items.length, seeded, duration_ms: durationMs });
    const rest = BRIDGE_MIN_MS - (Date.now() - t0);
    if (rest > 0) await new Promise((r) => setTimeout(r, rest));
    await finish();
  }

  function handleSkip(durationMs: number, selectedCount: number) {
    if (doneRef.current) return;
    doneRef.current = true;
    track('onboarding_grid_skipped', { picked: 0, selected_before_skip: selectedCount, duration_ms: durationMs });
    void finish();
  }

  return (
    <>
      <Stack.Screen options={{ headerShown: false, gestureEnabled: false }} />
      <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
        {picked ? (
          <View style={styles.bridge} accessibilityLabel={`고른 ${picked.length}편으로 첫 추천을 고르고 있어요`}>
            <View style={styles.bridgePosters}>
              {picked.map((w, i) => (
                <Image
                  key={`${w.mediaType}:${w.id}`}
                  source={{ uri: w.posterUrl ?? undefined }}
                  style={[styles.bridgePoster, { marginLeft: i === 0 ? 0 : -18, transform: [{ rotate: `${(i - (picked.length - 1) / 2) * 6}deg` }] }]}
                  contentFit="cover"
                />
              ))}
            </View>
            <Text style={styles.bridgeTitle} maxFontSizeMultiplier={MAX_FONT_SCALE.body}>고른 {picked.length}편으로{'\n'}첫 추천을 고르고 있어요</Text>
            <ApertureBreathLoader size={40} />
          </View>
        ) : (
          <OnboardingStepFavorites onDone={handleDone} onSkip={handleSkip} />
        )}
      </SafeAreaView>
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  bridge: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg, paddingHorizontal: 20 },
  bridgePosters: { flexDirection: 'row' },
  bridgePoster: { width: 84, height: 126, borderRadius: radius.thumb, backgroundColor: colors.surface },
  bridgeTitle: { color: colors.textPrimary, fontSize: 20, fontFamily: fontsV2.bodyHeavy, textAlign: 'center', lineHeight: 28 },
});
