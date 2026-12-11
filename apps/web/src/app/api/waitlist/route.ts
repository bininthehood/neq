/**
 * POST /api/waitlist — 영어 대기 명단 (/en) 등록.
 *
 * - 검증: lib/waitlist.ts (이메일·국가·서비스·ct)
 * - 저장: waitlist_signups. service_role 로만 insert — 테이블은 anon·authenticated 접근 0(RLS·권한 회수).
 *   이 라우트가 유일한 입구라 검증·허니팟·rate limit 을 우회할 수 없다.
 * - 중복: unique(email) 위반은 성공으로 응답 (등록 여부를 드러내지 않음).
 * - rate limit: IP 당 10분 5회.
 * - 이메일은 PostHog 로 보내지 않는다. 이벤트는 클라이언트가 성공 응답 뒤에 남긴다.
 */
import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { validateWaitlist } from "@/lib/waitlist";

const LIMIT = { prefix: "wl", max: 5, windowSeconds: 600 };

export async function POST(req: NextRequest) {
  const ip =
    req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  if (!(await checkRateLimit(ip, LIMIT)).allowed) {
    return NextResponse.json({ error: "rate-limited" }, { status: 429, headers: { "Retry-After": "600" } });
  }

  // 정상 본문은 300바이트 안팎. 큰 본문은 파싱 전에 버린다.
  if (Number(req.headers.get("content-length") ?? 0) > 4096) {
    return NextResponse.json({ error: "invalid" }, { status: 413 });
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }
  // 봇 거르기용 숨은 칸 — 채워져 오면 저장 없이 성공처럼 응답.
  if (body && typeof body === "object" && (body as Record<string, unknown>).hp_check) {
    return NextResponse.json({ ok: true });
  }
  const input = validateWaitlist(body);
  if (!input) return NextResponse.json({ error: "invalid" }, { status: 400 });

  let error: { code?: string; message: string } | null;
  try {
    ({ error } = await supabaseAdmin().from("waitlist_signups").insert(input));
  } catch (err) {
    error = { message: String(err) }; // env 누락
  }
  if (error?.code === "23514") return NextResponse.json({ error: "invalid" }, { status: 400 });
  if (error && error.code !== "23505") {
    console.error("[waitlist] insert failed:", error.code, error.message);
    return NextResponse.json({ error: "unavailable" }, { status: 503 });
  }
  return NextResponse.json({ ok: true });
}
