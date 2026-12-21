import { describe, expect, it } from 'vitest';
import { koreanNameOrNull, needsKoreanName, pickHangulName, pickKoreanName, pickRomanName } from '../person-name';

const tr = (pairs: [string, string][]) => ({
  translations: pairs.map(([iso_639_1, name]) => ({ iso_639_1, data: { name } })),
});

describe('needsKoreanName', () => {
  it('한자·가나·키릴은 대상, 한글·라틴은 아님', () => {
    expect(needsKoreanName('坂本浩一')).toBe(true);
    expect(needsKoreanName('マキノ雅弘')).toBe(true);
    expect(needsKoreanName('Сергей')).toBe(true);
    expect(needsKoreanName('박찬욱')).toBe(false);
    expect(needsKoreanName('Pedro Almodóvar')).toBe(false);
    expect(needsKoreanName("Hayao Miyazaki")).toBe(false);
    expect(needsKoreanName(null)).toBe(false);
  });
});

describe('pickKoreanName (TMDB 실응답 2026-12-21)', () => {
  it('1. ko 번역', () => {
    expect(pickKoreanName({ name: '是枝裕和', translations: tr([['ja', '是枝裕和'], ['ko', '고레에다 히로카즈']]) })).toBe('고레에다 히로카즈');
  });
  it('3. ko 번역이 비면 also_known_as 한글', () => {
    expect(
      pickKoreanName({ name: '堤幸彦', also_known_as: ['츠츠미 유키히코', '堤ユキヒコ '], translations: tr([['ko', ''], ['en', 'Yukihiko Tsutsumi']]) }),
    ).toBe('츠츠미 유키히코');
  });
  it('4. 한글 없으면 en 번역 — also_known_as 로마자 별칭은 안 씀', () => {
    expect(
      pickKoreanName({ name: '出崎統', also_known_as: ['Makura Saki', '崎枕'], translations: tr([['en', 'Osamu Dezaki'], ['ja', '出崎統']]) }),
    ).toBe('Osamu Dezaki');
  });
  it('5. 아무것도 없으면 원문', () => {
    expect(pickKoreanName({ name: '坂本浩一' })).toBe('坂本浩一');
    expect(pickKoreanName({}, '원래이름')).toBe('원래이름');
  });
});

describe('감독 한글 표시 (2026-12-21)', () => {
  it('koreanNameOrNull — 한글만 통과, 라틴·한자는 숨김', () => {
    expect(koreanNameOrNull('데자키 오사무')).toBe('데자키 오사무');
    expect(koreanNameOrNull('Osamu Dezaki')).toBeNull();
    expect(koreanNameOrNull('出崎統')).toBeNull();
    expect(koreanNameOrNull('  ')).toBeNull();
    expect(koreanNameOrNull(null)).toBeNull();
  });
  it('pickHangulName — ko 번역 > 한글 별칭, 없으면 undefined', () => {
    expect(pickHangulName({ name: '是枝裕和', translations: tr([['ko', '고레에다 히로카즈']]) })).toEqual({ name: '고레에다 히로카즈', source: 'ko' });
    expect(pickHangulName({ name: '堤幸彦', also_known_as: ['츠츠미 유키히코'], translations: tr([['ko', '']]) })).toEqual({ name: '츠츠미 유키히코', source: 'alias' });
    expect(pickHangulName({ name: 'Yoo Hyeon-gi', translations: tr([['ko', 'Yoo Hyeon-gi']]) })).toBeUndefined();
    expect(pickHangulName({ name: '出崎統', also_known_as: ['Makura Saki'], translations: tr([['en', 'Osamu Dezaki']]) })).toBeUndefined();
  });
  it('pickRomanName — en 번역 > 라틴 기본 이름, 한자만이면 undefined', () => {
    expect(pickRomanName({ name: '出崎統', translations: tr([['en', 'Osamu Dezaki']]) })).toBe('Osamu Dezaki');
    expect(pickRomanName({ name: 'Christopher Nolan' })).toBe('Christopher Nolan');
    expect(pickRomanName({ name: '王家卫', also_known_as: ['Wong Kar-wai'] })).toBeUndefined();
  });
});
