import { describe, it, expect, beforeEach } from 'vitest';
import type { Recommendation, SavedItem } from '@neq/core';
import AsyncStorage from './_mocks/async-storage';
import { __resetStorage } from './_mocks/async-storage';
import { backfillSavedPersonNames, getSaved } from '../store';

const rec = (tmdbId: number, director: string | null): Recommendation => ({
  title: `t${tmdbId}`, titleEn: `t${tmdbId}`, type: 'movie', reason: '', tmdbId, posterUrl: null,
  rating: 0, date: '', overview: '', providers: [], watchLink: null, director, cast: ['坂本'],
  runtime: null, seasons: null, country: [], backdrop: null,
});
const seed = (items: SavedItem[]) => AsyncStorage.setItem('neq_saved', JSON.stringify(items));
const member = (name: string) => ({ name, tmdbId: 9, profileUrl: null });

describe('backfillSavedPersonNames', () => {
  beforeEach(() => __resetStorage());

  it('한글 아닌 감독(원문·영문)만 credits 로 교체하고 persist', async () => {
    await seed([
      { recommendation: rec(1, '坂本浩一'), savedAt: 1 },
      { recommendation: rec(2, '박찬욱'), savedAt: 2 },
      { recommendation: rec(3, 'Osamu Dezaki'), savedAt: 3 },
    ]);
    const asked: number[] = [];
    const out = await backfillSavedPersonNames(async (id) => {
      asked.push(id);
      return { directorMember: member('사카모토 고이치'), castMembers: [member('사카모토')] };
    });
    expect(asked.sort()).toEqual([1, 3]);
    expect(out![0].recommendation.director).toBe('사카모토 고이치');
    expect(out![0].recommendation.cast).toEqual(['사카모토']);
    expect(out![1].recommendation.director).toBe('박찬욱');
    expect((await getSaved())[0].recommendation.director).toBe('사카모토 고이치');
  });

  it('대상 없음·전부 실패·이름 그대로면 null (저장 목록 쓰기 없음)', async () => {
    await seed([{ recommendation: rec(1, '박찬욱'), savedAt: 1 }]);
    expect(await backfillSavedPersonNames(async () => { throw new Error('x'); })).toBeNull();
    await seed([{ recommendation: rec(1, '坂本浩一'), savedAt: 1 }]);
    expect(await backfillSavedPersonNames(async () => null)).toBeNull();
    expect(await backfillSavedPersonNames(async () => ({ directorMember: member('坂本浩一'), castMembers: [] }))).toBeNull();
  });

  it('실패한 항목만 남고 성공한 항목은 교체 — 응답 받은 항목은 재조회 안 함', async () => {
    await seed([
      { recommendation: rec(1, '坂本浩一'), savedAt: 1 },
      { recommendation: rec(2, '是枝裕和'), savedAt: 2 },
    ]);
    const asked: number[] = [];
    const out = await backfillSavedPersonNames(async (id) => {
      asked.push(id);
      if (id === 1) throw new Error('x');
      return { directorMember: member('고레에다 히로카즈'), castMembers: [] };
    });
    expect(out![0].recommendation.director).toBe('坂本浩一');
    expect(out![1].recommendation.director).toBe('고레에다 히로카즈');
    expect(out![1].recommendation.cast).toEqual(['坂本']); // castMembers 비면 기존 cast 유지
    asked.length = 0;
    await backfillSavedPersonNames(async (id) => { asked.push(id); return null; });
    expect(asked).toEqual([1]); // 실패했던 1 만 재시도
  });

  it('감독 이름 없이 응답받으면(음역 적용 전·숨김) 7일 뒤 재확인', async () => {
    await seed([{ recommendation: rec(1, 'Osamu Dezaki'), savedAt: 1 }]);
    const asked: number[] = [];
    const f = async (id: number) => (asked.push(id), { directorMember: null, castMembers: [] });
    const day = 24 * 60 * 60 * 1000;
    await backfillSavedPersonNames(f, 0 + 10 * day);
    await backfillSavedPersonNames(f, 0 + 16 * day); // 6일 뒤 — 건너뜀
    expect(asked).toEqual([1]);
    const out = await backfillSavedPersonNames(async () => ({ directorMember: member('데자키 오사무'), castMembers: [] }), 18 * day);
    expect(out![0].recommendation.director).toBe('데자키 오사무');
    asked.length = 0;
    await backfillSavedPersonNames(f, 100 * day); // 한글 받은 뒤엔 다시 안 봄
    expect(asked).toEqual([]);
  });

  it('조회 중 저장·해제를 덮어쓰지 않음', async () => {
    await seed([{ recommendation: rec(1, '坂本浩一'), savedAt: 1 }]);
    const out = await backfillSavedPersonNames(async () => {
      await seed([
        { recommendation: rec(1, '坂本浩一'), savedAt: 1 },
        { recommendation: rec(3, '봉준호'), savedAt: 3 }, // 조회 사이에 새로 저장
      ]);
      return { directorMember: member('사카모토 고이치'), castMembers: [] };
    });
    expect(out!.map((s) => s.recommendation.tmdbId)).toEqual([1, 3]);
    expect((await getSaved())[1].recommendation.director).toBe('봉준호');
  });

  it('movie·series 같은 tmdbId 는 따로 취급', async () => {
    await seed([
      { recommendation: rec(1, '坂本浩一'), savedAt: 1 },
      { recommendation: { ...rec(1, '박찬욱'), type: 'series' }, savedAt: 2 },
    ]);
    const out = await backfillSavedPersonNames(async () => ({ directorMember: member('사카모토 고이치'), castMembers: [] }));
    expect(out![0].recommendation.director).toBe('사카모토 고이치');
    expect(out![1].recommendation.director).toBe('박찬욱');
  });
});
