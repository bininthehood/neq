import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('expo/fetch', () => ({ fetch: vi.fn() }));
vi.mock('../env', () => ({ env: { API_BASE_URL: 'https://x' } }));
vi.mock('../analytics', () => ({
  track: vi.fn(),
  parseServerTiming: () => ({}),
  timingsToProps: () => ({}),
  usageToProps: () => ({}),
  metaToProps: () => ({}),
}));

import { fetchRecommendations } from '../api';

const json = (body: unknown) => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => body });

beforeEach(() => {
  globalThis.fetch = vi.fn(async (url: string) =>
    String(url).endsWith('/api/trending')
      ? json([{ id: 7, title: 'tr', posterUrl: null, year: '2024' }, { id: 8, title: 'tv', posterUrl: null, year: '2023', mediaType: 'tv' }])
      : json({ recommendations: [] }),
  ) as unknown as typeof fetch;
});

describe('fetchRecommendations — 그리드 직후 빈 응답 trending 폴백', () => {
  it('favorites 있어도 trendingFallback 이면 trending 으로 채우고 알린다', async () => {
    const cb = vi.fn();
    const recs = await fetchRecommendations({ favorites: ['기생충'] }, undefined, { trendingFallback: true, onTrendingFallback: cb });
    expect(recs.map((r) => r.tmdbId)).toEqual([7, 8]);
    expect(cb).toHaveBeenCalledTimes(1);
  });
  it('옵션 없으면 기존대로 (favorites 있으면 폴백 없음)', async () => {
    expect(await fetchRecommendations({ favorites: ['기생충'] })).toEqual([]);
  });
  it('mediaType tv 는 series 로, 없으면 movie 로 (구버전 응답 호환)', async () => {
    const recs = await fetchRecommendations({ favorites: [] });
    expect(recs.map((r) => [r.tmdbId, r.type])).toEqual([[7, 'movie'], [8, 'series']]);
  });
});
