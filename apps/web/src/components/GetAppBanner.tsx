"use client";

/**
 * GetAppBanner — /go 로 들어온 데스크톱·Android 방문자에게 'iPhone으로 받기' 한 줄.
 *
 * /go 가 ?go=<source> 를 붙여 /discover 로 보낸다. 레이아웃 최상단 흐름 안(OfflineBanner 옆)에
 * 얇게 놓아 카드를 덮지 않음. QR 은 눌렀을 때만 펼침 → /go/qr 서버 SVG (App Store 캠페인 링크, pt·ct).
 * iPad(iPadOS Safari 는 Mac UA → /go 가 웹으로 보냄)는 QR 대신 /go?to=store 로 바로 App Store.
 * 읽은 뒤 ?go 는 URL 에서 지움 — 새로고침·공유로 배너·이벤트가 반복되지 않게. 닫기는 이 탭에서만.
 */
import { useEffect, useState } from "react";
import { track } from "@/lib/analytics";
import { normalizeSource } from "@/lib/go-link";
import { IconClose } from "./Icons";

const BTN =
  "shrink-0 min-h-[44px] -my-2 flex items-center justify-center rounded focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:outline-none";

export default function GetAppBanner() {
  const [source, setSource] = useState<string | null>(null);
  const [isIPad, setIsIPad] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);

  useEffect(() => {
    const url = new URL(window.location.href);
    const raw = url.searchParams.get("go");
    if (raw === null) return;
    const s = normalizeSource(raw); // /go 와 같은 허용 목록 — 임의 값으로 출처 집계 오염 방지
    url.searchParams.delete("go");
    window.history.replaceState(window.history.state, "", url);
    /* eslint-disable react-hooks/set-state-in-effect -- 마운트 1회 URL·UA 읽기 (useSearchParams 는 레이아웃 Suspense 요구) */
    setSource(s);
    setIsIPad(/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    /* eslint-enable react-hooks/set-state-in-effect */
    // PostHogProvider(부모) effect 의 init·is_internal register 뒤에 보내도록 한 틱 미룸.
    const t = setTimeout(() => track("go_banner_shown", { source: s }), 0);
    return () => clearTimeout(t);
  }, []);

  if (!source) return null;

  return (
    <div className="w-full shrink-0 px-5 py-2" style={{ background: "var(--surface-raised)" }}>
      <div className="flex items-center gap-2 max-w-[480px] mx-auto">
        <p className="flex-1 text-xs leading-tight" style={{ color: "var(--text-primary)" }}>
          neq 앱은 <span style={{ color: "var(--accent)" }}>iPhone</span>에서 받을 수 있어요
        </p>
        {isIPad ? (
          <a
            href={`/go?utm_source=${encodeURIComponent(source)}&to=store`}
            onClick={() => track("go_banner_store_clicked", { source })}
            className={`${BTN} px-2 text-xs font-semibold`}
            style={{ color: "var(--accent)" }}
          >
            App Store에서 받기
          </a>
        ) : (
          <button
            type="button"
            aria-expanded={qrOpen}
            onClick={() => {
              if (!qrOpen) track("go_banner_qr_opened", { source });
              setQrOpen(!qrOpen);
            }}
            className={`${BTN} px-2 text-xs font-semibold`}
            style={{ color: "var(--accent)" }}
          >
            {qrOpen ? "QR 닫기" : "iPhone으로 받기"}
          </button>
        )}
        <button type="button" aria-label="배너 닫기" onClick={() => setSource(null)} className={`${BTN} min-w-[44px] text-muted`}>
          <IconClose size={12} />
        </button>
      </div>
      {qrOpen && (
        <div className="flex items-center gap-3 max-w-[480px] mx-auto pt-3 pb-1">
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
