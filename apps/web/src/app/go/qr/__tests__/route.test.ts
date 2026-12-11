import { describe, it, expect, afterEach, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "../route";

afterEach(() => vi.unstubAllEnvs());

describe("GET /go/qr", () => {
  it("검증된 출처로 SVG QR, 형식 틀린 출처도 200 (other)", async () => {
    vi.stubEnv("APPSTORE_PROVIDER_TOKEN", "12345");
    for (const s of ["ig_bio", "<script>"]) {
      const res = GET(new NextRequest(`https://neq.me/go/qr?s=${encodeURIComponent(s)}`));
      expect(res.headers.get("content-type")).toBe("image/svg+xml");
      const svg = await res.text();
      expect(svg).toMatch(/^<svg [^>]*viewBox="0 0 \d+ \d+"/);
      expect(svg).not.toContain("<script");
    }
  });
});
