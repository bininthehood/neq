-- 영어 대기 명단 (neq.me/en, 2026-12-11 글로벌 수요 검증)
-- 이메일은 출시 알림 전용. PostHog 로 보내지 않고 여기에만 둔다.
-- 익명(anon) 은 insert 만 가능, 읽기·수정·삭제 불가. 조회는 대시보드/service_role 로만.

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

-- 테이블 권한부터 좁힌다: anon 은 insert 만, authenticated 는 아무것도.
revoke all on public.waitlist_signups from anon, authenticated;
grant insert (email, country, services, ct) on public.waitlist_signups to anon;

drop policy if exists "anon insert only" on public.waitlist_signups;
create policy "anon insert only" on public.waitlist_signups
  for insert to anon
  with check (true);
-- select/update/delete 정책 없음 = RLS 로 전부 거부.
