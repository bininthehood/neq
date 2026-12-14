/**
 * 유리 진단 (숨은 화면) — 프로필 '버전' 5번 탭. 내부 테스트 기기(lib/internal-device)만 열린다 —
 * 딥링크 neko://glass-diag 도 아래 게이트에서 막힌다. 이벤트 없음.
 * iOS 27 실기기에서 칩·팝오버 유리가 평평한 원인을 변형별로 나란히 보기 위한 화면.
 * 같은 크기 칩 8개를 포스터 위에 깔고 각 아래 라벨.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { Redirect, router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GlassContainer, GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { Text } from '../components/Text';
import { GlassSurface, useGlassEnabled } from '../components/GlassSurface';
import { getSaved } from '../lib/store';
import { isInternalDevice } from '../lib/internal-device';
import { radius, useThemeColors } from '../lib/tokens';

const CHIP = { width: 120, height: 32, borderRadius: radius.chip } as const;
// 포스터가 없을 때(저장 0) 쓰는 대비 줄무늬 색
const STRIPES = ['#e63946', '#f1c40f', '#2a9d8f', '#1d3557', '#ffffff', '#111111'];

function safe(fn: () => boolean): string {
  try {
    return String(fn());
  } catch (e) {
    return `throw ${String(e)}`;
  }
}

export default function GlassDiagGate() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  useEffect(() => {
    isInternalDevice().then(setAllowed);
  }, []);
  if (allowed === null) return null;
  return allowed ? <GlassDiag /> : <Redirect href="/" />;
}

function GlassDiag() {
  const t = useThemeColors();
  const glassOn = useGlassEnabled();
  const [poster, setPoster] = useState<string | null>(null);
  const [reduced, setReduced] = useState<string>('…');

  useEffect(() => {
    getSaved()
      .then((s) => {
        const url = s.find((i) => i.recommendation.posterUrl)?.recommendation.posterUrl;
        if (url) setPoster(url.replace(/\/w\d+\//, '/w780/'));
      })
      .catch(() => {});
    AccessibilityInfo.isReduceTransparencyEnabled()
      .then((v) => setReduced(String(v)))
      .catch((e) => setReduced(`err ${String(e)}`));
  }, []);

  const lowTint = 'rgba(4, 20, 26, 0.02)';
  const variants: { label: string; node: ReactNode }[] = [
    { label: '① GlassView 기본 (틴트 없음)', node: <GlassView style={[StyleSheet.absoluteFill, CHIP]} /> },
    { label: "② glassEffectStyle 'clear'", node: <GlassView glassEffectStyle="clear" style={[StyleSheet.absoluteFill, CHIP]} /> },
    { label: "③ glassEffectStyle 'regular'", node: <GlassView glassEffectStyle="regular" style={[StyleSheet.absoluteFill, CHIP]} /> },
    { label: '④ 앱 설정 GlassSurface (clear 프리셋)', node: <GlassSurface radius={radius.chip} /> },
    {
      label: `⑤ 틴트 알파 낮춤 (${lowTint})`,
      node: <GlassView glassEffectStyle="regular" tintColor={lowTint} style={[StyleSheet.absoluteFill, CHIP]} />,
    },
    {
      label: '⑥ isInteractive',
      node: <GlassView glassEffectStyle="regular" isInteractive style={[StyleSheet.absoluteFill, CHIP]} />,
    },
    {
      label: '⑦ GlassContainer 안 (spacing 6)',
      node: (
        <GlassContainer spacing={6} style={StyleSheet.absoluteFill}>
          <GlassView glassEffectStyle="regular" style={[StyleSheet.absoluteFill, CHIP]} />
        </GlassContainer>
      ),
    },
  ];

  return (
    <View style={[styles.root, { backgroundColor: t.bg }]}>
      {/* 배경: 줄무늬 + (있으면) 저장한 포스터 */}
      <View style={StyleSheet.absoluteFill}>
        {STRIPES.map((c) => (
          <View key={c} style={{ flex: 1, backgroundColor: c }} />
        ))}
      </View>
      {poster ? <Image source={{ uri: poster }} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} /> : null}

      <SafeAreaView style={{ flex: 1 }} edges={['top', 'bottom']}>
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.info}>
            <Text style={styles.infoText}>
              {`OS ${Platform.OS} ${String(Platform.Version)}\n` +
                `isLiquidGlassAvailable: ${safe(isLiquidGlassAvailable)}\n` +
                `isGlassEffectAPIAvailable: ${safe(isGlassEffectAPIAvailable)}\n` +
                `투명도 줄이기: ${reduced}\n` +
                `useGlassEnabled(앱 판정): ${glassOn}\n` +
                `배경: ${poster ? '저장 포스터' : '줄무늬(저장 0)'}`}
            </Text>
            <Pressable onPress={() => router.back()} hitSlop={10} style={styles.close}>
              <Text style={styles.infoText}>닫기</Text>
            </Pressable>
          </View>

          {variants.map((v) => (
            <View key={v.label} style={styles.cell}>
              <View style={styles.chip}>
                {v.node}
                <Text style={styles.chipText}>칩</Text>
              </View>
              <Text style={styles.label}>{v.label}</Text>
            </View>
          ))}
          {/* ⑧ 배경 View(칩 래퍼) 없이 GlassView 자체가 칩 */}
          <View style={styles.cell}>
            <GlassView glassEffectStyle="regular" style={[CHIP, styles.chipInner]}>
              <Text style={styles.chipText}>칩</Text>
            </GlassView>
            <Text style={styles.label}>⑧ 래퍼 View 없이 GlassView 만</Text>
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: 16, gap: 14, alignItems: 'center' },
  info: { alignSelf: 'stretch', backgroundColor: 'rgba(0,0,0,0.72)', borderRadius: 12, padding: 12 },
  infoText: { color: '#fff', fontSize: 12, lineHeight: 18 },
  close: { position: 'absolute', top: 10, right: 12 },
  cell: { alignItems: 'center', gap: 4 },
  chip: { ...CHIP, alignItems: 'center', justifyContent: 'center' },
  chipInner: { alignItems: 'center', justifyContent: 'center' },
  chipText: { fontSize: 12, fontWeight: '600', color: '#fff' },
  label: { fontSize: 11, color: '#fff', backgroundColor: 'rgba(0,0,0,0.6)', paddingHorizontal: 6, borderRadius: 4, overflow: 'hidden' },
});
