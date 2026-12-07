import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({ onboarded: false, saved: 0 }));
vi.mock("@/lib/store", () => ({
  hasOnboarded: () => store.onboarded,
  getSaved: () => Array.from({ length: store.saved }),
}));

import {
  consumeOnce,
  decideSavePrompt,
  ensureOnboardingVariant,
  isOnboardingA,
  markHintDone,
  needsLegacyOnboarding,
  nextHint,
} from "../onboarding-a";

beforeEach(() => {
  localStorage.clear();
  store.onboarded = false;
  store.saved = 0;
});

describe("온보딩 A안 분기", () => {
  it("신규 방문자 → A, 옛 온보딩으로 안 보냄", () => {
    expect(needsLegacyOnboarding()).toBe(false);
    expect(isOnboardingA()).toBe(true);
  });

  it("온보딩 마친 기존 사용자 → 표시 없음, 이전 흐름 그대로", () => {
    store.onboarded = true;
    expect(ensureOnboardingVariant()).toBeNull();
    expect(needsLegacyOnboarding()).toBe(false);
    expect(isOnboardingA()).toBe(false);
  });

  it("저장만 있는 기존 사용자 → 표시 없음", () => {
    store.saved = 2;
    expect(ensureOnboardingVariant()).toBeNull();
    expect(isOnboardingA()).toBe(false);
  });

  it("A 로 정해진 뒤 저장이 생겨도 A 유지", () => {
    ensureOnboardingVariant();
    store.saved = 5;
    expect(ensureOnboardingVariant()).toBe("A");
  });
});

describe("조작 힌트", () => {
  it("한 번에 하나, 카드 수가 차야 보이고 뒤로 건너뛰지 않음", () => {
    expect(nextHint([], 0)).toBeNull();
    expect(nextHint([], 1)).toBe("swipe_left");
    expect(nextHint(["swipe_left"], 2)).toBeNull();
    expect(nextHint(["swipe_left"], 3)).toBe("swipe_down");
    expect(nextHint(["swipe_left", "swipe_down"], 5)).toBe("tap");
    expect(nextHint(["swipe_left", "swipe_down", "tap"], 9)).toBeNull();
  });

  it("해 본 힌트는 한 번만 완료", () => {
    expect(markHintDone("swipe_left")).toEqual(["swipe_left"]);
    expect(markHintDone("swipe_left")).toBeNull();
  });
});

describe("저장 뒤 제안", () => {
  const base = { isVariantA: true, savesCount: 1, ottPromptDone: false, tastePromptDone: false, hasOtt: false };
  it("첫 저장 → OTT, 저장 3개 → 취향, A 아니면 없음", () => {
    expect(decideSavePrompt(base)).toBe("ott");
    expect(decideSavePrompt({ ...base, hasOtt: true })).toBeNull();
    expect(decideSavePrompt({ ...base, ottPromptDone: true, savesCount: 3 })).toBe("taste");
    expect(decideSavePrompt({ ...base, ottPromptDone: true, tastePromptDone: true, savesCount: 4 })).toBeNull();
    expect(decideSavePrompt({ ...base, isVariantA: false })).toBeNull();
  });
});

it("first_card / first_save 는 브라우저당 1회", () => {
  expect(consumeOnce("first_card")).toBe(true);
  expect(consumeOnce("first_card")).toBe(false);
  expect(consumeOnce("first_save")).toBe(true);
});
