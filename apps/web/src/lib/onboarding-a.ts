/**
 * 웹 온보딩 A안 (2026-12-07, 제임스 결정) — 네이티브 1.1.0 A안(apps/native/lib/onboarding.ts)의 웹판.
 *
 * - 첫 방문은 9화면 온보딩 없이 바로 발견 카드. 옛 온보딩 코드는 그대로 두고 진입만 막는다.
 *   되돌리기: ONBOARDING_A_ENABLED = false → 새 방문자는 다시 /onboarding.
 * - 조작 힌트: 카드 위에 한 번에 하나씩, 해 보면 사라짐 (`nextHint`).
 * - 저장 뒤 제안: 첫 저장 직후 OTT 한 번, 저장 3개 뒤 취향 제안 (`decideSavePrompt`) — A안 방문자만.
 * - 계측: neq-onboarding-A-metrics-20261127.md 와 같은 이름. onboarding_variant='A' 슈퍼 속성.
 *
 * 이미 온보딩을 마쳤거나 저장이 있는 방문자는 표시 없음 = 이전과 같은 흐름.
 */
import { getSaved, hasOnboarded } from "@/lib/store";

export const ONBOARDING_A_ENABLED = true;

const VARIANT_KEY = "neq_onboarding_variant";
const HINTS_DONE_KEY = "neq_gesture_hints_done";
const OTT_PROMPT_KEY = "neq_ott_prompt_done";
const TASTE_PROMPT_KEY = "neq_taste_prompt_done";
const FIRST_CARD_KEY = "neq_first_card_viewed_tracked";
const FIRST_SAVE_KEY = "neq_first_save_tracked";

function get(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function set(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode 등 — 표시만 못 남김 */
  }
}

// ── 변형 ────────────────────────────────────────────

/** 이미 A면 'A'. 표시가 없으면 신규(온보딩 미완료 + 저장 0)만 'A' 로 정한다. 기존 사용자는 null. */
export function ensureOnboardingVariant(): "A" | null {
  if (typeof window === "undefined") return null;
  if (get(VARIANT_KEY) === "A") return "A";
  if (!ONBOARDING_A_ENABLED) return null;
  if (hasOnboarded() || getSaved().length > 0) return null;
  set(VARIANT_KEY, "A");
  return "A";
}

export function isOnboardingA(): boolean {
  return ONBOARDING_A_ENABLED && get(VARIANT_KEY) === "A";
}

/** `/`·`/discover` 진입 가드 — true 면 옛 /onboarding 으로 보낸다. */
export function needsLegacyOnboarding(): boolean {
  if (hasOnboarded() || getSaved().length > 0) return false;
  return ensureOnboardingVariant() !== "A";
}

// ── 조작 힌트 (웹 조작 기준) ───────────────────────────
// step 이름은 웹 TutorialFlow v3 와 같게 — tutorial_step_* 연속성.

export type HintStep = "swipe_left" | "swipe_down" | "tap";
export const HINT_ORDER: HintStep[] = ["swipe_left", "swipe_down", "tap"];
/** 이번 방문에서 본 카드 수가 이만큼 되면 보여 준다. 첫 카드 · 3번째 · 5번째. */
export const HINT_MIN_CARDS: Record<HintStep, number> = { swipe_left: 1, swipe_down: 3, tap: 5 };
export const HINT_COPY: Record<HintStep, { touch: string; pointer: string }> = {
  swipe_left: { touch: "왼쪽으로 밀면 다음 작품이에요", pointer: "← 키를 누르면 다음 작품이에요" },
  swipe_down: { touch: "아래로 내리면 저장돼요", pointer: "저장 버튼을 누르면 담아 둘게요" },
  tap: { touch: "카드를 누르면 자세히 볼 수 있어요", pointer: "카드를 클릭하면 자세히 볼 수 있어요" },
};

/** 한 번에 하나 — 순서대로 첫 미완료 힌트. 카드 수가 안 찼으면 null (뒤 힌트로 건너뛰지 않음). */
export function nextHint(done: readonly string[], cardsSeen: number): HintStep | null {
  const step = HINT_ORDER.find((s) => !done.includes(s));
  if (!step) return null;
  return cardsSeen >= HINT_MIN_CARDS[step] ? step : null;
}

export function getHintsDone(): HintStep[] {
  try {
    return JSON.parse(get(HINTS_DONE_KEY) ?? "[]") as HintStep[];
  } catch {
    return [];
  }
}

/** 해 봤으면 완료 목록에 넣고 새 목록을 돌려준다. 이미 완료면 null. */
export function markHintDone(step: HintStep): HintStep[] | null {
  const done = getHintsDone();
  if (done.includes(step)) return null;
  const next = [...done, step];
  set(HINTS_DONE_KEY, JSON.stringify(next));
  return next;
}

// ── 저장 뒤 제안 (A안만) ──────────────────────────────

export type SavePrompt = "ott" | "taste" | null;

export function decideSavePrompt(s: {
  isVariantA: boolean;
  savesCount: number;
  ottPromptDone: boolean;
  tastePromptDone: boolean;
  hasOtt: boolean;
}): SavePrompt {
  if (!s.isVariantA || s.savesCount < 1) return null;
  if (!s.ottPromptDone && !s.hasOtt) return "ott";
  if (s.savesCount >= 3 && !s.tastePromptDone) return "taste";
  return null;
}

export function getPromptFlags(): { ottPromptDone: boolean; tastePromptDone: boolean } {
  return { ottPromptDone: !!get(OTT_PROMPT_KEY), tastePromptDone: !!get(TASTE_PROMPT_KEY) };
}

export function markPromptDone(kind: "ott" | "taste"): void {
  set(kind === "ott" ? OTT_PROMPT_KEY : TASTE_PROMPT_KEY, "1");
}

// ── 첫 순간 계측 ──────────────────────────────────────

/** 브라우저 단위 1회. 처음이면 true 를 돌려주고 표시. */
export function consumeOnce(kind: "first_card" | "first_save"): boolean {
  const key = kind === "first_card" ? FIRST_CARD_KEY : FIRST_SAVE_KEY;
  if (get(key)) return false;
  set(key, "1");
  return get(key) === "1";
}

/** 페이지를 연(내비게이션 시작) 뒤 경과 ms. */
export function msSinceOpen(): number {
  return Math.round(performance.now());
}
