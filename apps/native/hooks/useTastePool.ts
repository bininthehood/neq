import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import type { Recommendation } from '../lib/types';
import { axisStates, interleave, poolSummary, quoteFor, scoreVibe, type PoolQuote, type Team } from '../lib/taste-pool';
import {
  cachedVibe,
  fetchVibes,
  getAnswers,
  getEvidence,
  loadPool,
  recordAnswer,
  recordSignal,
  type Answer,
  type Evidence,
} from '../lib/taste-pool-store';

const keyOf = (r: Recommendation) => `${r.type}:${r.tmdbId}`;
/** 오래 머묾 신호 구간 — 4초 이상, 60초 이하(그 이상은 화면을 두고 자리를 비운 것으로 본다). */
const DWELL_MIN_MS = 4_000;
const DWELL_MAX_MS = 60_000;

/**
 * 발견 덱에 기기 안 취향 풀을 붙인다 (항목 258 C).
 * - 저장·거름·오래 머묾을 풀에 쌓고, 바뀔 때마다 아직 안 보인 카드(lockFrom 부터)를 인터리빙으로 다시 줄 세운다.
 * - 카드별 팀(pool/base)을 기억해 이벤트에 pool_applied 로 싣는다. 큐(감독·테마·스와이프)는 정렬로 앞당겨진 카드가 pool.
 * - 풀 요약 문장을 추천 요청 tasteSummary 로 보낸다(서버 저장 없음).
 */
export function useTastePool() {
  const [version, setVersion] = useState(0);
  const statesRef = useRef(axisStates({ s: Array(6).fill(0), n: Array(6).fill(0), updatedAt: 0 }));
  const teamRef = useRef(new Map<string, Team>());
  const arrangedRef = useRef<{ version: number; tail: string }>({ version: -1, tail: '' });
  /** 카드를 처음 본 순서 — 인터리빙의 base 순위는 늘 서버가 준 원래 순서여야 한다 (섞인 순서를 다시 base 로 쓰면 팀이 오염된다). */
  const seqRef = useRef(new Map<string, number>());

  // 이유 인용 재료 — 최근 저장·거름 근거와 탭 답. 근거 작품의 결도 미리 받아 둔다.
  const evidenceRef = useRef<Evidence[]>([]);
  const answersRef = useRef<Answer[]>([]);
  const refreshQuotes = useCallback(async () => {
    const [ev, ans] = await Promise.all([getEvidence(), getAnswers()]);
    await fetchVibes(ev.map((e) => e.tmdbId));
    evidenceRef.current = ev;
    answersRef.current = ans;
  }, []);

  // 화면에 올 때마다 기기 풀을 다시 읽는다 — 프로필 취향 노트 '아니에요'·데이터 초기화가 바로 반영되게.
  useFocusEffect(
    useCallback(() => {
      void Promise.all([loadPool(), refreshQuotes()]).then(([p]) => {
        statesRef.current = axisStates(p);
        setVersion((v) => v + 1);
      });
    }, [refreshQuotes]),
  );

  const apply = useCallback(async (rec: Recommendation, kind: 'save' | 'hide' | 'dwell') => {
    const pool = await recordSignal(rec, kind);
    if (!pool) return;
    statesRef.current = axisStates(pool);
    if (kind !== 'dwell') await refreshQuotes();
    setVersion((v) => v + 1);
  }, [refreshQuotes]);

  /** 한 번 탭 질문 답 — 바로 풀에 반영해 다음 재배치부터 쓴다. */
  const answer = useCallback(async (axis: number, target: number) => {
    statesRef.current = axisStates(await recordAnswer(axis, target));
    await refreshQuotes();
    setVersion((v) => v + 1);
  }, [refreshQuotes]);

  const onDwell = useCallback(
    (rec: Recommendation, ms: number) => {
      if (ms >= DWELL_MIN_MS && ms <= DWELL_MAX_MS) void apply(rec, 'dwell');
    },
    [apply],
  );

  /**
   * deck[lockFrom..] 을 풀 기준 인터리빙으로 다시 줄 세운 배열. 바꿀 게 없으면 같은 배열.
   * 같은 풀 버전·같은 카드 묶음이면 다시 섞지 않는다 (스트리밍 append·리렌더마다 흔들리지 않게).
   */
  const arrange = useCallback(
    (deck: Recommendation[], lockFrom: number): Recommendation[] => {
      const seq = seqRef.current;
      for (const r of deck) if (!seq.has(keyOf(r))) seq.set(keyOf(r), seq.size);
      const tail = deck.slice(lockFrom).sort((a, b) => seq.get(keyOf(a))! - seq.get(keyOf(b))!);
      const tailKey = tail.map(keyOf).sort().join(',');
      if (tail.length < 2 || (arrangedRef.current.version === version && arrangedRef.current.tail === tailKey)) return deck;
      arrangedRef.current = { version, tail: tailKey };
      const states = statesRef.current;
      const { order, team } = interleave(tail, (r) => (r.type === 'movie' ? scoreVibe(states, cachedVibe(r.tmdbId)) : null));
      for (const [r, t] of team) teamRef.current.set(keyOf(r), t);
      const current = deck.slice(lockFrom);
      if (order.every((r, i) => r === current[i])) return deck;
      return [...deck.slice(0, lockFrom), ...order];
    },
    [version],
  );

  /** 덱의 영화 결을 미리 받아 둔다. 새로 받은 결이 있으면 다시 줄 세우도록 버전을 올린다. */
  const prefetch = useCallback(async (deck: Recommendation[]) => {
    const ids = deck.filter((r) => r.type === 'movie' && cachedVibe(r.tmdbId) === undefined).map((r) => r.tmdbId);
    if (ids.length === 0) return;
    await fetchVibes(ids);
    if (ids.some((id) => cachedVibe(id))) setVersion((v) => v + 1);
  }, []);

  /** 카드 이벤트 공통 속성 — 효과 비교용. pool_applied: 풀 팀이 뽑아 이 자리에 온 카드. */
  const poolProps = useCallback(
    (rec: Recommendation | undefined) => ({ pool_applied: !!rec && teamRef.current.get(keyOf(rec)) === 'pool' }),
    [],
  );

  /** 큐 정렬 결과를 이벤트에 싣는다 — 앞당겨진 영화는 pool, 나머지는 base (key = `movie:<id>`). */
  const markQueue = useCallback((movieIds: number[], pulled: Set<number>) => {
    for (const id of movieIds) teamRef.current.set(`movie:${id}`, pulled.has(id) ? 'pool' : 'base');
  }, []);

  const summary = useCallback(() => poolSummary(statesRef.current), []);

  /** 제안 이유 인용 — 풀 팀이 뽑아 온 영화만 (풀 때문에 온 카드라야 인용이 정직하다). */
  const quote = useCallback((rec: Recommendation): PoolQuote | null => {
    if (rec.type !== 'movie' || teamRef.current.get(keyOf(rec)) !== 'pool') return null;
    const vibe = cachedVibe(rec.tmdbId);
    if (!vibe) return null;
    const saves = evidenceRef.current.flatMap((e) => {
      const v = e.kind !== 'hide' && e.tmdbId !== rec.tmdbId ? cachedVibe(e.tmdbId) : undefined;
      return v ? [{ title: e.title, vibe: v, picked: e.kind === 'seed' }] : [];
    });
    return quoteFor(statesRef.current, vibe, saves, answersRef.current);
  }, []);

  return { version, apply, answer, onDwell, arrange, prefetch, poolProps, markQueue, summary, quote, statesRef };
}
