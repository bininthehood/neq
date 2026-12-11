import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const insert = vi.fn();
const rate = vi.fn();
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: (...a: unknown[]) => rate(...a) }));
vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: () => ({ from: () => ({ insert }) }) }));

const { POST } = await import("../route");
const ok = { email: "Fan@Example.com", country: "PH", services: ["viki"], ct: "glb-1" };
const req = (body: unknown) =>
  new NextRequest("http://x/api/waitlist", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) });

beforeEach(() => {
  insert.mockReset().mockResolvedValue({ error: null });
  rate.mockReset().mockResolvedValue({ allowed: true, remaining: 4 });
});

describe("POST /api/waitlist", () => {
  it("정상 → 정규화해서 insert, 200", async () => {
    expect((await POST(req(ok))).status).toBe(200);
    expect(insert).toHaveBeenCalledWith({ email: "fan@example.com", country: "PH", services: ["viki"], ct: "glb-1" });
  });

  it("중복(23505)도 200 — 등록 여부를 드러내지 않음", async () => {
    insert.mockResolvedValue({ error: { code: "23505", message: "dup" } });
    expect((await POST(req(ok))).status).toBe(200);
  });

  it("허니팟 → 200, insert 없음", async () => {
    expect((await POST(req({ ...ok, hp_check: "x" }))).status).toBe(200);
    expect(insert).not.toHaveBeenCalled();
  });

  it("잘못된 입력·JSON·CHECK 위반 → 400", async () => {
    expect((await POST(req({ ...ok, email: "nope" }))).status).toBe(400);
    expect((await POST(req("{"))).status).toBe(400);
    insert.mockResolvedValue({ error: { code: "23514", message: "check" } });
    expect((await POST(req(ok))).status).toBe(400);
  });

  it("큰 본문 → 413, insert 없음", async () => {
    const big = new NextRequest("http://x/api/waitlist", {
      method: "POST",
      body: JSON.stringify(ok),
      headers: { "content-length": "5000" },
    });
    expect((await POST(big)).status).toBe(413);
    expect(insert).not.toHaveBeenCalled();
  });

  it("DB 오류 → 503", async () => {
    insert.mockResolvedValue({ error: { code: "42P01", message: "missing" } });
    expect((await POST(req(ok))).status).toBe(503);
  });

  it("rate limit → 429 + Retry-After, insert 없음", async () => {
    rate.mockResolvedValue({ allowed: false, remaining: 0 });
    const res = await POST(req(ok));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("600");
    expect(insert).not.toHaveBeenCalled();
  });
});
