/**
 * POST /api/cochoose — 같이 고르기 방 만들기. body {memberId, source} → {roomId}
 *
 * 카드 묶음은 이때 TMDB trending/week 상위 20편으로 고정해 방에 저장 — 두 사람이 다른 날 열어도 같은 덱.
 * 저장은 service_role 로만 (테이블은 anon 접근 0, supabase/migrations/20261221_cochoose.sql).
 */
import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getTrending, posterUrl } from "@/lib/tmdb";
import { DECK_SIZE, clientIp, isMemberId, newRoomId, normalizeCochooseSource, type DeckItem } from "@/lib/cochoose";

const LIMIT = { prefix: "cc", max: 10, windowSeconds: 600 };

async function trendingDeck(): Promise<DeckItem[]> {
  const pages = await Promise.all([getTrending("week", 1), getTrending("week", 2)]);
  const seen = new Set<string>();
  const deck: DeckItem[] = [];
  for (const r of pages.flat()) {
    const key = `${r.media_type}:${r.id}`;
    if (!r.poster_path || seen.has(key)) continue;
    seen.add(key);
    deck.push({
      key,
      title: r.title,
      poster: posterUrl(r.poster_path, "w500"),
      year: (r.release_date ?? r.first_air_date ?? "").slice(0, 4),
    });
  }
  return deck.slice(0, DECK_SIZE);
}

export async function POST(req: NextRequest) {
  if (!(await checkRateLimit(clientIp(req), LIMIT)).allowed) {
    return NextResponse.json({ error: "rate-limited" }, { status: 429, headers: { "Retry-After": "600" } });
  }
  const body = (await req.json().catch(() => null)) as { memberId?: unknown; source?: unknown } | null;
  if (!isMemberId(body?.memberId)) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const source = normalizeCochooseSource(typeof body.source === "string" ? body.source : null);

  const deck = await trendingDeck();
  if (deck.length === 0) return NextResponse.json({ error: "unavailable" }, { status: 503 });

  const id = newRoomId();
  try {
    const db = supabaseAdmin();
    const room = await db.from("cochoose_rooms").insert({ id, deck, source });
    if (room.error) throw room.error;
    const host = await db
      .from("cochoose_members")
      .insert({ room_id: id, member_id: body.memberId, role: "host", source });
    if (host.error) {
      await db.from("cochoose_rooms").delete().eq("id", id); // 주인 없는 방이 상한을 차지하지 않게
      throw host.error;
    }
  } catch (err) {
    const e = err as { code?: string; message?: string };
    console.error("[cochoose] create failed:", e.code, e.message ?? String(err));
    return NextResponse.json({ error: "unavailable" }, { status: 503 });
  }
  return NextResponse.json({ roomId: id });
}
