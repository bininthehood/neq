/**
 * getCredits 감독 이름 규칙 (2026-12-21 제임스 결정):
 *   TMDB 한글 → 미러 tmdb_person_names 저장값 → 없으면 감독 숨김(null). 출연은 그대로.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

let stored: { data: unknown; error: unknown } | Error = { data: null, error: null };
const eqIds: unknown[] = [];
vi.mock("../supabase-admin", () => {
  const chain = {
    select: () => chain,
    eq: (_c: string, v: unknown) => (eqIds.push(v), chain),
    abortSignal: () => chain,
    maybeSingle: async () => {
      if (stored instanceof Error) throw stored;
      return stored;
    },
  };
  return { supabaseMirror: () => ({ from: () => chain }) };
});

const credits = (director: string, cast: string[] = ["Ian McKellen"]) => ({
  crew: [{ id: 578, name: director, job: "Director" }],
  cast: cast.map((name, i) => ({ id: i + 1, name })),
});

describe("getCredits 감독 이름", () => {
  beforeEach(() => {
    eqIds.length = 0;
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  const run = async (body: unknown) => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body))));
    const { getCredits } = await import("../tmdb");
    return getCredits(120, "movie");
  };

  it("영문 감독 + 저장값 → 저장된 한글 이름, 출연은 그대로", async () => {
    stored = { data: { name_ko: "피터 잭슨" }, error: null };
    const r = await run(credits("Peter Jackson"));
    expect(r.director).toBe("피터 잭슨");
    expect(r.directorMember?.name).toBe("피터 잭슨");
    expect(r.cast).toEqual(["Ian McKellen"]);
    expect(eqIds).toEqual([578]); // 감독만 조회
  });

  it("저장값 없음·표 없음·예외 → 감독 숨김", async () => {
    stored = { data: null, error: null };
    expect((await run(credits("Peter Jackson"))).directorMember).toBeNull();
    stored = { data: null, error: { code: "PGRST205", message: "no table" } };
    expect((await run(credits("Peter Jackson"))).director).toBeNull();
    stored = new Error("timeout");
    expect((await run(credits("Peter Jackson"))).director).toBeNull();
  });

  it("TMDB 이름이 한글이면 미러 조회 0", async () => {
    const r = await run(credits("박찬욱"));
    expect(r.director).toBe("박찬욱");
    expect(eqIds).toEqual([]);
  });
});
