import { describe, it, expect } from 'vitest';
import { addAnswer, addVibeSignal, axisStates, emptyPool, interleave, pulledForward, quoteFor, resetAxis, scoreVibe, sortByPool, HALF_LIFE_DAYS } from '../taste-pool';

const slowLingering = { v: [-2, 0, 1, 2, 2, 0], c: [3, 3, 3, 3, 3, 3] };
const fastClosed = { v: [2, 0, -1, -2, -2, 0], c: [3, 3, 3, 3, 3, 3] };
const DAY = 86_400_000;

describe('taste-pool', () => {
  it('저장이 쌓이면 그 결 쪽으로 위치·확신도가 오른다', () => {
    let p = emptyPool();
    p = addVibeSignal(p, slowLingering, 'save', 1);
    const once = axisStates(p);
    p = addVibeSignal(p, slowLingering, 'save', 2);
    const twice = axisStates(p);
    expect(once[0].pos).toBeLessThan(-0.9);
    expect(twice[4].pos).toBeGreaterThan(0.9);
    expect(twice[0].conf).toBeGreaterThan(once[0].conf);
  });

  it('거름은 반대쪽으로, 탭 답은 한 축을 크게 민다', () => {
    const hid = axisStates(addVibeSignal(emptyPool(), fastClosed, 'hide', 1));
    expect(hid[0].pos).toBeLessThan(0);
    const ans = axisStates(addAnswer(emptyPool(), 4, 1, 1));
    expect(ans[4]).toMatchObject({ pos: 1 });
    expect(ans[4].conf).toBeGreaterThan(0.5);
    expect(ans[0].conf).toBe(0);
  });

  it('반감기만큼 지나면 확신도 근거가 절반', () => {
    const p = addAnswer(emptyPool(), 1, 1, 1);
    const later = resetAxis(p, 0, 1 + HALF_LIFE_DAYS * DAY);
    expect(later.n[1]).toBeCloseTo(p.n[1] / 2);
  });

  it('점수: 맞는 결이 높고, 확신도 낮으면 null', () => {
    const states = axisStates(addAnswer(addAnswer(emptyPool(), 0, -1, 1), 4, 1, 1));
    expect(scoreVibe(states, slowLingering)!).toBeGreaterThan(0);
    expect(scoreVibe(states, fastClosed)!).toBeLessThan(0);
    expect(scoreVibe(states, undefined)).toBeNull();
    expect(scoreVibe(axisStates(emptyPool()), slowLingering)).toBeNull();
  });

  it('인터리빙: 모든 카드 유지, 풀 1순위가 앞 2장 안, 점수 부족하면 그대로', () => {
    const items = ['a', 'b', 'c', 'd', 'e'];
    const scores: Record<string, number | null> = { a: 0, b: -1, c: -0.5, d: null, e: 2 };
    const { order, team } = interleave(items, (t) => scores[t], () => 0.9);
    expect([...order].sort()).toEqual(items);
    expect(order.slice(0, 2)).toContain('e');
    expect(team.get('e')).toBe('pool');
    const flat = interleave(items, (t) => (t === 'a' ? 1 : null));
    expect(flat.order).toBe(items);
    expect([...flat.team.values()].every((t) => t === 'base')).toBe(true);
  });
});

import { poolSummary } from '../taste-pool';
describe('poolSummary', () => {
  it('확신 있는 축만 문장으로, 없으면 undefined', () => {
    expect(poolSummary(axisStates(emptyPool()))).toBeUndefined();
    const s = poolSummary(axisStates(addAnswer(addAnswer(emptyPool(), 4, 1, 1), 0, -1, 1)));
    expect(s).toContain('여운이 남는 쪽');
    expect(s).toContain('느긋하게 쌓이는 쪽');
  });
});

describe('sortByPool', () => {
  it('점수 높은 순, 점수 없는 건 0, 같은 점수는 원래 순서', () => {
    const sc: Record<string, number | null> = { a: -1, b: null, c: 2, d: 0.5 };
    expect(sortByPool(['a', 'b', 'c', 'd'], (x) => sc[x])).toEqual(['c', 'd', 'b', 'a']);
  });
  it('점수 매긴 게 2개 미만이면 그대로', () => {
    expect(sortByPool(['a', 'b'], (x) => (x === 'a' ? 1 : null))).toEqual(['a', 'b']);
  });
});

describe('pulledForward (큐 pool_applied)', () => {
  it('정렬로 앞당겨진 항목만', () => {
    expect([...pulledForward(['a', 'b', 'c', 'd'], ['c', 'a', 'b', 'd'])]).toEqual(['c']);
    expect(pulledForward(['a', 'b'], ['a', 'b']).size).toBe(0);
  });
});

describe('quoteFor', () => {
  const lingering = { v: [0, 0, 0, 0, 2, 0], c: [1, 1, 1, 1, 3, 1] };
  const sure = (axis: number, pos: number) =>
    Array.from({ length: 6 }, (_, i) => (i === axis ? { pos, conf: 0.8 } : { pos: 0, conf: 0 }));

  it('같은 결로 저장한 작품을 인용', () => {
    const q = quoteFor(sure(4, 0.9), lingering, [{ title: '기생충', vibe: lingering }], []);
    expect(q).toEqual({ axis: 4, source: 'save', text: '「기생충」을 저장했죠\n여운이 남는 결이에요' });
  });
  it("'3편 고르기'로 고른 작품은 '골랐죠'", () => {
    expect(quoteFor(sure(4, 0.9), lingering, [{ title: '기생충', vibe: lingering, picked: true }], [])?.text).toBe(
      '「기생충」을 골랐죠\n여운이 남는 결이에요',
    );
  });
  it('답이 있으면 답을 먼저', () => {
    expect(quoteFor(sure(4, 0.9), lingering, [{ title: '기생충', vibe: lingering }], [{ axis: 4, target: 1 }])?.source).toBe('answer');
  });
  it('확신 낮거나 결이 반대거나 근거가 없으면 인용 안 함', () => {
    const weak = sure(4, 0.9).map((a, i) => (i === 4 ? { ...a, conf: 0.2 } : a));
    expect(quoteFor(weak, lingering, [{ title: '기생충', vibe: lingering }], [])).toBeNull();
    expect(quoteFor(sure(4, -0.9), lingering, [{ title: '기생충', vibe: lingering }], [])).toBeNull();
    expect(quoteFor(sure(4, 0.9), lingering, [], [])).toBeNull();
  });
});
