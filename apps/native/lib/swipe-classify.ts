/**
 * Discover 카드 스와이프 판정 — 순수 함수 (1.1.0 숏폼식 조작, 2026-11-27).
 * `app/index.tsx` 의 Pan onUpdate/onEnd 가 UI 스레드에서 호출하므로 모두 worklet.
 * 탭·더블탭은 별도 `Gesture.Tap` 이 판정.
 *
 * 조작: 위 = 다음 작품 · 아래 = 이전 작품 · 왼쪽 = 카드가 REVEAL_RATIO 만큼 밀려 '큐 시작' 버튼 노출
 * (2026-12-21) · 오른쪽 = 다시 닫기.
 * 임계 (DESIGN.md 터치 임계): 세로 80px 또는 빠른 튕김(600px/s + 30px).
 * 상수는 실기기 손맛 조정용 손잡이 — 바꾸면 테스트 경계도 같이 바꾼다.
 * 방향 잠금: 처음 10px 움직인 축으로 고정 → 옆으로 시작한 끌기는 끝까지 무시(세로 넘김으로 새지 않음).
 */

export const SWIPE_Y_THRESHOLD = 80;
export const VELOCITY_THRESHOLD = 600;
export const VELOCITY_TRIGGER_DISTANCE = 30;
export const AXIS_LOCK_DISTANCE = 10;
export const TAP_MAX_DISTANCE = 8;
export const TAP_MAX_MS = 300;
/** 더블탭 두 번째 탭 대기. 한 번 탭(상세)이 이만큼 늦게 열린다 — 실기기에서 200~250 사이로 조정. */
export const DOUBLE_TAP_MAX_DELAY = 250;

/** 0 = 아직 미정, 1 = 가로, 2 = 세로 */
export type Axis = 0 | 1 | 2;
export type SwipeAction = 'next' | 'prev' | 'none';

/** 처음 10px 이동 방향으로 축 고정. 이미 고정됐으면 그대로. */
export function lockAxis(current: Axis, dx: number, dy: number): Axis {
  'worklet';
  if (current !== 0) return current;
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (Math.max(ax, ay) < AXIS_LOCK_DISTANCE) return 0;
  return ax > ay ? 1 : 2;
}

/** 축이 미정(10px 미만으로 끝난 짧은 움직임)이면 큰 쪽. 동률은 세로. */
export function resolveAxis(locked: Axis, dx: number, dy: number): 1 | 2 {
  'worklet';
  if (locked !== 0) return locked;
  return Math.abs(dx) > Math.abs(dy) ? 1 : 2;
}

export interface SwipeEnd {
  axis: Axis;
  dx: number;
  dy: number;
  vx: number;
  vy: number;
  /** 이전 작품이 있는지 (첫 카드면 아래 = none) */
  hasPrev: boolean;
  /** 다음 작품이 이미 받아져 있는지 (없으면 위 = none, 고무줄 복귀) */
  hasNext: boolean;
}

function passed(d: number, v: number, threshold: number): boolean {
  'worklet';
  if (Math.abs(d) >= threshold) return true;
  // 튕김은 같은 방향 속도 + 최소 거리
  return Math.abs(v) > VELOCITY_THRESHOLD && Math.sign(v) === Math.sign(d) && Math.abs(d) > VELOCITY_TRIGGER_DISTANCE;
}

export function classifySwipe(e: SwipeEnd): SwipeAction {
  'worklet';
  const axis = resolveAxis(e.axis, e.dx, e.dy);
  // 가로는 넘김이 아니라 큐 시작 버튼 노출 (revealOffset / settleReveal)
  if (axis === 1) return 'none';
  if (!passed(e.dy, e.vy, SWIPE_Y_THRESHOLD)) return 'none';
  if (e.dy < 0) return e.hasNext ? 'next' : 'none';
  return e.hasPrev ? 'prev' : 'none';
}

/** 왼쪽으로 밀 때 카드가 멈추는 거리 = 화면 폭 비율. 실기기 손맛 조정용 손잡이. */
export const REVEAL_RATIO = 0.3;

/**
 * 가로 끌기 중 카드 x 오프셋. baseX = 끌기 시작 순간 카드 x (닫힘 0 / 열림 -revealW / 닫히는·열리는 중이면 그 사이 값 —
 * 보간 중에 다시 잡아도 카드가 손가락 아래에서 이어진다). 0 ~ -revealW 밖으로는 안 밀린다.
 */
export function revealOffset(baseX: number, dx: number, revealW: number): number {
  'worklet';
  const x = baseX + dx;
  return Math.min(0, Math.max(-revealW, x));
}

/** 손을 뗄 때 열린 채로 둘지. 빠른 튕김은 방향대로, 아니면 절반 넘게 밀렸는지. */
export function settleReveal(baseX: number, dx: number, vx: number, revealW: number): boolean {
  'worklet';
  if (revealW <= 0) return false; // 폭 측정 전엔 열지 않는다 (보이지 않는 열림 = 다음 탭 삼킴)
  // 튕김은 끈 방향과 반대여도 튕김 방향을 따른다 (iOS 스와이프 액션과 같은 손맛)
  if (Math.abs(vx) > VELOCITY_THRESHOLD && Math.abs(dx) > VELOCITY_TRIGGER_DISTANCE) return vx < 0;
  return revealOffset(baseX, dx, revealW) < -revealW / 2;
}
