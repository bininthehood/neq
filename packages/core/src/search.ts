/**
 * Search UI — 순수 로직 (web/native 공용).
 *
 * D10 web SearchSheet 의 4 case 분기와 카테고리 그룹 빌드를 packages/core 로 추출.
 * web (`apps/web/src/components/discover/SearchSheet.tsx`) + native
 * (`apps/native/components/SearchSheet.tsx`) 가 동일 함수를 import 한다.
 *
 * 외부 의존 0. 단위 테스트 대상.
 */

import type { GroupedSearchResponse } from "./types";

// ─────────────────────────────────────────────────────
// State machine
// ─────────────────────────────────────────────────────

export type SearchUiState = "idle" | "loading" | "empty" | "error" | "ok";

export interface SearchUiInput {
  /** 사용자 입력 query (trim 안 된 raw) */
  query: string;
  /** fetch 진행 중 여부 */
  isFetching: boolean;
  /** 마지막 fetch 에러 */
  hasError: boolean;
  /** grouped 응답 (또는 null = 아직 응답 없음) */
  data: GroupedSearchResponse | null;
}

/**
 * 4 케이스 + idle 상태 분기 결정.
 *
 * 우선순위:
 *   1. query 비어있으면 → idle
 *   2. fetch 진행 중이면 → loading
 *   3. 에러 발생했으면 → error
 *   4. data 가 null (아직 응답 X — 음성 입력 중 등) → idle. 0건이라고 단정하지 않는다
 *   5. 모든 그룹 0건 → empty
 *   6. 그 외 → ok
 */
export function resolveSearchUiState(input: SearchUiInput): SearchUiState {
  const trimmed = input.query.trim();
  if (trimmed.length === 0) return "idle";
  if (input.isFetching) return "loading";
  if (input.hasError) return "error";
  if (!input.data) return "idle";
  const total =
    input.data.works.length +
    input.data.directors.length +
    input.data.actors.length;
  if (total === 0) return "empty";
  return "ok";
}

// ─────────────────────────────────────────────────────
// Category groups
// ─────────────────────────────────────────────────────

/**
 * 카테고리별 그룹 정의. 0건 그룹은 호출자가 필터링.
 */
export interface CategoryGroup {
  key: "works" | "directors" | "actors";
  label: string;
  count: number;
}

/**
 * grouped 응답 → 카테고리 헤더 메타 (count > 0 그룹만).
 */
export function buildCategoryGroups(
  data: GroupedSearchResponse,
): CategoryGroup[] {
  const groups: CategoryGroup[] = [
    { key: "works", label: "작품", count: data.works.length },
    { key: "directors", label: "감독", count: data.directors.length },
    { key: "actors", label: "배우", count: data.actors.length },
  ];
  return groups.filter((g) => g.count > 0);
}

// ─────────────────────────────────────────────────────
// 디바운스
// ─────────────────────────────────────────────────────

/** 디바운스 ms — UI/테스트 모두 동일 상수 사용. */
export const SEARCH_DEBOUNCE_MS = 200;

// ─────────────────────────────────────────────────────
// 검색 요청 (온보딩·검색 시트 공용)
// ─────────────────────────────────────────────────────

/** 응답이 이만큼 안 오면 실패로 본다 — 무한 로딩 방지. */
export const TITLE_SEARCH_LIMIT_MS = 8000;

export type SearchFailure =
  | { reason: "http_error"; status: number }
  | { reason: "network_error" | "timeout" };

/** 웹 실패 화면의 둘째 줄. 네이티브는 lib/load-error 가 같은 문구를 낸다. */
export function searchFailureHint(reason: SearchFailure["reason"] | undefined): string {
  return reason === "network_error" || reason === "timeout"
    ? "인터넷 연결을 확인하고 다시 시도해 주세요"
    : "잠시 후 다시 시도해 주세요";
}

export type SearchOutcome<T> =
  | { data: T; failure: null }
  | { data: null; failure: SearchFailure };

/**
 * `/api/search` 호출 — 실패와 '결과 0건'을 구분해 돌려준다 (던지지 않음).
 * 새 입력으로 취소한 요청도 실패로 나오므로, 호출자는 자기 controller 가 최신인지 먼저 본다.
 */
async function requestSearch<T>(
  baseUrl: string,
  query: string,
  suffix: string,
  isValid: (body: unknown) => boolean,
  controller: AbortController,
): Promise<SearchOutcome<T>> {
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, TITLE_SEARCH_LIMIT_MS);
  try {
    // encodeURIComponent 는 반쪽 이모지에서 던진다 — try 안에 둔다
    const res = await fetch(`${baseUrl}/api/search?q=${encodeURIComponent(query)}${suffix}`, { signal: controller.signal });
    if (!res.ok) return { data: null, failure: { reason: "http_error", status: res.status } };
    const body: unknown = await res.json();
    if (!isValid(body)) throw new Error("unexpected search response");
    return { data: body as T, failure: null };
  } catch {
    return { data: null, failure: { reason: timedOut ? "timeout" : "network_error" } };
  } finally {
    clearTimeout(timer);
  }
}

/** 온보딩 — 작품 배열. */
export function fetchTitleSearch<T>(baseUrl: string, query: string, controller: AbortController) {
  return requestSearch<T[]>(baseUrl, query, "", Array.isArray, controller);
}

/** 검색 시트 — 작품·감독·배우 묶음. */
export function fetchGroupedSearch(baseUrl: string, query: string, controller: AbortController) {
  return requestSearch<GroupedSearchResponse>(
    baseUrl,
    query,
    "&grouped=1",
    (body) => {
      const b = body as Partial<GroupedSearchResponse> | null;
      return Array.isArray(b?.works) && Array.isArray(b?.directors) && Array.isArray(b?.actors);
    },
    controller,
  );
}
