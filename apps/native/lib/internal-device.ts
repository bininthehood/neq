/**
 * 내부 테스트 기기 표시 (2026-12-14). 스토어·TestFlight 빌드는 dev 와 같은 production 바이너리라
 * is_internal_build(__DEV__) 로는 못 가른다 → 기기마다 딥링크 한 번으로 표시.
 *   등록: neko://internal?key=<INTERNAL_TOKEN>   해제: neko://internal?key=<INTERNAL_TOKEN>&off=1
 * 표시 = 슈퍼 속성 is_internal_device=true (모든 이벤트) + person 속성 is_internal.
 * AsyncStorage 가 정본 — 앱 시작 때 PostHogProvider 가 다시 register (SDK 저장값이 지워져도 복구).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { PostHog } from 'posthog-react-native';

export const INTERNAL_DEVICE_KEY = 'neq_internal_device';
// ponytail: 공개 레포에 들어가는 고정 토큰 — 비밀 아님. 실수 진입만 막는 분석 구분용.
export const INTERNAL_TOKEN = 'neq-team';

export async function isInternalDevice(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(INTERNAL_DEVICE_KEY)) === '1';
  } catch {
    return false;
  }
}

export async function setInternalDevice(ph: PostHog | undefined, on: boolean): Promise<void> {
  try {
    if (on) await AsyncStorage.setItem(INTERNAL_DEVICE_KEY, '1');
    else await AsyncStorage.removeItem(INTERNAL_DEVICE_KEY);
  } catch {}
  if (!ph) return;
  try {
    if (on) await ph.register({ is_internal_device: true });
    else await ph.unregister('is_internal_device');
    // identified_only 라 익명 기기면 여기서 사람 프로필이 생긴다 (내부 기기만 — 의도).
    ph.setPersonProperties({ is_internal: on });
  } catch {}
}
