/**
 * 주간 PostHog 검증 (weekly-posthog-check 루틴용 정본 쿼리).
 *
 * 2026-12-21 정정 — 루틴 프롬프트에 박혀 있던 옛 기준을 현재 스키마로 바꿨다.
 *  - 저장: `item_saved`(존재한 적 없음, 비슷한 건 검색 시트의 search_item_saved) → `card_saved`(웹·네이티브 공통)
 *  - 서버 지연: `srv_llm_ms`(2026-09 이후 0건) → `srv_phase2_ms`
 *  - 내부 제외: 없음 → 아래 INTERNAL (속성 5종 + 선택적 기기 ID 목록)
 *  - V2: 2026-05-22 부터 기본 ON(플래그 제거). v2 = 취향 장르·구독 OTT 중 하나라도 설정한 사용자라 "0건 기대"가 아니다.
 *
 * 창: [END-14일, END) 을 직전 7일(prev) / 최근 7일(last) 로 나눈다. END 기본값 = 오늘 00:00 UTC.
 *
 * 환경 변수:
 *  - POSTHOG_PERSONAL_API_KEY 또는 POSTHOG_PAT (필수, read 권한), POSTHOG_PROJECT_ID (필수)
 *  - POSTHOG_HOST (선택, 기본 https://us.i.posthog.com)
 *  - NEQ_INTERNAL_IDS_FILE (선택) — 줄마다 distinct_id 하나. 사람 프로필·내부 빌드 속성이 없는
 *    과거 내부 기기를 뺀다. 공개 레포라 목록은 커밋하지 않는다.
 *
 * 인자: `--end YYYY-MM-DD` (선택). 출력: stdout 마크다운.
 */
import { readFileSync } from "node:fs";

const PH_HOST = (process.env.POSTHOG_HOST || "https://us.i.posthog.com").replace(/\/$/, "");
const PH_PROJECT_ID = process.env.POSTHOG_PROJECT_ID;
const PH_API_KEY = process.env.POSTHOG_PERSONAL_API_KEY || process.env.POSTHOG_PAT;
if (!PH_PROJECT_ID || !PH_API_KEY) {
  console.error("[weekly-check] missing POSTHOG_PROJECT_ID or POSTHOG_PERSONAL_API_KEY");
  process.exit(1);
}

const endIdx = process.argv.indexOf("--end");
const endArg = endIdx >= 0 ? process.argv[endIdx + 1] : new Date().toISOString().slice(0, 10);
if (!/^\d{4}-\d{2}-\d{2}$/.test(endArg ?? "") || !new Date(`${endArg}T00:00:00Z`).toISOString().startsWith(endArg)) {
  console.error("[weekly-check] --end 는 YYYY-MM-DD");
  process.exit(1);
}
const END = `toDateTime('${endArg} 00:00:00', 'UTC')`;
const MID = `${END} - INTERVAL 7 DAY`;
const WINDOW = `timestamp >= ${END} - INTERVAL 14 DAY AND timestamp < ${END}`;
const HALF = `if(timestamp >= ${MID}, 'last', 'prev')`;

// 쿼리에 문자열로 들어가므로 ID 형태만 통과시킨다.
const idsFile = process.env.NEQ_INTERNAL_IDS_FILE;
const idLines = idsFile ? readFileSync(idsFile, "utf8").split(/\s+/).filter(Boolean) : [];
const internalIds = idLines.filter((s) => /^[A-Za-z0-9_.:-]+$/.test(s));
if (internalIds.length < idLines.length) {
  console.error(`[weekly-check] ID 형식이 아니라 뺀 줄 ${idLines.length - internalIds.length}개 — 그 기기는 제외되지 않아요`);
}
// 웹: 슈퍼 속성 is_internal(?internal=1) + person $internal_or_test_user. 네이티브 1.1.0+: is_internal_build(개발 빌드)·is_internal_device(딥링크 표시 기기)
// + person is_internal. 그 이전 네이티브 내부 기기는 프로필이 없어 ID 목록으로만 뺄 수 있다.
const INTERNAL = [
  "properties.is_internal = true",
  "properties.is_internal_build = true",
  "properties.is_internal_device = true",
  "person.properties.is_internal = true",
  "person.properties.$internal_or_test_user = true",
  ...(internalIds.length ? [`distinct_id IN (${internalIds.map((i) => `'${i}'`).join(",")})`] : []),
].join(" OR ");
const EXTERNAL = `NOT (${INTERNAL})`;

type HogQLResult = { results: unknown[][]; columns: string[] };

async function hogQL(label: string, query: string, attempt = 1): Promise<HogQLResult> {
  const res = await fetch(`${PH_HOST}/api/projects/${PH_PROJECT_ID}/query/`, {
    method: "POST",
    headers: { Authorization: `Bearer ${PH_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query: { kind: "HogQLQuery", query } }),
  });
  if (!res.ok) {
    const text = await res.text();
    if ((res.status === 504 || res.status === 429 || text.includes("query_timeout")) && attempt < 3) {
      await new Promise((r) => setTimeout(r, attempt * 30_000));
      return hogQL(label, query, attempt + 1);
    }
    throw new Error(`[${label}] HogQL ${res.status}: ${text.slice(0, 500)}`);
  }
  return (await res.json()) as HogQLResult;
}

const EVENTS = "('recommendation_loaded','card_saved','cold_start_v2','recommendation_failed')";

const Q_DAILY = `
SELECT toDate(toTimeZone(timestamp, 'UTC')) AS day,
  countIf(event = 'recommendation_loaded') AS rec,
  countIf(event = 'card_saved') AS saved,
  countIf(event = 'recommendation_failed') AS failed,
  uniqIf(distinct_id, event = 'recommendation_loaded') AS rec_users
FROM events
WHERE event IN ${EVENTS} AND ${WINDOW} AND ${EXTERNAL}
GROUP BY day ORDER BY day`;

const Q_SUMMARY = `
SELECT ${HALF} AS half,
  countIf(event = 'recommendation_loaded') AS rec,
  uniqIf(distinct_id, event = 'recommendation_loaded') AS rec_users,
  countIf(event = 'card_saved') AS saved,
  uniqIf(distinct_id, event = 'card_saved') AS saved_users,
  countIf(event = 'recommendation_failed') AS failed,
  round(quantileIf(0.5)(toFloat(properties.srv_phase2_ms), event = 'recommendation_loaded')) AS phase2_p50,
  round(quantileIf(0.9)(toFloat(properties.srv_phase2_ms), event = 'recommendation_loaded')) AS phase2_p90,
  countIf(event = 'recommendation_loaded' AND properties.srv_phase2_ms IS NOT NULL) AS phase2_n,
  countIf(event = 'recommendation_loaded' AND toFloat(properties.srv_cached_tokens) > 0) AS cached_hit,
  countIf(event = 'recommendation_loaded' AND properties.srv_cached_tokens IS NOT NULL) AS cached_n,
  countIf(event = 'recommendation_loaded' AND properties.cold_start_version = 'v2') AS v2,
  countIf(event = 'cold_start_v2') AS v2_events
FROM events
WHERE event IN ${EVENTS} AND ${WINDOW} AND ${EXTERNAL}
GROUP BY half`;

// 내부 제외가 얼마나 걷어냈는지 — 주간 숫자 해석용
const Q_EXCLUDED = `
SELECT ${HALF} AS half, countIf(${EXTERNAL}) AS kept, countIf(NOT ${EXTERNAL}) AS excluded
FROM events WHERE event = 'recommendation_loaded' AND ${WINDOW} GROUP BY half`;

const Q_NOTIF = `
SELECT event, count() AS n FROM events
WHERE event IN ('notification_subscribed','notification_blocked','notification_clicked') AND ${WINDOW} AND ${EXTERNAL}
GROUP BY event`;

const SAMPLE_FLOOR = 100;

function rowsByKey(r: HogQLResult): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {};
  for (const row of r.results) out[String(row[0])] = Object.fromEntries(r.columns.map((c, i) => [c, row[i]]));
  return out;
}
const n = (v: unknown) => (v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));
const pct = (a: unknown, b: unknown) => (n(b) ? `${((n(a)! * 100) / n(b)!).toFixed(1)}%` : "—");
const ms = (v: unknown) => (n(v) === null ? "—" : `${n(v)}ms`);
function delta(prev: unknown, last: unknown): string {
  const p = n(prev) ?? 0;
  const l = n(last) ?? 0;
  return p ? `${l >= p ? "+" : ""}${(((l - p) * 100) / p).toFixed(0)}%` : "—";
}

async function main() {
  const [daily, summary, excluded, notif] = await Promise.all([
    hogQL("daily", Q_DAILY),
    hogQL("summary", Q_SUMMARY),
    hogQL("excluded", Q_EXCLUDED),
    hogQL("notif", Q_NOTIF),
  ]);
  const s = rowsByKey(summary);
  const x = rowsByKey(excluded);
  const P = s.prev ?? {};
  const L = s.last ?? {};
  const lastRec = n(L.rec) ?? 0;
  const verdict = lastRec < SAMPLE_FLOOR ? `PASS (표본 부족: 최근 7일 추천 ${lastRec}건 < ${SAMPLE_FLOOR})` : "판정 필요 (표 참고)";

  const row = (label: string, k: string, fmt: (v: unknown) => string = (v) => String(n(v) ?? 0)) =>
    `| ${label} | ${fmt(P[k])} | ${fmt(L[k])} | ${delta(P[k], L[k])} |`;

  const md = [
    `## 주간 PostHog 검증 — 기준일 ${endArg} (UTC, 직전 7일 vs 최근 7일, 내부 제외)`,
    "",
    `**판정: ${verdict}**`,
    "",
    "| 지표 | 직전 7일 | 최근 7일 | 변화 |",
    "|---|---|---|---|",
    row("recommendation_loaded", "rec"),
    row("추천 받은 사용자", "rec_users"),
    row("card_saved", "saved"),
    row("저장한 사용자", "saved_users"),
    `| 저장 비율 (card_saved / recommendation_loaded) | ${pct(P.saved, P.rec)} | ${pct(L.saved, L.rec)} | — |`,
    `| srv_phase2_ms p50 / p90 (n) | ${ms(P.phase2_p50)} / ${ms(P.phase2_p90)} (${n(P.phase2_n) ?? 0}) | ${ms(L.phase2_p50)} / ${ms(L.phase2_p90)} (${n(L.phase2_n) ?? 0}) | — |`,
    `| 캐시 히트 (srv_cached_tokens>0, n) | ${pct(P.cached_hit, P.cached_n)} (${n(P.cached_n) ?? 0}) | ${pct(L.cached_hit, L.cached_n)} (${n(L.cached_n) ?? 0}) | — |`,
    row("recommendation_failed", "failed"),
    `| cold_start_version=v2 (참고, 기본 ON) | ${n(P.v2) ?? 0} | ${n(L.v2) ?? 0} | — |`,
    "",
    `내부 제외로 뺀 recommendation_loaded: 직전 ${n(x.prev?.excluded) ?? 0}건 / 최근 ${n(x.last?.excluded) ?? 0}건` +
      (internalIds.length ? ` (기기 ID 목록 ${internalIds.length}개 포함)` : " (기기 ID 목록 없이 속성만 — 과거 내부 기기 일부가 남을 수 있음)"),
    "",
    "### 일자별",
    "| 일자 | 추천 | 추천 사용자 | 저장 | 실패 |",
    "|---|---|---|---|---|",
    ...daily.results.map(([d, rec, saved, failed, users]) => `| ${d} | ${rec} | ${users} | ${saved} | ${failed} |`),
    "",
    `알림 이벤트: ${notif.results.length ? notif.results.map(([e, c]) => `${e} ${c}`).join(", ") : "0건 (미활성과 일치)"}`,
    "",
    "_생성: `scripts/posthog-weekly-check.ts`_",
  ].join("\n");
  console.log(md);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
