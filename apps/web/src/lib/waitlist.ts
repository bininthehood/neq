/**
 * 영어 대기 명단 (/en) — 클라이언트·서버 공용 검증.
 * 국내 지표와 섞지 않으려고 /en 페이지와 /api/waitlist 에서만 쓴다.
 */

export const WAITLIST_SERVICES = [
  { id: "netflix", label: "Netflix" },
  { id: "viki", label: "Viki" },
  { id: "prime", label: "Prime Video" },
  { id: "disney", label: "Disney+" },
  { id: "other", label: "Other" },
] as const;

export type WaitlistService = (typeof WAITLIST_SERVICES)[number]["id"];

// ponytail: K-콘텐츠 해외 수요가 큰 나라 위주(이름순). 목록 밖은 OTHER. 판정 후 필요하면 늘린다.
// EU·EEA·UK·스위스는 뺐다(2026-12-11 제임스 결정) — GDPR 수준 고지 없이 이메일을 받지 않기 위해.
// 이름을 Intl.DisplayNames 로 만들지 않는 이유: 서버(Node ICU)·브라우저 결과가 달라 hydration 이 깨진다.
export const WAITLIST_COUNTRIES = [
  ["AR", "Argentina"], ["AU", "Australia"], ["BR", "Brazil"], ["CA", "Canada"], ["CL", "Chile"],
  ["CO", "Colombia"], ["EG", "Egypt"], ["HK", "Hong Kong"], ["IN", "India"], ["ID", "Indonesia"],
  ["JP", "Japan"], ["MY", "Malaysia"], ["MX", "Mexico"], ["NZ", "New Zealand"], ["NG", "Nigeria"],
  ["PE", "Peru"], ["PH", "Philippines"], ["SA", "Saudi Arabia"], ["SG", "Singapore"], ["ZA", "South Africa"],
  ["TW", "Taiwan"], ["TH", "Thailand"], ["TR", "Türkiye"], ["AE", "United Arab Emirates"],
  ["US", "United States"], ["VN", "Vietnam"],
] as const;

// 위 지역 거주자가 'Somewhere else' 로 넣지 않게 안내만 한다. 서버는 목록 밖 코드를 어차피 거부한다.
export const EXCLUDED_REGION_NOTE = "Not available in the EU, EEA, UK or Switzerland yet.";

const SERVICE_IDS = new Set<string>(WAITLIST_SERVICES.map((s) => s.id));
export const COUNTRY_IDS = new Set<string>([...WAITLIST_COUNTRIES.map(([code]) => code), "OTHER"]);
// RFC 전체가 아니라 오타 거르기용. 실제 확인은 출시 알림 메일이 한다.
// ASCII 만 — JS toLowerCase 와 DB lower() 결과가 다른 문자(İ 등)로 CHECK 가 깨지는 걸 막는다.
const EMAIL_RE = /^[\x21-\x3f\x41-\x7e]+@[a-z0-9.-]+\.[a-z]{2,}$/;
const CT_RE = /^glb-[a-z0-9-]{1,32}$/;

/** /en 과 하위 경로만 (/enter 같은 미래 라우트는 제외). 국내 지표·배너 분리에 쓴다. */
export function isEnWaitlistPath(pathname: string | null | undefined): boolean {
  return pathname === "/en" || !!pathname?.startsWith("/en/");
}

/** `?ct=glb-*` 만 인정, 그 외(없음·국내 ct·이상값)는 'direct'. */
export function parseCt(raw: string | null | undefined): string {
  const v = (raw ?? "").trim().toLowerCase();
  return CT_RE.test(v) ? v : "direct";
}

export type WaitlistInput = {
  email: string;
  country: string;
  services: WaitlistService[];
  ct: string;
};

export function validateWaitlist(body: unknown): WaitlistInput | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  if (typeof b.email !== "string" || typeof b.country !== "string") return null;
  const email = b.email.trim().toLowerCase();
  if (email.length > 254 || !EMAIL_RE.test(email)) return null;
  if (!COUNTRY_IDS.has(b.country)) return null;
  if (!Array.isArray(b.services) || b.services.length > SERVICE_IDS.size) return null;
  if (!b.services.every((s) => typeof s === "string" && SERVICE_IDS.has(s))) return null;
  const services = [...new Set(b.services as WaitlistService[])];
  return { email, country: b.country, services, ct: parseCt(typeof b.ct === "string" ? b.ct : null) };
}
