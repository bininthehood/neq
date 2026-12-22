/**
 * 로컬 미러 → 호스팅(메인 프로젝트) tmdb_metadata 소량 동기화.
 *
 * 호스팅 사본은 집 미러 장애 때만 읽히는 대체 경로다. 2026-08-17 용량 사고 뒤 크롤이
 * 멈춰 신작·감독명 한글화가 빠져 있다. 무료 플랜 500MB 라 아래 순서·제한으로만 채운다.
 *
 *   1. 신작 — 개봉일이 최근 HOSTED_SYNC_SINCE_DAYS(기본 270) 안인 로컬 행 중
 *      호스팅에 없거나 값이 다른 행만 통째로 upsert (임베딩 포함)
 *   2. 감독명 — 로컬 director 가 한글인데 호스팅과 다른 행만 director 한 칸 UPDATE
 *
 * 배치(HOSTED_SYNC_BATCH, 기본 1000행)마다 VACUUM 으로 옛 행 버전을 치워
 * non-HOT UPDATE 의 dead tuple 이 쌓이지 않게 하고, pg_database_size 를 다시 재서
 * 상한(HOSTED_SYNC_CAP_MB, 기본 460 = db-guard 전면 중단선)에 닿기 전에 멈춘다.
 *
 * 연결: psql 이 로컬 Supabase 컨테이너 안에만 있어 docker exec 로 쓴다.
 * 호스팅은 SUPABASE_DB_URL(apps/web/.env.local) — 값은 컨테이너 env 로만 넘기고 출력하지 않는다.
 *
 *   node --env-file=apps/web/.env --env-file-if-exists=apps/web/.env.local --import tsx \
 *     scripts/local-tmdb-batch.ts hosted-sync [--dry-run]
 */
import { spawnSync } from "node:child_process";
import { diffRows, keyValues, parseRows, sqlText, type Row } from "./lib/hosted-sync";

const MB = 1024 * 1024;
const DRY = process.argv.includes("--dry-run") || process.env.DRY_RUN === "true";
const CAP = Number(process.env.HOSTED_SYNC_CAP_MB ?? "460") * MB;
const BATCH = Number(process.env.HOSTED_SYNC_BATCH ?? "1000");
const SINCE_DAYS = Number(process.env.HOSTED_SYNC_SINCE_DAYS ?? "270");
const CONTAINER = "supabase_db_neko";

function hostedUrlCheck(): void {
  const raw = process.env.SUPABASE_DB_URL;
  if (!raw) throw new Error("SUPABASE_DB_URL is required (apps/web/.env.local)");
  const u = new URL(raw);
  if (["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)) throw new Error("SUPABASE_DB_URL must be hosted");
  // 메인 프로젝트인지 확인: 풀러 사용자 postgres.<ref> 의 ref 가 공개 API URL 의 ref 와 같아야 한다.
  const api = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const ref = u.username.split(".")[1];
  if (api && ref && new URL(api).hostname.split(".")[0] !== ref) {
    throw new Error("SUPABASE_DB_URL does not point at the main project");
  }
}

function psql(target: "local" | "hosted", sql: string): string {
  const conn = target === "local" ? "psql -U postgres -d postgres" : 'psql "$SUPABASE_DB_URL"';
  const r = spawnSync(
    "docker",
    ["exec", "-i", ...(target === "hosted" ? ["-e", "SUPABASE_DB_URL"] : []), CONTAINER, "sh", "-c",
      `${conn} -X -q -At -F '\t' -v ON_ERROR_STOP=1 -f -`],
    { input: `SET TimeZone = 'UTC';\n${sql}`, encoding: "utf8", maxBuffer: 512 * MB },
  );
  if (r.status !== 0) throw new Error(`[${target}] psql exit ${r.status}: ${r.stderr.trim()}`);
  return r.stdout;
}

const hostedBytes = () => Number(psql("hosted", "select pg_database_size(current_database());").trim());
const mb = (b: number) => `${(b / MB).toFixed(1)}MB`;

function columns(): string[] {
  const q = `select column_name from information_schema.columns
             where table_schema = 'public' and table_name = 'tmdb_metadata' order by ordinal_position;`;
  const hosted = psql("hosted", q).split("\n").filter(Boolean);
  const local = new Set(psql("local", q).split("\n").filter(Boolean));
  const missing = hosted.filter((c) => !local.has(c));
  if (missing.length) throw new Error(`local tmdb_metadata lacks ${missing.join(",")}`);
  return hosted;
}

/** 배치 하나를 쓰고 VACUUM. 쓰기 전 크기 + 예상 증가가 상한을 넘으면 false. */
function runBatches(label: string, rows: Row[], write: (keys: string[]) => void): boolean {
  for (let i = 0; i < rows.length; i += BATCH) {
    const chunk = rows.slice(i, i + BATCH);
    const est = chunk.reduce((s, r) => s + r.bytes, 0);
    const before = hostedBytes();
    if (before + est >= CAP) {
      console.warn(`[hosted-sync] ${label} 중단 — ${mb(before)} + 예상 ${mb(est)} ≥ 상한 ${mb(CAP)}`);
      return false;
    }
    write(chunk.map((r) => r.key));
    psql("hosted", "VACUUM public.tmdb_metadata;");
    console.log(`[hosted-sync] ${label} ${Math.min(i + BATCH, rows.length)}/${rows.length} — ${mb(before)} → ${mb(hostedBytes())}`);
  }
  return true;
}

function main(): void {
  hostedUrlCheck();
  const cols = columns();
  const colList = cols.join(", ");
  const hashCols = cols.filter((c) => c !== "embedding"); // vector 텍스트 표기는 버전마다 다를 수 있어 해시·시각으로 비교
  const since = new Date(Date.now() - SINCE_DAYS * 86400_000).toISOString().slice(0, 10);
  const start = hostedBytes();
  console.log(`[hosted-sync] ${DRY ? "DRY-RUN " : ""}호스팅 ${mb(start)} / 상한 ${mb(CAP)}, 개봉 ${since}~, 배치 ${BATCH}`);

  // 1) 신작
  const recentLocal = parseRows(psql("local", `
    select tmdb_id || ':' || media_type, md5(row(${hashCols.join(", ")})::text), pg_column_size(m.*)
    from public.tmdb_metadata m where release_date >= ${sqlText(since)};`))
    .map(([key, value, bytes]): Row => ({ key, value, bytes: Number(bytes) }));
  const recentHosted = new Map<string, string>();
  for (let i = 0; i < recentLocal.length; i += 2000) {
    const keys = keyValues(recentLocal.slice(i, i + 2000).map((r) => r.key));
    for (const [key, value] of parseRows(psql("hosted", `
      select tmdb_id || ':' || media_type, md5(row(${hashCols.join(", ")})::text)
      from public.tmdb_metadata where (tmdb_id, media_type) in (values ${keys});`))) recentHosted.set(key, value);
  }
  const recent = diffRows(recentLocal, recentHosted);
  const recentRows = [...recent.fresh, ...recent.changed];

  // 2) 감독명 — 행 크기 추정은 임베딩(TOAST, 그대로 재사용)을 뺀 힙 행
  const dirLocal = parseRows(psql("local", `
    select tmdb_id || ':' || media_type, director, pg_column_size(m.*) - coalesce(pg_column_size(m.embedding), 0)
    from public.tmdb_metadata m where director_tmdb_id is not null and director ~ '[가-힣]';`))
    .map(([key, value, bytes]): Row => ({ key, value, bytes: Number(bytes) }));
  const dirHosted = new Map(parseRows(psql("hosted", `
    select tmdb_id || ':' || media_type, coalesce(director, '') from public.tmdb_metadata
    where director_tmdb_id is not null;`)).map(([k, v]) => [k, v] as [string, string]));
  const recentKeys = new Set(recentRows.map((r) => r.key));
  const dirRows = diffRows(dirLocal, dirHosted).changed.filter((r) => !recentKeys.has(r.key)); // 호스팅에 없는 행은 대상 아님

  const sum = (rs: Row[]) => rs.reduce((s, r) => s + r.bytes, 0);
  const batchPeak = (rs: Row[]) => Math.max(0, ...Array.from({ length: Math.ceil(rs.length / BATCH) }, (_, i) => sum(rs.slice(i * BATCH, (i + 1) * BATCH))));
  console.log(`[hosted-sync] 신작: 신규 ${recent.fresh.length}행 ${mb(sum(recent.fresh))}, 변경 ${recent.changed.length}행 ${mb(sum(recent.changed))}`);
  console.log(`[hosted-sync] 감독명: 변경 ${dirRows.length}행, 행 버전 합 ${mb(sum(dirRows))} (배치마다 VACUUM → 재사용, 배치당 최대 ${mb(batchPeak(dirRows))})`);
  // 신규 행은 순증. 변경 행은 VACUUM 으로 옛 버전 공간을 재사용하므로 배치 하나 분량만 더 잡는다. 인덱스 몫으로 1.5배.
  const expected = 1.5 * (sum(recent.fresh) + batchPeak(recent.changed) + batchPeak(dirRows));
  const worst = 1.5 * (sum(recentRows) + sum(dirRows));
  console.log(`[hosted-sync] 예상 증가 ~${mb(expected)} (VACUUM 재사용 실패 시 최대 ${mb(worst)}) → ${mb(start + expected)} / 상한 ${mb(CAP)}`);
  if (DRY) return;

  const okRecent = runBatches("신작", recentRows, (keys) => {
    const data = psql("local", `copy (select ${colList} from public.tmdb_metadata
      where (tmdb_id, media_type) in (values ${keyValues(keys)})) to stdout;`);
    const set = cols.filter((c) => c !== "tmdb_id" && c !== "media_type").map((c) => `${c} = excluded.${c}`).join(", ");
    psql("hosted", `create temp table s (like public.tmdb_metadata);
copy s (${colList}) from stdin;
${data}\\.
insert into public.tmdb_metadata (${colList}) select ${colList} from s
on conflict (tmdb_id, media_type) do update set ${set};`);
  });
  if (!okRecent) return void (process.exitCode = 3);

  const dirByKey = new Map(dirRows.map((r) => [r.key, r.value]));
  const okDir = runBatches("감독명", dirRows, (keys) => {
    const values = keys.map((k) => {
      const [id, type] = k.split(":");
      return `(${Number(id)}::bigint, ${sqlText(type)}, ${sqlText(dirByKey.get(k)!)})`;
    }).join(",");
    psql("hosted", `update public.tmdb_metadata m set director = d.director
from (values ${values}) as d (tmdb_id, media_type, director)
where m.tmdb_id = d.tmdb_id and m.media_type = d.media_type and m.director is distinct from d.director;`);
  });
  console.log(`[hosted-sync] 끝 — ${mb(start)} → ${mb(hostedBytes())}`);
  if (!okDir) process.exitCode = 3;
}

main();
