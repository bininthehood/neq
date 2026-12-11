import { describe, it, expect, afterEach, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("toqr", async (orig) => {
  const m = await orig<typeof import("toqr")>();
  return { toQR: vi.fn(m.toQR) };
});
import { toQR } from "toqr";
import { GET } from "../route";

afterEach(() => vi.unstubAllEnvs());

function qr(s: string) {
  return GET(new NextRequest(`https://neq.me/go/qr?s=${encodeURIComponent(s)}`));
}

describe("GET /go/qr", () => {
  it("검증된 출처의 App Store 캠페인 링크(pt·ct)를 SVG 로", async () => {
    vi.stubEnv("APPSTORE_PROVIDER_TOKEN", "12345");
    const res = qr("comm-clien-12");
    expect(res.headers.get("content-type")).toBe("image/svg+xml");
    expect(await res.text()).toMatch(/^<svg [^>]*viewBox="0 0 \d+ \d+"/);
    const u = new URL(vi.mocked(toQR).mock.calls.at(-1)![0] as string);
    expect(u.host).toBe("apps.apple.com");
    expect(u.searchParams.get("ct")).toBe("comm-clien-12");
    expect(u.searchParams.get("pt")).toBe("12345");
  });

  it("형식 틀린 출처는 other", () => {
    qr("<script>");
    expect(new URL(vi.mocked(toQR).mock.calls.at(-1)![0] as string).searchParams.get("ct")).toBe("other");
  });
});
