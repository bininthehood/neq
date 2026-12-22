/**
 * 한 번 탭 질문 — 언제 묻고 무엇을 물을지 (순수 함수, 항목 258 D).
 *
 * 빈도 (제임스 확정):
 *   첫 세션: 첫 저장 뒤 1번만 · 이후 세션: 최대 2번 · 질문 사이 최소 15장 · 세션 시작 5장 전에는 안 물음
 *   2번 연속 건너뛰면 그 세션에서는 더 묻지 않음 · 큐 진행 중엔 안 물음 · 하루 최대 2번(세션 합산)
 * 질문 3종: pair(둘 중 지금) · saved(방금 저장한 이유) · ending(결말 취향).
 * 답하면 풀에 바로 반영 → 발견 덱이 다음 카드부터 재정렬 (useTastePool).
 */
import type { Vibe } from '@neq/core';
import type { AxisState } from './taste-pool';

export const MIN_GAP_CARDS = 15;
export const MIN_CARDS_BEFORE_FIRST = 5;
export const MAX_SKIPS_IN_ROW = 2;
/** 하루 최대 질문 수 — 세션이 앱 실행 기준이라 자주 여는 사람에게 몰리지 않게 (2026-12-22 제임스 결정). */
export const MAX_PER_DAY = 2;
/** 저장 뒤 이 장 수 안에 넘기면 '방금 저장한 이유'를 묻는다. */
export const SAVED_RECENT_CARDS = 2;

export const AXIS_FOCUS = 3;
export const AXIS_ENDING = 4;

export interface SessionState {
  firstSession: boolean;
  asked: number;
  lastAskCard: number;
  skipsInRow: number;
  savedInSession: boolean;
  lastType: QuestionType | null;
}

export const newSession = (firstSession: boolean): SessionState => ({
  firstSession,
  asked: 0,
  lastAskCard: -Infinity,
  skipsInRow: 0,
  savedInSession: false,
  lastType: null,
});

export function shouldAsk(s: SessionState, cardsSeen: number, inMix: boolean, askedToday = 0): boolean {
  if (inMix || s.skipsInRow >= MAX_SKIPS_IN_ROW || askedToday >= MAX_PER_DAY) return false;
  if (cardsSeen < MIN_CARDS_BEFORE_FIRST || cardsSeen - s.lastAskCard < MIN_GAP_CARDS) return false;
  if (s.firstSession) return s.savedInSession && s.asked < 1;
  return s.asked < 2;
}

export type QuestionType = 'pair' | 'saved' | 'ending';

export interface PairOption<T> {
  item: T;
  /** 고르면 이 축을 이 방향(-1|1)으로 */
  target: number;
}

export type Question<T> =
  | { type: 'saved'; axis: typeof AXIS_FOCUS; title: string }
  | { type: 'ending'; axis: typeof AXIS_ENDING }
  | { type: 'pair'; axis: number; a: PairOption<T>; b: PairOption<T> };

/**
 * 무엇을 물을지. 방금 저장했으면 그 작품 이유, 아니면 확신도 가장 낮은 축에서 결이 갈리는 두 편(pair),
 * 짝이 없으면 결말 취향(결말 축 확신도가 이미 높으면 묻지 않음). 같은 유형을 연달아 묻지 않는다.
 */
export function pickQuestion<T>(
  s: SessionState,
  states: AxisState[],
  recentSaveTitle: string | null,
  candidates: { item: T; vibe: Vibe }[],
  rand: () => number = Math.random,
): Question<T> | null {
  if (recentSaveTitle && s.lastType !== 'saved') return { type: 'saved', axis: AXIS_FOCUS, title: recentSaveTitle };
  if (s.lastType !== 'pair') {
    const axes = states.map((a, i) => ({ i, conf: a.conf })).sort((x, y) => x.conf - y.conf);
    for (const { i } of axes) {
      const sure = candidates.filter((c) => (c.vibe.c[i] ?? 1) >= 2);
      const lo = sure.reduce<(typeof sure)[number] | null>((m, c) => (!m || c.vibe.v[i] < m.vibe.v[i] ? c : m), null);
      const hi = sure.reduce<(typeof sure)[number] | null>((m, c) => (!m || c.vibe.v[i] > m.vibe.v[i] ? c : m), null);
      if (lo && hi && lo !== hi && hi.vibe.v[i] - lo.vibe.v[i] >= 3) {
        const low = { item: lo.item, target: -1 };
        const high = { item: hi.item, target: 1 };
        // 좌우는 무작위 — 늘 같은 쪽이 왼쪽이면 위치 편향이 답에 섞인다.
        return rand() < 0.5 ? { type: 'pair', axis: i, a: low, b: high } : { type: 'pair', axis: i, a: high, b: low };
      }
    }
  }
  if (s.lastType !== 'ending' && states[AXIS_ENDING].conf < 0.6) return { type: 'ending', axis: AXIS_ENDING };
  return null;
}
