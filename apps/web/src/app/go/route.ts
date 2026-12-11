/**
 * GET /go — 출시 유입용 출처 리다이렉트 (neq.me/go?utm_source=ig_bio)
 *
 * 1. PostHog 에 store_redirect {source, campaign, ua_platform, destination, is_internal, is_bot, ua_family} 기록
 * 2. iOS·봇 → App Store 캠페인 링크로 302 (ct=source, pt=APPSTORE_PROVIDER_TOKEN 있으면)
 *    데스크톱·Android 사람 → 웹 발견 화면 /discover?go=<source> (상단에 'iPhone으로 받기' + QR 배너)
 *
 * 앱 첫 실행과 같은 사람으로 묶지 않음 (지문 추적 금지) — 날짜·출처별 집계만.
 * 설치 수는 App Store Connect 캠페인 지표(ct) 로 확인.
 */
import type { NextRequest } from "next/server";
import { classifyUa } from "@/lib/ua-class";
import { appStoreCampaignUrl, normalizeSource } from "@/lib/go-link";

function uaPlatform(ua: string): "ios" | "android" | "desktop" {
  if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
  if (/Android/i.test(ua)) return "android";
  return "desktop";
}

// warmup route 와 동일한 capture REST 직접 호출 (posthog-node 미사용)
async function track(props: Record<string, unknown>): Promise<void> {
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  const host = process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com";
  if (!key) return;
  try {
    await fetch(`${host.replace(/\/$/, "")}/capture/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: key,
        event: "store_redirect",
        // 익명 1회성 id — 사람 단위 식별·person 생성 안 함
        distinct_id: crypto.randomUUID(),
        properties: { ...props, $process_person_profile: false, $geoip_disable: true },
        timestamp: new Date().toISOString(),
      }),
      signal: AbortSignal.timeout(1500),
    });
  } catch {
    // 기록 실패해도 리다이렉트는 진행
  }
}

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const source = normalizeSource(q.get("utm_source"));
  const campaign = q.get("utm_campaign")?.slice(0, 64) || null;
  const internal = q.get("internal") === "1";

  const ua = req.headers.get("user-agent") ?? "";
  const platform = uaPlatform(ua);
  const cls = classifyUa(ua);
  // 봇은 App Store 로 — 링크 미리보기가 앱 이름·아이콘 카드로 뜨게 (기존 동작 유지).
  // to=store: 웹 배너의 'App Store에서 받기' (iPadOS Safari 는 Mac UA 라 여기서 iOS 로 안 잡힘).
  const destination =
    platform === "ios" || cls.is_bot || q.get("to") === "store" ? "app_store" : "web";
  await track({ source, campaign, ua_platform: platform, destination, ...cls, is_internal: internal });

  let location: string;
  if (destination === "app_store") {
    location = appStoreCampaignUrl(source);
  } else {
    const url = new URL("/discover", req.url);
    url.searchParams.set("go", source);
    // 웹 PostHog 가 is_internal super property 로 이어받음 (activation-analytics)
    if (internal) url.searchParams.set("internal", "1");
    location = url.toString();
  }

  return new Response(null, {
    status: 302,
    headers: { Location: location, "Cache-Control": "no-store" },
  });
}
