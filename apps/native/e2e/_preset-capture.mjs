// 1회성 캡처 — 필터 열림·필터 드롭다운·카드 ⋮ 메뉴·길게 누르기 메뉴 (2026-12-02 유리 3차)
import { remote } from 'webdriverio';
const [udid, ver, prefix, out] = process.argv.slice(2);
const d = await remote({ hostname: 'localhost', port: 4723, logLevel: 'error', capabilities: {
  platformName: 'iOS', 'appium:automationName': 'XCUITest', 'appium:udid': udid, 'appium:platformVersion': ver,
  'appium:bundleId': 'com.neq.app', 'appium:noReset': true, 'appium:newCommandTimeout': 120, 'appium:wdaLocalPort': Number(process.env.WDA_PORT ?? 8100), 'appium:wdaLaunchTimeout': 240000 } });
const shot = (n) => d.saveScreenshot(`${out}/${prefix}-${n}.png`);
const tap = async (sel) => { const e = await d.$(sel); await e.waitForDisplayed({ timeout: 20000 }); await e.click(); };
try {
  await d.$('~card-menu-button').waitForDisplayed({ timeout: 40000 });
  if (await d.$('~유형 필터').isDisplayed().catch(() => false)) { await tap('~filter-toggle'); await d.pause(500); }
  await d.pause(1500); await shot('1-card');
  await tap('~card-menu-button'); await d.pause(700); await shot('2-kebab-menu');
  await tap('~card-menu-backdrop'); await d.pause(400);
  await tap('~filter-toggle'); await d.pause(900); await shot('3-filter-open');
  await tap('~유형 필터'); await d.pause(900); await shot('4-filter-dropdown');
  await tap('~필터 닫기'); await d.pause(400);
  await tap('~card-menu-button'); await d.pause(700); await shot('5-kebab-with-filter');
  await tap('~card-menu-backdrop'); await d.pause(400);
  const r = await d.getWindowRect();
  await d.action('pointer', { parameters: { pointerType: 'touch' } }).move({ x: Math.round(r.width / 2), y: Math.round(r.height * 0.5) }).down().pause(900).up().perform();
  await d.pause(700); await shot('6-hold-menu');
  try { await tap('~card-menu-backdrop'); } catch {}
} finally { await d.deleteSession(); }
