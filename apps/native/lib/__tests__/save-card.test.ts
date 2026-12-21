import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Recommendation } from '@neq/core';
import { __resetStorage } from './_mocks/async-storage';

const tracked: Array<{ event: string; props: Record<string, unknown> }> = [];
vi.mock('../analytics', () => ({
  track: (event: string, props: Record<string, unknown>) => tracked.push({ event, props }),
}));

import { saveCard, getSaved, toggleSaved } from '../store';

function rec(tmdbId: number): Recommendation {
  return {
    title: `t${tmdbId}`, titleEn: `t${tmdbId}`, type: 'movie', reason: '', tmdbId, posterUrl: null,
    rating: 0, date: '', overview: '', providers: [], watchLink: null, director: null, cast: [],
    runtime: null, seasons: null, country: [], backdrop: null,
  };
}
const saves = () => tracked.filter((t) => t.event === 'card_saved');

describe('saveCard — card_saved 는 저장 성공 뒤 1회', () => {
  beforeEach(() => {
    __resetStorage();
    tracked.length = 0;
  });

  it('새 카드 더블탭 → 저장 + card_saved 1회 (method·source)', async () => {
    expect(await saveCard(rec(1), 'double_tap')).toBe(true);
    expect((await getSaved()).map((s) => s.recommendation.tmdbId)).toEqual([1]);
    expect(saves()).toEqual([
      { event: 'card_saved', props: { tmdb_id: 1, title: 't1', source: 'double_tap', method: 'double_tap' } },
    ]);
  });

  it('큐 경유 저장 → source:que, method 유지', async () => {
    expect(await saveCard(rec(2), 'button', 'que')).toBe(true);
    expect(saves()).toEqual([
      { event: 'card_saved', props: { tmdb_id: 2, title: 't2', source: 'que', method: 'button' } },
    ]);
  });

  it('이미 저장된 카드 더블탭 → 0건, 저장 유지 (토글 취소 아님)', async () => {
    await saveCard(rec(1), 'button');
    tracked.length = 0;
    expect(await saveCard(rec(1), 'double_tap')).toBe(false);
    expect(await saveCard(rec(1), 'double_tap')).toBe(false);
    expect(saves()).toHaveLength(0);
    expect(await getSaved()).toHaveLength(1);
  });

  it('빠른 연속 더블탭(동시 호출) → 1건, 저장 유지', async () => {
    const r = await Promise.all([saveCard(rec(2), 'double_tap'), saveCard(rec(2), 'double_tap')]);
    expect(r.filter(Boolean)).toHaveLength(1);
    expect(saves()).toHaveLength(1);
    expect(await getSaved()).toHaveLength(1);
  });

  it('쓰기 실패 → card_saved 0, save_failed 1, throw', async () => {
    const AS = (await import('./_mocks/async-storage')).default;
    const spy = vi.spyOn(AS, 'setItem').mockRejectedValueOnce(new Error('disk'));
    await expect(saveCard(rec(3), 'button')).rejects.toThrow('disk');
    spy.mockRestore();
    expect(saves()).toHaveLength(0);
    expect(tracked.filter((t) => t.event === 'save_failed')).toHaveLength(1);
  });

  it('toggleSaved 는 그대로 저장/취소 토글, card_saved 를 내지 않음', async () => {
    expect(await toggleSaved(rec(4))).toBe(true);
    expect(await toggleSaved(rec(4))).toBe(false);
    expect(saves()).toHaveLength(0);
  });
});
