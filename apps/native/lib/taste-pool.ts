/**
 * 기기 안 취향 풀 — 순수 함수 (2026-12-22 항목 258, 계정·서버 저장 없음).
 *
 * 작품 결(@neq/core VIBE_AXES, 값 -2..2 · 확신도 1..3)을 신호마다 쌓아 축별 위치(-1..1)와 확신도(0..1)를 낸다.
 *   축마다 s = Σ 무게·값·작품확신, n = Σ 무게·작품확신 → 위치 = s/n, 확신도 = 1 - e^(-n/K).
 *   오래된 신호는 반감기(HALF_LIFE_DAYS)로 약해진다.
 * 신호 무게: 탭 답 > 저장 > 거름(반대쪽) > 오래 머묾.
 * 받은 덱 재정렬은 팀드래프트 인터리빙 — 원래 순서 팀과 풀 순서 팀이 번갈아 뽑아, 같은 사람 안에서 두 순서를 비교한다.
 */
import { koreanParticle, VIBE_AXES, type Vibe } from '@neq/core';

export const AXES = 6;
export const HALF_LIFE_DAYS = 21;
const K = 3;
/** 이 확신도 미만 축은 점수·문구에 쓰지 않는다. */
export const CONF_MIN = 0.35;

export const SIGNAL_WEIGHT = {
  answer: 2.5,
  /** 첫 실행 '3편 고르기' — 직접 고른 작품이라 저장보다 세고, 탭 답보다 약하게 (제안값, 반감기로 실제 행동에 자리를 넘긴다). */
  seed: 1.5,
  save: 1,
  hide: 0.6,
  dwell: 0.25,
} as const;
export type SignalKind = keyof typeof SIGNAL_WEIGHT;

export interface TastePool {
  s: number[];
  n: number[];
  updatedAt: number;
}

export interface AxisState {
  pos: number;
  conf: number;
}

export const emptyPool = (now = 0): TastePool => ({ s: Array(AXES).fill(0), n: Array(AXES).fill(0), updatedAt: now });

function decay(pool: TastePool, now: number): TastePool {
  const days = Math.max(0, now - pool.updatedAt) / 86_400_000;
  const f = pool.updatedAt === 0 ? 1 : Math.pow(0.5, days / HALF_LIFE_DAYS);
  return { s: pool.s.map((x) => x * f), n: pool.n.map((x) => x * f), updatedAt: now };
}

/** 작품 하나에서 온 신호. 거름은 작품 결의 반대쪽으로 민다. */
export function addVibeSignal(pool: TastePool, vibe: Vibe, kind: Exclude<SignalKind, 'answer'>, now: number): TastePool {
  const p = decay(pool, now);
  const sign = kind === 'hide' ? -1 : 1;
  const w = SIGNAL_WEIGHT[kind];
  for (let i = 0; i < AXES; i++) {
    const c = (vibe.c[i] ?? 1) / 3;
    p.s[i] += w * c * sign * (vibe.v[i] ?? 0) / 2;
    p.n[i] += w * c;
  }
  return p;
}

/** 탭 질문 답 — 한 축을 직접 target(-1..1) 쪽으로. */
export function addAnswer(pool: TastePool, axis: number, target: number, now: number): TastePool {
  const p = decay(pool, now);
  p.s[axis] += SIGNAL_WEIGHT.answer * target;
  p.n[axis] += SIGNAL_WEIGHT.answer;
  return p;
}

/** 취향 노트 '아니에요' — 그 축을 처음부터 다시 배운다. */
export function resetAxis(pool: TastePool, axis: number, now: number): TastePool {
  const p = decay(pool, now);
  p.s[axis] = 0;
  p.n[axis] = 0;
  return p;
}

export function axisStates(pool: TastePool): AxisState[] {
  return pool.s.map((s, i) => {
    const n = pool.n[i];
    return { pos: n > 0 ? Math.max(-1, Math.min(1, s / n)) : 0, conf: 1 - Math.exp(-n / K) };
  });
}

/** 풀과 작품 결이 얼마나 맞나. 쓸 만한 축이 없으면 null. */
export function scoreVibe(states: AxisState[], vibe: Vibe | undefined): number | null {
  if (!vibe) return null;
  let score = 0;
  let used = 0;
  for (let i = 0; i < AXES; i++) {
    const a = states[i];
    if (a.conf < CONF_MIN || Math.abs(a.pos) < 0.1) continue;
    score += a.conf * a.pos * ((vibe.v[i] ?? 0) / 2) * ((vibe.c[i] ?? 1) / 3);
    used++;
  }
  return used > 0 ? score : null;
}

export type Team = 'pool' | 'base';

/**
 * items 의 순서를 팀드래프트 인터리빙으로 다시 짠다. 원래 순서(base)와 풀 점수 순서(pool)가 라운드마다
 * 동전 던지기로 먼저 뽑을 쪽을 정해 한 장씩 가져간다. 점수 있는 작품이 2장 미만이면 그대로.
 * 반환 team: 그 카드를 뽑은 팀 (이벤트 pool_applied = team === 'pool').
 */
export function interleave<T>(
  items: T[],
  score: (t: T) => number | null,
  rand: () => number = Math.random,
): { order: T[]; team: Map<T, Team> } {
  const team = new Map<T, Team>();
  const scored = items.map((t, i) => ({ t, i, s: score(t) }));
  if (scored.filter((x) => x.s !== null).length < 2) {
    for (const t of items) team.set(t, 'base');
    return { order: items, team };
  }
  const poolRank = [...scored].sort((a, b) => (b.s ?? 0) - (a.s ?? 0) || a.i - b.i).map((x) => x.t);
  const baseRank = items;
  const order: T[] = [];
  const taken = new Set<T>();
  const next = (rank: T[]) => rank.find((t) => !taken.has(t));
  while (order.length < items.length) {
    const first: Team = rand() < 0.5 ? 'pool' : 'base';
    for (const who of [first, first === 'pool' ? 'base' : 'pool'] as Team[]) {
      const t = next(who === 'pool' ? poolRank : baseRank);
      if (t === undefined) break;
      taken.add(t);
      order.push(t);
      team.set(t, who);
    }
  }
  return { order, team };
}

/**
 * 큐 순서 정렬 (감독·테마·카드 스와이프 큐, 2026-12-22 제임스 결정) — 큐 주제(목록)는 그대로, 순서만 풀 점수 높은 순.
 * 점수 없는 작품(시리즈·미태깅)은 0 으로 두고, 같은 점수는 원래 순서. 점수 매긴 게 2개 미만이면 그대로.
 */
export function sortByPool<T>(items: T[], score: (t: T) => number | null): T[] {
  const scored = items.map((t, i) => ({ t, i, s: score(t) }));
  if (scored.filter((x) => x.s !== null).length < 2) return items;
  return scored.sort((a, b) => (b.s ?? 0) - (a.s ?? 0) || a.i - b.i).map((x) => x.t);
}

/** 정렬로 원래 자리보다 앞당겨진 항목 — 큐 카드 이벤트의 pool_applied (풀이 이 자리에 데려온 카드). */
export function pulledForward<T>(before: T[], after: T[]): Set<T> {
  return new Set(after.filter((t, i) => i < before.indexOf(t)));
}

/** 확신도 높은 축부터 최대 n개 — 취향 노트·요청 요약·이유 인용이 같이 쓴다. */
export function strongAxes(states: AxisState[], n = 3): { axis: number; pos: number; conf: number }[] {
  return states
    .map((a, axis) => ({ axis, ...a }))
    .filter((a) => a.conf >= CONF_MIN && Math.abs(a.pos) >= 0.25)
    .sort((a, b) => b.conf * Math.abs(b.pos) - a.conf * Math.abs(a.pos))
    .slice(0, n);
}

/** 추천 요청 tasteSummary — "끌리는 결: 여운이 남는 쪽, 느긋하게 쌓이는 쪽". 쓸 축이 없으면 undefined. */
export function poolSummary(states: AxisState[]): string | undefined {
  const axes = strongAxes(states);
  if (axes.length === 0) return undefined;
  return `끌리는 결(저장·답 기반): ${axes.map((a) => `${a.pos > 0 ? VIBE_AXES[a.axis].high : VIBE_AXES[a.axis].low} 쪽`).join(', ')}`;
}

export interface PoolQuote {
  axis: number;
  source: 'answer' | 'save';
  text: string;
}

/**
 * 제안 이유 인용 (항목 258 E) — 사용자가 한 행동을 그대로 인용하고 이 작품의 결을 붙인다.
 * 확신 있는 축(strongAxes)이 이 작품에서도 같은 쪽으로 뚜렷할 때만. 답이 있으면 답을, 없으면 같은 결로 저장한 작품을 인용.
 * 인용할 근거가 없거나 확신이 낮으면 null (지어내지 않는다).
 */
export function quoteFor(
  states: AxisState[],
  vibe: Vibe,
  saves: { title: string; vibe: Vibe; picked?: boolean }[],
  answers: { axis: number; target: number }[],
): PoolQuote | null {
  for (const { axis, pos } of strongAxes(states)) {
    const side = Math.sign(pos);
    if ((vibe.c[axis] ?? 0) < 2 || Math.sign(vibe.v[axis]) !== side) continue;
    const feel = VIBE_AXES[axis][side < 0 ? 'low' : 'high'];
    if (answers.some((a) => a.axis === axis && Math.sign(a.target) === side)) {
      return { axis, source: 'answer', text: `'${feel}' 쪽이라고 답했죠\n이 작품도 그래요` };
    }
    const save = saves.find((x) => (x.vibe.c[axis] ?? 0) >= 2 && Math.sign(x.vibe.v[axis]) === side);
    if (save) {
      // picked = 첫 실행 '3편 고르기'로 고른 작품
      const did = save.picked ? '골랐죠' : '저장했죠';
      return { axis, source: 'save', text: `「${save.title}」${koreanParticle(save.title, '을/를')} ${did}\n${feel} 결이에요` };
    }
  }
  return null;
}
