import { describe, it, expect } from 'vitest';
import type { Recommendation, SavedItem } from '@neq/core';
import {
  buildRecentSavedThemes,
  buildGenreThemes,
  buildDirectorThemes,
  buildStartTheme,
  buildQueueExcludeKeys,
  excludeOrFallback,
  localDayIndex,
  rotateByDay,
  START_THEMES,
} from '../mix-themes';
import type { RelatedWork } from '@neq/core';

/** 로컬 d번째 날 정오 (기기 시간대 기준). */
const atDay = (d: number, hour = 12) => {
  const t = d * 86_400_000 + hour * 3_600_000;
  return t + new Date(t).getTimezoneOffset() * 60_000;
};

function rec(tmdbId: number, over: Partial<Recommendation> = {}): Recommendation {
  return {
    title: `t${tmdbId}`,
    titleEn: `t${tmdbId}`,
    type: 'movie',
    reason: '',
    tmdbId,
    posterUrl: null,
    rating: 0,
    date: '',
    overview: '',
    providers: [],
    watchLink: null,
    director: null,
    cast: [],
    runtime: null,
    seasons: null,
    country: [],
    backdrop: null,
    ...over,
  };
}

function item(tmdbId: number, savedAt: number, over: Partial<Recommendation> = {}): SavedItem {
  return { savedAt, recommendation: rec(tmdbId, over) };
}

describe('buildRecentSavedThemes', () => {
  it('savedAt desc 상위 N, 라벨 = "<제목> 큐"', () => {
    const themes = buildRecentSavedThemes(
      [item(1, 100, { title: '옛날' }), item(2, 300, { title: '최신' }), item(3, 200)],
      2,
    );
    expect(themes.map((t) => t.title)).toEqual(['최신 큐', 't3 큐']);
    expect(themes[0].seed.tmdbId).toBe(2);
    expect(themes[0].kind).toBe('recent_saved');
  });
  it('빈 입력 → 빈 배열', () => {
    expect(buildRecentSavedThemes([])).toEqual([]);
  });
});

describe('buildGenreThemes', () => {
  it('장르 빈도 desc + seed 는 해당 장르 최신 저장작', () => {
    // 28=액션, 53=스릴러 (TMDB_GENRE_NAMES_KO)
    const themes = buildGenreThemes([
      item(1, 100, { genres: [28] }),
      item(2, 200, { genres: [28, 53] }),
      item(3, 300, { genres: [28] }),
    ], undefined, atDay(0));
    expect(themes[0].title).toBe('액션 큐'); // 3편 > 1편
    expect(themes[0].seed.tmdbId).toBe(3); // 액션 최신 = savedAt 300
    expect(themes[1].title).toBe('스릴러 큐');
    expect(themes[1].seed.tmdbId).toBe(2);
    // 기반 작품명 비노출 (사용자 피드백) — 편수만.
    expect(themes[0].subtitle).toBe('저장작 3편');
  });

  it('seed 분산 — 같은 최신작 공유 장르는 다음 최신작으로, 대안 없으면 유지', () => {
    // 3(최신) 이 액션+가족 둘 다 최신. 가족은 2 로 분산, 코미디는 3 뿐이라 유지.
    // 28=액션, 10751=가족, 35=코미디
    const themes = buildGenreThemes([
      item(1, 100, { genres: [28] }),
      item(2, 200, { genres: [10751] }),
      item(3, 300, { genres: [28, 10751, 35] }),
      item(4, 250, { genres: [28] }),
    ], undefined, atDay(0));
    const seedOf = (title: string) => themes.find((t) => t.title === title)!.seed.tmdbId;
    expect(seedOf('액션 큐')).toBe(3); // 첫 테마 = 최신 그대로
    expect(seedOf('가족 큐')).toBe(2); // 3 은 사용됨 → 다음 최신
    expect(seedOf('코미디 큐')).toBe(3); // 대안 없음 → 유지
  });

  it('이미지 = seed backdrop 우선, 없으면 poster', () => {
    const withBackdrop = buildGenreThemes([
      item(1, 100, { genres: [28], backdrop: 'https://b/1.jpg', posterUrl: 'https://p/1.jpg' }),
    ]);
    expect(withBackdrop[0].imageUrl).toBe('https://b/1.jpg');
    const posterOnly = buildGenreThemes([
      item(2, 100, { genres: [28], posterUrl: 'https://p/2.jpg' }),
    ]);
    expect(posterOnly[0].imageUrl).toBe('https://p/2.jpg');
  });
  it('미매핑 장르 id / genres 미보유 저장작 skip', () => {
    const themes = buildGenreThemes([
      item(1, 100, { genres: [999999] }),
      item(2, 200), // genres 없음
    ]);
    expect(themes).toEqual([]);
  });
  it('max 캡', () => {
    const saved = [10018, 10402, 10749, 10751, 10752, 10764, 10767].map((g, i) =>
      item(i + 1, i, { genres: [g] }),
    );
    expect(buildGenreThemes(saved, 3)).toHaveLength(3);
  });
});

describe('장르 seed 날짜 회전', () => {
  const saved = [
    item(1, 100, { genres: [28] }),
    item(2, 200, { genres: [28] }),
    item(3, 300, { genres: [28] }),
  ];
  const seedAt = (now: number) => buildGenreThemes(saved, undefined, now)[0].seed.tmdbId;
  it('날마다 그 장르 저장작 중 다음 작품으로 돌아감 (최신순 3 → 2 → 1 → 3)', () => {
    expect([0, 1, 2, 3].map((d) => seedAt(atDay(d)))).toEqual([3, 2, 1, 3]);
  });
  it('하루 안에서는 같음 (새벽·밤)', () => {
    expect(seedAt(atDay(5, 0))).toBe(seedAt(atDay(5, 23)));
  });
});

describe('localDayIndex / rotateByDay', () => {
  it('자정에 1 증가', () => {
    expect(localDayIndex(atDay(7, 23)) + 1).toBe(localDayIndex(atDay(8, 0)));
  });
  it('회전 + 빈 배열', () => {
    expect(rotateByDay([1, 2, 3], 4)).toEqual([2, 3, 1]);
    expect(rotateByDay([], 4)).toEqual([]);
  });
});

const work = (id: number, mediaType: 'movie' | 'tv' = 'movie'): RelatedWork => ({
  id,
  title: `w${id}`,
  posterUrl: `https://p/${id}.jpg`,
  year: '2024',
  mediaType,
});

describe('buildStartTheme', () => {
  const week = START_THEMES[0];
  it('목록을 날짜로 돌려 표지·seed·큐 순서가 바뀜', () => {
    const items = [work(1), work(2, 'tv'), work(3)];
    const d0 = buildStartTheme(week, items, atDay(0))!;
    const d1 = buildStartTheme(week, items, atDay(1))!;
    expect(d0.kind).toBe('start');
    expect(d0.title).toBe('이번 주 인기 큐');
    expect(d0.items!.map((w) => w.id)).toEqual([1, 2, 3]);
    expect(d1.items!.map((w) => w.id)).toEqual([2, 3, 1]);
    expect(d1.seed.tmdbId).toBe(2);
    expect(d1.seed.type).toBe('series');
    expect(d1.imageUrl).toBe('https://p/2.jpg');
  });
  it('두 페이지 겹친 같은 작품은 한 번만 (movie/tv 는 별개)', () => {
    const t = buildStartTheme(week, [work(1), work(1), work(1, 'tv'), work(2)], atDay(0))!;
    expect(t.items!.map((w) => `${w.mediaType}:${w.id}`)).toEqual(['movie:1', 'tv:1', 'movie:2']);
  });
  it('mediaType 없는 옛 응답·비배열 → null (테마 숨김)', () => {
    expect(buildStartTheme(week, [{ id: 1, title: 'x', posterUrl: null, year: '' }])).toBeNull();
    expect(buildStartTheme(week, { error: 'x' })).toBeNull();
    expect(buildStartTheme(week, [])).toBeNull();
  });
});

describe('큐 제외', () => {
  it('저장작 + 본 카드(movie/tv 양쪽) + seed', () => {
    const ex = buildQueueExcludeKeys(
      [item(1, 100), item(2, 100, { type: 'series' })],
      [7],
      { ...item(9, 0).recommendation },
    );
    expect([...ex].sort()).toEqual(['movie:1', 'movie:7', 'movie:9', 'tv:2', 'tv:7']);
  });
  it('seed 없으면 seed 제외 안 함', () => {
    expect(buildQueueExcludeKeys([], [], undefined).size).toBe(0);
  });
  it('본 카드 빠짐, 전부 빠지면 원래 목록', () => {
    const items = [work(1), work(2), work(3, 'tv')];
    expect(excludeOrFallback(items, new Set(['movie:1', 'tv:2'])).map((w) => w.id)).toEqual([2, 3]);
    expect(excludeOrFallback(items, new Set(['movie:1', 'movie:2', 'tv:3']))).toEqual(items);
  });
});

describe('buildDirectorThemes', () => {
  it('감독별 그룹 작품수 desc + seed 최신작, director 없는 항목 skip', () => {
    const themes = buildDirectorThemes([
      item(1, 100, { director: '봉준호' }),
      item(2, 300, { director: '봉준호' }),
      item(3, 200, { director: '박찬욱' }),
      item(4, 400), // director null
    ]);
    expect(themes.map((t) => t.title)).toEqual(['봉준호 큐', '박찬욱 큐']);
    expect(themes[0].seed.tmdbId).toBe(2); // 봉준호 최신 = 300
    // 기반 작품명 비노출 (사용자 피드백) — 편수만.
    expect(themes[0].subtitle).toBe('저장작 2편');
  });

  it('한글 이름 없는 감독은 이름 없는 제목 (2026-12-21)', () => {
    const themes = buildDirectorThemes([item(1, 100, { director: 'Osamu Dezaki' }), item(2, 200, { director: '出崎統' })]);
    expect(themes.map((t) => t.title)).toEqual(['이 감독 큐', '이 감독 큐']);
  });

  it('같은 감독 id 면 영문·한글 표기가 섞여도 한 테마, 제목은 한글', () => {
    const m = { name: 'x', tmdbId: 525, profileUrl: null };
    const themes = buildDirectorThemes([
      item(1, 100, { director: 'Christopher Nolan', directorMember: { ...m, name: 'Christopher Nolan' } }),
      item(2, 200, { director: '크리스토퍼 놀란', directorMember: { ...m, name: '크리스토퍼 놀란' } }),
    ]);
    expect(themes.map((t) => [t.title, t.subtitle])).toEqual([['크리스토퍼 놀란 큐', '저장작 2편']]);
  });

  it('프로필 사진 — 최신작에 없어도 다른 저장작에서 확보, 전무하면 null', () => {
    const themes = buildDirectorThemes([
      // 옛 저장작만 profileUrl 보유 — 최신작(300) 은 미보유.
      item(1, 100, {
        director: '봉준호',
        directorMember: { name: '봉준호', tmdbId: 9, profileUrl: 'https://pf/bong.jpg' },
      }),
      item(2, 300, { director: '봉준호' }),
      item(3, 200, { director: '박찬욱' }),
    ]);
    expect(themes[0].imageUrl).toBe('https://pf/bong.jpg');
    expect(themes[1].imageUrl).toBeNull();
  });
});
