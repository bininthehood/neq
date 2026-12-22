/**
 * 로컬 미러 → 호스팅(메인 프로젝트) tmdb_metadata 소량 동기화.
 *
 * 호스팅 사본은 집 미러 장애 때만 읽히는 대체 경로다 (supabaseMirror → toMain). 벡터 RPC 는
 * 넘기지 않지만 취향 벡터·DPP 가 embedding 칸을 직접 읽으므로 신작은 임베딩까지 옮긴다.
 * 2026-08-17 용량 사고 뒤 크롤이 멈춰 신작·감독명 한글화가 빠져 있다. 무료 플랜 500MB 라
 * 아래 순서·제한으로만 채운다.
 *
 *   1. 신작 — 개봉일이 최근 HOSTED_SYNC_SINCE_DAYS(기본 270) 안인 로컬 행 중
 *      호스팅에 없거나 값이 다른 행만 통째로 upsert (임베딩 포함)
 *      + 그 작품들의 tmdb_catalog.popularity (대체 경로 genre-top/related 정렬용)
 *   2. 감독명 — 로컬 director 가 한글인데 호스팅과 다른 행만 director·director_tmdb_id UPDATE
 *
 * 배치(HOSTED_SYNC_BATCH, 기본 1000행)는 한 트랜잭션이고, 배치마다 VACUUM 으로 옛 행 버전을
 * 치워 non-HOT UPDATE 의 dead tuple 이 쌓이지 않게 한다. pg_database_size 를 매번 다시 재서
 * 상한(HOSTED_SYNC_CAP_MB, 기본 460 = db-guard 전면 중단선)에 닿기 전에 멈춘다(exit 3).
 * 동시 실행은 로컬 락 파일(pid)로 막는다. 이미 돌고 있으면 아무것도 안 하고 exit 0.
 *
 * 연결: psql 이 로컬 Supabase 컨테이너 안에만 있어 docker exec 로 쓴다.
 * 호스팅은 SUPABASE_DB_URL(apps/web/.env.local) — 값은 컨테이너 env 로만 넘기고 출력하지 않는다.
 *
 *   node --env-file=apps/web/.env --env-file-if-exists=apps/web/.env.local --import tsx \
 *     scripts/local-tmdb-batch.ts hosted-sync [--dry-run]
 */
import { spawnSync } from "node:child_process";
import { openSync, readFileSync, rmSync, writeSync, closeSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { checkHostedUrl, diffRows, keyValues, parseRows, positiveNumber, sqlText, type Row } from "./lib/hosted-sync";

const MB = 1024 * 1024;
const DRY = process.argv.includes("--dry-run") || process.env.DRY_RUN === "true";
const CAP = positiveNumber("HOSTED_SYNC_CAP_MB", process.env.HOSTED_SYNC_CAP_MB, 460) * MB;
const BATCH = Math.floor(positiveNumber("HOSTED_SYNC_BATCH", process.env.HOSTED_SYNC_BATCH, 1000));
const SINCE_DAYS = positiveNumber("HOSTED_SYNC_SINCE_DAYS", process.env.HOSTED_SYNC_SINCE_DAYS, 270);
const CONTAINER = "supabase_db_neko";

/** tx=true 면 스크립트 전체를 한 트랜잭션(-1)으로. VACUUM 은 트랜잭션 밖이어야 해서 false. */
function psql(target: "local" | "hosted", sql: string, tx = false): string {
  const conn = target === "local" ? "psql -U postgres -d postgres" : 'psql "$SUPABASE_DB_URL"';
  const r = spawnSync(
    "docker",
    ["exec", "-i", ...(target === "hosted" ? ["-e", "SUPABASE_DB_URL"] : []), CONTAINER, "sh", "-c",
      `${conn} -X -q -At -F '\t' -v ON_ERROR_STOP=1 ${tx ? "-1 " : ""}-f -`],
    { input: `SET TimeZone = 'UTC';\n${sql}`, encoding: "utf8", maxBuffer: 512 * MB },
  );
  if (r.status !== 0) throw new Error(`[${target}] psql exit ${r.status}: ${(r.stderr ?? "").trim()}`);
  return r.stdout;
}

function hostedBytes(): number {
  const n = Number(psql("hosted", "select pg_database_size(current_database());").trim());
  if (!Number.isFinite(n) || n <= 0) throw new Error("hosted DB size unreadable"); // 모르면 쓰지 않는다
  return n;
}
const mb = (b: number) => `${(b / MB).toFixed(1)}MB`;
const toRows = (rows: string[][]): Row[] => rows.map(([key, value, bytes]) => ({ key, value, bytes: Number(bytes) }));

function columns(): string[] {
  const q = `select column_name from information_schema.columns
             where table_schema = 'public' and table_name = 'tmdb_metadata' order by ordinal_position;`;
  const hosted = psql("hosted", q).split("\n").filter(Boolean);
  const local = new Set(psql("local", q).split("\n").filter(Boolean));
  const missing = hosted.filter((c) => !local.has(c));
  if (missing.length) throw new Error(`local tmdb_metadata lacks ${missing.join(",")}`);
  return hosted;
}

/** 호스팅에서 keys 에 해당하는 (key, value) — VALUES 목록이 너무 길지 않게 2000개씩. */
function hostedMap(keys: string[], select: (values: string) => string): Map<string, string> {
  const map = new Map<string, string>();
  for (let i = 0; i < keys.length; i += 2000) {
    for (const [k, v] of parseRows(psql("hosted", select(keyValues(keys.slice(i, i + 2000)))), 2)) map.set(k, v);
  }
  return map;
}

/** 배치 하나를 쓰고 VACUUM. 쓰기 전 크기 + 예상 증가가 상한을 넘으면 false. */
function runBatches(label: string, table: string, rows: Row[], write: (chunk: Row[]) => void): boolean {
  for (let i = 0; i < rows.length; i += BATCH) {
    const chunk = rows.slice(i, i + BATCH);
    const est = chunk.reduce((s, r) => s + r.bytes, 0);
    const before = hostedBytes();
    if (before + est >= CAP) {
      console.warn(`[hosted-sync] ${label} 중단 — ${mb(before)} + 예상 ${mb(est)} ≥ 상한 ${mb(CAP)}`);
      return false;
    }
    write(chunk);
    psql("hosted", `VACUUM public.${table};`);
    console.log(`[hosted-sync] ${label} ${Math.min(i + BATCH, rows.length)}/${rows.length} — ${mb(before)} → ${mb(hostedBytes())}`);
  }
  return true;
}

// launchd 와 터미널은 TMPDIR 이 달라 홈 아래 고정 경로를 쓴다.
const LOCK = path.join(homedir(), ".neq-hosted-sync.lock");

/** 락을 잡으면 true. 주인 pid 가 죽은 락(비정상 종료 잔재)은 치우고 다시 잡는다. */
function acquireLock(): boolean {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(LOCK, "wx");
      writeSync(fd, String(process.pid));
      closeSync(fd);
      process.on("exit", () => rmSync(LOCK, { force: true }));
      return true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      const pid = Number(readFileSync(LOCK, "utf8"));
      try {
        process.kill(pid, 0); // 살아 있음 → 다른 실행 중
        return false;
      } catch {
        rmSync(LOCK, { force: true });
      }
    }
  }
  return false;
}

function main(): void {
  if (!acquireLock()) {
    console.log(`[hosted-sync] 다른 실행이 진행 중 (${LOCK}) — 건너뜀`);
    return;
  }
  if (!process.env.SUPABASE_DB_URL) throw new Error("SUPABASE_DB_URL is required (apps/web/.env.local)");
  checkHostedUrl(process.env.SUPABASE_DB_URL, process.env.NEXT_PUBLIC_SUPABASE_URL);
  const cols = columns();
  const colList = cols.join(", ");
  const hashRow = `md5(row(${cols.filter((c) => c !== "embedding").join(", ")})::text)`; // 임베딩은 해시·시각 칸으로 비교
  const since = new Date(Date.now() - SINCE_DAYS * 86400_000).toISOString().slice(0, 10);
  const start = hostedBytes();
  console.log(`[hosted-sync] ${DRY ? "DRY-RUN " : ""}호스팅 ${mb(start)} / 상한 ${mb(CAP)}, 개봉 ${since}~, 배치 ${BATCH}`);

  // 1) 신작
  const recentLocal = toRows(parseRows(psql("local", `
    select tmdb_id || ':' || media_type, ${hashRow}, pg_column_size(m.*)
    from public.tmdb_metadata m where release_date >= ${sqlText(since)};`), 3));
  const recentKeys = recentLocal.map((r) => r.key);
  const recent = recentKeys.length
    ? diffRows(recentLocal, hostedMap(recentKeys, (v) => `select tmdb_id || ':' || media_type, ${hashRow}
        from public.tmdb_metadata where (tmdb_id, media_type) in (values ${v});`))
    : { fresh: [], changed: [] };
  const recentRows = [...recent.fresh, ...recent.changed];

  // 1b) 신작 인기도 — 호스팅 tmdb_catalog 는 8/18 축소 때 PK 없이 재생성돼 delete+insert 로 맞춘다
  const popLocal = recentKeys.length
    ? toRows(parseRows(psql("local", `select tmdb_id || ':' || media_type, coalesce(popularity::text, ''), 64
        from public.tmdb_catalog where (tmdb_id, media_type) in (values ${keyValues(recentKeys)});`), 3))
    : [];
  const pop = popLocal.length
    ? diffRows(popLocal, hostedMap(popLocal.map((r) => r.key), (v) => `select tmdb_id || ':' || media_type,
        coalesce(max(popularity)::text, '') from public.tmdb_catalog
        where (tmdb_id, media_type) in (values ${v}) group by 1;`))
    : { fresh: [], changed: [] };
  const popRows = [...pop.fresh, ...pop.changed];

  // 2) 감독명 — 값은 "director_tmdb_id:director". 행 크기 추정은 임베딩(TOAST, 그대로 재사용)을 뺀 힙 행
  const dirLocal = toRows(parseRows(psql("local", `
    select tmdb_id || ':' || media_type, director_tmdb_id || ':' || director,
           pg_column_size(m.*) - coalesce(pg_column_size(m.embedding), 0)
    from public.tmdb_metadata m where director_tmdb_id is not null and director ~ '[가-힣]';`), 3));
  const dirHosted = new Map(parseRows(psql("hosted", `
    select tmdb_id || ':' || media_type, coalesce(director_tmdb_id::text, '') || ':' || coalesce(director, '')
    from public.tmdb_metadata;`), 2).map(([k, v]) => [k, v] as [string, string]));
  const synced = new Set(recentRows.map((r) => r.key));
  // fresh(호스팅에 없는 행)는 신작 단계 몫이라 제외
  const dirRows = diffRows(dirLocal, dirHosted).changed.filter((r) => !synced.has(r.key));

  const sum = (rs: Row[]) => rs.reduce((s, r) => s + r.bytes, 0);
  const batchPeak = (rs: Row[]) => {
    let peak = 0;
    for (let i = 0; i < rs.length; i += BATCH) peak = Math.max(peak, sum(rs.slice(i, i + BATCH)));
    return peak;
  };
  console.log(`[hosted-sync] 신작: 신규 ${recent.fresh.length}행 ${mb(sum(recent.fresh))}, 변경 ${recent.changed.length}행 ${mb(sum(recent.changed))}, 인기도 ${popRows.length}행`);
  console.log(`[hosted-sync] 감독명: 변경 ${dirRows.length}행, 행 버전 합 ${mb(sum(dirRows))} (배치마다 VACUUM → 재사용, 배치당 최대 ${mb(batchPeak(dirRows))})`);
  // 신규 행은 순증. 변경 행은 VACUUM 으로 옛 버전 공간을 재사용하므로 배치 하나 분량만 더 잡는다. 인덱스 몫으로 1.5배.
  const expected = 1.5 * (sum(recent.fresh) + sum(pop.fresh) + batchPeak(recent.changed) + batchPeak(dirRows));
  const worst = 1.5 * (sum(recentRows) + sum(popRows) + sum(dirRows));
  console.log(`[hosted-sync] 예상 증가 ~${mb(expected)} (VACUUM 재사용 실패 시 최대 ${mb(worst)}) → ${mb(start + expected)} / 상한 ${mb(CAP)}`);
  if (DRY) return;

  const set = cols.filter((c) => c !== "tmdb_id" && c !== "media_type").map((c) => `${c} = excluded.${c}`).join(", ");
  const ok =
    runBatches("신작", "tmdb_metadata", recentRows, (chunk) => {
      const data = psql("local", `copy (select ${colList} from public.tmdb_metadata
        where (tmdb_id, media_type) in (values ${keyValues(chunk.map((r) => r.key))})) to stdout;`);
      psql("hosted", `create temp table s (like public.tmdb_metadata) on commit drop;
copy s (${colList}) from stdin;
${data}\\.
insert into public.tmdb_metadata (${colList}) select ${colList} from s
on conflict (tmdb_id, media_type) do update set ${set};`, true);
    }) &&
    runBatches("인기도", "tmdb_catalog", popRows, (chunk) => {
      const values = chunk.map((r) => {
        const [id, type] = r.key.split(":");
        return `(${id}::bigint, ${sqlText(type)}, ${r.value === "" ? "null" : `${sqlText(r.value)}::numeric`})`;
      }).join(",");
      psql("hosted", `create temp table p (tmdb_id bigint, media_type text, popularity numeric) on commit drop;
insert into p values ${values};
delete from public.tmdb_catalog c using p where c.tmdb_id = p.tmdb_id and c.media_type = p.media_type;
insert into public.tmdb_catalog (tmdb_id, media_type, popularity) select * from p;`, true);
    }) &&
    runBatches("감독명", "tmdb_metadata", dirRows, (chunk) => {
      const values = chunk.map((r) => {
        const [id, type] = r.key.split(":");
        const sep = r.value.indexOf(":");
        return `(${id}::bigint, ${sqlText(type)}, ${Number(r.value.slice(0, sep))}::bigint, ${sqlText(r.value.slice(sep + 1))})`;
      }).join(",");
      psql("hosted", `update public.tmdb_metadata m set director = d.director, director_tmdb_id = d.director_tmdb_id
from (values ${values}) as d (tmdb_id, media_type, director_tmdb_id, director)
where m.tmdb_id = d.tmdb_id and m.media_type = d.media_type
  and (m.director, m.director_tmdb_id) is distinct from (d.director, d.director_tmdb_id);`, true);
    });
  console.log(`[hosted-sync] 끝 — ${mb(start)} → ${mb(hostedBytes())}`);
  if (!ok) process.exitCode = 3;
}

main();
