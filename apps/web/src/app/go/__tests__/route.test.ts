import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "../route";
import { classifyUa } from "@/lib/ua-class";

const fetchMock = vi.fn();

function req(qs: string, ua = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)") {
  return new NextRequest(`https://neq.me/go?${qs}`, { headers: { "user-agent": ua } });
}
function captured() {
  return JSON.parse(fetchMock.mock.calls[0][1].body);
}

beforeEach(() => {
  fetchMock.mockReset().mockResolvedValue(new Response("{}"));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "phc_test");
  vi.stubEnv("APPSTORE_PROVIDER_TOKEN", "");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("GET /go", () => {
  it.each(["friends", "friends2", "community", "ig_bio", "web_landing", "cochoose"])("허용 출처 %s 그대로 기록·ct", async (s) => {
    const res = await GET(req(`utm_source=${s}&utm_campaign=launch`));
    expect(res.status).toBe(302);
    const loc = new URL(res.headers.get("location")!);
    expect(loc.host).toBe("apps.apple.com");
    expect(loc.pathname).toBe("/app/apple-store/id6773622396");
    expect(loc.searchParams.get("ct")).toBe(s);
    expect(loc.searchParams.get("mt")).toBe("8");
    const body = captured();
    expect(body.event).toBe("store_redirect");
    expect(body.properties).toMatchObject({ source: s, campaign: "launch", ua_platform: "ios", is_internal: false });
  });

  it.each(["comm-dcinside-1", "comm-clien-12"])("커뮤니티 글 출처 %s 는 그대로 ct", async (s) => {
    const res = await GET(req(`utm_source=${s}`));
    expect(new URL(res.headers.get("location")!).searchParams.get("ct")).toBe(s);
    expect(captured().properties.source).toBe(s);
  });

  it.each(["comm-", "comm-Clien-1", "comm-a-1234", "comm-x-1&pt=9"])("형식이 틀린 커뮤니티 출처 %s 는 other", async (s) => {
    const res = await GET(req(`utm_source=${encodeURIComponent(s)}`));
    expect(new URL(res.headers.get("location")!).searchParams.get("ct")).toBe("other");
  });

  it("기타·누락 출처는 other 로 기록하고 리다이렉트는 정상", async () => {
    for (const qs of ["utm_source=ig_post", ""]) {
      fetchMock.mockClear();
      const res = await GET(req(qs));
      expect(res.status).toBe(302);
      expect(new URL(res.headers.get("location")!).searchParams.get("ct")).toBe("other");
      expect(captured().properties).toMatchObject({ source: "other", campaign: null, ua_platform: "ios" });
    }
  });

  it("iOS 는 App Store, destination=app_store", async () => {
    await GET(req("utm_source=ig_bio"));
    expect(captured().properties).toMatchObject({ destination: "app_store", ua_platform: "ios" });
  });

  it.each([
    ["desktop", "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15"],
    ["android", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36"],
  ])("%s 사람은 웹 발견 화면으로, 출처는 ?go=", async (platform, ua) => {
    const res = await GET(req("utm_source=comm-clien-12", ua));
    expect(res.status).toBe(302);
    const loc = new URL(res.headers.get("location")!);
    expect(loc.origin).toBe("https://neq.me");
    expect(loc.pathname).toBe("/discover");
    expect(loc.searchParams.get("go")).toBe("comm-clien-12");
    expect(loc.searchParams.has("internal")).toBe(false);
    expect(captured().properties).toMatchObject({ destination: "web", ua_platform: platform, is_bot: false });
  });

  it("to=store 면 데스크톱 UA(iPad)도 App Store", async () => {
    const res = await GET(req("utm_source=ig_bio&to=store", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15"));
    const loc = new URL(res.headers.get("location")!);
    expect(loc.host).toBe("apps.apple.com");
    expect(loc.searchParams.get("ct")).toBe("ig_bio");
    expect(captured().properties).toMatchObject({ destination: "app_store", ua_platform: "desktop" });
  });

  it("웹으로 갈 때 internal=1 을 넘김, 출처 검증은 그대로", async () => {
    const res = await GET(req("utm_source=evil%3Cx%3E&internal=1", "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Safari/605.1.15"));
    const loc = new URL(res.headers.get("location")!);
    expect(loc.searchParams.get("go")).toBe("other");
    expect(loc.searchParams.get("internal")).toBe("1");
    expect(captured().properties).toMatchObject({ is_internal: true, ua_platform: "desktop" });
  });

  it("pt 는 env 있을 때만", async () => {
    let loc = new URL((await GET(req("utm_source=ig_bio"))).headers.get("location")!);
    expect(loc.searchParams.has("pt")).toBe(false);
    vi.stubEnv("APPSTORE_PROVIDER_TOKEN", "12345");
    loc = new URL((await GET(req("utm_source=ig_bio"))).headers.get("location")!);
    expect(loc.searchParams.get("pt")).toBe("12345");
  });

  it("PostHog 실패해도 302", async () => {
    fetchMock.mockRejectedValue(new Error("down"));
    expect((await GET(req("utm_source=ig_bio"))).status).toBe(302);
  });

  it("속성에 IP·UA 원문 없음", async () => {
    await GET(req("utm_source=ig_bio"));
    const s = JSON.stringify(captured());
    expect(s).not.toContain("iPhone OS");
    expect(captured().properties.$process_person_profile).toBe(false);
  });
});

describe("classifyUa", () => {
  it.each([
    ["facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)", true, "meta"],
    ["meta-externalagent/1.1", true, "meta"],
    ["Barcelona 289.0.0.77.109 (iPhone14,2; iOS 17_0)", true, "threads"],
    ["Twitterbot/1.0", true, "twitter"],
    ["Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)", true, "slack"],
    ["Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)", true, "discord"],
    ["facebookexternalhit/1.1;kakaotalk-scrap/1.0", true, "kakao_scrap"],
    ["Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)", true, "google"],
    ["SomeLinkPreview/2.0", true, "other_bot"],
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.8.0", false, "kakaotalk_inapp"],
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1", false, "safari"],
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Barcelona 289.0.0.77.109", false, "threads_inapp"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0", true, "imessage"],
    ["Mozilla/5.0 (compatible; Yeti/1.1; +http://naver.me/spd)", true, "naver_daum"],
    ["WhatsApp/2.23.20.0 A", true, "whatsapp"],
    ["Mozilla/5.0 (Linux; Android 10; CUBOT X30) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36", false, "chrome"],
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 350.0", false, "instagram_inapp"],
    ["Lynx/2.8.9", false, "other"],
    ["", true, "unknown"],
  ])("%s → bot=%s %s", (ua, isBot, family) => {
    expect(classifyUa(ua)).toEqual({ is_bot: isBot, ua_family: family });
  });

  it("봇이어도 302 + is_bot 기록", async () => {
    const res = await GET(req("utm_source=ig_bio", "facebookexternalhit/1.1"));
    expect(res.status).toBe(302);
    expect(captured().properties).toMatchObject({ is_bot: true, ua_family: "meta" });
  });

  it.each(["facebookexternalhit/1.1", "Slackbot-LinkExpanding 1.0", ""])("데스크톱 봇(%s)도 App Store 로 — 미리보기 유지", async (ua) => {
    const res = await GET(req("utm_source=ig_bio", ua));
    expect(new URL(res.headers.get("location")!).host).toBe("apps.apple.com");
    expect(captured().properties).toMatchObject({ is_bot: true, destination: "app_store" });
  });
});
