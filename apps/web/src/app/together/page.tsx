"use client";

/** 같이 고르기 시작 — 방을 만들고 /together/<id> 로 보낸다. */
import { useRouter } from "next/navigation";
import { useState } from "react";
import { track } from "@/lib/analytics";
import { normalizeCochooseSource } from "@/lib/cochoose";

export default function TogetherStart() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const start = async () => {
    setBusy(true);
    setFailed(false);
    const source = normalizeCochooseSource(new URLSearchParams(window.location.search).get("utm_source"));
    const member = crypto.randomUUID(); // 이 방 전용 익명 id (기기 id 와 분리)
    try {
      const res = await fetch("/api/cochoose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId: member, source }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const { roomId } = (await res.json()) as { roomId: string };
      try {
        localStorage.setItem(`neq:cochoose:${roomId}`, JSON.stringify({ i: 0, likes: [], started: false, source, member }));
      } catch {
        // 저장이 막힌 브라우저 — 방 화면에서 새 id 가 생겨 내 방에 들어갈 수 없다
        throw new Error("storage");
      }
      track("cochoose_created", { room_id: roomId, role: "host", source });
      router.push(`/together/${roomId}`);
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-5 pt-12 pb-10 max-w-[480px] w-full mx-auto">
      <h1 className="text-[28px] font-black leading-[1.2] tracking-[-0.035em]" style={{ color: "var(--text-primary)" }}>
        뭐 볼지, 같이 골라요
      </h1>
      <p className="mt-3 text-[15px] leading-[1.55]" style={{ color: "var(--text-secondary)" }}>
        링크를 보내면 둘이 각자 이번 주 인기작 20편을 넘겨요. 둘 다 좋다고 한 작품만 남겨 드려요. 받는 사람은 앱 설치나 가입
        없이 바로 할 수 있어요.
      </p>
      <button
        type="button"
        onClick={start}
        disabled={busy}
        className="mt-8 w-full min-h-[52px] rounded-xl text-[15px] font-semibold focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:outline-none active:scale-[0.98] transition-transform disabled:opacity-60"
        style={{ background: "var(--accent)", color: "var(--text-inverse)" }}
      >
        {busy ? "방 만드는 중" : "같이 고르기 시작"}
      </button>
      {failed && (
        <p role="alert" className="mt-3 text-[13px]" style={{ color: "var(--danger)" }}>
          방을 만들지 못했어요. 잠시 뒤 다시 눌러 주세요.
        </p>
      )}
    </div>
  );
}
