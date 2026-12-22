-- 2026-12-22 항목 258 — 취향 풀 서버 사본 (제임스 결정: 기기 안 + 서버에도 저장).
-- 앱(apps/native lib/sync.ts)이 익명 로그인 profiles 행에 취향 풀 키 묶음을 그대로 올리고,
-- 재설치 때 기기 풀보다 새것이면 내려받는다. '모든 데이터 초기화'는 NULL 로 지운다.
-- 접근은 profiles 기존 RLS(본인 행만) 그대로.
--
-- 값 모양: { "neq_taste_pool": { s:number[6], n:number[6], updatedAt:number }, "neq_taste_evidence": [...], ... }
-- 적용: 병합 시 승인 받아 main 프로젝트에 (미러 프로젝트 아님).

ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS taste_pool JSONB;

COMMENT ON COLUMN profiles.taste_pool IS '기기 안 취향 풀 서버 사본 (항목 258). 앱이 동기화, 초기화 시 NULL.';
