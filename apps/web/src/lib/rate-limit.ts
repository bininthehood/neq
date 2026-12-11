import { Redis } from "@upstash/redis";
import { reserveDailyBudget } from "./recommend-budget";

/**
 * /api/recommend rate limit (분당 60회/IP).
 *
 * **Upstash Redis 우선, in-memory fallback.**
 *
 * 배경: 기존 in-memory `Map` 은 Vercel 멀티 인스턴스에서 각 인스턴스가 독립 Map
 * 을 가져 실효 limit 이 N배로 증가 (취약점 분석 D7 보고). Upstash REST 클라이언트
 * 로 동기화 — 모든 인스턴스가 동일 카운터 사용.
 *
 * 동작:
 *   - `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` 설정 시 Redis 사용
 *   - 미설정 또는 Redis 일시 오류 시 in-memory fallback (가용성 우선)
 *   - 카운터: `INCR rl:<ip>` + 첫 호출 시 `EXPIRE 60` — fixed window
 *
 * 환경변수 누락 시: 기존 동작 (single-instance 에서만 유효한 제한). 안전한 dev 경험.
 */

const WINDOW_SECONDS = 60;
const MAX_REQUESTS = 60;

const redis: Redis | null = (() => {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  try {
    return new Redis({ url, token });
  } catch {
    return null;
  }
})();

const memoryRequests = new Map<string, { count: number; resetAt: number }>();

type Limit = { prefix: string; max: number; windowSeconds: number };
const DEFAULT_LIMIT: Limit = { prefix: "rl", max: MAX_REQUESTS, windowSeconds: WINDOW_SECONDS };

function checkInMemory(key: string, { max, windowSeconds }: Limit): { allowed: boolean; remaining: number } {
  const now = Date.now();
  const entry = memoryRequests.get(key);

  if (memoryRequests.size > 1_000) {
    for (const [key, val] of memoryRequests) {
      if (val.resetAt < now) memoryRequests.delete(key);
    }
  }

  if (!entry || entry.resetAt < now) {
    memoryRequests.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
    return { allowed: true, remaining: max - 1 };
  }

  if (entry.count >= max) {
    return { allowed: false, remaining: 0 };
  }

  entry.count++;
  return { allowed: true, remaining: max - entry.count };
}

/** 기본값은 /api/recommend (분당 60회). 다른 라우트는 prefix 를 달리해 카운터를 나눈다. */
export async function checkRateLimit(
  ip: string,
  limit: Limit = DEFAULT_LIMIT,
): Promise<{ allowed: boolean; remaining: number }> {
  const key = `${limit.prefix}:${ip}`;
  if (!redis) return checkInMemory(key, limit);

  try {
    const count = await redis.incr(key);
    if (count === 1) {
      // 첫 호출에서만 TTL 설정 — 이후 같은 키는 만료 후 자동 리셋.
      await redis.expire(key, limit.windowSeconds);
    }
    if (count > limit.max) {
      return { allowed: false, remaining: 0 };
    }
    return { allowed: true, remaining: limit.max - count };
  } catch {
    return checkInMemory(key, limit);
  }
}

/** An opt-in global cap. A configured cap requires Redis; storage failures stop paid calls. */
export async function checkDailyRecommendationBudget(): Promise<boolean> {
  const raw = process.env.RECOMMEND_DAILY_MAX_REQUESTS;
  if (!raw) return true;
  const max = Number(raw);
  if (!Number.isInteger(max) || max < 1) {
    throw new Error("RECOMMEND_DAILY_MAX_REQUESTS must be a positive integer");
  }
  if (!redis) throw new Error("Shared Redis is required for the recommendation budget");
  return reserveDailyBudget(redis, max);
}
