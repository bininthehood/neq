import { NativeTabs } from 'expo-router/native-tabs';
import { colors, fontsV2 } from '../../lib/tokens';

/**
 * 2026-12-01 — 시스템 탭바(NativeTabs = UITabBarController). iOS 26 에서는 진짜 리퀴드 글래스
 * (굴절·스크롤 시 줄어듦)를 OS 가 그린다. iOS 26 미만은 OS 기본 반투명 탭바.
 *
 * 0단계에서 JS Tabs + GlassSurface 를 고른 이유(검색 = 시트 열기, tabPress preventDefault 불가)는
 * 2026-11-27 검색이 헤더로 옮겨지며 사라졌다. 빌드 50 실기기 "유리가 평평함" 피드백 → 전환.
 *
 * - 아이콘: _design-handoff 정본 SVG 를 템플릿 PNG 로 구운 것(assets/tabs, 25pt @1~3x). 색은 OS 가 칠한다.
 *   renderingMode="template" 필수 — iconColor 를 안 주면 expo-router 기본이 'original' 이라 검은 PNG 그대로 그려진다
 *   (다크에서 선택 안 된 아이콘이 검정). iconColor 로 고정하지 않는 이유: 유리 뒤 밝기에 맞춰 OS 가 색을 고르게.
 * - 접근성 라벨 = Label 글자(발견·큐·저장·프로필) — E2E tapTab/selectedTab 그대로.
 */
export default function TabsLayout() {
  return (
    <NativeTabs
      minimizeBehavior="onScrollDown"
      tintColor={colors.aquaText}
      labelStyle={{ fontFamily: fontsV2.bodySemi, fontSize: 11 }}
    >
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>발견</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon renderingMode="template" src={{ default: require('../../assets/tabs/discover.png'), selected: require('../../assets/tabs/discover-active.png') }} />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="mix">
        <NativeTabs.Trigger.Label>큐</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon renderingMode="template" src={{ default: require('../../assets/tabs/mix.png'), selected: require('../../assets/tabs/mix-active.png') }} />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="saved">
        <NativeTabs.Trigger.Label>저장</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon renderingMode="template" src={{ default: require('../../assets/tabs/saved.png'), selected: require('../../assets/tabs/saved-active.png') }} />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="profile">
        <NativeTabs.Trigger.Label>프로필</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon renderingMode="template" src={require('../../assets/tabs/profile.png')} />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
