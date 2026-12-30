import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchTitleSearch, TITLE_SEARCH_LIMIT_MS } from '../search';

const run = () => fetchTitleSearch('', 'x', new AbortController());

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('fetchTitleSearch — 실패와 결과 0건 구분', () => {
  it('200 + 빈 배열만 결과 0건', async () => {
    vi.stubGlobal('fetch', async () => new Response('[]'));
    expect(await run()).toEqual({ items: [], failure: null });
  });

  it('응답 오류는 http_error + status', async () => {
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 502 }));
    expect(await run()).toEqual({ items: null, failure: { reason: 'http_error', status: 502 } });
  });

  it('네트워크 예외·엉뚱한 본문은 network_error', async () => {
    vi.stubGlobal('fetch', async () => { throw new TypeError('Network request failed'); });
    expect((await run()).failure).toEqual({ reason: 'network_error' });
    vi.stubGlobal('fetch', async () => new Response('<html>'));
    expect((await run()).failure).toEqual({ reason: 'network_error' });
  });

  it('응답이 없으면 제한 시간 뒤 실패', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', (_: string, init: RequestInit) =>
      new Promise((_r, reject) => init.signal!.addEventListener('abort', () => reject(new Error('Aborted')))));
    const p = run();
    await vi.advanceTimersByTimeAsync(TITLE_SEARCH_LIMIT_MS);
    expect((await p).failure).toEqual({ reason: 'timeout' });
  });
});
