-- RLS 격리 테스트 — 두 익명 사용자가 서로의 행을 못 보고 못 고치는지.
-- ⚠ 로컬 전용 (빈 DB). 운영·로컬 미러 DB 에서 실행 금지 — profiles 가 이미 있으면 바로 멈춘다.
--
-- 실행 (일회용 컨테이너, supabase/postgres 이미지 = auth.uid()·anon·authenticated 역할 포함):
--   docker run -d --rm --name rls-test -e POSTGRES_PASSWORD=postgres public.ecr.aws/supabase/postgres:17.12.0.000
--   docker cp supabase rls-test:/sb
--   docker exec rls-test psql -U postgres -h localhost -v ON_ERROR_STOP=1 -f /sb/tests/rls_own_rows_test.sql
--   docker rm -f rls-test
-- 성공하면 마지막 줄에 'RLS own-rows test: PASS'.

\set ON_ERROR_STOP 1

DO $$ BEGIN
  IF to_regclass('public.profiles') IS NOT NULL THEN
    RAISE EXCEPTION 'local-only test: public.profiles already exists — refusing to run';
  END IF;
END $$;

-- 운영 스키마 최소 복제 (앱 코드가 쓰는 컬럼·유니크 키만)
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id text UNIQUE,
  user_id uuid UNIQUE,
  onboarding_picks jsonb,
  account_prefs jsonb
);
CREATE TABLE public.saved_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  tmdb_id bigint NOT NULL, title text,
  UNIQUE (profile_id, tmdb_id)
);
CREATE TABLE public.watch_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  tmdb_id bigint NOT NULL, reaction text,
  UNIQUE (profile_id, tmdb_id)
);
CREATE TABLE public.seen_titles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text
);
CREATE TABLE public.archived_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  tmdb_id bigint NOT NULL,
  UNIQUE (profile_id, tmdb_id)
);
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated;

-- 적용 전 상태 재현: 옛 전면 허용 정책 + 002 의 claim 정책 (마이그레이션이 이름과 무관하게 다 지우는지 확인)
CREATE POLICY "full access on profiles" ON public.profiles FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "users can claim unclaimed profile" ON public.profiles FOR UPDATE TO authenticated
  USING (user_id IS NULL) WITH CHECK (user_id = auth.uid());
CREATE POLICY "full access on saved_items" ON public.saved_items FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

-- 옛 device_id 전용 프로필 (user_id NULL, 익명 auth 이전 웹)
INSERT INTO public.profiles (device_id) VALUES ('legacy-device');

\ir ../migrations/20261214_user_tables_rls.sql

-- 빈 이미지의 auth.uid() 는 옛 설정 키(request.jwt.claim.sub)를, GoTrue 이후 버전은 request.jwt.claims 를 읽는다 — 둘 다 세팅.
CREATE FUNCTION pg_temp.act_as(uid text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, false);
  SELECT set_config('request.jwt.claim.sub', uid, false);
$$;

-- 두 익명 사용자가 각자 앱 sync 경로대로 프로필·행을 만든다 (insert ... returning = 앱의 .select('id'))
SET ROLE authenticated;
SELECT pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000001');
INSERT INTO public.profiles (device_id, user_id) VALUES ('dev-a', auth.uid()) RETURNING id \gset a_
INSERT INTO public.saved_items (profile_id, tmdb_id, title) VALUES (:'a_id', 1, 'A1');
INSERT INTO public.watch_reports (profile_id, tmdb_id, reaction) VALUES (:'a_id', 1, 'good');
INSERT INTO public.seen_titles (profile_id, title) VALUES (:'a_id', 'A seen');
INSERT INTO public.archived_items (profile_id, tmdb_id) VALUES (:'a_id', 1);

SELECT pg_temp.act_as('bbbbbbbb-0000-0000-0000-000000000002');
INSERT INTO public.profiles (device_id, user_id) VALUES ('dev-b', auth.uid()) RETURNING id \gset b_
INSERT INTO public.saved_items (profile_id, tmdb_id, title) VALUES (:'b_id', 2, 'B2');
-- 앱 push 와 같은 upsert (onConflict profile_id,tmdb_id) 가 본인 행에서 동작
INSERT INTO public.saved_items (profile_id, tmdb_id, title) VALUES (:'b_id', 2, 'B2-updated')
  ON CONFLICT (profile_id, tmdb_id) DO UPDATE SET title = EXCLUDED.title;

-- B 시점 검사
SELECT set_config('t.a_id', :'a_id', false);
DO $$
DECLARE a uuid := current_setting('t.a_id')::uuid; n int;
BEGIN
  SELECT count(*) INTO n FROM public.profiles;            IF n <> 1 THEN RAISE EXCEPTION 'B sees % profiles', n; END IF;
  SELECT count(*) INTO n FROM public.profiles WHERE device_id = 'dev-a' OR device_id LIKE '%legacy-device';
                                                           IF n <> 0 THEN RAISE EXCEPTION 'B sees A/legacy profile by device_id'; END IF;
  SELECT count(*) INTO n FROM public.saved_items;         IF n <> 1 THEN RAISE EXCEPTION 'B sees % saved_items', n; END IF;
  IF (SELECT title FROM public.saved_items) <> 'B2-updated' THEN RAISE EXCEPTION 'B upsert failed'; END IF;
  SELECT count(*) INTO n FROM public.watch_reports;       IF n <> 0 THEN RAISE EXCEPTION 'B sees A watch_reports'; END IF;
  SELECT count(*) INTO n FROM public.seen_titles;         IF n <> 0 THEN RAISE EXCEPTION 'B sees A seen_titles'; END IF;
  SELECT count(*) INTO n FROM public.archived_items;      IF n <> 0 THEN RAISE EXCEPTION 'B sees A archived_items'; END IF;

  UPDATE public.saved_items SET title = 'hacked' WHERE profile_id = a;  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'B updated A saved_items'; END IF;
  DELETE FROM public.watch_reports WHERE profile_id = a;                GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'B deleted A watch_reports'; END IF;
  UPDATE public.profiles SET user_id = auth.uid() WHERE device_id LIKE '%legacy-device'; GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'B claimed legacy profile'; END IF;
  UPDATE public.profiles SET account_prefs = '{}' WHERE id = a;        GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'B updated A profile'; END IF;
  DELETE FROM public.profiles WHERE id = a;                             GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'B deleted A profile'; END IF;
  DELETE FROM public.seen_titles WHERE profile_id = a;                  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'B deleted A seen_titles'; END IF;
  DELETE FROM public.archived_items WHERE profile_id = a;               GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'B deleted A archived_items'; END IF;

  BEGIN
    INSERT INTO public.saved_items (profile_id, tmdb_id) VALUES (a, 99);
    RAISE EXCEPTION 'B inserted into A profile';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.seen_titles (profile_id, title) VALUES (a, 'x');
    RAISE EXCEPTION 'B inserted A seen_titles';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.archived_items (profile_id, tmdb_id) VALUES (a, 99) ON CONFLICT (profile_id, tmdb_id) DO NOTHING;
    RAISE EXCEPTION 'B upserted A archived_items';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.profiles (device_id, user_id) VALUES ('dev-x', 'aaaaaaaa-0000-0000-0000-000000000001');
    RAISE EXCEPTION 'B created profile for A';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE public.profiles SET user_id = 'aaaaaaaa-0000-0000-0000-000000000001';
    RAISE EXCEPTION 'B handed own profile to A';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE public.saved_items SET profile_id = a;
    RAISE EXCEPTION 'B moved own row into A profile';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;

-- 같은 device_id 로 새 익명 사용자가 프로필을 만들면 유니크 충돌 (RLS 와 무관하게 DB 가 막음 — #84 의 23505 재시도 경로)
SELECT pg_temp.act_as('cccccccc-0000-0000-0000-000000000003');
DO $$ BEGIN
  INSERT INTO public.profiles (device_id, user_id) VALUES ('dev-a', auth.uid());
  RAISE EXCEPTION 'expected unique violation';
EXCEPTION WHEN unique_violation THEN NULL; END $$;

-- 옛 브라우저가 돌아와 새 익명 사용자로 같은 device_id 프로필을 만든다 — 마이그레이션이 자리를 비워 둬서 성공해야 함
SELECT pg_temp.act_as('dddddddd-0000-0000-0000-000000000004');
INSERT INTO public.profiles (device_id, user_id) VALUES ('legacy-device', auth.uid());

-- A 시점: 본인 데이터는 그대로, 초기화(delete) 동작
SELECT pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000001');
DO $$ DECLARE n int; BEGIN
  IF (SELECT title FROM public.saved_items) <> 'A1' THEN RAISE EXCEPTION 'A row changed'; END IF;
  SELECT count(*) INTO n FROM public.watch_reports; IF n <> 1 THEN RAISE EXCEPTION 'A lost watch_report'; END IF;
  DELETE FROM public.saved_items; GET DIAGNOSTICS n = ROW_COUNT; IF n <> 1 THEN RAISE EXCEPTION 'A wipe failed'; END IF;
  UPDATE public.profiles SET account_prefs = NULL, onboarding_picks = NULL; GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'A prefs reset failed'; END IF;
END $$;

-- 로그인 전 anon 역할: 아무것도 못 봄·못 씀
RESET ROLE;
SET ROLE anon;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', false), set_config('request.jwt.claim.sub', '', false);
DO $$ DECLARE n int; BEGIN
  SELECT count(*) INTO n FROM public.profiles;    IF n <> 0 THEN RAISE EXCEPTION 'anon sees profiles'; END IF;
  SELECT count(*) INTO n FROM public.saved_items; IF n <> 0 THEN RAISE EXCEPTION 'anon sees saved_items'; END IF;
  BEGIN
    INSERT INTO public.profiles (device_id) VALUES ('anon-dev');
    RAISE EXCEPTION 'anon inserted profile';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;

-- 정책이 새 5개만 남았는지
DO $$ DECLARE n int; BEGIN
  SELECT count(*) INTO n FROM pg_policies WHERE schemaname = 'public'
    AND tablename IN ('profiles', 'saved_items', 'watch_reports', 'seen_titles', 'archived_items');
  IF n <> 5 THEN RAISE EXCEPTION 'expected 5 policies, got %', n; END IF;
END $$;

SELECT 'RLS own-rows test: PASS' AS result;
