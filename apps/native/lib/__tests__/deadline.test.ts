import { describe, it, expect, vi, afterEach } from 'vitest';
import { withDeadline, DeadlineError } from '../deadline';

afterEach(() => vi.useRealTimers());

describe('withDeadline — 폴백 요청 무한 대기 차단', () => {
  it('제때 끝나면 값 그대로', async () => {
    expect(await withDeadline(1000, new AbortController().signal, async () => 7)).toBe(7);
  });

  it('응답이 매달리면 제한 시간에 DeadlineError + 요청 signal 끊김', async () => {
    vi.useFakeTimers();
    let inner: AbortSignal | null = null;
    const p = withDeadline(10_000, new AbortController().signal, (s) => {
      inner = s;
      return new Promise<number>(() => {}); // 영원히 안 옴 (서버 멈춤)
    });
    const assertion = expect(p).rejects.toBeInstanceOf(DeadlineError);
    await vi.advanceTimersByTimeAsync(10_000);
    await assertion;
    expect(inner!.aborted).toBe(true);
  });

  it('부모(새 로드)가 끊기면 요청도 끊김', async () => {
    const parent = new AbortController();
    let inner: AbortSignal | null = null;
    const p = withDeadline(10_000, parent.signal, (s) => {
      inner = s;
      return new Promise<number>((_, reject) => s.addEventListener('abort', () => reject(new Error('aborted'))));
    });
    parent.abort();
    await expect(p).rejects.toThrow('aborted');
    expect(inner!.aborted).toBe(true);
  });
});
