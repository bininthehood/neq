// 계정 삭제 (App Store 5.1.1(v)) — 호출한 사용자 본인의 서버 데이터·auth 사용자 삭제 + Apple 토큰 철회.
// 배포·시크릿은 `supabase/apple-signin-checklist.md` 참고. 운영 배포는 제임스 승인 뒤.
//
// 요청: POST, Authorization: Bearer <사용자 access token>, body { authorizationCode: string | null }
//   authorizationCode = 앱이 삭제 직전 Apple 재인증으로 받은 코드 (5분 유효). Apple 연결 사용자만 필요.
// 응답: 200 { ok: true, appleRevoked: boolean } — 철회 실패해도 삭제는 진행한다 (사용자 의도 우선, 로그 남김).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { SignJWT, decodeJwt, importPKCS8 } from 'npm:jose@5';

// profile_id 로 묶인 사용자 데이터 — 새 테이블이 생기면 여기에 추가.
const PROFILE_TABLES = [
  'saved_items',
  'watch_reports',
  'seen_titles',
  'archived_items',
  'notification_followed_persons',
  'notification_log',
];

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

async function appleClientSecret(): Promise<string> {
  const key = await importPKCS8(Deno.env.get('APPLE_PRIVATE_KEY')!.replace(/\\n/g, '\n'), 'ES256');
  return new SignJWT({})
    .setProtectedHeader({ alg: 'ES256', kid: Deno.env.get('APPLE_KEY_ID')! })
    .setIssuer(Deno.env.get('APPLE_TEAM_ID')!)
    .setSubject(Deno.env.get('APPLE_CLIENT_ID')!)
    .setAudience('https://appleid.apple.com')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(key);
}

async function applePost(path: string, form: Record<string, string>): Promise<Response> {
  return fetch(`https://appleid.apple.com/auth/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form),
  });
}

/** 'ok' | 'failed' | 'mismatch' (코드가 다른 Apple 계정 것 — 남의 토큰을 철회하지 않는다). */
async function revokeApple(code: string, expectedSub: string): Promise<'ok' | 'failed' | 'mismatch'> {
  try {
    const client_id = Deno.env.get('APPLE_CLIENT_ID')!;
    const client_secret = await appleClientSecret();
    const tokenRes = await applePost('token', { client_id, client_secret, code, grant_type: 'authorization_code' });
    if (!tokenRes.ok) {
      console.error('[delete-account] apple token exchange', tokenRes.status, await tokenRes.text());
      return 'failed';
    }
    const tokens = await tokenRes.json();
    if (decodeJwt(tokens.id_token).sub !== expectedSub) return 'mismatch';
    const revokeRes = await applePost('revoke', {
      client_id,
      client_secret,
      token: tokens.refresh_token ?? tokens.access_token,
      token_type_hint: tokens.refresh_token ? 'refresh_token' : 'access_token',
    });
    if (!revokeRes.ok) console.error('[delete-account] apple revoke', revokeRes.status, await revokeRes.text());
    return revokeRes.ok ? 'ok' : 'failed';
  } catch (e) {
    console.error('[delete-account] apple revoke error', e);
    return 'failed';
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });

  const jwt = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  if (!jwt) return json(401, { error: 'unauthorized' });

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user } } = await admin.auth.getUser(jwt);
  if (!user) return json(401, { error: 'unauthorized' });

  const body = await req.json().catch(() => ({}));
  const code: unknown = body?.authorizationCode;

  let appleRevoked = false;
  const apple = user.identities?.find((i) => i.provider === 'apple');
  if (apple) {
    if (typeof code !== 'string' || !code) return json(400, { error: 'authorization_code_required' });
    const sub = (apple.identity_data?.sub as string | undefined) ?? apple.id;
    const result = await revokeApple(code, sub);
    if (result === 'mismatch') return json(403, { error: 'apple_account_mismatch' });
    appleRevoked = result === 'ok';
  }

  const { data: profiles, error: profErr } = await admin.from('profiles').select('id').eq('user_id', user.id);
  if (profErr) return json(500, { error: 'profiles_lookup_failed' });
  const ids = (profiles ?? []).map((p) => p.id);

  if (ids.length > 0) {
    for (const table of PROFILE_TABLES) {
      const { error } = await admin.from(table).delete().in('profile_id', ids);
      // 42P01 = 테이블 없음 (환경별 차이) — 지울 것도 없다.
      if (error && error.code !== '42P01') {
        console.error('[delete-account] delete', table, error.message);
        return json(500, { error: 'delete_failed', table });
      }
    }
    const { error } = await admin.from('profiles').delete().in('id', ids);
    if (error) return json(500, { error: 'delete_failed', table: 'profiles' });
  }

  const { error: userErr } = await admin.auth.admin.deleteUser(user.id);
  if (userErr) return json(500, { error: 'delete_user_failed' });

  return json(200, { ok: true, appleRevoked });
});
