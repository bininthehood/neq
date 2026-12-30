import { describe, it, expect } from 'vitest';
import { searchFailureHint } from '@neq/core';
import { loadErrorMessage } from '../load-error';

describe('loadErrorMessage', () => {
  it('429 일일 상한 → 해요체, 원문 JSON 안 보임', () => {
    const m = loadErrorMessage('추천 요청 실패 (429) {"error":"오늘의 추천 요청 한도에 도달했습니다."}');
    expect(m).toContain('조금 뒤 다시 시도해 주세요');
    expect(m).not.toContain('{');
  });
  it('네트워크 끊김', () => {
    expect(loadErrorMessage('fetch failed: 네트워크 연결이 유실되었습니다.')).toContain('인터넷 연결');
    expect(loadErrorMessage('Network request failed')).toContain('인터넷 연결');
  });
  it('그 밖(503·빈 값) → 기본 문구', () => {
    expect(loadErrorMessage('추천 요청 실패 (503) {"error":"x"}')).toBe('잠시 후 다시 시도해 주세요');
    expect(loadErrorMessage(undefined)).toBe('잠시 후 다시 시도해 주세요');
  });
});

it.each(['timeout', 'network_error', 'http_error'] as const)('검색 실패 코드 %s 는 웹과 같은 문구', (reason) => {
  expect(loadErrorMessage(reason)).toBe(searchFailureHint(reason));
});
