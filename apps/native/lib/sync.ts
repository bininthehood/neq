import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase, ensureAuth, getAuthUid } from './supabase';
import { env } from './env';
import { track, registerSuperProps } from './analytics';
import {
  getSaved,
  getWatchReports,
  addSaved,
  addWatchReport,
  getDeviceId,
  getAccountPrefs,
  getOnboardingPicks,
  setAccountPrefs,
  defaultAccountPrefs,
  isDefaultPersonaBucket,
} from './store';
import type { AccountPrefs, SavedItem, WatchReport } from './types';
import { exportTaste, importTaste } from './taste-pool-store';

const LAST_SYNC_KEY = 'neq_last_sync';
// 이 설치에서 서버 취향 풀 사본을 한 번이라도 확인했는지 — 그 전엔 올리지 않는다.
// 재설치 직후 복원(pull) 전에 백그라운드 push 나 '3편 고르기' 씨앗이 서버 사본을 덮는 것을 막는다.
const TASTE_PULLED_KEY = 'neq_taste_pulled';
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

/** 대기 중인 서버 삭제가 없거나 방금 끝났으면 true. */
async function wipeSettled(): Promise<boolean> {
  if (!(await isWipePending())) return true;
  return (await wipeCloudData()).success;
}

// 2026-12-22 — 동기화 오류를 삼키지 않고 sync_failed 로 남긴다 (전엔 upsert 실패도 success=true).
// 같은 (table, op, code) 는 세션당 1번, 전체 SYNC_FAILED_MAX 번까지 — 포그라운드 복귀마다 반복돼도 폭주하지 않게.
const SYNC_FAILED_MAX = 5;
const reportedSyncErrors = new Set<string>();

type SyncError = { code?: string | null; message?: string | null } | null | undefined;

/** 오류가 있으면 이벤트로 남기고 true. 메시지는 80자, UUID·긴 숫자는 지운다 (details·hint 는 행 값이 들어갈 수 있어 안 보냄). */
export function reportSyncError(table: string, op: string, error: SyncError): boolean {
  if (!error) return false;
  const code = error.code || 'unknown';
  const key = `${table}:${op}:${code}`;
  if (!reportedSyncErrors.has(key) && reportedSyncErrors.size < SYNC_FAILED_MAX) {
    reportedSyncErrors.add(key);
    const message = String(error.message ?? '')
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<id>')
      .replace(/\d{3,}/g, '#')
      .slice(0, 80);
    track('sync_failed', { table, op, code, message });
  }
  return true;
}

/** 칸 없음(마이그레이션 전) — PostgREST 스키마 캐시 PGRST204 / Postgres 42703. 조용히 건너뛴다. */
function isMissingColumn(error: SyncError): boolean {
  return !!error && (error.code === 'PGRST204' || error.code === '42703');
}

/** 테스트용 — 세션 상한 초기화. */
export function __resetSyncErrorReports(): void {
  reportedSyncErrors.clear();
}

// PGRST116 = .single() 에 행 없음 — 프로필 첫 생성 전 정상 경로라 오류로 치지 않는다.
const NO_ROWS = 'PGRST116';

function isConfigured(): boolean {
  return !!env.SUPABASE_URL && !!env.SUPABASE_ANON_KEY;
}

async function getOrCreateProfile(): Promise<string | null> {
  await ensureAuth();
  const uid = await getAuthUid();
  if (!uid) {
    reportSyncError('auth', 'uid', { code: 'no_uid' });
    return null;
  }
  // 2026-12-22 — PostHog 이벤트에 Supabase auth uid (익명 포함). identify 가 아니라 슈퍼 속성 —
  // distinct_id·사람 병합을 건드리지 않는다. SDK 가 기기에 저장해 다음 실행부터 첫 이벤트에도 붙는다.
  registerSuperProps({ auth_uid: uid });

  const { data: byUid, error: byUidError } = await supabase
    .from('profiles')
    .select('id')
    .eq('user_id', uid)
    .single();
  if (byUidError?.code !== NO_ROWS) reportSyncError('profiles', 'select', byUidError);

  if (byUid) return byUid.id;

  const deviceId = await getDeviceId();

  const { data: byDevice, error: byDeviceError } = await supabase
    .from('profiles')
    .select('id, user_id')
    .eq('device_id', deviceId)
    .single();
  if (byDeviceError?.code !== NO_ROWS) reportSyncError('profiles', 'select', byDeviceError);

  if (byDevice && !byDevice.user_id) {
    const { error: linkError } = await supabase
      .from('profiles')
      .update({ user_id: uid })
      .eq('id', byDevice.id);
    reportSyncError('profiles', 'update', linkError);
    return byDevice.id;
  }

  const { data: created, error } = await supabase
    .from('profiles')
    .insert({ device_id: deviceId, user_id: uid })
    .select('id')
    .single();

  if (error) {
    console.error('[sync] profile creation failed:', error.message);
    reportSyncError('profiles', 'insert', error);
    return null;
  }

  return created.id;
}

export async function pushToServer(): Promise<{ success: boolean; pushed: number }> {
  if (!isConfigured()) return { success: false, pushed: 0 };
  if (!(await wipeSettled())) return { success: false, pushed: 0 };

  const profileId = await getOrCreateProfile();
  if (!profileId) return { success: false, pushed: 0 };

  // 2026-12-21 — 페르소나 게이트 제거. 시청 리포트·account_prefs 는 로컬에 키 하나(페르소나별 아님)라
  // 게이트는 동기화를 끄기만 했다. 전환 UI 가 없어진 뒤 비-첫 페르소나 사용자가 영영 동기화 꺼짐으로 남지 않게 항상 올린다.
  let pushed = 0;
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

      if (reportSyncError('saved_items', 'upsert', error)) failed = true;
      else pushed += rows.length;
    }

    const reports = await getWatchReports();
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

      if (reportSyncError('watch_reports', 'upsert', error)) failed = true;
      else pushed += rows.length;
    }

    // account_prefs (Onboarding V2) + '3편 고르기' 답(onboarding_picks — 주간 추천 크론의 1차 favorites). 답이 없으면 서버 값을 건드리지 않는다.
    {
      const [accountPrefs, picks] = await Promise.all([getAccountPrefs(), getOnboardingPicks()]);
      const { error } = await supabase
        .from('profiles')
        .update(picks.length > 0 ? { account_prefs: accountPrefs, onboarding_picks: picks } : { account_prefs: accountPrefs })
        .eq('id', profileId);

      if (reportSyncError('profiles', 'update', error)) failed = true;
      else pushed += 1;
    }

    // 취향 풀 서버 사본(taste_pool, 2026-12-22 제임스 결정) — 따로 올린다: 칸이 아직 없는 DB(마이그레이션 전)에서도
    // account_prefs 동기화가 같이 실패하지 않게. 풀이 비어 있으면 안 올린다(재설치 직후 서버 사본 덮어쓰기 방지).
    {
      const taste = (await AsyncStorage.getItem(TASTE_PULLED_KEY)) ? await exportTaste() : null;
      if (taste) {
        const { error } = await supabase.from('profiles').update({ taste_pool: taste }).eq('id', profileId);
        if (!isMissingColumn(error) && reportSyncError('profiles', 'update_taste', error)) failed = true;
        else if (!error) pushed += 1;
      }
    }

    if (__DEV__) console.log(`[sync] pushed ${pushed} items to server`);
    // 실패가 있으면 false — useSync 가 마지막 동기화 시각을 남기지 않아 다음 포그라운드에 다시 시도한다.
    return { success: !failed, pushed };
  } catch (err) {
    console.error('[sync] push failed:', err);
    reportSyncError('push', 'exception', { code: 'exception', message: (err as Error)?.name });
    return { success: false, pushed };
  }
}

export async function pullFromServer(): Promise<{ success: boolean; pulled: number }> {
  if (!isConfigured()) return { success: false, pulled: 0 };
  if (!(await wipeSettled())) return { success: false, pulled: 0 };

  // 2026-12-21 — 페르소나 게이트 제거 (push 주석 참고). 예외 하나: 예전에 비-첫 페르소나가 활성이던 사용자는
  // 그동안 prefs 를 서버에 못 올렸다 → 서버 prefs 가 옛값이라 내려받으면 로컬(최신 OTT·장르)을 덮는다.
  // 그 사용자는 prefs 만 내려받지 않고 push 가 로컬로 서버를 맞춘다. saved·리포트 pull 은 없는 것만 더해서 안전.
  const localPrefsWin = !(await isDefaultPersonaBucket());

  const profileId = await getOrCreateProfile();
  if (!profileId) return { success: false, pulled: 0 };

  let pulled = 0;
  let failed = false;

  try {
    const { data: serverSaved, error: savedError } = await supabase
      .from('saved_items')
      .select('*')
      .eq('profile_id', profileId);
    if (reportSyncError('saved_items', 'select', savedError)) failed = true;
    // 읽는 사이 초기화가 시작됐으면 로컬에 쓰지 않는다 (아래 두 곳도 같음).
    if (await isWipePending()) return { success: false, pulled };

    if (serverSaved && serverSaved.length > 0) {
      const localSaved = await getSaved();
      const localIds = new Set(localSaved.map((s) => s.recommendation.tmdbId));

      for (const row of serverSaved) {
        if (localIds.has(row.tmdb_id)) continue;

        await addSaved({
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
        });
        pulled++;
      }
    }

    const { data: serverReports, error: reportsError } = await supabase
      .from('watch_reports')
      .select('*')
      .eq('profile_id', profileId);
    if (reportSyncError('watch_reports', 'select', reportsError)) failed = true;
    if (await isWipePending()) return { success: false, pulled };

    if (serverReports && serverReports.length > 0) {
      const localReports = await getWatchReports();
      const localReportIds = new Set(localReports.map((r) => r.tmdbId));

      for (const row of serverReports) {
        if (localReportIds.has(row.tmdb_id)) continue;
        await addWatchReport(row.tmdb_id, row.reaction);
        pulled++;
      }
    }

    // account_prefs (Onboarding V2)
    //   2026-05-18 — v1 회귀 audit: 이전 구현은 서버 prefs 가 비어 있어도 (다른 디바이스
    //   진입 / anon ID 충돌 / 첫 push 전 pull 등) `default + serverPrefs` merge 가
    //   local 의 tasteGenres / subscribedOtt 를 빈 배열로 덮어 v2 → v1 회귀가 발생.
    //
    //   Fix: 필드 단위로 "비어있지 않은 쪽을 보존" — 서버 빈 + 로컬 채움 → 로컬 보존.
    //   notificationPrefs 는 server override 우선 (사용자가 다른 디바이스에서 변경 가능).
    if (!localPrefsWin) {
      const { data: profileRow, error: prefsError } = await supabase
        .from('profiles')
        .select('account_prefs')
        .eq('id', profileId)
        .single();
      if (reportSyncError('profiles', 'select', prefsError)) failed = true;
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

    // 취향 풀 — 서버 사본이 기기 것보다 새것일 때만 내려받는다(재설치 복원). 비교는 importTaste 가 풀 updatedAt 으로.
    {
      const { data, error } = await supabase.from('profiles').select('taste_pool').eq('id', profileId).single();
      if (!isMissingColumn(error) && reportSyncError('profiles', 'select_taste', error)) failed = true;
      else if (!error && !(await isWipePending())) {
        const firstPull = !(await AsyncStorage.getItem(TASTE_PULLED_KEY));
        if (await importTaste((data as { taste_pool?: unknown } | null)?.taste_pool, firstPull)) pulled += 1;
        await AsyncStorage.setItem(TASTE_PULLED_KEY, '1');
      }
    }

    if (__DEV__) console.log(`[sync] pulled ${pulled} items from server`);
    return { success: !failed, pulled };
  } catch (err) {
    console.error('[sync] pull failed:', err);
    reportSyncError('pull', 'exception', { code: 'exception', message: (err as Error)?.name });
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
 * 저장 몇 편을 서버에서도 지운다 — 프로필 '취향 다시 설정'이 이전 시드를 뺄 때.
 * pull 은 서버에만 있는 저장을 다시 내려받으므로 로컬만 지우면 되살아난다. 실패해도 조용히
 * (되살아나도 숨김 표시가 남아 저장함엔 안 보인다 — store.seedPickedFavorites).
 */
export async function deleteCloudSaved(tmdbIds: number[]): Promise<void> {
  if (tmdbIds.length === 0 || !isConfigured()) return;
  try {
    const profileId = await getOrCreateProfile();
    if (!profileId) return;
    await supabase.from('saved_items').delete().eq('profile_id', profileId).in('tmdb_id', tmdbIds);
  } catch {}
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
 *   - profiles.account_prefs / onboarding_picks / taste_pool : NULL 로 리셋 (row 자체는 auth uid 와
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
    const profileId = await getOrCreateProfile();
    if (!profileId) return { success: false };
    // supabase-js 는 실패해도 throw 하지 않고 { error } 를 돌려준다 → 직접 확인.
    const results = await Promise.all([
      supabase.from('saved_items').delete().eq('profile_id', profileId),
      supabase.from('watch_reports').delete().eq('profile_id', profileId),
    ]);
    const prefs = await supabase
      .from('profiles')
      .update({ onboarding_picks: null, account_prefs: null })
      .eq('id', profileId);
    // taste_pool 은 따로 — 칸이 아직 없는 DB 면 지울 것도 없다
    const taste = await supabase.from('profiles').update({ taste_pool: null }).eq('id', profileId);
    const failed = [...results, prefs, ...(isMissingColumn(taste.error) ? [] : [taste])].find((r) => r.error);
    if (failed) throw failed.error;
    await AsyncStorage.removeItem(WIPE_PENDING_KEY);
    return { success: true };
  } catch (err) {
    console.error('[sync] wipeCloudData failed:', err);
    return { success: false };
  }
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
