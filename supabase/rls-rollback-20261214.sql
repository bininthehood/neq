-- 되돌리기 — 20261214_user_tables_rls.sql 적용 전 상태(전면 허용)로 복귀.
--
-- ⚠ 이 파일은 보안 구멍을 다시 여는 SQL 이다. 새 정책 때문에 앱 동기화가 깨졌을 때만, 원인 수정 전 임시로.
--   (예전 supabase/policies.sql 과 같은 정책. 2026-12-14 이전엔 이 파일이 '정본' 이었다.)
-- 실행: Supabase Dashboard → SQL Editor 에 전체 붙여넣고 Run. 절차: supabase/rls-apply-checklist.md 4.

BEGIN;

DROP POLICY IF EXISTS "own profile"        ON profiles;
DROP POLICY IF EXISTS "own saved_items"    ON saved_items;
DROP POLICY IF EXISTS "own watch_reports"  ON watch_reports;
DROP POLICY IF EXISTS "own seen_titles"    ON seen_titles;
DROP POLICY IF EXISTS "own archived_items" ON archived_items;

-- ---------- profiles ----------
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon full access on profiles" ON profiles;
DROP POLICY IF EXISTS "full access on profiles" ON profiles;
CREATE POLICY "full access on profiles" ON profiles
  FOR ALL TO anon, authenticated
  USING (true) WITH CHECK (true);

-- ---------- saved_items ----------
ALTER TABLE saved_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon full access on saved_items" ON saved_items;
DROP POLICY IF EXISTS "full access on saved_items" ON saved_items;
CREATE POLICY "full access on saved_items" ON saved_items
  FOR ALL TO anon, authenticated
  USING (true) WITH CHECK (true);

-- ---------- watch_reports ----------
ALTER TABLE watch_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon full access on watch_reports" ON watch_reports;
DROP POLICY IF EXISTS "full access on watch_reports" ON watch_reports;
CREATE POLICY "full access on watch_reports" ON watch_reports
  FOR ALL TO anon, authenticated
  USING (true) WITH CHECK (true);

-- ---------- seen_titles ----------
ALTER TABLE seen_titles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon full access on seen_titles" ON seen_titles;
DROP POLICY IF EXISTS "full access on seen_titles" ON seen_titles;
CREATE POLICY "full access on seen_titles" ON seen_titles
  FOR ALL TO anon, authenticated
  USING (true) WITH CHECK (true);

-- ---------- archived_items ----------
ALTER TABLE archived_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon full access on archived_items" ON archived_items;
DROP POLICY IF EXISTS "full access on archived_items" ON archived_items;
CREATE POLICY "full access on archived_items" ON archived_items
  FOR ALL TO anon, authenticated
  USING (true) WITH CHECK (true);

COMMIT;
