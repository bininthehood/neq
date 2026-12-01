import { useRef, useState } from 'react';
import {
  View,
  Pressable,
  StyleSheet,
  ScrollView,
  Modal,
  Alert,
  useWindowDimensions,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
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
import { colors, palette, fontsV2, radius, spacing, shadowsNative } from '../lib/tokens';
import { IconCheck, IconChevronDown } from './Icons';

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
  const [openDropdown, setOpenDropdown] = useState<DropdownKey>(null);
  // 메뉴를 누른 버튼 아래에 붙이기 위한 버튼 왼쪽 x (window 좌표)
  const [anchorX, setAnchorX] = useState(0);
  const { width: windowWidth } = useWindowDimensions();
  // 2026-05-20 — chip row 의 viewport 절대 좌표 측정. dropdown 패널 위치 결정용.
  // openDropdown 변경 시 측정 → Modal 안 panel top = chipRowRect.y + chipRowRect.h.
  const wrapRef = useRef<View>(null);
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

  // 포스터 위 텍스트 버튼 (2026-12-01 빌드 54 피드백 — anti-slop #15 를 필터 줄까지 확장).
  // 알약 배경·테두리 없이 글자만, 가독성은 카드 위 잉크(TOP_INK) + 옅은 잉크 글자 그림자.
  // 걸린 값 = 값 이름을 굵게·청록, 안 걸림 = 필터 이름. VoiceOver 는 "유형 필터, 전체" (label + value).
  function FilterButton({
    active,
    isOpen,
    label,
    kind,
    dropdown,
  }: {
    active: boolean;
    isOpen: boolean;
    label: string;
    // 안정적 식별자 (라벨이 동적이라 a11y/E2E 매칭 용).
    kind: '유형' | '국가' | '년도' | '별점' | 'OTT';
    dropdown: Exclude<DropdownKey, null>;
  }) {
    return (
      <Pressable
        onPress={(e) => toggle(dropdown, e.nativeEvent.pageX - e.nativeEvent.locationX)}
        disabled={disabled}
        hitSlop={4}
        accessibilityRole="button"
        accessibilityLabel={`${kind} 필터`}
        accessibilityValue={{ text: active ? label : '전체' }}
        accessibilityState={{ expanded: isOpen, selected: active, disabled }}
        style={({ pressed }) => [styles.btn, (pressed || disabled) && styles.btnDim]}
      >
        <Text style={[styles.btnText, active && styles.btnTextActive]} numberOfLines={1}>
          {label}
        </Text>
        <IconChevronDown size={12} color={active ? ON_INK.aquaText : ON_INK.textSecondary} />
      </Pressable>
    );
  }

  function Option({
    active,
    label,
    onPress,
    disabled: optDisabled = false,
  }: {
    active: boolean;
    label: string;
    onPress: () => void;
    /** 2026-06-10 (Phase C #6) — OTT 옵션이 결과 모집단에 없을 때 dim/비활성. */
    disabled?: boolean;
  }) {
    return (
      <Pressable
        onPress={onPress}
        disabled={optDisabled}
        accessibilityRole="button"
        accessibilityLabel={`${label} 선택`}
        accessibilityState={{ selected: active, disabled: optDisabled }}
        style={({ pressed }) => [
          styles.option,
          pressed && styles.optionPressed,
          optDisabled && styles.optionDisabled,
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
        {active ? <IconCheck size={16} color={colors.aquaText} /> : null}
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
      {/* 밝은 포스터 위 가독성 — 줄이 열려 있을 때만 카드 위 잉크(SwipeCard TOP_INK)에 한 겹 더.
          알약·테두리 대신 그라디언트 (anti-slop #15). 카드 위 모서리(24)에 맞춰 둥글림. */}
      <LinearGradient colors={BAR_INK} style={styles.ink} pointerEvents="none" />
      <View style={styles.rowWrap}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.scroll}
        contentContainerStyle={styles.row}
      >
        {/* 2026-06-18 ("내 OTT 만 보기" 토글 — 1.0.3 train) — 줄의 맨 왼쪽.
            토글이라 펼침 표시(▾) 대신 체크 — ON 이면 체크 + 굵게·청록. 구독 OTT 0건이면 흐리게 + 탭 시 안내. */}
        <Pressable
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
          hitSlop={4}
          accessibilityRole="switch"
          accessibilityLabel="내 OTT 만 보기"
          accessibilityState={{
            checked: myOTTToggle,
            disabled: disabled || !myOTTAvailable,
          }}
          style={({ pressed }) => [
            styles.btn,
            (pressed || disabled || !myOTTAvailable) && styles.btnDim,
          ]}
        >
          {myOTTOn ? <IconCheck size={14} color={ON_INK.aquaText} /> : null}
          <Text style={[styles.btnText, myOTTOn && styles.btnTextActive]}>내 OTT</Text>
        </Pressable>
        <FilterButton
          active={filterType !== 'all'}
          isOpen={openDropdown === 'type'}
          label={TYPE_LABELS[filterType]}
          kind="유형"
          dropdown="type"
        />
        <FilterButton
          active={filterOrigin !== 'all'}
          isOpen={openDropdown === 'origin'}
          label={ORIGIN_LABELS[filterOrigin]}
          kind="국가"
          dropdown="origin"
        />
        <FilterButton
          active={filterYear !== 'all'}
          isOpen={openDropdown === 'year'}
          label={YEAR_LABELS[filterYear]}
          kind="년도"
          dropdown="year"
        />
        <FilterButton
          active={filterRating !== 'all'}
          isOpen={openDropdown === 'rating'}
          label={RATING_LABELS[filterRating]}
          kind="별점"
          dropdown="rating"
        />
        {/* 2026-06-10 (Phase C #6) — OTT 항상 고정 노출, 메뉴 안 옵션이 availableOTTs 기준 disabled. */}
        <FilterButton
          active={filterOTTs.size > 0}
          isOpen={openDropdown === 'ott'}
          label={ottLabel}
          kind="OTT"
          dropdown="ott"
        />
      </ScrollView>
      {/* 줄 끝 '초기화' — 가로 스크롤 밖에 고정 (스크롤 끝에 두면 화면 밖이라 안 보였음) */}
      {anyActive ? (
        <Pressable
          onPress={onReset}
          disabled={disabled}
          hitSlop={4}
          accessibilityRole="button"
          accessibilityLabel="필터 초기화"
          style={({ pressed }) => [styles.btn, styles.reset, (pressed || disabled) && styles.btnDim]}
        >
          <Text style={styles.resetText}>초기화</Text>
        </Pressable>
      ) : null}
      </View>

      {/* 2026-05-20 — 메뉴 바깥 탭 시 닫기. Modal(transparent) 안 backdrop + 메뉴.
          2026-12-01 — 줄 전체 폭 알약 패널 → 누른 버튼 아래 세로 메뉴(iOS 풀다운 메뉴 모양, 현재 값에 체크).
          새 네이티브 의존성(UIMenu 계열)은 빌드 위험이라 쓰지 않음. */}
      <Modal
        visible={openDropdown !== null}
        transparent
        animationType="none"
        statusBarTranslucent
        onRequestClose={() => setOpenDropdown(null)}
      >
        {/* 닫기 영역과 메뉴는 형제 — 감싸면 접근성 요소인 닫기 영역이 메뉴 옵션을 흡수해
            VoiceOver·Appium 에서 옵션이 안 보였음 (2026-12-01 확인). */}
        <View style={StyleSheet.absoluteFill}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setOpenDropdown(null)}
            accessibilityLabel="필터 닫기"
          />
          <View
            style={[
              styles.panel,
              {
                top: chipRowRect ? chipRowRect.y + chipRowRect.h : 100,
                left: Math.max(
                  spacing.md,
                  Math.min(anchorX - spacing.sm, windowWidth - MENU_WIDTH - spacing.md),
                ),
              },
            ]}
          >
          {openDropdown === 'type' &&
            TYPE_OPTIONS.map((t) => (
              <Option
                key={t}
                active={filterType === t}
                label={t === 'all' ? '전체' : TYPE_LABELS[t]}
                onPress={() => {
                  onFilterChange(t, filterOrigin);
                  setOpenDropdown(null);
                }}
              />
            ))}
          {openDropdown === 'origin' &&
            ORIGIN_OPTIONS.map((o) => (
              <Option
                key={o}
                active={filterOrigin === o}
                label={o === 'all' ? '전체' : ORIGIN_LABELS[o]}
                onPress={() => {
                  onFilterChange(filterType, o);
                  setOpenDropdown(null);
                }}
              />
            ))}
          {openDropdown === 'year' &&
            YEAR_OPTIONS.map((y) => (
              <Option
                key={y}
                active={filterYear === y}
                label={y === 'all' ? '전체' : YEAR_LABELS[y]}
                onPress={() => {
                  onYearChange(y);
                  setOpenDropdown(null);
                }}
              />
            ))}
          {openDropdown === 'rating' &&
            RATING_OPTIONS.map((r) => (
              <Option
                key={r}
                active={filterRating === r}
                label={r === 'all' ? '전체' : RATING_LABELS[r]}
                onPress={() => {
                  onRatingChange(r);
                  setOpenDropdown(null);
                }}
              />
            ))}
          {openDropdown === 'ott' && (
            <>
              <Option
                active={filterOTTs.size === 0}
                label="모든 OTT"
                onPress={() => {
                  onOTTChange(new Set());
                  setOpenDropdown(null);
                }}
              />
              {/* 2026-06-10 (Phase C #6) — OTT_OPTIONS 7종 전부, availableOTTs 에 없는 OTT 는 disabled.
                  다중 선택이라 탭해도 메뉴 유지. */}
              {OTT_OPTIONS.map((ott) => {
                const selected = filterOTTs.has(ott);
                const isAvailable = availableOTTs.includes(ott);
                return (
                  <Option
                    key={ott}
                    active={selected}
                    label={ott}
                    disabled={!isAvailable}
                    onPress={() => {
                      const next = new Set(filterOTTs);
                      if (selected) next.delete(ott);
                      else next.add(ott);
                      onOTTChange(next);
                    }}
                  />
                );
              })}
            </>
          )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

// Re-export for callers that build available OTT list.
export { OTT_OPTIONS };

const MENU_WIDTH = 200;
const BAR_INK = ['rgba(4,20,24,0.5)', 'rgba(4,20,24,0)'] as const;
// 포스터·잉크 위 글자 — 테마 무관 밝은 값 (SwipeCard ON_INK 와 같은 규칙)
const ON_INK = palette.dark;

const styles = StyleSheet.create({
  wrap: {
    flexShrink: 0,
    position: 'relative',
    zIndex: 10,
  },
  // 위 오버레이가 카드 위 8pt 안쪽에서 시작 — 잉크는 카드 위 끝까지 올려 덮는다
  ink: {
    position: 'absolute',
    top: -8,
    left: 0,
    right: 0,
    height: 104,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
  },
  rowWrap: { flexDirection: 'row', alignItems: 'center' },
  scroll: { flex: 1 },
  reset: { paddingLeft: spacing.sm, paddingRight: spacing.md + 4 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md + 2,
    paddingHorizontal: spacing.md + 4,
  },
  // 텍스트 버튼 — 배경·테두리 없음, 터치 높이 44
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 44,
  },
  btnDim: { opacity: 0.5 },
  btnText: {
    fontFamily: fontsV2.bodySemi,
    fontSize: 14,
    color: ON_INK.textPrimary,
    textShadowColor: 'rgba(4,20,24,0.55)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  btnTextActive: {
    fontFamily: fontsV2.bodyHeavy,
    color: ON_INK.aquaText,
  },
  resetText: {
    fontFamily: fontsV2.bodySemi,
    fontSize: 13,
    color: ON_INK.textSecondary,
    textShadowColor: 'rgba(4,20,24,0.55)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  // 풀다운 메뉴 — 누른 버튼 아래, surface + 잉크 dropdown 그림자 (카드 ⋮ 메뉴와 같은 계열)
  panel: {
    position: 'absolute',
    width: MENU_WIDTH,
    paddingVertical: 6,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.toast,
    ...shadowsNative.dropdown,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 40,
    paddingHorizontal: spacing.md,
  },
  optionPressed: { backgroundColor: colors.textPrimaryDim },
  optionText: {
    color: colors.textPrimary,
    fontSize: 15,
    fontFamily: fontsV2.body,
  },
  optionTextActive: {
    fontFamily: fontsV2.bodySemi,
  },
  // 2026-06-10 (Phase C #6) — OTT 옵션 비활성 — 단순 dim ("이번 추천엔 매칭 없음").
  optionDisabled: {
    opacity: 0.5,
  },
  optionTextDisabled: {
    color: colors.textMuted,
  },
});
