/** /go store_redirect 용 UA 분류 (is_bot·ua_family). */
// 링크 미리보기·크롤러 — 이름 있는 봇은 ua_family 로, 나머지는 일반 패턴으로. 원문 UA 는 기록하지 않음.
// 순서 중요: Threads(Barcelona)·카카오 스크랩이 facebook/일반 패턴보다 먼저.
const BOT_FAMILIES: Array<[RegExp, string]> = [
  // Threads 앱 내 브라우저(사람)도 "Barcelona" 를 담는다 → 브라우저 엔진(AppleWebKit) 없는 것만 미리보기로.
  [/^(?!.*AppleWebKit).*Barcelona/i, "threads"],
  [/kakaotalk-scrap/i, "kakao_scrap"],
  // iMessage 미리보기는 facebookexternalhit·Twitterbot 을 함께 흉내 낸다.
  [/facebookexternalhit.*Twitterbot/i, "imessage"],
  [/facebookexternalhit|Facebot|meta-externalagent|meta-externalfetcher/i, "meta"],
  [/Twitterbot/i, "twitter"],
  [/Slackbot|Slack-ImgProxy/i, "slack"],
  [/Discordbot/i, "discord"],
  [/Googlebot|Google-InspectionTool|GoogleOther/i, "google"],
  [/bingbot/i, "bing"],
  [/Yeti\/|Daumoa/i, "naver_daum"],
  [/^WhatsApp\//i, "whatsapp"],
  // 대소문자 구분: Googlebot·AhrefsBot·bot 은 잡고 CUBOT(기기명)은 안 잡음.
  [/[a-z]bot\b|[A-Za-z]Bot\b|\b[Bb]ot\b/, "other_bot"],
  [/crawler|spider|preview|scrap|^curl|^wget|python-requests|headless/i, "other_bot"],
];

/** UA → { is_bot, ua_family }. 사람 브라우저는 앱 내 브라우저·플랫폼 수준만 짧게 분류. */
export function classifyUa(ua: string): { is_bot: boolean; ua_family: string } {
  // 실제 브라우저는 UA 를 항상 보낸다 — 없으면 스크립트로 본다.
  if (!ua) return { is_bot: true, ua_family: "unknown" };
  for (const [re, family] of BOT_FAMILIES) if (re.test(ua)) return { is_bot: true, ua_family: family };
  if (/KAKAOTALK/i.test(ua)) return { is_bot: false, ua_family: "kakaotalk_inapp" };
  if (/Barcelona/i.test(ua)) return { is_bot: false, ua_family: "threads_inapp" };
  if (/Instagram/i.test(ua)) return { is_bot: false, ua_family: "instagram_inapp" };
  if (/FBAN|FBAV/i.test(ua)) return { is_bot: false, ua_family: "facebook_inapp" };
  if (/NAVER\(inapp/i.test(ua)) return { is_bot: false, ua_family: "naver_inapp" };
  if (/CriOS|Chrome\//i.test(ua)) return { is_bot: false, ua_family: "chrome" };
  if (/Safari\//i.test(ua)) return { is_bot: false, ua_family: "safari" };
  return { is_bot: false, ua_family: "other" };
}
