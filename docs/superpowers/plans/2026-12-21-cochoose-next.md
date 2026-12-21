# 같이 고르기 다음 단계 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 1/8 점검 기준을 숫자로 판정할 수 있게 계측을 메우고(Part A, 12/24 배포), 통과 시 OTT 맞춤 덱(Part B)을 붙인다.

**Architecture:** Part A 는 웹 클라이언트 이벤트 2곳 손질 + 판정 쿼리 문서. 판정 로직은 `lib/cochoose.ts` 순수 함수로 빼서 단위 테스트. Part B 는 방 만들기 API 가 미러(`supabaseMirror()`)에서 OTT 구독작을 인기순으로 뽑아 덱을 만들고, 모자라면 트렌딩으로 채운다.

**Tech Stack:** Next.js 15 App Router, Supabase(service_role / mirror), PostHog(`track()`), vitest.

**Spec:** `docs/superpowers/specs/2026-12-21-cochoose-next-design.md`

## Global Constraints

- Part A 는 2026-12-24 까지 운영 반영(제임스 승인). 12/25 09:30 Threads 글·1/8 10:00 점검 일정 불변.
- **Part B 는 1/8 점검 통과 + 제임스 승인 전에는 착수하지 않는다.**
- 앱(apps/native) 변경 없음. 알림·계정·추천 고도화 없음.
- 마이그레이션은 운영 적용 전 제임스 승인. 테이블은 RLS on·정책 없음·anon/authenticated 권한 회수 유지.
- `tmdb_metadata` 조회는 `media_type` 필수, OTT 는 `category:"subscription"` 만.
- 모든 판정 쿼리는 n 동봉, `is_internal` 이벤트 제외.
- 커밋 메시지 한글.

## Review Focus

1. 만든 사람이 자기 방 링크를 다른 브라우저(카톡 인앱)에서 열기 → 그 브라우저엔 progress 가 없어 비멤버로 보임 → `cochoose_opened` 가 1회 섞인다. 허용(분모 소폭 과대 = 보수적 판정)하되 쿼리 문서에 적는다. (Task 2 문서)
2. 같은 초대받은 사람이 새로고침·재방문 → `cochoose_opened` 중복 없어야 함. (Task 1 테스트 `이미 열었으면 다시 안 쏨`)
3. 방이 꽉 찬 상태에서 세 번째 사람이 열람 → `cochoose_opened` 안 쏨(분모 오염 방지). (Task 1 테스트 `만석이면 안 쏨`)
4. OTT 를 골랐는데 미러 장애·결과 0편 → 방 만들기가 503 이 되면 안 되고 트렌딩 덱으로 만들어져야 함. (Task 4 테스트 `미러 실패 시 트렌딩`)
5. 클라이언트가 OTT 이름을 조작(`"Netflix'); drop"`, 100개 배열) → 허용 목록 밖은 버리고 최대 7개. (Task 3 테스트 `validateOtts`)

---

## Part A — 12/24 배포

### Task 1: `cochoose_opened` + 재초대 출처 구분

**Files:**
- Modify: `apps/web/src/lib/cochoose.ts`
- Modify: `apps/web/src/app/together/[id]/CochooseRoom.tsx` (Progress 타입 16-22, 첫 진입 effect 111-128, `onShare` 188-195, 겹친 화면 '다른 사람과 또 고르기' Link 231)
- Test: `apps/web/src/lib/__tests__/cochoose.test.ts`

**Interfaces:**
- Produces: `shouldTrackOpened(state: CochooseState, alreadyOpened: boolean): boolean` (lib/cochoose.ts). Progress 에 `opened?: boolean`.
- 이벤트: `cochoose_opened { room_id, role:"guest", source }`, `cochoose_reinvited { room_id, role, source, from: "waiting" | "match" }`.

- [ ] **Step 1: 실패하는 테스트 작성** (`cochoose.test.ts` 에 추가, 기존 `deck`·`host` 픽스처 재사용)

```ts
describe("shouldTrackOpened", () => {
  const base = { deck, me: null, full: false, partnerJoined: true, matches: null };
  it("비멤버·빈자리 첫 열람이면 쏨", () => expect(shouldTrackOpened(base, false)).toBe(true));
  it("이미 열었으면 다시 안 쏨", () => expect(shouldTrackOpened(base, true)).toBe(false));
  it("만석이면 안 쏨", () => expect(shouldTrackOpened({ ...base, full: true }, false)).toBe(false));
  it("이미 멤버(만든 사람 포함)면 안 쏨", () =>
    expect(shouldTrackOpened({ ...base, me: { role: "host", done: false } }, false)).toBe(false));
});
```

- [ ] **Step 2: 실패 확인** — Run: `cd apps/web && npx vitest run src/lib/__tests__/cochoose.test.ts` / Expected: FAIL `shouldTrackOpened is not a function`(또는 import 오류)

- [ ] **Step 3: 구현**
  - `lib/cochoose.ts` 에 `shouldTrackOpened` — `!alreadyOpened && !state.me && !state.full`.
  - `CochooseRoom.tsx` 첫 진입 effect 의 `call().then` 성공 분기에서 `shouldTrackOpened(s, !!p.opened)` 이면 `track("cochoose_opened", { room_id: id, role: "guest", source: p.source })` 후 `save({ ...p, opened: true })`.
  - `onShare(reinvite)` 의 track 을 `props({ from: "waiting" })` 로.
  - 겹친 화면 `<Link href="/together">다른 사람과 또 고르기` 에 `onClick={() => track("cochoose_reinvited", props({ from: "match" }))}`.

- [ ] **Step 4: 통과 확인** — Run: `cd apps/web && npx vitest run src/lib/__tests__/cochoose.test.ts && npx tsc --noEmit -p .` / Expected: PASS, tsc 오류 0

- [ ] **Step 5: 수동 확인** — `npm run dev` 후 브라우저 A 에서 방 생성, 시크릿 창 B 로 초대 링크 열기 → PostHog Live events(또는 `window.posthog` 디버그)에서 `cochoose_opened` 1건, B 새로고침 시 추가 0건, A 에서는 0건.

- [ ] **Step 6: 커밋**

```bash
git add apps/web/src/lib/cochoose.ts apps/web/src/lib/__tests__/cochoose.test.ts "apps/web/src/app/together/[id]/CochooseRoom.tsx"
git commit -m "feat(web): 같이 고르기 초대 링크 열람 계측 + 재초대 출처 구분"
```

### Task 2: 1/8 판정 쿼리 문서

**Files:**
- Create: `docs/cochoose-checkpoint.md`

**Interfaces:**
- Consumes: Task 1 이벤트 이름·속성. DB `cochoose_rooms(id, source, created_at)`, `cochoose_members(room_id, role, completed_at)`.

- [ ] **Step 1: 문서 작성** — 기간 `2026-12-25 00:00 KST` ~ `2027-01-08 00:00 KST`. 쿼리 3개, 각 결과에 분자·분모(n) 출력:
  1. 기준 1 (HogQL): 분모 = `cochoose_opened` distinct `room_id`, 분자 = 그 방들 중 `cochoose_swiped` (role='guest', swiped_count ≥ 10) distinct `room_id`. `properties.is_internal != true`.
  2. 기준 2 (SQL, 메인 프로젝트): `cochoose_rooms.source = 'threads'` 이고 멤버 2명 모두 `completed_at is not null` 인 방 수. 기간 조건은 `created_at`.
  3. 기준 3 (HogQL): 분모 = `cochoose_match_shown` distinct (`room_id`,`role`), 분자 = 그중 `cochoose_app_cta_clicked` 또는 `cochoose_reinvited`(from 무관) 를 낸 (`room_id`,`role`).
  - 판정 표: 기준 1 ≥ 40% · 2 ≥ 10쌍 · 3 ≥ 20% 이면 계속(Part B 착수 제안), 1 < 20% 또는 2 < 10 이면 접기. 그 사이는 제임스 판단.
  - Review Focus 1 (만든 사람의 다른 브라우저 열람이 분모에 섞임) 을 한 줄로 명시.

- [ ] **Step 2: 쿼리 실행 확인** — PostHog SQL 에디터에서 기간을 `2026-12-21 ~ 오늘` 로 바꿔 3개 모두 오류 없이 행 1개 반환(0 이어도 됨). SQL 은 Supabase SQL editor 에서 동일.

- [ ] **Step 3: 커밋**

```bash
git add docs/cochoose-checkpoint.md
git commit -m "docs: 같이 고르기 1/8 판정 쿼리"
```

### Task 2.5: 배포 (제임스 승인)

- [ ] PR 생성 → 제임스 승인 → 병합 → Vercel 운영 반영 확인(`neq.me/together/<테스트방>` 시크릿 창 열람 시 PostHog 에 `cochoose_opened` 1건) → 테스트 방 삭제. **12/24 까지.**

---

## Part B — 1/8 통과 + 제임스 승인 후

### Task 3: 방에 OTT 저장 + 입력 검증

**Files:**
- Create: `supabase/migrations/20270108_cochoose_otts.sql`
- Modify: `apps/web/src/lib/cochoose.ts`
- Test: `apps/web/src/lib/__tests__/cochoose.test.ts`

**Interfaces:**
- Consumes: `OTT_OPTIONS` (`@neq/core`, `packages/core/src/discover.ts`).
- Produces: `validateOtts(raw: unknown): string[]` (OTT_OPTIONS 순서로 정렬, 중복 제거, 허용 밖 제거, 배열 아니면 `[]`). DB `cochoose_rooms.otts text[] not null default '{}'`, check `cardinality(otts) <= 7`.

- [ ] **Step 1: 실패하는 테스트**

```ts
it("validateOtts: 허용 목록만·중복 제거·OTT_OPTIONS 순서", () => {
  expect(validateOtts(["TVING", "Netflix", "Netflix"])).toEqual(["Netflix", "TVING"]);
  expect(validateOtts(["Netflix'); drop", "HBO"])).toEqual([]);
  expect(validateOtts("Netflix")).toEqual([]);
  expect(validateOtts(Array(100).fill("wavve"))).toEqual(["wavve"]);
});
```

- [ ] **Step 2: 실패 확인** — Run: `cd apps/web && npx vitest run src/lib/__tests__/cochoose.test.ts` / Expected: FAIL

- [ ] **Step 3: 구현** — `validateOtts` = `OTT_OPTIONS.filter(o => Array.isArray(raw) && raw.includes(o))`. 마이그레이션: `alter table public.cochoose_rooms add column if not exists otts text[] not null default '{}' check (cardinality(otts) <= 7);`

- [ ] **Step 4: 통과 확인** — 같은 명령 PASS. 마이그레이션은 로컬 일회용 Postgres 에 `20261221_cochoose.sql` → 이 파일 순서로 적용해 오류 0.

- [ ] **Step 5: 커밋** — `git commit -m "feat(web): 같이 고르기 방에 OTT 선택 저장"`

### Task 4: OTT 맞춤 덱 고르기

**Files:**
- Modify: `apps/web/src/lib/cochoose.ts` (순수 합치기)
- Modify: `apps/web/src/app/api/cochoose/route.ts` (미러 조회 IO)
- Test: `apps/web/src/lib/__tests__/cochoose.test.ts`, `apps/web/src/app/api/cochoose/__tests__/route.test.ts`

**Interfaces:**
- Consumes: `validateOtts` (Task 3), `supabaseMirror()` (`lib/supabase-admin.ts`), 기존 `trendingDeck()`.
- Produces: `mergeDeck(primary: DeckItem[], fallback: DeckItem[], size = DECK_SIZE): DeckItem[]` — primary 순서 유지, key 중복 제거, 모자라면 fallback 으로 채움. route 내부 `ottDeck(otts: string[]): Promise<DeckItem[]>` — OTT 별 `tmdb_metadata` 조회(`media_type` movie·tv 각각, `.contains("providers", JSON.stringify([{ name, category: "subscription" }]))`, `poster_path not null`, 각 limit 100) → `tmdb_catalog.popularity` 내림차순(`api/tmdb/genre-top/route.ts` 의 청크 조회 패턴 재사용) → 상위 20. 실패 시 throw.

- [ ] **Step 1: 실패하는 테스트**
  - lib: `mergeDeck` — primary 15편 + fallback 10편(2편 겹침) → 20편, 앞 15편이 primary 순서, key 유일.
  - route: `미러 실패 시 트렌딩` — `supabaseMirror` mock 이 error 반환, body `otts:["Netflix"]` → 200 + 저장된 deck 이 트렌딩 mock 과 같음, `otts` 컬럼엔 `["Netflix"]`.
  - route: `otts 없으면 미러 조회 안 함` — `supabaseMirror` 호출 0회.

- [ ] **Step 2: 실패 확인** — Run: `cd apps/web && npx vitest run src/lib/__tests__/cochoose.test.ts src/app/api/cochoose/__tests__/route.test.ts` / Expected: FAIL

- [ ] **Step 3: 구현** — POST body 에 `otts`. `const otts = validateOtts(body.otts)`. otts 가 있으면 `mergeDeck(await ottDeck(otts).catch(() => []), await trendingDeck())`, 없으면 기존 그대로. insert 에 `otts`. 둘 다 0편이면 기존처럼 503. `cochoose_created` 는 클라이언트라 여기선 변경 없음.

- [ ] **Step 4: 통과 확인** — 같은 명령 PASS, `npx tsc --noEmit -p .` 0.

- [ ] **Step 5: 커밋** — `git commit -m "feat(web): 같이 고르기 OTT 맞춤 덱"`

### Task 5: 시작 화면 OTT 칩 + 초대 문구

**Files:**
- Modify: `apps/web/src/app/together/page.tsx`
- Modify: `apps/web/src/lib/cochoose.ts` (`CochooseState.otts: string[]`, `toState(deck, members, memberId, otts: string[] = [])`)
- Modify: `apps/web/src/app/api/cochoose/[id]/route.ts` (`load` 가 `deck, otts` select, `toState` 에 전달)
- Modify: `apps/web/src/app/together/[id]/CochooseRoom.tsx` (초대 화면 Sub 문구)
- Test: `apps/web/src/lib/__tests__/cochoose.test.ts`, `apps/web/src/app/api/cochoose/[id]/__tests__/route.test.ts`

**Interfaces:**
- Consumes: Task 3 `otts` 컬럼, `OTT_OPTIONS`.
- Produces: `ottLabel(otts: string[]): string` — 표시명 매핑(`Netflix→넷플릭스, TVING→티빙, wavve→웨이브, Watcha→왓챠, Coupang Play→쿠팡플레이, Disney Plus→디즈니+, Apple TV Plus→Apple TV+`)을 `·` 로 연결, 빈 배열이면 `""`.

- [ ] **Step 1: 실패하는 테스트**
  - `ottLabel(["Netflix","TVING"]) === "넷플릭스·티빙"`, `ottLabel([]) === ""`.
  - `toState(deck, [host], "h", ["Netflix"]).otts` 가 `["Netflix"]`.
  - `[id]` route GET 응답에 `otts` 포함.

- [ ] **Step 2: 실패 확인** — Run: `cd apps/web && npx vitest run src/lib/__tests__ "src/app/api/cochoose/[id]/__tests__"` / Expected: FAIL

- [ ] **Step 3: 구현**
  - 시작 화면: 설명 아래 OTT 7개 토글 칩(다중, 기본 미선택, `aria-pressed`), 안내 한 줄 "둘 다 볼 수 있는 OTT 를 고르면 거기 있는 작품만 넘겨요. 안 고르면 이번 주 인기작." POST body 에 `otts`, `track("cochoose_created", {..., ott_count})`.
  - 초대 화면 Sub: otts 있으면 `${ottLabel(otts)}에 있는 작품 ${n}편을 각자 넘겨요.`, 없으면 기존 문구.

- [ ] **Step 4: 통과 확인** — 같은 명령 PASS + 수동: 넷플릭스·티빙 선택 → 방 덱 20편 모두 둘 중 하나 구독작(미러 SQL 로 key 확인), 미선택 → 트렌딩.

- [ ] **Step 5: 커밋** — `git commit -m "feat(web): 같이 고르기 시작 화면 OTT 선택"`

### Task 6: 배포 (제임스 승인)

- [ ] 마이그레이션 `20270108_cochoose_otts.sql` 운영 적용 승인 → PR 병합 → 운영에서 OTT 선택 방 1개 만들어 덱 확인 → 테스트 방 삭제.
