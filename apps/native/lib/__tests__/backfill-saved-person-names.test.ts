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

  it('원문 표기 감독만 credits 로 교체하고 persist', async () => {
    await seed([
      { recommendation: rec(1, '坂本浩一'), savedAt: 1 },
      { recommendation: rec(2, '박찬욱'), savedAt: 2 },
    ]);
    const asked: number[] = [];
    const out = await backfillSavedPersonNames(async (id) => {
      asked.push(id);
      return { directorMember: member('Koichi Sakamoto'), castMembers: [member('사카모토')] };
    });
    expect(asked).toEqual([1]);
    expect(out![0].recommendation.director).toBe('Koichi Sakamoto');
    expect(out![0].recommendation.cast).toEqual(['사카모토']);
    expect(out![1].recommendation.director).toBe('박찬욱');
    expect((await getSaved())[0].recommendation.director).toBe('Koichi Sakamoto');
  });

  it('대상 없음·실패·이름 그대로면 null (persist 없음)', async () => {
    await seed([{ recommendation: rec(1, '박찬욱'), savedAt: 1 }]);
    expect(await backfillSavedPersonNames(async () => { throw new Error('x'); })).toBeNull();
    await seed([{ recommendation: rec(1, '坂本浩一'), savedAt: 1 }]);
    expect(await backfillSavedPersonNames(async () => null)).toBeNull();
    expect(await backfillSavedPersonNames(async () => ({ directorMember: member('坂本浩一'), castMembers: [] }))).toBeNull();
  });
});
