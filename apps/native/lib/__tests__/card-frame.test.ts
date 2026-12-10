import { describe, it, expect } from 'vitest';
import { computeCardFrame, collapsedLift, blurPosterUrl, CARD_GAP, PEEK_ABOVE_TAB } from '../card-frame';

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

describe('collapsedLift', () => {
  it.each([
    ['15 Plus', 430, 932 - 59 - 48, 96],
    ['17 Pro', 402, 874 - 62 - 48, 77],
  ])('%s: 필터 줄 닫힘 → 카드 위 7pt, 엿보기 약 %#', (_n: string, w: number, h: number, peek: number) => {
    const f = computeCardFrame(w, h, TAB);
    const lift = collapsedLift(f);
    expect(f.top - lift).toBe(CARD_GAP);
    const nextTop = f.top - lift + f.height + CARD_GAP;
    expect(Math.abs(h - TAB - nextTop - peek)).toBeLessThanOrEqual(1);
  });
  it('위 여백이 틈보다 작으면 올리지 않는다', () => {
    expect(collapsedLift({ left: 0, top: 3, width: 10, height: 15 })).toBe(0);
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
