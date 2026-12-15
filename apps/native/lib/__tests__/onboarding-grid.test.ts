import { describe, it, expect, beforeEach, vi } from 'vitest';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Recommendation } from '@neq/core';
import { __resetStorage } from './_mocks/async-storage';

const tracked: string[] = [];
vi.mock('../analytics', () => ({ track: (event: string) => tracked.push(event) }));

import {
  consumeFirstOpen,
  pickGridPending,
  markPickGridDone,
  seedPickedFavorites,
  getSaved,
  getArchivedIds,
  clearAllUserData,
  __resetPickGridRun,
} from '../store';
import { interleaveGrid, pickReasonTitle, setPickSeeds, consumePickSeeds, type PickItem } from '../onboarding';

function rec(tmdbId: number, genres: number[] = []): Recommendation {
  return {
    title: `t${tmdbId}`, titleEn: `t${tmdbId}`, type: 'movie', reason: '', tmdbId, posterUrl: null,
    rating: 0, date: '', overview: '', providers: [], watchLink: null, director: null, cast: [],
    runtime: null, seasons: null, country: [], backdrop: null, genres,
  };
}
const w = (id: number, mediaType: 'movie' | 'tv' = 'movie', posterUrl: string | null = 'p'): PickItem =>
  ({ id, title: `w${id}`, posterUrl, year: '', mediaType });

beforeEach(() => {
  __resetStorage();
  __resetPickGridRun();
  tracked.length = 0;
});

describe('첫 실행 그리드 — 누가 보나', () => {
  it('신규 설치 = 그리드 대기, 끝내면 다시 안 뜸', async () => {
    expect(await pickGridPending()).toBe(true);
    await markPickGridDone();
    expect(await pickGridPending()).toBe(false);
  });
  it('기존 neq_onboarded 사용자 = 안 뜸', async () => {
    await AsyncStorage.setItem('neq_onboarded', 'true');
    expect(await pickGridPending()).toBe(false);
  });
  it('1.1.x 에서 이미 첫 실행한 사람(키 없음) = 안 뜸', async () => {
    await AsyncStorage.setItem('neq_first_open_tracked', '1');
    expect(await pickGridPending()).toBe(false);
  });
  it('루트(first_open)와 발견(게이트)이 동시에 불러도 new 판정은 한 번, 그리드는 대기', async () => {
    const [kind, pending] = await Promise.all([consumeFirstOpen(), pickGridPending()]);
    expect(kind).toBe('new');
    expect(pending).toBe(true);
    expect(await consumeFirstOpen()).toBeNull();
  });
  it('그리드 중 앱을 꺼도 다음 실행에 다시 뜬다 · 데이터 초기화에도 끝난 상태 유지', async () => {
    expect(await pickGridPending()).toBe(true);
    expect(await pickGridPending()).toBe(true);
    await markPickGridDone();
    await clearAllUserData();
    __resetPickGridRun(); // 다음 실행
    expect(await pickGridPending()).toBe(false);
  });
});

describe('고른 작품 시드 — 주지표(card_saved) 보호', () => {
  it('저장함에 넣고 숨김, card_saved 는 안 쏜다', async () => {
    await seedPickedFavorites([rec(1), rec(2), rec(3)]);
    expect((await getSaved()).map((s) => s.recommendation.tmdbId).sort()).toEqual([1, 2, 3]);
    expect((await getArchivedIds()).sort()).toEqual([1, 2, 3]);
    expect(tracked).not.toContain('card_saved');
  });
});

describe('첫 카드 이유', () => {
  const seeds = [
    { title: '기생충', genres: [18, 53] },
    { title: '극한직업', genres: [35, 80] },
  ];
  it('장르가 가장 많이 겹치는 작품', () => {
    expect(pickReasonTitle([35], seeds, 0)).toBe('극한직업');
    expect(pickReasonTitle([53, 18], seeds, 1)).toBe('기생충');
  });
  it('겹침 없으면 카드 순서대로 돌아가며, 시드 없으면 null', () => {
    expect(pickReasonTitle(undefined, seeds, 0)).toBe('기생충');
    expect(pickReasonTitle([99], seeds, 1)).toBe('극한직업');
    expect(pickReasonTitle([18], [], 0)).toBeNull();
  });
  it('재료는 1회용', async () => {
    await setPickSeeds(seeds);
    expect(await consumePickSeeds()).toEqual(seeds);
    expect(await consumePickSeeds()).toEqual([]);
  });
});

describe('그리드 섞기', () => {
  it('장르별로 번갈아, 중복(같은 mediaType:id)·포스터 없는 것 빼고, 크기 제한', () => {
    const out = interleaveGrid([[w(1), w(2), w(3)], [w(1), w(1, 'tv'), w(4, 'movie', null)]], 4);
    expect(out.map((x) => `${x.mediaType}:${x.id}`)).toEqual(['movie:1', 'movie:2', 'tv:1', 'movie:3']);
  });
});
