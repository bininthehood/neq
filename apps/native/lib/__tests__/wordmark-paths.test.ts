import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { WORDMARK_COMMA, WORDMARK_COMMA_TRANSFORM, WORDMARK_LETTERS, WORDMARK_VIEWBOX } from '../../components/wordmarkPaths';

// wordmarkPaths.ts 는 scripts/gen-wordmark.mjs 생성물 — 원본 SVG 를 고치고 생성기를 안 돌리면 여기서 걸린다.
describe('wordmarkPaths ↔ neq-wordmark-final.svg', () => {
  it('원본 SVG 와 경로·상자가 같다', () => {
    const svg = readFileSync(path.resolve(__dirname, '../../assets/neq-wordmark-final.svg'), 'utf8');
    expect(svg).toContain(`viewBox="${WORDMARK_VIEWBOX}"`);
    expect(svg).toContain(`d="${WORDMARK_LETTERS}"`);
    expect(svg).toContain(`transform="${WORDMARK_COMMA_TRANSFORM}" d="${WORDMARK_COMMA}"`);
  });
});
