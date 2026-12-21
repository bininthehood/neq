import { describe, it, expect } from 'vitest';
import {
  classifySwipe,
  lockAxis,
  resolveAxis,
  revealOffset,
  settleReveal,
  TAP_MAX_DISTANCE,
  type SwipeEnd,
} from '../swipe-classify';

const end = (p: Partial<SwipeEnd>): SwipeEnd => ({
  axis: 0, dx: 0, dy: 0, vx: 0, vy: 0, hasPrev: true, hasNext: true, ...p,
});

describe('위 = 다음 작품', () => {
  it('80px 경계: 79 는 제자리, 80 은 다음', () => {
    expect(classifySwipe(end({ axis: 2, dy: -79 }))).toBe('none');
    expect(classifySwipe(end({ axis: 2, dy: -80 }))).toBe('next');
  });
  it('빠른 튕김은 30px 넘으면 다음', () => {
    expect(classifySwipe(end({ axis: 2, dy: -30, vy: -1200 }))).toBe('none');
    expect(classifySwipe(end({ axis: 2, dy: -31, vy: -1200 }))).toBe('next');
  });
  it('속도 600 이하는 튕김 아님', () => {
    expect(classifySwipe(end({ axis: 2, dy: -50, vy: -600 }))).toBe('none');
  });
  it('반대 방향 속도(위로 끌다 아래로 놓기)는 튕김 아님', () => {
    expect(classifySwipe(end({ axis: 2, dy: -50, vy: 1500 }))).toBe('none');
  });
  it('다음 작품이 아직 없으면 제자리', () => {
    expect(classifySwipe(end({ axis: 2, dy: -200, hasNext: false }))).toBe('none');
  });
});

describe('아래 = 이전 작품', () => {
  it('80px 경계', () => {
    expect(classifySwipe(end({ axis: 2, dy: 79 }))).toBe('none');
    expect(classifySwipe(end({ axis: 2, dy: 80 }))).toBe('prev');
  });
  it('첫 카드에서는 아래로 밀어도 제자리', () => {
    expect(classifySwipe(end({ axis: 2, dy: 300, vy: 2000, hasPrev: false }))).toBe('none');
  });
  it('튕김', () => {
    expect(classifySwipe(end({ axis: 2, dy: 40, vy: 900 }))).toBe('prev');
  });
});

describe('좌우 = 넘기지 않음 (가로는 큐 시작 노출 전용)', () => {
  it('멀리 밀어도, 튕겨도 none', () => {
    expect(classifySwipe(end({ axis: 1, dx: -300 }))).toBe('none');
    expect(classifySwipe(end({ axis: 1, dx: 300 }))).toBe('none');
    expect(classifySwipe(end({ axis: 1, dx: 35, vx: 1000 }))).toBe('none');
  });
});

describe('방향 잠금 (첫 10px)', () => {
  it('10px 전에는 미정', () => {
    expect(lockAxis(0, 6, -7)).toBe(0);
  });
  it('처음 세로로 움직이면 이후 옆으로 크게 가도 세로', () => {
    const axis = lockAxis(0, 3, -12);
    expect(axis).toBe(2);
    expect(lockAxis(axis, -200, -40)).toBe(2);
    expect(classifySwipe(end({ axis, dx: -200, dy: -40 }))).toBe('none');
  });
  it('처음 가로로 움직이면 이후 위로 크게 가도 가로 = 넘기지 않음', () => {
    const axis = lockAxis(0, -12, -4);
    expect(axis).toBe(1);
    expect(classifySwipe(end({ axis, dx: -90, dy: -300 }))).toBe('none');
  });
  it('10px 미만 끝: 큰 축, 동률 세로', () => {
    expect(resolveAxis(0, 5, 5)).toBe(2);
    expect(resolveAxis(0, 6, 5)).toBe(1);
  });
  it('탭 크기 움직임은 아무 일 없음', () => {
    expect(classifySwipe(end({ dx: 3, dy: -4 }))).toBe('none');
  });
});

describe('왼쪽 = 큐 시작 버튼 노출 (2026-12-21)', () => {
  const W = 117; // 390 × 0.3
  it('왼쪽으로 밀면 W 까지만 밀리고 멈춘다', () => {
    expect(revealOffset(0, -50, W)).toBe(-50);
    expect(revealOffset(0, -300, W)).toBe(-W);
  });
  it('닫힌 카드는 오른쪽으로 안 밀린다', () => {
    expect(revealOffset(0, 80, W)).toBe(0);
  });
  it('열린 카드는 오른쪽으로 밀어 닫는다', () => {
    expect(revealOffset(-W, 40, W)).toBe(-W + 40);
    expect(revealOffset(-W, 200, W)).toBe(0);
    expect(settleReveal(-W, 70, 0, W)).toBe(false);
    expect(settleReveal(-W, 40, 0, W)).toBe(true);
  });
  it('절반(58.5px) 넘게 밀어야 열린 채로 남는다', () => {
    expect(settleReveal(0, -58, 0, W)).toBe(false);
    expect(settleReveal(0, -59, 0, W)).toBe(true);
  });
  it('빠른 튕김은 방향대로', () => {
    expect(settleReveal(0, -35, -1000, W)).toBe(true);
    expect(settleReveal(-W, 35, 1000, W)).toBe(false);
  });
  it('끈 방향과 반대 튕김은 튕김 방향을 따른다', () => {
    expect(settleReveal(0, -100, 700, W)).toBe(false);
    expect(settleReveal(-W, 50, -700, W)).toBe(true);
  });
  it('닫히는 중(-40)에 다시 잡으면 그 자리에서 이어진다 — 튀지 않음', () => {
    expect(revealOffset(-40, 0, W)).toBe(-40);
    expect(revealOffset(-40, -20, W)).toBe(-60);
    expect(settleReveal(-40, -20, 0, W)).toBe(true);
    expect(settleReveal(-40, 5, 0, W)).toBe(false);
  });
  it('폭 측정 전(0)엔 튕겨도 열리지 않는다', () => {
    expect(settleReveal(0, -200, -2000, 0)).toBe(false);
  });
});

describe('대각선·탭 충돌 없음', () => {
  it('대각선(가로 우세) 시작은 가로 고정 → 넘기지 않고 노출만', () => {
    const axis = lockAxis(0, -11, -9);
    expect(axis).toBe(1);
    expect(classifySwipe(end({ axis, dx: -120, dy: -150, vy: -1500 }))).toBe('none');
    expect(settleReveal(0, -120, 0, 117)).toBe(true);
  });
  it('대각선(세로 우세) 시작은 세로 고정 → 넘기고 노출 안 함', () => {
    const axis = lockAxis(0, -9, -11);
    expect(axis).toBe(2);
    expect(classifySwipe(end({ axis, dx: -150, dy: -120 }))).toBe('next');
  });
  it('탭·더블탭 허용 거리(8px)는 축 잠금(10px) 전이라 가로 노출과 겹치지 않음', () => {
    expect(lockAxis(0, -TAP_MAX_DISTANCE, 0)).toBe(0);
  });
});
