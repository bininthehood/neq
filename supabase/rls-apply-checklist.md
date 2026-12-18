# 유저 테이블 RLS 강화 — 적용 체크리스트

대상: `profiles` · `saved_items` · `watch_reports` · `seen_titles` · `archived_items` (메인 프로젝트, 미러 프로젝트 아님)
적용 SQL: `supabase/migrations/20261214_user_tables_rls.sql` · 되돌리기: `supabase/rls-rollback-20261214.sql`
실행: Supabase Dashboard → SQL Editor. 0번은 읽기 전용(SELECT만).

## 0. 적용 전 확인 (읽기 전용)

결과는 캡처해 두세요 — 특히 0-1 은 되돌릴 때 원래 상태 비교용입니다.

```sql
-- 0-1. 지금 걸린 정책 (예상: "full access on ..." 5개. 002 의 "users can ..." 가 섞여 있으면 그것도 같이 지워짐)
select tablename, policyname, cmd, roles, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename in ('profiles','saved_items','watch_reports','seen_titles','archived_items')
order by tablename, policyname;

-- 0-2. RLS 켜짐 여부 (예상: 5개 모두 true)
select relname, relrowsecurity from pg_class
where relnamespace = 'public'::regnamespace
  and relname in ('profiles','saved_items','watch_reports','seen_titles','archived_items');

-- 0-3. 정책이 기대는 컬럼 (예상: profiles.user_id uuid, 나머지 4개 profile_id uuid)
select table_name, column_name, data_type, character_maximum_length from information_schema.columns
where table_schema = 'public'
  and ((table_name = 'profiles' and column_name in ('id','user_id','device_id'))
    or (table_name in ('saved_items','watch_reports','seen_titles','archived_items') and column_name = 'profile_id'))
order by table_name, column_name;

-- 0-4. user_id 없는 옛 프로필 (웹 2026-04-15~16, 익명 auth 이전) — 적용 후 아무도 연결 못 함.
--      마이그레이션이 이 행들의 device_id 앞에 'legacy:' 를 붙인다 (그 브라우저가 새 프로필을 만들 수 있게)
select
  (select count(*) from profiles where user_id is null) as legacy_profiles,
  (select count(*) from saved_items    s join profiles p on p.id = s.profile_id where p.user_id is null) as saved,
  (select count(*) from watch_reports  w join profiles p on p.id = w.profile_id where p.user_id is null) as reports,
  (select count(*) from seen_titles    t join profiles p on p.id = t.profile_id where p.user_id is null) as seen,
  (select count(*) from archived_items a join profiles p on p.id = a.profile_id where p.user_id is null) as archived;

-- 0-5. 인덱스·유니크 (profiles.user_id 인덱스는 없으면 마이그레이션이 만든다.
--      나머지 4개 테이블에 profile_id 로 시작하는 인덱스가 없으면 정책 검사가 풀스캔 — 결과 알려 주세요)
select tablename, indexname, indexdef from pg_indexes
where schemaname = 'public'
  and tablename in ('profiles','saved_items','watch_reports','seen_titles','archived_items')
order by tablename, indexname;

-- 0-6. (참고) 같은 프로젝트에서 RLS 가 꺼진 public 테이블 — 이번 범위 밖, 있으면 따로 판단
select relname from pg_class
where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity;
```

멈춤 조건:
- 0-3 에서 `profiles.user_id` 가 없다 → 적용하지 말 것 (앱이 user_id 로 조회 중이라 있어야 정상).
- 0-3 에서 `profiles.device_id` 가 `text` 가 아니다 (uuid 이거나 길이 제한 varchar) → 적용하지 말고 알려 주세요.
  마이그레이션이 옛 행 device_id 앞에 `legacy:` 를 붙이는데, 그러면 실패해 트랜잭션 전체가 취소된다 (반쯤 적용되진 않음).
- 0-4 가 0 이 아니다 → 그 행들은 적용 후 앱에서 다시 붙을 길이 없다(데이터는 남음, service role 로만 접근).
  2026-04-15~16 웹 초기 하루치라 포기가 기본안. 살려야 하면 적용 전에 말해 주세요.

## 1. 적용

1. `supabase/migrations/20261214_user_tables_rls.sql` 전체를 SQL Editor 에 붙여넣고 Run (한 트랜잭션).
2. 0-1 을 다시 실행 → 정책이 정확히 5개: `own profile`, `own saved_items`, `own watch_reports`, `own seen_titles`, `own archived_items`. roles = `{authenticated}`.

## 2. 적용 직후 확인

```sql
-- 2-1. 가짜 사용자로 아무것도 안 보이는지 (ROLLBACK 으로 끝나 아무것도 바뀌지 않음)
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
select (select count(*) from profiles) as profiles, (select count(*) from saved_items) as saved;  -- 예상: 0, 0
rollback;

-- 2-2. 로그인 전 anon 역할도 0
begin;
set local role anon;
select (select count(*) from profiles) as profiles, (select count(*) from saved_items) as saved;  -- 예상: 0, 0
rollback;
```

```sql
-- 2-3. 읽기 경로 (RLS 의 USING 이 행을 걸러도 오류가 안 나므로 직접 확인). 실제 사용자 1명으로 흉내 — ROLLBACK 이라 변화 없음.
--      postgres 로 센 개수와 그 사용자로 센 개수가 같아야 정상.
begin;
create temp table _probe on commit drop as
  select p.id, p.user_id, (select count(*) from saved_items s where s.profile_id = p.id) as saved
  from profiles p where p.user_id is not null
  order by (select count(*) from saved_items s where s.profile_id = p.id) desc limit 1;
grant select on _probe to authenticated;
select set_config('request.jwt.claims', json_build_object('sub', user_id, 'role', 'authenticated')::text, true) from _probe;
set local role authenticated;
select (select saved from _probe) as expected,
       (select count(*) from saved_items) as seen_as_user,      -- = expected
       (select count(*) from profiles) as profiles_as_user;     -- = 1
rollback;
```

앱 확인 (5분 안):
- iOS 운영 앱(1.1.x)에서 작품 하나 저장 → 앱을 백그라운드로 → Table Editor 의 `saved_items` 최신 행에 들어왔는지.
- 웹 `/discover` 에서 저장 → 브라우저 콘솔에 `[sync]` 오류·`42501`(row-level security) 없는지.
- Dashboard → Logs → **Postgres** 에서 `row-level security` 검색 — 적용 시각 이후 0건이어야 정상 (다음 24시간).
  네이티브는 Sentry 가 없고 동기화 오류를 console 에만 남기며, 웹도 일부 쓰기 오류를 Sentry 로 보내지 않는다.
  RLS 거부를 보는 곳은 Postgres 로그뿐이다.

## 3. 이상 신호

- 앱 저장이 서버에 안 쌓이거나, Postgres 로그에 `new row violates row-level security policy` 가 계속 찍힘 → 4번으로 되돌린 뒤 알려 주세요.
- `duplicate key ... profiles_device_id` (23505) 는 RLS 와 별개인 기존 문제다 (익명 세션을 잃은 1.1.x 기기가 같은 device_id 로 새 프로필을 만들려 함 — PR #84 가 접미사 재시도로 고침). 되돌릴 이유 아님.
- 크론 알림(주간 추천 등)은 service role 이라 영향 없어야 정상. 실패하면 RLS 가 아니라 다른 원인.

## 4. 되돌리기

1. `supabase/rls-rollback-20261214.sql` 전체를 SQL Editor 에서 Run.
2. 0-1 재실행 → `full access on ...` 5개로 돌아왔는지 (0-1 캡처와 비교).
   0-1 캡처에 그 5개 말고 다른 정책이 있었다면 되돌리기 SQL 은 그것까지 살리지 않는다 — 필요하면 캡처의 qual/with_check 로 다시 만든다.
   옛 프로필 device_id 의 `legacy:` 접두사는 되돌리지 않는다 (되돌리면 그 브라우저가 다시 연결되는데, 그게 막으려던 탈취 경로).
3. 앱 저장 재확인.

되돌리면 보안 구멍(anon key 로 남의 데이터 읽기·수정)이 다시 열린다 — 원인 고친 뒤 1번부터 다시.

---

## 근거: 이 테이블들에 접근하는 경로 (2026-12-14 코드 기준)

| 경로 | 클라이언트 | 하는 일 | 새 정책에서 |
|---|---|---|---|
| 네이티브 `apps/native/lib/sync.ts` (1.0.x~1.1.1 바이너리·OTA 와 같은 쿼리 모양, 최초 `adc462b` 부터 익명 auth) | anon key + `signInAnonymously` → authenticated | profiles 조회(user_id)·생성(user_id=uid)·account_prefs 갱신, saved_items·watch_reports upsert/select/delete | 통과 — 모두 본인 uid·본인 profile_id |
| 네이티브 `getOrCreateProfile` device_id 연결 단계 | 위와 같음 | `device_id` 로 user_id NULL 프로필 찾아 user_id 붙이기 | **막힘** — 행이 안 보여 null → 새 프로필 생성으로 넘어감. 네이티브는 처음부터 user_id 를 넣어 와서 해당 행 없음 |
| 웹 `apps/web/src/lib/sync.ts` (`/discover` 의 `useSync`, 로그인 없는 웹 사용자) | anon key + `signInAnonymously` → authenticated | 위 + seen_titles insert/select/delete, archived_items upsert/select/delete, onboarding_picks | 통과. device_id 연결 단계만 막힘 (0-4 의 행이 대상) |
| 웹 서버 라우트 `api/notifications/subscribe` | service role (`supabaseAdmin`), JWT 는 `auth.getUser` 로 검증 | profiles 조회·account_prefs 갱신 | 영향 없음 (RLS 우회) |
| 크론 `api/cron/notifications/*` (weekly-rec, new-release, ott-expiry, monthly-report, refresh-persons), `api/cron/tmdb-providers-snapshot`, `lib/notifications/send.ts` | service role | profiles·saved_items·watch_reports 읽기 | 영향 없음 |
| GitHub Actions `notif-*.yml` 등 | 위 크론 라우트를 CRON_SECRET 으로 호출만 | — | 영향 없음 |
| `scripts/*` | 이 5개 테이블 접근 없음 | — | — |
| Edge Function | main 에는 없음. PR #84 의 `delete-account` 는 service role | 본인 profile 기준 전 테이블 삭제 + auth 사용자 삭제 | 영향 없음 |
| 로컬 미러 서빙 (집 DB) | 미러 테이블만 | — | 무관 |

옛 버전 device_id 전용 행: user_id 없이 프로필을 만든 코드는 웹 `0ffeb66`(2026-04-15) ~ `508f937`(2026-04-16) 사이뿐.
그 뒤로는 uid 가 없으면 프로필을 만들지 않는다. 개수는 0-4.
