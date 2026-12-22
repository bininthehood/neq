import { describe, it, expect, vi, beforeEach } from "vitest";

const trending = vi.fn();
vi.mock("@/lib/tmdb", () => ({ getTrending: (...a: unknown[]) => trending(...a), posterUrl: (p: string | null) => (p ? `img${p}` : null) }));

const { GET } = await import("../route");
const get = (q: string) => GET(new Request(`http://x/api/trending${q}`));
const t = (id: number, media_type: string, poster_path: string | null = "/p") => ({ id, media_type, title: `t${id}`, poster_path });

beforeEach(() => {
  trending.mockReset();
  vi.unstubAllGlobals();
});

describe("GET /api/trending?list=", () => {
  it("week: mediaType 포함 RelatedWork + 두 페이지 성공 시 CDN 캐시", async () => {
    trending.mockImplementation(async (_w: string, page: number) => (page === 1 ? [t(1, "tv"), t(2, "movie", null)] : [t(3, "movie")]));
    const res = await get("?list=week");
    expect(await res.json()).toEqual([
      { id: 1, title: "t1", posterUrl: "img/p", year: "", mediaType: "tv" },
      { id: 3, title: "t3", posterUrl: "img/p", year: "", mediaType: "movie" },
    ]);
    expect(res.headers.get("Cache-Control")).toContain("s-maxage=3600");
  });

  it("한 페이지 실패 → 받은 만큼 주되 캐시 안 함", async () => {
    trending.mockImplementation(async (_w: string, page: number) => (page === 1 ? [t(1, "tv")] : []));
    const res = await get("?list=week");
    expect((await res.json()).length).toBe(1);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("short: discover/tv 미니시리즈 + KR 구독, mediaType=tv", async () => {
    const fetchMock = vi.fn(async () => Response.json({ results: [{ id: 9, name: "s9", poster_path: "/s", first_air_date: "2025-03-01" }] }));
    vi.stubGlobal("fetch", fetchMock);
    const res = await get("?list=short");
    expect(await res.json()).toEqual([
      { id: 9, title: "s9", posterUrl: "img/s", year: "2025", mediaType: "tv" },
      { id: 9, title: "s9", posterUrl: "img/s", year: "2025", mediaType: "tv" },
    ]);
    const url = String((fetchMock.mock.calls[0] as unknown[])[0]);
    expect(url).toContain("discover/tv?");
    expect(url).toContain("with_type=2");
    expect(url).toContain("watch_region=KR");
  });

  it("모르는 이름·프로토타입 키 → 400", async () => {
    expect((await get("?list=nope")).status).toBe(400);
    expect((await get("?list=toString")).status).toBe(400);
    expect((await get("?list=constructor")).status).toBe(400);
  });
});

describe("GET /api/trending (기본 응답)", () => {
  it("각 항목에 장르 풀의 mediaType 포함 — tv 가 movie 로 새지 않음", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      const tv = String(u).includes("discover/tv");
      return Response.json({ results: [{ id: tv ? 2 : 1, title: "x", poster_path: "/p", vote_count: 500 }] });
    }));
    const items = (await (await get("")).json()) as { id: number; mediaType: string }[];
    expect(items.length).toBeGreaterThan(0);
    for (const it of items) expect(it.mediaType).toBe(it.id === 2 ? "tv" : "movie");
  });
});
