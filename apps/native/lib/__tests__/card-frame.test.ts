import { describe, it, expect } from 'vitest';
import { computeCardFrame, collapsedStretch, posterCropRatio, blurPosterUrl, hintPlacement, CARD_GAP, CARD_TOP_COLLAPSED, PEEK_ABOVE_TAB } from '../card-frame';

const TAB = 88; // 홈 인디케이터 기기 TAB_BAR_SPACE (34 − 10 + 64)

describe('computeCardFrame (B\')', () => {
  // 피드 높이 = 화면 − 위 안전 영역 − 헤더 48
  it.each([
    ['15 Plus', 430, 932 - 59 - 48],
    ['17 Pro', 402, 874 - 62 - 48],
    ['SE', 375, 667 - 20 - 48],
  ])('%s: 다음 카드가 탭바 위로 20pt 엿보이고 2:3 유지', (_n: string, w: number, h: number) => {
    const f = computeCardFrame(w, h, TAB);
    const nextTop = f.top + f.height + CARD_GAP;
    expect(Math.abs(h - TAB - nextTop - PEEK_ABOVE_TAB)).toBeLessThanOrEqual(1);
    expect(Math.abs(f.height / f.width - 1.5)).toBeLessThan(0.01);
    expect(f.width).toBeLessThanOrEqual(w - 12);
    expect(f.top).toBeGreaterThanOrEqual(8);
    expect(Math.abs(f.left * 2 + f.width - w)).toBeLessThanOrEqual(1);
  });

  it('피드 높이가 거의 없으면 음수 크기 대신 0', () => {
    for (const h of [0, 50, 120]) {
      const f = computeCardFrame(390, h, TAB);
      expect(f.height).toBeGreaterThanOrEqual(0);
      expect(f.width).toBeGreaterThanOrEqual(0);
      expect(f.top).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('collapsedStretch', () => {
  it.each([
    ['15 Plus', 430, 932 - 59 - 48, 69, 0.099],
    ['17 Pro', 402, 874 - 62 - 48, 50, 0.079],
  ])('%s: 필터 줄 닫힘 → 위 끝만 헤더 아래 7pt (늘림 %ipt, 포스터 좌우 잘림 ≈%f)', (_n: string, w: number, h: number, stretch: number, crop: number) => {
    const f = computeCardFrame(w, h, TAB);
    const s = collapsedStretch(f);
    expect(s).toBe(stretch);
    expect(f.top - s).toBe(CARD_TOP_COLLAPSED);
    expect(posterCropRatio(f.width, f.height + s)).toBeCloseTo(crop, 3);
  });
  it('위 여백이 7pt 이하면 늘리지 않는다 (SE 포함)', () => {
    expect(collapsedStretch({ left: 0, top: 7, width: 10, height: 15 })).toBe(0);
    expect(collapsedStretch({ left: 0, top: 3, width: 10, height: 15 })).toBe(0);
    expect(collapsedStretch(computeCardFrame(375, 667 - 20 - 48, TAB))).toBe(1);
  });
});

describe('posterCropRatio', () => {
  it('2:3 이하 높이면 잘림 0, 세로로 길면 좌우 잘림', () => {
    expect(posterCropRatio(400, 600)).toBe(0);
    expect(posterCropRatio(400, 500)).toBe(0);
    expect(posterCropRatio(400, 700)).toBeCloseTo(1 / 7, 6);
  });
});

describe('blurPosterUrl', () => {
  it('TMDB 크기 경로를 w92 로', () => {
    expect(blurPosterUrl('https://image.tmdb.org/t/p/w500/a.jpg')).toBe('https://image.tmdb.org/t/p/w92/a.jpg');
    expect(blurPosterUrl('https://image.tmdb.org/t/p/original/a.jpg')).toBe('https://image.tmdb.org/t/p/w92/a.jpg');
  });
  it('TMDB 가 아니면 그대로', () => {
    expect(blurPosterUrl('https://example.com/w300/a.jpg')).toBe('https://example.com/w300/a.jpg');
  });
});

describe('hintPlacement', () => {
  it('자리가 넉넉하거나 제목 위치를 모르면 피드 영역 44%', () => {
    expect(hintPlacement(800, 500)).toEqual({ top: 352 });
    expect(hintPlacement(800, null)).toEqual({ top: 352 });
  });
  it('제목 블록과 닿으면 힌트 아래 끝을 제목 12 위로', () => {
    expect(hintPlacement(600, 240)).toEqual({ bottom: 600 - 228 });
  });
  it('제목 블록이 카드를 다 덮어도 힌트는 화면 안', () => {
    expect(hintPlacement(600, -300)).toEqual({ bottom: 600 - 68 });
  });
});
