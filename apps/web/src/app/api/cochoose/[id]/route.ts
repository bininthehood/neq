/**
 * 같이 고르기 방.
 *   GET  /api/cochoose/:id?m=<memberId>              → CochooseState
 *   POST /api/cochoose/:id {memberId, action:"join", source}  → 빈자리면 guest 로 들어감 → CochooseState
 *   POST /api/cochoose/:id {memberId, action:"finish", likes} → 좋아요 저장·완료 → CochooseState
 *
 * 상대의 member_id·좋아요 목록은 내려보내지 않는다 — 둘 다 끝난 뒤 겹친 작품만.
 */
import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { supabaseAdmin } from "@/lib/supabase-admin";
import {
  clientIp,
  isMemberId,
  isRoomId,
  normalizeCochooseSource,
  toState,
  validateLikes,
  type CochooseMember,
  type DeckItem,
} from "@/lib/cochoose";

// 대기 화면이 4초마다 묻는다(분당 15회). 같은 IP 뒤 여러 사람(통신사 NAT)·두 탭 여유로 60.
const LIMIT = { prefix: "ccr", max: 60, windowSeconds: 60 };

type Params = { params: Promise<{ id: string }> };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function load(id: string): Promise<{ deck: DeckItem[]; members: CochooseMember[] } | null> {
  const db = supabaseAdmin();
  const [room, members] = await Promise.all([
    db.from("cochoose_rooms").select("deck").eq("id", id).maybeSingle(),
    db.from("cochoose_members").select("member_id, role, likes, completed_at").eq("room_id", id),
  ]);
  if (room.error) throw room.error;
  if (members.error) throw members.error;
  if (!room.data) return null;
  return { deck: room.data.deck as DeckItem[], members: (members.data ?? []) as CochooseMember[] };
}

async function guard(req: NextRequest, params: Params["params"]): Promise<string | NextResponse> {
  if (!(await checkRateLimit(clientIp(req), LIMIT)).allowed) return json({ error: "rate-limited" }, 429);
  const { id } = await params;
  return isRoomId(id) ? id : json({ error: "not-found" }, 404);
}

function fail(err: unknown) {
  const e = err as { code?: string; message?: string };
  console.error("[cochoose] room failed:", e.code, e.message ?? String(err));
  return json({ error: "unavailable" }, 503);
}

export async function GET(req: NextRequest, { params }: Params) {
  const id = await guard(req, params);
  if (typeof id !== "string") return id;
  const memberId = req.nextUrl.searchParams.get("m");
  if (!isMemberId(memberId)) return json({ error: "invalid" }, 400);
  try {
    const room = await load(id);
    return room ? json(toState(room.deck, room.members, memberId)) : json({ error: "not-found" }, 404);
  } catch (err) {
    return fail(err);
  }
}

export async function POST(req: NextRequest, { params }: Params) {
  const id = await guard(req, params);
  if (typeof id !== "string") return id;
  // 정상 본문은 1KB 안팎. content-length 없는(chunked) 요청도 막도록 읽은 길이로 본다.
  const raw = await req.text().catch(() => "");
  if (raw.length > 4096) return json({ error: "invalid" }, 413);
  let body: Record<string, unknown> | null = null;
  try {
    body = JSON.parse(raw);
  } catch {
    // body null → 400
  }
  const memberId = body?.memberId;
  if (!isMemberId(memberId) || (body?.action !== "join" && body?.action !== "finish")) {
    return json({ error: "invalid" }, 400);
  }

  try {
    const room = await load(id);
    if (!room) return json({ error: "not-found" }, 404);
    const db = supabaseAdmin();
    const me = room.members.find((m) => m.member_id === memberId);

    if (body.action === "join") {
      if (me) return json(toState(room.deck, room.members, memberId));
      if (room.members.length >= 2) return json({ error: "full" }, 409);
      const source = normalizeCochooseSource(typeof body.source === "string" ? body.source : null);
      const ins = await db.from("cochoose_members").insert({ room_id: id, member_id: memberId, role: "guest", source });
      if (ins.error?.code === "23505") {
        // 같은 사람의 중복 요청(PK)이면 그대로 진행, 다른 사람이 guest 자리를 먼저 차지했으면(unique role) full
        const again = await load(id);
        if (!again?.members.some((m) => m.member_id === memberId)) return json({ error: "full" }, 409);
      } else if (ins.error) throw ins.error;
    } else {
      if (!me) return json({ error: "not-member" }, 403);
      const likes = validateLikes(body.likes, room.deck);
      if (!likes) return json({ error: "invalid" }, 400);
      // 처음 끝낸 결과를 남긴다 (다른 탭에서 다시 보내도 덮지 않음)
      const upd = await db
        .from("cochoose_members")
        .update({ likes, completed_at: new Date().toISOString() })
        .eq("room_id", id)
        .eq("member_id", memberId)
        .is("completed_at", null);
      if (upd.error) throw upd.error;
    }
    const after = await load(id);
    return after ? json(toState(after.deck, after.members, memberId)) : json({ error: "not-found" }, 404);
  } catch (err) {
    return fail(err);
  }
}
