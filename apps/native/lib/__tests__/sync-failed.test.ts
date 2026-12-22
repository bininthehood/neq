import { describe, it, expect, beforeEach, vi } from 'vitest';
import { __resetStorage } from './_mocks/async-storage';

// 테이블·동작별로 돌려줄 오류. 없으면 성공.
const fail: Record<string, { code?: string; message?: string }> = {};
let noProfile = false;
function query(table: string) {
  let op = 'select';
  const q: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'in', 'order']) q[m] = () => q;
  for (const o of ['upsert', 'insert', 'update', 'delete']) q[o] = () => ((op = o), q);
  const result = () => {
    const error = fail[`${table}:${op}`] ?? null;
    if (table === 'profiles' && op === 'select' && noProfile) return { data: null, error: { code: 'PGRST116', message: 'no rows' } };
    return { data: error ? null : table === 'profiles' ? { id: 'p1' } : [], error };
  };
  q.single = async () => result();
  q.then = (res: (v: unknown) => void) => res(result());
  return q;
}
vi.mock('../supabase', () => ({
  ensureAuth: async () => {},
  getAuthUid: async () => 'u1',
  supabase: { from: (t: string) => query(t) },
}));
vi.mock('../env', () => ({ env: { SUPABASE_URL: 'x', SUPABASE_ANON_KEY: 'y' } }));
const track = vi.fn();
const registerSuperProps = vi.fn();
vi.mock('../analytics', () => ({ track, registerSuperProps }));

const { pushToServer, pullFromServer, reportSyncError, __resetSyncErrorReports } = await import('../sync');
const { addSaved } = await import('../store');

beforeEach(() => {
  __resetStorage();
  __resetSyncErrorReports();
  for (const k of Object.keys(fail)) delete fail[k];
  noProfile = false;
  track.mockClear();
  registerSuperProps.mockClear();
});

const rec = { tmdbId: 1, title: 't', titleEn: '', type: 'movie', reason: '', posterUrl: null, rating: 0, date: '', overview: '', providers: [], watchLink: null } as never;

describe('sync_failed', () => {
  it('saved_items upsert 오류를 삼키지 않는다 — 이벤트 + success=false', async () => {
    await addSaved(rec);
    fail['saved_items:upsert'] = { code: '42501', message: 'new row violates row-level security policy for table "saved_items"' };
    const r = await pushToServer();
    expect(r.success).toBe(false);
    expect(track).toHaveBeenCalledWith('sync_failed', {
      table: 'saved_items',
      op: 'upsert',
      code: '42501',
      message: 'new row violates row-level security policy for table "saved_items"',
    });
  });

  it('pull select 오류도 남긴다', async () => {
    fail['watch_reports:select'] = { code: '57014', message: 'canceling statement due to statement timeout' };
    expect((await pullFromServer()).success).toBe(false);
    expect(track).toHaveBeenCalledWith('sync_failed', expect.objectContaining({ table: 'watch_reports', op: 'select', code: '57014' }));
  });

  it('성공 경로는 이벤트 없음, 프로필 없음(PGRST116)은 오류가 아니다', async () => {
    expect((await pushToServer()).success).toBe(true);
    noProfile = true;
    await pushToServer();
    expect(track).not.toHaveBeenCalled();
  });

  it('같은 오류는 세션당 1번, 전체 5번까지', () => {
    for (let i = 0; i < 3; i++) reportSyncError('saved_items', 'upsert', { code: 'X' });
    expect(track).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 10; i++) reportSyncError('saved_items', 'upsert', { code: `C${i}` });
    expect(track).toHaveBeenCalledTimes(5);
  });

  it('메시지는 80자, UUID·긴 숫자는 지운다', () => {
    reportSyncError('t', 'o', { message: `key 0a1b2c3d-1111-2222-3333-444455556666 id 123456 ${'x'.repeat(200)}` });
    const props = track.mock.calls[0][1];
    expect(props.code).toBe('unknown');
    expect(props.message).toMatch(/^key <id> id # x+$/);
    expect(props.message.length).toBe(80);
  });

  it('auth uid 를 슈퍼 속성으로 붙인다 (identify 아님)', async () => {
    await pushToServer();
    expect(registerSuperProps).toHaveBeenCalledWith({ auth_uid: 'u1' });
  });
});
