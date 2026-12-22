import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "오픈소스 라이선스 — neq",
  description: "neq 앱에 쓰인 오픈소스 소프트웨어와 폰트의 라이선스 고지.",
};

// ponytail: apps/native/package.json 의 직접 의존성만 (2026-12-14 수동 생성, 앱에서 import 안 하는 폰트 패키지·내부 패키지 제외).
// 의존성을 추가하면 여기도 한 줄 추가. 전이 의존성까지 필요해지면 license-checker 로 생성 스크립트화.
const PACKAGES: [name: string, license: string, repo: string][] = [
  ["@react-native-async-storage/async-storage", "MIT", "react-native-async-storage/async-storage"],
  ["@react-native-community/netinfo", "MIT", "react-native-netinfo/react-native-netinfo"],
  ["@supabase/supabase-js", "MIT", "supabase/supabase-js"],
  ["expo · expo-* (constants, crypto, font, glass-effect, haptics, image, linear-gradient, linking, router, secure-store, splash-screen, status-bar, updates)", "MIT", "expo/expo"],
  ["lottie-react-native", "Apache-2.0", "lottie-react-native/lottie-react-native"],
  ["posthog-react-native · posthog-react-native-session-replay", "MIT", "PostHog/posthog-js-lite"],
  ["react", "MIT", "facebook/react"],
  ["react-native", "MIT", "facebook/react-native"],
  ["react-native-gesture-handler", "MIT", "software-mansion/react-native-gesture-handler"],
  ["react-native-reanimated · react-native-worklets", "MIT", "software-mansion/react-native-reanimated"],
  ["react-native-safe-area-context", "MIT", "AppAndFlow/react-native-safe-area-context"],
  ["react-native-screens", "MIT", "software-mansion/react-native-screens"],
  ["react-native-svg", "MIT", "software-mansion/react-native-svg"],
];

const FONTS: [name: string, copyright: string, repo: string][] = [
  ["SUIT", "Copyright © 2022 Sun", "sun-typeface/SUIT"],
  ["Unbounded", "Copyright 2022 The Unbounded Project Authors", "googlefonts/unbounded"],
  ["Recursive", "Copyright 2019 The Recursive Project Authors", "arrowtype/recursive"],
];

export default function LicensesPage() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-12 text-[15px] leading-7 text-neutral-100">
      <h1 className="mb-2 text-2xl font-semibold tracking-tight">오픈소스 라이선스</h1>
      <p className="mb-8 text-sm text-neutral-400">
        neq 앱은 아래 오픈소스 소프트웨어와 폰트를 사용해요. 각 라이선스 전문은 저장소에서 볼 수 있어요.
      </p>

      <section className="mb-8">
        <h2 className="mb-2 text-lg font-semibold">폰트 — SIL Open Font License 1.1</h2>
        <ul className="space-y-1 text-neutral-300">
          {FONTS.map(([name, copyright, repo]) => (
            <li key={name}>
              <a className="underline" href={`https://github.com/${repo}`}>{name}</a>
              <span className="text-neutral-400"> — {copyright}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-sm text-neutral-400">
          전문: <a className="underline" href="https://openfontlicense.org/open-font-license-official-text/">openfontlicense.org</a>
        </p>
      </section>

      <section className="mb-8">
        <h2 className="mb-2 text-lg font-semibold">소프트웨어</h2>
        <ul className="space-y-1 text-neutral-300">
          {PACKAGES.map(([name, license, repo]) => (
            <li key={name}>
              <a className="underline" href={`https://github.com/${repo}`}>{name}</a>
              <span className="text-neutral-400"> — {license}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="mb-8">
        <h2 className="mb-2 text-lg font-semibold">작품 정보</h2>
        <a href="https://www.themoviedb.org" className="mb-2 inline-block">
          {/* eslint-disable-next-line @next/next/no-img-element -- TMDB 승인 로고 원본 SVG, 색·비율 변경 금지 */}
          <img src="/brand/tmdb-blue-short.svg" alt="TMDB" className="h-3 w-auto" />
        </a>
        <p className="text-neutral-300">
          This product uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.
        </p>
        <p className="text-neutral-300">OTT 제공처 정보: JustWatch</p>
      </section>
    </main>
  );
}
