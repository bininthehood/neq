import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isRoomId } from "@/lib/cochoose";
import CochooseRoom from "./CochooseRoom";

// 카카오톡·메시지 링크 미리보기용
export const metadata: Metadata = {
  title: "같이 고르기 — neq,",
  description: "오늘 뭐 볼지 같이 골라요. 20편 넘기면 둘 다 좋다고 한 것만 보여 줘요.",
  robots: { index: false },
};

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isRoomId(id)) notFound();
  return <CochooseRoom id={id} />;
}
