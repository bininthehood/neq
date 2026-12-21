-- 같이 고르기 (웹 프로토타입, 2026-12-21)
-- 링크 하나로 두 사람이 같은 카드 묶음(방 만들 때 고정한 트렌딩 20편)을 넘기고, 둘 다 좋다고 한 것만 보여 준다.
-- 계정 없음: member_id = 방마다 브라우저가 새로 만드는 익명 UUID (기기 id neq_device_id 와 분리 — 프로필 연결 값이 로그·DB 에 남지 않게).
--
-- 접근: waitlist_signups 와 같은 방식. 클라이언트(anon·authenticated)는 읽기·쓰기 모두 불가.
-- /api/cochoose 서버 라우트가 service_role 로만 다룬다 (rate limit·입력 검증을 우회하는 직접 insert 차단,
-- 상대의 member_id 를 응답에 싣지 않음). 행 수 상한 트리거로 Free 500MB 를 지킨다.

create table if not exists public.cochoose_rooms (
  id         text primary key check (id ~ '^[A-Za-z0-9]{10}$'),
  -- [{key:"movie:123", title, poster, year}] 20편. 방당 약 3KB.
  deck       jsonb not null check (jsonb_typeof(deck) = 'array' and jsonb_array_length(deck) between 1 and 20),
  source     text not null default 'direct' check (char_length(source) <= 40),
  created_at timestamptz not null default now()
);

create table if not exists public.cochoose_members (
  room_id      text not null references public.cochoose_rooms(id) on delete cascade,
  member_id    uuid not null,
  role         text not null check (role in ('host', 'guest')),
  likes        text[] not null default '{}' check (cardinality(likes) <= 20),
  source       text not null default 'direct' check (char_length(source) <= 40),
  completed_at timestamptz,
  created_at   timestamptz not null default now(),
  primary key (room_id, member_id),
  -- 방당 host 1명·guest 1명. 동시에 두 사람이 들어와도 DB 가 한 명만 받는다.
  constraint cochoose_members_room_role_key unique (room_id, role)
);

alter table public.cochoose_rooms enable row level security;
alter table public.cochoose_members enable row level security;
-- 정책 없음 = anon·authenticated 전부 거부. 권한도 회수.
revoke all on public.cochoose_rooms from anon, authenticated;
revoke all on public.cochoose_members from anon, authenticated;

-- 최후 방어선: 방 5천 개 ≈ 15MB(멤버 포함). 프로토타입 검증 규모의 수십 배.
-- 상한에 닿으면 먼저 7일 지난 방을 지운다(멤버는 cascade) — 막힌 채로 남지 않게. 그래도 꽉 차면 거부.
-- ponytail: count(*) 는 잠금 없이 세어 동시 insert 몇 건은 상한을 살짝 넘을 수 있음 — 용량 가드라 허용.
create or replace function public.cochoose_rooms_cap() returns trigger
language plpgsql set search_path = public as $$
begin
  if (select count(*) from public.cochoose_rooms) >= 5000 then
    delete from public.cochoose_rooms where created_at < now() - interval '7 days';
    if (select count(*) from public.cochoose_rooms) >= 5000 then
      raise exception 'cochoose_rooms cap reached' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists cochoose_rooms_cap on public.cochoose_rooms;
create trigger cochoose_rooms_cap before insert on public.cochoose_rooms
  for each row execute function public.cochoose_rooms_cap();
