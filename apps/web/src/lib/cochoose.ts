/** 같이 고르기 — 서버 라우트·화면 공용 (순수 함수만). 테이블: supabase/migrations/20261221_cochoose.sql */

export type CochooseRole = "host" | "guest";

export interface DeckItem {
  key: string; // "movie:123" | "tv:456" — tmdb_metadata 처럼 id 공간이 타입별로 따로라 타입을 붙인다
  title: string;
  poster: string | null;
  year: string;
}

export interface CochooseState {
  deck: DeckItem[];
  me: { role: CochooseRole; done: boolean } | null;
  full: boolean; // 두 사람 다 들어옴 (내가 멤버가 아니면 못 들어감)
  partnerJoined: boolean;
  matches: DeckItem[] | null; // 둘 다 끝났을 때만
}

export const DECK_SIZE = 20;

export function clientIp(req: Request): string {
  return req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}
const ROOM_ID = /^[A-Za-z0-9]{10}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isRoomId = (v: unknown): v is string => typeof v === "string" && ROOM_ID.test(v);
export const isMemberId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

export function newRoomId(): string {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  // ponytail: 256 % 57 편향 무시 — 추측 방지용 id 일 뿐 암호 키가 아님
  return Array.from(bytes, (b) => abc[b % abc.length]).join("");
}

/** 들어온 출처(utm_source) — 집계 오염 방지로 짧은 소문자 슬러그만, 나머지는 direct. */
export function normalizeCochooseSource(raw: string | null | undefined): string {
  const s = (raw ?? "").toLowerCase();
  return /^[a-z0-9_-]{1,40}$/.test(s) ? s : "direct";
}

/** 클라이언트가 보낸 좋아요 목록 → 덱에 있는 key 만, 중복 없이. 형식이 틀리면 null. */
export function validateLikes(raw: unknown, deck: DeckItem[]): string[] | null {
  if (!Array.isArray(raw) || raw.length > DECK_SIZE) return null;
  if (!raw.every((k) => typeof k === "string")) return null;
  const keys = new Set(deck.map((d) => d.key));
  return [...new Set(raw as string[])].filter((k) => keys.has(k));
}

/** 덱 순서대로, 두 사람 모두 좋아요한 작품. */
export function computeMatches(deck: DeckItem[], a: string[], b: string[]): DeckItem[] {
  const sa = new Set(a);
  const sb = new Set(b);
  return deck.filter((d) => sa.has(d.key) && sb.has(d.key));
}

/** 겹친 화면의 앱 받기 — /go 로 출처 집계(utm_source=cochoose), 처음 들어온 출처는 campaign 으로 유지. */
export function appCtaHref(source: string): string {
  const q = new URLSearchParams({ utm_source: "cochoose", utm_campaign: source });
  return `/go?${q}`;
}

/** DB 행 (cochoose_members). */
export interface CochooseMember {
  member_id: string;
  role: CochooseRole;
  likes: string[];
  completed_at: string | null;
}

export function toState(deck: DeckItem[], members: CochooseMember[], memberId: string): CochooseState {
  const me = members.find((m) => m.member_id === memberId) ?? null;
  const partner = me ? members.find((m) => m.member_id !== memberId) ?? null : null;
  const bothDone = !!me?.completed_at && !!partner?.completed_at;
  return {
    deck,
    me: me ? { role: me.role, done: !!me.completed_at } : null,
    full: members.length >= 2,
    partnerJoined: !!partner,
    matches: bothDone ? computeMatches(deck, me!.likes, partner!.likes) : null,
  };
}

/** 초대 링크 첫 열람(cochoose_opened) — 아직 멤버가 아니고 빈자리가 있을 때, 브라우저·방당 1회. 만든 사람(이미 host)은 제외. */
export function shouldTrackOpened(state: CochooseState, alreadyOpened: boolean): boolean {
  return !alreadyOpened && !state.me && !state.full;
}
