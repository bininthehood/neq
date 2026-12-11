/**
 * GET /go — 출시 유입용 출처 리다이렉트 (neq.me/go?utm_source=ig_bio)
 *
 * 1. PostHog 에 store_redirect {source, campaign, ua_platform, is_internal, is_bot, ua_family} 기록
 * 2. App Store 캠페인 링크로 302 (ct=source, pt=APPSTORE_PROVIDER_TOKEN 있으면)
 *
 * 앱 첫 실행과 같은 사람으로 묶지 않음 (지문 추적 금지) — 날짜·출처별 집계만.
 * 설치 수는 App Store Connect 캠페인 지표(ct) 로 확인.
 */
import type { NextRequest } from "next/server";
import { classifyUa } from "@/lib/ua-class";

const ALLOWED_SOURCES = new Set(["friends", "friends2", "community", "ig_bio", "web_landing"]);
// 커뮤니티 큐레이션 글별 출처: comm-<곳>-<번호> (App Store ct 최대 40자 안)
const COMMUNITY_SOURCE = /^comm-[a-z0-9]{1,20}-\d{1,3}$/;
const APP_STORE_ID = "6773622396";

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
  const raw = q.get("utm_source") ?? "";
  const source = ALLOWED_SOURCES.has(raw) || COMMUNITY_SOURCE.test(raw) ? raw : "other";
  const campaign = q.get("utm_campaign")?.slice(0, 64) || null;

  const ua = req.headers.get("user-agent") ?? "";
  // 봇이어도 리다이렉트는 그대로 — 분석에서 is_bot 으로 거른다.
  await track({
    source,
    campaign,
    ua_platform: uaPlatform(ua),
    ...classifyUa(ua),
    is_internal: q.get("internal") === "1",
  });

  // 데스크톱도 같은 URL — apps.apple.com 이 웹 페이지로 보여줌
  const url = new URL(`https://apps.apple.com/app/apple-store/id${APP_STORE_ID}`);
  const pt = process.env.APPSTORE_PROVIDER_TOKEN;
  if (pt) url.searchParams.set("pt", pt);
  url.searchParams.set("ct", source);
  url.searchParams.set("mt", "8");

  return new Response(null, {
    status: 302,
    headers: { Location: url.toString(), "Cache-Control": "no-store" },
  });
}
