import { describe, it, expect, beforeEach, vi } from 'vitest';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { __resetStorage } from './_mocks/async-storage';

// 테이블별 서버 데이터 + 쓰기 기록. delete 는 기록만 (이 테스트에선 일어나면 안 됨).
const server: { rows: Record<string, unknown[]>; prefs: unknown; writes: { table: string; op: string; body: unknown }[] } = {
  rows: {},
  prefs: null,
  writes: [],
};
function query(table: string) {
  const q: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'in', 'order']) q[m] = () => q;
  for (const op of ['upsert', 'insert', 'update', 'delete'])
    q[op] = (body?: unknown) => (server.writes.push({ table, op, body }), q);
  q.single = async () => ({ data: table === 'profiles' ? { id: 'p1', account_prefs: server.prefs } : null, error: null });
  q.then = (res: (v: unknown) => void) => res({ data: server.rows[table] ?? [], error: null });
  return q;
}
vi.mock('../supabase', () => ({
  ensureAuth: async () => {},
  getAuthUid: async () => 'u1',
  supabase: { from: (t: string) => query(t) },
}));
vi.mock('../env', () => ({ env: { SUPABASE_URL: 'x', SUPABASE_ANON_KEY: 'y' } }));

const { syncAll } = await import('../sync');
const { addWatchReport, getWatchReports, getAccountPrefs, setAccountPrefs, defaultAccountPrefs } = await import('../store');

beforeEach(async () => {
  __resetStorage();
  server.rows = {};
  server.prefs = null;
  server.writes = [];
  // 예전 1.0.x: 페르소나 2개, 두 번째가 활성 (이제 전환 UI 없음 → 게이트가 영영 꺼진 채 남던 사용자)
  await AsyncStorage.setItem('neq_personas', JSON.stringify([{ id: 'a', name: '첫', favorites: [] }, { id: 'b', name: '둘', favorites: [] }]));
  await AsyncStorage.setItem('neq_active_persona_id', JSON.stringify('b'));
});

describe('페르소나 게이트 제거 — 비-첫 페르소나 활성 사용자', () => {
  it('리포트·prefs 를 올리고, 서버 리포트는 없는 것만 더하고, 옛 서버 prefs 로 로컬을 덮지 않으며, 아무것도 지우지 않는다', async () => {
    await addWatchReport(1, 'loved');
    await setAccountPrefs({ ...defaultAccountPrefs(), subscribedOtt: [8] });
    server.rows.watch_reports = [
      { tmdb_id: 1, reaction: 'dropped' }, // 같은 작품 옛 반응 — 로컬이 이긴다
      { tmdb_id: 2, reaction: 'good' }, // 서버에만 있음 — 더해진다
    ];
    server.prefs = { tasteGenres: [], subscribedOtt: [337] }; // 게이트 동안 못 올려 옛값

    expect((await syncAll()).success).toBe(true);

    const reports = await getWatchReports();
    expect(reports.find((r) => r.tmdbId === 1)?.reaction).toBe('loved');
    expect(reports.find((r) => r.tmdbId === 2)?.reaction).toBe('good');
    expect((await getAccountPrefs()).subscribedOtt).toEqual([8]);
    // 올라감: 리포트 upsert + prefs update (로컬값)
    expect(server.writes.some((w) => w.table === 'watch_reports' && w.op === 'upsert')).toBe(true);
    const prefsWrite = server.writes.find((w) => w.table === 'profiles' && w.op === 'update');
    expect((prefsWrite?.body as { account_prefs: { subscribedOtt: number[] } }).account_prefs.subscribedOtt).toEqual([8]);
    expect(server.writes.filter((w) => w.op === 'delete')).toEqual([]);
  });
});

describe("'3편 고르기' 답 서버 반영", () => {
  const rec = (id: number) => ({ tmdbId: id, title: `t${id}`, posterUrl: `/p${id}`, type: 'movie' }) as never;
  const prefsBody = () =>
    server.writes.find((w) => w.table === 'profiles' && w.op === 'update')?.body as Record<string, unknown>;

  it('시드한 작품을 onboarding_picks 로 올린다', async () => {
    const { seedPickedFavorites } = await import('../store');
    await seedPickedFavorites([rec(10), rec(20)]);
    await syncAll();
    expect(prefsBody().onboarding_picks).toEqual([
      { id: 10, title: 't10', posterUrl: '/p10' },
      { id: 20, title: 't20', posterUrl: '/p20' },
    ]);
  });

  it('답이 없으면 onboarding_picks 를 건드리지 않는다', async () => {
    await syncAll();
    expect(prefsBody()).not.toHaveProperty('onboarding_picks');
  });
});
