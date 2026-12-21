# 같이 고르기 1/8 판정 쿼리

2주 점검(2027-01-08 10:00)용. 기간은 Threads 소개 글 이후 `2026-12-25 00:00 KST` ~ `2027-01-08 00:00 KST`.
설계: `docs/superpowers/specs/2026-12-21-cochoose-next-design.md`

- PostHog 쿼리는 내부 확인 방문(`?internal=1` 로 등록된 슈퍼 속성 `is_internal`)을 뺀다. 자동화 브라우저는 posthog-js 가 애초에 안 보낸다.
- 실트래픽이 적어 비율만 보면 안 된다. 모든 쿼리가 분자·분모(n)를 같이 낸다. 쌍 수(기준 2)는 DB 가 정본.
- 알려진 오차: 만든 사람이 자기 링크를 다른 브라우저(카톡 인앱 등)에서 열면 그 브라우저엔 진행 기록이 없어 `cochoose_opened` 가 1번 섞인다. 분모가 조금 커지는 쪽이라 판정은 보수적으로 나온다.
- 기준 1 은 사람이 아니라 **방** 단위로 센다(초대받는 자리가 방마다 1개). 단톡방에 링크를 올려 여러 명이 열어도 그 방은 1로 센다.
- localStorage 가 막힌 브라우저는 새로고침마다 `cochoose_opened` 를 다시 보낼 수 있다 — 방 단위 distinct 라 기준 1 에는 영향 없음.
- 기준 3 의 '다시 초대'는 대기 화면 링크 재전송(`from:"waiting"`)과 겹친 화면 '다른 사람과 또 고르기' 클릭(`from:"match"`)이다. 후자는 실제로 새 방을 만들었는지까지는 보지 않는 근사치.

## 기준 1 — 초대 링크를 연 사람 중 10장 이상 넘긴 비율 (≥ 40%)

PostHog SQL:

```sql
WITH opened AS (
  SELECT DISTINCT properties.room_id AS room_id
  FROM events
  WHERE event = 'cochoose_opened'
    AND timestamp >= toDateTime('2026-12-24 15:00:00') AND timestamp < toDateTime('2027-01-07 15:00:00')
    AND coalesce(properties.is_internal, false) != true
),
swiped10 AS (
  SELECT DISTINCT properties.room_id AS room_id
  FROM events
  WHERE event = 'cochoose_swiped'
    AND properties.role = 'guest'
    AND toInt(properties.swiped_count) >= 10
    AND timestamp >= toDateTime('2026-12-24 15:00:00') AND timestamp < toDateTime('2027-01-08 15:00:00')
    AND coalesce(properties.is_internal, false) != true
)
SELECT
  count() AS opened_n,
  countIf(room_id IN (SELECT room_id FROM swiped10)) AS swiped10_n,
  round(swiped10_n * 100.0 / opened_n, 1) AS pct
FROM opened
```

(넘기기는 열람 다음 날까지 이어질 수 있어 swiped10 은 하루 더 본다. 시각은 UTC — KST 00:00 = 전날 15:00.)

## 기준 2 — Threads 유입으로 결과까지 간 쌍 (≥ 10쌍)

Supabase SQL editor (메인 프로젝트):

```sql
SELECT count(*) AS pairs
FROM public.cochoose_rooms r
WHERE r.source = 'threads'
  AND r.created_at >= '2026-12-25 00:00+09' AND r.created_at < '2027-01-08 00:00+09'
  AND (SELECT count(*) FROM public.cochoose_members m
       WHERE m.room_id = r.id AND m.completed_at IS NOT NULL) = 2;
```

같은 쿼리에서 `r.source = 'threads'` 조건만 빼면 전체 쌍 수(참고용).
주의: 방이 5천 개 상한에 닿으면 7일 지난 방이 지워진다. 1/8 전에 닿을 가능성은 낮지만, 판정 전에 `SELECT count(*) FROM cochoose_rooms` 로 확인한다.

## 기준 3 — 결과 본 사람 중 앱 설치 클릭 또는 다시 초대 (≥ 20%)

`cochoose_match_shown` 은 겹친 화면을 다시 열 때마다 기록되므로 (방, 역할) 단위로 센다. `cochoose_reinvited` 는 `from` 무관(대기 화면 재전송 `waiting`, 겹친 화면 '또 고르기' `match`).

```sql
WITH shown AS (
  SELECT DISTINCT properties.room_id AS room_id, properties.role AS role
  FROM events
  WHERE event = 'cochoose_match_shown'
    AND timestamp >= toDateTime('2026-12-24 15:00:00') AND timestamp < toDateTime('2027-01-07 15:00:00')
    AND coalesce(properties.is_internal, false) != true
),
acted AS (
  SELECT DISTINCT properties.room_id AS room_id, properties.role AS role
  FROM events
  WHERE event IN ('cochoose_app_cta_clicked', 'cochoose_reinvited')
    AND timestamp >= toDateTime('2026-12-24 15:00:00') AND timestamp < toDateTime('2027-01-08 15:00:00')
    AND coalesce(properties.is_internal, false) != true
)
SELECT
  count() AS shown_n,
  countIf((room_id, role) IN (SELECT room_id, role FROM acted)) AS acted_n,
  round(acted_n * 100.0 / shown_n, 1) AS pct
FROM shown
```

## 판정

| 결과 | 결정 |
|---|---|
| 기준 1 ≥ 40% 그리고 기준 2 ≥ 10쌍 그리고 기준 3 ≥ 20% | 계속 — Part B(OTT 맞춤 덱) 착수 제안 |
| 기준 1 < 20% 또는 기준 2 < 10쌍 | 접고 1/31 주지표에 집중 |
| 그 사이 | 제임스 판단 (n 과 함께 보고) |
