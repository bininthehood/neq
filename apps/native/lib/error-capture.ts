/**
 * 네이티브 JS 오류 수집 (1.1.0 출시 조건, 2026-11-30).
 *
 * PostHog `$exception` 으로 보낸다 — 새 서비스 계정 불필요. SDK 의 `errorTracking.autocapture` 를 쓰지 않고
 * 직접 핸들러를 거는 이유: 프로젝트 원격 설정 `errorTracking.autocaptureExceptions=false`(웹 포함 프로젝트
 * 공용 스위치)면 SDK 자동 수집이 원격 설정 로드 뒤 꺼진다. `captureException` 수동 호출은 그 스위치와 무관.
 *
 * - 처리 안 된 JS 오류: ErrorUtils 전역 핸들러를 감싸고 원래 핸들러(RedBox·크래시)는 그대로 호출.
 * - 처리 안 된 Promise 거부: Hermes 거부 추적기. dev 의 RN 경고를 대체하므로 dev 에서는 console.warn 유지.
 * - 개인정보: 메시지의 URL 쿼리(검색어)·이메일·긴 숫자·토큰을 지우고 300자로 자른다. 프레임 vars·소스 줄 제거.
 * - 네이티브(Swift/Kotlin) 크래시는 범위 밖 — JS 오류만.
 *
 * RN import 없음 (vitest 에서 전역 가짜로 검사).
 */
import type { PostHog } from 'posthog-react-native';

type Capture = Pick<PostHog, 'captureException' | 'flush'>;

const MAX_LEN = 300;

/** 오류 메시지에서 개인정보가 될 수 있는 부분을 지운다. */
export function scrubMessage(input: unknown): string {
  let s = typeof input === 'string' ? input : String(input ?? '');
  s = s
    .replace(/https?:\/\/[^\s"'<>]+/gi, (url) => url.replace(/[?#].*$/, '?[redacted]'))
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[token]')
    .replace(/\b(?:bearer|apikey|token)[\s:=]+\S+/gi, '[token]')
    .replace(/\d{6,}/g, '[num]');
  return s.length > MAX_LEN ? `${s.slice(0, MAX_LEN)}…` : s;
}

type CaptureEventLike = { event: string; properties?: Record<string, unknown> } | null;

/** before_send — `$exception` 만 손본다. 나머지 이벤트는 그대로. */
export function scrubExceptionEvent<T extends CaptureEventLike>(event: T): T {
  if (!event || event.event !== '$exception' || !event.properties) return event;
  const list = event.properties.$exception_list;
  if (!Array.isArray(list)) return event;
  event.properties.$exception_list = list.map((ex: Record<string, unknown>) => {
    const out: Record<string, unknown> = { ...ex, value: scrubMessage(ex.value) };
    const st = ex.stacktrace as { frames?: Record<string, unknown>[] } | undefined;
    if (st?.frames) {
      out.stacktrace = {
        ...st,
        frames: st.frames.map(({ vars: _v, context_line: _c, pre_context: _p, post_context: _q, ...f }) => f),
      };
    }
    return out;
  });
  return event;
}

type G = {
  ErrorUtils?: {
    getGlobalHandler?: () => ((e: unknown, isFatal?: boolean) => void) | undefined;
    setGlobalHandler?: (h: (e: unknown, isFatal?: boolean) => void) => void;
  };
  HermesInternal?: {
    hasPromise?: () => boolean;
    enablePromiseRejectionTracker?: (o: {
      allRejections: boolean;
      onUnhandled: (id: number, err: unknown) => void;
      onHandled: () => void;
    }) => void;
  };
};

let installed = false;

/** 앱 수명 동안 1회. 반환값 = 건 핸들러 종류 (검증·로그용). */
export function installErrorCapture(client: Capture, g: G = globalThis as G, isDev = false): string[] {
  if (installed) return [];
  installed = true;
  const done: string[] = [];
  const eu = g.ErrorUtils;
  if (eu?.getGlobalHandler && eu.setGlobalHandler) {
    const prev = eu.getGlobalHandler();
    eu.setGlobalHandler((error, isFatal) => {
      try {
        client.captureException(error, { error_source: 'uncaught', ...(isFatal ? { $exception_level: 'fatal' } : {}) });
        if (isFatal) void client.flush().catch(() => {});
      } catch {}
      prev?.(error, isFatal);
    });
    done.push('uncaught');
  }
  const hi = g.HermesInternal;
  if (hi?.enablePromiseRejectionTracker && hi.hasPromise?.()) {
    hi.enablePromiseRejectionTracker({
      allRejections: true,
      onUnhandled: (_id, err) => {
        try {
          client.captureException(err, { error_source: 'unhandled_rejection' });
        } catch {}
        // eslint-disable-next-line no-console
        if (isDev) console.warn('[unhandled promise rejection]', err);
      },
      onHandled: () => {},
    });
    done.push('rejection');
  }
  return done;
}

/** 테스트 전용 */
export function __resetErrorCapture(): void {
  installed = false;
}
