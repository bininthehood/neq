-- 감독 이름 한글 표기 저장소 (2026-12-21 제임스 결정)
--
-- 표시 순서: TMDB ko 번역 → 한글 별칭 → 한글 음역 → 그래도 없으면 이름 숨김.
-- 이 표는 person 별 최종 한글 이름을 1회 일괄 생성해 둔다 (scripts/tmdb-backfill-person-names.ts).
-- 서비스는 읽기만 한다 — 요청 시 음역 생성 금지.
--   source: 'ko' (TMDB ko 번역) | 'alias' (also_known_as 한글) | 'translit' (LLM 음역)
--   source_name: 음역 원문(로마자). translit 일 때만.
--
-- 트리거: tmdb_metadata.director 가 한글이 아니고 이 표에 그 감독이 있으면 한글 이름으로 바꿔 넣는다.
--   180일 갱신 크롤(localizeCredits → en 이름)이 음역을 되돌리지 않게 하는 장치.
--
-- ⚠️ 적용: 제임스 승인 후. 미러 두 곳 모두.
--   로컬:  docker exec -i supabase_db_neko psql -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261221_tmdb_person_names.sql
--          docker exec -i supabase_db_neko psql -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/local-mirror-reader.sql
--          docker exec supabase_db_neko psql -U postgres -c "NOTIFY pgrst, 'reload schema'"
--          (reader.sql 을 빼먹으면 서빙 PostgREST(mirror_reader)가 권한 오류 → 웹은 경고 로그 후 감독 이름 숨김)
--   호스팅: Supabase SQL Editor 에 이 파일 실행.
-- 멱등.

CREATE TABLE IF NOT EXISTS public.tmdb_person_names (
  person_id   integer PRIMARY KEY,
  name_ko     text NOT NULL CHECK (name_ko ~ '[가-힣]'),
  source      text NOT NULL CHECK (source IN ('ko', 'alias', 'translit')),
  source_name text,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- RLS on, 정책 없음 — service_role 만 (로컬 서빙 mirror_reader 정책은 local-mirror-reader.sql).
ALTER TABLE public.tmdb_person_names ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.tmdb_metadata_director_ko()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  ko text;
BEGIN
  IF NEW.director_tmdb_id IS NOT NULL AND (NEW.director IS NULL OR NEW.director !~ '[가-힣]') THEN
    SELECT name_ko INTO ko FROM public.tmdb_person_names WHERE person_id = NEW.director_tmdb_id;
    IF ko IS NOT NULL THEN
      NEW.director := ko;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tmdb_metadata_director_ko ON public.tmdb_metadata;
CREATE TRIGGER tmdb_metadata_director_ko
  BEFORE INSERT OR UPDATE OF director, director_tmdb_id ON public.tmdb_metadata
  FOR EACH ROW EXECUTE FUNCTION public.tmdb_metadata_director_ko();

-- 기존 행 반영은 표를 채운 뒤 스크립트 --apply 가 감독별로 UPDATE 한다. SQL 로 한 번에 하려면:
--   UPDATE tmdb_metadata m SET director = p.name_ko
--   FROM tmdb_person_names p
--   WHERE m.director_tmdb_id = p.person_id AND m.director !~ '[가-힣]';
