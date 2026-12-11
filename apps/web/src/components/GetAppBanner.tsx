"use client";

/**
 * GetAppBanner — /go 로 들어온 데스크톱·Android 방문자에게 'iPhone으로 받기' 한 줄.
 *
 * /go 가 ?go=<source> 를 붙여 /discover 로 보낸다. 레이아웃 최상단 흐름 안(OfflineBanner 옆)에
 * 얇게 놓아 카드를 덮지 않음. QR 은 눌렀을 때만 펼침 → /go/qr 서버 SVG (App Store 캠페인 링크, pt·ct).
 * 닫으면 이 탭에서 다시 안 뜸 (레이아웃은 라우트 이동에도 유지 — 별도 저장 없음).
 */
import { useEffect, useState } from "react";
import { track } from "@/lib/analytics";
import { IconClose } from "./Icons";

export default function GetAppBanner() {
  const [source, setSource] = useState<string | null>(null);
  const [qrOpen, setQrOpen] = useState(false);

  useEffect(() => {
    const s = new URLSearchParams(window.location.search).get("go");
    if (!s) return;
    // 마운트 시 1회 URL 읽기 — useSearchParams 는 레이아웃 전체 Suspense 를 요구해서 피함.
    /* eslint-disable-next-line react-hooks/set-state-in-effect */
    setSource(s);
    // PostHogProvider(부모) effect 의 init·is_internal register 뒤에 보내도록 한 틱 미룸.
    const t = setTimeout(() => track("go_banner_shown", { source: s }), 0);
    return () => clearTimeout(t);
  }, []);

  if (!source) return null;

  return (
    <div
      className="w-full shrink-0 px-5 py-1.5"
      style={{ background: "var(--surface-raised)", borderBottom: "1px solid var(--border)" }}
    >
      <div className="flex items-center gap-2 max-w-[480px] mx-auto">
        <p className="flex-1 text-xs leading-tight" style={{ color: "var(--text-primary)" }}>
          neq 앱은 <span style={{ color: "var(--accent)" }}>iPhone</span>에서 받을 수 있어요
        </p>
        <button
          type="button"
          aria-expanded={qrOpen}
          onClick={() => {
            if (!qrOpen) track("go_banner_qr_opened", { source });
            setQrOpen(!qrOpen);
          }}
          className="text-xs font-semibold shrink-0 px-2 min-h-[36px] focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:outline-none rounded"
          style={{ color: "var(--accent)" }}
        >
          {qrOpen ? "QR 닫기" : "iPhone으로 받기"}
        </button>
        <button
          type="button"
          aria-label="배너 닫기"
          onClick={() => setSource(null)}
          className="shrink-0 w-9 h-9 flex items-center justify-center text-muted"
        >
          <IconClose size={12} />
        </button>
      </div>
      {qrOpen && (
        <div className="flex items-center gap-3 max-w-[480px] mx-auto pb-2 pt-1">
          {/* eslint-disable-next-line @next/next/no-img-element -- 서버 SVG, 최적화 불필요 */}
          <img
            src={`/go/qr?s=${encodeURIComponent(source)}`}
            alt="App Store neq 다운로드 QR 코드"
            width={112}
            height={112}
            className="rounded"
          />
          <p className="text-xs text-secondary leading-relaxed">
            iPhone 카메라로 찍으면
            <br />
            App Store 가 열려요
          </p>
        </div>
      )}
    </div>
  );
}
