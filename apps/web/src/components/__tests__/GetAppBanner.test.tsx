import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const track = vi.fn();
vi.mock("@/lib/analytics", () => ({ track: (...a: unknown[]) => track(...a) }));

import GetAppBanner from "../GetAppBanner";

const MAC_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15";

async function setup(search: string, maxTouchPoints = 0) {
  window.history.replaceState(null, "", `/discover${search}`);
  vi.stubGlobal("navigator", { ...navigator, userAgent: MAC_UA, maxTouchPoints });
  render(<GetAppBanner />);
  await act(() => new Promise((r) => setTimeout(r, 0)));
}

describe("GetAppBanner", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    track.mockReset();
  });

  it("?go 없으면 안 보임", async () => {
    await setup("");
    expect(screen.queryByText("iPhone으로 받기")).toBeNull();
    expect(track).not.toHaveBeenCalled();
  });

  it("노출 1회 기록, ?go 는 URL 에서 지우고 internal 은 유지, QR 펼침", async () => {
    await setup("?go=ig_bio&internal=1");
    expect(track).toHaveBeenCalledWith("go_banner_shown", { source: "ig_bio" });
    expect(window.location.search).toBe("?internal=1");
    fireEvent.click(screen.getByText("iPhone으로 받기"));
    expect(track).toHaveBeenCalledWith("go_banner_qr_opened", { source: "ig_bio" });
    expect(screen.getByAltText(/QR/).getAttribute("src")).toBe("/go/qr?s=ig_bio");
    fireEvent.click(screen.getByLabelText("배너 닫기"));
    expect(screen.queryByText("QR 닫기")).toBeNull();
  });

  it("허용 안 된 출처는 other 로", async () => {
    await setup("?go=%3Cx%3E");
    expect(track).toHaveBeenCalledWith("go_banner_shown", { source: "other" });
  });

  it("iPad(Mac UA + 터치)는 QR 대신 App Store 링크", async () => {
    await setup("?go=ig_bio", 5);
    expect(screen.queryByText("iPhone으로 받기")).toBeNull();
    expect(screen.getByText("App Store에서 받기").getAttribute("href")).toBe("/go?utm_source=ig_bio&to=store");
  });
});
