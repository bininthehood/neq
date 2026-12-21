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
 *
 * 감독 표시 (2026-12-21 제임스 결정): ko 번역 → 한글 별칭 → 한글 음역(미러 `tmdb_person_names`,
 * scripts/tmdb-backfill-person-names.ts 가 일괄 생성) → 그래도 한글이 없으면 이름을 숨기고
 * "이 감독의 다른 작품"처럼 이름 없는 문구. 화면은 `koreanNameOrNull` 로 숨김을 판정한다.
 * 출연은 위 1~5 그대로(숨기지 않음).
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

/** 한글이 든 이름이면 그대로, 아니면 null — 감독 이름 숨김 판정. */
export function koreanNameOrNull(name: string | null | undefined): string | null {
  const n = name?.trim();
  return n && HANGUL.test(n) ? n : null;
}

const translation = (p: TmdbPersonNames, lang: string) =>
  p.translations?.translations
    ?.find((t) => t.iso_639_1 === lang && t.data?.name?.trim())
    ?.data?.name?.trim();

/** 규칙 1~3 (ko 번역 → 한글 기본 이름 → 한글 별칭). 없으면 undefined — 음역 대상. */
export function pickHangulName(p: TmdbPersonNames): { name: string; source: 'ko' | 'alias' } | undefined {
  // ko 번역 칸에 로마자가 든 경우가 있다 (예: 2627660 'Yoo Hyeon-gi') — 한글일 때만.
  const ko = koreanNameOrNull(translation(p, 'ko')) ?? koreanNameOrNull(p.name);
  if (ko) return { name: ko, source: 'ko' };
  const alias = p.also_known_as?.map((a) => a.trim()).find((a) => HANGUL.test(a));
  return alias ? { name: alias, source: 'alias' } : undefined;
}

/** 음역 원문 — en 번역, 없으면 라틴 기본 이름. 로마자 이름이 없으면(한자만 등) undefined → 숨김. */
export function pickRomanName(p: TmdbPersonNames): string | undefined {
  const en = translation(p, 'en');
  if (en && LATIN_ONLY.test(en)) return en;
  const base = p.name?.trim();
  return base && LATIN_ONLY.test(base) ? base : undefined;
}

export function pickKoreanName(p: TmdbPersonNames, fallback = ''): string {
  const base = p.name?.trim() || fallback;
  return pickHangulName(p)?.name ?? translation(p, 'en') ?? base;
}
