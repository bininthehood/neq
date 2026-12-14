import { describe, it, expect, beforeEach, vi } from 'vitest';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { __resetStorage } from './_mocks/async-storage';

// 로그아웃은 기기 저장 목록을 비우므로, 계정에 올라갔다고 확인될 때만 진행해야 한다.
const server = { upsertError: null as null | { message: string }, signedOut: 0 };
function query() {
  const q: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'update', 'in', 'order', 'insert', 'delete']) q[m] = () => q;
  let isUpsert = false;
  q.upsert = () => ((isUpsert = true), q);
  q.single = async () => ({ data: { id: 'p1', account_prefs: null }, error: null });
  q.then = (res: (v: unknown) => void) =>
    res({ data: [], error: isUpsert ? server.upsertError : null });
  return q;
}
vi.mock('../supabase', () => ({
  ensureAuth: async () => {},
  resetAuth: () => {},
  getAuthUid: async () => 'apple-user',
  supabase: {
    from: () => query(),
    auth: { signOut: async () => ((server.signedOut += 1), { error: null }) },
  },
}));
vi.mock('../env', () => ({ env: { SUPABASE_URL: 'x', SUPABASE_ANON_KEY: 'y' } }));
vi.mock('expo-apple-authentication', () => ({}));

const { signOutAccount } = await import('../account');
const { addSaved, getSaved, archiveItem, getArchivedIds } = await import('../store');

const rec = { tmdbId: 1, title: 'a', titleEn: '', type: 'movie', reason: '', posterUrl: null, rating: 0, date: '', overview: '', providers: [], watchLink: null } as never;

beforeEach(() => {
  __resetStorage();
  server.upsertError = null;
  server.signedOut = 0;
});

describe('로그아웃', () => {
  it('업로드가 실패하면 기기 데이터를 지우지 않고 offline 으로 거절', async () => {
    await addSaved(rec);
    server.upsertError = { message: 'rls' };
    await expect(signOutAccount()).rejects.toMatchObject({ reason: 'offline' });
    expect(await getSaved()).toHaveLength(1);
    expect(server.signedOut).toBe(0);
  });

  it('첫 번째가 아닌 취향이 켜져 있으면 거절 (그 취향 시청 기록은 업로드되지 않음)', async () => {
    // 목 randomUUID().slice(0,8) 가 겹쳐서 createPersona 대신 직접 기록
    await AsyncStorage.setItem('neq_personas', JSON.stringify([{ id: 'p-a', name: '하나' }, { id: 'p-b', name: '둘' }]));
    await AsyncStorage.setItem('neq_active_persona_id', 'p-b');
    await addSaved(rec);
    await expect(signOutAccount()).rejects.toMatchObject({ reason: 'persona' });
    expect(await getSaved()).toHaveLength(1);
  });

  it('업로드되면 저장 목록·보관함을 비우고 새 익명 세션으로', async () => {
    await addSaved(rec);
    await archiveItem(1);
    await signOutAccount();
    expect(await getSaved()).toHaveLength(0);
    // 남으면 로그아웃 뒤 같은 작품을 다시 저장하는 순간 보관함으로 숨겨진다
    expect(await getArchivedIds()).toEqual([]);
    expect(server.signedOut).toBe(1);
  });
});
