import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import {
  createPersona as createPersonaCore,
  getActivePersona as getActivePersonaCore,
  MAX_PERSONAS,
  needsKoreanName,
} from '@neq/core';
import { clearAllProgress as clearAllSurveyProgress } from './survey-storage';
import { addHiddenEntry, type HiddenEntry } from './hidden-keys';
import { track } from './analytics';
import type {
  AccountPrefs,
  CastMember,
  FavoriteMeta,
  NekoPushSubscriptionJSON,
  NotificationPrefs,
  Persona,
  PersonaContext,
  Recommendation,
  SavedItem,
  TasteSurveyAnswer,
  WatchFeedback,
  WatchReaction,
  WatchReport,
} from './types';

const SAVED_KEY = 'neq_saved';
const WATCH_REPORTS_KEY = 'neq_watch_reports';
const ARCHIVE_KEY = 'neq_archived';
// 배치 H — 추천 기록(rec history). web `apps/web/src/lib/store.ts:32` HISTORY_KEY 와 동일.
// Discover 에서 추천 배치가 로드될 때마다 누적되는 글로벌(페르소나 무관) 기록.
// sync 대상 아님 — web 도 `sync.ts` 에 rec_history 가 없는 디바이스 로컬 전용 데이터.
const HISTORY_KEY = 'neq_rec_history';
const DEVICE_ID_KEY = 'neq_device_id';
const ACCOUNT_PREFS_KEY = 'neq_account_prefs';
const ONBOARDED_KEY = 'neq_onboarded';
// W5 Task G — 페르소나 메타데이터.
// web `apps/web/src/lib/store.ts` 의 PERSONAS_KEY / ACTIVE_PERSONA_KEY 와 동일.
// native 는 web 의 full v2 마이그레이션을 수행하지 않고 메타데이터 (id/name/favorites/
// favoritesMeta) 만 관리. watchReports / seenTitles / recCache 는 single bucket 유지
// (web 의 v1 sync limitation 과 정합 — 비-default persona 일 때 동기화 skip 동일).
const PERSONAS_KEY = 'neq_personas';
const ACTIVE_PERSONA_KEY = 'neq_active_persona_id';
// 옛 TutorialFlow v3 노출 표시 — 1.1.0 에서 카드 위 조작 힌트(lib/onboarding)로 대체. 초기화 때 옛 값 정리용으로만 남김.
const TUTORIAL_V3_KEY = 'tutorialV3Shown';
// Night Pool 5단계 — "관심 없음" 영구 숨김. 기기 기준(계획 X3), 재설치 시 사라짐. sync 대상 아님.
const HIDDEN_KEY = 'neq_hidden_keys';
// 첫 실행 계측 1회 표시. device_id 처럼 '모든 데이터 초기화' 에도 유지 (설치 단위).
const FIRST_OPEN_KEY = 'neq_first_open_tracked';

async function safeGet<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

// ---------- saved ----------

export async function getSaved(): Promise<SavedItem[]> {
  const saved = await safeGet<SavedItem[]>(SAVED_KEY, []);
  // 오래된 저장분에 없을 수 있는 필드 — 화면들이 그냥 읽어서(providers.filter 등) 없으면 앱이 꺼진다.
  return saved.map((s) => {
    const r = s.recommendation;
    return {
      ...s,
      recommendation: {
        ...r,
        rating: Number(r.rating) || 0,
        providers: r.providers ?? [],
        cast: r.cast ?? [],
        country: r.country ?? [],
      },
    };
  });
}

export async function isSaved(tmdbId: number): Promise<boolean> {
  const saved = await getSaved();
  return saved.some((s) => s.recommendation.tmdbId === tmdbId);
}

export async function addSaved(rec: Recommendation): Promise<void> {
  const saved = await getSaved();
  if (saved.some((s) => s.recommendation.tmdbId === rec.tmdbId)) return;
  const next: SavedItem[] = [{ recommendation: rec, savedAt: Date.now() }, ...saved];
  await AsyncStorage.setItem(SAVED_KEY, JSON.stringify(next));
}

export async function removeSaved(tmdbId: number): Promise<void> {
  const saved = await getSaved();
  const next = saved.filter((s) => s.recommendation.tmdbId !== tmdbId);
  await AsyncStorage.setItem(SAVED_KEY, JSON.stringify(next));
}

export type SaveMethod = 'double_tap' | 'button' | 'detail';

const savingIds = new Set<number>();

/**
 * 저장만 (취소 없음) — 발견 더블탭·저장 버튼. 새로 저장됐을 때만 `card_saved` 1회, true 반환.
 * 이미 저장돼 있거나 같은 카드 저장이 진행 중이면 아무것도 안 하고 false (2026-11-30 QA:
 * 빠른 연속 더블탭이 toggleSaved 로 들어가 저장이 조용히 취소되던 경합 차단).
 * 쓰기 실패는 save_failed 발사 후 throw.
 */
export async function saveCard(rec: Recommendation, method: SaveMethod, via?: 'que'): Promise<boolean> {
  if (savingIds.has(rec.tmdbId)) return false;
  savingIds.add(rec.tmdbId);
  try {
    if (await isSaved(rec.tmdbId)) return false;
    await addSavedOrReport(rec);
    // 이름·기존 속성 유지(주지표 연속성) + method. source 값은 1.0.x swipe_down 대신 method 값.
    // 2026-12-21 — 큐 경유 저장은 source:'que' (백로그 1.2.0 #5). 방법은 method 로 그대로 남음.
    track('card_saved', { tmdb_id: rec.tmdbId, title: rec.title, source: via ?? method, method });
    return true;
  } finally {
    savingIds.delete(rec.tmdbId);
  }
}

async function addSavedOrReport(rec: Recommendation): Promise<void> {
  try {
    await addSaved(rec);
  } catch (e) {
    // 2026-11-27 — 저장 시도 실패 계측 (읽기는 safeGet 이 삼키므로 실패 = 쓰기). 개인정보 없음.
    track('save_failed', {
      reason: 'storage_write',
      error_name: e instanceof Error ? e.name : 'unknown',
      tmdb_id: rec.tmdbId,
    });
    throw e;
  }
}

export async function toggleSaved(rec: Recommendation): Promise<boolean> {
  if (await isSaved(rec.tmdbId)) {
    await removeSaved(rec.tmdbId);
    return false;
  }
  await addSavedOrReport(rec);
  return true;
}

/**
 * Saved 장르 백필 — genres 미보유 저장분에 mirror genre_ids 를 채워 persist.
 *
 * Track B(UI): Saved 화면 최초 로드 시 1회 호출하면 됨. 예:
 *   useEffect(() => { backfillSavedGenres().then(setSaved); }, []);
 * 훅 지점 권고: apps/native 의 Saved 화면 컴포넌트 mount effect (getSaved 직후).
 *
 * - genres 없는 항목이 0개면 아무것도 안 하고 현재 저장분 반환 (이후 호출 no-op).
 * - fetchGenresForIds 는 실패 시 {} 반환 → 미매칭 id 는 그대로 남고 다음 로드에서 재시도.
 * - genres 를 빈 배열([])이라도 채운 항목은 "백필 완료"로 간주 (재조회 안 함).
 *
 * @param fetcher DI — 기본은 api.fetchGenresForIds. 테스트에서 주입.
 * @returns 갱신된 SavedItem[] (호출자가 state 로 바로 사용).
 */
export async function backfillSavedGenres(
  fetcher: (
    items: { id: number; type: 'movie' | 'series' | 'variety' }[],
  ) => Promise<Record<number, number[]>>,
): Promise<SavedItem[]> {
  const saved = await getSaved();
  const missing = saved.filter((s) => s.recommendation.genres === undefined);
  if (missing.length === 0) return saved;

  // media_type 분리 조회를 위해 tmdbId + type 를 함께 전달 (movie/tv id 충돌 방어).
  const genresById = await fetcher(
    missing.map((s) => ({
      id: s.recommendation.tmdbId,
      type: s.recommendation.type,
    })),
  );
  if (Object.keys(genresById).length === 0) return saved;

  let changed = false;
  const next = saved.map((s) => {
    if (s.recommendation.genres !== undefined) return s;
    const g = genresById[s.recommendation.tmdbId];
    if (g === undefined) return s; // mirror 미매칭 → 다음 로드에서 재시도
    changed = true;
    return { ...s, recommendation: { ...s.recommendation, genres: g } };
  });

  if (changed) await AsyncStorage.setItem(SAVED_KEY, JSON.stringify(next));
  return next;
}

/** 인물 이름 백필 1회 상한 — 큐 탭 진입마다 credits 호출이 몰리지 않게. 남은 건 다음 진입에. */
const PERSON_NAME_BACKFILL_MAX = 20;
/** 이미 credits 로 확인한 저장분(`type:tmdbId`) — 대체 표기가 없어도 다시 조회하지 않는다. */
const PERSON_NAMES_CHECKED_KEY = 'neq_person_names_checked';

const savedKey = (r: Recommendation) => `${r.type}:${r.tmdbId}`; // movie/tv id 공간 독립

/**
 * 저장분 인물 이름 백필 (2026-12-21 큐 감독 테마 한자 표기).
 * 감독 이름이 한자·가나 등 원문 표기인 저장분만 credits(서버가 한글/영문 표기로 바꿔 줌)로 다시 받아
 * director·cast·*Member 를 교체하고 persist. 받은 이름이 그대로면(TMDB 에 대체 표기 없음) 원문 유지.
 * 응답을 받은 항목은 확인함으로 남겨 재조회하지 않고, 실패한 항목만 다음 진입에 다시 시도.
 * 쓰기 직전에 저장 목록을 다시 읽어 그 사이 저장·해제를 덮어쓰지 않는다.
 * @returns 바뀐 저장분, 바뀐 게 없으면 null.
 */
export async function backfillSavedPersonNames(
  fetcher: (
    tmdbId: number,
    type: Recommendation['type'],
  ) => Promise<{ directorMember: CastMember | null; castMembers: CastMember[] } | null>,
): Promise<SavedItem[] | null> {
  const checked = new Set(await safeGet<string[]>(PERSON_NAMES_CHECKED_KEY, []));
  const targets = (await getSaved())
    .filter((s) => needsKoreanName(s.recommendation.director) && !checked.has(savedKey(s.recommendation)))
    .slice(0, PERSON_NAME_BACKFILL_MAX);
  if (targets.length === 0) return null;

  const results = new Map<string, { directorMember: CastMember | null; castMembers: CastMember[] }>();
  await Promise.all(
    targets.map(async (s) => {
      const r = await fetcher(s.recommendation.tmdbId, s.recommendation.type).catch(() => null);
      if (r) results.set(savedKey(s.recommendation), r);
    }),
  );
  if (results.size === 0) return null;
  for (const k of results.keys()) checked.add(k);
  await AsyncStorage.setItem(PERSON_NAMES_CHECKED_KEY, JSON.stringify([...checked]));

  let changed = false;
  const next = (await getSaved()).map((s) => {
    const r = results.get(savedKey(s.recommendation));
    const dm = r?.directorMember;
    if (!r || !dm || dm.name === s.recommendation.director) return s;
    changed = true;
    return {
      ...s,
      recommendation: {
        ...s.recommendation,
        director: dm.name,
        directorMember: dm,
        ...(r.castMembers.length > 0 && { cast: r.castMembers.map((m) => m.name), castMembers: r.castMembers }),
      },
    };
  });

  if (!changed) return null;
  await AsyncStorage.setItem(SAVED_KEY, JSON.stringify(next));
  return next;
}

// ---------- watch reports ----------

export async function getWatchReports(): Promise<WatchReport[]> {
  return safeGet<WatchReport[]>(WATCH_REPORTS_KEY, []);
}

export async function addWatchReport(tmdbId: number, reaction: WatchReaction): Promise<void> {
  const reports = await getWatchReports();
  const without = reports.filter((r) => r.tmdbId !== tmdbId);
  const next: WatchReport[] = [{ tmdbId, reaction, reportedAt: Date.now() }, ...without];
  await AsyncStorage.setItem(WATCH_REPORTS_KEY, JSON.stringify(next));
}

/**
 * 시청 리포트 제거 — web `apps/web/src/lib/store.ts:307-312` `removeWatchReport` 정합.
 * Saved 카드의 reaction 토글 해제("시청" 배지 다시 누름) 및 작품 삭제 시 함께 호출.
 *
 * sync 정합: web/native sync 모두 watch_reports 를 `upsert` 만 한다 (push 가 전체
 * 행을 다시 올리는 모델이 아니라 "현재 로컬에 있는 것만 upsert"). 즉 로컬에서 제거된
 * 행은 서버에서 자동 삭제되지 않는다 — 이는 web 도 동일한 v1 한계이며, 서버 측 삭제는
 * `wipeCloudData` (전체 초기화) 에서만 일어난다. 따라서 본 함수 추가로 sync push 모델을
 * 바꿀 필요는 없다 (web 정본과 동일 동작).
 */
export async function removeWatchReport(tmdbId: number): Promise<void> {
  const reports = await getWatchReports();
  const next = reports.filter((r) => r.tmdbId !== tmdbId);
  await AsyncStorage.setItem(WATCH_REPORTS_KEY, JSON.stringify(next));
}

export async function getWatchStats(): Promise<{
  total: number;
  loved: number;
  good: number;
  meh: number;
  dropped: number;
}> {
  const reports = await getWatchReports();
  return {
    total: reports.length,
    loved: reports.filter((r) => r.reaction === 'loved').length,
    good: reports.filter((r) => r.reaction === 'good').length,
    meh: reports.filter((r) => r.reaction === 'meh').length,
    dropped: reports.filter((r) => r.reaction === 'dropped').length,
  };
}

/**
 * 추천 요청용 리포트 반영 입력 — web `useRecommendations.ts:312` 패턴 정합.
 *
 * reports + saved(제목 join) → WatchFeedback (서버 buildFeedbackPrompt 가 LLM 힌트로:
 *   loved/good=이 결 우선, meh/dropped=이런 류 제외).
 * negativeTmdbIds (dropped+meh) → 호출자가 취향벡터 입력(savedTmdbIds)에서 제외 —
 *   싫어한 작품이 취향벡터를 끌어당기는 모순 방지.
 *
 * @param saved 이미 로드한 SavedItem[] (중복 fetch 회피 위해 호출자가 전달).
 */
export async function buildFeedbackInputs(saved: SavedItem[]): Promise<{
  feedback: WatchFeedback;
  negativeTmdbIds: number[];
}> {
  const reports = await getWatchReports();
  const feedback: WatchFeedback = { loved: [], good: [], meh: [], dropped: [] };
  const negativeTmdbIds: number[] = [];
  for (const r of reports) {
    const item = saved.find((s) => s.recommendation.tmdbId === r.tmdbId);
    if (item) feedback[r.reaction].push(item.recommendation.title);
    if (r.reaction === 'dropped' || r.reaction === 'meh') {
      negativeTmdbIds.push(r.tmdbId);
    }
  }
  return { feedback, negativeTmdbIds };
}

// ---------- archive (W5 Task F) ----------
//
// web `apps/web/src/lib/store.ts:325-343` 와 동일 의미.
// "저장은 유지하되 목록에서 숨김" — 사용자가 시청 완료/관심 종료한 작품을
// 잡음에서 제외하는 메커니즘. 기본 뷰에서 hide, "아카이브" 필터에서만 노출.
//
// 키: 'neq_archived' (web LocalStorage 키와 동일 — 향후 sync 시 호환).
// 값: number[] (tmdbId 배열).

export async function getArchivedIds(): Promise<number[]> {
  return safeGet<number[]>(ARCHIVE_KEY, []);
}

export async function archiveItem(tmdbId: number): Promise<void> {
  const ids = await getArchivedIds();
  if (!ids.includes(tmdbId)) {
    ids.push(tmdbId);
    await AsyncStorage.setItem(ARCHIVE_KEY, JSON.stringify(ids));
  }
}

export async function unarchiveItem(tmdbId: number): Promise<void> {
  const ids = (await getArchivedIds()).filter((id) => id !== tmdbId);
  await AsyncStorage.setItem(ARCHIVE_KEY, JSON.stringify(ids));
}

export async function isArchived(tmdbId: number): Promise<boolean> {
  const ids = await getArchivedIds();
  return ids.includes(tmdbId);
}

// ---------- rec history (배치 H) ----------
//
// web `apps/web/src/lib/store.ts:345-373` 의 Rec History 와 1:1 정합.
// Discover 에서 추천 배치가 로드/표시될 때마다 호출되어 작품을 누적 기록.
// "이전에 추천받았지만 저장 안 한 작품을 다시 찾을 수 있게" 하는 글로벌 기록.
//
// 정합 포인트 (web 정본):
//   - 키: 'neq_rec_history' (web HISTORY_KEY 와 동일 문자열).
//   - 최대 100건 (web MAX_HISTORY). 초과 시 오래된 것부터 drop.
//   - 신규 항목을 앞에 prepend → 최근 추천이 위로.
//   - 이미 있는 tmdbId 는 skip (날짜 갱신 안 함 — web 동일).
//   - date 는 'YYYY-MM-DD' (로컬 X — web 은 toISOString().slice(0,10) = UTC date).
//   - sync 대상 아님 — web 도 sync.ts 에 rec_history 가 없는 디바이스 로컬 전용.
//
// 기록 시점: `app/index.tsx` 의 `load()` 에서 추천 배치가 완성된 직후
// (web `useRecommendations.ts:271/413` — recommendation_loaded 직후와 동일 지점).

const MAX_HISTORY = 100;

/**
 * 추천 기록 1건. web `apps/web/src/lib/store.ts:349-355` RecHistoryEntry 정합.
 */
export interface RecHistoryEntry {
  title: string;
  tmdbId: number;
  posterUrl: string | null;
  date: string;
  type?: 'movie' | 'series' | 'variety';
}

export async function getRecHistory(): Promise<RecHistoryEntry[]> {
  return safeGet<RecHistoryEntry[]>(HISTORY_KEY, []);
}

/**
 * 추천 배치를 기록에 누적. web `addRecHistory` (store.ts:362-373) 와 동일 로직.
 * - 이미 기록된 tmdbId 는 제외.
 * - 신규 항목을 앞에 붙이고 100건으로 잘라냄.
 */
export async function addRecHistory(
  recs: {
    title: string;
    tmdbId: number;
    posterUrl: string | null;
    type?: 'movie' | 'series' | 'variety';
  }[],
): Promise<void> {
  const existing = await getRecHistory();
  const existingIds = new Set(existing.map((e) => e.tmdbId));
  const date = new Date().toISOString().slice(0, 10);
  const newEntries = recs
    .filter((r) => !existingIds.has(r.tmdbId))
    .map((r) => ({ ...r, date }));
  if (newEntries.length === 0) return;
  const updated = [...newEntries, ...existing].slice(0, MAX_HISTORY);
  await AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(updated));
}

/**
 * 2026-06-06 — seen items decay (Fix B-4, TikTok/Instagram 표준 정합).
 *
 * `getRecHistory()` 는 100건 영구 유지지만, excludeIds 계산 시점에는 cooldown 기간
 * 이내 항목만 사용. 기간 지난 작품은 다시 추천 가능 → candidate pool 영구 신선.
 *
 * 기본 7일 — short video 표준 (TikTok 명시 X, Instagram L2 TTL 3~7일 정합) + OTT
 * 콘텐츠 lifespan (영화/시리즈 영구) 절충. 사용자가 7일 후 재추천 시 "다시 봐도 OK"
 * 느낌 가질 수 있는 임의 결정 — PostHog 측정 후 조정 권고.
 */
export async function getActiveExcludeIds(
  opts: { cooldownDays?: number } = {},
): Promise<number[]> {
  const cooldownDays = opts.cooldownDays ?? 7;
  const cutoffMs = Date.now() - cooldownDays * 86400_000;
  const history = await getRecHistory();
  return history
    .filter((h) => {
      const t = new Date(h.date).getTime();
      return !Number.isNaN(t) && t >= cutoffMs;
    })
    .map((h) => h.tmdbId);
}

/**
 * 2026-06-06 — Fix B-3 hard refresh 용 (TikTok 'Refresh For You' 2023 정합).
 * 사용자 명시적 reset. 7일 cooldown 무시하고 모든 작품 재추천 후보로 복귀.
 */
export async function clearRecHistory(): Promise<void> {
  await AsyncStorage.removeItem(HISTORY_KEY);
}

// ---------- personas (W5 Task G) ----------
//
// web `apps/web/src/lib/store.ts:113-198` 의 페르소나 CRUD 와 동등하지만, native 는
// **metadata-only** 모델 — 페르소나의 favorites / favoritesMeta 만 관리하고
// watchReports / seenTitles / recCache 는 single bucket 유지.
//
// 이는 web 자체도 sync.ts 에서 비-default persona 의 watch_reports / seen_titles 동기화를
// skip 하는 v1 limitation 과 정합 (web `sync.ts:134-135, 151-152, 231-234`).
// 즉 양 플랫폼 모두 단일 디바이스 안에서만 페르소나별 데이터가 분리됨.
//
// **non-default persona 가 활성**일 때:
//   - native 의 sync push 에서 watch_reports 를 skip (web 정본 정합).
//   - saved_items 는 글로벌이므로 그대로 동기화.
//
// 키:
//   - PERSONAS_KEY (`neq_personas`): Persona[] 배열
//   - ACTIVE_PERSONA_KEY (`neq_active_persona_id`): string
//
// web 과 동일한 키 사용 — 향후 storage 통합 시 호환 유지 (현재는 분리된 환경).

// id 8자 short id 정책 유지 (기존 native 호환). packages/core 의 createPersona 는
// 풀 UUID 를 생성하므로 결과를 받은 뒤 id 만 native 측에서 덮어쓴다.
function createEmptyPersonaMeta(id: string, name: string): Persona {
  return { ...createPersonaCore(name), id };
}

/**
 * 2026-05-28 — "1 생성 = 1 페르소나" 모델로 단순화.
 *
 * 기존: 첫 호출 시 `[{id:'default', name:'기본'}]` 시드 자동 생성 → 사용자가
 *   onboarding 에서 첫 페르소나 만들어도 "기본" + 사용자 페르소나 2개로 노출.
 *
 * 현재: 빈 배열 그대로 반환. 페르소나는 onboarding 완주 또는 profile "+ 새 취향
 *   추가" 에서만 생성. `activePersonaId` 와 `activePersona` 도 null/'' 가능 상태로.
 *
 * 호환:
 *   - 기존 사용자(이미 'default' 시드를 가진 디바이스)는 그대로 유지. 의도적
 *     마이그레이션 없음 (회귀 위험 mid). QA/본인 디바이스는 시뮬레이터 AsyncStorage
 *     clear 또는 Profile "모든 데이터 초기화" 로 reset.
 */
export async function getPersonas(): Promise<Persona[]> {
  return safeGet<Persona[]>(PERSONAS_KEY, []);
}

export async function setPersonas(personas: Persona[]): Promise<void> {
  await AsyncStorage.setItem(PERSONAS_KEY, JSON.stringify(personas));
}

/**
 * 활성 페르소나 id. 페르소나 미생성 상태에서는 빈 문자열 반환.
 * 호출자는 '' 케이스 (= 페르소나 없음) 를 안전하게 처리해야 한다.
 */
export async function getActivePersonaId(): Promise<string> {
  const raw = await AsyncStorage.getItem(ACTIVE_PERSONA_KEY).catch(() => null);
  if (!raw) return '';
  try {
    const parsed = JSON.parse(raw);
    return typeof parsed === 'string' ? parsed : '';
  } catch {
    return '';
  }
}

export async function setActivePersonaId(id: string): Promise<void> {
  await AsyncStorage.setItem(ACTIVE_PERSONA_KEY, JSON.stringify(id));
}

/**
 * 활성 페르소나. 페르소나 미생성 또는 active id 가 stale 이면 null.
 * 페르소나가 있되 active id 가 일치 안 하면 personas[0] 폴백.
 */
export async function getActivePersona(): Promise<Persona | null> {
  const personas = await getPersonas();
  if (personas.length === 0) return null;
  const activeId = await getActivePersonaId();
  return getActivePersonaCore(personas, activeId) ?? personas[0];
}

/**
 * sync 정책용 헬퍼 — "activePersona 가 사실상 default bucket 인가?"
 *
 * 시드 페르소나 제거(2026-05-28) 이전: id === 'default' 로 판정. 이후: 페르소나가
 * 1개뿐이거나 active 가 첫 페르소나(personas[0])일 때 = default bucket 정합.
 *
 * 의미: native sync 는 watch_reports / account_prefs 를 single bucket 에만 저장 →
 * 첫 페르소나는 글로벌 bucket 과 동일하므로 sync 정상. 두 번째 이후 페르소나
 * 활성 시점부터 v1 sync limitation (web `sync.ts` 와 동일) 으로 push/pull skip.
 *
 * 페르소나 없음(personas=[]): legacy 'default' 시점과 동일하게 true 로 간주 —
 * onboarding 진행 전에도 saved_items sync 정상 동작 유지.
 */
export async function isDefaultPersonaBucket(): Promise<boolean> {
  const personas = await getPersonas();
  if (personas.length === 0) return true;
  if (personas.length === 1) return true;
  const activeId = await getActivePersonaId();
  return personas[0].id === activeId;
}

/**
 * 페르소나 신규 생성. v2 (2026-05-24 design doc) — extras 인자로 LLM 동적
 * 설문 결과 (tasteSummary / tasteSurveyAnswers / context) 전달 가능. 기존
 * 호출자 (favorites + favoritesMeta 만) 영향 0 (extras 는 optional).
 */
export async function createPersona(
  name: string,
  favorites: string[],
  favoritesMeta: FavoriteMeta[],
  extras?: {
    tasteSummary?: string;
    tasteSurveyAnswers?: TasteSurveyAnswer[];
    context?: PersonaContext;
  },
): Promise<string | null> {
  const personas = await getPersonas();
  if (personas.length >= MAX_PERSONAS) return null;
  const id = Crypto.randomUUID().slice(0, 8);
  const persona: Persona = {
    ...createPersonaCore(name),
    id,
    favorites,
    favoritesMeta,
    ...(extras?.tasteSummary ? { tasteSummary: extras.tasteSummary } : {}),
    ...(extras?.tasteSurveyAnswers
      ? { tasteSurveyAnswers: extras.tasteSurveyAnswers }
      : {}),
    ...(extras?.context ? { context: extras.context } : {}),
  };
  personas.push(persona);
  await setPersonas(personas);
  return id;
}

export async function switchPersona(id: string): Promise<void> {
  const personas = await getPersonas();
  if (!personas.some((p) => p.id === id)) return;
  await setActivePersonaId(id);
}

export async function deletePersona(id: string): Promise<void> {
  const current = await getPersonas();
  // 2026-05-29 — packages/core 의 deletePersonaCore 우회 (직접 filter).
  // core 는 빈 배열일 때 {id:'default', name:'기본'} 시드 자동 생성 (web 정책).
  // native 는 "1 생성 = 1 페르소나" (ad5960e) — core 결과를 그대로 저장하면
  // 마지막 페르소나 삭제 후 자동으로 '기본' 시드가 남고, 이후 신규 온보딩이
  // 추가 페르소나를 push → 사용자에게 "기본" + 사용자명 페르소나 2개 노출 회귀.
  const next = current.filter((p) => p.id !== id);
  await setPersonas(next);
  const activeId = await getActivePersonaId();
  if (activeId === id) {
    // 빈 배열 가능 — 빈 문자열로 active 리셋. 호출자가 personas=[] 케이스 처리.
    await setActivePersonaId(next.length > 0 ? next[0].id : '');
  }
}

// ---------- device id ----------

export async function getDeviceId(): Promise<string> {
  let id = await AsyncStorage.getItem(DEVICE_ID_KEY);
  if (!id) {
    id = Crypto.randomUUID();
    await AsyncStorage.setItem(DEVICE_ID_KEY, id);
  }
  return id;
}

// ---------- account prefs (Onboarding V2 — P0-1) ----------
//
// 페르소나 외부의 "계정 전체" 단위 설정을 AsyncStorage에 단일 JSON 키로 저장.
// - tasteGenres   : 장르 칩 멀티 선택 (LLM 강한 신호로 사용)
// - subscribedOtt : 구독 OTT provider id (LLM 약한 신호 — 가중치)
// - notificationPrefs : 4종 알림 토글 + Web Push subscription
//
// 키: 'neq_account_prefs' (web LocalStorage 키와 동일 — 양 플랫폼 호환).
//
// DECISIONS.md #23: 네이티브 알림 architecture 보류. 본 모듈은
// `notificationPrefs.pushSubscription` 을 native 에서 발급하지 않으며
// 항상 null 유지 (Web Push 전용).
//
// 스펙: _workspace/onboarding-v2-spec.md §1.2

export function defaultNotificationPrefs(): NotificationPrefs {
  return {
    weeklyRec: false,
    newRelease: false,
    ottExpiry: false,
    monthlyReport: false,
    pushSubscription: null,
  };
}

export function defaultAccountPrefs(): AccountPrefs {
  return {
    tasteGenres: [],
    subscribedOtt: [],
    notificationPrefs: defaultNotificationPrefs(),
  };
}

/**
 * AsyncStorage 의 raw 문자열을 AccountPrefs 로 안전 복원.
 * - JSON 파싱 실패 → default
 * - 누락된 필드 → default 로 채움 (forward-compat)
 * - 타입 불일치 → default 필드로 fallback
 *
 * web `apps/web/src/lib/account-prefs.ts` 의 parseAccountPrefs 와 동일한 로직.
 */
function parseAccountPrefs(raw: string | null): AccountPrefs {
  if (!raw) return defaultAccountPrefs();
  let obj: unknown;
  try {
    obj = JSON.parse(raw);
  } catch {
    return defaultAccountPrefs();
  }
  if (!obj || typeof obj !== 'object') return defaultAccountPrefs();
  const o = obj as Record<string, unknown>;

  const tasteGenres = Array.isArray(o.tasteGenres)
    ? o.tasteGenres.filter((x): x is string => typeof x === 'string')
    : [];
  const subscribedOtt = Array.isArray(o.subscribedOtt)
    ? o.subscribedOtt.filter((x): x is number => typeof x === 'number')
    : [];

  const np = (o.notificationPrefs ?? {}) as Record<string, unknown>;
  const notificationPrefs: NotificationPrefs = {
    weeklyRec: typeof np.weeklyRec === 'boolean' ? np.weeklyRec : false,
    newRelease: typeof np.newRelease === 'boolean' ? np.newRelease : false,
    ottExpiry: typeof np.ottExpiry === 'boolean' ? np.ottExpiry : false,
    monthlyReport:
      typeof np.monthlyReport === 'boolean' ? np.monthlyReport : false,
    pushSubscription:
      np.pushSubscription && typeof np.pushSubscription === 'object'
        ? (np.pushSubscription as NekoPushSubscriptionJSON)
        : null,
  };

  return { tasteGenres, subscribedOtt, notificationPrefs };
}

export async function getAccountPrefs(): Promise<AccountPrefs> {
  const raw = await AsyncStorage.getItem(ACCOUNT_PREFS_KEY).catch(() => null);
  return parseAccountPrefs(raw);
}

export async function setAccountPrefs(prefs: AccountPrefs): Promise<void> {
  await AsyncStorage.setItem(ACCOUNT_PREFS_KEY, JSON.stringify(prefs));
}

export async function updateAccountPrefs(
  updater: (prev: AccountPrefs) => AccountPrefs,
): Promise<void> {
  const next = updater(await getAccountPrefs());
  await setAccountPrefs(next);
}

export async function setTasteGenres(genres: string[]): Promise<void> {
  await updateAccountPrefs((prev) => ({ ...prev, tasteGenres: genres }));
}

export async function setSubscribedOtt(providers: number[]): Promise<void> {
  await updateAccountPrefs((prev) => ({ ...prev, subscribedOtt: providers }));
}

export async function updateNotificationPrefs(
  updater: (prev: NotificationPrefs) => NotificationPrefs,
): Promise<void> {
  await updateAccountPrefs((prev) => ({
    ...prev,
    notificationPrefs: updater(prev.notificationPrefs),
  }));
}

export async function clearAccountPrefs(): Promise<void> {
  await AsyncStorage.removeItem(ACCOUNT_PREFS_KEY);
}

// ---------- onboarding flag ----------
//
// web `apps/web/src/lib/store.ts` 의 `hasOnboarded()` 와 동일 의미.
// 명시 완료 플래그 (`neq_onboarded === "true"`) 우선 + saved >= 3 폴백.
// favorites 는 native 에 페르소나 구조가 없으므로 saved 갯수로 대체 (의도: 기존 사용자
// 데이터가 있는 경우에도 가드를 통과하도록).
//
// 1.1.0 온보딩 A안부터 강제 진입 가드에 쓰지 않는다 (first_open 기존 사용자 판정에만).

export async function hasOnboarded(): Promise<boolean> {
  try {
    const flag = await AsyncStorage.getItem(ONBOARDED_KEY);
    if (flag === 'true') return true;
  } catch {
    /* read 실패 — fallback 으로 진입 */
  }
  const saved = await getSaved();
  return saved.length >= 3;
}

export async function setOnboarded(): Promise<void> {
  await AsyncStorage.setItem(ONBOARDED_KEY, 'true');
}

export async function clearOnboarded(): Promise<void> {
  await AsyncStorage.removeItem(ONBOARDED_KEY);
}

// ---------- 1.2.0 첫 실행 '3편 고르기' 그리드 ----------
// 설치 단위 키 — '모든 데이터 초기화'에도 남는다 (FIRST_OPEN_KEY 와 같은 규칙: 다시 보이면 첫 경험 지표가 부풀려짐).
// 그리드에서 앱을 끄면 'pending' 이 남아 다음 실행에 다시 뜬다.
const PICK_GRID_KEY = 'neq_pick_grid';

/** 첫 실행 판정이 끝난 뒤, 그리드를 띄워야 하면 true. */
let pickGridDoneThisRun = false; // 쓰기가 실패해도 이번 실행에선 그리드로 되돌리지 않는다

export async function pickGridPending(): Promise<boolean> {
  await consumeFirstOpen();
  if (pickGridDoneThisRun) return false;
  try {
    return (await AsyncStorage.getItem(PICK_GRID_KEY)) === 'pending';
  } catch {
    return false;
  }
}

/** 테스트 전용 — 실행(프로세스) 단위 표시 초기화. */
export function __resetPickGridRun(): void {
  pickGridDoneThisRun = false;
}

export async function markPickGridDone(): Promise<void> {
  pickGridDoneThisRun = true;
  try {
    await AsyncStorage.setItem(PICK_GRID_KEY, 'done');
  } catch {}
}

/**
 * 그리드에서 고른 작품을 저장함에 넣고 바로 숨긴다 (옛 OnboardingStepFavorites 방식 그대로).
 * 발견 화면은 저장 제목을 favorites 로 쓰므로 이게 첫 추천의 시드가 된다.
 * card_saved(주지표)는 쏘지 않는다 — saveCard 가 아니라 addSaved 를 쓰는 이유.
 * 숨김을 먼저 써서, 저장 직후 동기화가 돌아도 저장함에 잠깐 보이지 않게 한다.
 */
export async function seedPickedFavorites(recs: Recommendation[]): Promise<void> {
  for (const rec of recs) {
    await archiveItem(rec.tmdbId);
    await addSaved(rec);
  }
}

// ---------- hidden ("관심 없음") ----------

/** 최근 숨김부터. 추천 요청 `hiddenKeys` 에 이 순서 그대로 보낸다(서버가 앞에서 500개). */
export async function getHiddenEntries(): Promise<HiddenEntry[]> {
  return safeGet<HiddenEntry[]>(HIDDEN_KEY, []);
}

export async function getHiddenKeys(): Promise<string[]> {
  return (await getHiddenEntries()).map((e) => e.key);
}

export async function addHiddenKey(key: string): Promise<void> {
  const next = addHiddenEntry(await getHiddenEntries(), key, Date.now());
  await AsyncStorage.setItem(HIDDEN_KEY, JSON.stringify(next));
}

/** 되돌리기 */
export async function removeHiddenKey(key: string): Promise<void> {
  const next = (await getHiddenEntries()).filter((e) => e.key !== key);
  await AsyncStorage.setItem(HIDDEN_KEY, JSON.stringify(next));
}

// ---------- first open ----------

/**
 * 설치 후 첫 실행이면 'new', 1.1.0 이전부터 쓰던 기기의 첫 실행이면 'existing', 이미 처리했으면 null.
 * 기존 사용자 판정 = 온보딩 완료 또는 저장 작품 있음 (그 외 업데이트 사용자는 신규로 셈 — 한계).
 */
// 루트 레이아웃(first_open 발사)과 발견 화면(그리드 게이트)이 첫 실행에 동시에 부른다 —
// 진행 중인 판정을 같이 기다려 'new' 가 두 번 나오거나 그리드 표시가 늦게 써지는 경합을 막는다.
let firstOpenInflight: Promise<'new' | 'existing' | null> | null = null;

export function consumeFirstOpen(): Promise<'new' | 'existing' | null> {
  firstOpenInflight ??= consumeFirstOpenOnce().finally(() => {
    firstOpenInflight = null;
  });
  return firstOpenInflight;
}

async function consumeFirstOpenOnce(): Promise<'new' | 'existing' | null> {
  try {
    if (await AsyncStorage.getItem(FIRST_OPEN_KEY)) return null;
    const existing = (await hasOnboarded()) || (await getSaved()).length > 0;
    // 1.1.0 온보딩 A안 — 신규 설치만 'A'. 기존 사용자(neq_onboarded·저장 있음)는 표시 없음 = 기존 흐름.
    // 설치 단위 키라 '모든 데이터 초기화'에도 남는다 (FIRST_OPEN_KEY 와 같음).
    // 1.2.0 — 신규 설치만 '3편 고르기' 그리드 대기(PICK_GRID_KEY). 기존 사용자는 절대 안 본다.
    if (!existing) {
      await AsyncStorage.setItem('neq_onboarding_variant', 'A');
      await AsyncStorage.setItem(PICK_GRID_KEY, 'pending');
    }
    // 처리 표시는 마지막에 — 중간에 꺼지면 다음 실행에 다시 판정 (신규인데 그리드가 영영 안 뜨는 것 방지)
    await AsyncStorage.setItem(FIRST_OPEN_KEY, '1');
    return existing ? 'existing' : 'new';
  } catch {
    return null;
  }
}

// ---------- reset ----------

export async function clearAllUserData(): Promise<void> {
  await AsyncStorage.multiRemove([
    SAVED_KEY,
    WATCH_REPORTS_KEY,
    ARCHIVE_KEY,
    HISTORY_KEY,
    ACCOUNT_PREFS_KEY,
    ONBOARDED_KEY,
    TUTORIAL_V3_KEY,
    PERSONAS_KEY,
    ACTIVE_PERSONA_KEY,
    HIDDEN_KEY,
  ]);
  // 설문 진행 상태 (neq_taste_survey_progress:*) — 별도 prefix 키 묶음이라
  // multiRemove 목록과 분리. 누락 시 reset 후 동일 컨텍스트 재선택에서
  // stale prevAnswers 가 resume_modal 을 잘못 트리거함.
  await clearAllSurveyProgress();
  // device_id는 유지 (익명 식별자 안정성)
}
