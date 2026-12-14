import { describe, it, expect, beforeEach, vi } from 'vitest';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { __resetStorage } from './_mocks/async-storage';

// 서버 응답을 테스트마다 바꾼다: fail=true 면 delete 가 { error } 를 돌려준다 (supabase-js 는 throw 안 함).
const server = { fail: false, deletes: 0, writes: 0 };
function query() {
  let isDelete = false;
  const q: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'update', 'in', 'order']) q[m] = () => q;
  q.upsert = q.insert = () => (server.writes++, q);
  q.delete = () => ((isDelete = true), q);
  q.single = async () => ({ data: { id: 'p1' }, error: null });
  q.then = (res: (v: unknown) => void) => {
    if (isDelete) server.deletes++;
    res(server.fail ? { data: null, error: { message: 'offline' } } : { data: [], error: null });
  };
  return q;
}
vi.mock('../supabase', () => ({
  ensureAuth: async () => {},
  getAuthUid: async () => 'u1',
  supabase: {
    from: () => query(),
  },
}));
vi.mock('../env', () => ({ env: { SUPABASE_URL: 'x', SUPABASE_ANON_KEY: 'y' } }));

const { wipeCloudData, pullFromServer, pushToServer } = await import('../sync');

beforeEach(() => {
  __resetStorage();
  server.fail = false;
  server.deletes = 0;
  server.writes = 0;
});

describe('초기화 서버 삭제', () => {
  it('실패하면 대기 표시가 남고 pull 이 막힌다 → 복구되면 pull 전에 다시 지운다', async () => {
    server.fail = true;
    expect((await wipeCloudData()).success).toBe(false);
    expect(await AsyncStorage.getItem('neq_cloud_wipe_pending')).toBe('1');
    expect((await pullFromServer()).success).toBe(false);

    server.fail = false;
    server.deletes = 0;
    expect((await pullFromServer()).success).toBe(true);
    expect(server.deletes).toBe(2); // saved_items + watch_reports 재삭제
    expect(await AsyncStorage.getItem('neq_cloud_wipe_pending')).toBeNull();
  });

  it('삭제 대기 중엔 push 도 서버에 쓰지 않는다', async () => {
    server.fail = true;
    await wipeCloudData();
    server.writes = 0;
    expect((await pushToServer()).success).toBe(false);
    expect(server.writes).toBe(0);
  });

  it('성공하면 대기 표시가 없다', async () => {
    expect((await wipeCloudData()).success).toBe(true);
    expect(await AsyncStorage.getItem('neq_cloud_wipe_pending')).toBeNull();
  });
});
