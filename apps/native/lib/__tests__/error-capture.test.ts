import { describe, it, expect, beforeEach, vi } from 'vitest';
import { scrubMessage, scrubExceptionEvent, installErrorCapture, __resetErrorCapture } from '../error-capture';

describe('scrubMessage — 오류 메시지 개인정보 제거', () => {
  it('URL 쿼리(검색어)·이메일·긴 숫자·JWT 제거', () => {
    const s = scrubMessage(
      'fetch failed https://neq.me/api/search?q=내이름&x=1 for a.b@c.com 01012345678 eyJhbGciOi.eyJzdWIi.sig',
    );
    expect(s).not.toContain('내이름');
    expect(s).not.toContain('a.b@c.com');
    expect(s).not.toContain('01012345678');
    expect(s).not.toContain('eyJ');
    expect(s).toContain('https://neq.me/api/search?[redacted]');
  });
  it('300자 자름, 문자열 아닌 입력도 안전', () => {
    expect(scrubMessage('x'.repeat(1000)).length).toBeLessThanOrEqual(301);
    expect(scrubMessage(undefined)).toBe('');
  });
});

describe('scrubExceptionEvent', () => {
  it('$exception 값·프레임 소스 줄 제거, 다른 이벤트는 그대로', () => {
    const ev = {
      event: '$exception',
      properties: {
        $exception_list: [
          { type: 'Error', value: 'bad a@b.com', stacktrace: { type: 'raw', frames: [{ filename: 'x.js', lineno: 1, context_line: 'secret', vars: { a: 1 } }] } },
        ],
      },
    };
    const out = scrubExceptionEvent(ev)!;
    const ex = (out.properties!.$exception_list as Array<Record<string, any>>)[0];
    expect(ex.value).toBe('bad [email]');
    expect(ex.stacktrace.frames[0]).toEqual({ filename: 'x.js', lineno: 1 });
    const other = { event: 'card_saved', properties: { title: 'a@b.com' } };
    expect(scrubExceptionEvent(other)).toEqual({ event: 'card_saved', properties: { title: 'a@b.com' } });
    expect(scrubExceptionEvent(null)).toBeNull();
  });
});

describe('installErrorCapture', () => {
  beforeEach(() => __resetErrorCapture());

  it('처리 안 된 오류 → captureException + 원래 핸들러 호출, fatal 은 flush', () => {
    const client = { captureException: vi.fn(), flush: vi.fn(() => Promise.resolve()) };
    const prev = vi.fn();
    let handler: (e: unknown, f?: boolean) => void = () => {};
    let tracker: { onUnhandled: (id: number, e: unknown) => void } | null = null;
    const g = {
      ErrorUtils: { getGlobalHandler: () => prev, setGlobalHandler: (h: typeof handler) => (handler = h) },
      HermesInternal: { hasPromise: () => true, enablePromiseRejectionTracker: (o: any) => (tracker = o) },
    };
    expect(installErrorCapture(client as never, g)).toEqual(['uncaught', 'rejection']);
    const err = new Error('boom');
    handler(err, true);
    expect(client.captureException).toHaveBeenCalledWith(err, { error_source: 'uncaught', $exception_level: 'fatal' });
    expect(client.flush).toHaveBeenCalled();
    expect(prev).toHaveBeenCalledWith(err, true);
    tracker!.onUnhandled(1, 'rej');
    expect(client.captureException).toHaveBeenCalledWith('rej', { error_source: 'unhandled_rejection' });
    expect(installErrorCapture(client as never, g)).toEqual([]); // 1회만
  });

  it('captureException 이 던져도 원래 핸들러는 호출', () => {
    const client = { captureException: vi.fn(() => { throw new Error('x'); }), flush: vi.fn() };
    const prev = vi.fn();
    let handler: (e: unknown, f?: boolean) => void = () => {};
    installErrorCapture(client as never, { ErrorUtils: { getGlobalHandler: () => prev, setGlobalHandler: (h: typeof handler) => (handler = h) } });
    handler(new Error('a'), false);
    expect(prev).toHaveBeenCalled();
  });
});
