import { describe, it, expect, vi } from "vitest";

describe("checkRateLimit (in-memory)", () => {
  it("prefix 별로 카운터가 나뉘고 max 에서 막는다", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    const { checkRateLimit } = await import("../rate-limit");
    const wl = { prefix: "wl", max: 5, windowSeconds: 600 };
    for (let i = 0; i < 5; i++) expect((await checkRateLimit("1.1.1.1", wl)).allowed).toBe(true);
    expect((await checkRateLimit("1.1.1.1", wl)).allowed).toBe(false);
    expect((await checkRateLimit("1.1.1.1")).allowed).toBe(true); // recommend 기본 카운터는 별개
    expect((await checkRateLimit("2.2.2.2", wl)).allowed).toBe(true);
  });
});
