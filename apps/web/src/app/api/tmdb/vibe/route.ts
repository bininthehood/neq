import { NextRequest, NextResponse } from "next/server";
import type { Vibe } from "@neq/core";
import { supabaseMirror } from "@/lib/supabase-admin";

/**
 * 작품 '결' 저장값 (미러 tmdb_vibe — 요청 시 태깅 없음). 기기 안 취향 풀이 받은 덱을 재정렬할 때 쓴다.
 *
 * GET /api/tmdb/vibe?ids=155,27205   (영화만, 최대 100개)
 *  → { vibes: { "155": { v: [..6], c: [..6] }, ... } }  태깅 안 된 작품은 빠진다.
 */
const MAX_IDS = 100;
const PUBLIC_CACHE = { "Cache-Control": "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400" };

export async function GET(req: NextRequest) {
  const ids = [
    ...new Set(
      (req.nextUrl.searchParams.get("ids") ?? "")
        .split(",")
        .map(Number)
        .filter((n) => Number.isInteger(n) && n > 0),
    ),
  ].slice(0, MAX_IDS);
  if (ids.length === 0) return NextResponse.json({ error: "ids 필수" }, { status: 400 });

  let admin: ReturnType<typeof supabaseMirror>;
  try {
    admin = supabaseMirror();
  } catch {
    return NextResponse.json({ error: "server unavailable" }, { status: 503 });
  }
  const { data, error } = await admin.from("tmdb_vibe").select("tmdb_id, v, c").eq("media_type", "movie").in("tmdb_id", ids);
  if (error) {
    console.warn(`[vibe] tmdb_vibe 조회 실패 ${error.code ?? ""} ${error.message}`);
    return NextResponse.json({ error: "server unavailable" }, { status: 503 });
  }
  const vibes: Record<string, Vibe> = {};
  for (const r of data as { tmdb_id: number; v: number[]; c: number[] }[]) vibes[r.tmdb_id] = { v: r.v, c: r.c };
  return NextResponse.json({ vibes }, { headers: PUBLIC_CACHE });
}
