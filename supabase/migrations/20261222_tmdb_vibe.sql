-- 작품 '결' 저장값 (2026-12-22 제임스 결정, 항목 258 취향 풀)
--
-- 고정 6축을 작품마다 1회 태깅해 둔다 (scripts/tmdb-vibe-import.ts — Claude 세션 직접 태깅 결과 반영, 유료 API 0).
-- 서비스는 읽기만 한다 (/api/tmdb/vibe). 요청 시 태깅 금지.
--   v: 축 값 -2..+2, c: 확신도 1..3 — 순서 [속도, 온도, 무게, 중심, 결말, 현실감]
--      속도 느긋↔몰아침 · 온도 따뜻↔서늘 · 무게 가벼움↔묵직 · 중심 이야기↔분위기 · 결말 닫힘↔여운 · 현실감 일상↔장르적 과장
--   why: 근거 한 줄 (제안 이유 문구 재료)
--   축 정의·지시문 원본: docs/vibe-tagging.md
--
-- ⚠️ 적용: 미러 두 곳 (로컬 먼저, 호스팅은 460MB 상한 안일 때만).
--   로컬:  docker exec -i supabase_db_neko psql -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261222_tmdb_vibe.sql
--          docker exec -i supabase_db_neko psql -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/local-mirror-reader.sql
--          docker exec supabase_db_neko psql -U postgres -c "NOTIFY pgrst, 'reload schema'"
--   호스팅: Supabase SQL Editor 에 이 파일 실행.
-- 멱등.

CREATE TABLE IF NOT EXISTS public.tmdb_vibe (
  tmdb_id    integer NOT NULL,
  media_type text NOT NULL CHECK (media_type IN ('movie', 'tv')),
  v          smallint[] NOT NULL CHECK (array_length(v, 1) = 6 AND -2 <= ALL (v) AND 2 >= ALL (v)),
  c          smallint[] NOT NULL CHECK (array_length(c, 1) = 6 AND 1 <= ALL (c) AND 3 >= ALL (c)),
  why        text,
  tagger     text NOT NULL,
  tagged_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tmdb_id, media_type)
);

-- RLS on, 정책 없음 — service_role 만 (로컬 서빙 mirror_reader 정책은 local-mirror-reader.sql).
ALTER TABLE public.tmdb_vibe ENABLE ROW LEVEL SECURITY;
