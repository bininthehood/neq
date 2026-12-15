import type { WatchReport, SavedItem } from './types';
import { colors } from './tokens';
import { ottNames } from './providers';

/**
 * Profile 화면 — 실제 데이터 기반 분포 계산 (mock 금지).
 * web `apps/web/src/lib/profile-stats.ts` 와 1:1 정합 (`calcMonthlyWatch`,
 * `calcTypeDistribution`, `calcOTTDistribution`).
 *
 * 순수 함수 — 입력 = reports/saved, 출력 = 월별 buckets 또는 분포 row.
 *
 * 색상 차이: web 은 `DistributionRow.color` 에 CSS 변수 문자열("var(--accent)")
 * 을 담지만, RN 은 CSS 변수를 해석하지 못한다. native 는 `lib/tokens.ts` 의
 * 실제 hex/rgba 값을 담는다 — 분포 의미(영화/시리즈/OTT 순위)는 동일.
 */

export interface DistributionRow {
  label: string;
  value: number; // 0-100
  count: number;
  color: string;
}

/**
 * type (movie/series) 비중 — web `calcTypeDistribution` 정합.
 * web 은 "시리즈" 에 `#9B8AE0` 를 직접 하드코딩 — native 도 동일 hex 사용
 * (tokens 에 해당 보라색 토큰 없음 — web 정본 색을 그대로 따름).
 */
export function calcTypeDistribution(saved: SavedItem[]): DistributionRow[] {
  if (saved.length === 0) return [];
  // 2026-05-20 — variety(예능) 3종 카운트. Recommendation.type 확장 후 통계 정확도.
  let movie = 0;
  let series = 0;
  let variety = 0;
  for (const s of saved) {
    if (s.recommendation.type === 'movie') movie += 1;
    else if (s.recommendation.type === 'series') series += 1;
    else if (s.recommendation.type === 'variety') variety += 1;
  }
  const total = movie + series + variety;
  if (total === 0) return [];
  const rows: DistributionRow[] = [
    {
      label: '영화',
      value: Math.round((movie / total) * 100),
      count: movie,
      color: colors.aquaText, // 라이트 흰 트랙 위 3:1 이상 (aqua 는 1.6)
    },
    {
      label: '시리즈',
      value: Math.round((series / total) * 100),
      count: series,
      color: colors.borderStrong,
    },
  ];
  if (variety > 0) {
    rows.push({
      label: '예능',
      value: Math.round((variety / total) * 100),
      count: variety,
      color: colors.textMuted,
    });
  }
  return rows;
}

/**
 * OTT(provider) 분포 — 상위 5개. 행을 누르면 저장 탭 OTT 필터로 가므로 그 결과 수와 같게 센다:
 * 작품마다 볼 수 있는 OTT 전부 (web 은 첫 provider 만). 아카이브 제외는 호출부의 activeSaved.
 * web palette = ["var(--accent)", "#9B8AE0", "#E08A6C", "#7BA08A", "#5B9BC4"]
 * → native 는 첫 색만 tokens.accent, 나머지는 web 하드코딩 hex 그대로.
 */
export function calcOTTDistribution(saved: SavedItem[]): DistributionRow[] {
  if (saved.length === 0) return [];
  const counts = new Map<string, number>();
  for (const s of saved) {
    for (const name of ottNames(s.recommendation)) {
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }
  if (counts.size === 0) return [];
  const max = Math.max(...counts.values());
  // Night Pool — 1위만 아쿠아, 나머지는 청록 중성 (보라·코랄 등 팔레트 밖 색 금지)
  const palette = [colors.aquaText];
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([label, count], i) => ({
      label,
      value: Math.round((count / max) * 100),
      count,
      color: palette[i] ?? colors.borderStrong,
    }));
}

export interface MonthlyBucket {
  month: string;
  count: number;
  isCurrent: boolean;
}

export interface MonthlyWatchResult {
  buckets: MonthlyBucket[];
  total: number;
}

/** 월별 시청 — 최근 12개월, 시청 리포트 reportedAt 기반. */
export function calcMonthlyWatch(reports: WatchReport[]): MonthlyWatchResult {
  const now = new Date();
  const buckets: MonthlyBucket[] = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    buckets.push({
      month: String(d.getMonth() + 1),
      count: 0,
      isCurrent: i === 0,
    });
  }
  for (const r of reports) {
    const reported = new Date(r.reportedAt);
    const monthsAgo =
      (now.getFullYear() - reported.getFullYear()) * 12 +
      (now.getMonth() - reported.getMonth());
    if (monthsAgo >= 0 && monthsAgo <= 11) {
      const idx = 11 - monthsAgo;
      buckets[idx].count += 1;
    }
  }
  return {
    buckets,
    total: buckets.reduce((s, b) => s + b.count, 0),
  };
}
