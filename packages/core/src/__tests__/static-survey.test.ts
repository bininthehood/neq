import { describe, it, expect } from 'vitest';
import {
  getStaticSurveyStep,
  buildFallbackSummary,
  koreanParticle,
} from '../static-survey';
import type { PersonaContext } from '../types';

const ALL_CONTEXTS: PersonaContext[] = [
  { contentType: 'movie', companion: 'alone' },
  { contentType: 'movie', companion: 'together' },
  { contentType: 'series', companion: 'alone' },
  { contentType: 'series', companion: 'together' },
  { contentType: 'variety', companion: 'alone' },
  { contentType: 'variety', companion: 'together' },
];

describe('getStaticSurveyStep', () => {
  it.each(ALL_CONTEXTS)(
    '$contentType-$companion 컨텍스트의 step 1·2·3 모두 정의됨',
    (context) => {
      for (const step of [1, 2, 3] as const) {
        const out = getStaticSurveyStep(context, step);
        expect(out).toBeDefined();
        expect(out?.question).toBeTruthy();
        expect(out?.question.length).toBeLessThanOrEqual(30);
        expect(out?.options).toHaveLength(4);
        expect(out?.axisHint).toBeTruthy();
        // step 2 만 shouldContinue=true (3-step path 강제), 그 외 false.
        expect(out?.shouldContinue).toBe(step === 2);
      }
    },
  );

  it.each(ALL_CONTEXTS)(
    '$contentType-$companion 의 4 옵션은 a·b·c·d id',
    (context) => {
      for (const step of [1, 2, 3] as const) {
        const out = getStaticSurveyStep(context, step);
        expect(out?.options.map((o) => o.id)).toEqual(['a', 'b', 'c', 'd']);
      }
    },
  );

  it('각 옵션의 label 은 비어있지 않음', () => {
    for (const context of ALL_CONTEXTS) {
      for (const step of [1, 2, 3] as const) {
        const out = getStaticSurveyStep(context, step);
        for (const opt of out?.options ?? []) {
          expect(opt.label.trim().length).toBeGreaterThan(0);
        }
      }
    }
  });

  it('알 수 없는 contentType 은 undefined', () => {
    const out = getStaticSurveyStep(
      // @ts-expect-error invalid contentType
      { contentType: 'unknown', companion: 'alone' },
      1,
    );
    expect(out).toBeUndefined();
  });
});

describe('buildFallbackSummary', () => {
  it('빈 답 + 빈 favorites 도 기본 문장 생성', () => {
    const out = buildFallbackSummary({
      context: { contentType: 'movie', companion: 'alone' },
      prevAnswers: [],
      favorites: [],
    });
    expect(out.tasteSummary).toContain('혼자 볼 영화');
    expect(out.axes).toEqual([]);
  });

  it('답·favorites 가 있으면 자연어 조합', () => {
    const out = buildFallbackSummary({
      context: { contentType: 'series', companion: 'together' },
      prevAnswers: [
        { question: '같이 보는 사람의 취향은 어때요?', selectedOption: '비슷해요' },
      ],
      favorites: [
        { title: '오징어 게임', tmdbId: 93405 },
        { title: '킹덤', tmdbId: 75681 },
      ],
    });
    expect(out.tasteSummary).toContain('같이 볼 시리즈');
    expect(out.tasteSummary).toContain('"비슷해요"');
    expect(out.tasteSummary).toContain('《오징어 게임》');
    expect(out.tasteSummary).toContain('《킹덤》');
    expect(out.tasteSummary).toContain('동반자 취향은 "비슷해요"');
    expect(out.axes).toEqual([{ name: '동반자 취향', value: '비슷해요' }]);
  });

  it('favorites 4개 이상이면 처음 3개만 인용', () => {
    const out = buildFallbackSummary({
      context: { contentType: 'movie', companion: 'alone' },
      prevAnswers: [],
      favorites: [
        { title: 'A' },
        { title: 'B' },
        { title: 'C' },
        { title: 'D' },
        { title: 'E' },
      ],
    });
    expect(out.tasteSummary).toContain('《A》');
    expect(out.tasteSummary).toContain('《B》');
    expect(out.tasteSummary).toContain('《C》');
    expect(out.tasteSummary).not.toContain('《D》');
    expect(out.tasteSummary).not.toContain('《E》');
  });

  it('tasteSummary 가 공백 아님', () => {
    for (const context of ALL_CONTEXTS) {
      const out = buildFallbackSummary({
        context,
        prevAnswers: [],
        favorites: [],
      });
      expect(out.tasteSummary.trim().length).toBeGreaterThan(0);
    }
  });
});

describe('koreanParticle', () => {
  it.each([
    ['좋아요', '은/는', '는'],
    ['영화', '을/를', '를'],
    ['예능', '을/를', '을'],
    ['시리즈', '을/를', '를'],
    ['결말', '은/는', '은'],
    ['페이스', '이/가', '가'],
    ['분위기 ', '은/는', '는'],
    ['OST', '은/는', '은(는)'],
    ['3', '이/가', '이(가)'],
  ] as const)('%s + %s → %s', (word, pair, expected) => {
    expect(koreanParticle(word, pair)).toBe(expected);
  });
});

describe('buildFallbackSummary 조사', () => {
  it.each([
    ['movie', '어떤 페이스가 좋아요?', '혼자 볼 영화를', '페이스는'],
    ['variety', '어떤 결말을 더 좋아해요?', '혼자 볼 예능을', '결말은'],
    ['series', '어떤 분위기가 어울려요?', '혼자 볼 시리즈를', '분위기는'],
    // 정적 풀에 없는 질문(옛 LLM 설문)은 질문 문장 그대로
    ['series', '선호하는 결말', '혼자 볼 시리즈를', '선호하는 결말은'],
  ] as const)('%s: %s', (contentType, question, contextPart, axisPart) => {
    const out = buildFallbackSummary({
      context: { contentType, companion: 'alone' },
      prevAnswers: [{ question, selectedOption: '빠르게' }],
      favorites: [],
    });
    expect(out.tasteSummary).toContain(contextPart);
    expect(out.tasteSummary).toContain(`${axisPart} "빠르게"`);
    expect(out.tasteSummary).not.toMatch(/요은|예능를/);
  });
});

describe('정적 풀 축 이름', () => {
  it('모든 질문이 짧은 축 이름으로 바뀜 (괄호·물음표 없음)', () => {
    for (const context of ALL_CONTEXTS) {
      for (const step of [1, 2, 3] as const) {
        const q = getStaticSurveyStep(context, step);
        if (!q) continue;
        const [axis] = buildFallbackSummary({
          context,
          prevAnswers: [{ question: q.question, selectedOption: 'x' }],
          favorites: [],
        }).axes;
        expect(axis.name).not.toMatch(/[?()]/);
        expect(axis.name.length).toBeLessThan(q.question.length);
      }
    }
  });
});
