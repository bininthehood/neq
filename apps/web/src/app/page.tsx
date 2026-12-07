"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { needsLegacyOnboarding } from "@/lib/onboarding-a";

export default function Home() {
  const router = useRouter();

  useEffect(() => {
    // 온보딩 A안 — 신규도 바로 발견 카드. 옛 9화면 온보딩은 A안을 끈 경우에만.
    if (needsLegacyOnboarding()) {
      router.replace("/onboarding");
    } else {
      router.replace("/discover");
    }
  }, [router]);

  return <div className="h-dvh" style={{ background: "var(--background)" }} />;
}
