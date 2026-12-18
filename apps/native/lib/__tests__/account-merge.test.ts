import { describe, it, expect, beforeEach, vi } from 'vitest';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { __resetStorage } from './_mocks/async-storage';

// 새 기기에서 기존 Apple 계정으로 로그인한 직후의 동기화 — 서버(계정) 데이터와 기기 데이터를 합친다.
const tables: Record<string, unknown[]> = {};
const upserts: Record<string, unknown[]> = {};
function query(table: string) {
  const q: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'update', 'in', 'order', 'insert']) q[m] = () => q;
  q.upsert = (rows: unknown[]) => ((upserts[table] = rows), q);
  q.single = async () => ({ data: { id: 'p1', account_prefs: null }, error: null });
  q.then = (res: (v: unknown) => void) => res({ data: tables[table] ?? [], error: null });
  return q;
}
vi.mock('../supabase', () => ({
  ensureAuth: async () => {},
  getAuthUid: async () => 'apple-user',
  supabase: { from: (t: string) => query(t) },
}));
vi.mock('../env', () => ({ env: { SUPABASE_URL: 'x', SUPABASE_ANON_KEY: 'y' } }));

const { mergeWatchReports, syncAll } = await import('../sync');
const { getSaved, getWatchReports, addSaved } = await import('../store');

const rec = (tmdbId: number, title: string) =>
  ({ tmdbId, title, titleEn: '', type: 'movie', reason: '', posterUrl: null, rating: 0, date: '', overview: '', providers: [], watchLink: null }) as never;

beforeEach(() => {
  __resetStorage();
  for (const k of Object.keys(tables)) delete tables[k];
  for (const k of Object.keys(upserts)) delete upserts[k];
});

describe('mergeWatchReports', () => {
  it('같은 작품은 더 나중 반응이 이기고, 시각은 보존된다', () => {
    const merged = mergeWatchReports(
      [
        { tmdbId: 1, reaction: 'meh', reportedAt: 100 },
        { tmdbId: 2, reaction: 'loved', reportedAt: 300 },
      ],
      [
        { tmdbId: 1, reaction: 'loved', reportedAt: 200 },
        { tmdbId: 2, reaction: 'dropped', reportedAt: 250 },
        { tmdbId: 3, reaction: 'good', reportedAt: 50 },
      ],
    );
    expect(merged).toEqual([
      { tmdbId: 2, reaction: 'loved', reportedAt: 300 },
      { tmdbId: 1, reaction: 'loved', reportedAt: 200 },
      { tmdbId: 3, reaction: 'good', reportedAt: 50 },
    ]);
  });

  it('동시각이면 기기 쪽을 남긴다', () => {
    const merged = mergeWatchReports(
      [{ tmdbId: 1, reaction: 'meh', reportedAt: 100 }],
      [{ tmdbId: 1, reaction: 'loved', reportedAt: 100 }],
    );
    expect(merged[0].reaction).toBe('meh');
  });
});

describe('새 기기 로그인 병합 (syncAll)', () => {
  it('저장 목록은 합집합, 시청 기록은 최신 우선, 합친 결과를 계정에 올린다', async () => {
    await addSaved(rec(1, '기기 사본'));
    await AsyncStorage.setItem(
      'neq_watch_reports',
      JSON.stringify([{ tmdbId: 1, reaction: 'meh', reportedAt: Date.parse('2026-12-01T00:00:00Z') }]),
    );
    tables.saved_items = [
      { tmdb_id: 1, title: '서버 사본', type: 'movie' },
      { tmdb_id: 2, title: '서버에만', type: 'tv' },
    ];
    tables.watch_reports = [
      { tmdb_id: 1, reaction: 'loved', reported_at: '2026-12-10T00:00:00Z' },
      { tmdb_id: 2, reaction: 'good', reported_at: '2026-11-01T00:00:00Z' },
    ];

    const r = await syncAll();
    expect(r.success).toBe(true);

    const saved = await getSaved();
    expect(saved.map((s) => s.recommendation.tmdbId).sort()).toEqual([1, 2]);
    expect(saved.find((s) => s.recommendation.tmdbId === 1)?.recommendation.title).toBe('기기 사본');

    const reports = await getWatchReports();
    expect(reports).toEqual([
      { tmdbId: 1, reaction: 'loved', reportedAt: Date.parse('2026-12-10T00:00:00Z') },
      { tmdbId: 2, reaction: 'good', reportedAt: Date.parse('2026-11-01T00:00:00Z') },
    ]);

    expect((upserts.saved_items as { tmdb_id: number }[]).map((x) => x.tmdb_id).sort()).toEqual([1, 2]);
    expect((upserts.watch_reports as { reaction: string }[]).find((x) => x)?.reaction).toBe('loved');
  });
});
