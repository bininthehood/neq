import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const inserted: Record<string, unknown>[] = [];
const deleted: string[] = [];
let failHost = false;
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: async () => ({ allowed: true, remaining: 1 }) }));
vi.mock("@/lib/supabase-admin", () => ({
  supabaseAdmin: () => ({
    from: (t: string) => ({
      insert: async (row: Record<string, unknown>) => {
        if (t === "cochoose_members" && failHost) return { error: { code: "XX", message: "boom" } };
        inserted.push({ t, ...row });
        return { error: null };
      },
      delete: () => ({ eq: async (_k: string, v: string) => (deleted.push(v), { error: null }) }),
    }),
  }),
}));
const trending = vi.fn();
vi.mock("@/lib/tmdb", () => ({ getTrending: (...a: unknown[]) => trending(...a), posterUrl: (p: string) => `img${p}` }));

const { POST } = await import("../route");
const H = "11111111-1111-4111-8111-111111111111";
const req = (body: unknown) => new NextRequest("http://x/api/cochoose", { method: "POST", body: JSON.stringify(body) });
const item = (id: number, media_type: string, poster_path: string | null) => ({ id, media_type, title: `t${id}`, poster_path, release_date: "2026-01-01" });

beforeEach(() => {
  inserted.length = 0;
  deleted.length = 0;
  failHost = false;
  trending.mockReset().mockImplementation(async (_w: string, page: number) =>
    page === 1 ? [item(1, "movie", "/a"), item(1, "movie", "/a"), item(1, "tv", "/b"), item(2, "movie", null)] : Array.from({ length: 30 }, (_, i) => item(100 + i, "movie", "/p")),
  );
});

describe("POST /api/cochoose", () => {
  it("덱: movie/tv 구분 중복 제거·포스터 없는 것 제외·20편, host 저장", async () => {
    const res = await POST(req({ memberId: H, source: "Threads" }));
    expect(res.status).toBe(200);
    const room = inserted.find((r) => r.t === "cochoose_rooms") as { deck: { key: string }[]; source: string };
    expect(room.deck).toHaveLength(20);
    expect(room.deck.slice(0, 3).map((d) => d.key)).toEqual(["movie:1", "tv:1", "movie:100"]);
    expect(room.source).toBe("threads");
    expect(inserted.find((r) => r.t === "cochoose_members")).toMatchObject({ member_id: H, role: "host" });
  });

  it("잘못된 memberId 400, 트렌딩 비면 503", async () => {
    expect((await POST(req({ memberId: "x" }))).status).toBe(400);
    trending.mockResolvedValue([]);
    expect((await POST(req({ memberId: H }))).status).toBe(503);
  });

  it("host 저장 실패 → 방을 지우고 503", async () => {
    failHost = true;
    const res = await POST(req({ memberId: H }));
    expect(res.status).toBe(503);
    expect(deleted).toHaveLength(1);
  });
});
