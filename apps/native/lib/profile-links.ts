/**
 * 프로필 항목 → 기존 화면 연결 (2026-12-15, 제임스 1.2.0 피드백).
 *
 * - 저장 탭: 필터를 건 채 이동. mix-bridge 와 같은 우편함 방식 —
 *   setPendingSavedLink → router.navigate('/saved') → 저장 탭 focus 때 1회 consume.
 * - 상세 시트: 열어도 빈 시트인 작품 판정.
 */
import type { Recommendation, SavedItem } from './types';

export interface SavedLink {
  view: 'all' | 'watched' | 'archived';
  ott: string | null;
}

/** 저장 탭 '전체'에 보이는 작품 (아카이브 제외). 저장 탭 개수와 프로필 '저장한 작품' 숫자가 같이 쓴다. */
export function activeSaved(saved: SavedItem[], archivedIds: ReadonlySet<number>): SavedItem[] {
  return saved.filter((s) => !archivedIds.has(s.recommendation.tmdbId));
}

/**
 * 저장 탭에서 열 필터. '저장한 작품'은 늘 '전체' — 숫자가 아카이브를 빼고 세므로 목록도 같아야 한다.
 * 시청 리포트·OTT 는 해당 작품이 전부 아카이브에 있으면 아카이브 탭으로 (빈 화면 방지).
 */
export function savedLinkFor(
  target: 'saved' | 'watched' | { ott: string },
  saved: SavedItem[],
  archivedIds: readonly number[],
  reportedIds: readonly number[],
): SavedLink {
  if (target === 'saved') return { view: 'all', ott: null };
  const ott = typeof target === 'object' ? target.ott : null;
  const hits = saved.filter(({ recommendation: r }) =>
    ott
      ? r.providers.some((p) => p.name === ott)
      : reportedIds.includes(r.tmdbId),
  );
  const allArchived = hits.length > 0 && hits.every((s) => archivedIds.includes(s.recommendation.tmdbId));
  return { view: allArchived ? 'archived' : target === 'watched' ? 'watched' : 'all', ott };
}

let pending: SavedLink | null = null;

export function setPendingSavedLink(link: SavedLink): void {
  pending = link;
}

/** 1회 소비 — 다음에 탭바로 들어올 땐 사용자가 두고 간 필터 그대로. */
export function consumePendingSavedLink(): SavedLink | null {
  const p = pending;
  pending = null;
  return p;
}

/** 그림도 줄거리도 없으면 열어도 빈 시트 — 서버에서 채운 뒤에 연다. */
export function isDetailBlank(rec: Recommendation): boolean {
  return !rec.overview && !rec.posterUrl && !rec.backdrop;
}
