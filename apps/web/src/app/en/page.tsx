import type { Metadata, Viewport } from "next";
import { Unbounded } from "next/font/google";
import WaitlistForm from "./WaitlistForm";
import s from "./en.module.css";

/**
 * neq.me/en — 영어 대기 명단 (2026-12-11 글로벌 수요 검증, 4주).
 * 기획: 해외 K-콘텐츠 팬용 "오늘 볼 한국 작품 한 편 + 내 나라 시청처".
 * 국내 화면·토큰과 분리 — Night Pool 토큰을 이 페이지 CSS 모듈에만 둔다(웹 전역 토큰은 아직 Quiet Ink).
 */

const unbounded = Unbounded({ subsets: ["latin"], weight: ["700", "900"], display: "swap", variable: "--en-display" });

const TITLE = "neq, — Tonight's one Korean film or drama";
const DESCRIPTION =
  "One Korean film or drama for tonight, and where to stream it in your country. Join the waitlist.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/en" },
  openGraph: { type: "website", locale: "en_US", url: "/en", title: TITLE, description: DESCRIPTION, siteName: "neq," },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
};

// 루트 themeColor 는 Quiet Ink(#12110E) — 이 페이지만 Night Pool bg 로.
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#071B20" },
    { media: "(prefers-color-scheme: light)", color: "#EAF6F5" },
  ],
};

// 2026-12-11 TMDB watch/providers 기준 실제 시청처. 나라마다 다르다는 걸 보여주려고 나라를 섞었다.
const POSTERS = [
  { title: "Squid Game", path: "/1QdXdRYfktUSONkl1oD5gc6Be0s.jpg", where: "US · Netflix" },
  { title: "Parasite", path: "/7IiTTgloJzvGI1TAYymCfbfl3vT.jpg", where: "UK · MUBI" },
  { title: "It's Okay to Not Be Okay", path: "/8XSJfLeImX8NszDUFnK1lbseCi8.jpg", where: "US · Viki" },
  { title: "Train to Busan", path: "/vNVFt6dtcqnI7hqa6LFBUibuFiw.jpg", where: "PH · Prime Video" },
  { title: "Guardian: The Lonely and Great God", path: "/sPkxHNw5BFvuCFGWw825TS7n6X3.jpg", where: "PH · Viu" },
  { title: "The Handmaiden", path: "/dLlH4aNHdnmf62umnInL8xPlPzw.jpg", where: "US · Prime Video" },
  { title: "Sweet Home", path: "/owGb1SExjoEZWOvPx6hAVAi2B7D.jpg", where: "ID · Netflix" },
  { title: "Oldboy", path: "/pWDtjs568ZfOTMbURQBYuT4Qxka.jpg", where: "BR · MUBI" },
];

export default function EnWaitlistPage() {
  return (
    <main lang="en" className={`${s.page} ${unbounded.variable}`}>
      {/* SUIT 는 Google Fonts 에 없어 공식 CDN. React 19 가 head 로 올린다. */}
      <link
        rel="stylesheet"
        href="https://cdn.jsdelivr.net/gh/sun-typeface/SUIT@2.0.5/fonts/variable/woff2/SUIT-Variable.css"
        precedence="default"
      />
      <div className={s.wrap}>
        <span className={s.wordmark} role="img" aria-label="neq," />

        <section className={s.head}>
          <h1 className={s.h1}>Tonight&rsquo;s one Korean film or drama — and where to stream it in your country.</h1>
          <p className={s.lead}>
            No endless scrolling. neq, hands you one Korean pick for tonight and tells you which service has it
            where you live. We&rsquo;re opening outside Korea soon.
          </p>
        </section>

        <div className={s.feed} aria-hidden="true">
          <div className={s.track}>
            {[...POSTERS, ...POSTERS].map((p, i) => (
              <figure key={i} className={s.card}>
                {/* eslint-disable-next-line @next/next/no-img-element -- 장식용 루프, 최적화 불필요 */}
                <img src={`https://image.tmdb.org/t/p/w342${p.path}`} alt="" />
                <figcaption>
                  <span className={s.cardTitle}>{p.title}</span>
                  <span className={s.cardWhere}>{p.where}</span>
                </figcaption>
              </figure>
            ))}
          </div>
        </div>

        <section className={s.form} aria-label="Join the waitlist">
          <WaitlistForm />
        </section>

        <footer className={s.foot}>
          Posters from TMDB; availability data (Dec 2026) from JustWatch via TMDB. This product uses the TMDB API but is not endorsed or
          certified by TMDB.
        </footer>
      </div>
    </main>
  );
}
