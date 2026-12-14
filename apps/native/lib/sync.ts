import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase, ensureAuth, getAuthUid } from './supabase';
import { env } from './env';
import {
  getSaved,
  getWatchReports,
  setSaved,
  setWatchReports,
  getDeviceId,
  getAccountPrefs,
  setAccountPrefs,
  defaultAccountPrefs,
  isDefaultPersonaBucket,
} from './store';
import type { AccountPrefs, SavedItem, WatchReport } from './types';

const LAST_SYNC_KEY = 'neq_last_sync';
// '모든 데이터 초기화'의 서버 삭제가 아직 안 끝났다는 표시. 남아 있는 동안 pull/push 를 막고
// 다음 동기화 때 삭제부터 다시 시도한다 (pull 이 지운 데이터를 되살리는 것 방지).
const WIPE_PENDING_KEY = 'neq_cloud_wipe_pending';

async function isWipePending(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(WIPE_PENDING_KEY)) === '1';
  } catch {
    return true; // 모르면 막는 쪽 — 지운 데이터가 되살아나는 것보다 동기화 한 번 거르는 게 낫다
  }
}

/** 초기화 직전에 호출 — 이미 돌고 있는 pull 이 로컬을 비운 뒤에 서버 데이터를 다시 쓰지 않게. */
export async function markCloudWipePending(): Promise<void> {
  try {
    await AsyncStorage.setItem(WIPE_PENDING_KEY, '1');
  } catch {}
}

/** 대기 중인 서버 삭제가 없거나 방금 끝났으면 true. 사용자 전환(로그인·로그아웃) 전에도 부른다 — 남은 삭제가 다음 사용자 데이터를 지우지 않게. */
export async function wipeSettled(): Promise<boolean> {
  if (!(await isWipePending())) return true;
  return (await wipeCloudData()).success;
}

function isConfigured(): boolean {
  return !!env.SUPABASE_URL && !!env.SUPABASE_ANON_KEY;
}

async function getOrCreateProfile(): Promise<string | null> {
  await ensureAuth();
  const uid = await getAuthUid();
  if (!uid) return null;

  const { data: byUid } = await supabase
    .from('profiles')
    .select('id')
    .eq('user_id', uid)
    .single();

  if (byUid) return byUid.id;

  const deviceId = await getDeviceId();

  const { data: byDevice } = await supabase
    .from('profiles')
    .select('id, user_id')
    .eq('device_id', deviceId)
    .single();

  if (byDevice && !byDevice.user_id) {
    await supabase
      .from('profiles')
      .update({ user_id: uid })
      .eq('id', byDevice.id);
    return byDevice.id;
  }

  const { data: created, error } = await supabase
    .from('profiles')
    .insert({ device_id: deviceId, user_id: uid })
    .select('id')
    .single();

  if (error?.code === '23505') {
    // ponytail: 로그아웃 뒤 새 익명 사용자는 같은 기기 ID 를 쓴다. device_id 가 UNIQUE 인 DB 면
    // 앞 계정 프로필과 겹치므로 사용자별 접미사로 한 번 더 (device_id 는 옛 프로필 연결용일 뿐).
    const retry = await supabase
      .from('profiles')
      .insert({ device_id: `${deviceId}:${uid}`, user_id: uid })
      .select('id')
      .single();
    if (!retry.error) return retry.data.id;
  }

  if (error) {
    console.error('[sync] profile creation failed:', error.message);
    return null;
  }

  return created.id;
}

/**
 * 시청 기록 병합 규칙 (새 기기에서 기존 계정으로 로그인할 때 포함):
 * 같은 작품이면 더 나중에 남긴 반응이 이긴다 (동시각이면 기기 쪽). 시각은 그대로 둔다.
 * 저장 목록은 합집합 — 같은 작품이면 기기 쪽 사본을 쓴다 (pull 이 서버에만 있는 것만 더함).
 */
export function mergeWatchReports(local: WatchReport[], server: WatchReport[]): WatchReport[] {
  const byId = new Map(local.map((r) => [r.tmdbId, r]));
  for (const r of server) {
    const mine = byId.get(r.tmdbId);
    if (!mine || r.reportedAt > mine.reportedAt) byId.set(r.tmdbId, r);
  }
  return [...byId.values()].sort((a, b) => b.reportedAt - a.reportedAt);
}

export async function pushToServer(): Promise<{ success: boolean; pushed: number }> {
  if (!isConfigured()) return { success: false, pushed: 0 };
  if (!(await wipeSettled())) return { success: false, pushed: 0 };

  const profileId = await getOrCreateProfile();
  if (!profileId) return { success: false, pushed: 0 };

  // W5 Task G — non-default persona 가 활성일 때 watch_reports / account_prefs 동기화 skip.
  // web `apps/web/src/lib/sync.ts:94, 134-135, 152-153` 와 동일한 v1 sync limitation.
  // saved_items 는 글로벌이므로 항상 동기화.
  //
  // 2026-05-28 — 시드 페르소나 제거 후 'default' id 직접 비교 → personas[0] 기반
  // bucket 판정으로 변경 (`isDefaultPersonaBucket`). 첫 페르소나는 사용자가 명시
  // 생성한 UUID id 라도 personas[0] 이므로 default bucket 으로 간주 → sync 정상.
  const isDefaultPersona = await isDefaultPersonaBucket();
  let pushed = 0;
  // supabase-js 는 실패를 throw 하지 않고 { error } 로 돌려준다 — 하나라도 실패하면 success:false (로그아웃이 이걸 믿고 기기 데이터를 비운다).
  let failed = false;

  try {
    const saved = await getSaved();
    if (saved.length > 0) {
      const rows = saved.map((s: SavedItem) => ({
        profile_id: profileId,
        tmdb_id: s.recommendation.tmdbId,
        title: s.recommendation.title,
        title_en: s.recommendation.titleEn,
        type: s.recommendation.type,
        poster_url: s.recommendation.posterUrl,
        rating: s.recommendation.rating,
        reason: s.recommendation.reason,
        providers: s.recommendation.providers,
        metadata: {
          director: s.recommendation.director,
          cast: s.recommendation.cast,
          runtime: s.recommendation.runtime,
          seasons: s.recommendation.seasons,
          country: s.recommendation.country,
          overview: s.recommendation.overview,
          backdrop: s.recommendation.backdrop,
        },
        saved_at: new Date(s.savedAt).toISOString(),
      }));

      const { error } = await supabase
        .from('saved_items')
        .upsert(rows, { onConflict: 'profile_id,tmdb_id' });

      if (error) failed = true;
      else pushed += rows.length;
    }

    // watch_reports — default persona only (web v1 sync limitation 정합).
    const reports = isDefaultPersona ? await getWatchReports() : [];
    if (reports.length > 0) {
      const rows = reports.map((r: WatchReport) => ({
        profile_id: profileId,
        tmdb_id: r.tmdbId,
        reaction: r.reaction,
        reported_at: new Date(r.reportedAt).toISOString(),
      }));

      const { error } = await supabase
        .from('watch_reports')
        .upsert(rows, { onConflict: 'profile_id,tmdb_id' });

      if (error) failed = true;
      else pushed += rows.length;
    }

    // account_prefs (Onboarding V2) — default persona only.
    if (isDefaultPersona) {
      const accountPrefs = await getAccountPrefs();
      const { error } = await supabase
        .from('profiles')
        .update({ account_prefs: accountPrefs })
        .eq('id', profileId);

      if (error) failed = true;
      else pushed += 1;
    }

    if (__DEV__) console.log(`[sync] pushed ${pushed} items to server`);
    return { success: !failed, pushed };
  } catch (err) {
    console.error('[sync] push failed:', err);
    return { success: false, pushed };
  }
}

export async function pullFromServer(): Promise<{ success: boolean; pulled: number }> {
  if (!isConfigured()) return { success: false, pulled: 0 };
  if (!(await wipeSettled())) return { success: false, pulled: 0 };

  // W5 Task G — v1 sync limitation: 비-default persona 가 활성일 때 pull skip.
  // web `apps/web/src/lib/sync.ts:227-234` 와 동일.
  // 이유: store setter 들이 single bucket 에 쓰기 때문에 서버 데이터(default 기준)가
  // 활성 persona 와 무관하게 덮어써질 위험. saved 는 글로벌이므로 큰 문제 없지만
  // watch_reports / account_prefs 가 섞이는 것 방지. v2 sync (persona-aware) 에서 해제.
  //
  // 2026-05-28 — 시드 페르소나 제거 후 personas[0] = default bucket 으로 의미 재정의.
  if (!(await isDefaultPersonaBucket())) {
    if (__DEV__) console.log('[sync] pull skipped — non-default persona active (v1 limitation)');
    return { success: true, pulled: 0 };
  }

  const profileId = await getOrCreateProfile();
  if (!profileId) return { success: false, pulled: 0 };

  let pulled = 0;

  try {
    const { data: serverSaved } = await supabase
      .from('saved_items')
      .select('*')
      .eq('profile_id', profileId);
    // 읽는 사이 초기화가 시작됐으면 로컬에 쓰지 않는다 (아래 두 곳도 같음).
    if (await isWipePending()) return { success: false, pulled };

    if (serverSaved && serverSaved.length > 0) {
      const localSaved = await getSaved();
      const localIds = new Set(localSaved.map((s) => s.recommendation.tmdbId));
      // 서버에만 있는 것만 더한다 (같은 작품은 기기 사본 유지). 저장 시각은 서버 값을 보존 —
      // 로그인·로그아웃으로 목록을 되살릴 때마다 '저장한 날'이 지금으로 바뀌지 않게.
      const added: SavedItem[] = serverSaved
        .filter((row) => !localIds.has(row.tmdb_id))
        .map((row) => ({
          savedAt: Date.parse(row.saved_at) || Date.now(),
          recommendation: {
            title: row.title,
            titleEn: row.title_en ?? '',
            type: row.type,
            reason: row.reason ?? '',
            tmdbId: row.tmdb_id,
            posterUrl: row.poster_url,
            rating: row.rating ?? 0,
            date: '',
            overview: row.metadata?.overview ?? '',
            providers: row.providers ?? [],
            watchLink: null,
            director: row.metadata?.director ?? null,
            cast: row.metadata?.cast ?? [],
            runtime: row.metadata?.runtime ?? null,
            seasons: row.metadata?.seasons ?? null,
            country: row.metadata?.country ?? [],
            backdrop: row.metadata?.backdrop ?? null,
          },
        }));
      if (added.length > 0) {
        await setSaved([...localSaved, ...added].sort((a, b) => b.savedAt - a.savedAt));
        pulled += added.length;
      }
    }

    const { data: serverReports } = await supabase
      .from('watch_reports')
      .select('*')
      .eq('profile_id', profileId);
    if (await isWipePending()) return { success: false, pulled };

    if (serverReports && serverReports.length > 0) {
      const localReports = await getWatchReports();
      const merged = mergeWatchReports(
        localReports,
        serverReports.map((row) => ({
          tmdbId: row.tmdb_id,
          reaction: row.reaction,
          reportedAt: Date.parse(row.reported_at) || 0,
        })),
      );
      const before = new Map(localReports.map((r) => [r.tmdbId, r]));
      const changed = merged.filter((r) => before.get(r.tmdbId) !== r).length;
      if (changed > 0) {
        await setWatchReports(merged);
        pulled += changed;
      }
    }

    // account_prefs (Onboarding V2)
    //   2026-05-18 — v1 회귀 audit: 이전 구현은 서버 prefs 가 비어 있어도 (다른 디바이스
    //   진입 / anon ID 충돌 / 첫 push 전 pull 등) `default + serverPrefs` merge 가
    //   local 의 tasteGenres / subscribedOtt 를 빈 배열로 덮어 v2 → v1 회귀가 발생.
    //
    //   Fix: 필드 단위로 "비어있지 않은 쪽을 보존" — 서버 빈 + 로컬 채움 → 로컬 보존.
    //   notificationPrefs 는 server override 우선 (사용자가 다른 디바이스에서 변경 가능).
    {
      const { data: profileRow } = await supabase
        .from('profiles')
        .select('account_prefs')
        .eq('id', profileId)
        .single();
      if (await isWipePending()) return { success: false, pulled };

      const row = profileRow as { account_prefs?: AccountPrefs | null } | null;
      const serverPrefs = row?.account_prefs ?? null;
      if (serverPrefs && typeof serverPrefs === 'object') {
        const localPrefs = await getAccountPrefs();

        const serverTaste = Array.isArray(serverPrefs.tasteGenres) ? serverPrefs.tasteGenres : [];
        const serverOtt = Array.isArray(serverPrefs.subscribedOtt) ? serverPrefs.subscribedOtt : [];

        const merged: AccountPrefs = {
          ...defaultAccountPrefs(),
          // 빈 server 배열 → local 보존. 둘 다 비어있으면 default 빈 배열 그대로.
          tasteGenres: serverTaste.length > 0 ? serverTaste : localPrefs.tasteGenres,
          subscribedOtt: serverOtt.length > 0 ? serverOtt : localPrefs.subscribedOtt,
          notificationPrefs: {
            ...defaultAccountPrefs().notificationPrefs,
            ...(localPrefs.notificationPrefs ?? {}),
            ...(serverPrefs.notificationPrefs ?? {}),
          },
        };
        await setAccountPrefs(merged);
        pulled += 1;
      }
    }

    if (__DEV__) console.log(`[sync] pulled ${pulled} items from server`);
    return { success: true, pulled };
  } catch (err) {
    console.error('[sync] pull failed:', err);
    return { success: false, pulled };
  }
}

export async function syncAll(): Promise<{ success: boolean; pulled: number; pushed: number }> {
  const pullResult = await pullFromServer();
  const pushResult = await pushToServer();

  return {
    success: pullResult.success && pushResult.success,
    pulled: pullResult.pulled,
    pushed: pushResult.pushed,
  };
}

/**
 * W5 Task E — Supabase wipe.
 *
 * web 정본: `apps/web/src/lib/sync.ts:387` `wipeCloudData()`.
 * "모든 데이터 초기화" 시 `clearAllUserData()` 와 함께 호출해야 다음 sync 에서
 * cloud 가 다시 끌어오지 않는다. 호출하지 않으면 reset 후 다음 pull 에서
 * 서버 데이터가 그대로 부활.
 *
 * 삭제 대상 (web 정합):
 *   - saved_items     : profile_id 기준 행 삭제
 *   - watch_reports   : profile_id 기준 행 삭제
 *   - profiles.account_prefs / onboarding_picks : NULL 로 리셋 (row 자체는 auth uid 와
 *     연결되므로 유지)
 *
 * native 만의 차이: web 의 seen_titles / archived_items 는 native sync 에 아직 미포함
 * (페르소나 / 아카이브 UI 미구현 단계). 향후 추가 시 본 함수도 확장.
 *
 * 디바이스 격리 (메모리 `project_anon_auth_device_isolation`): 현재 anon 인증은 디바이스마다
 * 별도 user_id 라 다른 디바이스에 격리됨. 향후 OAuth + linkIdentity 도입 시점에는
 * 사용자가 명시적으로 "모든 디바이스 데이터 초기화" 의도일 수 있으므로 그대로 유효.
 *
 * 실패하면 WIPE_PENDING_KEY 가 남아 다음 pull/push 전에 다시 시도한다 (그동안 pull/push 막힘).
 */
export async function wipeCloudData(): Promise<{ success: boolean }> {
  if (!isConfigured()) return { success: true }; // 서버 미설정 = 지울 서버 데이터 없음
  try {
    // 먼저 표시 — 도중에 앱이 꺼져도 다음 실행 때 다시 지운다.
    await AsyncStorage.setItem(WIPE_PENDING_KEY, '1');
    await deleteOwnCloudRows();
    await AsyncStorage.removeItem(WIPE_PENDING_KEY);
    return { success: true };
  } catch (err) {
    console.error('[sync] wipeCloudData failed:', err);
    return { success: false };
  }
}

/** 지금 로그인한 사용자의 서버 데이터 삭제 (재시도 표시 없음). 실패하면 throw. */
export async function deleteOwnCloudRows(): Promise<void> {
  const profileId = await getOrCreateProfile();
  if (!profileId) throw new Error('no profile');
  // supabase-js 는 실패해도 throw 하지 않고 { error } 를 돌려준다 → 직접 확인.
  const results = await Promise.all([
    supabase.from('saved_items').delete().eq('profile_id', profileId),
    supabase.from('watch_reports').delete().eq('profile_id', profileId),
  ]);
  const prefs = await supabase
    .from('profiles')
    .update({ onboarding_picks: null, account_prefs: null })
    .eq('id', profileId);
  const failed = [...results, prefs].find((r) => r.error);
  if (failed) throw failed.error;
}

/**
 * 동기화·계정 전환을 한 줄로 — useSync 의 syncing 플래그는 그 훅 안에서만 보여서,
 * 로그아웃이 기기를 비운 뒤에 앞 계정 pull 이 끝나 데이터를 되살리는 경합을 막지 못한다.
 */
let syncLock: Promise<unknown> = Promise.resolve();
export function withSyncLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = syncLock.then(fn, fn);
  syncLock = run.catch(() => {});
  return run;
}

export async function getLastSyncTime(): Promise<number> {
  const raw = await AsyncStorage.getItem(LAST_SYNC_KEY);
  return Number(raw ?? '0');
}

export async function setLastSyncTime(): Promise<void> {
  await AsyncStorage.setItem(LAST_SYNC_KEY, String(Date.now()));
}

export async function shouldSync(intervalMinutes: number = 5): Promise<boolean> {
  const last = await getLastSyncTime();
  return Date.now() - last > intervalMinutes * 60 * 1000;
}
