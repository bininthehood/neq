/**
 * 프론트엔드 공용 API 클라이언트.
 * baseUrl을 인자로 받아 웹/네이티브 환경 차이를 흡수한다.
 */
import type {
  Recommendation,
  RecommendFilter,
  SearchResult,
  WatchFeedback,
} from './types';

export interface RecommendRequest {
  favorites?: string[];
  filter?: RecommendFilter;
  feedback?: WatchFeedback;
  exclude?: string[];
  excludeIds?: number[];
  /**
   * 저장한 작품의 TMDB id — 취향벡터(retrieval)에 합산해 "저장할수록 추천이
   * 그쪽으로 이동". LLM 프롬프트/모드엔 영향 없음. 서버가 최대 50개로 캡.
   */
  savedTmdbIds?: number[];
  /**
   * "관심 없음" 영구 숨김 — `movie:123` / `tv:123`, 최근 숨김부터. 서버가 형식 검증 후 500개로 캡하고
   * 카드 내보내기 직전에 거른다 (PR #55). 그 서버가 배포되기 전엔 무시되며, 앱이 한 번 더 거른다.
   */
  hiddenKeys?: string[];
  /** 저장한 작품 총 개수 — 모드 판정(탐색/혼합/개인화)에 signal로 사용 */
  savedCount?: number;
  /** 온보딩에서 선택한 초기 취향 작품 수 — 모드 판정 signal */
  onboardingCount?: number;
  /**
   * Cold Start V2 (P0-2) — 장르 칩 멀티 선택 (LLM 강한 신호로 사용).
   * 서버는 NEXT_PUBLIC_TASTE_GENRES_ENABLED flag OFF 시 무시한다.
   */
  tasteGenres?: string[];
  /**
   * Cold Start V2 (P0-2) — 구독 OTT provider id (LLM 약한 신호 — 가중치).
   * 서버는 NEXT_PUBLIC_OTT_WEAK_SIGNAL flag OFF 시 무시한다.
   */
  subscribedOtt?: number[];
  /**
   * 취향 요약 한 줄 — 서버가 LLM 프롬프트 [취향 요약] 블록에 넣는다 (route.ts 검증, 저장 없음).
   * 앱: 기기 안 취향 풀의 확신 있는 결 (2026-12-22 항목 258).
   */
  tasteSummary?: string;
}

export function createApiClient(baseUrl: string) {
  async function fetchRecommendations(
    body: RecommendRequest = {},
    signal?: AbortSignal,
  ): Promise<Recommendation[]> {
    const res = await fetch(`${baseUrl}/api/recommend`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`추천 요청 실패 (${res.status}) ${text.slice(0, 200)}`);
    }

    const data = (await res.json()) as { recommendations: Recommendation[] };
    return data.recommendations ?? [];
  }

  async function searchTMDB(query: string, signal?: AbortSignal): Promise<SearchResult[]> {
    if (!query.trim()) return [];
    const url = `${baseUrl}/api/search?q=${encodeURIComponent(query)}`;
    const res = await fetch(url, { signal });
    if (!res.ok) throw new Error(`검색 실패 (${res.status})`);
    return (await res.json()) as SearchResult[];
  }

  return { fetchRecommendations, searchTMDB };
}

export type ApiClient = ReturnType<typeof createApiClient>;
