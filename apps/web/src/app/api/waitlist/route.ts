/**
 * POST /api/waitlist — 영어 대기 명단 (/en) 등록.
 *
 * - 검증: lib/waitlist.ts (이메일·국가·서비스·ct)
 * - 저장: waitlist_signups. anon 키로 insert — RLS 가 insert 만 허용(읽기 불가).
 * - 중복: unique(email) 위반은 성공으로 응답 (등록 여부를 드러내지 않음).
 * - rate limit: IP 당 10분 5회.
 * - 이메일은 PostHog 로 보내지 않는다. 이벤트는 클라이언트가 성공 응답 뒤에 남긴다.
 */
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { checkRateLimit } from "@/lib/rate-limit";
import { validateWaitlist } from "@/lib/waitlist";

const LIMIT = { prefix: "wl", max: 5, windowSeconds: 600 };

export async function POST(req: NextRequest) {
  const ip =
    req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  if (!(await checkRateLimit(ip, LIMIT)).allowed) {
    return NextResponse.json({ error: "rate-limited" }, { status: 429, headers: { "Retry-After": "600" } });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }
  // 봇 거르기용 숨은 칸 — 채워져 오면 저장 없이 성공처럼 응답.
  if (body && typeof body === "object" && (body as Record<string, unknown>).website) {
    return NextResponse.json({ ok: true });
  }
  const input = validateWaitlist(body);
  if (!input) return NextResponse.json({ error: "invalid" }, { status: 400 });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return NextResponse.json({ error: "unavailable" }, { status: 503 });

  const db = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await db.from("waitlist_signups").insert(input);
  if (error && error.code !== "23505") {
    console.error("[waitlist] insert failed:", error.code, error.message);
    return NextResponse.json({ error: "unavailable" }, { status: 503 });
  }
  return NextResponse.json({ ok: true });
}
