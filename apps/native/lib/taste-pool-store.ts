/**
 * 취향 풀 I/O — 기기 저장(AsyncStorage) + 작품 결 조회(/api/tmdb/vibe) 캐시. 계산은 taste-pool.ts.
 * 서버 사본은 lib/sync.ts 가 profiles.taste_pool 로 주고받는다 (TASTE_POOL_KEYS 묶음).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Vibe } from '@neq/core';
import { env } from './env';
import { addAnswer, addVibeSignal, emptyPool, resetAxis, type SignalKind, type TastePool } from './taste-pool';

const POOL_KEY = 'neq_taste_pool';
/** 최근 신호 근거 — 제안 이유 인용("~를 저장했죠")·취향 노트 근거 작품. */
const EVIDENCE_KEY = 'neq_taste_evidence';
const EVIDENCE_MAX = 30;
/** 한 번 탭 질문 답 — 제안 이유 인용("~라고 답했죠")용. */
const ANSWERS_KEY = 'neq_taste_answers';
const ANSWERS_MAX = 10;
/** 취향 노트 '맞아요' 누른 축 → 그때 방향(-1/1). 방향이 바뀌면 다시 묻는다. */
const CONFIRMED_KEY = 'neq_taste_note_confirmed';

export interface Answer {
  axis: number;
  /** -1 = low 쪽, 1 = high 쪽 (VIBE_AXES) */
  target: number;
  at: number;
}

export interface Evidence {
  tmdbId: number;
  title: string;
  posterUrl: string | null;
  kind: Exclude<SignalKind, 'answer' | 'dwell'>;
  at: number;
}

// 영화만 태깅돼 있다 (tmdb_vibe media_type='movie'). 키 = tmdbId.
const vibeCache = new Map<number, Vibe | null>();

export function cachedVibe(tmdbId: number): Vibe | undefined {
  return vibeCache.get(tmdbId) ?? undefined;
}

/** 아직 모르는 영화 id 만 묻는다. 실패해도 조용히 (다음 덱에서 다시). 태깅 없는 작품은 null 로 기억. */
export async function fetchVibes(movieIds: number[]): Promise<void> {
  const ids = [...new Set(movieIds)].filter((id) => !vibeCache.has(id));
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    try {
      const res = await fetch(`${env.API_BASE_URL}/api/tmdb/vibe?ids=${chunk.join(',')}`);
      if (!res.ok) return;
      const { vibes } = (await res.json()) as { vibes: Record<string, Vibe> };
      for (const id of chunk) vibeCache.set(id, vibes[id] ?? null);
    } catch {
      return;
    }
  }
}

export async function loadPool(): Promise<TastePool> {
  try {
    const raw = await AsyncStorage.getItem(POOL_KEY);
    const p = raw ? (JSON.parse(raw) as TastePool) : null;
    return p && Array.isArray(p.s) && p.s.length === 6 ? p : emptyPool();
  } catch {
    return emptyPool();
  }
}

export async function savePool(pool: TastePool): Promise<void> {
  try {
    await AsyncStorage.setItem(POOL_KEY, JSON.stringify(pool));
  } catch {}
}

export async function getEvidence(): Promise<Evidence[]> {
  try {
    return JSON.parse((await AsyncStorage.getItem(EVIDENCE_KEY)) ?? '[]') as Evidence[];
  } catch {
    return [];
  }
}

// 신호 쓰기를 한 줄로 세운다 — 저장 직후 거름처럼 겹치면 load→save 사이에 앞 신호가 사라지므로.
let chain: Promise<unknown> = Promise.resolve();
export function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => {});
  return run;
}

/**
 * 작품 신호 하나를 풀에 반영. 결을 모르는 작품(시리즈·미태깅)은 무시하고 null.
 * 저장·거름은 근거 목록에도 남긴다.
 */
export function recordSignal(
  rec: { tmdbId: number; type: string; title: string; posterUrl: string | null },
  kind: Exclude<SignalKind, 'answer'>,
): Promise<TastePool | null> {
  return serial(() => recordSignalNow(rec, kind));
}

async function recordSignalNow(
  rec: { tmdbId: number; type: string; title: string; posterUrl: string | null },
  kind: Exclude<SignalKind, 'answer'>,
): Promise<TastePool | null> {
  if (rec.type !== 'movie') return null;
  if (!vibeCache.has(rec.tmdbId)) await fetchVibes([rec.tmdbId]);
  const vibe = cachedVibe(rec.tmdbId);
  if (!vibe) return null;
  const now = Date.now();
  const pool = addVibeSignal(await loadPool(), vibe, kind, now);
  await savePool(pool);
  if (kind !== 'dwell') {
    const ev = (await getEvidence()).filter((e) => e.tmdbId !== rec.tmdbId);
    const next = [{ tmdbId: rec.tmdbId, title: rec.title, posterUrl: rec.posterUrl, kind, at: now }, ...ev].slice(0, EVIDENCE_MAX);
    try {
      await AsyncStorage.setItem(EVIDENCE_KEY, JSON.stringify(next));
    } catch {}
  }
  return pool;
}

/** '3편 고르기' 답을 풀 씨앗으로 — 결을 아는 영화만. 근거 목록에도 남아 이유 인용 재료가 된다. */
export async function seedPool(recs: { tmdbId: number; type: string; title: string; posterUrl: string | null }[]): Promise<void> {
  await fetchVibes(recs.filter((r) => r.type === 'movie').map((r) => r.tmdbId));
  for (const r of recs) await recordSignal(r, 'seed');
}

/**
 * 서버 사본(profiles.taste_pool) — 취향 풀 키 묶음 그대로. 풀이 비어 있으면 null(빈 값으로 서버를 덮지 않게).
 */
export async function exportTaste(): Promise<Record<string, unknown> | null> {
  const out: Record<string, unknown> = {};
  try {
    for (const k of TASTE_POOL_KEYS) {
      const v = await AsyncStorage.getItem(k);
      if (v) out[k] = JSON.parse(v);
    }
  } catch {
    return null;
  }
  const pool = out[POOL_KEY] as TastePool | undefined;
  return pool?.updatedAt ? out : null;
}

/**
 * 서버 사본이 기기 풀보다 새것이면 기기에 덮는다. 덮었으면 true.
 * firstPull = 이 설치에서 처음 확인 — 재설치 복원이라 새것 비교 없이 서버 사본이 이긴다(복원 전 '3편 고르기' 씨앗보다 쌓인 기록이 귀하다).
 */
export function importTaste(backup: unknown, firstPull = false): Promise<boolean> {
  return serial(async () => {
    if (!backup || typeof backup !== 'object') return false;
    const b = backup as Record<string, unknown>;
    const remote = b[POOL_KEY] as TastePool | undefined;
    if (!remote || !Array.isArray(remote.s) || remote.s.length !== 6) return false;
    if (!firstPull && !(remote.updatedAt > (await loadPool()).updatedAt)) return false;
    for (const k of TASTE_POOL_KEYS) if (b[k] !== undefined) await AsyncStorage.setItem(k, JSON.stringify(b[k]));
    return true;
  });
}

export async function getAnswers(): Promise<Answer[]> {
  try {
    return JSON.parse((await AsyncStorage.getItem(ANSWERS_KEY)) ?? '[]') as Answer[];
  } catch {
    return [];
  }
}

/** 한 번 탭 질문 답을 풀에 반영하고 답 목록에 남긴다. */
export function recordAnswer(axis: number, target: number): Promise<TastePool> {
  return serial(async () => {
    const now = Date.now();
    const pool = addAnswer(await loadPool(), axis, target, now);
    await savePool(pool);
    try {
      const prev = JSON.parse((await AsyncStorage.getItem(ANSWERS_KEY)) ?? '[]') as Answer[];
      await AsyncStorage.setItem(ANSWERS_KEY, JSON.stringify([{ axis, target, at: now }, ...prev].slice(0, ANSWERS_MAX)));
    } catch {}
    return pool;
  });
}

export async function getConfirmed(): Promise<Record<number, number>> {
  try {
    return JSON.parse((await AsyncStorage.getItem(CONFIRMED_KEY)) ?? '{}') as Record<number, number>;
  } catch {
    return {};
  }
}

async function setConfirmed(axis: number, target: number | null): Promise<void> {
  const c = await getConfirmed();
  if (target === null) delete c[axis];
  else c[axis] = target;
  try {
    await AsyncStorage.setItem(CONFIRMED_KEY, JSON.stringify(c));
  } catch {}
}

/** 취향 노트 '맞아요' — 탭 답과 같은 무게로 그 축을 굳히고, 접힘을 기억한다. */
export async function confirmPoolAxis(axis: number, target: number): Promise<TastePool> {
  const pool = await recordAnswer(axis, target);
  await serial(() => setConfirmed(axis, target));
  return pool;
}

/** 취향 노트 '아니에요' — 그 축을 처음부터 다시 배우고, 그 축 답·맞아요도 지운다(이유 인용에 다시 쓰지 않게). */
export function resetPoolAxis(axis: number): Promise<TastePool> {
  return serial(async () => {
    const pool = resetAxis(await loadPool(), axis, Date.now());
    await savePool(pool);
    const left = (await getAnswers()).filter((a) => a.axis !== axis);
    try {
      await AsyncStorage.setItem(ANSWERS_KEY, JSON.stringify(left));
    } catch {}
    await setConfirmed(axis, null);
    return pool;
  });
}

/** 테스트·초기화용. */
export function __resetVibeCache(): void {
  vibeCache.clear();
}

export const TASTE_POOL_KEYS: string[] = [POOL_KEY, EVIDENCE_KEY, ANSWERS_KEY, CONFIRMED_KEY];
