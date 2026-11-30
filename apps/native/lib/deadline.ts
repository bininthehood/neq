/**
 * 시간 제한 실행 (2026-11-30 QA). 첫 카드 타임아웃 뒤 비스트리밍 폴백 요청에 제한이 없어 서버가 매달리면
 * 스켈레톤이 끝없이 돌던 문제(막는 버그 기준: 무한 로딩) — 제한을 넘기면 끊고 DeadlineError 로 실패시켜
 * 오류 화면("다시 시도")으로 보낸다. parent 가 끊기면(새 로드) 같이 끊는다.
 */
export class DeadlineError extends Error {
  constructor(ms: number) {
    super(`추천 응답이 ${Math.round(ms / 1000)}초 안에 오지 않았어요`);
    this.name = 'DeadlineError';
  }
}

export async function withDeadline<T>(
  ms: number,
  parent: AbortSignal,
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const ac = new AbortController();
  const onParent = () => ac.abort();
  if (parent.aborted) ac.abort();
  else parent.addEventListener('abort', onParent, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      ac.abort();
      reject(new DeadlineError(ms));
    }, ms);
  });
  try {
    return await Promise.race([run(ac.signal), deadline]);
  } finally {
    clearTimeout(timer);
    parent.removeEventListener('abort', onParent);
  }
}
