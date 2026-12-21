/** /go 출처 리다이렉트 공용 — 출처 검증(클라이언트도 사용) + App Store 캠페인 링크(서버 전용: pt 는 서버 env). */
const ALLOWED_SOURCES = new Set(["friends", "friends2", "community", "ig_bio", "web_landing", "cochoose"]);
// 커뮤니티 큐레이션 글별 출처: comm-<곳>-<번호> (App Store ct 최대 40자 안)
const COMMUNITY_SOURCE = /^comm-[a-z0-9]{1,20}-\d{1,3}$/;
const APP_STORE_ID = "6773622396";

export function normalizeSource(raw: string | null): string {
  const s = raw ?? "";
  return ALLOWED_SOURCES.has(s) || COMMUNITY_SOURCE.test(s) ? s : "other";
}

export function appStoreCampaignUrl(source: string): string {
  const url = new URL(`https://apps.apple.com/app/apple-store/id${APP_STORE_ID}`);
  const pt = process.env.APPSTORE_PROVIDER_TOKEN;
  if (pt) url.searchParams.set("pt", pt);
  url.searchParams.set("ct", source);
  url.searchParams.set("mt", "8");
  return url.toString();
}
