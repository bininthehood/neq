/**
 * Seeded Mix 2차 (2026-07-08) — Mix 탭 테마 제안 순수 헬퍼.
 *
 * 데이터 소스는 전부 로컬 (saved + persona tasteGenres) — 신규 API 0.
 * 각 테마는 "seed 작품" 으로 귀결되어 기존 seeded mix (related 기반 덱 주입) 를
 * 재사용한다. 장르/감독 테마는 해당 조건의 최신 저장작을 seed 로 쓰는 근사 —
 * 장르 전용 후보 검색(디스커버리 API)은 범위 밖 후속 과제.
 */
import { getGenreLabels, koreanNameOrNull, TMDB_GENRE_NAMES_KO } from '@neq/core';
import type { Recommendation, RelatedWork, SavedItem } from './types';
import { dedupeMixItems } from './mix-utils';

export type MixThemeKind = 'recent_saved' | 'genre' | 'director' | 'start';

export interface MixTheme {
  kind: MixThemeKind;
  /** 표시 제목 — 예: "인셉션 큐" / "스릴러 큐" / "봉준호 큐" */
  title: string;
  /** 장르 테마 전용 — TMDB 장르 id. 하이브리드 후보(genre-top mirror API) 조회 키. */
  genreId?: number;
  /**
   * 보조 설명 — 예: "최근 저장작" / "저장작 3편".
   * 기반 작품명은 노출하지 않음 (사용자 피드백 2026-07-08 — 알고리즘 개선 여지를
   * 위해 seed 작품은 내부 정보로만 유지).
   */
  subtitle: string;
  /** 믹스 seed (기존 seeded mix 로 연결) — UI 비노출, 내부용 */
  seed: Recommendation;
  /**
   * 카드 이미지 — 장르: seed 작품 스틸컷(backdrop, 없으면 poster),
   * 감독: 프로필 사진 (없으면 null → 이니셜 fallback), 최근 저장작: poster.
   */
  imageUrl: string | null;
  /** 시작 테마 전용 — 큐 후보 목록 (related 대신 이 목록을 그대로 큐로 씀). */
  items?: RelatedWork[];
}

/** 로컬 날짜 번호 — 하루 안에서는 같고 자정(기기 시간대)에 1 증가. 회전 기준. */
export function localDayIndex(now: number = Date.now()): number {
  return Math.floor((now - new Date(now).getTimezoneOffset() * 60_000) / 86_400_000);
}

/** 날짜 기준 회전 — list 를 (day % len) 칸 돌린 사본. */
export function rotateByDay<T>(list: T[], day: number): T[] {
  if (list.length === 0) return [];
  const k = ((day % list.length) + list.length) % list.length;
  return [...list.slice(k), ...list.slice(0, k)];
}

export const MIX_THEME_RECENT_MAX = 6;
export const MIX_THEME_GENRE_MAX = 6;
export const MIX_THEME_DIRECTOR_MAX = 4;

/** savedAt desc 정렬 사본 (원본 불변). */
function byRecency(saved: SavedItem[]): SavedItem[] {
  return saved.slice().sort((a, b) => b.savedAt - a.savedAt);
}

/** 최근 저장작 seed 테마 — 상위 N. */
export function buildRecentSavedThemes(saved: SavedItem[], max = MIX_THEME_RECENT_MAX): MixTheme[] {
  return byRecency(saved)
    .slice(0, max)
    .map((s) => ({
      kind: 'recent_saved' as const,
      title: `${s.recommendation.title} 큐`,
      subtitle: '최근 저장작',
      seed: s.recommendation,
      imageUrl: s.recommendation.posterUrl,
    }));
}

/**
 * 장르 테마 — 저장작 genres 빈도 상위 순. seed = 해당 장르 최신 저장작.
 * tasteGenres(온보딩 취향 장르)는 slug 라 TMDB id 매핑이 없어 사용하지 않음 —
 * 저장작의 실제 genres(number[]) 만 사용 (미보유 저장분은 skip).
 */
export function buildGenreThemes(
  saved: SavedItem[],
  max = MIX_THEME_GENRE_MAX,
  now: number = Date.now(),
): MixTheme[] {
  // 2026-12-21 — seed 를 "최신 저장작 고정" 대신 그 장르 저장작 중 날짜로 회전 (하루 안에서는 같음).
  const day = localDayIndex(now);
  const recent = byRecency(saved);
  const itemsByGenre = new Map<number, SavedItem[]>();
  for (const s of recent) {
    for (const g of s.recommendation.genres ?? []) {
      if (!(g in TMDB_GENRE_NAMES_KO)) continue; // 미매핑 id 잡음 제거
      const list = itemsByGenre.get(g);
      if (list) list.push(s);
      else itemsByGenre.set(g, [s]); // recency 순 유지
    }
  }
  // seed 분산 — 인접 테마가 같은 최신 저장작을 공유하면 이미지/후보가 반복되므로
  // 이미 쓰인 seed 는 피해 그 장르의 다음 최신작 선택 (전부 겹치면 최신작 유지).
  const usedSeeds = new Set<string>();
  return [...itemsByGenre.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, max)
    .map(([genreId, items]) => {
      const rotated = rotateByDay(items, day);
      const seedItem =
        rotated.find(
          (s) => !usedSeeds.has(`${s.recommendation.type}:${s.recommendation.tmdbId}`),
        ) ?? rotated[0];
      usedSeeds.add(`${seedItem.recommendation.type}:${seedItem.recommendation.tmdbId}`);
      return {
        kind: 'genre' as const,
        title: `${getGenreLabels([genreId])[0]} 큐`,
        genreId,
        subtitle: `저장작 ${items.length}편`,
        seed: seedItem.recommendation,
        imageUrl: seedItem.recommendation.backdrop ?? seedItem.recommendation.posterUrl,
      };
    });
}

/** 감독 테마 — director 보유 저장작을 감독별 그룹, 작품 수 desc. seed = 그 감독 최신 저장작. */
export function buildDirectorThemes(saved: SavedItem[], max = MIX_THEME_DIRECTOR_MAX): MixTheme[] {
  const recent = byRecency(saved);
  // 묶음 키 = 인물 id(있으면) — 같은 감독이 저장분마다 'Christopher Nolan'/'크리스토퍼 놀란' 으로 섞여도 한 테마.
  // directorMember 없는 옛 저장분도 같은 표기의 다른 저장분에서 id 를 빌려 같은 묶음으로.
  const idByName = new Map<string, number>();
  for (const s of recent) {
    const { director: d, directorMember: m } = s.recommendation;
    if (d && m?.tmdbId && !idByName.has(d)) idByName.set(d, m.tmdbId);
  }
  const groups = new Map<string, { n: number; seed: SavedItem; name: string | null; profile: string | null }>();
  for (const s of recent) {
    const d = s.recommendation.director;
    if (!d) continue;
    const id = s.recommendation.directorMember?.tmdbId ?? idByName.get(d);
    const key = id ? `id:${id}` : `name:${d}`;
    const g = groups.get(key) ?? { n: 0, seed: s, name: null, profile: null };
    g.n++;
    g.name ??= koreanNameOrNull(d);
    // 프로필 사진 — 최신작에 없어도 그 감독의 다른 저장작에서 확보 (5/7 보유 실측).
    g.profile ??= s.recommendation.directorMember?.profileUrl ?? null;
    groups.set(key, g);
  }
  return [...groups.values()]
    .sort((a, b) => b.n - a.n)
    .slice(0, max)
    .map((g) => ({
      kind: 'director' as const,
      // 한글 이름이 없으면 이름 없는 문구 (2026-12-21 제임스 결정 — 영문·원문 숨김). 구분은 프로필 사진.
      title: g.name ? `${g.name} 큐` : '이 감독 큐',
      subtitle: `저장작 ${g.n}편`,
      seed: g.seed.recommendation,
      imageUrl: g.profile,
    }));
}

/**
 * 시작 테마 (2026-12-21, 백로그 1.2.0 #1) — 저장 0개여도 쓰는 테마. 목록은 /api/trending?list=.
 * 목록을 날짜로 돌려 표지·큐 순서가 날마다 바뀜.
 */
export const START_THEMES = [
  { list: 'week', title: '이번 주 인기 큐', subtitle: '이번 주 많이 본 작품' },
  { list: 'short', title: '짧은 시리즈 큐', subtitle: '금방 끝나는 시리즈' },
  { list: 'top', title: '평점 높은 영화 큐', subtitle: '평이 좋은 영화' },
] as const;

export function buildStartTheme(
  def: (typeof START_THEMES)[number],
  items: unknown,
  now: number = Date.now(),
): MixTheme | null {
  if (!Array.isArray(items)) return null;
  // mediaType 없는 항목(옛 서버 응답) 은 hydrate 가 틀리므로 버림 → 전부 없으면 테마 숨김.
  // 서버가 TMDB 두 페이지를 붙여서 순위가 바뀌면 같은 작품이 두 번 올 수 있음 → dedupe.
  const valid = dedupeMixItems(
    (items as RelatedWork[]).filter(
      (w) => w && typeof w.id === 'number' && (w.mediaType === 'movie' || w.mediaType === 'tv'),
    ),
  );
  if (valid.length === 0) return null;
  const rotated = rotateByDay(valid, localDayIndex(now));
  const first = rotated[0];
  return {
    kind: 'start',
    title: def.title,
    subtitle: def.subtitle,
    seed: workToSeed(first),
    imageUrl: first.posterUrl,
    items: rotated,
  };
}

/** 시작 테마 seed — 계측·큐 상태용 최소 Recommendation (related 조회엔 안 씀). */
function workToSeed(w: RelatedWork): Recommendation {
  return {
    title: w.title,
    titleEn: w.title,
    type: w.mediaType === 'movie' ? 'movie' : 'series',
    reason: '',
    tmdbId: w.id,
    posterUrl: w.posterUrl,
    rating: 0,
    date: w.year,
    overview: '',
    providers: [],
    watchLink: null,
    director: null,
    cast: [],
    runtime: null,
    seasons: null,
    country: [],
    backdrop: null,
  };
}

/**
 * 큐 시작 제외 키 — 저장작 + 최근 본 카드(recHistory 활성 id) (+ seed).
 * recHistory id 는 mediaType 이 없어 movie/tv 양쪽 키로 넣음 (충돌 시 과잉 제외 — 재노출 방지 우선).
 */
export function buildQueueExcludeKeys(
  saved: SavedItem[],
  historyIds: Iterable<number>,
  seed?: Recommendation,
): Set<string> {
  const ex = new Set<string>();
  for (const s of saved) {
    ex.add(`${s.recommendation.type === 'movie' ? 'movie' : 'tv'}:${s.recommendation.tmdbId}`);
  }
  for (const id of historyIds) {
    ex.add(`movie:${id}`);
    ex.add(`tv:${id}`);
  }
  if (seed) ex.add(`${seed.type === 'movie' ? 'movie' : 'tv'}:${seed.tmdbId}`);
  return ex;
}

/** 제외 적용 — 전부 빠지면 원래 목록 (빈 큐 즉시 종료 방지). */
export function excludeOrFallback(items: RelatedWork[], exclude: Set<string>): RelatedWork[] {
  const filtered = items.filter((w) => !exclude.has(`${w.mediaType}:${w.id}`));
  return filtered.length > 0 ? filtered : items;
}
