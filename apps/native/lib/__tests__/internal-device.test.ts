import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { PostHog } from 'posthog-react-native';
import { isInternalDevice, setInternalDevice } from '../internal-device';
import { __resetStorage } from './_mocks/async-storage';

beforeEach(() => __resetStorage());

function fakePh() {
  return {
    register: vi.fn(async () => {}),
    unregister: vi.fn(async () => {}),
    setPersonProperties: vi.fn(),
  };
}

describe('내부 기기 표시', () => {
  it('등록 → 저장 + 슈퍼 속성 + person is_internal=true, 해제 → 모두 되돌림', async () => {
    const ph = fakePh();
    await setInternalDevice(ph as unknown as PostHog, true);
    expect(await isInternalDevice()).toBe(true);
    expect(ph.register).toHaveBeenCalledWith({ is_internal_device: true });
    expect(ph.setPersonProperties).toHaveBeenLastCalledWith({ is_internal: true });

    await setInternalDevice(ph as unknown as PostHog, false);
    expect(await isInternalDevice()).toBe(false);
    expect(ph.unregister).toHaveBeenCalledWith('is_internal_device');
    expect(ph.setPersonProperties).toHaveBeenLastCalledWith({ is_internal: false });
  });

  it('PostHog 없음(키 미설정)이어도 저장은 된다', async () => {
    await setInternalDevice(undefined, true);
    expect(await isInternalDevice()).toBe(true);
  });
});
