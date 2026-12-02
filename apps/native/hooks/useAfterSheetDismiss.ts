import { useCallback, useRef } from 'react';
import { Platform } from 'react-native';

/**
 * 시트(Modal) 하나를 닫고 다른 시트를 여는 전환용 (검색 ↔ 상세).
 *
 * 2026-12-02 SDK 58 — 같은 틱에 Modal A visible=false + Modal B visible=true 를 주면
 * RN 0.88 iOS 에서 A 가 투명한 채 남아 화면 터치를 가로챘다(57 은 정상). A 의 onDismiss
 * (iOS dismiss 완료 콜백) 뒤에 B 를 연다. Android 는 onDismiss 가 보장되지 않아 즉시 실행.
 *
 * 사용: `then(() => setDetailOpen(true))` + 닫히는 쪽 시트에 `onDismiss={onDismiss}`.
 */
export function useAfterSheetDismiss() {
  const pending = useRef<(() => void) | null>(null);
  const then = useCallback((fn: () => void) => {
    if (Platform.OS === 'ios') pending.current = fn;
    else fn();
  }, []);
  const onDismiss = useCallback(() => {
    const fn = pending.current;
    pending.current = null;
    fn?.();
  }, []);
  return { then, onDismiss };
}
