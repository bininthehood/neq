import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import { supabase, ensureAuth, resetAuth } from './supabase';
import { syncAll, pushToServer, setLastSyncTime, wipeSettled, withSyncLock, deleteOwnCloudRows } from './sync';
import { clearAccountSyncedData, clearAllUserData, isDefaultPersonaBucket } from './store';

/**
 * 선택형 Apple 로그인 (1.2.0 최소판).
 *
 * - 처음 연결: 지금 쓰는 익명 사용자에 Apple 신원을 붙인다(linkIdentity) → user_id 그대로라 서버 데이터 이관 없음.
 * - 이미 다른 기기에서 쓰던 Apple 계정: 그 계정으로 바꾼 뒤(signInWithIdToken) 동기화가 기기 데이터와 합친다
 *   (규칙은 `sync.ts` mergeWatchReports 주석). 바꾸기 직전 기기의 익명 사용자 서버 데이터는 지운다(기기에 원본이 있음).
 * - 로그아웃: 마지막 변경을 계정에 올린 뒤 새 익명 사용자로 시작하고 저장 목록·시청 기록만 기기에서 비운다.
 * - 계정 삭제: Edge Function `delete-account` 가 서버 데이터·사용자 삭제 + Apple 토큰 철회.
 */

// persona = 첫 페르소나가 아닐 때 — 동기화가 첫 페르소나 기록만 다뤄서(v1 한계) 합치기·로그아웃이 기록을 잃는다.
export type AccountErrorReason = 'canceled' | 'offline' | 'persona' | 'failed';

export class AccountError extends Error {
  constructor(public reason: AccountErrorReason, message?: string) {
    super(message ?? reason);
  }
}

export async function isAppleLinked(): Promise<boolean> {
  const { data: { session } } = await supabase.auth.getSession();
  return !!session?.user.identities?.some((i) => i.provider === 'apple');
}

/** supabase-js 는 네트워크 실패도 { error } 로 준다 — 연결 문제는 'offline' 으로. */
function fail(error: { name?: string; message: string }): AccountError {
  const offline = error.name === 'AuthRetryableFetchError' || error.name === 'FunctionsFetchError';
  return new AccountError(offline ? 'offline' : 'failed', error.message);
}

async function guardSwitch(): Promise<void> {
  if (!(await isDefaultPersonaBucket())) throw new AccountError('persona');
  // 남은 '초기화' 서버 삭제가 있으면 먼저 끝낸다 — 사용자가 바뀐 뒤엔 새 계정 데이터를 지우게 된다.
  if (!(await wipeSettled())) throw new AccountError('offline');
}

async function appleCredential(): Promise<{ token: string; nonce: string; code: string | null }> {
  // Apple 에는 해시를, Supabase 에는 원문을 — Supabase 가 해시해서 id_token 의 nonce 와 비교한다.
  const nonce = Crypto.randomUUID();
  const hashed = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonce);
  try {
    // 이름·이메일 범위는 요청하지 않는다 — Apple 식별자(sub)만 받는다 (처리방침 최소 수집).
    const cred = await AppleAuthentication.signInAsync({ nonce: hashed });
    if (!cred.identityToken) throw new AccountError('failed', 'no identity token');
    return { token: cred.identityToken, nonce, code: cred.authorizationCode };
  } catch (e) {
    if ((e as { code?: string }).code === 'ERR_REQUEST_CANCELED') throw new AccountError('canceled');
    throw e;
  }
}

/** 'linked' = 지금 기기 데이터에 Apple 을 붙임, 'switched' = 기존 Apple 계정으로 바꾸고 합침. */
export function signInWithApple(): Promise<'linked' | 'switched'> {
  return withSyncLock(async () => {
    await ensureAuth();
    await guardSwitch();

    const cred = await appleCredential();
    const linked = await supabase.auth.linkIdentity({ provider: 'apple', token: cred.token, nonce: cred.nonce });
    let result: 'linked' | 'switched' = 'linked';
    if (linked.error) {
      if (linked.error.code !== 'identity_already_exists') throw fail(linked.error);
      // 버려질 익명 사용자의 서버 사본 정리 — 실패해도 진행 (기기에 원본이 있고 바꾼 뒤 계정에 올라간다).
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user.is_anonymous) await deleteOwnCloudRows().catch(() => {});
      const signed = await supabase.auth.signInWithIdToken({ provider: 'apple', token: cred.token, nonce: cred.nonce });
      if (signed.error) throw fail(signed.error);
      result = 'switched';
    }
    // 바로 합친다 (5분 동기화 간격을 기다리지 않음). 실패해도 다음 앱 활성화 때 다시 돈다.
    const synced = await syncAll();
    if (synced.success) await setLastSyncTime();
    return result;
  });
}

async function startFreshAnonymous(): Promise<void> {
  await supabase.auth.signOut({ scope: 'local' });
  resetAuth();
  await ensureAuth();
}

export function signOutAccount(): Promise<void> {
  return withSyncLock(async () => {
    await guardSwitch();
    // 마지막 변경이 계정에 올라가지 못하면 로그아웃하지 않는다 — 기기에서 지우면 잃어버린다.
    if (!(await pushToServer()).success) throw new AccountError('offline');
    await clearAccountSyncedData();
    await startFreshAnonymous();
  });
}

export function deleteAccount(): Promise<void> {
  return withSyncLock(async () => {
    // Apple 재인증 = 본인 확인 + 토큰 철회에 쓸 authorization code (5분 유효, 서버가 바로 쓴다).
    const cred = (await isAppleLinked()) ? await appleCredential() : null;
    const { error } = await supabase.functions.invoke('delete-account', {
      body: { authorizationCode: cred?.code ?? null },
    });
    if (error) throw fail(error);
    await clearAllUserData();
    await startFreshAnonymous();
  });
}
