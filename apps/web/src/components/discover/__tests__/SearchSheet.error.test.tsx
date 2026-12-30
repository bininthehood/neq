/** 검색 시트 — 실패와 결과 0건 구분 (렌더). */
import { createRef } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const mockTrack = vi.fn();
vi.mock("@/lib/analytics", () => ({ track: (...a: unknown[]) => mockTrack(...a) }));
let voice: { onResult: (text: string, isFinal: boolean) => void };
vi.mock("@/lib/voice-search", () => ({
  isVoiceSearchSupported: () => true,
  startVoiceRecognition: (opts: typeof voice) => { voice = opts; return { stop: () => {} }; },
}));
vi.mock("../DetailSheet", () => ({ default: () => null }));

import { ToastProvider } from "@neq/design";
import SearchSheet from "../SearchSheet";

const EMPTY = { works: [], directors: [], actors: [] };
let respond: (url: string, init?: RequestInit) => Promise<Response>;

beforeEach(() => {
  mockTrack.mockReset();
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
    url.startsWith("/api/search") ? respond(url, init) : Promise.resolve(new Response("[]")));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const input = () => screen.getByRole("textbox");
const open = () =>
  render(
    <ToastProvider>
      <SearchSheet show sheetY={0} animating={false} bodyRef={createRef()} onClose={() => {}}
        onTouchStart={() => {}} onTouchMove={() => {}} onTouchEnd={() => {}} />
    </ToastProvider>,
  );

it("502 는 오류 안내 + 다시 시도, 다시 불러 0건이면 '찾는 작품이 없어요'", async () => {
  respond = async () => new Response("{}", { status: 502 });
  open();
  fireEvent.change(input(), { target: { value: "기생충" } });
  expect(screen.queryByText("찾는 작품이 없어요")).toBeNull(); // 디바운스 중
  await screen.findByText("검색이 안 됐어요");
  expect(screen.queryByText("찾는 작품이 없어요")).toBeNull();
  expect(mockTrack.mock.calls.filter(([e]) => e === "search_failed")).toEqual([
    ["search_failed", { reason: "http_error", status: 502 }],
  ]);

  respond = async () => new Response(JSON.stringify(EMPTY));
  fireEvent.click(screen.getByText("다시 시도"));
  await screen.findByText("찾는 작품이 없어요");
  expect(screen.queryByText("검색이 안 됐어요")).toBeNull();
});

it("새 입력으로 취소된 검색은 오류도 계측도 남기지 않는다", async () => {
  let started = false;
  respond = (_url, init) => {
    started = true;
    return new Promise((_r, reject) => init!.signal!.addEventListener("abort", () => reject(new Error("Aborted"))));
  };
  open();
  fireEvent.change(input(), { target: { value: "기생충" } });
  await waitFor(() => expect(started).toBe(true));
  respond = async () => new Response(JSON.stringify(EMPTY));
  fireEvent.change(input(), { target: { value: "올드보이" } });
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByText("검색이 안 됐어요")).toBeNull();
  await screen.findByText("찾는 작품이 없어요");
  expect(mockTrack.mock.calls.some(([e]) => e === "search_failed")).toBe(false);
});

it("0건 뒤 음성으로 새로 말하는 동안에는 '찾는 작품이 없어요'를 지운다", async () => {
  respond = async () => new Response(JSON.stringify(EMPTY));
  open();
  fireEvent.click(screen.getByLabelText(/음성/));
  act(() => voice.onResult("기생충", true));
  await screen.findByText("찾는 작품이 없어요");
  act(() => voice.onResult("올드", false));
  expect(screen.queryByText("찾는 작품이 없어요")).toBeNull();
});
