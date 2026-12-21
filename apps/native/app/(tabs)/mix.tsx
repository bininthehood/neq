import { useCallback, useState } from 'react';
import { View, StyleSheet, Pressable, ScrollView } from 'react-native';
import { Text } from '../../components/Text';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { backfillSavedPersonNames, getSaved } from '../../lib/store';
import { fetchCredits } from '../../lib/api';
import { track } from '../../lib/analytics';
import { setPendingMixSeed } from '../../lib/mix-bridge';
import {
  buildRecentSavedThemes,
  buildGenreThemes,
  buildDirectorThemes,
  buildStartTheme,
  localDayIndex,
  START_THEMES,
  type MixTheme,
} from '../../lib/mix-themes';
import { env } from '../../lib/env';
import { withDeadline } from '../../lib/deadline';

// 시작 테마는 하루 단위로 바뀌므로 그날 받은 결과를 재사용 (탭 focus 마다 3건 재요청 방지).
// 빈 결과(실패·옛 서버)는 캐시하지 않고 다음 focus 에 다시 시도.
let startCache: { day: number; themes: MixTheme[] } | null = null;

function loadStartThemes(): Promise<MixTheme[]> {
  const day = localDayIndex();
  if (startCache?.day === day) return Promise.resolve(startCache.themes);
  return Promise.all(
    START_THEMES.map((def) =>
      withDeadline(5000, new AbortController().signal, (signal) =>
        fetch(`${env.API_BASE_URL}/api/trending?list=${def.list}`, { signal }).then((r) => (r.ok ? r.json() : null)),
      )
        .then((data) => buildStartTheme(def, data))
        .catch(() => null),
    ),
  ).then((all) => {
    const themes = all.filter((t): t is MixTheme => t !== null);
    if (themes.length > 0) startCache = { day, themes };
    return themes;
  });
}
import type { SavedItem } from '../../lib/types';
// 2026-08-12 — fontsV2 를 lib/tokens 경유로 통일 (saved/profile 정합). 값은 동일하게
// @neq/design 재export 이지만, 헤더 3화면이 같은 출처를 보도록 맞춘다.
import { colors, spacing, radius, fontsV2 } from '../../lib/tokens';
import { TAB_BAR_SPACE } from '../../lib/tab-bar';
import SearchSheet from '../../components/SearchSheet';
import { IconSearch, IconMix } from '../../components/Icons';
import { Button } from '../../components/Button';

/**
 * Seeded Mix 2차 (2026-07-08) — Mix 탭.
 *
 * 장르/감독/최근 저장작 테마를 제안하고, 탭 시 해당 seed 로 Discover 의 seeded mix
 * (덱 주입) 를 시작한다. 데이터 소스는 전부 로컬(saved) — 신규 API 0. 장르/감독
 * 테마는 해당 조건의 최신 저장작을 seed 로 쓰는 근사 (mix-themes.ts 주석 참조).
 * 브리지: setPendingMixSeed → router.push('/') → Discover focus 시 consume.
 */
export default function MixScreen() {
  const [saved, setSaved] = useState<SavedItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  // 시작 테마 (2026-12-21) — 저장 0개여도 뜸. 실패·옛 서버 응답이면 그 테마만 숨김.
  const [startThemes, setStartThemes] = useState<MixTheme[]>([]);
  const [startLoaded, setStartLoaded] = useState(false);

  // 헤더 검색 버튼 → 자체 SearchSheet. profile.tsx 선례대로 visible/onClose 만으로 마운트 —
  // DetailSheet 은 붙이지 않는다 (마운트 추가 시 SearchSheet fetch race 회귀).
  const [searchOpen, setSearchOpen] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      getSaved().then((items) => {
        if (cancelled) return;
        setSaved(items);
        setLoaded(true);
        track('mix_tab_viewed', { saved_count: items.length });
        // 감독 테마 이름 — 한자·가나 원문 표기 저장분만 credits 로 한글/영문 표기 교체(없으면 no-op).
        void backfillSavedPersonNames(fetchCredits)
          .then((next) => {
            if (!cancelled && next) setSaved(next);
          })
          .catch(() => {});
      });
      void loadStartThemes().then((themes) => {
        if (cancelled) return;
        setStartThemes(themes);
        setStartLoaded(true);
      });
      return () => {
        cancelled = true;
      };
    }, []),
  );

  const recentThemes = buildRecentSavedThemes(saved);
  const genreThemes = buildGenreThemes(saved);
  const directorThemes = buildDirectorThemes(saved);
  // 저장 목록과 시작 테마가 둘 다 온 뒤에 그림 — 빈 화면 깜빡임·시작 줄이 뒤늦게 끼어드는 밀림 방지.
  const ready = loaded && startLoaded;
  const empty = ready && recentThemes.length === 0 && startThemes.length === 0;

  function handleThemePress(theme: MixTheme) {
    track('mix_theme_clicked', {
      theme_kind: theme.kind,
      seed_tmdb_id: theme.seed.tmdbId,
      seed_title: theme.seed.title,
      ...(theme.genreId != null && { genre_id: theme.genreId }),
    });
    // 3차 — theme 동반 전달: 큐 바 라벨(테마 title) + 장르 큐 하이브리드 후보 조회 키.
    setPendingMixSeed(theme.seed, 'native_mix_tab', {
      kind: theme.kind,
      title: theme.title,
      genreId: theme.genreId,
      items: theme.items,
    });
    router.push('/');
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        {/* 4차 — 영문 표기 'Que' (neq 어원 라틴어 neque 착안, 사용자 확정. 'Cue' 아님) */}
        <Text style={styles.title}>Que</Text>
        {/* 2026-11-27 — 헤더 우상단 = 검색 (프로필은 탭바, 제임스 요청). */}
        <Pressable
          style={styles.profileBtn}
          onPress={() => {
            track('search_opened');
            setSearchOpen(true);
          }}
          accessibilityRole="button"
          accessibilityLabel="검색 열기"
          hitSlop={8}
        >
          <IconSearch size={18} color={colors.textMuted} />
        </Pressable>
      </View>

      {empty ? (
        <View style={styles.emptyContainer}>
          <IconMix size={48} color={colors.textMuted} />
          <Text style={styles.emptyTitle}>저장작이 아직 없어요</Text>
          <Text style={styles.emptyHint}>작품을 저장하면 테마 큐를 제안해요</Text>
          <Button label="발견하러 가기" onPress={() => router.navigate('/')} containerStyle={styles.emptyCta} />
        </View>
      ) : !ready ? null : (
        <ScrollView contentContainerStyle={styles.scrollContent}>
          {startThemes.length > 0 && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>오늘 시작하기</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.posterRow}>
                {startThemes.map((t, i) => (
                  <PosterTheme key={t.title} theme={t} testID={`mix-theme-start-${i}`} onPress={handleThemePress} />
                ))}
              </ScrollView>
            </View>
          )}

          {recentThemes.length > 0 && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>최근 저장작으로</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.posterRow}>
                {recentThemes.map((t, i) => (
                  <PosterTheme
                    key={`${t.seed.type}:${t.seed.tmdbId}`}
                    theme={t}
                    testID={`mix-theme-recent-${i}`}
                    onPress={handleThemePress}
                  />
                ))}
              </ScrollView>
            </View>
          )}

          {genreThemes.length > 0 && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>장르 테마</Text>
              <View style={styles.grid}>
                {genreThemes.map((t, i) => (
                  <ThemeCard key={`g-${t.title}`} theme={t} testID={`mix-theme-genre-${i}`} onPress={handleThemePress} />
                ))}
              </View>
            </View>
          )}

          {directorThemes.length > 0 && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>감독 테마</Text>
              <View style={styles.grid}>
                {directorThemes.map((t, i) => (
                  <ThemeCard key={`d-${t.title}`} theme={t} testID={`mix-theme-director-${i}`} onPress={handleThemePress} />
                ))}
              </View>
            </View>
          )}
        </ScrollView>
      )}
      {/* SearchSheet — Que 자체 마운트. 하단 "검색" 탭으로 진입.
          profile.tsx 선례 정합 — DetailSheet 은 마운트하지 않는다 (마운트 추가 시
          SearchSheet fetch race 회귀, 2026-05-29 사용자 보고). */}
      <SearchSheet
        visible={searchOpen}
        onClose={() => setSearchOpen(false)}
      />
    </SafeAreaView>
  );
}

/** 포스터 가로줄 테마 카드 — 최근 저장작·시작 테마. */
function PosterTheme({
  theme,
  testID,
  onPress,
}: {
  theme: MixTheme;
  testID: string;
  onPress: (t: MixTheme) => void;
}) {
  return (
    <Pressable
      style={styles.posterCard}
      onPress={() => onPress(theme)}
      accessibilityRole="button"
      accessibilityLabel={`${theme.title} 시작`}
      testID={testID}
    >
      {theme.imageUrl ? (
        <Image source={{ uri: theme.imageUrl }} style={styles.poster} contentFit="cover" transition={0} />
      ) : (
        <View style={[styles.poster, styles.posterFallback]}>
          <Text style={styles.posterFallbackText}>N</Text>
        </View>
      )}
      <Text style={styles.posterTitle} numberOfLines={1}>
        {theme.title}
      </Text>
    </Pressable>
  );
}

/**
 * 2열 격자 테마 카드 (사용자 피드백 2026-07-08) — 장르: seed 작품 스틸컷(backdrop),
 * 감독: 프로필 사진. 이미지 전무 시 이니셜 fallback. 기반 작품명은 비노출.
 */
function ThemeCard({
  theme,
  testID,
  onPress,
}: {
  theme: MixTheme;
  testID: string;
  onPress: (t: MixTheme) => void;
}) {
  return (
    <Pressable
      style={({ pressed }) => [styles.themeCard, pressed && styles.rowPressed]}
      onPress={() => onPress(theme)}
      accessibilityRole="button"
      accessibilityLabel={`${theme.title} 시작`}
      testID={testID}
    >
      {theme.imageUrl ? (
        <Image source={{ uri: theme.imageUrl }} style={styles.themeImage} contentFit="cover" transition={0} />
      ) : (
        <View style={[styles.themeImage, styles.themeImageFallback]}>
          <Text style={styles.themeImageFallbackText}>{theme.title.slice(0, 1)}</Text>
        </View>
      )}
      <Text style={styles.rowTitle} numberOfLines={1}>
        {theme.title}
      </Text>
      <Text style={styles.rowSubtitle} numberOfLines={1}>
        {theme.subtitle}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  // saved.tsx 헤더 정합 — h48 고정 + display 폰트 타이틀.
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    height: 48,
  },
  // Saved/Discover 헤더 우상단 버튼과 동일 규격.
  profileBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    color: colors.textPrimary,
    fontSize: 28,
    letterSpacing: -0.7,
    lineHeight: 36,
    fontFamily: fontsV2.en,
  },
  scrollContent: { paddingBottom: spacing.xl + TAB_BAR_SPACE }, // 떠 있는 탭바 뒤로 지나감
  section: { marginTop: spacing.lg },
  // 섹션 라벨 — ChapterMark 위계 (amber 는 화면당 1개 규칙이라 전부 secondary).
  sectionTitle: {
    color: colors.textSecondary,
    fontSize: 13,
    fontFamily: fontsV2.bodySemi,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.sm,
  },
  posterRow: { paddingHorizontal: spacing.lg, gap: spacing.sm },
  posterCard: { width: 104 },
  poster: {
    width: 104,
    aspectRatio: 2 / 3,
    borderRadius: radius.thumb,
    backgroundColor: colors.surface,
  },
  posterFallback: { alignItems: 'center', justifyContent: 'center' },
  posterFallbackText: { color: colors.textMuted, fontSize: 22 },
  posterTitle: {
    color: colors.textPrimary,
    fontSize: 12,
    fontWeight: '500',
    marginTop: 6,
  },
  // 2열 격자 — 카드 2개 + gap 이 가로 패딩 안에 정확히 분할되도록 % 대신 flexBasis.
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: spacing.lg,
    columnGap: spacing.sm,
    rowGap: spacing.md,
  },
  themeCard: {
    flexBasis: '47%',
    flexGrow: 1,
    borderRadius: radius.toast,
  },
  themeImage: {
    width: '100%',
    aspectRatio: 16 / 10,
    borderRadius: radius.toast,
    backgroundColor: colors.surface,
  },
  themeImageFallback: { alignItems: 'center', justifyContent: 'center' },
  themeImageFallbackText: { color: colors.textMuted, fontSize: 24, fontWeight: '600' },
  rowPressed: { opacity: 0.7 },
  rowTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: '600', marginTop: 8 },
  rowSubtitle: { color: colors.textMeta, fontSize: 12, marginTop: 2 },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: spacing.lg,
  },
  // DESIGN.md States Empty: 아이콘 48 → 제목 15/600 → 설명 13 → CTA, 최대 폭 260
  emptyTitle: { color: colors.textPrimary, fontSize: 15, fontFamily: fontsV2.bodySemi, marginTop: spacing.md - 4 },
  emptyHint: { color: colors.textSecondary, fontSize: 13, textAlign: 'center', maxWidth: 260 },
  emptyCta: { marginTop: spacing.lg - 4 },
});
