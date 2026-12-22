import { describe, it, expect } from 'vitest';
import { newSession, pickQuestion, shouldAsk, AXIS_ENDING } from '../tap-question';
import { axisStates, emptyPool, addAnswer } from '../taste-pool';

describe('shouldAsk', () => {
  it('하루 최대 2번 — 세션 규칙을 만족해도 오늘 2번 물었으면 안 묻는다', () => {
    const s = newSession(false);
    expect(shouldAsk(s, 10, false, 1)).toBe(true);
    expect(shouldAsk(s, 10, false, 2)).toBe(false);
  });
  it('첫 세션은 첫 저장 뒤 1번만', () => {
    const s = newSession(true);
    expect(shouldAsk(s, 10, false)).toBe(false);
    s.savedInSession = true;
    expect(shouldAsk(s, 10, false)).toBe(true);
    s.asked = 1;
    s.lastAskCard = 10;
    expect(shouldAsk(s, 40, false)).toBe(false);
  });
  it('이후 세션: 5장 전·15장 간격 안·2번 뒤·연속 2번 건너뜀·큐 중엔 안 물음', () => {
    const s = newSession(false);
    expect(shouldAsk(s, 4, false)).toBe(false);
    expect(shouldAsk(s, 5, false)).toBe(true);
    expect(shouldAsk(s, 5, true)).toBe(false);
    s.asked = 1;
    s.lastAskCard = 5;
    expect(shouldAsk(s, 19, false)).toBe(false);
    expect(shouldAsk(s, 20, false)).toBe(true);
    s.skipsInRow = 2;
    expect(shouldAsk(s, 40, false)).toBe(false);
    s.skipsInRow = 0;
    s.asked = 2;
    expect(shouldAsk(s, 60, false)).toBe(false);
  });
});

describe('pickQuestion', () => {
  const v = (x: number) => ({ v: [x, 0, 0, 0, 0, 0], c: [3, 1, 1, 1, 1, 1] });
  const cands = [{ item: 'slow', vibe: v(-2) }, { item: 'mid', vibe: v(0) }, { item: 'fast', vibe: v(2) }];
  const fresh = axisStates(emptyPool());
  it('방금 저장했으면 그 작품 이유', () => {
    expect(pickQuestion(newSession(false), fresh, '헤어질 결심', cands)).toMatchObject({ type: 'saved', title: '헤어질 결심' });
  });
  it('결이 갈리는 두 편이 있으면 pair (낮은 쪽 = -1)', () => {
    const q = pickQuestion(newSession(false), fresh, null, cands, () => 0);
    expect(q).toMatchObject({ type: 'pair', axis: 0, a: { item: 'slow', target: -1 }, b: { item: 'fast', target: 1 } });
    // 좌우 무작위 — 반대로 뽑혀도 각 작품의 방향은 그대로
    expect(pickQuestion(newSession(false), fresh, null, cands, () => 0.9)).toMatchObject({
      a: { item: 'fast', target: 1 },
      b: { item: 'slow', target: -1 },
    });
  });
  it('짝이 없으면 결말, 결말 확신이 높거나 직전에 물었으면 null', () => {
    expect(pickQuestion(newSession(false), fresh, null, [])).toMatchObject({ type: 'ending' });
    const sure = axisStates(addAnswer(addAnswer(emptyPool(), AXIS_ENDING, 1, 1), AXIS_ENDING, 1, 1));
    expect(pickQuestion(newSession(false), sure, null, [])).toBeNull();
    expect(pickQuestion({ ...newSession(false), lastType: 'ending' }, fresh, null, [])).toBeNull();
  });
});
