import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchGroupedSearch, fetchTitleSearch, TITLE_SEARCH_LIMIT_MS } from '../search';

const run = () => fetchTitleSearch('', 'x', new AbortController());

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('fetchTitleSearch — 실패와 결과 0건 구분', () => {
  it('200 + 빈 배열만 결과 0건', async () => {
    vi.stubGlobal('fetch', async () => new Response('[]'));
    expect(await run()).toEqual({ data: [], failure: null });
  });

  it('응답 오류는 http_error + status', async () => {
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 502 }));
    expect(await run()).toEqual({ data: null, failure: { reason: 'http_error', status: 502 } });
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

describe('fetchGroupedSearch', () => {
  const grouped = () => fetchGroupedSearch('', 'x', new AbortController());

  it('grouped=1 로 부르고 0건 묶음은 성공', async () => {
    const empty = { works: [], directors: [], actors: [] };
    const fetchMock = vi.fn(async (_url: string) => new Response(JSON.stringify(empty)));
    vi.stubGlobal('fetch', fetchMock);
    expect(await grouped()).toEqual({ data: empty, failure: null });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/search?q=x&grouped=1');
  });

  it('502 와 모양이 다른 본문은 실패', async () => {
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 502 }));
    expect((await grouped()).failure).toEqual({ reason: 'http_error', status: 502 });
    vi.stubGlobal('fetch', async () => new Response('{}'));
    expect((await grouped()).failure).toEqual({ reason: 'network_error' });
  });
});
