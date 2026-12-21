import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isRoomId } from "@/lib/cochoose";
import CochooseRoom from "./CochooseRoom";

const TITLE = "같이 고르기 — neq,";
const DESC = "오늘 뭐 볼지 같이 골라요. 20편 넘기면 둘 다 좋다고 한 것만 보여 줘요.";

// 카카오톡·메시지 링크 미리보기용 — 레이아웃 openGraph 를 그대로 물려받으면 일반 소개 카드·사이트 루트 url 이 뜬다.
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return {
    title: TITLE,
    description: DESC,
    robots: { index: false },
    openGraph: { title: TITLE, description: DESC, url: `/together/${id}`, images: ["/og-image.png?v=20261214a"] },
    twitter: { title: TITLE, description: DESC },
  };
}

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isRoomId(id)) notFound();
  return <CochooseRoom id={id} />;
}
