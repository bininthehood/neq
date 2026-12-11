-- 영어 대기 명단 (neq.me/en, 2026-12-11 글로벌 수요 검증)
-- 이메일은 출시 알림 전용. PostHog 로 보내지 않고 여기에만 둔다.
--
-- 접근: 클라이언트(anon·authenticated)는 읽기·쓰기 모두 불가. 쓰기는 /api/waitlist 서버 라우트가
-- service_role 로만 한다 — 검증·허니팟·rate limit 을 거치지 않는 직접 insert 를 막기 위해서다.
-- (anon 키는 공개값이라 anon insert 를 열면 PostgREST 로 바로 수백만 행을 넣어
--  2026-08-17 처럼 Free 500MB 를 넘겨 프로젝트 전체가 402 로 막힐 수 있다.)
-- 조회는 대시보드 SQL 또는 service_role 로만.

create table if not exists public.waitlist_signups (
  id         uuid primary key default gen_random_uuid(),
  email      text not null check (email = lower(email) and char_length(email) between 3 and 254),
  country    text not null check (country ~ '^([A-Z]{2}|OTHER)$'),
  services   text[] not null default '{}'
             check (services <@ array['netflix','viki','prime','disney','other']::text[]),
  ct         text not null default 'direct' check (char_length(ct) <= 40),
  created_at timestamptz not null default now(),
  constraint waitlist_signups_email_key unique (email)
);

alter table public.waitlist_signups enable row level security;
-- 정책 없음 = RLS 로 anon·authenticated 의 select/insert/update/delete 전부 거부. 권한도 회수.
revoke all on public.waitlist_signups from anon, authenticated;

-- 최후 방어선: 행 수 상한. rate limit(IP 기준·Redis 장애 시 인스턴스별)이 뚫려도 용량을 지킨다.
-- 5만 행 ≈ 15MB. 4주 검증 판정선(100명)의 500배라 정상 유입으로는 닿지 않는다.
create or replace function public.waitlist_signups_cap() returns trigger
language plpgsql as $$
begin
  if (select count(*) from public.waitlist_signups) >= 50000 then
    raise exception 'waitlist_signups cap reached' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists waitlist_signups_cap on public.waitlist_signups;
create trigger waitlist_signups_cap before insert on public.waitlist_signups
  for each row execute function public.waitlist_signups_cap();
