import { useEffect, useRef, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Image } from 'expo-image';
import { Text } from '../../components/Text';
import ApertureBreathLoader from '../../components/feedback/ApertureBreathLoader';
import OnboardingStepFavorites, { type PickItem } from '../../components/onboarding/OnboardingStepFavorites';
import { colors, spacing, radius, fontSizePx, fontsV2, MAX_FONT_SCALE } from '../../lib/tokens';
import { track } from '../../lib/analytics';
import { useToast } from '../../contexts/ToastContext';
import { deleteCloudSaved } from '../../lib/sync';
import { env } from '../../lib/env';
import { markPickGridDone, seedPickedFavorites } from '../../lib/store';
import { seedPool } from '../../lib/taste-pool-store';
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
 * 옛 5단계(이름·장르·LLM 설문·OTT, 통합 10단계 진행)와 완료 화면(complete.tsx)은 지웠다.
 *
 * `?mode=repick&from=profile|discover` (2026-12-21, 제임스 결정) — 프로필 '취향 다시 설정'·발견의 '취향 더 알려 주기'.
 * 같은 그리드·같은 시드 경로(seedPickedFavorites — 이전 시드를 바꿔치기, card_saved 안 쏨). 다른 점:
 * 이벤트는 taste_repick_* 만(onboarding_* 안 쏨), 첫 카드 이유(setPickSeeds)·그리드 완료 표시·전환 대기 없음, 끝나면 온 곳으로.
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
  const params = useLocalSearchParams<{ mode?: string; from?: string }>();
  const repick = params.mode === 'repick';
  const from = params.from === 'discover' ? 'discover' : 'profile';
  const toast = useToast();
  const [picked, setPicked] = useState<PickItem[] | null>(null);
  // 연타·완료 뒤 건너뛰기 — 시드가 두 번 돌면 AsyncStorage 읽고-쓰기가 겹친다
  const doneRef = useRef(false);

  useEffect(() => {
    if (repick) track('taste_repick_started', { from });
  }, [repick, from]);

  async function finish() {
    if (repick) {
      // 2026-12-01 dismissTo — 루트 Stack 아래 (tabs) 로 돌아가 탭 선택 (replace 는 탭을 못 바꿈)
      router.dismissTo(from === 'discover' ? '/' : '/profile');
      return;
    }
    await markPickGridDone();
    router.replace('/');
  }

  async function handleRepickDone(items: PickItem[], durationMs: number) {
    let seeded = 0;
    let removed: number[] = [];
    try {
      const recs = await hydrate(items);
      if (recs.length > 0) {
        removed = await seedPickedFavorites(recs);
        void deleteCloudSaved(removed);
        void seedPool(recs);
      }
      seeded = recs.length;
    } catch {
      /* 실패하면 이전 취향 그대로 */
    }
    track('taste_repick_completed', { from, picked: items.length, seeded, removed: removed.length, duration_ms: durationMs });
    toast.show('info', { ctx: { message: seeded > 0 ? '다음 추천부터 고른 작품을 따라가요' : '작품을 못 불러왔어요. 잠시 뒤 다시 골라 주세요' } });
    await finish();
  }

  async function handleDone(items: PickItem[], durationMs: number) {
    if (doneRef.current) return;
    doneRef.current = true;
    setPicked(items);
    if (repick) return void handleRepickDone(items, durationMs);
    const t0 = Date.now();
    let seeded = 0;
    try {
      const recs = await hydrate(items);
      await seedPickedFavorites(recs);
      void seedPool(recs); // 취향 풀 씨앗 (항목 258, 2026-12-22 제임스 결정)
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
    if (repick) {
      track('taste_repick_cancelled', { from, selected_before_cancel: selectedCount, duration_ms: durationMs });
      void finish();
      return;
    }
    track('onboarding_grid_skipped', { picked: 0, selected_before_skip: selectedCount, duration_ms: durationMs });
    void finish();
  }

  const bridgeCopy = picked ? `고른 ${picked.length}편으로\n${repick ? '취향을 바꾸고 있어요' : '첫 추천을 고르고 있어요'}` : '';

  return (
    <>
      <Stack.Screen options={{ headerShown: false, gestureEnabled: false }} />
      <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
        {picked ? (
          <View style={styles.bridge} accessibilityLabel={bridgeCopy.replace('\n', ' ')}>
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
            <Text style={styles.bridgeTitle} maxFontSizeMultiplier={MAX_FONT_SCALE.body}>{bridgeCopy}</Text>
            <ApertureBreathLoader size={40} />
          </View>
        ) : (
          <OnboardingStepFavorites mode={repick ? 'repick' : 'onboarding'} onDone={handleDone} onSkip={handleSkip} />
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
