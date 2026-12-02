import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  View,
  Pressable,
  StyleSheet,
  ScrollView,
  Modal,
  Alert,
  useWindowDimensions,
  type PressableProps,
} from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { Text } from './Text';
import {
  TYPE_LABELS,
  ORIGIN_LABELS,
  YEAR_LABELS,
  RATING_LABELS,
  OTT_OPTIONS,
  type FilterType,
  type FilterOrigin,
  type FilterYear,
  type FilterRating,
} from '@neq/core';
import { colors, fontsV2, radius, spacing, useThemeColors } from '../lib/tokens';
import { IconCheck, IconChevronDown } from './Icons';
import { GlassGroup, GlassSurface, glassIcon, glassText, useGlassEnabled } from './GlassSurface';
import { JellyPressable } from './JellyPressable';
import { useReducedMotion } from '../hooks/useReducedMotion';

type DropdownKey = 'type' | 'origin' | 'year' | 'rating' | 'ott' | null;

interface Props {
  filterType: FilterType;
  filterOrigin: FilterOrigin;
  filterYear: FilterYear;
  filterRating: FilterRating;
  filterOTTs: Set<string>;
  availableOTTs: string[];
  disabled?: boolean;
  onFilterChange: (t: FilterType, o: FilterOrigin) => void;
  onYearChange: (y: FilterYear) => void;
  onRatingChange: (r: FilterRating) => void;
  onOTTChange: (otts: Set<string>) => void;
  /**
   * 2026-06-18 ("내 OTT 만 보기" 토글 — 1.0.3 train).
   * subscribedOtt (account_prefs) 가 비어있지 않을 때만 의미 있는 토글.
   * - myOTTToggle: 현재 토글 상태 (true = ON = subscribedOtt 셋이 filterOTTs 에 적용됨)
   * - myOTTAvailable: 구독 OTT 보유 여부. false 면 chip disabled + tap 시 CTA 노출
   * - onMyOTTToggle: 토글 상태 변경 핸들러
   * - onMyOTTSetupNavigate: disabled 상태에서 tap → 구독 OTT 설정 화면(Profile) 진입
   */
  myOTTToggle: boolean;
  myOTTAvailable: boolean;
  onMyOTTToggle: (next: boolean) => void;
  onMyOTTSetupNavigate: () => void;
  /**
   * 4차 (2026-07-10) — dropdown 이 열리는 순간 호출. 호스트(Discover)가 카드
   * 케밥 인메뉴를 닫아 두 드롭다운 동시 오픈을 방지한다. 역방향(dropdown 열림 중
   * 케밥 탭)은 본 컴포넌트의 Modal backdrop 이 이미 차단.
   */
  onDropdownOpen?: () => void;
  /** 2026-12-01 — 걸린 필터가 있을 때 줄 끝 '초기화'. 호스트가 전 필터를 기본값으로 되돌린다. */
  onReset: () => void;
}

const TYPE_OPTIONS: FilterType[] = ['all', 'movie', 'series', 'variety'];
const ORIGIN_OPTIONS: FilterOrigin[] = ['all', 'kr', 'foreign'];
const YEAR_OPTIONS: FilterYear[] = ['all', 'recent', '2010s', 'classic'];
const RATING_OPTIONS: FilterRating[] = ['all', '7', '8', '9'];

export default function FilterChips({
  filterType,
  filterOrigin,
  filterYear,
  filterRating,
  filterOTTs,
  availableOTTs,
  disabled,
  onFilterChange,
  onYearChange,
  onRatingChange,
  onOTTChange,
  myOTTToggle,
  myOTTAvailable,
  onMyOTTToggle,
  onMyOTTSetupNavigate,
  onDropdownOpen,
  onReset,
}: Props) {
  const t = useThemeColors();
  const [openDropdown, setOpenDropdown] = useState<DropdownKey>(null);
  // 닫힘 애니메이션 동안 메뉴 내용을 붙잡아 두는 키 — 애니메이션이 끝나면 null (Modal 내림).
  const [shownDropdown, setShownDropdown] = useState<DropdownKey>(null);
  // 메뉴를 누른 칩 아래에 붙이기 위한 칩 왼쪽 x (window 좌표)
  const [anchorX, setAnchorX] = useState(0);
  const { width: windowWidth } = useWindowDimensions();
  // 2026-05-20 — chip row 의 viewport 절대 좌표 측정. 메뉴 위치 결정용.
  const wrapRef = useRef<ComponentRef<typeof View>>(null);
  const [chipRowRect, setChipRowRect] = useState<{ y: number; h: number } | null>(
    null,
  );

  const ottLabel =
    filterOTTs.size === 0
      ? 'OTT'
      : filterOTTs.size === 1
        ? [...filterOTTs][0]
        : `OTT ${filterOTTs.size}개`;

  function toggle(key: DropdownKey, x: number) {
    setAnchorX(x);
    setOpenDropdown((prev) => {
      const next = prev === key ? null : key;
      // 열 때만 측정 — closed → open 전이.
      if (next !== null && wrapRef.current) {
        wrapRef.current.measureInWindow((_x, y, _w, h) => {
          setChipRowRect({ y, h });
        });
      }
      // 4차 — 열림 전이 시 호스트에 통지 (케밥 인메뉴 동시 오픈 방지).
      if (next !== null) onDropdownOpen?.();
      return next;
    });
  }
  useEffect(() => {
    if (openDropdown !== null) setShownDropdown(openDropdown);
  }, [openDropdown]);
  const close = () => setOpenDropdown(null);

  // 필터 칩 (2026-12-01 제임스 결정 A) — 옅은 유리 칩, 걸리면 아쿠아 틴트 + 굵게.
  // 안 걸림 = 필터 이름, 걸림 = 값 이름. VoiceOver 는 "유형 필터, 전체" (label + value).
  // ⚠ 컴포넌트가 아니라 함수로 부른다 — 렌더마다 새 컴포넌트 타입이면 유리가 다시 마운트돼 깜빡인다.
  function filterChip(
    kind: '유형' | '국가' | '년도' | '별점' | 'OTT',
    dropdown: Exclude<DropdownKey, null>,
    label: string,
    active: boolean,
  ) {
    const isOpen = openDropdown === dropdown;
    return (
      <GlassChip
        key={dropdown}
        active={active}
        tint={t.glassTintActive}
        onPress={(e) => toggle(dropdown, e.nativeEvent.pageX - e.nativeEvent.locationX)}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={`${kind} 필터`}
        accessibilityValue={{ text: active ? label : '전체' }}
        accessibilityState={{ expanded: isOpen, selected: active, disabled }}
      >
        <Text style={[styles.chipText, active && styles.chipTextActive, disabled && styles.dim]} numberOfLines={1}>
          {label}
        </Text>
        <View style={[glassIcon, disabled && styles.dim]}>
          <IconChevronDown size={11} color={active ? t.aquaText : t.textPrimary} />
        </View>
      </GlassChip>
    );
  }

  function option(
    key: string,
    active: boolean,
    label: string,
    onPress: () => void,
    /** 2026-06-10 (Phase C #6) — OTT 옵션이 결과 모집단에 없을 때 dim/비활성. */
    optDisabled = false,
  ) {
    return (
      <Pressable
        key={key}
        onPress={onPress}
        disabled={optDisabled}
        accessibilityRole="button"
        accessibilityLabel={`${label} 선택`}
        accessibilityState={{ selected: active, disabled: optDisabled }}
        style={({ pressed }) => [
          styles.option,
          pressed && styles.optionPressed,
          optDisabled && styles.dim,
        ]}
      >
        <Text
          style={[
            styles.optionText,
            active && styles.optionTextActive,
            optDisabled && styles.optionTextDisabled,
          ]}
          numberOfLines={1}
        >
          {label}
        </Text>
        {active ? <View style={glassIcon}><IconCheck size={16} color={colors.aquaText} /></View> : null}
      </Pressable>
    );
  }

  const myOTTOn = myOTTToggle && myOTTAvailable;
  const anyActive =
    myOTTOn ||
    filterType !== 'all' ||
    filterOrigin !== 'all' ||
    filterYear !== 'all' ||
    filterRating !== 'all' ||
    filterOTTs.size > 0;

  return (
    <View ref={wrapRef} style={styles.wrap}>
      <View style={styles.rowWrap}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
        >
          {/* 칩 줄 = 유리 묶음 1개 (D9) */}
          <GlassGroup style={styles.row} spacing={CHIP_GAP}>
            {/* 2026-06-18 ("내 OTT 만 보기" 토글 — 1.0.3 train) — 줄의 맨 왼쪽.
                토글이라 펼침 표시(▾) 대신 체크 — ON 이면 ✓ + 아쿠아 채움. 구독 OTT 0건이면 흐리게 + 탭 시 안내. */}
            <GlassChip
              active={myOTTOn}
              tint={t.glassTintActive}
              onPress={() => {
                if (disabled) return;
                if (!myOTTAvailable) {
                  // subscribedOtt 0건 — Alert + Profile 네비게이션 (사용자 결정 #3).
                  Alert.alert(
                    '내 OTT 설정',
                    '먼저 구독 중인 OTT 를 알려주세요.\n프로필에서 설정할 수 있어요.',
                    [
                      { text: '취소', style: 'cancel' },
                      { text: '설정하기', onPress: onMyOTTSetupNavigate },
                    ],
                  );
                  return;
                }
                onMyOTTToggle(!myOTTToggle);
              }}
              disabled={disabled}
              accessibilityRole="switch"
              accessibilityLabel="내 OTT 만 보기"
              accessibilityState={{
                checked: myOTTToggle,
                disabled: disabled || !myOTTAvailable,
              }}
            >
              {myOTTOn ? <View style={glassIcon}><IconCheck size={12} color={t.aquaText} /></View> : null}
              <Text
                style={[
                  styles.chipText,
                  myOTTOn && styles.chipTextActive,
                  (disabled || !myOTTAvailable) && styles.dim,
                ]}
              >
                내 OTT
              </Text>
            </GlassChip>
            {filterChip('유형', 'type', TYPE_LABELS[filterType], filterType !== 'all')}
            {filterChip('국가', 'origin', ORIGIN_LABELS[filterOrigin], filterOrigin !== 'all')}
            {filterChip('년도', 'year', YEAR_LABELS[filterYear], filterYear !== 'all')}
            {filterChip('별점', 'rating', RATING_LABELS[filterRating], filterRating !== 'all')}
            {/* 2026-06-10 (Phase C #6) — OTT 항상 고정 노출, 메뉴 안 옵션이 availableOTTs 기준 disabled. */}
            {filterChip('OTT', 'ott', ottLabel, filterOTTs.size > 0)}
          </GlassGroup>
        </ScrollView>
        {/* 줄 끝 '초기화' — 걸린 필터가 있을 때만, 가로 스크롤 밖에 고정 */}
        {anyActive ? (
          <View style={styles.resetWrap}>
            <GlassChip
              tint={t.glassTintActive}
              onPress={onReset}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityLabel="필터 초기화"
            >
              <Text style={[styles.chipText, styles.resetText, disabled && styles.dim]}>초기화</Text>
            </GlassChip>
          </View>
        ) : null}
      </View>

      {/* 2026-05-20 — 메뉴 바깥 탭 시 닫기. Modal(transparent) 안 backdrop + 메뉴.
          2026-12-01 (결정 A) — 누른 칩 아래 리퀴드 글래스 팝오버(iOS 메뉴 모양, 현재 값에 ✓).
          새 네이티브 의존성(UIMenu 계열)은 빌드 위험이라 쓰지 않음. */}
      <Modal
        visible={shownDropdown !== null}
        transparent
        animationType="none"
        statusBarTranslucent
        onRequestClose={close}
      >
        {/* 닫기 영역과 메뉴는 형제 — 감싸면 접근성 요소인 닫기 영역이 메뉴 옵션을 흡수해
            VoiceOver·Appium 에서 옵션이 안 보였음 (2026-12-01 확인). */}
        <View style={StyleSheet.absoluteFill}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={close}
            accessibilityLabel="필터 닫기"
          />
          <MenuPopover
            open={openDropdown !== null}
            onHidden={() => setShownDropdown(null)}
            top={chipRowRect ? chipRowRect.y + chipRowRect.h + 2 : 100}
            left={Math.max(
              spacing.sm + 4,
              Math.min(anchorX, windowWidth - MENU_WIDTH - (spacing.sm + 4)),
            )}
          >
            {shownDropdown === 'type' &&
              TYPE_OPTIONS.map((v) =>
                option(v, filterType === v, v === 'all' ? '전체' : TYPE_LABELS[v], () => {
                  onFilterChange(v, filterOrigin);
                  close();
                }),
              )}
            {shownDropdown === 'origin' &&
              ORIGIN_OPTIONS.map((v) =>
                option(v, filterOrigin === v, v === 'all' ? '전체' : ORIGIN_LABELS[v], () => {
                  onFilterChange(filterType, v);
                  close();
                }),
              )}
            {shownDropdown === 'year' &&
              YEAR_OPTIONS.map((v) =>
                option(v, filterYear === v, v === 'all' ? '전체' : YEAR_LABELS[v], () => {
                  onYearChange(v);
                  close();
                }),
              )}
            {shownDropdown === 'rating' &&
              RATING_OPTIONS.map((v) =>
                option(v, filterRating === v, v === 'all' ? '전체' : RATING_LABELS[v], () => {
                  onRatingChange(v);
                  close();
                }),
              )}
            {shownDropdown === 'ott' && (
              <>
                {option('all', filterOTTs.size === 0, '모든 OTT', () => {
                  onOTTChange(new Set());
                  close();
                })}
                {/* 2026-06-10 (Phase C #6) — OTT_OPTIONS 7종 전부, availableOTTs 에 없는 OTT 는 disabled.
                    다중 선택이라 탭해도 메뉴 유지. */}
                {OTT_OPTIONS.map((ott) => {
                  const selected = filterOTTs.has(ott);
                  return option(
                    ott,
                    selected,
                    ott,
                    () => {
                      const next = new Set(filterOTTs);
                      if (selected) next.delete(ott);
                      else next.add(ott);
                      onOTTChange(next);
                    },
                    !availableOTTs.includes(ott),
                  );
                })}
              </>
            )}
          </MenuPopover>
        </View>
      </Modal>
    </View>
  );
}

// Re-export for callers that build available OTT list.
export { OTT_OPTIONS };

/** 유리 칩 한 개 — 높이 32(터치 44), 반경 = 칩 규칙 14, 테두리 없음(유리 하이라이트가 가장자리). */
function GlassChip({
  active = false,
  tint,
  children,
  ...rest
}: Omit<PressableProps, 'style' | 'children'> & { active?: boolean; tint: string; children: ReactNode }) {
  return (
    <JellyPressable hitSlop={6} {...rest} style={styles.chip}>
      <GlassSurface radius={radius.chip} tint={active ? tint : undefined} />
      {children}
    </JellyPressable>
  );
}

/**
 * 리퀴드 글래스 팝오버 — 열 때 160ms 스케일(0.9→1)·내용 페이드, 닫을 때 120ms 역방향 후 onHidden.
 * 유리 자체에는 opacity 를 걸지 않는다(유리가 안 그려짐 — GlassSurface 주석). 대체 표현(불투명)일 땐 통째로 페이드.
 * reduced motion = 즉시.
 */
function MenuPopover({
  open,
  top,
  left,
  onHidden,
  children,
}: {
  open: boolean;
  top: number;
  left: number;
  onHidden: () => void;
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  const glass = useGlassEnabled();
  const p = useSharedValue(0);
  useEffect(() => {
    if (open) {
      p.value = withTiming(1, { duration: reduced ? 0 : 160, easing: Easing.out(Easing.cubic) });
    } else {
      p.value = withTiming(0, { duration: reduced ? 0 : 120, easing: Easing.in(Easing.quad) }, (done) => {
        if (done) runOnJS(onHidden)();
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, reduced]);
  const shell = useAnimatedStyle(() => ({
    opacity: glass ? 1 : p.value,
    transform: [{ scale: 0.9 + 0.1 * p.value }],
  }));
  const content = useAnimatedStyle(() => ({ opacity: p.value }));

  return (
    <Animated.View style={[styles.panel, { top, left }, shell]}>
      <GlassSurface radius={MENU_RADIUS} />
      <Animated.View style={content}>{children}</Animated.View>
    </Animated.View>
  );
}

const CHIP_GAP = spacing.sm - 2;
const MENU_WIDTH = 200;
const MENU_RADIUS = radius.card;

const styles = StyleSheet.create({
  wrap: {
    flexShrink: 0,
    position: 'relative',
    zIndex: 10,
  },
  rowWrap: { flexDirection: 'row', alignItems: 'center' },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: spacing.sm + 4, paddingVertical: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: CHIP_GAP },
  resetWrap: { paddingRight: spacing.sm + 4 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    height: 32,
    paddingHorizontal: spacing.sm + 3,
    borderRadius: radius.chip,
  },
  // 비활성은 글자·아이콘만 흐리게 — 유리 조상에 opacity 금지
  dim: { opacity: 0.5 },
  chipText: {
    ...glassText,
    fontFamily: fontsV2.bodySemi,
    fontSize: 12,
    color: colors.textPrimary,
  },
  chipTextActive: {
    fontFamily: fontsV2.bodyHeavy,
    color: colors.aquaText,
  },
  resetText: { color: colors.textSecondary },
  // 팝오버 — 바탕은 GlassSurface(테두리 없음). 그림자는 유리 자체 것, 대체 표현이면 GlassSurface 의 soft.
  // 투명한 이 뷰에 shadow 를 걸면 오프스크린 렌더라 걸지 않는다(DESIGN.md 깊이 표현).
  panel: {
    position: 'absolute',
    width: MENU_WIDTH,
    paddingVertical: 6,
    borderRadius: MENU_RADIUS,
    transformOrigin: 'top left',
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 44,
    marginHorizontal: 6,
    paddingHorizontal: spacing.sm + 4,
    borderRadius: radius.chip,
  },
  optionPressed: { backgroundColor: colors.textPrimaryDim },
  optionText: {
    ...glassText,
    color: colors.textPrimary,
    fontSize: 15,
    fontFamily: fontsV2.body,
  },
  optionTextActive: {
    fontFamily: fontsV2.bodySemi,
  },
  optionTextDisabled: {
    color: colors.textMuted,
  },
});
