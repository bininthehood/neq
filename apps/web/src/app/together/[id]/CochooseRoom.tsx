"use client";

/**
 * 같이 고르기 방 — 초대 → 20장 넘기기 → (상대 기다림) → 둘 다 좋아한 작품.
 * 진행(몇 장째·좋아요)은 이 브라우저 localStorage 에만, 끝낼 때 한 번 서버로 보낸다.
 * 참여자 id 는 방마다 새로 만든 UUID(기기 id 와 분리). 자리는 '고르기 시작'을 눌러야 차지한다 —
 * 만든 사람이 카톡 안 브라우저 등에서 자기 링크를 열어 보기만 해도 친구 자리를 뺏지 않게.
 */
import NextImage from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { IconClose, IconHeart, IconShare } from "@/components/Icons";
import { track } from "@/lib/analytics";
import { appCtaHref, normalizeCochooseSource, shouldTrackOpened, type CochooseState, type DeckItem } from "@/lib/cochoose";

interface Progress {
  i: number;
  likes: string[];
  started: boolean;
  source: string;
  member: string; // 이 방에서의 익명 참여자 id
  opened?: boolean; // cochoose_opened 보냄 (브라우저·방당 1회)
}

const POLL_MS = 4000;
const progressKey = (id: string) => `neq:cochoose:${id}`;

function readProgress(id: string): Progress | null {
  try {
    return JSON.parse(localStorage.getItem(progressKey(id)) ?? "null");
  } catch {
    return null;
  }
}

function inviteUrl(id: string): string {
  return `${window.location.origin}/together/${id}?utm_source=cochoose_invite`;
}

/** OS 공유 시트, 없으면 클립보드. 공유됐으면 true. */
async function shareInvite(id: string): Promise<boolean> {
  const url = inviteUrl(id);
  const text = "오늘 뭐 볼지 같이 골라요. 20편 넘기면 둘 다 좋다고 한 것만 보여 줘요.";
  if (navigator.share) {
    try {
      await navigator.share({ title: "neq, 같이 고르기", text, url });
      return true;
    } catch {
      return false; // 취소
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return true;
  } catch {
    return false;
  }
}

const PRIMARY =
  "w-full min-h-[52px] rounded-xl text-[15px] font-semibold flex items-center justify-center gap-2 focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:outline-none active:scale-[0.98] transition-transform";

export default function CochooseRoom({ id }: { id: string }) {
  const [state, setState] = useState<CochooseState | null>(null);
  const [error, setError] = useState<"not-found" | "full" | "unavailable" | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [copied, setCopied] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendFailed, setSendFailed] = useState(false);
  const memberId = useRef("");

  const props = useCallback(
    (extra?: Record<string, string | number | boolean>) => ({
      room_id: id,
      role: state?.me?.role ?? "guest",
      source: progress?.source ?? "direct",
      ...extra,
    }),
    [id, state?.me?.role, progress?.source],
  );

  const save = useCallback(
    (p: Progress) => {
      setProgress(p);
      try {
        localStorage.setItem(progressKey(id), JSON.stringify(p));
      } catch {
        // 저장 실패해도 이 탭에서는 계속 진행
      }
    },
    [id],
  );

  const call = useCallback(
    async (init?: { action: "join" | "finish"; likes?: string[]; source?: string }) => {
      const res = init
        ? await fetch(`/api/cochoose/${id}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ memberId: memberId.current, ...init }),
          })
        : await fetch(`/api/cochoose/${id}?m=${memberId.current}`, { cache: "no-store" });
      if (res.status === 404) throw "not-found";
      if (res.status === 409) throw "full";
      if (!res.ok) throw "unavailable";
      return (await res.json()) as CochooseState;
    },
    [id],
  );

  // 첫 진입: 내 자리 확인만 (들어가는 건 '고르기 시작'에서)
  useEffect(() => {
    const stored = readProgress(id);
    const p: Progress = {
      i: 0,
      likes: [],
      started: false,
      source: normalizeCochooseSource(new URL(window.location.href).searchParams.get("utm_source")),
      ...stored,
      member: stored?.member ?? crypto.randomUUID(),
    };
    memberId.current = p.member;
    /* eslint-disable-next-line react-hooks/set-state-in-effect -- 마운트 1회 localStorage 읽기 */
    save(p);
    call().then(
      (s) => {
        if (!s.me && s.full) return setError("full");
        setState(s);
        if (shouldTrackOpened(s, !!p.opened)) {
          track("cochoose_opened", { room_id: id, role: "guest", source: p.source });
          save({ ...p, opened: true });
        }
      },
      (e) => setError(typeof e === "string" ? (e as "full") : "unavailable"),
    );
  }, [id, call, save]);

  const start = async () => {
    if (!state || !progress) return;
    if (!state.me) {
      try {
        setState(await call({ action: "join", source: progress.source }));
        track("cochoose_joined", { room_id: id, role: "guest", source: progress.source });
      } catch (e) {
        setError(typeof e === "string" ? (e as "full") : "unavailable");
        return;
      }
    }
    save({ ...progress, started: true });
  };

  // 끝냈는데 상대를 기다리는 중 → 4초마다 확인
  const waiting = !!state?.me?.done && !state.matches;
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") call().then(setState, () => {});
    }, POLL_MS);
    return () => clearInterval(t);
  }, [waiting, call]);

  const matchCount = state?.matches?.length;
  useEffect(() => {
    if (matchCount !== undefined) track("cochoose_match_shown", props({ match_count: matchCount }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 겹친 화면 첫 노출 1회
  }, [matchCount]);

  const onSwipe = (liked: boolean) => {
    if (!state || !progress) return;
    const card = state.deck[progress.i];
    if (!card) return;
    const next: Progress = {
      ...progress,
      i: progress.i + 1,
      likes: liked ? [...progress.likes, card.key] : progress.likes,
    };
    save(next);
    track("cochoose_swiped", props({ swiped_count: next.i, liked }));
    if (next.i >= state.deck.length) finish(next);
  };

  const finish = async (p: Progress) => {
    setSending(true);
    setSendFailed(false);
    try {
      const s = await call({ action: "finish", likes: p.likes });
      track("cochoose_completed", props({ liked_count: p.likes.length }));
      setState(s);
    } catch {
      setSendFailed(true); // '다 넘겼어요' 화면의 '결과 보내기'로 다시 시도
    } finally {
      setSending(false);
    }
  };

  const onShare = async (reinvite: boolean) => {
    if (!(await shareInvite(id))) return;
    if (reinvite) track("cochoose_reinvited", props({ from: "waiting" }));
    if (!navigator.share) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  // ── 화면 ──
  if (error) return <ErrorScreen kind={error} />;
  if (!state || !progress) return <Shell><p style={{ color: "var(--text-secondary)" }}>방을 불러오는 중이에요</p></Shell>;

  const role = state.me?.role ?? "guest";
  const shareLabel = copied ? "링크를 복사했어요" : "링크 보내기";

  if (state.matches) {
    return (
      <Shell>
        <Title>{state.matches.length > 0 ? `둘 다 좋다고 한 작품 ${state.matches.length}편` : "이번엔 겹친 작품이 없어요"}</Title>
        <Sub>
          {state.matches.length > 0
            ? "오늘은 이 중에서 골라 보세요."
            : "취향이 꽤 다르네요. 새 묶음으로 한 번 더 해 볼까요?"}
        </Sub>
        <ul className="grid grid-cols-2 gap-3 mt-6">
          {state.matches.map((m) => (
            <li key={m.key}>
              <Poster item={m} />
              <p className="mt-2 text-[15px] font-semibold leading-snug" style={{ color: "var(--text-primary)" }}>{m.title}</p>
              <p className="text-[13px] tabular-nums" style={{ color: "var(--text-muted)", fontFamily: "var(--font-data)" }}>{m.year}</p>
            </li>
          ))}
        </ul>
        <div className="mt-8 flex flex-col gap-3">
          <a
            href={appCtaHref(progress.source)}
            onClick={() => track("cochoose_app_cta_clicked", props())}
            className={PRIMARY}
            style={{ background: "var(--accent)", color: "var(--text-inverse)" }}
          >
            neq 앱에서 더 고르기
          </a>
          <Link
            href="/together"
            onClick={() => track("cochoose_reinvited", props({ from: "match" }))}
            className={PRIMARY}
            style={{ background: "var(--surface-raised)", color: "var(--text-primary)" }}
          >
            다른 사람과 또 고르기
          </Link>
        </div>
      </Shell>
    );
  }

  if (state.me?.done) {
    return (
      <Shell>
        <Title>다 골랐어요</Title>
        <Sub>
          {state.partnerJoined
            ? "친구가 아직 고르는 중이에요. 끝나면 이 화면에 겹친 작품이 떠요."
            : "친구가 아직 링크를 열지 않았어요. 한 번 더 보내 볼까요?"}
        </Sub>
        <div className="mt-8">
          <button type="button" onClick={() => onShare(true)} className={PRIMARY} style={{ background: "var(--surface-raised)", color: "var(--text-primary)" }}>
            <IconShare size={18} /> {shareLabel}
          </button>
        </div>
      </Shell>
    );
  }

  if (!progress.started && progress.i === 0) {
    return (
      <Shell>
        <Title>{role === "host" ? "같이 고를 사람에게 링크를 보내요" : "친구가 같이 고르자고 했어요"}</Title>
        <Sub>
          이번 주 인기작 {state.deck.length}편을 각자 넘겨요. 보고 싶으면 좋아요, 아니면 넘기기. 둘 다 좋다고 한 작품만 보여
          드려요. 앱 설치나 가입은 필요 없어요.
        </Sub>
        <div className="mt-8 flex flex-col gap-3">
          {role === "host" && (
            <button type="button" onClick={() => onShare(false)} className={PRIMARY} style={{ background: "var(--accent)", color: "var(--text-inverse)" }}>
              <IconShare size={18} /> {shareLabel}
            </button>
          )}
          <button
            type="button"
            onClick={start}
            className={PRIMARY}
            style={role === "host" ? { background: "var(--surface-raised)", color: "var(--text-primary)" } : { background: "var(--accent)", color: "var(--text-inverse)" }}
          >
            {role === "host" ? "먼저 고르기 시작" : "고르기 시작"}
          </button>
        </div>
        {role === "host" && (
          <p className="mt-4 text-[13px]" style={{ color: "var(--text-muted)" }}>
            {state.partnerJoined ? "친구가 들어왔어요." : "링크는 나중에 보내도 돼요."}
          </p>
        )}
      </Shell>
    );
  }

  const card = state.deck[progress.i];
  if (!card) {
    // 마지막 장은 넘겼는데 전송이 실패·중단된 경우
    return (
      <Shell>
        <Title>다 넘겼어요</Title>
        <div className="mt-8">
          <button
            type="button"
            onClick={() => finish(progress)}
            disabled={sending}
            className={`${PRIMARY} disabled:opacity-60`}
            style={{ background: "var(--accent)", color: "var(--text-inverse)" }}
          >
            {sending ? "보내는 중" : "결과 보내기"}
          </button>
          {sendFailed && (
            <p role="alert" className="mt-3 text-[13px]" style={{ color: "var(--danger)" }}>
              결과를 보내지 못했어요. 잠시 뒤 다시 눌러 주세요.
            </p>
          )}
        </div>
      </Shell>
    );
  }
  return <SwipeView card={card} index={progress.i} total={state.deck.length} onSwipe={onSwipe} />;
}

function SwipeView({ card, index, total, onSwipe }: { card: DeckItem; index: number; total: number; onSwipe: (liked: boolean) => void }) {
  const [dx, setDx] = useState(0);
  const [startX, setStartX] = useState<number | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") onSwipe(true);
      if (e.key === "ArrowLeft") onSwipe(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onSwipe]);

  const end = () => {
    if (startX === null) return;
    setStartX(null);
    setDx(0);
    if (Math.abs(dx) > 90) onSwipe(dx > 0);
  };

  return (
    <div className="flex-1 flex flex-col px-5 pt-6 pb-8 max-w-[480px] w-full mx-auto">
      <p className="text-[13px] tabular-nums" style={{ color: "var(--text-muted)", fontFamily: "var(--font-data)" }}>
        {index + 1} / {total}
      </p>
      <div
        key={card.key}
        className="relative flex-1 mt-3 min-h-0 select-none"
        style={{ touchAction: "pan-y", transform: `translateX(${dx}px) rotate(${dx / 25}deg)`, transition: startX === null ? "transform 200ms var(--ease-soft, ease)" : "none" }}
        onPointerDown={(e) => {
          setStartX(e.clientX);
          (e.target as Element).setPointerCapture?.(e.pointerId);
        }}
        onPointerMove={(e) => startX !== null && setDx(e.clientX - startX)}
        onPointerUp={end}
        onPointerCancel={end}
      >
        <Poster item={card} fill />
      </div>
      <p className="mt-4 text-[22px] font-extrabold leading-tight tracking-[-0.03em]" style={{ color: "var(--text-primary)" }}>
        {card.title}
      </p>
      <p className="text-[13px] tabular-nums" style={{ color: "var(--text-muted)", fontFamily: "var(--font-data)" }}>{card.year}</p>
      <div className="mt-5 grid grid-cols-2 gap-3">
        <button type="button" onClick={() => onSwipe(false)} className={PRIMARY} style={{ background: "var(--surface-raised)", color: "var(--text-primary)" }}>
          <IconClose size={18} /> 넘기기
        </button>
        <button type="button" onClick={() => onSwipe(true)} className={PRIMARY} style={{ background: "var(--accent)", color: "var(--text-inverse)" }}>
          <IconHeart size={18} /> 좋아요
        </button>
      </div>
    </div>
  );
}

function Poster({ item, fill }: { item: DeckItem; fill?: boolean }) {
  const box = fill ? "absolute inset-0" : "relative aspect-[2/3]";
  return (
    <div className={`${box} rounded-xl overflow-hidden`} style={{ background: "var(--surface)" }}>
      {item.poster && (
        <NextImage src={item.poster} alt="" fill priority={fill} sizes="(max-width: 480px) 100vw, 480px" className="object-cover pointer-events-none" draggable={false} />
      )}
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="flex-1 overflow-y-auto px-5 pt-12 pb-10 max-w-[480px] w-full mx-auto">{children}</div>;
}

function Title({ children }: { children: React.ReactNode }) {
  return (
    <h1 className="text-[28px] font-black leading-[1.2] tracking-[-0.035em]" style={{ color: "var(--text-primary)" }}>
      {children}
    </h1>
  );
}

function Sub({ children }: { children: React.ReactNode }) {
  return <p className="mt-3 text-[15px] leading-[1.55]" style={{ color: "var(--text-secondary)" }}>{children}</p>;
}

function ErrorScreen({ kind }: { kind: "not-found" | "full" | "unavailable" }) {
  const copy = {
    "not-found": ["링크가 맞지 않아요", "방이 없거나 주소가 잘렸어요. 직접 새로 만들어 볼 수 있어요."],
    full: ["이미 두 사람이 고르고 있어요", "같이 고르기는 두 사람씩이에요. 새 방을 만들어 다른 사람과 해 보세요."],
    unavailable: ["잠깐 연결이 안 돼요", "조금 뒤에 다시 열어 주세요."],
  }[kind];
  return (
    <Shell>
      <Title>{copy[0]}</Title>
      <Sub>{copy[1]}</Sub>
      <div className="mt-8">
        <Link href="/together" className={PRIMARY} style={{ background: "var(--surface-raised)", color: "var(--text-primary)" }}>
          새로 같이 고르기
        </Link>
      </div>
    </Shell>
  );
}
