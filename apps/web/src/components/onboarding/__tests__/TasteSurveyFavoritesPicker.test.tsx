import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const mockTrack = vi.fn();
vi.mock("@/lib/analytics", () => ({ track: (...a: unknown[]) => mockTrack(...a) }));

import TasteSurveyFavoritesPicker from "../TasteSurveyFavoritesPicker";

let searchResponse: () => Response;

beforeEach(() => {
  mockTrack.mockReset();
  vi.stubGlobal("fetch", async (url: string) =>
    url.startsWith("/api/search") ? searchResponse() : new Response("[]"));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const type = (isOnboarding: boolean) => {
  render(<TasteSurveyFavoritesPicker onNext={() => {}} onSkip={() => {}} isOnboarding={isOnboarding} />);
  fireEvent.change(screen.getByPlaceholderText("작품을 검색하세요"), { target: { value: "기생충" } });
};

it("검색 실패는 오류 안내 + 다시 시도, 성공하면 결과로 바뀐다", async () => {
  searchResponse = () => new Response("{}", { status: 502 });
  type(true);
  expect(screen.queryByText("찾는 작품이 없어요")).toBeNull(); // 디바운스 중
  await screen.findByText("검색이 안 됐어요");
  expect(screen.queryByText("찾는 작품이 없어요")).toBeNull();
  expect(mockTrack).toHaveBeenCalledWith("onboarding_search_failed", { reason: "http_error", status: 502 });

  searchResponse = () => new Response(JSON.stringify([{ id: 1, title: "기생충", posterUrl: null, year: "2019" }]));
  fireEvent.click(screen.getByText("다시 시도"));
  await screen.findByLabelText("기생충 선택");
  expect(screen.queryByText("검색이 안 됐어요")).toBeNull();
});

it("진짜 0건이면 '찾는 작품이 없어요', 온보딩 밖 실패는 계측하지 않는다", async () => {
  searchResponse = () => new Response("[]");
  type(false);
  await screen.findByText("찾는 작품이 없어요");
  searchResponse = () => { throw new TypeError("Failed to fetch"); };
  fireEvent.change(screen.getByPlaceholderText("작품을 검색하세요"), { target: { value: "올드보이" } });
  await waitFor(() => screen.getByText("인터넷 연결을 확인하고 다시 시도해 주세요"));
  expect(mockTrack).not.toHaveBeenCalled();
});

it("새 입력으로 취소된 검색은 오류도 계측도 남기지 않는다", async () => {
  let started = false;
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
    if (!url.startsWith("/api/search")) return Promise.resolve(new Response("[]"));
    if (started) {
      return Promise.resolve(new Response(JSON.stringify([{ id: 2, title: "올드보이", posterUrl: null, year: "2003" }])));
    }
    started = true;
    return new Promise((_r, reject) => init!.signal!.addEventListener("abort", () => reject(new Error("Aborted"))));
  });
  type(true);
  await waitFor(() => expect(started).toBe(true));
  fireEvent.change(screen.getByPlaceholderText("작품을 검색하세요"), { target: { value: "올드보이" } });
  await new Promise((r) => setTimeout(r, 50)); // 두 번째 검색의 디바운스 중
  expect(screen.queryByText("검색이 안 됐어요")).toBeNull();
  await screen.findByLabelText("올드보이 선택");
  expect(mockTrack).not.toHaveBeenCalled();
});
