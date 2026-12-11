import { describe, it, expect } from "vitest";
import { parseCt, validateWaitlist } from "../waitlist";

describe("parseCt", () => {
  it("glb-* 만 통과, 나머지는 direct", () => {
    expect(parseCt("glb-1")).toBe("glb-1");
    expect(parseCt("GLB-reddit-2")).toBe("glb-reddit-2");
    expect(parseCt(null)).toBe("direct");
    expect(parseCt("threads-1")).toBe("direct");
    expect(parseCt("glb-<script>")).toBe("direct");
  });
});

describe("validateWaitlist", () => {
  const ok = { email: " Fan@Example.com ", country: "PH", services: ["viki", "netflix", "viki"], ct: "glb-2" };

  it("정규화: 소문자·trim·서비스 중복 제거", () => {
    expect(validateWaitlist(ok)).toEqual({
      email: "fan@example.com",
      country: "PH",
      services: ["viki", "netflix"],
      ct: "glb-2",
    });
  });

  it("서비스 없음·OTHER 국가 허용", () => {
    expect(validateWaitlist({ ...ok, country: "OTHER", services: [] })?.country).toBe("OTHER");
  });

  it("잘못된 입력 거부", () => {
    expect(validateWaitlist(null)).toBeNull();
    expect(validateWaitlist({ ...ok, email: "nope" })).toBeNull();
    expect(validateWaitlist({ ...ok, email: `${"a".repeat(250)}@x.com` })).toBeNull();
    expect(validateWaitlist({ ...ok, country: "KR" })).toBeNull();
    for (const c of ["GB", "FR", "DE", "IE", "NO", "CH"]) expect(validateWaitlist({ ...ok, country: c })).toBeNull();
    expect(validateWaitlist({ ...ok, services: ["hulu"] })).toBeNull();
    expect(validateWaitlist({ ...ok, services: "netflix" })).toBeNull();
  });
});

describe("isEnWaitlistPath", () => {
  it("/en 과 하위만", async () => {
    const { isEnWaitlistPath } = await import("../waitlist");
    expect(isEnWaitlistPath("/en")).toBe(true);
    expect(isEnWaitlistPath("/en/x")).toBe(true);
    expect(isEnWaitlistPath("/enter")).toBe(false);
    expect(isEnWaitlistPath(null)).toBe(false);
  });
});
