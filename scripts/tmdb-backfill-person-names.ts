/**
 * 감독 이름 한글 표기 일괄 생성 — tmdb_metadata.director 가 한글이 아닌 감독마다 최종 한글 이름을 정해
 * tmdb_person_names 에 저장하고 그 감독 행의 director 를 바꾼다.
 *
 * 순서 (packages/core/src/person-name.ts, 2026-12-21 제임스 결정):
 *   TMDB ko 번역 → 한글 별칭 → 로마자 이름의 한글 음역(LLM) → 로마자도 없으면 저장 안 함(화면에서 이름 숨김).
 * 서비스는 저장값만 읽는다 — 요청 시 음역 생성 없음. 이 스크립트를 다시 돌리면 표에 없는 감독만 처리(증분).
 *
 * 음역: 2026-12-21 결정으로 Claude 세션이 직접 음역한 파일을 --import 로 반영(LLM API 0). OpenAI 경로(gpt-5.5, --batch)는 남겨 둠. 결과는 --cache JSONL 에 쌓아 로컬·호스팅 두 번 적용해도
 *   LLM 은 한 번만 부른다. 근거·샘플 오역률: docs/person-name-transliteration.md
 *
 * 실행 (기본 dry-run — DB 쓰기 없음, LLM 결과만 캐시 파일에 남음):
 *   node --env-file=apps/web/.env --import tsx scripts/local-tmdb-batch.ts person-names [--sample 30] [--limit N]
 *   ... person-names --batch --apply               # 로컬 미러 (Batch API 50% 할인, 최대 24h, 재실행 시 이어서 대기)
 *   TMDB_BATCH_TARGET=hosted MIRROR_SUPABASE_URL=... MIRROR_SUPABASE_SERVICE_ROLE_KEY=... TMDB_API_KEY=... OPENAI_API_KEY=... \
 *     npx tsx scripts/tmdb-backfill-person-names.ts --apply   # 호스팅 (같은 --cache 재사용)
 * 전제: supabase/migrations/20261221_tmdb_person_names.sql 적용 (dry-run 은 표 없이도 동작).
 */
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { resolveBatchTarget } from "./lib/batch-target";
import { RateLimiter, tmdbGet } from "./lib/tmdb-fetch";
import { koreanNameOrNull, pickHangulName, pickRomanName } from "../packages/core/src/person-name";

const { url, key } = resolveBatchTarget(process.env);
const { TMDB_API_KEY, OPENAI_API_KEY } = process.env;
const NO_LLM = process.argv.includes("--export") || process.argv.includes("--import");
if (!TMDB_API_KEY || (!OPENAI_API_KEY && !NO_LLM)) {
  console.error("[person-names] TMDB_API_KEY / OPENAI_API_KEY(--export·--import 는 불필요) 누락");
  process.exit(1);
}
const argv = process.argv.slice(2);
const argVal = (n: string) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : undefined);
const APPLY = argv.includes("--apply");
const SAMPLE = Number(argVal("--sample") ?? 0);
const LIMIT = Number(argVal("--limit") ?? Infinity);
const MODEL = argVal("--model") ?? "gpt-5.5";
const CACHE = argVal("--cache") ?? join(homedir(), ".cache/neq/person-names-ko.jsonl");
// --batch: OpenAI Batch API (50% 할인, 최대 24시간). 중간에 끊겨도 같은 명령을 다시 돌리면 이어서 기다린다.
const BATCH = argv.includes("--batch");
// --export <file>: 감독별 판단 단서(로마자·출생지·원문·ko/별칭)를 JSONL 로 쓰고 끝. LLM·DB 쓰기 없음.
// --import <dir|file>: 외부에서 만든 음역 JSONL({id, roman, ko})을 캐시로 쓰고 LLM 은 부르지 않는다 (2026-12-21 — Claude 세션 직접 음역분).
const EXPORT = argVal("--export");
const IMPORT = argVal("--import");
if (!(LIMIT > 0) || SAMPLE < 0 || (APPLY && SAMPLE)) {
  console.error("[person-names] --limit 은 양수, --sample 은 --apply 와 같이 못 씀");
  process.exit(1);
}
const limiter = new RateLimiter(Number(argVal("--rps") ?? "30"));
const PAGE = 1000;
const CHUNK = 40;
// USD / 1M tokens (2026-12 OpenAI 공시가). 비용 보고용.
const PRICE: Record<string, [number, number]> = { "gpt-5.5": [5, 30], "gpt-4.1": [2, 8], "gpt-4.1-mini": [0.4, 1.6], "gpt-4o-mini": [0.15, 0.6], "gpt-4o": [2.5, 10] };

type Resolved = { id: number; old: string[]; name_ko?: string; source?: "ko" | "alias" | "translit"; source_name?: string; birth?: string };
type Cached = { id: number; model: string; roman: string; ko: string };

async function main(): Promise<void> {
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  // 1) 한글이 아닌 감독 id → 표기들. 이미 표에 있는 감독은 뺀다(표 없으면 전부).
  const pairs = new Map<number, Set<string>>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db
      .from("tmdb_metadata")
      .select("director_tmdb_id, director")
      .not("director_tmdb_id", "is", null)
      .not("director", "match", "[가-힣]")
      .order("tmdb_id")
      .order("media_type")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`pull 실패: ${error.message}`);
    for (const r of data ?? []) {
      if (!r.director || koreanNameOrNull(r.director)) continue;
      const id = r.director_tmdb_id as number;
      if (!pairs.has(id)) pairs.set(id, new Set());
      pairs.get(id)!.add(r.director as string);
    }
    if ((data ?? []).length < PAGE) break;
  }
  const done = new Map<number, string>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db.from("tmdb_person_names").select("person_id, name_ko").order("person_id").range(from, from + PAGE - 1);
    if (error) {
      if (APPLY) throw new Error(`tmdb_person_names 조회 실패 — 마이그레이션 먼저: ${error.message}`);
      console.log(`[person-names] tmdb_person_names 없음/조회 실패 — 전부 대상 (${error.message})`);
      break;
    }
    for (const r of data ?? []) done.set(r.person_id as number, r.name_ko as string);
    if ((data ?? []).length < PAGE) break;
  }
  // 표에 있는데 director 가 아직 한글이 아닌 감독 = 지난 실행의 UPDATE 실패분 → 조회·LLM 없이 다시 맞춘다.
  const reconcile: Resolved[] = [...pairs].filter(([id]) => done.has(id)).map(([id, names]) => ({ id, old: [...names], name_ko: done.get(id) }));
  let work = [...pairs].filter(([id]) => !done.has(id));
  console.log(`[person-names] 한글 아닌 감독 ${pairs.size}명 · 표에 있음 ${done.size}(재조정 ${reconcile.length}) · 대상 ${work.length} apply=${APPLY}`);
  if (SAMPLE) work = shuffle(work).slice(0, SAMPLE);
  work = work.slice(0, LIMIT);

  // 2) person 조회 → ko 번역/한글 별칭, 없으면 로마자 이름을 음역 후보로.
  const out: Resolved[] = [];
  let fetched = 0;
  await Promise.all(
    work.map(async ([id, names]) => {
      const r: Resolved = { id, old: [...names] };
      out.push(r);
      try {
        const p = await tmdbGet({ tmdb_id: id, media_type: "person" }, "", limiter, TMDB_API_KEY!, "&append_to_response=translations");
        r.birth = (p.place_of_birth as string | null) ?? undefined;
        const hangul = pickHangulName(p);
        if (hangul) Object.assign(r, { name_ko: hangul.name, source: hangul.source });
        else r.source_name = pickRomanName(p);
      } catch (e) {
        console.warn(`person ${id} 실패: ${e}`);
      }
      if (++fetched % 500 === 0) console.log(`  person ${fetched}/${work.length}`);
    }),
  );

  if (EXPORT) {
    mkdirSync(dirname(EXPORT), { recursive: true });
    const lines = out
      .sort((a, b) => a.id - b.id)
      .map((r) => JSON.stringify({ id: r.id, roman: r.source_name ?? null, birth: r.birth ?? null, mirror: r.old, ko: r.name_ko ?? null, source: r.source ?? null }));
    writeFileSync(EXPORT, lines.join("\n") + "\n");
    const need = out.filter((r) => !r.name_ko && r.source_name).length;
    return console.log(`[person-names] export ${out.length}명 → ${EXPORT} (음역 필요 ${need})`);
  }

  // 3) 음역 — 캐시에 없는 것만 LLM (--import 면 LLM 없이 파일만).
  const cache = new Map<number, Cached>();
  const cacheFiles = IMPORT
    ? statSync(IMPORT).isDirectory()
      ? readdirSync(IMPORT).filter((f) => f.endsWith(".jsonl")).sort().map((f) => join(IMPORT, f))
      : [IMPORT]
    : existsSync(CACHE) ? [CACHE] : [];
  for (const file of cacheFiles) {
    for (const line of readFileSync(file, "utf8").split("\n")) {
      try {
        if (line) {
          const c = JSON.parse(line) as Cached;
          const ko = validName(c.ko);
          if (ko) cache.set(c.id, { ...c, ko, model: c.model ?? "claude" });
        }
      } catch {
        /* 중단으로 반쯤 쓰인 줄 — 건너뛰고 다시 생성 */
      }
    }
  }
  const todo = IMPORT ? [] : out.filter((r) => !r.name_ko && r.source_name && cache.get(r.id)?.roman !== r.source_name);
  const usage = { in: 0, out: 0 };
  mkdirSync(dirname(CACHE), { recursive: true });
  const chunks: Resolved[][] = [];
  for (let i = 0; i < todo.length; i += CHUNK) chunks.push(todo.slice(i, i + CHUNK));
  const batchRes = BATCH && chunks.length ? await runBatch(chunks, usage) : null;
  for (const [i, chunk] of chunks.entries()) {
    const res = batchRes ?? (await transliterate(chunk, usage));
    for (const r of chunk) {
      const ko = validName(res.get(r.id));
      if (!ko) continue;
      const c: Cached = { id: r.id, model: MODEL, roman: r.source_name!, ko };
      cache.set(r.id, c);
      appendFileSync(CACHE, JSON.stringify(c) + "\n");
    }
    if (!batchRes) console.log(`  음역 ${Math.min((i + 1) * CHUNK, todo.length)}/${todo.length}`);
  }
  for (const r of out) {
    const c = cache.get(r.id);
    if (!r.name_ko && r.source_name && c?.roman === r.source_name) Object.assign(r, { name_ko: c.ko, source: "translit" });
  }

  // 4) 출력
  out.sort((a, b) => a.id - b.id);
  if (SAMPLE) {
    console.log("\n| person_id | 미러 표기 | 로마자 | 결과 | 출처 | 출생지 |\n|---|---|---|---|---|---|");
    for (const r of out) console.log(`| ${r.id} | ${r.old.join(" / ")} | ${r.source_name ?? "—"} | ${r.name_ko ?? "(숨김)"} | ${r.source ?? "—"} | ${r.birth ?? "—"} |`);
  } else {
    for (const r of out) console.log(`${r.id}\t${r.old.join("|")}\t→ ${r.name_ko ?? "(숨김)"}\t${r.source ?? ""}`);
  }
  const by = (s?: string) => out.filter((r) => r.source === s).length;
  const [pi, po] = (PRICE[MODEL] ?? [NaN, NaN]).map((x) => (BATCH ? x / 2 : x));
  console.log(
    `[person-names] ko ${by("ko")} · alias ${by("alias")} · 음역 ${by("translit")} · 숨김 ${out.filter((r) => !r.name_ko).length}` +
      (IMPORT ? ` · import ${IMPORT} (LLM 호출 없음)` : ` · LLM ${MODEL} 토큰 in ${usage.in} / out ${usage.out} ≈ $${((usage.in * pi + usage.out * po) / 1e6).toFixed(4)}`),
  );
  if (!APPLY) return console.log("[person-names] dry-run — DB 쓰기 없음");

  // 5) 저장: 표 upsert → 그 감독 행 director 교체. 숨김(로마자 없음)은 저장 안 함 — 원문 유지, 화면이 숨긴다.
  const rows = out.filter((r) => r.name_ko).map((r) => ({ person_id: r.id, name_ko: r.name_ko!, source: r.source!, source_name: r.source === "translit" ? r.source_name : null }));
  for (let i = 0; i < rows.length; i += PAGE) {
    const { error } = await db.from("tmdb_person_names").upsert(rows.slice(i, i + PAGE), { onConflict: "person_id" });
    if (error) throw new Error(`tmdb_person_names upsert 실패: ${error.message}`);
  }
  let updated = 0;
  let n = 0;
  let failed = 0;
  await Promise.all(
    [...out.filter((r) => r.name_ko), ...reconcile].map(async (r) => {
      await limiter.acquire(); // DB 동시 요청 상한 겸용
      const { count, error } = await db
        .from("tmdb_metadata")
        .update({ director: r.name_ko }, { count: "exact" })
        .in("media_type", ["movie", "tv"]) // 인덱스 (media_type, director_tmdb_id)
        .eq("director_tmdb_id", r.id)
        .in("director", r.old);
      if (error) {
        failed++;
        console.warn(`update 실패 ${r.id}: ${error.message}`);
      }
      updated += count ?? 0;
      if (++n % 1000 === 0) console.log(`  update ${n}/${rows.length}`);
    }),
  );
  console.log(`[person-names] 저장 ${rows.length}명 · 재조정 ${reconcile.length}명 · 행 ${updated} · 실패 ${failed}`);
  if (failed) process.exitCode = 1; // 다음 실행이 재조정으로 다시 맞춘다
}

const PROMPT = `너는 한국 영화 매체의 인명 표기 담당이다. 감독 이름(로마자)을 한글로 옮긴다.
규칙:
1. 국내 영화 매체·포털에서 널리 쓰는 표기가 있으면 그것을 쓴다 (예: Hayao Miyazaki → 미야자키 하야오, Wong Kar-wai → 왕가위, Christopher Nolan → 크리스토퍼 놀란).
2. 없으면 국립국어원 외래어 표기법을 따른다. 출생지로 원어를 판단해 그 언어의 발음 기준으로 적는다 (프랑스인은 프랑스어, 독일인은 독일어 발음).
3. 일본·중국·대만·홍콩·한국·베트남 인물은 성을 먼저 쓴다. 로마자가 '이름 성' 순서여도(예: Osamu Dezaki) 성을 앞으로 (데자키 오사무).
4. 일본어는 표기법대로 어두 거센소리를 쓰지 않는다 (Tsutsumi → 쓰쓰미, Kato → 가토). 장음은 적지 않는다.
5. 영어 이름이 앞에 붙은 홍콩·대만식 이름(예: Steve Chan Chi Fat)은 영어 이름과 성만 쓴다 (스티브 찬).
6. 성과 이름 사이는 한 칸 띄운다. 이니셜은 로마자 그대로 둔다 (J.J. Abrams → J.J. 에이브럼스).
7. 모든 입력에 답한다. 확신이 없어도 가장 그럴듯한 표기를 적는다.
JSON 으로만 답한다: {"results":[{"id":<id>,"ko":"<한글>"}]}`;

type Completion = { choices: { message: { content: string } }[]; usage: { prompt_tokens: number; completion_tokens: number } };
const AUTH = () => ({ Authorization: `Bearer ${OPENAI_API_KEY}` });

function requestBody(chunk: Resolved[]) {
  const input = chunk.map((r) => ({ id: r.id, name: r.source_name, birthplace: r.birth ?? null, original: r.old.find((o) => o !== r.source_name) ?? null }));
  return {
    model: MODEL,
    ...(MODEL.startsWith("gpt-4") ? { temperature: 0 } : {}), // 추론 모델은 temperature 미지원
    response_format: { type: "json_object" },
    messages: [{ role: "system", content: PROMPT }, { role: "user", content: JSON.stringify(input) }],
  };
}

/** 응답 → id→이름. 입력에 없던 id 는 버린다 (다른 사람 이름이 섞이지 않게). */
function parseCompletion(j: Completion, ids: Set<number>, usage: { in: number; out: number }, into = new Map<number, string>()) {
  usage.in += j.usage.prompt_tokens;
  usage.out += j.usage.completion_tokens;
  const parsed = JSON.parse(j.choices[0].message.content) as { results?: { id: number; ko: string }[] };
  for (const x of parsed.results ?? []) if (ids.has(Number(x.id))) into.set(Number(x.id), String(x.ko ?? "").trim());
  return into;
}

async function openai(path: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(`https://api.openai.com/v1${path}`, { ...init, headers: { ...AUTH(), ...init?.headers } });
  if (!res.ok) throw new Error(`OpenAI ${path} ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res;
}

/**
 * Batch API — 청크마다 요청 1줄 JSONL 업로드 → 배치 생성 → 완료까지 1분 간격 대기 → 결과 파싱.
 * 배치 id 는 `${CACHE}.batch.json` 에 남겨 재실행 시 새로 만들지 않고 이어서 기다린다(중복 과금 방지).
 */
async function runBatch(chunks: Resolved[][], usage: { in: number; out: number }): Promise<Map<number, string>> {
  const stateFile = `${CACHE}.batch.json`;
  let state = existsSync(stateFile) ? (JSON.parse(readFileSync(stateFile, "utf8")) as { batchId: string; ids: number[][] }) : null;
  if (!state) {
    const jsonl = chunks.map((c, i) => JSON.stringify({ custom_id: `c${i}`, method: "POST", url: "/v1/chat/completions", body: requestBody(c) })).join("\n");
    const form = new FormData();
    form.append("purpose", "batch");
    form.append("file", new Blob([jsonl], { type: "application/jsonl" }), "person-names.jsonl");
    const file = (await (await openai("/files", { method: "POST", body: form })).json()) as { id: string };
    const batch = (await (
      await openai("/batches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input_file_id: file.id, endpoint: "/v1/chat/completions", completion_window: "24h" }),
      })
    ).json()) as { id: string };
    state = { batchId: batch.id, ids: chunks.map((c) => c.map((r) => r.id)) };
    writeFileSync(stateFile, JSON.stringify(state));
    console.log(`[person-names] 배치 생성 ${batch.id} (요청 ${chunks.length}건) — 끊기면 같은 명령으로 이어서 대기`);
  } else console.log(`[person-names] 기존 배치 ${state.batchId} 이어서 대기`);

  for (;;) {
    const b = (await (await openai(`/batches/${state.batchId}`)).json()) as {
      status: string;
      output_file_id?: string;
      error_file_id?: string;
      request_counts?: { completed: number; failed: number; total: number };
    };
    console.log(`  배치 ${b.status} ${b.request_counts?.completed ?? 0}/${b.request_counts?.total ?? "?"} (실패 ${b.request_counts?.failed ?? 0})`);
    if (["failed", "expired", "cancelled"].includes(b.status) && !b.output_file_id) {
      rmSync(stateFile);
      throw new Error(`배치 ${b.status} — 상태 파일 지웠으니 다시 실행하면 새 배치`);
    }
    if (b.status === "completed" || (["expired", "cancelled"].includes(b.status) && b.output_file_id)) {
      const out = new Map<number, string>();
      const text = b.output_file_id ? await (await openai(`/files/${b.output_file_id}/content`)).text() : "";
      for (const line of text.split("\n").filter(Boolean)) {
        const r = JSON.parse(line) as { custom_id: string; response?: { status_code: number; body: Completion } };
        if (r.response?.status_code !== 200) continue; // 실패분은 캐시에 안 남아 다음 실행이 다시 처리
        try {
          parseCompletion(r.response.body, new Set(state.ids[Number(r.custom_id.slice(1))]), usage, out);
        } catch {
          /* JSON 아닌 응답 — 다음 실행에서 다시 */
        }
      }
      rmSync(stateFile);
      return out;
    }
    await new Promise((r) => setTimeout(r, 60_000));
  }
}

async function transliterate(chunk: Resolved[], usage: { in: number; out: number }): Promise<Map<number, string>> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...AUTH() },
        body: JSON.stringify(requestBody(chunk)),
      });
      if (!res.ok) {
        // 429·5xx 만 재시도. 모델 없음·인증 같은 4xx 는 전체 중단 (빈 결과로 조용히 끝나지 않게).
        if (res.status !== 429 && res.status < 500) {
          console.error(`[person-names] OpenAI ${res.status} — 중단 (--model ${MODEL} 확인)`);
          process.exit(1);
        }
        throw new Error(`OpenAI ${res.status}`);
      }
      return parseCompletion((await res.json()) as Completion, new Set(chunk.map((r) => r.id)), usage);
    } catch (e) {
      console.warn(`음역 재시도 ${attempt + 1}: ${e}`);
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
    }
  }
  return new Map();
}

/** 한글·공백·이니셜(로마자 대문자·점)·가운뎃점·하이픈만, 40자 이하 — 설명·괄호·한자가 섞인 응답은 버린다. */
function validName(s: string | undefined): string | undefined {
  const t = s?.trim();
  return t && t.length <= 40 && /^[가-힣A-Z.\s·\-]+$/.test(t) && koreanNameOrNull(t) ? t : undefined;
}

/** 결정적 셔플 — 샘플 재현용. */
function shuffle<T>(a: T[]): T[] {
  let s = 20261221;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
