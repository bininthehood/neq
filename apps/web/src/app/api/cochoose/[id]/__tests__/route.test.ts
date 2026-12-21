import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// 아주 작은 가짜 supabase — 테이블 2개를 메모리 배열로
type Row = Record<string, unknown>;
let rooms: Row[] = [];
let members: Row[] = [];
function from(table: string) {
  const rows = () => (table === "cochoose_rooms" ? rooms : members);
  const filters: [string, unknown][] = [];
  const match = (r: Row) => filters.every(([k, v]) => r[k] === v);
  const q = {
    select: () => q,
    eq: (k: string, v: unknown) => (filters.push([k, v]), q),
    is: (k: string, v: unknown) => (filters.push([k, v]), q),
    maybeSingle: async () => ({ data: rows().find(match) ?? null, error: null }),
    then: (res: (v: unknown) => void) => res({ data: rows().filter(match), error: null }),
    insert: async (row: Row) => {
      if (members.some((m) => m.room_id === row.room_id && (m.member_id === row.member_id || m.role === row.role))) {
        return { error: { code: "23505", message: "dup" } };
      }
      members.push({ likes: [], completed_at: null, ...row });
      return { error: null };
    },
    update: (patch: Row) => ({
      eq: (k: string, v: unknown) => (filters.push([k, v]), {
        eq: (k2: string, v2: unknown) => (filters.push([k2, v2]), {
          is: async (k3: string, v3: unknown) => {
            filters.push([k3, v3]);
            members.filter(match).forEach((r) => Object.assign(r, patch));
            return { error: null };
          },
        }),
      }),
    }),
  };
  return q;
}
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: async () => ({ allowed: true, remaining: 1 }) }));
const admin = vi.fn(() => ({ from }));
vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: () => admin() }));

const { GET, POST } = await import("../route");
const ROOM = "AbCdEf2345";
const H = "11111111-1111-4111-8111-111111111111";
const G = "22222222-2222-4222-8222-222222222222";
const X = "33333333-3333-4333-8333-333333333333";
const params = { params: Promise.resolve({ id: ROOM }) };
const post = (body: unknown) =>
  POST(new NextRequest(`http://x/api/cochoose/${ROOM}`, { method: "POST", body: JSON.stringify(body) }), params);
const get = (m: string) => GET(new NextRequest(`http://x/api/cochoose/${ROOM}?m=${m}`), params);

beforeEach(() => {
  rooms = [{ id: ROOM, deck: ["movie:1", "tv:1", "movie:2"].map((key) => ({ key, title: key, poster: null, year: "" })) }];
  members = [{ room_id: ROOM, member_id: H, role: "host", likes: [], completed_at: null }];
});

describe("/api/cochoose/:id", () => {
  it("guest 참여 → 세 번째 사람은 409", async () => {
    const j = await (await post({ memberId: G, action: "join", source: "cochoose_invite" })).json();
    expect(j.me).toEqual({ role: "guest", done: false });
    expect((await post({ memberId: X, action: "join" })).status).toBe(409);
  });

  it("같은 사람 재참여는 그대로", async () => {
    await post({ memberId: G, action: "join" });
    expect((await post({ memberId: G, action: "join" })).status).toBe(200);
  });

  it("한쪽만 끝 → 대기, 둘 다 끝 → 겹친 작품만", async () => {
    await post({ memberId: G, action: "join" });
    const a = await (await post({ memberId: H, action: "finish", likes: ["movie:1", "tv:1"] })).json();
    expect(a).toMatchObject({ partnerJoined: true, matches: null });
    const b = await (await post({ memberId: G, action: "finish", likes: ["tv:1", "movie:2", "movie:9"] })).json();
    expect(b.matches.map((d: { key: string }) => d.key)).toEqual(["tv:1"]);
    expect((await (await get(H)).json()).matches).toHaveLength(1);
  });

  it("멤버 아닌 사람의 finish 는 403, 잘못된 id·body 는 4xx", async () => {
    expect((await post({ memberId: X, action: "finish", likes: [] })).status).toBe(403);
    expect((await post({ memberId: "nope", action: "join" })).status).toBe(400);
    expect((await GET(new NextRequest("http://x"), { params: Promise.resolve({ id: "bad" }) })).status).toBe(404);
  });

  it("두 번째 finish 는 처음 결과를 덮지 않음", async () => {
    await post({ memberId: G, action: "join" });
    await post({ memberId: H, action: "finish", likes: ["movie:1"] });
    await post({ memberId: H, action: "finish", likes: ["tv:1"] });
    const b = await (await post({ memberId: G, action: "finish", likes: ["movie:1", "tv:1"] })).json();
    expect(b.matches.map((d: { key: string }) => d.key)).toEqual(["movie:1"]);
  });

  it("동시 참여: 자리 확인 뒤 다른 사람이 먼저 들어오면(23505) 409", async () => {
    // 첫 load 는 host 만 보이고, insert 직전에 다른 guest 가 들어온 상황
    const realFrom = from;
    let raced = false;
    vi.mocked(admin).mockImplementation(() => ({
      from: (t: string) => {
        if (t === "cochoose_members" && !raced) {
          const q = realFrom(t);
          const insert = q.insert;
          q.insert = async (row: Row) => {
            raced = true;
            members.push({ room_id: ROOM, member_id: G, role: "guest", likes: [], completed_at: null });
            return insert(row);
          };
          return q;
        }
        return realFrom(t);
      },
    }));
    expect((await post({ memberId: X, action: "join" })).status).toBe(409);
    vi.mocked(admin).mockImplementation(() => ({ from }));
  });

  it("상대 member_id 는 응답에 없음", async () => {
    await post({ memberId: G, action: "join" });
    expect(JSON.stringify(await (await get(G)).json())).not.toContain(H);
  });
});
