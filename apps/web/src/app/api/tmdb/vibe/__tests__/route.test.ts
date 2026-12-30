import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mirror = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase-admin", () => ({ supabaseMirror: mirror }));

import { GET } from "../route";

function query(result: { data: unknown[] | null; error: Error | null }, seen: { ids?: number[] }) {
  const b: Record<string, unknown> = {};
  for (const m of ["select", "eq"]) b[m] = () => b;
  b.in = (_c: string, ids: number[]) => ((seen.ids = ids), b);
  b.then = (resolve: (v: typeof result) => void) => Promise.resolve(result).then(resolve);
  return b;
}
const get = (q: string) => GET(new NextRequest(`http://localhost/api/tmdb/vibe${q}`));

describe("/api/tmdb/vibe", () => {
  beforeEach(() => mirror.mockReset());

  it("ids 를 정리해 조회하고 id → {v,c} 로 돌려준다 (캐시)", async () => {
    const seen: { ids?: number[] } = {};
    mirror.mockReturnValue({ from: () => query({ data: [{ tmdb_id: 155, v: [1, 2, 2, -1, 1, 1], c: [3, 3, 3, 2, 2, 2] }], error: null }, seen) });
    const res = await get("?ids=155,abc,155,-3,27205");
    expect(seen.ids).toEqual([155, 27205]);
    expect(await res.json()).toEqual({ vibes: { "155": { v: [1, 2, 2, -1, 1, 1], c: [3, 3, 3, 2, 2, 2] } } });
    expect(res.headers.get("Cache-Control")).toContain("s-maxage");
  });

  it("ids 없으면 400, 조회 실패는 캐시하지 않는 503", async () => {
    expect((await get("")).status).toBe(400);
    mirror.mockReturnValue({ from: () => query({ data: null, error: new Error("down") }, {}) });
    const res = await get("?ids=1");
    expect(res.status).toBe(503);
    expect(res.headers.get("Cache-Control")).toBeNull();
  });
});
