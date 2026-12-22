import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  Pressable,
  Alert,
  Modal,
  Linking,
  Platform,
} from 'react-native';
import { Text } from '../../components/Text';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import { useFocusEffect, router } from 'expo-router';
import Constants from 'expo-constants';
import { getOTTIcon } from '@neq/core';
import {
  getSaved,
  getArchivedIds,
  getWatchReports,
  getWatchStats,
  getDeviceId,
  clearAllUserData,
  getAccountPrefs,
  setSubscribedOtt,
} from '../../lib/store';
import { OTT_OPTIONS } from '../../components/onboarding/data';
import { markCloudWipePending, wipeCloudData } from '../../lib/sync';
import {
  calcMonthlyWatch,
  calcTypeDistribution,
  calcOTTDistribution,
  type MonthlyWatchResult,
} from '../../lib/profile-stats';
import type { WatchReport, SavedItem, Recommendation } from '../../lib/types';
import {
  activeSaved,
  savedLinkFor,
  setPendingSavedLink,
  isDetailBlank,
} from '../../lib/profile-links';
import { setPendingMixSeed } from '../../lib/mix-bridge';
import { withDeadline } from '../../lib/deadline';
import { env } from '../../lib/env';
import { useToast } from '../../contexts/ToastContext';
import { useAfterSheetDismiss } from '../../hooks/useAfterSheetDismiss';
import { colors, radius, spacing, fontsV2, shadowsNative, useThemeColors } from '../../lib/tokens';
import { TAB_BAR_SPACE } from '../../lib/tab-bar';
import SearchSheet from '../../components/SearchSheet';
import DetailSheet from '../../components/DetailSheet';
import { Chip } from '../../components/Chip';
import DistributionChart from '../../components/DistributionChart';
import { IconClose, IconCheck, IconSearch, IconChevronRight } from '../../components/Icons';
import { track } from '../../lib/analytics';
import { isInternalDevice } from '../../lib/internal-device';
import { Button } from '../../components/Button';
import { GlassSurface } from '../../components/GlassSurface';
import { TmdbLogo } from '../../components/TmdbLogo';
import { TasteNote } from '../../components/TasteNote';
import OnboardingStepOTT from '../../components/onboarding/OnboardingStepOTT';

interface Stats {
  total: number;
  loved: number;
  good: number;
  meh: number;
  dropped: number;
}

/**
 * 2026-05-20 PWA 정합 — 월별 시청 막대 진입 애니메이션.
 *
 * PWA `InsightSections.tsx:218` 의 `transition: height 0.5s cubic-bezier(0.16, 1, 0.3, 1)`
 * 정합. native 는 정적 height 였던 결함 → 0 → heightPx 보간으로 부드러운 진입.
 *
 * heightPx 변경 시 (예: 데이터 refresh) 자동 재보간.
 */
const MONTHLY_BAR_EASING = Easing.bezier(0.16, 1, 0.3, 1);

// OTT_OPTIONS.id → @neq/core providers 키 매핑.
// `OnboardingStepOTT.tsx` 와 동일. 매칭 안 되면 short text placeholder 폴백.
const OTT_ICON_LOOKUP: Record<string, string> = {
  netflix: 'Netflix',
  tving: 'TVING',
  wavve: 'wavve',
  watcha: 'Watcha',
  disney: 'Disney Plus',
  apple: 'Apple TV Plus',
  coupang: 'Coupang Play',
};

// Profile OTT 변경 섹션 — 목록에 있고 지원 중인 OTT 만 남김. 1.2.0 에서 목록에서 뺀 Coupang Play(356)를
// 예전에 저장한 사용자도 여기서 정리된다 (안 하면 'OTT 없음' 안내가 숨고 내 OTT 필터가 빈 결과).
const SUPPORTED_PROVIDER_IDS = new Set(
  OTT_OPTIONS.filter((o) => !o.comingSoon).map((o) => o.providerId),
);

function MonthlyBar({
  heightPx,
  isCurrent,
}: {
  heightPx: number;
  isCurrent: boolean;
}) {
  const t = useThemeColors();
  // Animated.View 색은 hex 만 (lib/tokens.ts Reanimated 규칙) — 동적 colors.* 를 prop 으로 받지 않는다.
  const color = isCurrent ? t.lime : t.limeDim;
  const h = useSharedValue(0);
  useEffect(() => {
    h.value = withTiming(heightPx, {
      duration: 500,
      easing: MONTHLY_BAR_EASING,
    });
  }, [heightPx, h]);
  const animStyle = useAnimatedStyle(() => ({
    height: h.value,
  }));
  return (
    <Animated.View
      style={[styles.monthlyBar, { backgroundColor: color }, animStyle]}
    />
  );
}

// 웹 처리방침·약관과 같은 주소. 문의 메일 = 처리방침에 적힌 연락처 그대로.
const PRIVACY_URL = 'https://neq.me/privacy';
const TERMS_URL = 'https://neq.me/terms';
const LICENSES_URL = 'https://neq.me/licenses';
const CONTACT_EMAIL = 'dusgod30@gmail.com';

function openLink(url: string) {
  Linking.openURL(url).catch(() => Alert.alert('링크를 열 수 없어요', url));
}

function contactMailto(appVersion: string, deviceId: string): string {
  const body = `\n\n\n---\n앱 버전: ${appVersion}\n기기: ${Platform.OS} ${Platform.Version}\n문의용 ID: ${deviceId}`;
  return `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('[neq] 문의')}&body=${encodeURIComponent(body)}`;
}

const linkRowStyle = ({ pressed }: { pressed: boolean }) => [styles.linkRow, pressed && styles.pressed];

export default function ProfileScreen() {
  const toast = useToast();
  const [likedRecs, setLikedRecs] = useState<Recommendation[]>([]);
  const [archivedIds, setArchivedIds] = useState<number[]>([]);
  const [savedCount, setSavedCount] = useState(0);
  const [stats, setStats] = useState<Stats>({
    total: 0,
    loved: 0,
    good: 0,
    meh: 0,
    dropped: 0,
  });
  const [reportsRaw, setReportsRaw] = useState<WatchReport[]>([]);
  // 타입/OTT 분포 차트용 원본 saved 배열 (web `profile/page.tsx:37` savedRaw 정합).
  const [savedRaw, setSavedRaw] = useState<SavedItem[]>([]);
  const [deviceId, setDeviceId] = useState('');
  // SearchSheet 자체 마운트 (web `profile/page.tsx` 정합).
  // 진입점 = 헤더 검색 버튼. 마운트를 한 곳으로 합치면 아래 fetch race 회귀 — 610행 주석 참조.
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchInitialQuery, setSearchInitialQuery] = useState('');
  // 좋아한 작품 → 상세 시트. 저장 탭과 같은 구성 (검색 ↔ 상세 전환·복귀 포함).
  const [detailRec, setDetailRec] = useState<Recommendation | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [returnToSearchAfterDetail, setReturnToSearchAfterDetail] = useState(false);
  const afterSheet = useAfterSheetDismiss();
  const hydrateRef = useRef<AbortController | null>(null);
  // 구독 OTT — onboarding step 9 에서 수집된 provider ids. Profile 에서 변경 가능.
  // 다음 추천 호출 시 자동 반영 (즉시 refetch 안 함).
  const [subscribedOtt, setSubscribedOttState] = useState<Set<number>>(
    () => new Set(),
  );
  // 2026-12-01 — 구독 OTT 가 비면 맨 위 안내 (읽기 전엔 숨김 — 깜빡임 방지). 새 이벤트 없음.
  const [ottLoaded, setOttLoaded] = useState(false);
  const [ottSheetOpen, setOttSheetOpen] = useState(false);

  const refresh = useCallback(async () => {
    const [saved, reports, s, did, prefs, archived] = await Promise.all([
      getSaved(),
      getWatchReports(),
      getWatchStats(),
      getDeviceId(),
      getAccountPrefs(),
      getArchivedIds(),
    ]);

    setSavedCount(activeSaved(saved, new Set(archived)).length); // 저장 탭 '전체'와 같은 수
    setSavedRaw(saved);
    setArchivedIds(archived);
    setStats(s);
    setReportsRaw(reports);
    setDeviceId(did);
    // 지원 OTT 만 (재진입 시 안전 — `OnboardingStepOTT.tsx` 정합).
    setSubscribedOttState(
      new Set(
        prefs.subscribedOtt.filter((id) => SUPPORTED_PROVIDER_IDS.has(id)),
      ),
    );
    setOttLoaded(true);

    // 좋아한 작품: loved/good reaction + saved에 있는 것
    const lovedGoodIds = new Set(
      reports
        .filter((r) => r.reaction === 'loved' || r.reaction === 'good')
        .sort((a, b) => b.reportedAt - a.reportedAt)
        .map((r) => r.tmdbId),
    );
    setLikedRecs(
      saved
        .filter((s) => lovedGoodIds.has(s.recommendation.tmdbId))
        .map((s) => s.recommendation),
    );
  }, []);

  // W5 Task F — 월별 시청 분포 (web `apps/web/src/app/profile/page.tsx:72` 정합).
  // 최근 12개월 buckets — reportedAt 기반. 0 편이면 섹션 숨김.
  const monthly: MonthlyWatchResult = useMemo(
    () => calcMonthlyWatch(reportsRaw),
    [reportsRaw],
  );

  // 타입/OTT 분포 — web `profile/page.tsx:70-71` 정합. saved 기반, 빈 배열이면 섹션 숨김.
  const typeDist = useMemo(() => calcTypeDistribution(savedRaw), [savedRaw]);
  const ottDist = useMemo(
    () => calcOTTDistribution(activeSaved(savedRaw, new Set(archivedIds))), // 저장 탭 OTT 필터 결과와 같은 수
    [savedRaw, archivedIds],
  );

  useFocusEffect(
    useCallback(() => {
      refresh();
      // 탭을 떠나면 열기 대기(불러오기) 취소 — 다른 탭 위에 시트가 뜨지 않게.
      return () => hydrateRef.current?.abort();
    }, [refresh]),
  );

  function openDetail(
    rec: Recommendation,
    source: 'profile_liked' | 'profile_search',
    openAfter: (fn: () => void) => void = (fn) => fn(),
  ) {
    track('detail_opened', {
      tmdb_id: rec.tmdbId,
      title: rec.title,
      providers_count: rec.providers.length,
      source,
    });
    setDetailRec(rec);
    openAfter(() => setDetailOpen(true));
  }

  async function handleLikedPress(rec: Recommendation) {
    if (detailOpen) return; // 연타 — detail_opened 중복 방지
    hydrateRef.current?.abort();
    if (!isDetailBlank(rec)) {
      openDetail(rec, 'profile_liked');
      return;
    }
    const ac = new AbortController();
    hydrateRef.current = ac;
    try {
      const full = await withDeadline(8000, ac.signal, async (signal) => {
        const type = rec.type === 'movie' ? 'movie' : 'series';
        const res = await fetch(`${env.API_BASE_URL}/api/tmdb/hydrate?id=${rec.tmdbId}&type=${type}`, { signal });
        if (!res.ok) throw new Error(`hydrate ${res.status}`);
        return (await res.json()) as Recommendation;
      });
      if (ac.signal.aborted) return;
      if (isDetailBlank(full)) throw new Error('hydrate blank');
      openDetail(full, 'profile_liked');
    } catch {
      if (!ac.signal.aborted) toast.show('error', { ctx: { message: '작품 정보를 불러오지 못했어요' } });
    }
  }

  function goSaved(target: Parameters<typeof savedLinkFor>[0]) {
    setPendingSavedLink(savedLinkFor(target, savedRaw, archivedIds, reportsRaw.map((r) => r.tmdbId)));
    router.navigate('/saved');
  }

  // OTT 토글 → 즉시 저장 (디바운스 X, AsyncStorage 단일 키 갱신은 빠름).
  // 추천에 미치는 영향은 다음 `/api/recommend` 호출 시 자연스럽게 반영.
  const toggleOtt = useCallback(
    async (providerId: number) => {
      const next = new Set(subscribedOtt);
      const on = next.has(providerId);
      if (on) next.delete(providerId);
      else next.add(providerId);
      setSubscribedOttState(next);
      const arr = Array.from(next);
      await setSubscribedOtt(arr);
      track('profile_ott_toggled', {
        provider_id: providerId,
        on: !on,
        total_selected: arr.length,
      });
    },
    [subscribedOtt],
  );

  function handleReset() {
    Alert.alert(
      '정말 초기화할까요?',
      `저장한 작품 ${savedRaw.length}편, 시청 기록 ${stats.total}편이 모두 사라져요. 이 동작은 되돌릴 수 없어요.`,
      [
        { text: '취소', style: 'cancel' },
        {
          text: '초기화',
          style: 'destructive',
          onPress: async () => {
            // W5 Task E — local + cloud 동시 정리.
            // local 만 비우면 다음 sync 의 pull 단계에서 서버 데이터가 부활하므로
            // web `apps/web/src/app/profile/page.tsx:89-93` 와 동일하게 wipeCloudData 함께 호출.
            // 서버 삭제 대기 표시를 로컬 삭제보다 먼저 — 이미 돌던 pull 이 지운 걸 되살리지 않게.
            // 서버 삭제는 화면 이동 뒤에 기다리고 결과를 본다. 실패하면 표시가 남아 다음 동기화 때
            // 다시 지우고, 그때까지 pull/push 를 막는다 (처리방침 'reset 즉시 폐기').
            await markCloudWipePending();
            await clearAllUserData();
            await refresh();
            // web `profile/page.tsx:98` 정합 — 초기화 후 빈 Profile 에 머물지 않고
            // Discover 로 이동. expo-router 는 `/` 가 Discover 탭(index.tsx).
            // 2026-12-01 — navigate. 시스템 탭바(NativeTabs) 라우터는 replace 로 탭을 안 바꾼다(E2E onboarding-a 에서 프로필에 머묾).
            router.navigate('/');
            const { success: cloudWiped } = await wipeCloudData();
            if (!cloudWiped) {
              Alert.alert('서버 기록은 다음에 다시 지울게요', '지금은 연결이 안 돼요. 다음에 앱을 열 때 이어서 지워요.');
            }
          },
        },
      ],
    );
  }

  const appVersion = Constants.expoConfig?.version ?? '0.1.0';
  const versionTaps = useRef(0);
  const lastVersionTap = useRef(0);

  return (
    // 불러오는 사이 다른 곳을 만지면 열기 취소 — 검색·OTT 시트 위에 상세 Modal 이 겹치면 iOS 가 터치를 먹는다.
    <SafeAreaView
      style={styles.container}
      edges={['top']}
      onTouchStart={() => hydrateRef.current?.abort()}
    >
      {/* 헤더 — 좌:title / 우:search. web profile/page.tsx 헤더 정합 (3탭 공통 search). */}
      <View style={styles.header}>
        <Text style={styles.title}>Profile</Text>
        {/* 2026-11-27 — 프로필이 다시 탭이 되어 닫기 대신 검색 (제임스 요청, f2f60b7 의 반대). */}
        <Pressable
          style={({ pressed }) => [styles.searchBtn, pressed && styles.pressed]}
          onPress={() => {
            track('search_opened');
            setSearchInitialQuery('');
            setSearchOpen(true);
          }}
          accessibilityRole="button"
          accessibilityLabel="검색 열기"
          hitSlop={8}
        >
          <IconSearch size={18} color={colors.textMuted} />
        </Pressable>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {ottLoaded && subscribedOtt.size === 0 && (
          <View style={[styles.section, styles.ottEmpty]} testID="profile-ott-empty">
            <Text style={styles.ottEmptyText}>내 OTT를 고르면 볼 수 있는 것만 보여요</Text>
            <Button label="내 OTT 고르기" size="sm" onPress={() => setOttSheetOpen(true)} />
          </View>
        )}
        {/* 2026-12-21 취향 — 옛 페르소나 목록·LLM 설문 대신 1.2.0 첫 실행의 '3편 고르기' 화면을 다시 연다 (제임스 결정).
            옛 페르소나·설문 데이터는 지우지 않고 읽지도 않는다. */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>취향</Text>
          {/* 항목 258 F — 취향 노트: 기기 안 취향 풀에서 확신 있는 결 3줄 + 맞아요/아니에요 */}
          <TasteNote />
          <Pressable
            style={linkRowStyle}
            accessibilityRole="button"
            accessibilityLabel="취향 다시 설정, 재밌게 본 작품 3편 고르기"
            testID="profile-repick"
            onPress={() => (router.push as (href: string) => void)('/onboarding?mode=repick&from=profile')}
          >
            <Text style={styles.linkLabel}>취향 다시 설정</Text>
            <View style={styles.repickRight}>
              <Text style={styles.repickHint}>재밌게 본 작품 3편 고르기</Text>
              <IconChevronRight size={14} color={colors.textMeta} />
            </View>
          </Pressable>
        </View>

        {/* 좋아한 작품 */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>좋아한 작품</Text>
          {likedRecs.length > 0 ? (
            <View style={styles.chipRow}>
              {likedRecs.slice(0, 10).map((rec) => (
                <Chip
                  key={`${rec.type}-${rec.tmdbId}`}
                  label={rec.title}
                  onPress={() => void handleLikedPress(rec)}
                  accessibilityLabel={`${rec.title} 상세 보기`}
                />
              ))}
              {likedRecs.length > 10 && (
                <Chip
                  label={`+${likedRecs.length - 10}편`}
                  onPress={() => goSaved('watched')}
                  accessibilityLabel={`좋아한 작품 ${likedRecs.length - 10}편 더, 저장 탭에서 보기`}
                />
              )}
            </View>
          ) : (
            <Text style={styles.empty}>
              저장한 작품에 시청 리포트를 남기면 취향이 쌓여요
            </Text>
          )}
        </View>

        {/* 시청 기록 */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>시청 기록</Text>
          <View style={styles.statsRow}>
            <Pressable
              style={({ pressed }) => [styles.statCard, pressed && styles.statCardPressed]}
              onPress={() => goSaved('saved')}
              accessibilityRole="button"
              accessibilityLabel={`저장한 작품 ${savedCount}편, 저장 탭에서 보기`}
            >
              <Text style={[styles.statValue, styles.statValueAccent]}>{savedCount}</Text>
              <View style={styles.statLabelRow}>
                <Text style={styles.statLabel}>저장한 작품</Text>
                <IconChevronRight size={14} color={colors.textMeta} />
              </View>
            </Pressable>
            <Pressable
              style={({ pressed }) => [styles.statCard, pressed && styles.statCardPressed]}
              onPress={() => goSaved('watched')}
              accessibilityRole="button"
              accessibilityLabel={`시청 리포트 ${stats.total}편, 저장 탭에서 보기`}
            >
              <Text style={styles.statValue}>{stats.total}</Text>
              <View style={styles.statLabelRow}>
                <Text style={styles.statLabel}>시청 리포트</Text>
                <IconChevronRight size={14} color={colors.textMeta} />
              </View>
            </Pressable>
          </View>
          {stats.total > 0 && (
            <View style={styles.reactionRow}>
              {stats.loved > 0 && (
                <Text style={[styles.reactionText, styles.reactionLoved]}>
                  인생작 {stats.loved}
                </Text>
              )}
              {stats.good > 0 && (
                <Text style={[styles.reactionText, styles.reactionGood]}>
                  괜찮았어 {stats.good}
                </Text>
              )}
              {stats.meh > 0 && (
                <Text style={[styles.reactionText, styles.reactionMeh]}>
                  별로였어 {stats.meh}
                </Text>
              )}
              {stats.dropped > 0 && (
                <Text style={[styles.reactionText, styles.reactionDropped]}>
                  포기 {stats.dropped}
                </Text>
              )}
            </View>
          )}
        </View>

        {/* 작품 비중 — type(영화/시리즈) 분포 (web `InsightSections.tsx:99-140` 정합).
            saved 0편이거나 type 집계 0일 때 빈 배열 → 섹션 숨김.
            우측 값 = 퍼센트. 라벨 폭 좁음(48). */}
        {typeDist.length > 0 && (
          <DistributionChart
            title="작품 비중"
            rows={typeDist}
            valueMode="percent"
            labelWidth={48}
          />
        )}

        {/* OTT 분포 — provider 상위 5 (web `InsightSections.tsx:142-187` 정합).
            providers 있는 saved 0건이면 빈 배열 → 섹션 숨김.
            우측 값 = 작품 수(count). 라벨 폭 넓음(72, OTT 이름 김). */}
        {ottDist.length > 0 && (
          <DistributionChart
            title="자주 보는 OTT"
            rows={ottDist}
            valueMode="count"
            labelWidth={72}
            onRowPress={(ott) => goSaved({ ott })}
          />
        )}

        {/* 구독 OTT — onboarding step 9 에서 수집한 `subscribedOtt` 변경 섹션 (2026-06-15).
            추천 LLM 프롬프트의 약한 신호 (`apps/web/src/lib/ranking.ts:287-291`) 로 사용.
            토글 → 즉시 AsyncStorage 갱신, 다음 추천 호출 시 자연스럽게 반영.
            Coupang Play 는 `comingSoon: true` → disabled + "곧 지원" 라벨 (정합).
            amber 카운트: 섹션 1건으로 셈 (선택된 row 갯수 무관, DESIGN.md L34). */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>구독 OTT</Text>
          <Text style={styles.ottHint}>
            구독 중인 OTT를 알려 주시면 추천에 살짝 반영해요
          </Text>
          <View style={styles.ottList}>
            {OTT_OPTIONS.map((o) => {
              const on = subscribedOtt.has(o.providerId);
              const isComingSoon = o.comingSoon === true;
              const lookupName = OTT_ICON_LOOKUP[o.id];
              const iconUrl = lookupName ? getOTTIcon(lookupName) : null;
              return (
                <Pressable
                  key={o.id}
                  onPress={() => {
                    if (isComingSoon) return;
                    void toggleOtt(o.providerId);
                  }}
                  accessibilityRole="switch"
                  accessibilityState={{
                    checked: on,
                    disabled: isComingSoon,
                  }}
                  accessibilityLabel={
                    isComingSoon ? `${o.name} (곧 지원)` : o.name
                  }
                  accessibilityHint={
                    isComingSoon
                      ? undefined
                      : on
                        ? '탭하면 구독 해제'
                        : '탭하면 구독 추가'
                  }
                  // 2026-12-02 유리 2차 — clear 유리 행, 켜짐 = 채움. 유리 조상 opacity 금지라 '곧 지원' 흐림은 내용에만
                  style={({ pressed }) => [styles.ottRow, pressed && !isComingSoon && styles.ottRowPressed]}
                >
                  <GlassSurface radius={10} />
                  {iconUrl ? (
                    <View
                      style={[
                        styles.ottLogo,
                        { backgroundColor: colors.surfaceRaised },
                        isComingSoon && styles.ottDim,
                      ]}
                    >
                      <Image
                        source={{ uri: iconUrl }}
                        style={styles.ottLogoImage}
                        contentFit="contain"
                        transition={0}
                        accessibilityLabel={o.name}
                      />
                    </View>
                  ) : (
                    <View
                      style={[styles.ottLogo, { backgroundColor: o.color }, isComingSoon && styles.ottDim]}
                    >
                      <Text style={styles.ottLogoLabel}>{o.short}</Text>
                    </View>
                  )}
                  <Text style={[styles.ottRowName, isComingSoon && styles.ottDim]}>{o.name}</Text>
                  {isComingSoon ? (
                    <Text style={styles.ottComingSoon}>곧 지원</Text>
                  ) : (
                    <View
                      style={[
                        styles.ottCheck,
                        {
                          backgroundColor: on ? colors.lime : 'transparent',
                          borderColor: on ? colors.limeText : colors.border,
                        },
                      ]}
                    >
                      {on && <IconCheck size={12} color={colors.textInverse} />}
                    </View>
                  )}
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* W5 Task F — 월별 시청 분포 (web `InsightSections.tsx:189-240` 정합).
            최근 12개월 막대 차트. reports.total === 0 일 때 섹션 숨김.
            pure View 기반 — 외부 차트 라이브러리 없음 (디자인 확정 시 교체 가능). */}
        {monthly.total > 0 && (
          <View style={[styles.section, styles.monthlySection]}>
            <Text style={styles.monthlyHeader}>
              최근 12개월 · 월간 시청
            </Text>
            <View style={styles.monthlyBars}>
              {monthly.buckets.map((b, i) => {
                const max = Math.max(
                  ...monthly.buckets.map((x) => x.count),
                  1,
                );
                // bar 영역 80 기준 4~80px 범위. minimal 막대 차트.
                const heightPx = Math.max((b.count / max) * 80, 4);
                return (
                  <View key={i} style={styles.monthlyBucket}>
                    <View style={styles.monthlyBarFrame}>
                      <MonthlyBar
                        heightPx={heightPx}
                        isCurrent={b.isCurrent}
                      />
                    </View>
                    <Text
                      style={[
                        styles.monthlyMonthLabel,
                        b.isCurrent && styles.monthlyMonthLabelCurrent,
                      ]}
                    >
                      {b.month}
                    </Text>
                  </View>
                );
              })}
            </View>
            <Text style={styles.monthlyFooter}>
              최근 12개월 · 총{' '}
              <Text style={styles.monthlyFooterAccent}>{monthly.total}편</Text>{' '}
              시청 기록
            </Text>
          </View>
        )}

        {/* 설정 */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>설정</Text>
          <Pressable
            style={({ pressed }) => [styles.resetBtn, pressed && styles.pressed]}
            onPress={handleReset}
            accessible
            accessibilityRole="button"
            accessibilityLabel="모든 데이터 초기화"
            accessibilityHint="저장한 작품, 시청 기록, 취향이 모두 사라져요"
          >
            <IconClose size={18} color={colors.danger} />
            <View style={styles.resetBody}>
              <Text style={styles.resetTitle}>모든 데이터 초기화</Text>
              <Text style={styles.resetSub}>
                저장한 작품, 시청 기록, 취향이 모두 사라져요
              </Text>
            </View>
          </Pressable>
        </View>

        {/* 앱 정보 */}
        <View style={[styles.section, styles.lastSection]}>
          <Text style={styles.sectionTitle}>앱 정보</Text>
          {/* 버전 5번 탭 = 유리 진단(숨은 화면, app/glass-diag.tsx) — 내부 테스트 기기만 */}
          <Pressable
            style={styles.infoRow}
            accessible={false}
            onPress={async () => {
              const now = Date.now();
              versionTaps.current = now - lastVersionTap.current < 600 ? versionTaps.current + 1 : 1;
              lastVersionTap.current = now;
              if (versionTaps.current >= 5) {
                versionTaps.current = 0;
                if (await isInternalDevice()) router.push('/glass-diag');
              }
            }}
          >
            <Text style={styles.infoLabel}>버전</Text>
            <Text style={styles.infoValue}>{appVersion}</Text>
          </Pressable>
          {/* 처리방침 '삭제 요청 시 디바이스 ID 를 알려주세요' — 전체 값, 길게 눌러 복사 */}
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>문의용 ID</Text>
            <Text style={styles.infoValue} selectable>
              {deviceId}
            </Text>
          </View>
          <Pressable style={linkRowStyle} accessibilityRole="link" onPress={() => openLink(PRIVACY_URL)}>
            <Text style={styles.linkLabel}>개인정보처리방침</Text>
            <IconChevronRight size={14} color={colors.textMeta} />
          </Pressable>
          <Pressable style={linkRowStyle} accessibilityRole="link" onPress={() => openLink(TERMS_URL)}>
            <Text style={styles.linkLabel}>이용약관</Text>
            <IconChevronRight size={14} color={colors.textMeta} />
          </Pressable>
          <Pressable style={linkRowStyle} accessibilityRole="link" onPress={() => openLink(LICENSES_URL)}>
            <Text style={styles.linkLabel}>오픈소스 라이선스</Text>
            <IconChevronRight size={14} color={colors.textMeta} />
          </Pressable>
          <Pressable
            style={linkRowStyle}
            accessibilityRole="link"
            onPress={async () => {
              const id = deviceId || (await getDeviceId()); // 첫 실행 직후 아직 안 읽혔을 때
              Linking.openURL(contactMailto(appVersion, id)).catch(() =>
                Alert.alert('메일 앱을 열 수 없어요', `${CONTACT_EMAIL} 로 보내 주세요.\n문의용 ID: ${id}`),
              );
            }}
          >
            <Text style={styles.linkLabel}>문의하기</Text>
            <IconChevronRight size={14} color={colors.textMeta} />
          </Pressable>
          {/* TMDB attribution — TMDB 라이선스 의무 (앱 내 표기 필수).
              web profile/page.tsx:198-201 문구 그대로. */}
          <View style={styles.attribution}>
            <Pressable
              onPress={() => openLink('https://www.themoviedb.org')}
              accessibilityRole="link"
              accessibilityLabel="TMDB 웹사이트 열기"
              hitSlop={{ top: 17, bottom: 17, left: 8, right: 8 }}
              style={styles.attributionLogo}
            >
              <TmdbLogo height={10} />
            </Pressable>
            <Text style={styles.attributionText}>
              This product uses TMDB and the TMDB APIs but is not endorsed,
              certified, or otherwise approved by TMDB.
            </Text>
            <Text style={styles.attributionText}>OTT 제공처 정보: JustWatch</Text>
          </View>
        </View>
      </ScrollView>

      {/* 첫 저장 뒤 OTT 묻기(발견 탭)와 같은 시트 — 같은 화면 재사용, 이벤트 없음 */}
      <Modal
        visible={ottSheetOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setOttSheetOpen(false)}
      >
        <SafeAreaView style={styles.ottSheet} edges={['bottom']}>
          <View style={styles.ottSheetClose}>
            <Button label="닫기" size="sm" variant="ghost" onPress={() => setOttSheetOpen(false)} />
          </View>
          <OnboardingStepOTT
            initialProviders={Array.from(subscribedOtt)}
            submitLabel="저장하기"
            onNext={() => {
              setOttSheetOpen(false);
              void refresh();
            }}
          />
        </SafeAreaView>
      </Modal>

      {/* SearchSheet — Profile 페이지 자체 마운트. 헤더 search 버튼으로 진입.
          상세 ↔ 검색 전환은 저장 탭과 같은 방식 (앞 시트 닫힘 뒤 다음 시트).
          과거 '상세 마운트 시 검색 0건' 회귀의 원인은 persona 의존성이었고 해소됨 (2026-12-21 페르소나 제거). */}
      <SearchSheet
        visible={searchOpen}
        onClose={() => setSearchOpen(false)}
        onDismiss={afterSheet.onDismiss}
        initialQuery={searchInitialQuery}
        preserveStateOnClose={returnToSearchAfterDetail}
        onWorkSelected={(rec) => {
          setSearchOpen(false);
          openDetail(rec, 'profile_search', afterSheet.then);
          setReturnToSearchAfterDetail(true);
        }}
      />

      <DetailSheet
        rec={detailRec}
        visible={detailOpen}
        onClose={() => {
          setDetailOpen(false);
          void refresh(); // 시트 안에서 저장을 풀 수 있다
          if (returnToSearchAfterDetail) {
            afterSheet.then(() => {
              setReturnToSearchAfterDetail(false);
              setSearchOpen(true);
            });
          }
        }}
        onDismiss={afterSheet.onDismiss}
        onSearchPerson={(name) => {
          track('detail_to_search_person', { name, from: 'profile' });
          setDetailOpen(false);
          setReturnToSearchAfterDetail(false); // 남으면 다음 상세를 닫을 때 검색이 열린다
          setSearchInitialQuery(name);
          afterSheet.then(() => setSearchOpen(true));
        }}
        onStartMix={(mixRec) => {
          setDetailOpen(false);
          setReturnToSearchAfterDetail(false);
          setPendingMixSeed(mixRec, 'native_detail_sheet');
          router.navigate('/');
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  // 2026-05-20 — Saved/Discover 헤더와 통일 (사용자 보고: 3탭 헤더 위치 불일치).
  // 기존: paddingTop spacing.lg + paddingBottom spacing.md → ~84px (검색 버튼 44 포함).
  // Saved/Discover 는 height: 48 고정. Profile 도 동일하게 맞춰 3탭 헤더 좌표 일치.
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    height: 48,
  },
  // Saved 정합 — fontSize 28 + Instrument Serif + fontWeight 500 + letterSpacing -0.7.
  // lineHeight 36 으로 ascender 클리핑 방지 (Saved 와 동일 fix).
  title: {
    color: colors.textPrimary,
    fontSize: 28,
    letterSpacing: -0.7,
    lineHeight: 36,
    fontFamily: fontsV2.en,
  },
  searchBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.6 },
  scroll: { flex: 1 },
  ottEmpty: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  ottEmptyText: { flex: 1, color: colors.textPrimary, fontSize: 14, fontFamily: fontsV2.bodySemi, lineHeight: 20 },
  ottSheet: { flex: 1, backgroundColor: colors.bg },
  ottSheetClose: { alignItems: 'flex-end', paddingHorizontal: spacing.sm, paddingTop: spacing.sm },
  scrollContent: { paddingBottom: spacing.xl + TAB_BAR_SPACE }, // 떠 있는 탭바 뒤로 지나감
  section: {
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.lg,
  },
  lastSection: { marginBottom: spacing['2xl'] },
  sectionTitle: {
    color: colors.textSecondary,
    fontSize: 13,
    fontFamily: fontsV2.bodySemi,
    marginBottom: spacing.sm + 4,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: spacing.sm,
    rowGap: 12, // 칩 32 + hitSlop 6×2 = 터치 44 가 위아래로 안 겹치게
  },
  empty: {
    color: colors.textMeta,
    fontSize: 14,
    lineHeight: 20,
  },
  statsRow: {
    flexDirection: 'row',
    gap: spacing.sm + 4,
  },
  // 2026-05-20 PWA 정합 — PWA profile/page.tsx `boxShadow: "var(--shadow-sm)"`.
  // native 는 그림자 없어 평면적 인지. shadowsNative.sm 으로 정합.
  statCard: {
    flex: 1,
    padding: spacing.md,
    backgroundColor: colors.surfaceRaised, // 누를 수 있는 면 = raised (DESIGN.md 깊이 표현)
    borderRadius: radius.toast,
    ...shadowsNative.sm,
  },
  statCardPressed: { opacity: 0.7 },
  // 2026-06-15 (build 27 Phase 8 fix) — UX 리뷰 amber #13 정합 (Saved L464 패턴).
  // 정적 amber 카운트 4 한계 회복: 저장한 작품(브랜드 닻)만 amber 유지, 시청 리포트 primary 박탈.
  statValue: {
    color: colors.textPrimary,
    fontSize: 28,
    // 2026-04-29 fontsV2 — data = Geist Mono. web 통계 숫자 정합.
    fontFamily: fontsV2.data,
  },
  statValueAccent: {
    color: colors.aquaText,
  },
  statLabel: {
    color: colors.textMeta,
    fontSize: 12,
  },
  statLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  reactionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
    marginTop: spacing.sm + 4,
  },
  reactionText: {
    fontSize: 12,
  },
  // 2026-06-15 (build 27 follow-up) — UX 리뷰 FOLLOW-UP: amber 박탈.
  // 인생작 동시 노출 시 6번째 cluster 차단 (Saved L464 reaction loved 박탈 패턴 정합).
  reactionLoved: { color: colors.textPrimary },
  reactionGood: { color: colors.textSecondary },
  reactionMeh: { color: colors.textMeta },
  reactionDropped: { color: colors.danger },
  // W5 Task F — 월별 시청 분포 (minimal 막대 차트).
  // web `InsightSections.tsx` 의 borderTop / accent / accentDim 색상 정합.
  monthlySection: {
    paddingTop: spacing.lg - spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  monthlyHeader: {
    color: colors.textSecondary,
    fontSize: 13,
    fontFamily: fontsV2.bodySemi,
    marginBottom: spacing.sm + 4,
  },
  monthlyBars: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
    marginBottom: spacing.sm,
  },
  monthlyBucket: {
    flex: 1,
    flexDirection: 'column',
    alignItems: 'center',
    gap: spacing.xs,
  },
  // 80px 고정 영역 안에서 bar 가 bottom 정렬되도록 frame 분리.
  monthlyBarFrame: {
    width: '100%',
    height: 80,
    justifyContent: 'flex-end',
  },
  monthlyBar: {
    width: '100%',
    borderRadius: 2,
  },
  monthlyMonthLabel: {
    color: colors.textMeta,
    fontSize: 11,
    fontFamily: fontsV2.data,
  },
  monthlyMonthLabelCurrent: {
    color: colors.aquaText,
  },
  monthlyFooter: {
    color: colors.textMeta,
    fontSize: 12,
    lineHeight: 18,
  },
  monthlyFooterAccent: {
    color: colors.aquaText,
    fontFamily: fontsV2.bodySemi,
  },
  // 구독 OTT 섹션 (2026-06-15) — onboarding step 9 (`OnboardingStepOTT.tsx`)
  // 의 row 스타일 정합. 헤딩만 sectionTitle 패턴 (uppercase + tracking) 으로 통일.
  ottHint: {
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 18,
    marginTop: -spacing.xs,
    marginBottom: spacing.sm + 4,
  },
  ottList: {
    gap: spacing.sm,
  },
  ottRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 10,
  },
  ottRowPressed: { transform: [{ scale: 0.98 }] }, // 유리 조상 opacity 금지 → 눌림은 scale
  ottDim: { opacity: 0.5 },
  ottLogo: {
    width: 36,
    height: 36,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  ottLogoImage: {
    width: 28,
    height: 28,
  },
  ottLogoLabel: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
  },
  ottRowName: {
    flex: 1,
    color: colors.label,
    fontSize: 14,
    fontWeight: '600',
  },
  ottCheck: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ottComingSoon: {
    color: colors.label,
    fontSize: 13,
    fontFamily: fontsV2.bodySemi,
  },
  resetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 4,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 4,
    backgroundColor: colors.dangerDim,
    borderRadius: radius.toast,
  },
  resetIcon: {
    color: colors.danger,
    fontSize: 18,
    width: 18,
    textAlign: 'center',
  },
  resetBody: { flex: 1 },
  resetTitle: {
    color: colors.danger,
    fontSize: 14,
    fontWeight: '500',
  },
  resetSub: {
    color: colors.danger,
    opacity: 0.7,
    fontSize: 12,
    marginTop: 2,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  infoLabel: {
    color: colors.textMeta,
    fontSize: 12,
  },
  infoValue: {
    color: colors.textSecondary,
    fontSize: 12,
    flexShrink: 1,
    marginLeft: spacing.md,
    textAlign: 'right',
  },
  linkRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: 44, // DESIGN.md 터치 영역 44pt
  },
  linkLabel: {
    color: colors.textSecondary,
    fontSize: 13,
  },
  repickRight: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  repickHint: { color: colors.textMeta, fontSize: 12 },
  // TMDB attribution — web profile/page.tsx:198 의 mt-4 pt-3 border-t 정합.
  attribution: {
    marginTop: spacing.md,
    paddingTop: spacing.sm + 4,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    gap: spacing.xs,
  },
  attributionLogo: {
    alignSelf: 'flex-start',
    marginBottom: 2,
  },
  attributionText: {
    color: colors.textMeta,
    fontSize: 11,
    lineHeight: 16,
  },
});
