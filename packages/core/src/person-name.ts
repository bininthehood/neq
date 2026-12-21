/**
 * 인물 이름 한글 표기 (2026-12-21 제임스 피드백 — 큐 감독 테마에 한자 표기).
 *
 * TMDB credits(`language=ko-KR`)의 `name` 은 ko 번역이 있으면 한글, 없으면 인물 기본 이름
 * (일본·중국 인물은 대개 한자·가나)이다. 미러 실측(2026-12-21): 감독 있는 81,732행 중
 * 16,541행이 한자·가나 표기.
 *
 * 대체 규칙 — 앞에서부터 처음 있는 것:
 *  1. ko 번역 이름 (TMDB person translations ko)
 *  2. 기본 이름이 이미 한글이면 그대로
 *  3. also_known_as 중 한글이 든 첫 표기 (예: 堤幸彦 → '츠츠미 유키히코')
 *  4. en 번역 이름 (예: 坂本浩一 → 'Koichi Sakamoto') — 한국 서비스에서 한자보다 읽힘
 *  5. 기본 이름 (원문)
 *
 * also_known_as 의 로마자는 쓰지 않는다 — 필명·별칭이 섞여 있어(出崎統 → 'Makura Saki') en 번역이 정확.
 */

const HANGUL = /[\uAC00-\uD7A3]/;
// 라틴(확장 포함)·숫자·공백·구두점만 있으면 읽을 수 있다고 본다.
const LATIN_ONLY = /^[\u0000-\u024F\u1E00-\u1EFF\s·・'’.\-]*$/;

/** 한글도 라틴도 아닌 이름(한자·가나·키릴 등) — 한글/영문 표기를 찾아볼 대상. */
export function needsKoreanName(name: string | null | undefined): boolean {
  if (!name) return false;
  return !HANGUL.test(name) && !LATIN_ONLY.test(name);
}

/** TMDB `/person/{id}?append_to_response=translations` 응답 중 쓰는 부분. */
export interface TmdbPersonNames {
  name?: string | null;
  also_known_as?: string[] | null;
  translations?: {
    translations?: { iso_639_1?: string; data?: { name?: string | null } | null }[];
  } | null;
}

export function pickKoreanName(p: TmdbPersonNames, fallback = ''): string {
  const tr = p.translations?.translations ?? [];
  const trName = (lang: string) =>
    tr.find((t) => t.iso_639_1 === lang && t.data?.name?.trim())?.data?.name?.trim();
  const base = p.name?.trim() || fallback;
  return (
    trName('ko') ??
    (HANGUL.test(base) ? base : undefined) ??
    p.also_known_as?.map((a) => a.trim()).find((a) => HANGUL.test(a)) ??
    trName('en') ??
    base
  );
}
