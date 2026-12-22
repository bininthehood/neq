import { NextResponse } from "next/server";
import type { RelatedWork } from "@neq/core";
import { getTrending, posterUrl } from "@/lib/tmdb";

const TMDB_API_KEY = process.env.TMDB_API_KEY!;
const BASE = "https://api.themoviedb.org/3";

interface TMDBItem {
  id: number;
  title?: string;
  name?: string;
  poster_path?: string | null;
  vote_count?: number;
  release_date?: string;
  first_air_date?: string;
}

// 장르 ID → 다양한 취향 커버
const GENRE_POOLS: { type: "movie" | "tv"; genre: number; label: string }[] = [
  { type: "movie", genre: 28, label: "액션" },
  { type: "movie", genre: 35, label: "코미디" },
  { type: "movie", genre: 18, label: "드라마" },
  { type: "movie", genre: 878, label: "SF" },
  { type: "movie", genre: 16, label: "애니메이션" },
  { type: "movie", genre: 53, label: "스릴러" },
  { type: "movie", genre: 10749, label: "로맨스" },
  { type: "movie", genre: 99, label: "다큐멘터리" },
  { type: "tv", genre: 18, label: "TV드라마" },
  { type: "tv", genre: 16, label: "TV애니" },
  { type: "tv", genre: 80, label: "범죄" },
  { type: "tv", genre: 10765, label: "SF&판타지" },
];

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * 네이티브 큐 탭 "시작 테마" (2026-12-21) — `?list=week|short|top` → RelatedWork[] (mediaType 포함).
 * 파라미터 없으면 아래 장르 풀 응답 (온보딩·cold start). 이쪽도 mediaType 포함.
 * short = TMDB TV type 2(미니시리즈), short/top 은 KR 구독(flatrate) 가용만.
 */
const LISTS: Record<string, { mediaType: "movie" | "tv"; query: string }> = {
  short: { mediaType: "tv", query: "discover/tv?sort_by=popularity.desc&with_type=2&vote_count.gte=50" },
  top: { mediaType: "movie", query: "discover/movie?sort_by=vote_average.desc&vote_count.gte=1000" },
};
const LIST_CACHE = { "Cache-Control": "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400" };

function toWork(r: TMDBItem, mediaType: "movie" | "tv"): RelatedWork {
  return {
    id: r.id,
    title: r.title ?? r.name ?? "",
    posterUrl: posterUrl(r.poster_path ?? null, "w200"),
    year: (r.release_date ?? r.first_air_date ?? "").slice(0, 4),
    mediaType,
  };
}

/** 두 페이지 중 하나라도 비면(실패·타임아웃) complete=false → CDN 캐시 안 함. */
async function themeList(list: string): Promise<{ works: RelatedWork[]; complete: boolean } | null> {
  if (list === "week") {
    const pages = await Promise.all([getTrending("week", 1), getTrending("week", 2)]);
    return {
      works: pages.flat().filter((r) => r.poster_path).map((r) => toWork(r, r.media_type)),
      complete: pages.every((p) => p.length > 0),
    };
  }
  if (!Object.hasOwn(LISTS, list)) return null; // ?list=toString 같은 프로토타입 키 차단
  const def = LISTS[list];
  const pages = await Promise.all(
    [1, 2].map(async (page) => {
      const res = await fetch(
        `${BASE}/${def.query}&api_key=${TMDB_API_KEY}&language=ko-KR&watch_region=KR&with_watch_monetization_types=flatrate&page=${page}`,
        { signal: AbortSignal.timeout(5000) },
      );
      if (!res.ok) return [];
      return ((await res.json()).results ?? []) as TMDBItem[];
    }),
  );
  return {
    works: pages.flat().filter((r) => r.poster_path).map((r) => toWork(r, def.mediaType)),
    complete: pages.every((p) => p.length > 0),
  };
}

export async function GET(req: Request) {
  const list = new URL(req.url).searchParams.get("list");
  if (list) {
    try {
      const result = await themeList(list);
      if (!result) return NextResponse.json({ error: "unknown list" }, { status: 400 });
      return NextResponse.json(result.works, {
        headers: result.complete ? LIST_CACHE : { "Cache-Control": "no-store" },
      });
    } catch {
      return NextResponse.json([], { headers: { "Cache-Control": "no-store" } });
    }
  }

  // 랜덤으로 6개 장르 풀 선택
  const pools = shuffle(GENRE_POOLS).slice(0, 6);

  // 각 장르에서 랜덤 페이지의 인기작 2개씩 가져오기
  const fetches = pools.map(async (pool) => {
    const page = Math.floor(Math.random() * 5) + 1; // 1-5 페이지 랜덤
    const endpoint = pool.type === "tv" ? "discover/tv" : "discover/movie";
    const res = await fetch(
      `${BASE}/${endpoint}?api_key=${TMDB_API_KEY}&language=ko-KR&sort_by=vote_count.desc&vote_average.gte=6.5&with_genres=${pool.genre}&page=${page}`
    );
    const data = await res.json();
    const results: TMDBItem[] = (data.results ?? []).filter(
      (r: TMDBItem) => r.poster_path && (r.vote_count ?? 0) > 100
    );
    // 이 장르에서 랜덤 2개
    return shuffle(results).slice(0, 2).map((r: TMDBItem) => ({
      id: r.id,
      title: r.title ?? r.name,
      posterUrl: posterUrl(r.poster_path ?? null, "w200"),
      year: (r.release_date ?? r.first_air_date ?? "").slice(0, 4),
      mediaType: pool.type, // 앱 cold start 카드가 TV 를 movie 로 잘못 링크하지 않도록
    }));
  });

  const allResults = await Promise.all(fetches);
  const items = shuffle(allResults.flat()).slice(0, 12);

  // 중복 제거
  const seen = new Set<number>();
  const unique = items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });

  return NextResponse.json(unique);
}
