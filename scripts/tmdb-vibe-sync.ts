/**
 * 작품 '결' 6축 태깅 입출력 — tmdb_vibe (supabase/migrations/20261222_tmdb_vibe.sql).
 *
 * 태깅은 Claude 세션(서브에이전트)이 직접 한다 — 유료 LLM API 0 (2026-12-22 제임스 결정, 감독 음역과 같은 방식).
 * 이 스크립트는 그 앞뒤만 맡는다:
 *   --export <dir>   아직 태깅 안 된 KR 구독형 영화를 인기도 순으로 100편씩 JSONL 로 쓴다 (DB 쓰기 없음).
 *   --import <dir>   태깅 결과 JSONL 을 검증해 tmdb_vibe 에 upsert. 기본 dry-run, --apply 로 쓰기.
 * 지시문·축 정의: docs/vibe-tagging.md
 *
 * 실행:
 *   node --env-file=apps/web/.env --import tsx scripts/local-tmdb-batch.ts vibe --export ~/.cache/neq/vibe/in
 *   node --env-file=apps/web/.env --import tsx scripts/local-tmdb-batch.ts vibe --import ~/.cache/neq/vibe/out --apply
 *   TMDB_BATCH_TARGET=hosted MIRROR_SUPABASE_URL=... MIRROR_SUPABASE_SERVICE_ROLE_KEY=... \
 *     npx tsx scripts/tmdb-vibe-sync.ts --import ~/.cache/neq/vibe/out --apply   # 호스팅 (크기 가드 통과 시만)
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { resolveBatchTarget } from "./lib/batch-target";
import { checkDbGuard } from "./lib/db-guard";

const GENRE_KO: Record<number, string> = {
  28: "액션", 12: "모험", 16: "애니", 35: "코미디", 80: "범죄", 99: "다큐", 18: "드라마", 10751: "가족",
  14: "판타지", 36: "역사", 27: "공포", 10402: "음악", 9648: "미스터리", 10749: "로맨스", 878: "SF",
  53: "스릴러", 10752: "전쟁", 37: "서부", 10770: "TV영화",
};
const BATCH = 100;
const PAGE = 1000;

export type VibeLine = { id: number; v: number[]; c: number[]; why?: string };

/** 태깅 결과 한 줄 검증 — 통과하면 정규화된 값, 아니면 이유 문자열. */
export function parseVibeLine(raw: string): VibeLine | string {
  let j: unknown;
  try {
    j = JSON.parse(raw);
  } catch {
    return "JSON 아님";
  }
  const o = j as Partial<VibeLine>;
  if (!Number.isInteger(o.id) || (o.id as number) <= 0) return "id";
  const ints = (a: unknown, lo: number, hi: number) =>
    Array.isArray(a) && a.length === 6 && a.every((x) => Number.isInteger(x) && x >= lo && x <= hi);
  if (!ints(o.v, -2, 2)) return "v";
  if (!ints(o.c, 1, 3)) return "c";
  const why = typeof o.why === "string" ? o.why.trim().slice(0, 120) : undefined;
  return { id: o.id as number, v: o.v as number[], c: o.c as number[], why: why || undefined };
}

function jsonlFiles(dir: string): string[] {
  return readdirSync(dir).filter((f) => f.endsWith(".jsonl")).sort().map((f) => join(dir, f));
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const argVal = (n: string) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : undefined);
  const EXPORT = argVal("--export");
  const IMPORT = argVal("--import");
  const APPLY = argv.includes("--apply");
  const TAGGER = argVal("--tagger") ?? "claude-sonnet-subagent";
  if (!EXPORT === !IMPORT) {
    console.error("[vibe] --export <dir> 또는 --import <dir> 중 하나");
    process.exit(2);
  }
  const { target, url, key } = resolveBatchTarget(process.env);
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const tagged = new Set<number>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db.from("tmdb_vibe").select("tmdb_id").eq("media_type", "movie").order("tmdb_id").range(from, from + PAGE - 1);
    if (error) throw new Error(`tmdb_vibe 조회 실패: ${error.message} (마이그레이션 적용 확인)`);
    for (const r of data) tagged.add(r.tmdb_id);
    if (data.length < PAGE) break;
  }

  if (EXPORT) {
    type Row = { tmdb_id: number; title: string | null; title_en: string | null; overview: string | null; release_date: string | null; director: string | null; genre_ids: number[] | null; origin_country: string[] | null; runtime: number | null; providers: { category?: string }[] | null };
    const rows: Row[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await db.from("tmdb_metadata")
        .select("tmdb_id,title,title_en,overview,release_date,director,genre_ids,origin_country,runtime,providers")
        .eq("media_type", "movie").order("tmdb_id").range(from, from + PAGE - 1);
      if (error) throw error;
      for (const r of data as Row[]) {
        if (!tagged.has(r.tmdb_id) && r.providers?.some((p) => p.category === "subscription")) rows.push(r);
      }
      if (data.length < PAGE) break;
    }
    const pop = new Map<number, number>();
    for (let i = 0; i < rows.length; i += 200) {
      const { data, error } = await db.from("tmdb_catalog").select("tmdb_id,popularity").eq("media_type", "movie").in("tmdb_id", rows.slice(i, i + 200).map((r) => r.tmdb_id));
      if (error) throw error;
      for (const p of data) pop.set(p.tmdb_id, Number(p.popularity) || 0);
    }
    rows.sort((a, b) => (pop.get(b.tmdb_id) ?? 0) - (pop.get(a.tmdb_id) ?? 0));
    mkdirSync(EXPORT, { recursive: true });
    for (let i = 0; i < rows.length; i += BATCH) {
      const lines = rows.slice(i, i + BATCH).map((r) => JSON.stringify({
        id: r.tmdb_id, t: r.title, en: r.title_en || undefined, y: (r.release_date ?? "").slice(0, 4),
        c: (r.origin_country ?? []).join("/"), g: (r.genre_ids ?? []).map((g) => GENRE_KO[g] ?? g).join(","),
        d: r.director || undefined, rt: r.runtime || undefined, o: (r.overview ?? "").slice(0, 500),
      }));
      writeFileSync(join(EXPORT, `b${String(i / BATCH + 1).padStart(4, "0")}.jsonl`), lines.join("\n") + "\n");
    }
    console.log(`[vibe] ${target}: 이미 태깅 ${tagged.size} · 새 대상 ${rows.length}편 → ${Math.ceil(rows.length / BATCH)}개 파일 (${EXPORT})`);
    return;
  }

  const good = new Map<number, VibeLine>();
  const bad: string[] = [];
  for (const f of jsonlFiles(IMPORT!)) {
    readFileSync(f, "utf8").split("\n").forEach((line, i) => {
      if (!line.trim()) return;
      const r = parseVibeLine(line);
      if (typeof r === "string") bad.push(`${f}:${i + 1} ${r}`);
      else good.set(r.id, r);
    });
  }
  console.log(`[vibe] ${target}: 유효 ${good.size}편 · 오류 ${bad.length}줄 · 이미 있음 ${[...good.keys()].filter((id) => tagged.has(id)).length}`);
  for (const b of bad.slice(0, 20)) console.log(`  ✗ ${b}`);
  if (!APPLY) {
    console.log("[vibe] dry-run — --apply 로 쓰기");
    return;
  }
  const guard = await checkDbGuard(db, "vibe");
  console.log(`[vibe] ${guard.summary}`);
  if (guard.level !== "ok") {
    console.error("[vibe] 크기 가드 — 신규 유입 중단 상태라 쓰지 않음");
    process.exit(1);
  }
  const rows = [...good.values()].map((r) => ({ tmdb_id: r.id, media_type: "movie", v: r.v, c: r.c, why: r.why ?? null, tagger: TAGGER, tagged_at: new Date().toISOString() }));
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db.from("tmdb_vibe").upsert(rows.slice(i, i + 500), { onConflict: "tmdb_id,media_type" });
    if (error) throw new Error(`upsert 실패 (${i}~): ${error.message}`);
  }
  console.log(`[vibe] ${rows.length}편 저장`);
}

if (process.argv[1]?.endsWith("tmdb-vibe-sync.ts")) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
