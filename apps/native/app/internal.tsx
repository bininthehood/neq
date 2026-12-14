/**
 * 숨은 딥링크 — 내부 테스트 기기 표시/해제 (lib/internal-device). 화면 없이 바로 홈으로.
 * 토큰이 틀리면 아무것도 안 바꾼다.
 */
import { useEffect } from 'react';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { usePostHog } from 'posthog-react-native';
import { INTERNAL_TOKEN, setInternalDevice } from '../lib/internal-device';

export default function InternalLink() {
  const { key, off } = useLocalSearchParams<{ key?: string; off?: string }>();
  const ph = usePostHog();
  useEffect(() => {
    if (key === INTERNAL_TOKEN) void setInternalDevice(ph, off !== '1');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <Redirect href="/" />;
}
