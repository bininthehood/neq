/**
 * 감독 이름 한글 표기 백필 — 기존 tmdb_metadata.director 중 한자·가나 등 원문 표기를
 * packages/core/src/person-name.ts 규칙(ko 번역 → 한글 별칭 → en 번역 → 원문)으로 바꾼다.
 *
 * 배경: 2026-12-21 제임스 피드백(큐 감독 테마 한자). 신규·갱신 행은 크롤(localizeCredits)이 처리,
 *   기존 행은 이 스크립트 1회. 실측: 감독 있는 81,732행 중 16,541행이 원문 표기.
 * 대상: director_tmdb_id 있는 행만 (person 조회에 id 필요). cast_names 는 id 가 없어 180일 갱신 크롤로 회수.
 * 멱등: 바뀐 이름은 한글/라틴이라 다음 실행 필터에서 빠진다.
 *
 * 실행 (기본 dry-run — 쓰기 없이 바뀔 이름만 출력):
 *   TMDB_BATCH_TARGET=local MIRROR_SUPABASE_URL=... MIRROR_SUPABASE_SERVICE_ROLE_KEY=... TMDB_API_KEY=... \
 *     npx tsx scripts/tmdb-backfill-person-names.ts [--apply] [--limit N] [--rps 30]
 */
import { createClient } from "@supabase/supabase-js";
import { resolveBatchTarget } from "./lib/batch-target";
import { RateLimiter, tmdbGet } from "./lib/tmdb-fetch";
import { needsKoreanName, pickKoreanName } from "../packages/core/src/person-name";

const { url, key } = resolveBatchTarget(process.env);
const TMDB_API_KEY = process.env.TMDB_API_KEY;
if (!TMDB_API_KEY) {
  console.error("[backfill-person-names] TMDB_API_KEY 누락");
  process.exit(1);
}
const argv = process.argv.slice(2);
const argVal = (n: string) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : undefined);
const APPLY = argv.includes("--apply");
const LIMIT = Number(argVal("--limit") ?? Infinity);
if (!(LIMIT > 0)) {
  console.error("[backfill-person-names] --limit 은 양수");
  process.exit(1);
}
const limiter = new RateLimiter(Number(argVal("--rps") ?? "30"));
const PAGE = 1000;

async function main(): Promise<void> {
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  // 1) 원문 표기 감독 id → 이름들 수집 (같은 사람이 표기 여럿일 수 있음). 정규식은 PostgREST match(~) 로 1차 거름.
  const pairs = new Map<number, Set<string>>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db
      .from("tmdb_metadata")
      .select("director_tmdb_id, director")
      .not("director_tmdb_id", "is", null)
      .filter("director", "match", "[^\\u0000-\\u024F]")
      .order("tmdb_id")
      .order("media_type")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`pull 실패: ${error.message}`);
    for (const r of data ?? []) {
      if (!needsKoreanName(r.director)) continue;
      const id = r.director_tmdb_id as number;
      if (!pairs.has(id)) pairs.set(id, new Set());
      pairs.get(id)!.add(r.director as string);
    }
    if ((data ?? []).length < PAGE) break;
  }
  console.log(`[backfill-person-names] 대상 감독 ${pairs.size}명 apply=${APPLY}`);

  // 2) 감독별 person 조회 → 바뀌면 그 감독 행 일괄 UPDATE.
  let done = 0;
  let changed = 0;
  let rows = 0;
  const work = [...pairs].slice(0, LIMIT);
  await Promise.all(
    work.map(async ([id, oldNames]) => {
      try {
        const person = await tmdbGet({ tmdb_id: id, media_type: "person" }, "", limiter, TMDB_API_KEY!, "&append_to_response=translations");
        const [first] = oldNames;
        const next = pickKoreanName(person, first);
        if (next !== first) {
          changed++;
          console.log(`${id}\t${[...oldNames].join("|")}\t→ ${next}`);
          if (APPLY) {
            // media_type 포함 — 인덱스 (media_type, director_tmdb_id) 를 탄다.
            const { count, error } = await db
              .from("tmdb_metadata")
              .update({ director: next }, { count: "exact" })
              .in("media_type", ["movie", "tv"])
              .eq("director_tmdb_id", id)
              .in("director", [...oldNames]);
            if (error) console.warn(`update 실패 ${id}: ${error.message}`);
            rows += count ?? 0;
          }
        }
      } catch (e) {
        console.warn(`person ${id} 실패: ${e}`);
      }
      if (++done % 200 === 0) console.log(`  진행 ${done}/${work.length}`);
    }),
  );
  console.log(`[backfill-person-names] 완료 조회 ${done} · 바뀜 ${changed}명${APPLY ? ` · 행 ${rows}` : " (dry-run, 쓰기 없음)"}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
