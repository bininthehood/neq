import { describe, it, expect, beforeEach, vi } from 'vitest';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { __resetStorage } from './_mocks/async-storage';

// profiles 한 행 + 쓰기 기록. tasteError 를 넣으면 taste_pool 을 건드리는 요청만 그 에러로 실패.
const server: {
  taste: unknown;
  tasteError: { code: string; message: string } | null;
  writes: { table: string; op: string; body: unknown }[];
} = { taste: null, tasteError: null, writes: [] };
function query(table: string) {
  const q: Record<string, unknown> = {};
  let touchesTaste = false;
  q.select = (cols?: string) => ((touchesTaste = cols === 'taste_pool'), q);
  for (const m of ['eq', 'in', 'order']) q[m] = () => q;
  for (const op of ['upsert', 'insert', 'update', 'delete'])
    q[op] = (body?: unknown) => {
      touchesTaste = !!body && typeof body === 'object' && 'taste_pool' in body;
      server.writes.push({ table, op, body });
      return q;
    };
  const err = () => (touchesTaste ? server.tasteError : null);
  q.single = async () => ({ data: table === 'profiles' ? { id: 'p1', taste_pool: server.taste } : null, error: err() });
  q.then = (res: (v: unknown) => void) => res({ data: [], error: err() });
  return q;
}
vi.mock('../supabase', () => ({
  ensureAuth: async () => {},
  getAuthUid: async () => 'u1',
  supabase: { from: (t: string) => query(t) },
}));
vi.mock('../env', () => ({ env: { SUPABASE_URL: 'x', SUPABASE_ANON_KEY: 'y', API_BASE_URL: 'http://t' } }));

const { pushToServer, syncAll, wipeCloudData } = await import('../sync');
const { loadPool } = await import('../taste-pool-store');

const pool = (updatedAt: number) => ({ s: [1, 0, 0, 0, 0, 0], n: [2, 0, 0, 0, 0, 0], updatedAt });
const tasteWrite = () =>
  server.writes.find((w) => w.table === 'profiles' && w.op === 'update' && 'taste_pool' in (w.body as object))?.body as
    | { taste_pool: Record<string, unknown> | null }
    | undefined;

beforeEach(() => {
  __resetStorage();
  server.taste = null;
  server.tasteError = null;
  server.writes = [];
});

describe('취향 풀 서버 사본 (profiles.taste_pool)', () => {
  it('기기 풀을 올린다', async () => {
    await AsyncStorage.setItem('neq_taste_pool', JSON.stringify(pool(100)));
    expect((await syncAll()).success).toBe(true);
    expect(tasteWrite()?.taste_pool?.neq_taste_pool).toEqual(pool(100));
  });

  it('재설치(기기 풀 비어 있음) — 서버 사본을 내려받고, 빈 풀로 서버를 덮지 않는다', async () => {
    server.taste = { neq_taste_pool: pool(200), neq_taste_evidence: [{ tmdbId: 1, title: 'a', posterUrl: null, kind: 'save', at: 1 }] };
    await syncAll();
    expect((await loadPool()).updatedAt).toBe(200);
    expect(JSON.parse((await AsyncStorage.getItem('neq_taste_evidence'))!)).toHaveLength(1);
    // pull 뒤 push 는 내려받은 같은 풀을 다시 올린다 — 비어 있는 값은 올라가지 않음
    expect(tasteWrite()?.taste_pool?.neq_taste_pool).toEqual(pool(200));
  });

  it('기기 풀이 더 새것이면 서버 사본으로 덮지 않는다 (첫 확인 뒤)', async () => {
    await AsyncStorage.setItem('neq_taste_pulled', '1');
    await AsyncStorage.setItem('neq_taste_pool', JSON.stringify(pool(300)));
    server.taste = { neq_taste_pool: pool(200) };
    await syncAll();
    expect((await loadPool()).updatedAt).toBe(300);
  });

  it('재설치 첫 확인 — 복원 전에 생긴 씨앗 풀보다 서버 사본이 이긴다', async () => {
    await AsyncStorage.setItem('neq_taste_pool', JSON.stringify(pool(300)));
    server.taste = { neq_taste_pool: pool(200) };
    await syncAll();
    expect((await loadPool()).updatedAt).toBe(200);
  });

  it('이 설치에서 서버 사본을 확인하기 전(복원 전)에는 올리지 않는다', async () => {
    server.taste = { neq_taste_pool: pool(200) };
    await AsyncStorage.setItem('neq_taste_pool', JSON.stringify(pool(300))); // 재설치 직후 씨앗만 든 풀
    await pushToServer();
    expect(tasteWrite()).toBeUndefined();
  });

  it('모든 데이터 초기화 — 서버 칸을 비운다', async () => {
    expect((await wipeCloudData()).success).toBe(true);
    expect(tasteWrite()?.taste_pool).toBeNull();
  });

  it('칸이 아직 없는 DB(마이그레이션 전)여도 동기화·초기화는 성공', async () => {
    server.tasteError = { code: 'PGRST204', message: 'column not found' };
    await AsyncStorage.setItem('neq_taste_pool', JSON.stringify(pool(100)));
    expect((await syncAll()).success).toBe(true);
    expect((await wipeCloudData()).success).toBe(true);
  });
});
