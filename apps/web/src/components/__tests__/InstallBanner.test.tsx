import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

let pathname = "/discover";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

import InstallBanner from "../InstallBanner";

const IOS_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Mobile/15E148 Safari/604.1";

describe("InstallBanner", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  function setup(path: string) {
    pathname = path;
    vi.stubGlobal("navigator", { ...navigator, userAgent: IOS_UA });
    window.matchMedia = vi.fn().mockReturnValue({ matches: false }) as unknown as typeof window.matchMedia;
    render(<InstallBanner />);
  }

  it("iOS Safari 저장 화면에서는 보임", () => {
    setup("/saved");
    expect(screen.queryByText("neq, 앱으로 열기")).not.toBeNull();
  });

  // 회귀: 고정 배너가 온보딩 하단 CTA(맞아요·다음)를 덮어 첫 카드까지 못 감
  // 회귀: 발견 ActionBar(저장 버튼)도 덮음 — 온보딩 A안 첫 화면
  it.each(["/onboarding", "/onboarding/complete", "/discover"])("%s 에서는 숨김", (path) => {
    setup(path);
    expect(screen.queryByText("neq, 앱으로 열기")).toBeNull();
  });
});
