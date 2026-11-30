/**
 * 추천 로드 오류 → 화면 문구 (2026-11-30 QA). 서버 원문(JSON·격식체·영문 "fetch failed")을 그대로 보이지 않게.
 * 입력은 lib/api 가 던지는 `추천 요청 실패 (<status>) <body>` 또는 fetch 오류 메시지.
 */
export function loadErrorMessage(raw: string | null | undefined): string {
  const s = raw ?? '';
  if (/\(429\)/.test(s)) return '추천 요청이 몰려 잠시 쉬고 있어요. 조금 뒤 다시 시도해 주세요';
  if (/fetch failed|network|네트워크|인터넷|timed? ?out/i.test(s)) return '인터넷 연결을 확인하고 다시 시도해 주세요';
  return '잠시 후 다시 시도해 주세요';
}
