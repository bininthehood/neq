import { describe, it, expect, beforeEach, vi } from 'vitest';
import { __resetStorage } from './_mocks/async-storage';

vi.mock('../env', () => ({ env: { API_BASE_URL: 'http://t' } }));
const { confirmPoolAxis, getConfirmed, loadPool, resetPoolAxis, TASTE_POOL_KEYS } = await import('../taste-pool-store');

describe('취향 노트 맞아요', () => {
  beforeEach(() => __resetStorage());

  it('탭 답과 같은 무게로 풀을 굳히고, 접힘을 기억하고, 아니에요면 잊는다', async () => {
    const p = await confirmPoolAxis(2, -1);
    expect(p.n[2]).toBe(2.5);
    expect(p.s[2]).toBe(-2.5);
    expect(await getConfirmed()).toEqual({ 2: -1 });
    await resetPoolAxis(2);
    expect(await getConfirmed()).toEqual({});
    expect((await loadPool()).n[2]).toBe(0);
  });

  it('서버 사본 묶음에 들어간다', () => {
    expect(TASTE_POOL_KEYS).toContain('neq_taste_note_confirmed');
  });
});
