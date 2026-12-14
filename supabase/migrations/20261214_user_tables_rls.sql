-- 유저 테이블 RLS 강화 — 본인 행만 읽고 쓰기 (2026-12-14, 제임스 승인)
--
-- 이전: supabase/policies.sql — 5개 테이블 모두 anon·authenticated 에 USING(true) WITH CHECK(true).
--       anon key 만 있으면 남의 프로필·저장 목록·시청 기록을 읽고 고칠 수 있었다.
-- 이후: profiles 는 user_id = auth.uid(), 나머지 4개는 profile_id 가 본인 프로필일 때만.
--       익명 로그인(signInAnonymously) 사용자도 authenticated 역할 + auth.uid() 가 있어 그대로 동작.
--       anon 역할(로그인 전)은 정책이 없어 전부 거부. service_role(크론·서버 라우트·Edge Function)은 RLS 우회라 영향 없음.
--
-- 의도적으로 막는 것: user_id 가 NULL 인 옛 프로필(웹 2026-04-15~16, 익명 auth 이전)을 device_id 로 찾아
--   user_id 를 붙이는 '연결' 경로. 열어 두면 device_id 를 아는(또는 추측한) 누구나 그 프로필을 가져갈 수 있다.
--   그 브라우저가 돌아오면 옛 행이 안 보여 같은 device_id 로 새 프로필을 만들려 하므로, device_id 가 UNIQUE 면
--   매번 23505 로 동기화가 영영 막힌다 → 옛 행의 device_id 에 'legacy:' 를 붙여 자리를 비운다 (데이터는 그대로).
--   적용 전 개수 확인: supabase/rls-apply-checklist.md 0-4.
--
-- 적용: supabase/rls-apply-checklist.md 순서대로. 되돌리기: supabase/rls-rollback-20261214.sql

BEGIN;

-- 1. 5개 테이블에 걸린 기존 정책을 이름과 무관하게 전부 제거.
--    policies.sql 의 "full access ..." 뿐 아니라 002_anonymous_auth.sql 의 "users can claim unclaimed profile"
--    (user_id IS NULL 행을 아무나 UPDATE) 같은 잔존 정책도 함께 지운다 — 정책은 OR 로 합쳐지므로 하나만 남아도 구멍.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT tablename, policyname FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('profiles', 'saved_items', 'watch_reports', 'seen_titles', 'archived_items')
  LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', r.policyname, r.tablename);
  END LOOP;
END $$;

ALTER TABLE public.profiles       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_items    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.watch_reports  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seen_titles    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.archived_items ENABLE ROW LEVEL SECURITY;

-- 2. 옛 device_id 전용 프로필의 device_id 자리 비우기 (위 '의도적으로 막는 것' 참고). 재실행해도 한 번만 붙는다.
UPDATE public.profiles
SET device_id = 'legacy:' || device_id
WHERE user_id IS NULL AND device_id IS NOT NULL AND device_id NOT LIKE 'legacy:%';

-- 3. 정책. (select auth.uid()) = 문장당 1회 평가 (Supabase 권장 형태).
CREATE POLICY "own profile" ON public.profiles
  FOR ALL TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (user_id = (select auth.uid()));

CREATE POLICY "own saved_items" ON public.saved_items
  FOR ALL TO authenticated
  USING (profile_id IN (SELECT id FROM public.profiles WHERE user_id = (select auth.uid())))
  WITH CHECK (profile_id IN (SELECT id FROM public.profiles WHERE user_id = (select auth.uid())));

CREATE POLICY "own watch_reports" ON public.watch_reports
  FOR ALL TO authenticated
  USING (profile_id IN (SELECT id FROM public.profiles WHERE user_id = (select auth.uid())))
  WITH CHECK (profile_id IN (SELECT id FROM public.profiles WHERE user_id = (select auth.uid())));

CREATE POLICY "own seen_titles" ON public.seen_titles
  FOR ALL TO authenticated
  USING (profile_id IN (SELECT id FROM public.profiles WHERE user_id = (select auth.uid())))
  WITH CHECK (profile_id IN (SELECT id FROM public.profiles WHERE user_id = (select auth.uid())));

CREATE POLICY "own archived_items" ON public.archived_items
  FOR ALL TO authenticated
  USING (profile_id IN (SELECT id FROM public.profiles WHERE user_id = (select auth.uid())))
  WITH CHECK (profile_id IN (SELECT id FROM public.profiles WHERE user_id = (select auth.uid())));

-- 4. 정책 서브쿼리용 (002_anonymous_auth.sql 에도 있음 — 없을 때만 생성)
CREATE INDEX IF NOT EXISTS idx_profiles_user_id ON public.profiles(user_id);

COMMIT;
