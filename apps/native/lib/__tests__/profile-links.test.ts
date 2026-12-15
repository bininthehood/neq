import { describe, it, expect, vi } from 'vitest';
import type { Recommendation, SavedItem } from '@neq/core';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getSaved } from '../store';
import { calcOTTDistribution } from '../profile-stats';
import { ottNames } from '../providers';
import {
  activeSaved,
  savedLinkFor,
  setPendingSavedLink,
  consumePendingSavedLink,
  isDetailBlank,
} from '../profile-links';

vi.mock('../tokens', () => ({ colors: {} })); // react-native 로드 방지

const item = (tmdbId: number, otts: string[] = []): SavedItem =>
  ({ recommendation: { tmdbId, providers: otts.map((name) => ({ name, logoUrl: null })) }, savedAt: 0 }) as unknown as SavedItem;

describe('savedLinkFor — 프로필 항목 → 저장 탭 필터', () => {
  const saved = [item(1, ['Netflix']), item(2, ['TVING']), item(3, ['Netflix'])];

  it('저장한 작품 = 전체, 시청 리포트 = 시청 완료, OTT = 그 OTT 필터', () => {
    expect(savedLinkFor('saved', saved, [], [])).toEqual({ view: 'all', ott: null });
    expect(savedLinkFor('watched', saved, [], [1])).toEqual({ view: 'watched', ott: null });
    expect(savedLinkFor({ ott: 'Netflix' }, saved, [1], [])).toEqual({ view: 'all', ott: 'Netflix' });
  });

  it('저장한 작품: 숫자는 아카이브 제외, 전부 아카이브(온보딩 3편만 있는 신규)면 0 이고 전체로', () => {
    expect(activeSaved(saved, new Set([2])).map((s) => s.recommendation.tmdbId)).toEqual([1, 3]);
    expect(activeSaved(saved, new Set([1, 2, 3]))).toHaveLength(0);
    expect(savedLinkFor('saved', saved, [1, 2, 3], []).view).toBe('all');
  });

  it('시청 리포트: 해당 작품이 전부 아카이브면 아카이브 탭', () => {
    expect(savedLinkFor('watched', saved, [1], [1]).view).toBe('archived');
  });

  it('OTT 행의 수 = 저장 탭 전체에서 그 OTT 로 거른 수 (여러 OTT·아카이브·중복·미지원 포함)', () => {
    const mixed = [item(1, ['TVING', 'Netflix']), item(2, ['Netflix', 'Netflix']), item(3, ['Netflix']), item(4, ['Crunchyroll']), item(5)];
    const active = activeSaved(mixed, new Set([3]));
    const rows = calcOTTDistribution(active);
    expect(rows.map((r) => [r.label, r.count])).toEqual([['Netflix', 2], ['TVING', 1]]);
    for (const r of rows) expect(active.filter((s) => ottNames(s.recommendation).has(r.label))).toHaveLength(r.count);
  });

  it('해당 작품이 없으면 원래 탭의 빈 상태로', () => {
    expect(savedLinkFor('saved', [], [], []).view).toBe('all');
    expect(savedLinkFor('watched', saved, [1], []).view).toBe('watched');
  });

  it('우편함은 1회만 소비', () => {
    setPendingSavedLink({ view: 'watched', ott: null });
    expect(consumePendingSavedLink()).toEqual({ view: 'watched', ott: null });
    expect(consumePendingSavedLink()).toBeNull();
  });
});

describe('상세 시트용 작품 정리', () => {
  const old = { tmdbId: 1396, title: '브레이킹 배드', type: 'series' } as unknown as Recommendation;

  it('getSaved 가 옛 저장분의 없는 필드를 채운다', async () => {
    await AsyncStorage.setItem('neq_saved', JSON.stringify([{ recommendation: old, savedAt: 1 }]));
    expect((await getSaved())[0].recommendation).toMatchObject({ rating: 0, providers: [], cast: [], country: [], title: '브레이킹 배드' });
  });

  it('그림·줄거리가 하나도 없을 때만 빈 작품', () => {
    expect(isDetailBlank(old)).toBe(true);
    expect(isDetailBlank({ ...old, posterUrl: 'x' })).toBe(false);
    expect(isDetailBlank({ ...old, overview: 'x' })).toBe(false);
  });
});
