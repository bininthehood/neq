"use client";

/**
 * 웹 온보딩 A안 — 카드 위 조작 힌트 + 저장 뒤 제안 시트 (lib/onboarding-a.ts).
 * OTT 선택·취향 설문은 옛 온보딩 컴포넌트를 그대로 다시 쓴다.
 */

import { useState } from "react";
import OnboardingStepOTT from "@/components/onboarding/OnboardingStepOTT";
import PersonaSurveyController from "@/components/onboarding/PersonaSurveyController";
import { IconClose } from "@/components/Icons";
import { HINT_COPY, type HintStep } from "@/lib/onboarding-a";

export function CardHint({ step }: { step: HintStep }) {
  // 마우스·트랙패드 환경은 스와이프가 없어 키보드·버튼 기준 문구
  const [pointer] = useState(
    () => typeof window !== "undefined" && window.matchMedia?.("(hover: hover) and (pointer: fine)").matches,
  );
  return (
    <div
      className="absolute left-0 right-0 z-30 flex justify-center pointer-events-none animate-fade-in"
      style={{ top: 124 }}
      role="status"
      data-testid="card-hint"
    >
      <div
        className="px-4 py-2.5 text-sm rounded-lg flex items-center gap-2"
        style={{ background: "var(--surface-raised)", color: "var(--text-primary)", boxShadow: "var(--shadow-toast)" }}
      >
        <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: "var(--accent)" }} />
        {pointer ? HINT_COPY[step].pointer : HINT_COPY[step].touch}
      </div>
    </div>
  );
}

function Sheet({ label, onDismiss, children }: { label: string; onDismiss: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center" style={{ background: "var(--bg-overlay-heavy)" }}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="w-full max-w-[480px] rounded-t-2xl flex flex-col animate-fade-in"
        style={{ background: "var(--bg)", maxHeight: "85dvh" }}
      >
        <div className="flex justify-end px-3 pt-3">
          <button type="button" onClick={onDismiss} aria-label="닫기" className="w-11 h-11 flex items-center justify-center text-muted">
            <IconClose size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function OttPromptSheet({ onDone, onDismiss }: { onDone: () => void; onDismiss: () => void }) {
  return (
    <Sheet label="구독 중인 OTT" onDismiss={onDismiss}>
      <div className="flex-1 min-h-0 flex flex-col" style={{ height: "70dvh" }}>
        <OnboardingStepOTT onNext={onDone} />
      </div>
    </Sheet>
  );
}

export function TastePromptSheet({ onAccept, onDismiss }: { onAccept: () => void; onDismiss: () => void }) {
  return (
    <Sheet label="취향 더 알려 주기" onDismiss={onDismiss}>
      <div className="px-7 pb-8">
        <p className="font-display italic text-[24px] leading-[1.2]" style={{ color: "var(--text-primary)" }}>
          취향을 조금 더 알려 주세요
        </p>
        <p className="text-sm mt-2" style={{ color: "var(--text-secondary)", lineHeight: 1.6 }}>
          몇 가지만 고르면 다음 작품부터 더 잘 맞춰 드릴게요.
        </p>
        <button
          type="button"
          onClick={onAccept}
          className="w-full mt-6 py-4 text-base font-semibold rounded-lg active:scale-[0.98] transition-transform"
          style={{ background: "var(--accent)", color: "var(--bg)" }}
        >
          취향 알려 주기
        </button>
        <button type="button" onClick={onDismiss} className="w-full mt-2 py-3 text-sm" style={{ color: "var(--text-muted)" }}>
          나중에
        </button>
      </div>
    </Sheet>
  );
}

export function TasteSurveyOverlay({ onComplete, onCancel }: { onComplete: () => void; onCancel: () => void }) {
  return (
    <div className="fixed inset-0 z-50" style={{ background: "var(--bg)" }} role="dialog" aria-modal="true" aria-label="취향 만들기">
      <PersonaSurveyController onComplete={onComplete} onCancel={onCancel} />
    </div>
  );
}
