import { useEffect, useState, useCallback } from 'react';
import { View, StyleSheet } from 'react-native';
import { Text } from '../../components/Text';
import { router, useLocalSearchParams, Stack } from 'expo-router';
import type { Recommendation } from '../../lib/types';
import { env } from '../../lib/env';
import { track } from '../../lib/analytics';
import { colors, spacing, fontsV2 } from '../../lib/tokens';
import { loadErrorMessage } from '../../lib/load-error';
import { Button } from '../../components/Button';
import { IconRefresh } from '../../components/Icons';
import DetailSheet from '../../components/DetailSheet';
import ApertureBreathLoader from '../../components/feedback/ApertureBreathLoader';

/**
 * Universal Link 진입 화면 — `https://<domain>/share/<id>?type=movie|series` 매칭.
 *
 * PR2 (2026-06-01) 리라이트:
 *  - hero/title/meta/Credits/OTT/CTA 인라인 코드 전부 제거.
 *  - hydrate 후 `<DetailSheet rec mode="share" visible onClose={() => router.replace('/')} />` 단일 마운트.
 *  - DetailSheet 의 'share' mode 가 좌상단 X, sticky bottom CTA (amber 저장 + ghost 추천보기),
 *    Hero 풀폭 + 3-stop gradient + title overlay (Instrument Serif), Cast/related/synopsis 풀스펙 흡수.
 *
 * W7 자격증명 발급 후 (`associatedDomains`, `intentFilters`) UL 활성. 라우트 자체는 사전 등록.
 */
export default function ShareScreen() {
  const params = useLocalSearchParams<{ id: string; type?: string }>();

  // 양의 정수만 (1.5·-3·1e400 같은 값은 서버가 400 → 다시 시도해도 소용없음)
  const tmdbId = /^\d{1,9}$/.test(params.id ?? '') ? Number(params.id) : NaN;
  // displayType: UI 노출용 3종 ('variety' 보존). tmdbType: TMDB API 호출용 2종
  // (variety 는 TMDB 에서 TV 로 취급). web `apps/web/src/app/share/[id]/page.tsx` 정합.
  const displayType: 'movie' | 'series' | 'variety' =
    params.type === 'series' || params.type === 'variety' ? params.type : 'movie';
  const type: 'movie' | 'series' = displayType === 'movie' ? 'movie' : 'series';

  const [rec, setRec] = useState<Recommendation | null>(null);
  const [loading, setLoading] = useState(true);
  // 발견 탭 오류 블록(index.tsx state==='error')과 같은 모양 — 제목 + 안내 + 버튼.
  // retry=false 는 다시 해도 같은 결과(잘못된 링크·없는 작품)라 '발견으로'만.
  const [error, setError] = useState<{ title: string; hint: string; retry: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);

  // hydrate — web fetchWork 동등. `/api/tmdb/hydrate` 는 Recommendation 풀 객체를 반환.
  useEffect(() => {
    if (!tmdbId || isNaN(tmdbId)) {
      setError({ title: '작품을 찾지 못했어요', hint: '링크가 올바른지 확인해 주세요', retry: false });
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(
          `${env.API_BASE_URL}/api/tmdb/hydrate?id=${tmdbId}&type=${type}`,
        );
        if (!res.ok) {
          if (!cancelled) {
            setError(
              res.status === 404 || res.status === 400
                ? { title: '작품을 찾지 못했어요', hint: '더 이상 볼 수 없는 작품일 수 있어요', retry: false }
                : { title: '문제가 생겼어요', hint: loadErrorMessage(`(${res.status})`), retry: true },
            );
            setLoading(false);
          }
          return;
        }
        const data = (await res.json()) as Recommendation;
        if (cancelled) return;
        setRec(data);
        setLoading(false);
        track('share_viewed', { tmdb_id: data.tmdbId, title: data.title, source: 'native_share' });
      } catch {
        if (!cancelled) {
          setError({ title: '문제가 생겼어요', hint: loadErrorMessage('network'), retry: true });
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tmdbId, type, attempt]);

  const handleRetry = useCallback(() => {
    setError(null);
    setLoading(true);
    setAttempt((n) => n + 1);
  }, []);

  const handleClose = useCallback(() => {
    router.dismissTo('/'); // 2026-12-01 루트 Stack 의 (tabs) 로 (콜드 스타트면 replace 로 동작)
  }, []);

  if (loading) {
    return (
      <View style={styles.center}>
        <Stack.Screen options={{ headerShown: false }} />
        <ApertureBreathLoader size={64} />
      </View>
    );
  }

  if (error || !rec) {
    return (
      <View style={styles.center}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.errorBlock}>
          <IconRefresh size={48} color={colors.danger} />
          <Text style={styles.errorTitle}>{error?.title ?? '작품을 찾지 못했어요'}</Text>
          <Text style={styles.errorHint}>{error?.hint ?? '링크가 올바른지 확인해 주세요'}</Text>
          <View style={styles.errorActions}>
            {error?.retry && <Button label="다시 시도" onPress={handleRetry} />}
            <Button label="발견으로" variant={error?.retry ? 'ghost' : 'secondary'} onPress={handleClose} />
          </View>
        </View>
      </View>
    );
  }

  // PR2 — DetailSheet 'share' mode 단일 마운트. visible=true 항상 (라우트 자체가 진입).
  // onClose = router.replace('/') 로 Discover 복귀 (기존 handleGoDiscover 동등).
  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <DetailSheet rec={rec} visible onClose={handleClose} mode="share" />
    </>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  // index.tsx emptyBlock/emptyTitle/emptyHint/emptyActions 와 같은 값
  errorBlock: { alignItems: 'center', maxWidth: 260 },
  errorTitle: {
    color: colors.textPrimary,
    fontSize: 15,
    fontFamily: fontsV2.bodySemi,
    textAlign: 'center',
    marginTop: spacing.md,
  },
  errorHint: { color: colors.textMeta, fontSize: 13, textAlign: 'center', marginTop: 4, lineHeight: 19 },
  errorActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg },
});
