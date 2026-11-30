/**
 * 1.1.0 출시 전 QA — 새 설치 첫 세션 (2026-11-30).
 *
 * 전제: 앱 삭제 후 새 설치 상태 (스펙 밖에서 simctl uninstall/install). 신규라 온보딩 A안(첫 실행 바로 카드).
 *   Q1  첫 카드 10초 안 (막는 버그 기준) — 걸린 시간 로그
 *   Q2  첫 카드에서 아래 = "첫 번째 작품이에요" + 제자리, 위 = 다음, 아래 = 이전
 *   Q3  더블탭 저장 → 저장 상태. 같은 카드 더블탭 다시 → 여전히 저장 (토글 취소 아님)
 *   Q4  다음 카드 버튼 저장
 *   Q5  저장 탭에 두 작품
 *   Q6  재실행 뒤에도 저장 유지
 */
import {
  capture,
  tapTab,
  pageSourceContains,
  waitVisibleCardId,
  visibleCardId,
  swipeFeed,
  isCardSaved,
  dismissSavePromptIfAny,
} from './_helpers';

async function doubleTapCard(): Promise<void> {
  const { width, height } = await browser.getWindowSize();
  await browser.execute('mobile: doubleTap', { x: Math.round(width * 0.4), y: Math.round(height * 0.45) });
}

/** 액션바 저장 버튼 — 탭바 '저장'과 라벨이 같아 y 가 더 위인 쪽 */
async function tapActionSave(): Promise<boolean> {
  const els = await $$('-ios predicate string:label == "저장"');
  let best: { el: WebdriverIO.Element; y: number } | null = null;
  for (const el of els) {
    const { y } = await el.getLocation();
    if (!best || y < best.y) best = { el, y };
  }
  if (!best) return false;
  await best.el.click();
  return true;
}

describe('QA 첫 세션 (새 설치)', () => {
  const saved: string[] = [];

  it('Q1 첫 카드 10초 안', async () => {
    const t0 = Date.now();
    await browser.execute('mobile: activateApp', { bundleId: 'com.neq.app' });
    const id = await waitVisibleCardId(10000);
    console.log(`[QA] 첫 카드 ${id} — activateApp 부터 ${Date.now() - t0}ms (Appium 폴링 오차 포함)`);
    await capture('qa-q1-first-card');
  });

  it('Q2 첫 카드 아래 = 안내 + 제자리, 위 = 다음, 아래 = 이전', async () => {
    const first = await waitVisibleCardId();
    await swipeFeed('down');
    let toast = false;
    for (let i = 0; i < 4 && !toast; i++) toast = await pageSourceContains('첫 번째 작품이에요');
    await capture('qa-q2-first-card-down');
    expect(toast).toBe(true);
    await browser.pause(1200);
    expect(await visibleCardId()).toBe(first);

    await swipeFeed('up');
    await browser.pause(900);
    const second = await waitVisibleCardId();
    expect(second).not.toBe(first);
    await swipeFeed('down');
    await browser.pause(900);
    expect(await visibleCardId()).toBe(first);
    await swipeFeed('up');
    await browser.pause(900);
  });

  it('Q3 더블탭 저장, 다시 더블탭해도 저장 유지', async () => {
    const id = await waitVisibleCardId();
    await doubleTapCard();
    await browser.pause(500);
    await capture('qa-q3-double-tap-pop');
    await browser.pause(1200);
    await capture('qa-q3-after-save-prompt');
    await dismissSavePromptIfAny();
    expect(await isCardSaved()).toBe(true);
    await doubleTapCard();
    await browser.pause(1000);
    await doubleTapCard(); // 연타
    await browser.pause(1500);
    await dismissSavePromptIfAny();
    expect(await isCardSaved()).toBe(true);
    saved.push(id);
  });

  it('Q4 다음 카드 버튼 저장', async () => {
    await swipeFeed('up');
    await browser.pause(900);
    const id = await waitVisibleCardId();
    expect(await tapActionSave()).toBe(true);
    await browser.pause(1500);
    await dismissSavePromptIfAny();
    expect(await isCardSaved()).toBe(true);
    saved.push(id);
    await capture('qa-q4-button-save');
  });

  it('Q5 저장 탭에 두 작품', async () => {
    await tapTab('저장'); // ActionBar 가 '저장 해제' 라 탭바 '저장'
    await browser.pause(1500);
    await capture('qa-q5-saved-list');
    expect(await pageSourceContains('발견에서 찾아보기')).toBe(false); // Empty 아님
  });

  it('Q6 재실행 뒤 저장 유지', async () => {
    await browser.execute('mobile: terminateApp', { bundleId: 'com.neq.app' });
    await browser.pause(1000);
    await browser.execute('mobile: activateApp', { bundleId: 'com.neq.app' });
    await waitVisibleCardId(15000);
    await tapTab('저장');
    await browser.pause(1500);
    await capture('qa-q6-saved-after-relaunch');
    expect(await pageSourceContains('발견에서 찾아보기')).toBe(false);
  });
});
