import { describe, it, expect } from "vitest";
import { appCtaHref, computeMatches, isRoomId, newRoomId, normalizeCochooseSource, shouldTrackOpened, toState, validateLikes } from "../cochoose";

const deck = ["movie:1", "tv:1", "movie:2", "movie:3"].map((key) => ({ key, title: key, poster: null, year: "2026" }));
const host = { member_id: "h", role: "host" as const, likes: ["movie:1", "tv:1", "movie:3"], completed_at: null as string | null };
const guest = { member_id: "g", role: "guest" as const, likes: ["tv:1", "movie:3", "movie:2"], completed_at: null as string | null };

describe("cochoose", () => {
  it("방 id 10자 영숫자", () => {
    const id = newRoomId();
    expect(isRoomId(id)).toBe(true);
    expect(isRoomId("abc")).toBe(false);
    expect(isRoomId("../../etc/x")).toBe(false);
  });

  it("출처는 짧은 슬러그만, 나머지 direct", () => {
    expect(normalizeCochooseSource("Threads")).toBe("threads");
    expect(normalizeCochooseSource("<script>")).toBe("direct");
    expect(normalizeCochooseSource(null)).toBe("direct");
  });

  it("좋아요: 덱에 있는 key 만·중복 제거, 형식 틀리면 null", () => {
    expect(validateLikes(["movie:1", "movie:1", "movie:999"], deck)).toEqual(["movie:1"]);
    expect(validateLikes("movie:1", deck)).toBeNull();
    expect(validateLikes([1], deck)).toBeNull();
  });

  it("겹친 작품은 덱 순서, movie/tv 같은 id 구분", () => {
    expect(computeMatches(deck, ["movie:1", "movie:3"], ["tv:1", "movie:3"]).map((d) => d.key)).toEqual(["movie:3"]);
  });

  it("상태: 둘 다 끝나기 전엔 겹친 작품을 안 내려보냄", () => {
    const s = toState(deck, [{ ...host, completed_at: "t" }, guest], "h");
    expect(s).toMatchObject({ me: { role: "host", done: true }, full: true, partnerJoined: true, matches: null });
  });

  it("상태: 둘 다 끝나면 겹친 작품", () => {
    const s = toState(deck, [{ ...host, completed_at: "t" }, { ...guest, completed_at: "t" }], "g");
    expect(s.matches?.map((d) => d.key)).toEqual(["tv:1", "movie:3"]);
  });

  it("상태: 멤버가 아니면 me·상대 정보 없음", () => {
    const s = toState(deck, [host], "x");
    expect(s).toMatchObject({ me: null, full: false, partnerJoined: false, matches: null });
  });

  it("앱 받기 링크는 /go 출처 cochoose + 들어온 출처를 campaign 으로", () => {
    expect(appCtaHref("threads")).toBe("/go?utm_source=cochoose&utm_campaign=threads");
  });
});

describe("shouldTrackOpened", () => {
  const base = { deck, me: null, full: false, partnerJoined: true, matches: null };
  it("비멤버·빈자리 첫 열람이면 쏨", () => expect(shouldTrackOpened(base, false)).toBe(true));
  it("이미 열었으면 다시 안 쏨", () => expect(shouldTrackOpened(base, true)).toBe(false));
  it("만석이면 안 쏨", () => expect(shouldTrackOpened({ ...base, full: true }, false)).toBe(false));
  it("이미 멤버(만든 사람 포함)면 안 쏨", () =>
    expect(shouldTrackOpened({ ...base, me: { role: "host", done: false } }, false)).toBe(false));
});
