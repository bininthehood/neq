import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Text';
import { colors, fontsV2, radius, spacing } from '../lib/tokens';
import { IconFilter, IconSearch } from './Icons';
import { Wordmark } from './Wordmark';

/**
 * DiscoverHeader — Discover 탭 상단 헤더.
 *
 * web `apps/web/src/components/discover/DiscoverHeader.tsx` 의 native 포팅.
 *
 * 책임:
 *   - 워드마크 표시 (좌)
 *   - 필터 토글(걸린 필터 개수 점) + 검색 버튼 (우) — 2026-12-01
 *
 * 2026-12-21 — 페르소나 전환 chip·드롭다운 제거 (취향 설정을 '3편 고르기'로 통일, 페르소나는 더 읽지 않음).
 */

interface DiscoverHeaderProps {
  onSearchOpen: () => void;
  /** 2026-12-01 — 필터 칩 줄 보이기/숨기기 (기본 숨김). 큐 중엔 숨김(showFilter=false). */
  showFilter?: boolean;
  filterOpen?: boolean;
  /** 걸린 필터 개수 — 0 보다 크면 아이콘에 점 + 개수 */
  filterCount?: number;
  onFilterToggle?: () => void;
}

const WORDMARK_HEIGHT = 20; // DESIGN.md L51 — 기본 사이즈 h-5(20px)

export default function DiscoverHeader({
  onSearchOpen,
  showFilter = false,
  filterOpen = false,
  filterCount = 0,
  onFilterToggle,
}: DiscoverHeaderProps) {
  return (
    <View style={styles.header}>
      <Wordmark height={WORDMARK_HEIGHT} />

      <View style={styles.trailing}>
        {/* 2026-12-01 — 필터 토글 (협의체: 검색 옆, 걸린 필터는 점 + 개수). */}
        {showFilter && (
          <Pressable
            style={[styles.iconBtn, filterOpen && styles.iconBtnOn]}
            onPress={onFilterToggle}
            accessibilityRole="button"
            accessibilityLabel="필터"
            accessibilityState={{ expanded: filterOpen }}
            accessibilityValue={filterCount > 0 ? { text: `${filterCount}개 적용` } : undefined}
            testID="filter-toggle"
            hitSlop={4}
          >
            <IconFilter size={20} color={filterOpen ? colors.aquaText : colors.textMuted} />
            {filterCount > 0 && (
              <View style={styles.badge} pointerEvents="none">
                <Text style={styles.badgeText}>{filterCount}</Text>
              </View>
            )}
          </Pressable>
        )}
        {/* 2026-11-27 — 프로필 → 검색으로 되돌림 (프로필은 탭바, 제임스 요청). */}
        <Pressable
          style={styles.iconBtn}
          onPress={onSearchOpen}
          accessibilityRole="button"
          accessibilityLabel="검색 열기"
          hitSlop={4}
        >
          <IconSearch size={20} color={colors.textMuted} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // 2026-05-19 native↔PWA 정합 (항목 1) — 헤더 세로 공간을 PWA 정본에 맞춤.
  // web DiscoverHeader 정본: `px-5 py-3` 이지만 부모 wrap 이 `maxHeight: 48` +
  // `overflow: hidden` 으로 헤더를 48px 로 강제 클리핑한다 (discover/page.tsx:608).
  // 즉 web 의 실효 헤더 높이 = 48px.
  // 기존 native 는 `paddingVertical: spacing.md(16)` → 콘텐츠(검색버튼 40) + 32 = 72px.
  //   → web 대비 +24px, Discover deck 세로 공간을 그만큼 잠식 → 포스터가 작게 보임.
  // paddingVertical 을 spacing.xs(4) 로 축소 → 40 + 8 = 48px, web 실효 높이와 정확 일치.
  // (chip 은 36px 라 헤더 콘텐츠 하한 미초과 — chip 노출 시에도 48px 유지.)
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xs,
  },
  trailing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginRight: -spacing.sm, // 아이콘 글리프 오른쪽 끝을 콘텐츠 여백에 맞춤
  },
  // 헤더 아이콘 버튼 40 (헤더 48 안). 열림 = 현재 탭과 같은 옅은 아쿠아 원 (DESIGN.md Iconography)
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnOn: {
    backgroundColor: colors.aquaDim,
  },
  // 걸린 필터 개수 — 라임 점(채움 위 글자 = textInverse). 숫자는 Recursive
  badge: {
    position: 'absolute',
    top: 4,
    right: 3,
    minWidth: 16,
    height: 16,
    paddingHorizontal: 4,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.lime,
  },
  badgeText: {
    fontFamily: fontsV2.dataMedium,
    fontSize: 10,
    lineHeight: 12,
    color: colors.textInverse,
  },
});

