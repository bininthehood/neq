import { describe, it, expect } from 'vitest';
import { computeCardFrame, CARD_GAP, PEEK_ABOVE_TAB } from '../card-frame';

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
});
