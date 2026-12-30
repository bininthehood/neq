import { useEffect, useRef, useState } from 'react';
import { View, ScrollView, Pressable, StyleSheet, Keyboard, useWindowDimensions } from 'react-native';
import { Text, TextInput, type TextInputHandle } from '../Text';
import { Image } from 'expo-image';
import { fetchTitleSearch } from '@neq/core';
import { prefetchPosters } from '../../lib/image-prefetch';
import { Button } from '../Button';
import { IconClose, IconRefresh } from '../Icons';
import ApertureBreathLoader from '../feedback/ApertureBreathLoader';
import { env } from '../../lib/env';
import { track } from '../../lib/analytics';
import { loadErrorMessage } from '../../lib/load-error';
import { interleaveGrid, GRID_SIZE, type PickItem } from '../../lib/onboarding';
import { colors, spacing, radius, fontSizePx, fontsV2, MAX_FONT_SCALE } from '../../lib/tokens';

export type { PickItem };

/**
 * 1.2.0 첫 실행 '재밌게 본 작품 3편 고르기' — 한 화면 (제임스 결정 2026-12-14,
 * 근거 ~/.orca/bots/neq/reports/onboarding-debate/synthesis.md).
 *
 * - 그리드 = KR 구독 OTT 에 있는 인기작(mirror `genre-top`, popularity 순)을 장르 6개에서 섞어 30편.
 * - 0~3편. '건너뛰기'는 항상 보인다. 고르기만 하고 저장·시드는 화면(app/onboarding/index.tsx)이 한다.
 * - 옛 V2 Step 4(장르별 캐러셀, 3~5편 필수)를 이 화면으로 바꿨다. 옛 흐름은 되살리지 않는다.
 */

const MAX_PICKS = 3;
// 드라마·코미디·범죄·애니메이션·로맨스·액션 — 영화/TV 장르 id 가 같은 것 위주 (genre-top 은 둘 다 찾는다)
const GRID_GENRES = [18, 35, 80, 16, 10749, 28];
const PER_GENRE = 8;
const GRID_FETCH_LIMIT_MS = 5000;
const COL_GAP = 8;
const SIDE = 16;

const keyOf = (w: PickItem) => `${w.mediaType}:${w.id}`;

interface Props {
  /**
   * 'repick' = 프로필 '취향 다시 설정'(app/onboarding/index.tsx ?mode=repick). onboarding_* 이벤트를 쏘지 않고
   * (첫 실행 지표 오염 방지 — 시작·완료는 화면이 taste_repick_* 로) 문구만 바꾼다.
   */
  mode?: 'onboarding' | 'repick';
  onDone: (picked: PickItem[], durationMs: number) => void;
  /** 고르던 게 있어도 건너뛰면 버린다 (0편 통과). */
  onSkip: (durationMs: number, selectedCount: number) => void;
}

export default function OnboardingStepFavorites({ mode = 'onboarding', onDone, onSkip }: Props) {
  const repick = mode === 'repick';
  const { width } = useWindowDimensions();
  const posterW = Math.floor((width - SIDE * 2 - COL_GAP * 2) / 3);
  const shownAtRef = useRef(0);

  const [grid, setGrid] = useState<PickItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0); // '다시 시도' 횟수 — 바뀌면 목록을 다시 받는다
  const [selected, setSelected] = useState<PickItem[]>([]);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PickItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null); // 실패 안내 문구 — null 이면 정상
  const searchAbortRef = useRef<AbortController | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchInputRef = useRef<TextInputHandle>(null);

  useEffect(() => {
    shownAtRef.current = Date.now();
    if (!repick) track('onboarding_grid_shown');
  }, [repick]);

  useEffect(() => {
    let cancelled = false;
    // 한 장르가 매달려도 나머지로 그린다 — 첫 화면 무한 로딩 방지
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), GRID_FETCH_LIMIT_MS);
    (async () => {
      const lists = await Promise.all(
        GRID_GENRES.map(async (g) => {
          try {
            const res = await fetch(`${env.API_BASE_URL}/api/tmdb/genre-top?genre=${g}&limit=${PER_GENRE}`, { signal: ac.signal });
            if (!res.ok) return [];
            const data = await res.json();
            return Array.isArray(data) ? (data as PickItem[]) : [];
          } catch {
            return [];
          }
        }),
      );
      clearTimeout(timer);
      if (cancelled) return;
      const items = interleaveGrid(lists);
      prefetchPosters(items.map((it) => it.posterUrl), GRID_SIZE);
      setGrid(items);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      ac.abort();
    };
  }, [attempt]);

  const retry = () => {
    setLoading(true);
    setAttempt((n) => n + 1);
  };

  const search = async (q: string) => {
    const ac = new AbortController();
    searchAbortRef.current = ac;
    setSearching(true);
    setSearchError(null);
    const { items, failure } = await fetchTitleSearch<PickItem>(env.API_BASE_URL, q, ac);
    if (searchAbortRef.current !== ac) return; // 새 입력·화면 이탈로 버린 요청
    setResults((items ?? []).filter((w) => w.posterUrl));
    if (failure) {
      setSearchError(loadErrorMessage(failure.reason));
      if (!repick) track('onboarding_search_failed', failure);
    }
    setSearching(false);
  };

  const cancelSearch = () => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    searchAbortRef.current?.abort();
    searchAbortRef.current = null;
  };
  useEffect(() => cancelSearch, []);

  const handleInput = (value: string) => {
    setQuery(value);
    cancelSearch();
    setSearchError(null);
    setResults([]);
    const hasQuery = value.trim().length > 0;
    setSearching(hasQuery); // 기다리는 300ms 에 '찾는 작품이 없어요'가 비치지 않게
    if (hasQuery) debounceRef.current = setTimeout(() => search(value), 300);
  };

  const toggle = (item: PickItem) => {
    Keyboard.dismiss(); // 검색해서 고르면 키보드 뒤의 시작 버튼이 보이게
    const isOn = selected.some((s) => keyOf(s) === keyOf(item));
    if (isOn) {
      setSelected(selected.filter((s) => keyOf(s) !== keyOf(item)));
      return;
    }
    if (selected.length >= MAX_PICKS) return;
    if (!repick) track('onboarding_favorite_added', { total: selected.length + 1, tmdb_id: item.id, source: showSearch ? 'search' : 'grid' });
    setSelected([...selected, item]);
  };

  const elapsed = () => Date.now() - shownAtRef.current;
  const showSearch = query.trim().length > 0;
  const list = showSearch ? results : grid;
  const ctaLabel =
    selected.length === 0 ? '재밌게 본 작품을 눌러 주세요' : `${selected.length}편으로 ${repick ? '다시 설정하기' : '시작하기'}`;
  const skipLabel = repick ? '닫기' : '건너뛰기';

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE.title}>재밌게 본 작품을{'\n'}골라 주세요</Text>
          <Text style={styles.subtitle} maxFontSizeMultiplier={MAX_FONT_SCALE.body}>{repick ? '3편까지 · 다음 추천부터 고른 작품을 따라가요' : '3편까지 · 고른 작품으로 첫 추천을 골라요'}</Text>
        </View>
        <Pressable
          onPress={() => onSkip(elapsed(), selected.length)}
          hitSlop={8}
          style={styles.skip}
          accessibilityRole="button"
          accessibilityLabel={skipLabel}
        >
          <Text style={styles.skipText} maxFontSizeMultiplier={MAX_FONT_SCALE.body}>{skipLabel}</Text>
        </Pressable>
      </View>

      <View style={styles.searchInputWrap}>
        <TextInput
          ref={searchInputRef}
          value={query}
          onChangeText={handleInput}
          placeholder="작품 검색"
          placeholderTextColor={colors.textMuted}
          style={styles.searchInput}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          maxFontSizeMultiplier={MAX_FONT_SCALE.body}
        />
        {query.length > 0 && (
          <Pressable
            onPress={() => {
              handleInput('');
              searchInputRef.current?.focus();
            }}
            hitSlop={10}
            accessibilityLabel="검색어 지우기"
            accessibilityRole="button"
            style={styles.searchClear}
          >
            <IconClose size={14} color={colors.textMuted} />
          </Pressable>
        )}
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.gridWrap}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        {(loading && !showSearch) || searching ? (
          <View style={styles.loader}>
            <ApertureBreathLoader size={44} />
          </View>
        ) : showSearch && searchError ? (
          <View style={styles.error} accessibilityLiveRegion="polite">
            <IconRefresh size={48} color={colors.danger} />
            <Text style={styles.errorTitle} maxFontSizeMultiplier={MAX_FONT_SCALE.body}>검색이 안 됐어요</Text>
            <Text style={styles.errorHint} maxFontSizeMultiplier={MAX_FONT_SCALE.body}>{searchError}</Text>
            <Button label="다시 시도" onPress={() => search(query)} maxFontSizeMultiplier={MAX_FONT_SCALE.body} containerStyle={styles.errorCta} />
          </View>
        ) : list.length === 0 && showSearch ? (
          <Text style={styles.empty} maxFontSizeMultiplier={MAX_FONT_SCALE.body}>찾는 작품이 없어요</Text>
        ) : list.length === 0 ? (
          // DESIGN.md Error — 발견 화면 오류와 같은 구조
          <View style={styles.error}>
            <IconRefresh size={48} color={colors.danger} />
            <Text style={styles.errorTitle} maxFontSizeMultiplier={MAX_FONT_SCALE.body}>목록을 못 불러왔어요</Text>
            <Text style={styles.errorHint} maxFontSizeMultiplier={MAX_FONT_SCALE.body}>작품을 검색하거나 건너뛰어도 돼요</Text>
            <Button label="다시 시도" onPress={retry} maxFontSizeMultiplier={MAX_FONT_SCALE.body} containerStyle={styles.errorCta} />
          </View>
        ) : (
          // Saved 와 같은 3열 비대칭(가운데 열 14 내림) — 균일 그리드 금지 (DESIGN.md anti-slop #3)
          <View style={styles.cols}>
            {[0, 1, 2].map((col) => (
              <View key={col} style={{ width: posterW, gap: COL_GAP, marginTop: col === 1 ? 14 : 0 }}>
                {list
                  .filter((_, i) => i % 3 === col)
                  .map((item) => {
                    const order = selected.findIndex((s) => keyOf(s) === keyOf(item));
                    const on = order >= 0;
                    return (
                      <Pressable
                        key={keyOf(item)}
                        onPress={() => toggle(item)}
                        accessibilityRole="button"
                        accessibilityLabel={`${item.title}${on ? ' 선택됨' : ''}`}
                        accessibilityState={{ selected: on }}
                        testID={`pick-${item.mediaType}-${item.id}`}
                      >
                        <View style={[styles.poster, { width: posterW, height: Math.round(posterW * 1.5) }, on && styles.posterOn]}>
                          <Image
                            source={{ uri: item.posterUrl ?? undefined }}
                            style={StyleSheet.absoluteFill}
                            contentFit="cover"
                            transition={150}
                            cachePolicy="memory-disk"
                            recyclingKey={item.posterUrl ?? undefined}
                          />
                          {on && (
                            <View style={styles.badge}>
                              <Text style={styles.badgeText} maxFontSizeMultiplier={MAX_FONT_SCALE.title}>{order + 1}</Text>
                            </View>
                          )}
                        </View>
                        <Text numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.body} style={[styles.posterTitle, on && styles.posterTitleOn]}>
                          {item.title}
                        </Text>
                      </Pressable>
                    );
                  })}
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      <View style={styles.footer}>
        <Pressable
          onPress={() => onDone(selected, elapsed())}
          disabled={selected.length === 0}
          style={[styles.cta, selected.length > 0 ? styles.ctaActive : styles.ctaDisabled]}
          accessibilityRole="button"
          accessibilityLabel={ctaLabel}
          accessibilityState={{ disabled: selected.length === 0 }}
        >
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE.body} style={[styles.ctaText, selected.length > 0 ? styles.ctaTextActive : styles.ctaTextDisabled]}>
            {ctaLabel}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: 20, paddingTop: spacing.md, gap: spacing.sm },
  title: { color: colors.textPrimary, fontSize: 26, fontFamily: fontsV2.title, letterSpacing: -0.8, lineHeight: 32 },
  subtitle: { color: colors.textSecondary, fontSize: fontSizePx.sm, lineHeight: 20, marginTop: spacing.xs },
  skip: { minHeight: 44, minWidth: 44, paddingHorizontal: spacing.xs, alignItems: 'center', justifyContent: 'center' },
  skipText: { color: colors.textSecondary, fontSize: fontSizePx.sm, fontFamily: fontsV2.bodySemi },

  searchInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.full,
    paddingRight: spacing.sm,
    marginHorizontal: 20,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  searchInput: { flex: 1, color: colors.textPrimary, paddingHorizontal: spacing.md, paddingVertical: 12, fontSize: fontSizePx.base },
  searchClear: { paddingHorizontal: 6, paddingVertical: 4 },

  gridWrap: { paddingHorizontal: SIDE, paddingTop: spacing.xs, paddingBottom: spacing.lg },
  cols: { flexDirection: 'row', gap: COL_GAP, alignItems: 'flex-start' },
  loader: { alignItems: 'center', marginTop: spacing.xl },
  empty: { color: colors.textMeta, fontSize: fontSizePx.sm, textAlign: 'center', marginTop: spacing.xl, paddingHorizontal: spacing.lg },
  error: { alignItems: 'center', alignSelf: 'center', maxWidth: 260, marginTop: spacing.xl },
  errorTitle: { color: colors.textPrimary, fontSize: 15, fontFamily: fontsV2.bodySemi, textAlign: 'center', marginTop: spacing.md },
  errorHint: { color: colors.textMeta, fontSize: 13, textAlign: 'center', marginTop: 4 },
  errorCta: { marginTop: spacing.lg },
  poster: { borderRadius: radius.thumb, overflow: 'hidden', backgroundColor: colors.surface },
  // 선택 링 — DESIGN.md 가 남기는 선 (포스터 썸네일 선택 표시)
  posterOn: { borderWidth: 2, borderColor: colors.lime },
  badge: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.lime,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: colors.textInverse, fontSize: 12, fontFamily: fontsV2.dataMedium },
  posterTitle: { color: colors.textMeta, fontSize: fontSizePx.xs, marginTop: 4 },
  posterTitleOn: { color: colors.textPrimary },

  footer: { paddingHorizontal: spacing.md, paddingBottom: spacing.md, paddingTop: spacing.sm },
  cta: { paddingVertical: 14, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', minHeight: 48 },
  ctaActive: { backgroundColor: colors.lime },
  ctaDisabled: { backgroundColor: colors.surface },
  ctaText: { fontSize: fontSizePx.base, fontFamily: fontsV2.bodySemi },
  ctaTextActive: { color: colors.textInverse },
  ctaTextDisabled: { color: colors.textMeta },
});
