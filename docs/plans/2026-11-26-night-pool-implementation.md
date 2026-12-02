# Night Pool 리디자인 구현 계획

작성 2026-11-26 · 기준 문서 [DESIGN.md](../../DESIGN.md) · 브랜치 `design/night-pool`
상태: **계획 확정(엔지니어링 검토 완료) · 0~5단계 완료** · PR-S(T1) 브랜치 `fix/hidden-keys` 준비됨

## 목표와 범위
- iOS 네이티브 앱(`apps/native`)을 Quiet Ink → Night Pool로 바꾼다. 웹(PWA)은 같은 토큰을 쓰지만 화면 반영은 마지막 단계에서 따로 한다.
- 포함: 색·폰트·모양·젤리 프레스, 다크·라이트, 리퀴드 글래스(+ iOS 26 미만 대체), 위 스와이프 "관심 없음", 친구 메모 스티커.
- 제외: 정보 구조·화면 흐름 변경, 로고 마크·앱 아이콘(외부 의뢰), Android.

## 현재 코드 실측 (2026-11-26)
| 항목 | 실측 | 의미 |
|---|---|---|
| 공유 토큰 | `packages/design/src/tokens.ts`(315줄), `tokens.css`(239줄), `apps/web/src/app/globals.css`(409줄) | 네이티브는 `@neq/design` JS 상수를 `apps/native/lib/tokens.ts`가 재수출 |
| 네이티브 색 참조 | `colors.*` 609회 / 44파일, 하드코딩 색 18회 / 10파일 | 모두 모듈 수준 `StyleSheet.create` → 라이트 모드 전환 방식이 핵심 결정 |
| `colors.accent` | 94회 (+ dim/border 23회) | 채움 용도(→ 라임)와 글자 용도(→ 라이트에서 `limeText`/아쿠아)로 갈라야 함 |
| 네이티브 폰트 | `useFonts` 9종(Fraunces·Outfit·Instrument Serif·Geist Mono), `fontFamily` 71회, 한글 본문은 시스템 폰트 | SUIT 번들 + 기본 Text 폰트 지정 방식 필요 |
| 탭바 | JS `Tabs` 4슬롯(발견·큐·저장 + 검색 액션, `tabPress` preventDefault로 시트 열기), 프로필은 헤더 | 시스템 탭바 전환 시 검색 액션 유지 여부 미확인 |
| 카드 제스처 | `app/index.tsx` `Gesture.Pan()`(L1607), `dragY`로 아래=저장 | 위 방향 분기 추가 |
| 제외 목록 | `lib/store.ts` `getActiveExcludeIds`(최근 7일), 서버 `excludeIds` 최대 300 | "관심 없음"은 영구 목록이 따로 필요 |
| 추천 문구 | `packages/core/src/types.ts` `reason: string`, 프롬프트 `apps/web/src/lib/recommend/prompt.ts` | 짧은 메모 필드 추가 |
| 도구 | Xcode 26.5 설치됨, `expo-glass-effect`는 SDK 54용 0.1.x | 글래스는 네이티브 빌드 필요(OTA 불가) |

## 브랜치·배포 순서 (교차 검토 X1)
```
main ─┬─ PR-S (서버만): hiddenKeys 검증·필터 ──▶ 배포 (앱 심사 전 필수)
      │
      └─ design/night-pool (장기 브랜치): 0~5단계 + 웹은 옛 색 고정
                     └──▶ 1.1.0 제출 직전 main 병합 (웹 화면은 그대로)
                                   └─▶ 6단계 웹 반영 (별도 PR)
```
- 웹은 `apps/web/src/app/globals.css:2` 에서 `@neq/design/tokens.css` 를 가져온다 → 이 브랜치에서 웹 import 를 **옛 값 사본 `tokens-quiet-ink.css`** 로 바꿔 고정. 6단계에서 새 파일로 전환.
- 친구 메모는 앱 계산(X5)이라 서버 의존 없음. 서버 PR-S 는 숨김뿐.

## 단계

### 0. 스파이크 (반나절, 결정용 · 코드 버림)
1. **라이트 모드 방식:** `DynamicColorIOS({light, dark})`를 토큰 값으로 넣어 기존 `StyleSheet.create`를 그대로 두는 방식이 react-native-svg `color/fill`, Reanimated 스타일, `Image tintColor`, `StatusBar`에서 동작하는지 시뮬로 확인. 안 되는 곳 목록을 만든다.
   - 되면: 609곳을 거의 안 건드린다(권장). 안 되면: 해당 컴포넌트만 `useColorScheme` 기반 동적 스타일.
2. **글래스:** `npx expo install expo-glass-effect` → 시뮬(iOS 26)에서 `GlassView` 칩·버튼·시트 상단 렌더, 부모 `opacity` 애니메이션 문제 확인. **성능(D9):** 줄 단위 `GlassContainer` 묶음(칩 줄·액션바·헤더·탭바 ≈ 4개)으로 카드 스와이프 중 프레임을 Instruments로 측정 — 기준 60fps(최소 지원 기기에서). 미달 시 칩 줄은 불투명 대체.
3. **탭바:** `expo-router/unstable-native-tabs`로 4슬롯 + 검색 액션(시트 열기)이 가능한지. 불가하면 `GlassView` 기반 자체 탭바로 간다.
- 산출: 세 결정의 결과를 이 문서에 기록.

### 0단계 결과 (2026-11-26, iPhone 17 Pro 시뮬 · iOS 26.5 · 브랜치 `spike/night-pool-0` 2615173, 병합 금지)
| 항목 | 결과 | 결정 |
|---|---|---|
| `DynamicColorIOS` — View 배경·테두리, Text, react-native-svg `fill`/`stroke`/`color`, `Image tintColor` | 정상. 시스템 밝기를 바꾸면 **재시작 없이 즉시** 전환 | 기본 방식으로 채택 (호출부 ~587곳 그대로) |
| `DynamicColorIOS` — Reanimated `Animated.*` 의 **정적** 스타일 | **크래시** `[Reanimated] Invalid color value` (Reanimated 4.1.7 CSS 스타일 처리 `css/native/style/processors/colors.ts`) | 금지 |
| `DynamicColorIOS` — `useAnimatedStyle` 반환값 | 크래시는 없지만 **아무것도 안 그려짐**(조용한 실패) | 금지 |
| 대상 규모 | `Animated.*` 에 색 스타일이 걸린 곳 약 22곳 / 12파일 (ActionBar·SwipeCard·DetailSheet·SearchSheet·PrevCardOverlay·SkeletonCard·saved·onboarding/complete·tutorial 등) | 이 곳만 `useThemeColors()`(현재 밝기의 hex 문자열, `useColorScheme` 기반)로 |
| 리퀴드 글래스 | `isLiquidGlassAvailable()`·`isGlassEffectAPIAvailable()` 모두 true, `GlassView`/`GlassContainer` 렌더 정상 (`expo-glass-effect` 0.1.10, SDK 54 호환) | 채택. 라이트에서는 틴트를 라이트 값으로 바꿔야 회색으로 탁해지지 않음 |
| 글래스 성능 | 움직이는 포스터 위 4묶음: 유리 켬/끔 모두 UI 60fps, 최악 프레임 17ms (시뮬 — Mac GPU라 실기기 부하를 대표하지 않음) | 실기기(iPhone 15 Plus) 측정은 4단계 TestFlight에서 재확인 |
| 시스템 탭바(native tabs) | 코드 확인: `expo-router` 6.0.23 `NativeTabsView` 가 `onNativeFocusChange` 에서 무조건 `JUMP_TO` — `tabPress` preventDefault 없음. react-native-screens 4.16 `experimentalControlNavigationStateInJS` 가 있으나 expo-router가 노출하지 않음 | **자체 `GlassView` 탭바** 채택 (검색 = 시트 열기 동작·E2E 라벨 유지). 검색을 실제 탭 화면(role="search")으로 바꾸는 안은 제품 결정이 필요해 보류 |
| iOS 26 미만 대체 | 설치된 시뮬 런타임이 iOS 26.4/26.5뿐이라 미확인 | 4단계에서 `isLiquidGlassAvailable()` false 강제 분기로 대체 표현 확인 + 구형 기기 TestFlight |

**후속 규칙:** 공용 `GlassSurface`·`JellyPressable` 등 Reanimated 를 쓰는 공용 컴포넌트는 처음부터 `useThemeColors()` 를 쓴다. 정적 동적색이 `Animated.*` 에 들어가면 개발 모드에서 빨간 오류 화면으로 바로 드러나지만, `useAnimatedStyle` 반환은 조용히 사라지므로 라이트·다크 스크린샷 E2E(D8 ②)로 잡는다.

### 1. 토큰·폰트 기반 (네이티브 빌드 필요 — 폰트 내장)
- `packages/design/src/tokens.ts`: Night Pool 다크·라이트 팔레트, radius·motion(jelly·sheet) 토큰. 중립 키(`bg`, `surface`, `textPrimary` …)는 이름 유지·값만 교체. **`accent`·`accentDim`·`accentBorder*`·`accentHover`는 삭제**하고 `lime`(채움)·`limeText`(글자)·`aqua`·`aquaText`만 둔다 → 타입 오류로 117곳(94 + 23)을 빠짐없이 용도별 치환(D5).
- `tokens.css`: 같은 값의 CSS 변수 + `prefers-color-scheme: light` 블록. 웹은 이 단계에서 `tokens-quiet-ink.css`(옛 값 사본)를 가리키게 해 화면 변화 0(X1).
- **색 전환 층(X4):** 공유 `@neq/design` 에는 순수 값(`palette.dark`·`palette.light`)만 둔다. iOS용 `DynamicColorIOS` 묶음은 네이티브 전용 `apps/native/lib/tokens.ts` 에서 만들어 기존처럼 `colors` 로 내보낸다 → 웹 번들에 RN 의존 없음, 네이티브 호출부 609곳 변경 없음.
- **옛 폰트 키 삭제(X5):** `fonts`·`fontsV2.displayItalic` 등 옛 키를 지워 타입 오류로 남은 참조(71회 중 해당분)를 모두 고친다 — 조용히 시스템 폰트로 떨어지는 것 방지.
- 폰트: SUIT 정적 웨이트(400·600·800·900)·Unbounded(700)·Recursive(필요 웨이트) TTF를 `apps/native/assets/fonts/`에 두고 **`app.json`의 `expo-font` 플러그인 `fonts` 배열로 빌드에 내장**(D2). 실행 즉시 사용 가능 → 런타임 `useFonts`와 글자 깜빡임(FOUT) 제거, 폰트 로딩 대기 게이트는 두지 않는다(2026-05 mount race 이력). `fontsV2`를 `{ body:'SUIT', title:'SUIT-Black', en:'Unbounded', data:'Recursive' }`로. 기본 Text 폰트는 공용 `<Text>` 래퍼 또는 루트에서 지정(스파이크에서 방식 확정). 이전 폰트 패키지 4종은 7단계에서 제거.
- 워드마크: `Image tintColor`로 아쿠아.
- **토큰 테스트(D6):** `packages/design/src/__tests__/tokens.test.ts` — ① tokens.ts ↔ tokens.css 다크·라이트 값 일치 ② 정해진 글자·배경 쌍 대비(본문 ≥ 4.5, 큰 글자·힌트 ≥ 3.0) ③ 삭제된 `accent*` 키가 CSS에도 없음.
- 검증: 위 테스트, 타입 검사(117곳 치환 누락 0), 시뮬 전 화면 스크린샷(다크), 웹 화면 깨짐 여부만 확인.

### 2. 네이티브 화면 적용 — 다크 (OTA 가능)
- 공용 컴포넌트 먼저: `JellyPressable`(90ms 찌그러짐 → 280ms 스프링, reduced-motion 대응), 칩, 토스트, 버튼.
- 화면: Discover(SwipeCard 하단 그라디언트 청록 잉크, 카드 radius 24, 액션바·칩을 카드 위로), DetailSheet, SearchSheet, Saved, Mix(큐), Profile, 온보딩, 빈·에러·스켈레톤.
- anti-slop 점검: 라임 채움 한 화면 3개 이하, 한글 넓은 자간 없음, 11px 미만 없음.
- 검증: 화면별 시뮬 확인(메모리 규칙: 수정 후 시뮬 검증), Appium 회귀 스펙.

### 3. 라이트 모드 (OTA 가능)
- 스파이크 결과대로 토큰을 다크·라이트 쌍으로. 하드코딩 18곳 정리. `app.json userInterfaceStyle: automatic`은 이미 설정됨. **상태 표시줄(X4):** `apps/native/app/_layout.tsx:179` 의 고정 밝은 글자를 화면 밝기 연동으로 변경.
- 라이트 전용 규칙: 라임은 채움만, 글자는 `limeText`/`aquaText`, `textMuted`는 큰 글자만.
- 검증: 화면별 다크·라이트 쌍 스크린샷, 대비 수치 확인.

### 4. 리퀴드 글래스 + 탭바 (네이티브 빌드 필요)
- `GlassSurface` 컴포넌트: iOS 26 + API 가용 시 `GlassView`, 아니면 불투명 `raised` + 1px `border`. 틴트·테두리 값은 DESIGN.md.
- 적용: 칩, 액션바, 헤더 버튼, 토스트, 반만 열린 시트(끝까지 올리면 `surface`). 카드·본문 금지. 같은 줄은 `GlassContainer` 하나로 묶어 발견 화면 유리 묶음 ≈ 4개 이하(D9).
- 탭바: 스파이크 결정대로. 탭 접근성 라벨(발견/큐/저장/검색)은 유지 — E2E 9개 파일이 참조.
- 검증: iOS 26 시뮬 + iOS 18 시뮬(대체 표현), 투명도 줄이기 설정, TestFlight 실기기.

### 5. 위 스와이프 "관심 없음" + 친구 메모
- 제스처: `index.tsx` Pan에 위 방향 분기(임계 100px, 탭 8px/300ms와 분리, `feedback_pan_gesture_offset_conflict` 주의). 스티커 "관심 없음", 가라앉기 퇴장(흑백 필터 미지원 시 어둡게만), 토스트 "다시 안 보여요 · 되돌리기".
- 저장: `store.ts`에 `hiddenKeys`(`'movie:1396'` 형식, 추가 시각 포함) 추가. **보관 범위는 기기 기준(X3)** — 저장한 작품과 같은 범위, 재설치 시 사라짐. `store.ts:667` '모든 데이터 초기화'가 이 키도 지우게 한다. 계정 동기화는 계정 도입 때. 추천 요청에 **새 필드 `hiddenKeys`**로 보낸다(D4) — 기존 `excludeIds`(숫자, 7일 기록)와 섞지 않아 영화·드라마 같은 id 충돌과 300개 경쟁을 함께 없앤다. 별도 상한(예: 500)을 넘으면 최근 숨김부터. 예전 앱은 필드를 안 보내므로 서버는 없을 때 무시. DetailSheet에 "관심 없음" 버튼(제스처 대체 수단).
- 서버 필터(D7, PR-S로 먼저 배포): `hiddenKeys`는 **카드를 내보내기 직전 한 곳**(스트리밍 emit·비스트리밍 응답 공통 경로)에서 `(type,id)`로 반드시 제외. 후보 단계에서도 미리 빼서 50장 개수를 유지하는 건 보조 최적화.
- **앱 필터(X2):** 서버를 거치지 않는 길 — 추천 실패 시 인기작(`apps/native/lib/api.ts:117` `/api/trending`), 관련작·장르 큐(`apps/native/app/index.tsx:1359` 부근), 이미 받아 둔 카드 — 도 막도록 화면에 카드를 올리는 공통 지점에서 한 번 더 거른다.
- 분석: PostHog `not_interested` 이벤트(신규 키, 기존 키 유지 규칙 준수).
- 친구 메모(D3 규칙 기반 + X5 **앱에서 계산**): `packages/core/src/memo.ts` 의 순수 함수 `friendMemo(rec)` 가 장르·러닝타임·시즌 수·평점·연도로 문구(12~14자 이하, 말투 금지 표현 검사)를 고른다. 카드를 그릴 때 호출 → 서버·API·프롬프트 변경 없음, 모든 카드에 즉시, 웹은 6단계에서 같은 함수 재사용.
- 테스트:
  - 스와이프 판정은 순수 함수로 분리(`apps/native/lib/swipe-classify.ts`) → 단위 테스트: 위·아래·좌·우·탭 경계(99/100px, 8px·300ms, 대각선), 기존 좌·우·아래·탭 동작 **회귀 테스트(필수)**.
  - `hiddenKeys` 저장소: 추가·되돌리기·중복·영구 저장·상한 초과 시 최근 우선(`apps/native/lib/__tests__/hidden-keys.test.ts`).
  - 서버: `hiddenKeys` 검증(형식·잘못된 값 무시·상한), 영화·드라마 같은 id 구분, **경로별 누출 없음**(스트리밍·비스트리밍·콜드스타트·폴백·탐색·phase2) — `apps/web/src/lib/__tests__/hidden-keys-filter.test.ts`.
  - 메모 규칙: 표 기반 단위 테스트(장르·러닝타임·시즌별, 길이 ≤ 14, 금지 표현 없음, 기본값) — `packages/core/src/__tests__/memo.test.ts`.
  - 앱 필터: 인기작 대체 경로·큐·이미 받은 카드에서 숨김 제외 — `apps/native/lib/__tests__/hidden-filter.test.ts`.
  - 초기화: '모든 데이터 초기화' 후 hiddenKeys 비어 있음.
  - E2E(D8) 새 스펙 2개: ① 위로 밀기 → 토스트 → 되돌리기, 상세 시트 버튼으로 숨기기, 새로고침 후 재노출 없음 ② `xcrun simctl ui booted appearance light`로 발견·큐·저장·상세 진입 + 스크린샷. 기존 회귀 스펙(탭 라벨 4종) 통과 필수.

### 6. 웹(PWA) 반영
- `globals.css` 변수 교체는 1단계에서 끝남. 컴포넌트 하드코딩 3파일, `next/font`로 Unbounded·Recursive, SUIT CDN 또는 로컬, 라이트 모드, 위 스와이프·메모. 글래스는 `backdrop-filter` 대신 불투명 대체(DESIGN.md).

### 7. 출시
- 1~3단계는 OTA로 나눠 낼 수 있지만, **4단계(글래스)가 네이티브 빌드라 한 번의 앱 업데이트(1.1.0)로 묶는 것을 권장**(디자인이 반쯤 바뀐 상태가 사용자에게 노출되지 않게).
- App Store 스크린샷 교체. `eas build/submit`, 태그는 사용자가 직접 실행.
- 이전 폰트 패키지 4종·Quiet Ink 잔재 제거.

## 순서와 규모 (CC 기준 대략)
| 단계 | 규모 | 비고 |
|---|---|---|
| 0 스파이크 | 0.5일 | 이후 방식 확정 |
| 1 토큰·폰트 | 0.5~1일 | 가장 넓게 퍼지는 변경 |
| 2 다크 화면 | 1.5~2일 | 화면 9종 + 공용 컴포넌트 |
| 3 라이트 | 1~1.5일 | 스파이크 결과에 따라 크게 달라짐 |
| 4 글래스·탭바 | 1일 | 네이티브 빌드 포함 |
| 5 관심 없음·메모 | 1일 | 서버 프롬프트 변경 포함 |
| 6 웹 | 1~1.5일 | |
| 7 출시 | 0.5일 + 심사 | |

## 위험
- **라이트 모드 비용:** `DynamicColorIOS`가 일부(svg, Reanimated 보간)에서 안 되면 수작업이 늘어난다 → 스파이크로 먼저 확인.
- **탭바:** 시스템 탭바에서 검색 액션(시트)이 안 되면 자체 탭바로 가야 하고, 시스템 유리의 변형 애니메이션은 못 쓴다.
- **E2E:** 탭 구조·접근성 트리가 바뀌면 Appium 스펙이 깨질 수 있다(9파일). 라벨 유지가 원칙.
- **폰트 용량:** SUIT 정적 4웨이트 + Unbounded + Recursive로 앱 크기 증가(수 MB). 웨이트를 필요한 만큼만.
- **Unbounded에는 한글이 없다:** 영문 원제에만. 한글이 섞이면 SUIT로 렌더되게 문자열 단위로 분리.
- **친구 메모 품질:** LLM 한마디가 진부하거나 길 수 있다 → 길이 검증 + 샘플 리뷰, 실패 시 스티커 생략.
- **디자인 혼재 노출:** 단계별 OTA 시 반쯤 바뀐 화면이 보인다 → 출시는 묶는다.

## 확정된 결정 (2026-11-26, 사용자)
1. **웹(PWA)은 네이티브 출시 후 따로.** 6단계는 1.1.0 이후 별도 트랙. 그동안 웹은 공유 CSS 변수만 바뀌므로 1단계에서 웹 화면이 깨지지 않는지 확인만 한다.
2. **출시는 1.1.0 한 번에.** 1~5단계를 모두 끝낸 뒤 한 번의 앱 업데이트. 중간 OTA로 디자인을 내보내지 않는다.
3. **"관심 없음"은 영구.** 300개 상한을 넘으면 최근 숨김부터 서버에 보낸다(오래된 숨김은 드물게 재노출 가능, 감수).
4. ~~친구 메모는 LLM 작성~~ → **엔지니어링 검토(D3)에서 규칙 기반으로 변경.** 50장 중 LLM 이유는 10~20장뿐이고(미리보기 10장·phase2는 템플릿), LLM 출력 증가가 순위 단계를 1.5~3초 늦추기 때문. 모든 카드에 즉시 붙는다.

## NOT in scope (검토에서 명시적으로 미룸)
- 웹(PWA) 화면 반영 — 1.1.0 이후 별도 PR (TODOS.md "Night Pool — 웹(PWA) 반영")
- "관심 없음" 계정 동기화 — 계정 도입 때 (TODOS.md)
- AI 개인화 친구 메모 — 규칙 기반으로 출시, 표본 부족으로 TODO도 남기지 않음 (D3)
- 정보 구조·탭 구성 변경, 로고 마크·앱 아이콘, Android

## What already exists (재사용)
| 기존 코드 | 이 계획에서 |
|---|---|
| `@neq/design` 공유 토큰 (`tokens.ts`·`tokens.css`) | 값 교체 + 다크·라이트 두 벌, 네이티브 변환층은 `apps/native/lib/tokens.ts` |
| `ActionBar` `savePulling`(끌면 1.05배) | 1.14배 + 젤리 프레스로 확장, 새로 만들지 않음 |
| `app.json` `expo-font` 플러그인 | `fonts` 배열만 추가해 빌드 내장 |
| `runtimeVersion: appVersion` | 1.1.0 으로 올리면 옛 앱에 새 JS 미배포 — 묶음 출시와 일치 |
| `lib/store.ts` `addRecHistory`·`getActiveExcludeIds` | 같은 저장 패턴으로 `hiddenKeys` 추가, 7일 기록과는 분리 |
| Appium 회귀 스펙 (탭 라벨 4종 참조) | 라벨 유지, 새 스펙 2개만 추가 |

## Failure modes
| 새 경로 | 현실적 실패 | 테스트 | 처리 | 사용자에게 |
|---|---|---|---|---|
| DynamicColorIOS 변환층 | svg·Reanimated 에서 동적 색 미지원 → 라이트에서 엉뚱한 색 | 0단계 스파이크 + 라이트 E2E 스크린샷 | 안 되는 곳만 `useColorScheme` 스타일 | 보임(검수로 차단) |
| 폰트 빌드 내장 | 파일명·PostScript 이름 불일치로 시스템 폰트 대체 | 옛 키 삭제 타입 검사 + 시뮬 확인 | — | 조용함 → 타입 검사·E2E 스크린샷으로 차단 |
| 위 스와이프 판정 | 대각선 끌기가 저장/숨김으로 오인 | `swipe-classify` 경계 테스트 + 회귀 | 방향 잠금 10px | 되돌리기 토스트로 복구 가능 |
| hiddenKeys 서버 필터 | 특정 경로(폴백 등)에서 누출 | 경로별 누출 테스트 | 내보내기 직전 단일 지점 | — |
| hiddenKeys 앱 필터 | 인기작·큐 경로 누출 | `hidden-filter.test.ts` | 화면 공통 지점 | — |
| 숨김 저장 | 상한 초과로 오래된 숨김 탈락 | 상한 테스트 | 최근 우선 | 드물게 재노출(감수) |
| 글래스 | iOS 26 미만·투명도 줄이기에서 미렌더 | iOS 18 시뮬 수동 + 설정 확인 | 불투명 대체 | 보임 |
| 글래스 성능 | 구형 기기 스와이프 끊김 | 0단계 Instruments 측정 | 칩 줄 불투명 전환 | 보임(측정으로 차단) |
| 친구 메모 | 장르 없는 작품에 어색한 문구 | 기본값 테스트 | 기본 문구 또는 생략 | — |

**Critical gap: 0** (조용히 실패하면서 테스트·처리 모두 없는 경로 없음)

## Worktree 병렬화
| 작업 | 모듈 | 의존 |
|---|---|---|
| PR-S 서버 숨김 | `apps/web/src/app/api/recommend`, `apps/web/src/lib/recommend*` | — |
| 친구 메모 규칙 | `packages/core` | — |
| 0~4단계 디자인 | `packages/design`, `apps/native/{lib,components,app}` | 0 → 1 → 2 → 3 → 4 순차 |
| 5단계 제스처·숨김 앱 쪽 | `apps/native/app/index.tsx`, `apps/native/lib/store.ts` | PR-S 계약, 2단계 |

- Lane A: PR-S (독립, 먼저 main 배포) · Lane B: 메모 규칙 (독립) · Lane C: 0→1→2→3→4→5 (순차, 같은 모듈)
- A·B를 C와 병렬로 시작 → A 병합·배포 → C 5단계에서 B 결과 연결
- 충돌 주의: B와 C 모두 `packages/core` 타입을 건드리면 `Recommendation` 정의에서 충돌 → 메모는 타입을 바꾸지 않는 순수 함수로 유지

## Implementation Tasks
- [ ] **T1 (P1, human: ~4h / CC: ~30min)** — server — PR-S: `hiddenKeys` 검증 + 내보내기 직전 필터 + 경로별 누출 테스트
  - Surfaced by: 구조 D4, 테스트 D7, 교차 X1 — route.ts:75 숫자 전용 excludeIds·영화/드라마 id 충돌
  - Files: `apps/web/src/app/api/recommend/route.ts`, `apps/web/src/lib/recommend.ts`, `apps/web/src/lib/__tests__/hidden-keys-filter.test.ts`
  - Verify: `cd apps/web && npx vitest run` + Preview 에서 hiddenKeys 요청 확인
- [ ] **T2 (P1, human: ~2h / CC: ~15min)** — native — 폰트 빌드 내장 + 옛 폰트 키 삭제
  - Surfaced by: 구조 D2, 교차 X5 — _layout.tsx:105 런타임 로딩·displayItalic 잔여 참조
  - Files: `apps/native/app.json`, `apps/native/assets/fonts/*`, `packages/design/src/tokens.ts`, 폰트 참조 컴포넌트
  - Verify: `tsc` 0 오류, 시뮬 실행 직후 글자 깜빡임 없음
- [ ] **T3 (P1, human: ~1d / CC: ~1h)** — design tokens — `accent*` 삭제·용도별 치환 117곳 + 네이티브 변환층
  - Surfaced by: 코드 품질 D5, 교차 X4
  - Files: `packages/design/src/tokens.ts`, `apps/native/lib/tokens.ts`, 네이티브 컴포넌트 44파일
  - Verify: `tsc` 0 오류, 다크·라이트 스크린샷
- [ ] **T4 (P1, human: ~3h / CC: ~20min)** — design tokens — ts↔css 일치·대비 테스트 + 웹 옛 색 고정
  - Surfaced by: 코드 품질 D6, 교차 X1
  - Files: `packages/design/src/__tests__/tokens.test.ts`, `packages/design/src/tokens-quiet-ink.css`, `apps/web/src/app/globals.css`
  - Verify: 테스트 통과 + 웹 화면 변화 0
- [ ] **T5 (P1, human: ~3h / CC: ~20min)** — native — 앱 쪽 숨김 필터 + 초기화 포함
  - Surfaced by: 교차 X2·X3 — api.ts:117 trending, index.tsx:1359 큐, store.ts:667 초기화
  - Files: `apps/native/lib/store.ts`, 카드 목록 공통 지점, `apps/native/lib/__tests__/hidden-filter.test.ts`
  - Verify: 단위 테스트 + E2E ①
- [ ] **T6 (P1, human: ~1d / CC: ~1.5h)** — native E2E — 새 스펙 2개(숨김 흐름, 라이트 진입)
  - Surfaced by: 테스트 D8
  - Files: `apps/native/e2e/not-interested-*.test.ts`, `apps/native/e2e/light-mode-*.test.ts`
  - Verify: 시뮬에서 통과 + 기존 회귀 스펙 통과
- [ ] **T7 (P2, human: ~4h / CC: ~30min)** — native glass — 줄 단위 GlassContainer + Instruments 60fps 측정
  - Surfaced by: 성능 D9
  - Files: `apps/native/components/GlassSurface.tsx`, Discover 화면
  - Verify: 최소 지원 기기 스와이프 중 60fps
- [ ] **T8 (P2, human: ~1d / CC: ~1h)** — core — `friendMemo()` 규칙 + 표 기반 테스트
  - Surfaced by: 구조 D3, 교차 X5
  - Files: `packages/core/src/memo.ts`, `packages/core/src/__tests__/memo.test.ts`
  - Verify: 테스트 통과, 실제 추천 50장 샘플 길이·문구 검토
- [ ] **T9 (P2, human: ~1h / CC: ~10min)** — native — 상태 표시줄 밝기 연동
  - Surfaced by: 교차 X4 — _layout.tsx:179 고정 밝은 글자
  - Files: `apps/native/app/_layout.tsx`
  - Verify: 라이트 모드 상단 시간·배터리 보임

## GSTACK REVIEW REPORT

| Review | Runs | Status | Findings |
|---|---|---|---|
| Step 0 범위 | 1 | 범위 유지(A) | 8개 파일 초과 — 디자인 교체라 불가피, 라이트 비용은 0단계에서 재판단 |
| 1. 구조 | 1 | 반영 | 3건 (D2 폰트 내장, D3 메모 규칙 기반, D4 hiddenKeys 전용 필드) |
| 2. 코드 품질 | 1 | 반영 | 2건 (D5 accent 이름 삭제, D6 토큰 일치·대비 테스트) |
| 3. 테스트 | 1 | 반영 | 17개 경로 GAP → 전부 계획에 테스트 추가, 회귀 2, E2E 4 (D7 단일 필터 지점, D8 E2E 2개) |
| 4. 성능 | 1 | 반영 | 1건 (D9 글래스 묶음 + 측정) |
| Outside voice | 1 (codex) | 반영 | 6건 → 교차 결정 5건 (X1 배포 분리·웹 고정, X2 앱 필터, X3 기기 기준·초기화, X4 네이티브 변환층·상태표시줄, X5 메모 앱 계산·옛 폰트 키 삭제) |
| TODOS.md | — | 2건 추가 | 웹 반영, 계정 동기화 (AI 메모는 제외) |

- Failure modes: critical gap 0
- Parallelization: 3 lanes (A·B 병렬, C 순차)
- Lake score: 10/11 (X3 은 서버 저장 대신 기기 기준 선택)

**VERDICT:** 계획 확정 — 0단계 스파이크(라이트 변환층·글래스 성능·탭바 4칸) 결과에 따라 3·4단계 세부만 조정. 착수 순서는 PR-S(T1)와 0단계를 병렬로.

NO UNRESOLVED DECISIONS

## 에이전트 결정 기록

2026-11-27 인수 이후 에이전트가 DESIGN.md·이 계획을 기준으로 정한 세부. 한 줄 이유 포함.

| 날짜 | 결정 | 이유 |
|---|---|---|
| 2026-11-27 | 1단계는 OTA 불가로 표기 정정 | 폰트를 `expo-font` 플러그인으로 빌드에 내장(D2) → 네이티브 빌드 필요. 출시는 어차피 1.1.0 한 번(결정 2)이라 일정 영향 없음 |
| 2026-11-27 | 보조 토큰 추가: `borderSubtle` #183539 / 라이트 #CFE3E1, `borderStrong` #335A60 / #98BAB7, `aquaDim`·`aquaBorder`·`limeDim` | 옛 `accent*` 삭제 후 테두리·옅은 채움 용도가 남아 있었음. DESIGN.md 팔레트 사이 값으로 보간 |
| 2026-11-27 | `info` = aqua, `success` = lime, 라이트 scrim = rgba(15,42,47,…) | 상태색을 새 팔레트 밖에서 늘리지 않음. scrim 은 라이트 글자색 기반이라 회색 얼룩 없음 |
| 2026-11-27 | 기본 글꼴은 공용 `components/Text.tsx` 래퍼(39파일 전환) + eslint `no-restricted-imports` 로 RN `Text` 직접 import 차단 | 전역 defaultProps 패치보다 명시적이고, lint 가 누락을 빌드 전에 잡음 |
| 2026-11-27 | motion(jelly·sheet) 은 radius 와 별도 객체로 토큰에 둠 | 2단계 `JellyPressable` 이 바로 가져다 쓰도록. 값은 DESIGN.md 그대로 |
| 2026-11-27 | 토큰 테스트는 web vitest include 에 추가해 실행 | `packages/design` 에 자체 러너가 없음. 새 러너 대신 기존 CI 경로 재사용 |
| 2026-11-27 | Reanimated 색 가드 테스트 `apps/native/lib/__tests__/reanimated-colors.test.ts` 추가 | 0단계에서 `useAnimatedStyle` 동적색이 조용히 사라짐을 확인 → 정적 검사로 재발 차단 |
| 2026-11-27 | 1단계 완료 판정 | tsc 네이티브·웹 0, vitest 네이티브 43/43·웹 611/611, 시뮬(iPhone 17 Pro) 다크·라이트 전환·재실행 크래시 0. 남은 옛 색(온보딩 갈색 글로우·금색 Lottie, 라이트 카드 흐린 글자, 스플래시 #12110E, 상태표시줄 고정)은 2·3단계 범위 |
| 2026-11-27 | 친구 메모(T8) `bininthehood/night-pool-memo`(d7bcec4) 를 이 브랜치에 병합만, 화면 연결은 5단계 | packages/core 순수 함수뿐이라 충돌 없음. 스티커 UI 는 위 스와이프와 같은 단계에서 붙임 |
| 2026-11-27 | `JellyPressable` 은 바깥 `Animated.View`(transform 만) + 안쪽 `Pressable`(style·색) 구조, 바깥 배치는 `containerStyle` | 호출부 StyleSheet 의 DynamicColorIOS 가 Animated.* 정적 style 에 들어가면 크래시(0단계) — 구조로 원천 차단 |
| 2026-11-27 | 젤리 프레스는 햅틱을 울리지 않음 | 기존 onPress 들이 이미 햅틱을 내므로 이중 발화(DESIGN.md 연속 발화 금지) 방지 |
| 2026-11-27 | 공용 `Chip`(알약 32·hitSlop 6=44·선택 라임)·`Button`(primary/secondary/ghost) 신설, 유리 전에는 raised + 1px border | DESIGN.md "iOS 26 미만 대체" 모양과 같아 4단계에서 `GlassSurface` 로 감싸기만 하면 됨 |
| 2026-11-27 | Discover: 헤더(워드마크)는 카드 위에 띄우지 않고, 칩 줄·큐 바·액션바·케밥만 카드 위 오버레이 | 워드마크를 포스터 위에 올리면 대비가 흔들리고 워드마크 여백 규칙을 못 지킴. 계획 2단계 문구("액션바·칩을 카드 위로") 범위 그대로 |
| 2026-11-27 | 카드 위 글자·뱃지는 테마 무관 밝은 값(`palette.dark`) + 청록 잉크 받침 rgba(4,20,24,…) | 포스터 하단 잉크는 라이트에서도 어두움 → 라이트 카드 흐린 글자(1단계 잔여) 중 카드 부분은 여기서 해소 |
| 2026-11-27 | 카드 제목 34 는 `numberOfLines={2}` | DESIGN.md 3xl 그대로 두고 긴 제목이 정보 영역을 밀어 올리지 않게 |
| 2026-11-27 | 저장 버튼 끌기 비례 확대(최대 1.14)는 5단계로 | 위 스와이프와 같은 Pan 수정에서 dragY 를 넘겨야 함. 지금은 기존 1.05 유지 |
| 2026-11-27 | 토스트는 상단 44 로 이동, 유리 전까지 불투명 raised | DESIGN.md States. 하단 토스트가 액션바·탭바와 겹치던 문제도 함께 사라짐 |
| 2026-11-27 | 영문 섹션 접두("Synopsis ·", "Cast ·", "RECENT ·", "Library ·", "Channels ·", "NAME ·", "CURATED · NEQ,")는 한글만 남기고 제거 | DESIGN.md 영문 마케팅 카피 금지 + 한글 uppercase·넓은 자간 금지. 섹션 라벨은 SUIT 600 13 textSecondary 로 통일 |
| 2026-11-27 | 10px 이하 허용은 영문·숫자 전용 Recursive 2곳만(관련작 'POSTER · N/A', 월 스크러버 연도) | anti-slop #8 예외 조건 그대로 |
| 2026-11-27 | 이유 박스(borderLeft 인용)는 raised 면 radius 14 로 | anti-slop #6. Quiet Ink 예외 2 는 Night Pool 에서 폐기 |
| 2026-11-27 | 저장 그리드 비대칭은 "가운데 열 14px 내림"으로 바꾸고 높이 변주(1.6배) 폐기 | DESIGN.md Layout 정의 그대로, 포스터 2:3 유지 |
| 2026-11-27 | 프로필 분포 막대: 1위 아쿠아, 나머지 `borderStrong`/`textMuted` | 금색·보라·코랄 하드코딩은 팔레트 밖 + 막대마다 라임이면 라임 3개 초과 |
| 2026-11-27 | 빈 상태(저장·큐)에 아이콘 48 + "발견하러 가기" secondary CTA 추가 | DESIGN.md States Empty 구조. 라임 아님(주요 CTA 아님) |
| 2026-11-27 | 흡수 Lottie 는 이미지 레이어라 `colorFilters` 불가 → 레이어 PNG 를 sharp 로 아쿠아 재색칠한 다크·라이트 JSON 두 벌, 금색 원본 삭제 | 워드마크 색별 PNG 를 새로 굽지 않는다는 규칙의 취지(형태 동일, 색만)를 지키면서 Lottie 가 tint 를 못 받는 제약 우회 |
| 2026-11-27 | 온보딩 Welcome 세리프 이탤릭 heading PNG → SUIT 900 텍스트, 갈색 vignette·앰버 glow 제거(글로우 대체 없음) | 세리프는 워드마크에만, 워드마크 글로우 금지 |
| 2026-11-27 | 스플래시: 콤마 아쿠아·투명 바탕 + 배경 #071B20 (다크 고정) | 라이트 스플래시는 3단계. ios/ 가 gitignore 라 실제 반영은 prebuild·네이티브 빌드 후 |
| 2026-11-27 | 온보딩 완료 화면 pulse halo 라임 → 아쿠아 | 대기·안내는 아쿠아 역할, 라임은 행동 |
| 2026-11-27 | 2단계 완료 판정 | tsc 네이티브·웹 0, vitest 네이티브 43/43·웹+core+design 694/694, Appium `regression-2026-05-21` 12/12(시뮬 iPhone 17 Pro iOS 26.5), 화면별 다크 스크린샷 확인. 3단계로 넘김: 상태표시줄 밝기 연동, 라이트 스플래시, 라이트 키보드·흐린 글자 점검, 밝은 바탕 라임 테두리(프로필 OTT 선택 링·장르 칩 등 라임 border) |
| 2026-11-27 | 상태표시줄 `style="auto"`(시스템 밝기 연동), 상세 시트는 포스터 히어로 위에서만 `light` 고정(스크롤로 히어로를 지나면 auto) | T9. 라이트에서 상세 히어로(어두운 포스터) 위 시간·배터리가 안 보였음 |
| 2026-11-27 | `textMeta` 토큰 신설(다크 #74918F · 라이트 #4F6D73) — 13px 이하 메타·캡션 63곳을 textMuted → textMeta. textMuted 는 큰 글리프·아이콘·placeholder·비활성 라벨에만 남김 | 라이트 textMuted 3.6 은 큰 글자·힌트 전용 규칙. 다크 textMuted 도 surface 위 4.49 라 다크 값도 아주 조금 밝힘 |
| 2026-11-27 | 라임 테두리: 채움 없는 링(OTT 행 선택, 저장됨 CTA)·작은 체크 원은 `limeText`, 라임 채움 칩·버튼은 테두리도 `lime` | 밝은 바탕 위 라임 선은 1.1:1 로 안 보임. 채움 면은 색상 차로 구분되고 올리브 외곽선은 무거워 보여 제외 |
| 2026-11-27 | 라이트 `aquaText` #007B72 → #00716A, 워드마크는 새 `wordmark` 토큰(#58DCCB / #007B72)으로 분리 | 옅은 아쿠아 면(검색 제안 칩·선택 칩·탭 캡슐) 위 4.1 → 4.6. 워드마크 색은 사용자 결정이라 그대로 고정. DESIGN.md 표·Decisions Log 반영 |
| 2026-11-27 | 어두운 잉크·scrim 위 글자는 `palette.dark` 고정: 저장 그리드 카드 라벨, 상세 히어로 뱃지, 시청 리포트 오버레이, 취향 고르기 포스터 라벨, 튜토리얼 전체 | overlay 토큰은 라이트에서도 어두운 잉크(1단계 결정) → 라이트 글자색이면 어두운 위 어두운 글자 |
| 2026-11-27 | 프로필 분포 막대 1위 `aqua` → `aquaText` | 라이트 흰 트랙 위 aqua 1.6:1, 그래픽 3:1 미달. 다크는 같은 값 |
| 2026-11-27 | 하드코딩 정리: 페르소나 모달 backdrop rgba(0,0,0,.6) → `overlay`, 포스터 라벨 받침 검정 → 청록 잉크. OTT 브랜드색 위 흰 글자·Icons 기본값 '#000'(항상 color 전달)·카드 잉크는 유지 | 테마 무관이 맞는 값만 남김 |
| 2026-11-27 | 라이트 스플래시: `ios.splash` 기본 = 민트 #EAF6F5 + 콤마 #007B72(splash-icon-light.png, 알파 재색칠), `dark` = 기존. 최상위 splash(Android·레거시)는 다크 유지 | ios/ 가 gitignore 라 반영은 prebuild·네이티브 빌드(4단계 빌드에 같이) 후. `expo config` 로 설정 반영만 확인 |
| 2026-11-27 | 라이트 진입 E2E `e2e/light-mode-2026-11-27.test.ts` 추가 + `wdio.conf.ts` 에 `IOS_SIM_UDID`·`IOS_SIM_VERSION` env 덮어쓰기 | T6 ②. 자동 판정은 RedBox·Invalid color 없음 + 탭 라벨 4종, 색은 스크린샷 검수. 부팅 시뮬 udid 가 conf 고정값과 달라 env 로 받음 |
| 2026-11-27 | 3단계 완료 판정 | tsc 네이티브·웹 0, vitest 네이티브 43/43·웹(+core+design) 705/705·core 116/116, Appium `regression-2026-05-21` 12/12 · `light-mode` 2/2(iPhone 17 Pro iOS 26.5). 발견·상세·큐·저장·검색·프로필·온보딩(Welcome·이름·장르·취향) 다크·라이트 스크린샷 확인. 4단계로 넘김: 라이트 유리 틴트(DESIGN.md 라이트 값), 다크 raised 위 작은 글자(textMeta 3.9), 라이트 스플래시 실기기 확인 |
| 2026-11-27 | `GlassSurface` 는 감싸는 컴포넌트가 아니라 누르는 요소 안 첫 자식으로 까는 배경 층(absoluteFill) + `GlassGroup`(GlassContainer) 두 개만 | JellyPressable·Pressable 구조를 그대로 두고 배경만 바꿈. 호출부 변경이 한 줄씩 |
| 2026-11-27 | 유리 판정 = `isLiquidGlassAvailable() && isGlassEffectAPIAvailable()` && 투명도 줄이기 꺼짐. 투명도 줄이기면 대체(불투명 raised + 1px border)로 | DESIGN.md "가용성은 API 로". 시스템 유리의 자동 보정보다 대비가 확실. 구독은 앱 전체 1회(마운트마다 깜빡임 방지) |
| 2026-11-27 | 대체 강제 스위치 `EXPO_PUBLIC_GLASS_FALLBACK=1` | 시뮬 런타임이 iOS 26.x 뿐 — iOS 26 미만 화면을 이 분기로 확인 |
| 2026-11-27 | 유리 조상에 opacity 금지: 토스트 등장은 위에서 미끄러지기(transform)로, 비활성(처음으로·칩·상세 이전/다음)은 아이콘·글자만 흐리게 | 부모 opacity 0 이면 유리가 안 그려짐(DESIGN.md 구현 메모) |
| 2026-11-27 | 유리 면은 그림자 끔(저장 버튼 idle·토스트) | 투명 면 그림자는 매 프레임 오프스크린 렌더 — 스와이프 중 비용 |
| 2026-11-27 | 유리 적용처: 발견 칩 줄·케밥·액션바(저장 idle 포함)·큐 바, 상세 시트 헤더 버튼(히어로 위), 토스트, 저장 화면 작품 시트(반만 여는 시트), 탭바. 발견 헤더 프로필 버튼·필터 드롭다운·필터 시트(78% 목록)·검색 시트(90%)는 불투명 유지 | 발견 유리 묶음 = 칩 줄(또는 큐 바)·케밥·액션바·탭바 4개(D9). 드롭다운은 유리 칩 위에 겹쳐 유리 위 유리. 긴 목록 시트는 본문 규칙 |
| 2026-11-27 | 유리 위 글자: 탭 라벨 11 → 13·비활성도 textPrimary, 칩 쉐브론 textPrimary, 토스트 보조 11 textSecondary → 13 SUIT 600 textPrimary(주 문구 800), 큐 바 카운트 13 textPrimary, 작품 시트 제목·취소 textPrimary | DESIGN.md "유리 위 글자: text 색, 13 이상, 600 이상" |
| 2026-11-27 | 탭바 = 기존 JS `Tabs` + `tabBarBackground` 유리, absolute 떠 있는 알약(높이 64, 좌우 16, 아래 = 안전영역−10). 화면들은 `lib/tab-bar` `TAB_BAR_SPACE` 만큼 비킴(발견 카드 정보·액션바, 큐·저장·프로필 스크롤 끝) | 검색 tabPress preventDefault·탭 라벨 4종·lazy 설정을 그대로 유지. 카드가 탭바 뒤까지 내려가 "카드 위 유리"(DESIGN.md Layout) |
| 2026-11-27 | `TAB_BAR_SPACE` 는 `initialWindowMetrics` 로 시작 시 고정 | 세로 고정 앱. StyleSheet 상수로 쓸 수 있어 카드·스켈레톤 수정이 상수 하나 |
| 2026-11-27 | 라이트 유리 틴트 `rgba(234,246,245,0.92)` (DESIGN.md 값 흰색 0.55 에서 변경), 테두리는 그대로. 토큰 `glassTint`·`glassBorder` 신설(ts·css) | 흰색 0.55·민트 0.80 은 어두운 포스터 위에서 회색으로 탁해짐(3단계 이관 건, 시뮬 스크린샷 비교). 민트 0.92 는 검은 포스터 위에서도 민트 유지 |
| 2026-11-27 | 다크 `textMeta` #74918F → #82A09E (raised 3.9 → 4.7, bg 6.3, surface 5.7). 토큰 테스트에 raised 쌍 추가 | 3단계 이관 건. textSecondary(#A9C2C0)보다는 낮게 유지해 위계 보존 |
| 2026-11-27 | app.json `version` 1.0.4 → 1.1.0 (buildNumber 48 유지 — production 프로필 autoIncrement) | 계획 결정 2(1.1.0 묶음). runtimeVersion appVersion → 1.1.0 이라 main 의 1.0.4 OTA 가 이 빌드에 섞이지 않음 |
| 2026-11-27 | 4단계 완료 판정 | tsc 네이티브·웹 0, vitest 네이티브 43/43·웹(+core+design) 705/705·core 116/116, Appium `regression-2026-05-21` 12/12 · `light-mode` 2/2 (iPhone 17 Pro iOS 26.5, 새 dev 빌드). 발견·큐 덱·상세·큐·저장(+작품 시트)·검색·프로필·토스트 다크·라이트, 대체 표현(강제 분기) 다크·라이트, 투명도 줄이기 on → 대체/off → 유리 확인. 5단계로 넘김: 저장 버튼 끌기 1.14배, 위 스와이프·스티커 |
| 2026-11-27 | 위 스와이프 임계 100px(튕김은 800px/s + 60px), 좌·아래는 기존 70px 유지, 우는 진행률 0.3 유지 | 계획 5단계 "위 100". DESIGN.md 터치 임계(수평 80·세로 100)와 다르지만 좌·아래를 바꾸면 기존 회귀 스펙·손에 익은 감도가 바뀜. 숨기기는 되돌릴 수 있어도 저장보다 보수적으로 |
| 2026-11-27 | 방향 잠금 = 처음 10px 움직인 축 고정(`lib/swipe-classify.ts` `lockAxis`), 10px 전에 끝나면 큰 축(동률 세로 — 기존 규칙) | DESIGN.md "방향 잠금: 첫 10px". 매 프레임 큰 축 판정은 대각선 끌기가 끝에서 저장/숨김으로 바뀌는 오인 경로(계획 Failure modes) |
| 2026-11-27 | 판정을 순수 함수 `classifySwipe` 로 옮기고 index.tsx 는 결과(next/prev/save/hide/none)만 분기. 경계·회귀 테스트 `swipe-classify.test.ts` 13개 | 계획 5단계 테스트 항목. 99/100·70/71·30px 튕김·대각선·탭 크기 경계 |
| 2026-11-27 | 위로 끄는 동안 카드는 올라가지 않고 최대 0.95 로 줄어듦 + 스티커. 판정 후 220ms ease-in 으로 0.6·어둡게(#041418 0.7)·끝 40% 에서 사라짐, 아래로 40px 가라앉음 | 카드를 올리면 카드 위 친구 메모가 고정된 케밥 밑으로 들어감(시뮬 확인). RN 에 흑백 필터가 없어 계획대로 어둡게만 |
| 2026-11-27 | 아래 끌기 "찜!" 라임 스티커도 함께 붙임 (위 "관심 없음" 청록 반투명 + 아쿠아 테두리), 둘 다 -6°·0.6→1.1·reduced-motion 이면 스케일 없음, VoiceOver 에서 숨김 | DESIGN.md Motion 이 두 스티커를 한 규칙으로 정의. 같은 컴포넌트라 추가 비용 0. 라임 3개 규칙의 "드래그 중 스티커" 예외 |
| 2026-11-27 | 숨김 필터는 덱 파생 한 곳(`filteredRecs` = 별점 필터 뒤 `filterHidden`, 큐는 `filterHidden(mixDeck)`). 현재 카드를 숨기면 같은 topIdx 에 다음 카드가 와서 따로 넘기지 않음 | 계획 X2 "화면에 카드를 올리는 공통 지점". 인기작 대체(`/api/trending`)·관련작·장르 큐·이미 받은 카드·prefetch 모두 이 파생값을 지남. 숨김 0개면 같은 배열 반환 |
| 2026-11-27 | 되돌리기 = 키 제거 + 그 카드를 다시 맨 위(topIdx 재설정), 토스트 "되돌렸어요" | 3초 안에 다른 카드를 넘겼어도 되돌린 작품이 바로 보여야 "되돌리기" 의미가 맞음. DESIGN.md 마이크로카피 |
| 2026-11-27 | `hiddenKeys` 저장: AsyncStorage `neq_hidden_keys`, `{key, hiddenAt}` 최근 순 500개, 중복은 앞으로, 발견 화면 포커스마다 다시 읽음 | 서버 PR #55 `HIDDEN_KEYS_MAX=500`·"앞에서부터" 와 같게. 포커스 재읽기로 프로필 '모든 데이터 초기화' 직후에도 덱이 맞음 |
| 2026-11-27 | 추천 요청 3곳(스트리밍·비스트리밍 폴백·prefetch)에 `hiddenKeys` 추가, `@neq/core` `RecommendRequest.hiddenKeys?: string[]` | 서버 미배포 동안은 필드가 무시되고 앱 필터가 거름. 웹은 아직 안 보냄(6단계) — 타입만 선택 필드라 웹 영향 없음 |
| 2026-11-27 | 상세 시트 "관심 없음" = 하단 CTA 줄 저장 옆 중성 알약(raised + border, SUIT 600 15), 발견 화면만(`onHide` 지정 시), 누르면 시트 닫고 같은 토스트 | DESIGN.md 접근성 "상세 시트에 관심 없음 버튼". 치우는 동작이라 라임·아쿠아 안 씀. 저장 화면 시트에선 저장한 작품을 숨길 이유가 약해 미노출 |
| 2026-11-27 | 숨기기 햅틱 rigid 1회 | DESIGN.md "스와이프 임계 통과 rigid" |
| 2026-11-27 | 저장 버튼 끌기 확대 = dragY 0→100px 비례 최대 1.14배를 worklet 에서 직접, 저장 직후 번쩍 1.15 는 그대로 | DESIGN.md Motion. 기존 1.05 boolean 은 임계 통과 순간에만 바뀌어 "비례" 가 아니었음 |
| 2026-11-27 | 친구 메모 스티커: 카드 우상단 중 케밥(top 60, 44) 바로 아래 top 118·right 16, 라임 채움·SUIT 800 12·-6°·radius 12, `friendMemo()` null 이면 생략, 정보 숨김(몰입) 모드에선 같이 숨김 | 카드 맨 위 오른쪽은 칩 줄·케밥 자리. 테마 무관(포스터 위) 라임/어두운 글자 고정 |
| 2026-11-27 | 분석: `not_interested` {tmdb_id, media_type, title, source: swipe_up·detail_button, action: hide·undo}. 기존 `card_swiped` 에 direction 'up' 값 추가(키 그대로), 옛 `card_not_interested` 이름은 손대지 않음 | 숨기기와 되돌리기를 한 이벤트로 — 순 숨김 = hide − undo. 기존 이름·속성 변경 금지 규칙 |
| 2026-11-27 | 네이티브 `saved_viewed` {saved_count, has_saved_items} — 저장 탭 포커스마다 1회 | 웹 saved/page.tsx 는 페이지 진입마다 1회. 네이티브 탭은 미리 마운트돼 있어 포커스가 "여는 순간" |
| 2026-11-27 | 네이티브 `card_viewed` (웹과 같은 속성 tmdb_id·title·source·stack_index·total_loaded·providers_count·saved), (tmdbId, 위치) 바뀔 때 1회, 큐 덱은 source 'mix_deck' | PostHog 확인: 네이티브 전 기간 0건 → 주지표(첫 세션 저장률) 분모. 웹과 같은 중복 방지 키 |
| 2026-11-27 | 모든 이벤트에 `$app_version`·`$app_build` — PostHog `customAppProperties` 로 `Constants.expoConfig` 의 version·ios.buildNumber 보강 | SDK 는 expo-application(네이티브 모듈, 미설치)이 있을 때만 채움. EAS production autoIncrement + appVersionSource local 이라 빌드에 내장되는 app.json 값 = 실제 빌드 번호 |
| 2026-11-27 | 내부 표시 = 슈퍼 속성 `is_internal_build: true` (`register`), dev 빌드(`__DEV__`)만. 스토어 빌드는 미설정 | 네이티브 익명 사용자는 사람 프로필이 없어 사람 속성이 저장 안 됨(코디네이터 확인). **TestFlight 는 표시 못 함**: TestFlight 와 스토어가 같은 production 바이너리라 빌드 env 로 못 가르고, JS 로는 판별 API 가 없음. 방법이 필요하면 ① 로컬 Expo 모듈(Swift ~15줄)로 `Bundle.main.appStoreReceiptURL.lastPathComponent == "sandboxReceipt"` 확인 — 네이티브 코드 추가·새 빌드, iOS 18 에서 API deprecated 지만 동작 ② PostHog 에서 제임스 기기 distinct_id 로 거르기. 지금은 미적용 |
| 2026-11-27 | `first_open` {platform} — 설치 후 첫 실행 1회(AsyncStorage `neq_first_open_tracked`, 데이터 초기화에도 유지). 1.1.0 으로 업데이트한 기존 사용자(온보딩 완료 또는 저장 있음)는 보내지 않음. `captureAppLifecycleEvents` 는 안 켬 | SDK "Application Installed" 는 이전 버전에서 lifecycle 기록이 없던 기존 사용자도 설치로 셈 → 업데이트 첫날 신규가 부풀려짐. `app_open` 과 이름이 겹치지 않는 별도 이벤트. 한계: 온보딩 전 이탈했던 기존 사용자는 신규로 셈 |
| 2026-11-27 | `save_failed` {reason: storage_write, error_name, tmdb_id} — `toggleSaved` 쓰기 실패 한 곳(발견·상세 공통 경로). 발견은 오류 토스트 "저장하지 못했어요" 후 카드 제자리, `card_saved` 는 저장 성공 뒤에 발사하도록 순서만 바꿈 | 읽기 실패는 safeGet 이 빈 값으로 삼켜 실패 지점이 쓰기뿐. 예전엔 쓰기가 실패해도 card_saved 가 먼저 나가 저장률이 부풀 수 있었음(이름·속성은 그대로) |
| 2026-11-27 | 세션 리플레이 켬: `posthog-react-native-session-replay` 1.6.0(PostHog iOS 3.58.3, peer react·react-native *, iOS 13+ — SDK 54/RN 0.81 pod install·Release 빌드 확인). `maskAllTextInputs`·`maskAllImages`·`maskAllSandboxedViews` true(기본값 명시), `captureLog` false, `captureNetworkTelemetry` true, `throttleDelayMs` 1000(기본), `sampleRate` = `EXPO_PUBLIC_POSTHOG_REPLAY_SAMPLE_RATE`, 기본 스토어·TestFlight 1.0 / dev 0 | 실트래픽 일 1~3 명(표본 하한 메모리)이라 샘플을 버리면 볼 세션이 없음. 트래픽이 늘면 env 로 낮춤(코드 변경 없이 새 빌드). 콘솔 로그는 dev 에서 작품 제목 등 track 페이로드가 찍혀 끔. dev 0 은 시뮬 기록이 섞이지 않게. PostHog 프로젝트 스위치는 안 건드림 |
| 2026-11-27 | 성능: 튜토리얼 밖에서는 `isDragging` state 를 안 바꿈(터치 시작·끝마다 발견 화면 전체 재렌더 2회 제거), SwipeCard `CardInner` memo, 다음에 쌓일 카드(top+3~+5) 포스터 메모리 prefetch | 결과·원인 분석은 아래 "5단계 결과" |
| 2026-11-27 | 5단계 완료 판정 | 아래 "5단계 결과". 계측 추가(card_viewed·saved_viewed·not_interested·first_open·save_failed·앱 버전·is_internal_build·세션 리플레이)는 코디네이터 요청 반영. 남은 것: PR #55 배포, 실기기 끊김 확인, TestFlight 내부 표시 방법 결정 |
| 2026-11-27 | (1.1.0(49) 피드백) 유리 평평함 원인 = 틴트. EAS 이미지는 원인 아님 — `eas.json` 에 `ios.image` 추가 안 함 | 빌드 49 로그(`eas build:view` → 로그 파일): `macos-sequoia-15.6-xcode-26.0`, Xcode 26.0 (17A324), iPhoneOS26.0.sdk. EAS 문서도 SDK 54 기본(`sdk-54`/`auto`) = Xcode 26.0. 유리는 켜져 있었고 다크 0.40·라이트 0.92 틴트가 굴절을 덮어 불투명 면처럼 보였음 |
| 2026-11-27 | 유리 틴트 다크 0.40→0.15·테두리 0.18→0.24, 라이트 0.92→0.80 (ts·css·DESIGN.md) | 시뮬 비교: 다크 0.15 에서 뒤 포스터 색·글자가 굴절돼 비침, 칩 글자 대비 유지. 라이트 0.60 은 어두운 포스터 위 회색, 0.80 은 민트 유지 + 굴절·림 보임 |
| 2026-11-27 | PostHog 슈퍼 속성 `glass_available`(isLiquidGlassAvailable 원값) + `reduce_transparency`, iOS 매 실행 `register` | 다음 빌드에서 실제로 켜졌는지·투명도 줄이기로 대체 면인지 이벤트로 확인. 슈퍼 속성이라 OS 업데이트·설정 변경도 따라감 |
| 2026-11-27 | 탭 아이콘 정렬: 탭 버튼 `flex 1 + alignSelf stretch + padding 0 + 가운데`, `tabBarIconStyle` 100% | 원인: 라이브러리 기본 버튼(justifyContent flex-start·padding 5·31×28 아이콘 틀)에 48pt 아이콘+라벨이 넘쳐 위로 붙음. 부수 발견: 버튼 너비가 42pt(슬롯 93)뿐이었음 → 터치 영역도 슬롯 전체로. alignSelf 를 빼면 너비 0 → XCUITest 트리에서 탭이 사라짐(E2E 로 확인) |
| 2026-11-27 | 탭 구조: 4번째 슬롯 = 프로필(라벨 '프로필', lazy 기본), 검색 = 각 화면(발견·큐·저장·프로필) 헤더 우상단 '검색 열기' 버튼이 자기 SearchSheet 를 직접 엶. `app/search.tsx`·`lib/search-trigger.ts` 삭제, `search_opened` 는 각 버튼에서 | 제임스 요청(f2f60b7 의 반대). 탭 가로채기가 없어져 트리거 모듈이 필요 없음. 프로필 헤더의 '닫기'는 탭이 됐으니 검색으로. 웹(PWA)은 6단계 범위라 미변경 |
| 2026-11-27 | E2E: `tapTab('검색')` → `tapTab('검색 열기')`(regression·extended), light-mode 는 `tapTab('프로필')`, 탭 라벨 4종 검사 = 발견·큐·저장·프로필 | `tapByLabel('프로필')` 을 쓰는 나머지 스펙은 탭 접근성 라벨이 같아 그대로 동작 |
| 2026-11-27 | 카드 유리 = 정적 "유리 테두리"(림 1.5 + 안쪽 잉크 1 + 위 72px 반사광), `CardInner` 안(이전 카드 오버레이와 동일), 테마 무관. DESIGN.md anti-slop #12 를 "포스터 면" 금지로 좁힘 | 제임스 요청 "카드가 평면". 움직이는 카드 위 `GlassView` 는 매 프레임 뒤를 다시 샘플링하고 2026-06 깜빡임 이력 → 포스터를 덮지 않는 가장 가벼운 방식부터. 프레임 전후 같음(아래 결과) |
| 2026-11-27 | (1.1.0 숏폼식 조작) 정의는 제임스 확정 그대로: 위 = 다음 · 아래 = 이전 · 좌우 = 탭 이동(발견↔큐↔저장, 프로필 제외) · 탭 = 상세 · 더블탭 = 저장만 · 길게 누르기 = 관심 없음. 시제품 스위치 없이 본 구현 | 제임스 확정. 출시 전이라 보호할 사용자가 없고 스위치는 판정·배치·안내·E2E 를 두 벌로 만든다(영향 분석 §7). 되돌릴 길은 커밋 분리 |
| 2026-11-27 | 카드 위치 = UI 스레드 값 `translateY = (덱 인덱스 − pageSV) × 피드 높이 + 끌기`. React `topIdx` 는 마운트 창(이전 1 + 현재 + 다음 3)만 정함. 제스처가 아닌 topIdx 변경(처음으로·되돌리기·새 로드·큐 시작/해제)만 layout effect 에서 pageSV 를 점프 | 영향 분석 §1 pageSV 권고. 인덱스가 덱 기준이라 commit 이 늦어도 위치가 안 바뀜 → 360ms 연속 스와이프 가드·dismissX·이전 카드 오버레이·깜빡임 보정 주석들이 통째로 필요 없어짐 |
| 2026-11-27 | 넘김 = enter 곡선 280ms, 보간 중에 다시 잡으면 그 자리에서 손가락이 이어받고 target 기준으로 다음/이전 판정. 첫 카드 아래·끝 위는 고무줄 0.3배. 끝 +1 까지는 넘어가 "추천을 더 가져오는 중" 로더(기존 동작 유지) | 빠른 연속 튕김을 버리지 않는 것이 숏폼 조작의 핵심(§1). 끝에서 막아 버리면 prefetch 가 비었을 때 피드백이 없음 |
| 2026-11-27 | 임계: 세로·가로 모두 80px 또는 튕김 600px/s + 30px(같은 방향만), 방향 잠금 10px 유지, 더블탭 대기 250ms. 상수는 `lib/swipe-classify.ts` 한 곳(실기기 조정 손잡이) | 영향 분석 §1 값. 세로 100 은 저장·숨김 오조작 방지용이었는데 둘 다 제스처에서 빠짐. 더블탭 대기 = 한 번 탭(상세) 지연이라 실기기에서 200~250 사이로 조정 |
| 2026-11-27 | 저장 = 카드 제자리 + "찜!" 팝(0.6→1.1, 160ms 뒤 420ms 머무름) + 저장 버튼 번쩍 + success 햅틱 1회. 흡수 모션·자동 전진·`measureInWindow` 삭제. 저장 버튼은 저장/취소 토글 유지 | 제임스 확정(저장해도 넘어가지 않음). 햅틱은 DESIGN.md "저장 확정 success 1회"(이전 medium) |
| 2026-11-27 | 관심 없음 메뉴: 길게 누르기·케밥 공통, 큐 중에도 열고 큐 중엔 "큐 시작" 대신 "관심 없음" 만. 가라앉는 동안 뒤 카드를 한 칸 당겨 밑에 깔아(`sinkIdxSV`) commit 뒤 덱 인덱스가 당겨져도 위치 그대로 | 세로 피드에선 카드 뒤가 비어 있어 가라앉으면 빈 화면이 보임. 당김 규칙이 index 기반이라 숨김 commit 과 sink 해제 순서에 상관없이 튐 없음. hiddenKeys·저장소·필터·토스트·되돌리기는 5단계 그대로 |
| 2026-11-27 | `not_interested` source = 'long_press'(협의체 정의) · 'kebab_menu' · 'detail_button' | 정의에 케밥 경로가 없어 long_press 로 섞으면 "길게 누르기 발견율"이 부풀려짐 → 값 하나만 추가(이벤트·키는 그대로) |
| 2026-11-27 | 큐·저장 좌우 = `hooks/useTabSwipe` (activeOffsetX ±20 · failOffsetY ±15, 겹치지 않는 범위). 발견은 카드 Pan 안에서 축 잠금으로 처리, 끌면 카드가 최대 36pt 따라옴. 탭 전환 animation 은 'none' 유지 | 'shift' 는 탭바 누름에도 걸려 2026-05-20 "즉시 전환" 결정을 뒤집음 + 손가락 따라오는 pager 는 네이티브 모듈 필요. 실기기에서 방향감이 부족하면 그때 |
| 2026-11-27 | 첫 사용 안내: TutorialFlow v3·데모 4종·PrevCardOverlay(죽은 코드) 삭제 → 카드 위 힌트 한 줄씩(`components/GestureHint`, 유리 알약, 글자는 터치 통과·닫기만 받음). 순서 위로 넘기기(1번째 카드) → 더블탭 저장(3번째) → 좌우 탭 이동(5번째) → 길게 누르기(7번째), 앞 힌트를 끝내야 다음. 해 보면 완료, 닫기 = skipped | 온보딩 A안 정의. "이후" 시점은 정의가 없어 두 장 간격으로 띄움(같은 손잡이 `HINT_MIN_CARDS`). 힌트 문구 해요체·느낌표 없음 |
| 2026-11-27 | 조작 힌트는 기존 사용자(neq_onboarded)에게도 보임. 저장 뒤 제안·onboarding_variant·first_card_viewed·first_save 는 A안 신규만 | 조작은 모든 사용자에게 바뀌어(1.0.x 아래 = 저장 → 이전) 안내 없이 두면 기존 사용자가 저장하려다 이전 작품으로 감. 기존 사용자 데이터(neq_onboarded·저장·페르소나)는 읽기·쓰기 모두 안 건드림 — 제임스 판단으로 기존 사용자 힌트를 끄려면 `nextHint` 호출 조건 한 줄 |
| 2026-11-27 | 온보딩 A안: 루트 `_layout`·발견의 `router.replace('/onboarding')` 가드 제거, 신규 판정은 `consumeFirstOpen`(neq_onboarded 또는 저장 있음 = 기존) 에서 `neq_onboarding_variant='A'` 기록. 변형·힌트·제안 완료 키는 설치 단위라 '모든 데이터 초기화'에도 남김 | 데이터 마이그레이션 없음 — 새 키만 추가. 초기화한 사람에게 첫 경험을 다시 보이면 신규 지표가 부풀려짐(first_open 과 같은 규칙). 한계: 1.0.x 에서 온보딩 도중 나간 사람은 신규(A)로 셈(first_open 과 동일 한계) |
| 2026-11-27 | 저장 뒤 제안: 첫 저장 직후 OTT 시트(기존 `OnboardingStepOTT` 재사용, 버튼만 '저장하기' prop), 이미 OTT 를 정했으면 안 물음. 저장 3개 뒤 "취향 더 알려 주기" 유리 카드 → 수락하면 기존 `onboarding/taste-survey?from=discover`(끝나면 발견으로). 둘 다 한 번만. 익명 유지 | 온보딩 A안 정의. 프로필은 이미 취향 추가(같은 설문 라우트)·구독 OTT 섹션이 있어 재사용 완료. Welcome·이름·장르 단계는 진입 경로 없이 코드만 남음(삭제는 별도 결정) |
| 2026-11-27 | 계측(협의체 정의 그대로): 슈퍼 속성 `gesture_scheme='shortform_v1'`(전원)·`onboarding_variant='A'`(신규, `registerSuperProps` 로 first_open 전에 등록) · `card_swiped` direction up=다음/down=이전(좌우 없음) · `card_saved` 기존 속성 + `method`(double_tap·button·detail), source 값도 같은 값 · `tab_swiped{from,to}` · `tutorial_step_shown/completed/skipped{step,cards_seen}` · `first_open{platform,app_version}` · `first_card_viewed{ms_since_open,taps_since_open,tmdb_id,source}` · `first_save{ms_since_open,cards_seen,method}` · `ott_prompt_*{saves_count,(providers_count)}` · `taste_prompt_*{saves_count}`. card_viewed 이름·속성 그대로 | 주지표 연속성. 영향 분석이 제안한 card_viewed nav/is_revisit·card_menu_opened 는 정의 밖이라 넣지 않음. taps_since_open = 루트 뷰 onTouchStart 관찰(가로채지 않음) |
| 2026-11-27 | 발견에서 연 상세 시트의 저장도 `card_saved{source:'detail',method:'detail'}` 발사(+ 첫 저장·제안 연결). 1.0.x 에선 상세 저장이 `share_saved` 만이었음 | 협의체 정의의 method 'detail'. 저장 화면·공유 진입 상세는 onSaved 미지정이라 그대로 |
| 2026-11-27 | **1.1.0 지표는 조작 변경(gesture_scheme shortform_v1)과 온보딩 A안을 포함하므로 1.0.4와 직접 비교 시 주석 필요** | `card_swiped down` 뜻 반전, card_saved 에 상세 저장 포함, 첫 실행 화면 없음이 한 빌드에 겹쳐 원인을 나눠 볼 수 없음(실트래픽 일 1~3 명이라 A/B 불가). 버전 비교 보조 지표는 "첫 세션 1회 이상 저장한 사용자 비율" |
| 2026-11-27 | E2E: 헬퍼 `visibleCardId`(page source y 좌표로 보이는 카드)·`swipeFeed`·`swipeTab`·`hideViaLongPress`·`selectedTab`(탭 traits Selected)·`dismissSavePromptIfAny`. not-interested(길게 누르기·케밥·위로 밀기 비숨김)·refresh-race(위 넘김 + 실제 넘어감 확인)·regression(위/아래 복귀·더블탭 비토글·좌우 탭 순서)·swipe-loading(세로 + 본 카드 ≥4 로 거짓 통과 차단) 수정. `swipe-card.test` 삭제(regression 과 중복·가로 전제), `hybrid-onboarding` → `onboarding-a-2026-11-27` 대체(강제 온보딩 걷기는 도달 불가) | 영향 분석 §5. 마지막 id = 맨 위 카드 가정은 세로 피드(덱 순서 렌더)에서 깨짐. iOS 는 testID 가 name 이라 메뉴 항목은 testID 로 찾음 |
| 2026-11-30 | (1.1.0 QA·출시 조건) 발견 더블탭·저장 버튼은 `saveCard`(lib/store) — 저장만(취소 없음), 이미 저장이거나 같은 카드 저장 중이면 아무것도 안 하고 false. `card_saved` 는 그 안에서 새로 저장됐을 때만 1회 | **막는 버그.** `saveCurrent` 가 `toggleSaved` 를 불러서, 빠른 연속 더블탭(두 번째 호출이 첫 쓰기 뒤 `isSaved` 를 읽음)이면 두 번째가 저장을 **조용히 취소**하고 화면은 저장 표시 그대로였음(저장 목록에서 사라짐). 화면 `savedIds` 가드는 state 갱신 전이라 못 막음. 테스트 `save-card.test.ts`(이미 저장 더블탭 0건·동시 호출 1건·쓰기 실패 0건). 상세 저장(method detail)은 토글 그대로 — 저장 해제 진입로 |
| 2026-11-30 | 첫 카드 타임아웃 뒤 비스트리밍 폴백에 12초 마감(`lib/deadline` `withDeadline`), 넘기면 오류 화면("다시 시도") + `recommendation_failed{fallback_timeout}`. 타임아웃으로 끊은 스트림의 abort 오류는 throw 하지 않고 폴백으로. 뒤에서 더 받던 중(silent)이면 화면을 덮지 않고 조용히 끝 | **막는 버그.** 서버가 응답 중 멈추면(헤더만 오고 본문 없음) 폴백도 제한 없이 매달려 스켈레톤이 끝없이 돌았음(시뮬 25초+). 최악 8 + 12 = 20초에 다시 시도 안내. 12초는 장애 겹침(+6초) 폴백 실측 10.0초가 통과하는 값 — 그보다 느리면 카드 대신 다시 시도. 테스트 `deadline.test.ts` |
| 2026-11-30 | 네이티브 오류 수집 = PostHog `$exception`, SDK `errorTracking.autocapture` 대신 `lib/error-capture` 가 ErrorUtils 전역 핸들러·Hermes Promise 거부 추적기를 직접 걸고 `captureException` 호출(`error_source` uncaught/unhandled_rejection, fatal 은 flush). `before_send` 로 메시지 URL 쿼리·이메일·6자리+ 숫자·토큰 제거, 300자, 프레임 소스 줄·vars 제거 | 프로젝트 원격 설정이 `errorTracking.autocaptureExceptions=false` 라(웹과 공용 스위치) SDK 자동 수집은 원격 설정 로드 뒤 스스로 꺼짐. 수동 `captureException` 은 그 스위치와 무관 → 프로젝트 설정을 안 건드림. 새 계정·네이티브 모듈 없음(JS 만, posthog-react-native 4.45.7 / SDK 54 / RN 0.81 Hermes). 시뮬에서 두 종류 도착·지워짐 확인. 한계: 네이티브(Swift) 크래시 미수집, fatal 은 앱이 바로 죽으면 다음 실행에 전송될 수 있음. dev 는 RN 거부 경고 대신 console.warn |
| 2026-11-30 | `$app_build` 를 Android 에선 `android.versionCode` 로 | 전엔 `ios.buildNumber` 만 봐서 Android 이벤트에 iOS 빌드 번호가 붙었음. SDK 가 네이티브 값을 주면 그 값 우선(시뮬 dev 빌드는 Info.plist 48) |
| 2026-11-30 | 추천 로드 오류 화면 문구를 `loadErrorMessage`(429 / 네트워크 / 그 밖)로 | 서버 원문 `추천 요청 실패 (429) {"error":"…했습니다"}`·`fetch failed: …되었습니다` 가 그대로 보였음(DESIGN.md 격식체·원문 금지). 30분 안·위험 없음이라 바로 고침 |
| 2026-11-30 | 우리가 끊은 스트림 요청(첫 카드 8s 타임아웃·새 로드)은 `recommendation_failed{network_error}` 로 세지 않음 | 타임아웃마다 network_error 가 1건씩 덧붙어 실패율이 부풀었음. 타임아웃은 기존 `stream_timeout` 으로 기록 |
| 2026-11-30 | Android 는 `useThemeColors()` 도 다크 고정 + 상태 표시줄 light | 정적 `colors` 는 Android 에서 다크 고정인데 훅은 시스템 라이트를 따라가 토스트·저장 버튼이 옅은 라이트 면 + 밝은 글자로 섞였음("첫 번째 작품이에요" 거의 안 읽힘). Android 는 출시 보류라 막는 버그 아님, 위험 없어 고침. Android 라이트 테마는 별도 작업 |
| 2026-12-01 | **탭바 = iOS 시스템 탭바(`expo-router/unstable-native-tabs` NativeTabs)**. 루트는 Stack, 탭 4개(발견·큐·저장·프로필)는 `app/(tabs)` 그룹, 온보딩·공유는 탭 밖 Stack 화면. 아이콘은 정본 SVG 를 템플릿 PNG(`assets/tabs`, 25pt @1~3x)로 구움, `minimizeBehavior="onScrollDown"`, 선택색 aquaText | 빌드 50 실기기 "유리가 평평함"(PostHog `glass_available=true` → 켜져 있는데 안 보임). 0단계에서 시스템 탭바를 버린 이유(검색 = 시트 열기, tabPress preventDefault 없음)는 11-27 검색이 헤더로 가며 사라짐. 제임스 확정(코디네이터 경유). 좌우 스와이프 탭 이동(`router.navigate`)·탭 접근성 라벨·E2E 그대로. **iOS 26 미만:** OS 기본 반투명 탭바(UITabBar)가 나온다 — 설치된 시뮬 런타임이 26.5 뿐이라 화면 확인은 못 함, 실기기·TestFlight 에서 확인 필요 |
| 2026-12-01 | 탭 밖 Stack 화면 → 탭 복귀는 `router.dismissTo`(취향 설문 닫기·공유 닫기·온보딩 완료), 프로필 초기화 뒤 발견 이동은 `router.navigate('/')` | 시스템 탭 라우터는 `replace('/')` 로 탭을 안 바꿈 — E2E onboarding-a 가 프로필에 머물러 실패해서 찾음. dismissTo 는 대상이 없으면(콜드 스타트 공유 링크) replace 로 동작 |
| 2026-12-01 | 유리 틴트 한 번 더 낮춤(다크 0.15→0.05·테두리 0.24→0.32, 라이트 0.80→0.70) + 카드 유리 테두리 강화(림 1.5→2·0.32→0.55, 안쪽 잉크 0.35→0.5, 반사광 0.16→0.26·72→96px) | 같은 실기기 피드백. 탭바는 OS 가 그리므로 이 값은 칩·헤더 버튼·토스트·저장 버튼에만 적용. 카드 테두리는 정적 뷰라 프레임 비용 없음 |
| 2026-12-01 | **프레임(시뮬, 시스템 탭바 전후)**: 위·아래 넘김 15회 × 같은 Appium 스크립트, Reanimated `useFrameCallback` 임시 계측(커밋 안 함). 전(JS 탭바) 74·80·79개 / 후(시스템 탭바) 110·120·107개가 25ms 초과, 평균은 둘 다 66~67fps, 최악 53~60ms → 66~68ms. `minimizeBehavior="never"` 로도 112개라 줄어듦 동작 탓 아님 | **판정 보류 — 실기기 확인 필요.** 평균 프레임은 같고 25ms 초과가 넘김 1회당 ~2개 늘어남(시뮬은 Mac GPU, 기존 기준선도 0 이 아님). TestFlight 실기기에서 넘김 끊김이 느껴지면 되돌림 경로: `fba8332` 의 `(tabs)/_layout.tsx` 를 옛 JS Tabs + GlassSurface 로 교체(라우트 구조는 유지 가능) |
| 2026-12-01 | 카드 탭 눌림: 탭 제스처 `onBegin` 에 2.5% 줄어듦(90ms), `onTouchesUp` 에 복귀 + soft 햅틱, `onFinalize` 복귀, 상세 열기 직전 하드 0. 동작 줄이기면 즉시 | QA 거슬림 #5. 250ms 더블탭 대기·`detail_opened` 발사 시점(onStart) 그대로. 햅틱을 닿을 때가 아니라 뗄 때 둔 이유: 모든 스와이프가 탭으로 시작해 닿을 때 울리면 넘길 때마다 soft → rigid 연속(DESIGN.md 금지). 더블탭은 첫 뗌의 soft + 저장 success 2회가 됨 — 실기기 손맛 확인 필요. 2026-07-10 hold 램프 잔존 이력 → 지속 상태는 뗌·종료·모달 직전 세 곳에서 0 |
| 2026-12-01 | 카드 탭의 떼는 순간 soft 햅틱 제거 — 눌림 표시(닿는 순간 2.5% 줄어듦)만 남김. 더블탭 저장은 success 1회 | 코디네이터 결정. 뗄 때 soft 를 두면 더블탭이 soft + success 2회로 DESIGN.md '햅틱 연속 발화 금지'와 충돌. `detail_opened`·`card_saved` 발사 시점 그대로 |
| 2026-12-01 | 첫 저장 보상 문구 "첫 작품을 담았어요. 저장 탭에 모아 둘게요" — OTT 제안 시트가 뜨면 시트 위 한 줄, 아니면 찜! 팝 뒤(650ms) 토스트. A안 신규만(`consumeOnce('first_save')` 그대로) | QA 다듬기 #4 / CDO D. 이벤트 추가 없음, `first_save` 조건·속성 그대로. 첫 저장 = OTT 제안과 같은 순간이라 모달 뒤에 토스트를 깔면 안 보여서 분기 |
| 2026-12-01 | 영문 카피 정리: 저장·프로필 화면 제목(Unbounded → SUIT 900, 자간 -1), 취향 설문 축 힌트의 영문 괄호 18개 제거(core, 웹 공용). 남김: 워드마크·"Que"(용어)·영문 원제·TMDB 출처 고지(라이선스 문구)·포스터 없음 장식 "POSTER · N/A"(aria 숨김, 영문 Recursive 예외) | QA 다듬기 #5·#6. Appium 스펙은 두 제목·힌트를 참조하지 않아 변경 없음 |
| 2026-12-01 | 오류 화면 제목 "잠시 멈췄어요" → "문제가 생겼어요" | QA 다듬기 #7, DESIGN.md 금지 표현 표 대안 그대로 |
| 2026-12-01 | 길게 누르기 메뉴는 누른 자리 위(손에 안 가리게, 위 공간 없으면 아래·좌우 화면 안), 케밥으로 열면 기존 케밥 아래 | QA 다듬기 #8. `not_interested` 이벤트·source(long_press/kebab_menu) 그대로 |
| 2026-12-01 | 오프라인 배너: `@react-native-community/netinfo` 11.4.1(`expo install`, SDK 54 짝), `isConnected===false \|\| isInternetReachable===false`(null 은 안 띄움), 화면 위 유리 한 줄 "인터넷 연결이 끊겼어요" + "다시 시도"(NetInfo.refresh). 연결이 돌아오면 사라지고 발견이 오류 화면이면 스스로 다시 불러옴 | QA 거슬림 #6 / CDO B. **네이티브 모듈 → 새 빌드 필요(OTA 불가)**, 로컬 dev client 재빌드로 확인. 이벤트 없음. 시뮬은 Mac 네트워크를 쓰므로 끊김은 reachability URL 을 죽은 주소로 바꿔 흉내(임시 코드, 커밋 안 함) |
| 2026-12-01 | **빌드 51 피드백 ① 영문 카피 유지** — 613883d 되돌림(저장·프로필 제목 'Saved'·'Profile' Unbounded, 설문 축 힌트 영문 괄호 복원). DESIGN.md 금지를 영문 마케팅 '문장'으로 좁히고 허용 범위 명시 | 제임스 결정(코디네이터 경유) |
| 2026-12-01 | **② 좌우 스와이프 탭 이동 제거** — 발견 카드 좌우 = 무동작(방향 잠금 유지, 옆으로 시작한 끌기는 카드가 안 따라옴), 큐·저장 `useTabSwipe` 삭제, `tab_swiped`·힌트 'swipe_tab' 삭제(길게 누르기 힌트는 5번째 카드). 나중 아이디어(구현 안 함): 메인·큐 기능이 늘면 좌 스와이프 = 탐색 | 제임스 결정. `gesture_scheme`='shortform_v1' 은 주지표 속성이라 그대로 둠 |
| 2026-12-01 | **③ 장식 테두리 제거** — 카드 유리 테두리·유리 1px 테두리·칩/버튼/배너/메뉴/입력 선 삭제. 깊이 = surface/raised 면 대비 + `shadowsNative.soft`(청록 잉크) + 유리 하이라이트 + 반경 위계. 카드는 위 잉크 그라디언트 160px. 남김: 목록 구분선·선택 링·체크/라디오 글리프·탭 밑줄. PWA 는 그대로(웹 정리는 6단계) | 제임스 "테두리가 PWA 같다, 시스템 탭바는 좋다" |
| 2026-12-01 | **프레임(시뮬, 테두리 전후)**: 위 15 + 아래 15 넘김 × 같은 Appium 스크립트, `useFrameCallback` 임시 계측(커밋 안 함). 25ms 초과 전(cefb7af) 197·202·195 / 후 185·204·190, 평균 68fps 동일 | 차이 없음 — 테두리는 정적 뷰라 예상대로. 빌드 51 의 증가분(시스템 탭바)은 실기기 확인 그대로 남음 |
| 2026-12-01 | **빌드 52 피드백 ① 필터 칩 줄 보이기·숨기기** — 기본 숨김, 헤더 검색 왼쪽 필터 아이콘(열림 = aquaDim 원, 걸린 필터 수 = 라임 점 + Recursive 숫자). 칩 줄은 FilterChips 그대로 재사용, 열 때 translateY -12→0 250ms(opacity 금지 — 유리). 칩이 숨으면 케밥 top 60 → 14. 큐 중엔 아이콘 숨김(큐 바가 그 자리). 접근성: 라벨 "필터" + expanded + 값 "N개 적용", testID `filter-toggle` | 협의체 조율. 새 이벤트 `filter_bar_toggled{open}` 만 추가, `filter_changed` 그대로. E2E `openFilterBar` 헬퍼로 필터·내 OTT 스펙이 칩 줄을 먼저 연다 |
| 2026-12-01 | **② 액션바 4 → 2** — 공유 + 처음으로(↑ SF arrow.up 톤, 2번째 카드부터). 공유를 왼쪽 끝에 둬 ↑ 가 나타나도 공유는 제자리. 36pt 유리 원(터치 44), 저장 56 그대로. 상세보기·새 추천은 카드 ⋮ 메뉴(⋮ 로 열 때만 — 길게 누르기 메뉴는 큐 시작·관심 없음 그대로) | `detail_opened{source:'action_bar'}`·`recommendation_refresh{mode:'hard'}` 이름·속성 그대로(속성 불변 조건이라 source 값을 바꾸지 않음 — 이제 ⋮ 메뉴 탭에서 발사). 공유 아이콘 선 굵기 1.2/2 혼용 → 1.6 균일 |
| 2026-12-01 | **③ 메타 알약 칩 → 텍스트 한 줄** — 카드·상세 히어로 '★ 8.6  ·  시리즈  ·  코미디'(평점 Recursive 14 밝게, 나머지 SUIT 600 13 보조 색). 카드 원제 줄 청록 → textSecondary. anti-slop #15 신설 | '하단 큰 흐린 영문 워터마크'는 UI 요소가 아니라 포스터 그림 속 제목 로고(오피스·다크 나이트·가디언즈 등) — 코드로 뺄 것이 없어 손대지 않음 |
| 2026-12-01 | **③-b 친구 메모 = 종이·잉크 톤** — 종이 #EEF6F4(청록 기운 흰색, 크림 금지) + 잉크 #0F2A2F(14:1), -6° → -2°, radius 12 → 3. 위치(MEMO_TOP)·문구 그대로. 단독 커밋 `53a0c66` | 제임스 확인 중 — `git revert 53a0c66` 으로 라임 스티커 복귀 |
| 2026-12-01 | **④ 취향 전환 드롭다운** — 바탕 surfaceRaised → surface, `shadowsNative.dropdown` 검정 → #04141A 잉크(0 10 24, 0.32; 카드 ⋮ 메뉴·필터 패널도 함께), '+ 새 취향 추가' → IconPlus + 아쿠아 라벨 14/600, Quiet Ink 주석 정리 | 제임스 결정(추가 범위). 시뮬 페르소나 1개라 조건을 임시로 풀어 화면만 확인(커밋 안 함) |
| 2026-12-01 | **⑤ 버튼 JellyPressable 통일(부분)** — 저장 화면(검색·연월 토글·필터·OTT 칩·리포트 배지·아카이브), 상세 시트(상단 이전·다음·메뉴·닫기, 하단 저장·관심 없음·공유, 뒤로·다시 시도), 검색 시트(지우기·취소·다시 시도·제안 칩). absolute·flex 는 containerStyle 로(젤리 기준점 = 버튼 중심), 불투명 떠 있는 버튼에 soft 그림자. 젤리 제외: 탭·목록 행·포스터 셀·배경 터치 | 바깥 Animated.View 는 접근성 노드가 아니고 라벨·role·state·testID 는 안쪽 Pressable 그대로 — 노드 흡수·중복 라벨 없음(E2E 라벨 탐색 통과). **남은 화면(1.1.1):** 온보딩 7파일·프로필·큐·PersonaSection·SavedFilterSheet·ReactionOverlay·MonthScrubber·공유 화면 등 맨 Pressable 97곳 |
| 2026-12-01 | **프레임(시뮬, 버튼·칩 정리 전후)**: 위 15 + 아래 15 넘김 × 3회(회마다 앱 재시작), 같은 Appium 스크립트, `useFrameCallback` 임시 계측(커밋 안 함). 25ms 초과 전(a81124e) 148·146·150 / 후 70·86·60, 평균 60 → 62fps, 최악 54~66 → 46~84ms(한 회 84 단발) | 카드 위 유리 원 2개·알약 뷰 3~4개·칩 줄(기본 숨김)이 빠져 넘김당 초과 프레임이 ~5 → ~2.4 로 줄어듦. 시뮬은 Mac GPU — 실기기 확인은 빌드 53 TestFlight |
| 2026-12-01 | **필터 줄 텍스트 버튼(빌드 54 피드백)** — `FilterChips` 유리 알약 → 텍스트 버튼(걸린 값 굵게·아쿠아, 내 OTT ✓, 오른쪽 고정 '초기화' = `onReset` → `applyFilterChange` 전 기본값), 열릴 때만 위 잉크 한 겹, 선택지 = 누른 버튼 아래 세로 메뉴(현재 값 체크). VoiceOver = '유형 필터' + 값('전체'/'시리즈'), E2E 라벨(`유형 필터` 등·`○○ 선택`·`필터 닫기`) 그대로. 메뉴를 닫기 영역의 형제로 분리 | 제임스 실기기 54 "칩 디자인 반영 안 됨". UIMenu 계열은 새 네이티브 의존성이라 제외. 닫기 영역(접근성 요소)이 메뉴를 감싸 옵션이 접근성 트리에서 사라져 있던 것 발견·수정(VoiceOver 로 옵션 선택 불가였음). 스크린샷 `~/.orca/bots/bot/reports/neq-filter-20261201-shots/` |
| 2026-12-01 | **프레임(시뮬, 필터 줄 연 채 전후)**: 위 15 + 아래 15 넘김 × 6회(회마다 앱 재시작), `useFrameCallback` 임시 계측(커밋 안 함). 25ms 초과 전(589f027 FilterChips) 48·48·63·57·58·52(평균 54) / 후 64·58·57·57·55·62(평균 59), 평균 프레임 12.6ms 동일, 최악 50~60ms 동일 | 차이 넘김당 ~0.15개로 회차 편차(48~64) 안 — 영향 없음으로 판정. 유리 6개가 빠지고 정적 그라디언트 1개가 들어감 |
| 2026-12-01 | **필터 칩·선택 메뉴 재작업(결정 A, 빌드 55 피드백)** — `FilterChips` 텍스트 버튼 → 유리 칩(`GlassChip`: JellyPressable + GlassSurface, 높이 32·반경 14·SUIT 600 12, 걸림 = `aquaDim` 유리 tint + ExtraBold·아쿠아), 줄 = GlassGroup 1개, 줄 위 잉크 삭제, '초기화' 유리 칩. 메뉴 = `MenuPopover`(GlassSurface 반경 24, 항목 44 + 반경 14 눌림 하이라이트, 열기 160ms 스케일 0.9→1·내용 페이드 / 닫기 120ms 후 Modal 내림, reduced motion 즉시). `GlassSurface` 에 `tint` prop(대체 표현은 불투명 면 위 한 겹). 칩·옵션을 컴포넌트가 아니라 함수로 렌더 — 렌더마다 새 컴포넌트 타입이면 유리가 다시 마운트돼 깜빡임. 스크린샷 `~/.orca/bots/bot/reports/neq-filter2-20261201-shots/` | 제임스 결정 A. 이벤트·필터 값·E2E 라벨·VoiceOver 형제 구조 그대로. Appium filters 6/6·my-ott 4/4 |
| 2026-12-01 | **프레임(시뮬, 필터 줄 연 채, 55 ↔ 결정 A)**: 위 15 + 아래 15 넘김, 회마다 앱 재시작, `useFrameCallback` 임시 계측(커밋 안 함). 25ms 초과 55(a101b84 FilterChips) 85·86·74(평균 82) / 결정 A 87·96·100·89·85·92(평균 92), 총 프레임 회당 ~5,600~5,770 | 넘김당 +0.3개 — 유리 칩 6~7개가 돌아온 만큼 작게 늘어남(52 수준). 시뮬은 Mac GPU, 실기기(빌드 56) 넘김 체감 확인 필요 |
| 2026-12-01 | **유리 생명주기 백포트(빌드 57, 제임스 결정 1)** — `patches/expo-glass-effect+0.1.10.patch`(patch-package 8.0.1 devDependency, 루트 `postinstall`). GlassView.swift 에 업스트림 #43732(창 재진입 setNeedsLayout + 재적용 전 효과 비움)·#48994(합산 opacity ≤ 0.02·창 밖이면 설치 보류, CADisplayLink 로 보일 때 설치)·#52000(willMove(toWindow: nil) 효과 비움) 만 옮김. 58.x 의 colorScheme·interactive 변경은 안 옮김(범위 밖). 진단 슈퍼 속성 `glass_effect_api`(isGlassEffectAPIAvailable) 추가 | 15 Plus iOS 27.2.1 '처음 열 때부터 평평' → 첫 설치 시점(#48994)이 핵심. EAS 는 워크스페이스 루트에서 `npm ci --include=dev`(@expo/build-tools 27.11 `resolvePackagerDir`) → 새 clone 에서 같은 명령으로 `expo-glass-effect@0.1.10 ✔` 확인, dev client 바이너리에 `WeakDisplayLinkProxy` 확인 |
| 2026-12-01 | **카드 비율 안3 본 구현(제임스 결정 2)** — 피드 영역(`stackWrap`)을 `marginBottom: TAB_BAR_SPACE` 로 탭바 위에서 끝냄 → feedH = 카드 간격, 넘길 때 틈 6pt(시안의 88pt 틈 없앰). 액션바 slot bottom 6. 포스터 `aspectRatio 2/3` 위 고정 + 아래 띠 = 같은 포스터 w92 블러 12 + 잉크 0.5. 아래 잉크 0.45/0.8/1 → 0.4/0.74/1, 중간 0.82→0.86. `CARD_BOTTOM_OVERLAY` 64(+탭바 제거) → 스켈레톤·큐 덱 자동 동일. `PrevCardOverlay` 는 1.1.0 세로 피드에서 이미 없어짐(한 식으로 대체) | 시안 숨은 전환 버튼 미포함. 카드 틈을 6pt 로 한 건 에이전트 판단(시안 88pt 틈이 넘김 중 바탕을 보임) |
| 2026-12-01 | **프레임(15 Plus 시뮬 iOS 26.5, 위 12 + 아래 4 넘김, 회마다 앱 재시작, useFrameCallback 임시 계측 커밋 안 함)**: 25ms 초과 / 회당 ~3,350 프레임 — 전(56) 45·39(평균 42) / 안3 블러 20·w185 43·59·56·46(평균 51) / 블러 12·w92 57·59·49(평균 55) / 블러 없음 47·42·46(평균 45). 평균 프레임 시간 13.2~13.4ms 모두 같음 | 블러 띠 비용 ≈ +0.25%p, 반경·해상도 낮춰도 안 줄어듦(카드당 이미지 디코딩 1장) → 작은 쪽(w92·12) 유지. 실기기 57 넘김 체감 확인 필요 |
| 2026-12-01 | **작은 수정(제임스 결정 3)** — 저장 탭 빈 결과 문구 '필터를 조금 풀어 보세요'(네이티브만, 웹 `saved/page.tsx`·`StatusScreens.tsx` 는 웹 트랙에서). 프로필: 구독 OTT 비면 맨 위 '내 OTT를 고르면 볼 수 있는 것만 보여요' + '내 OTT 고르기' → 발견 첫 저장 뒤와 같은 `OnboardingStepOTT` pageSheet('저장하기'). 읽기 전엔 숨김(깜빡임 방지). 새 이벤트 없음 | 주지표·필터 이벤트 track 호출 diff 0 |

### 4단계 결과 (2026-11-27, iPhone 17 Pro 시뮬 · iOS 26.5)

**시뮬 프레임 (카드 좌 스와이프 15회, Reanimated `useFrameCallback` UI 스레드, 임시 계측 — 커밋 안 함)**
| 조건 | 평균 | 최악 프레임 | 25ms 초과 프레임 |
|---|---|---|---|
| 유리 켬 | 60fps | 50ms | 22 |
| 대체(불투명) | 60fps | 74ms | 21 |
- 유리 유무 차이 없음. 25ms 초과는 스와이프 1회당 ~1.4개로 두 조건 같음 → 카드 교체(JS·이미지) 시점 비용이지 유리 비용 아님. 시뮬은 Mac GPU 라 실기기 GPU 부하를 대표하지 않는다 → TestFlight 실기기에서 재측정.

### 5단계 결과 (2026-11-27, iPhone 17 Pro 시뮬 · iOS 26.5)

**검증:** tsc 네이티브·웹 0 · vitest 네이티브 67/67(새 24개: swipe-classify 13 · hidden-keys 6 · hidden-filter 5)·웹(+core+design) 705/705·core 116/116 · eslint 오류 0(경고 33 = 변경 전과 같음) · Appium `regression-2026-05-21` 12/12 · `light-mode` 2/2 · 새 `not-interested-2026-11-27` 2/2 (탭 라벨 4종 유지 포함). 발견(친구 메모·찜!/관심 없음 스티커·저장 버튼 1.14배)·상세("관심 없음" 버튼)·토스트 다크·라이트 스크린샷 확인.

**카드 교체 프레임 — 측정 방법을 바꿈.** 4단계 수치(스와이프당 ~1.4)는 Appium 드래그로 쟀는데, 카드가 안 바뀌는 40px 짧은 끌기도 제스처당 1.67개가 나왔다(JS 지연 0) → XCTest 터치 주입이 시뮬 메인 스레드를 멈추는 계측 오염. 그래서 앱 안에서 좌 스와이프를 프로그램으로 15회 발생시키고 그동안 XCTest 호출 없이 `useFrameCallback`(UI)·rAF(JS) 간격을 쟀다 (임시 계측, 커밋 안 함).

| 빌드 | 조건 | UI 25ms 초과 / 15회 | UI 최악 | JS 25ms 초과 / 15회 | JS 최악 |
|---|---|---|---|---|---|
| Debug (Metro) | HEAD 38de155 (Appium 드래그) | 34~39 | 89ms | 56~57 | 193ms |
| Debug (Metro) | 5단계 + isDragging 수정 (Appium 드래그) | 36~42 | 96ms | 40~42 | 140ms |
| Debug (Metro) | 5단계 최종 (앱 안 스와이프) | 22~26 | 44~77ms | 36~47 | 89~100ms |
| Release | 5단계, 리플레이 끔 | 24 · 24 | 53~72ms | 31~39 | 40~51ms |
| Release | 5단계, 리플레이 켬(샘플 1.0) | 21 · 22 | 67~71ms | 36~44 | 53~84ms |

- **원인 위치:** UI 프레임 지연은 모두 스와이프 시작 후 420~520ms — 좌 스와이프 퇴장 애니메이션(300ms)이 끝나고 360ms 에 오는 덱 전진 commit 직후다. 발견 화면 전체(index.tsx ~2,500줄) 재렌더가 Release 에서도 JS 40~50ms 이고, 그 commit 이 UI 스레드에 반영될 때 1~2프레임이 밀린다.
- **원인 아님(실험으로 배제):** 3번째 카드 마운트(덱 2장으로 줄여도 같음), 카드 그림자(`shadowsNative.lg` 제거해도 같음), 유리(4단계), 닫힌 상세 시트 재렌더(rec 를 null 로 줘도 같음), 세션 리플레이(위 표).
- **넣은 것:** 튜토리얼 밖 `isDragging` state 토글 제거 → 터치마다 화면 전체 재렌더 2회 제거(Debug JS 지연 56 → 41), `CardInner` memo, 다음 카드 포스터 prefetch(시뮬은 네트워크가 빨라 수치 변화 없음 — 실기기 셀룰러에서 팝인 방지용).
- **체감 영향:** 밀리는 프레임이 퇴장 애니메이션이 끝난 뒤라 한 장씩 넘길 땐 화면에 움직이는 것이 없다. 보일 수 있는 경우는 360ms 직후 바로 다음 카드를 끌기 시작할 때뿐(그 전 끌기는 연속 스와이프 가드가 막음).
- **더 줄이려면 (구조 변경이라 이번엔 안 함):** ① 덱 전진을 발견 화면 state 에서 떼어 덱 전용 컴포넌트(카드 스택 + 액션바)로 분리 — 전진 commit 이 화면 전체가 아니라 스택만 다시 그림. 가장 효과 클 것으로 봄, 반나절~1일 + 제스처 회귀 위험 ② 전진 commit 을 퇴장 애니메이션 중간이 아니라 지금처럼 뒤에 두되 `startTransition` 으로 낮은 우선순위 렌더 — 작은 변경이지만 Fabric 에서 UI 반영 프레임이 줄어드는지는 미검증 ③ 실기기 Instruments 로 먼저 확인 — 시뮬 xctrace Time Profiler 는 이번에 기록 후 처리 단계에서 멈춰 결과를 못 얻음.
- **앱 크기:** 세션 리플레이는 PostHog iOS 3.58.3 정적 링크(시뮬 `libPostHog.a` 32MB 는 심볼 포함이라 대표값 아님). 실제 증가분은 이번에 못 쟀다 → EAS 빌드 후 App Store Connect "앱 크기"를 1.0.4 와 비교.

### 1.1.0(49) 실기기 피드백 반영 (2026-11-27, iPhone 17 Pro 시뮬 · iOS 26.5)

피드백(iPhone 15 Plus): ① 탭바 아이콘 중심 ② 카드도 유리 느낌 ③ 검색↔프로필 위치 교체 ④ 유리가 평평함. 결정은 위 결정 기록.

**카드 유리 테두리 프레임 (Debug·Metro, 앱 안 좌 스와이프 15회, UI `useFrameCallback`·JS rAF, 임시 계측 — 커밋 안 함)**
| 조건 | UI 25ms 초과 / 15회 | UI 최악 | JS 25ms 초과 / 15회 |
|---|---|---|---|
| 전 (틴트 변경만) | 23 · 29 | 85 · 44ms | 35 · 39 |
| 후 (카드 유리 테두리) | 25 · 24 · 22 | 87 · 87 · 80ms | 41 · 43 · 39 |
- 늘지 않음(5단계 Debug 22~26 과 같은 범위). 최악 80~87ms 는 전에도 있던 덱 전진 commit(5단계 원인 분석).

**검증:** tsc 네이티브·웹 0 · vitest 네이티브 67/67 · 웹(+core+design) 705/705 · eslint 오류 0 · Appium `regression-2026-05-21` 12/12 · `light-mode` 2/2 · `not-interested` 2/2 · `extended-2026-05-21` 9/9. 발견·상세·큐·저장·검색·프로필 다크·라이트 스크린샷.

**다음 빌드에서 확인:** PostHog 에서 1.1.0 새 빌드 이벤트의 `glass_available`·`reduce_transparency`. `glass_available=false` 면 기기 OS 가 iOS 26 미만이거나 런타임 판정 실패, `reduce_transparency=true` 면 의도된 불투명 대체.

**실기기 테스트 준비 (제임스 실행 — 에이전트는 실행하지 않음)**
- 버전: `app.json` 1.1.0 / runtimeVersion(appVersion) 1.1.0 / buildNumber 48 → production autoIncrement 로 49. `eas.json` `appVersionSource: local`.
- 빌드에 들어가는 네이티브 변경: `expo-glass-effect` 0.1.10, 폰트 내장(SUIT·Unbounded·Recursive, expo-font 플러그인), 라이트·다크 스플래시, **`posthog-react-native-session-replay` 1.6.0(5단계)**. 전부 OTA 불가 → 새 빌드 필수.
- 확인 완료(2026-11-27): EAS SDK 54 기본 이미지 = `macos-sequoia-15.6-xcode-26.0`(빌드 49 로그) → `ios.image` 지정 불필요.
- EAS production 환경 변수: `EXPO_PUBLIC_POSTHOG_KEY`·`EXPO_PUBLIC_POSTHOG_HOST` 는 기존 그대로. 리플레이 샘플링을 바꾸려면 `EXPO_PUBLIC_POSTHOG_REPLAY_SAMPLE_RATE`(0~1, 미설정 = 1.0). 리플레이가 실제로 쌓이려면 PostHog 프로젝트 설정의 모바일 리플레이도 켜져 있어야 함(웹과 공용 스위치 — 에이전트는 안 건드림).
- 명령 (apps/native 에서):
  - `eas build --platform ios --profile production`
  - `eas submit --platform ios --profile production --latest` → TestFlight
- 실기기 체크리스트:
  1. 발견 카드 스와이프 중 끊김 없음 (iPhone 15 Plus, Instruments Animation Hitches 또는 체감) — 특히 한 장 넘긴 직후 바로 다음 카드를 끌 때. 미달 시 위 "더 줄이려면" ①
  2. 위로 밀기(100px) → 카드가 작아지며 어둡게 가라앉음 → 상단 토스트 "다시 안 보여요 · 되돌리기" → 되돌리기 누르면 그 카드가 다시 맨 위 + "되돌렸어요"
  3. 끄는 동안 스티커: 아래 "찜!"(라임)·위 "관심 없음"(청록), 저장 버튼이 끄는 만큼 커짐(최대 1.14), 대각선으로 끌 때 처음 방향으로 고정
  4. 상세 시트 하단 "관심 없음" → 시트 닫히고 같은 토스트, 앱 재시작·새 추천 뒤에도 그 작품이 다시 안 나옴
  5. 친구 메모 스티커(카드 우상단 케밥 아래)가 포스터 위에서 읽히는지, 메모 없는 작품은 스티커 없음
  6. 라이트·다크 스플래시 → 첫 화면 이음매(콤마 색·바탕색)
  7. 폰트 즉시 적용(깜빡임 없음), SUIT·Unbounded·Recursive
  8. 유리: 라이트 틴트가 어두운 포스터 위에서 회색으로 탁해지지 않는지, 다크 대비
  9. 설정 > 손쉬운 사용 > 투명도 줄이기 켜고 앱 → 불투명 대체
  10. iOS 26 미만 기기가 있으면 대체 표현 확인 (최소 지원 iOS 15.1 — 없으면 시뮬 강제 분기 결과로 갈음)
  11. 탭바: 검색 탭 = 시트 열기, 탭 전환, 프로필·저장·큐 스크롤 끝이 탭바에 가리지 않음, 홈 인디케이터와 간격
  12. 토스트(첫 카드에서 아래 스와이프 "첫 번째 작품이에요")가 위에서 내려오고 유리로 보임
  13. PostHog: TestFlight 기기 이벤트에 `$app_version` 1.1.0 · `$app_build` 49, `card_viewed`·`saved_viewed`·`not_interested`·`first_open`(새로 설치한 경우) 도착, 세션 리플레이에서 포스터·입력이 가려져 보이는지. TestFlight 이벤트는 `is_internal_build` 가 안 붙으므로(결정 기록) 제임스 기기 distinct_id 로 거를 것
- 주의: 서버 PR #55(hiddenKeys)는 아직 main 미배포 — 앱 필터만으로 숨김이 동작하지만, 숨긴 작품이 서버 응답에 섞여 한 배치의 카드 수가 줄 수 있다. 심사 제출용 빌드는 PR #55 배포 뒤.

### 1.1.0 숏폼식 조작 + 온보딩 A안 결과 (2026-11-27, iPhone 17 Pro 시뮬 · iOS 26.5)

계획: `~/.orca/bots/bot/reports/neq-feed-gesture-impact-20261127.md`(영향 분석 §7) + `neq-onboarding-A-metrics-20261127.md`(계측 정의). 결정은 위 결정 기록 "(1.1.0 …)" 행들.

**검증:** tsc 네이티브·웹·core 0 · vitest 네이티브 84/84(새: swipe-classify 16 — 80 경계·튕김 600/30·반대 방향 속도·첫 카드 아래·끝 위·축 잠금·탭 순서, onboarding 14 — 신규/기존/저장만 있는 1.0.x/재실행·힌트 순서·저장 뒤 제안) · 웹(+core+design) 705/705 · core 116/116 · eslint 오류 0(경고 33, 이전 34). Appium: regression 13/13 · not-interested 3/3 · refresh-race 4/4(교집합 0) · regression-swipe-loading 2/2(본 카드 6장) · onboarding-a 2/2 · light-mode 2/2 · extended 2/2 · filters 6/6 · persona-taste-survey 3/3 · onboarding-favorites 4/4 · shared-mode 4/4 · my-ott-toggle 4/4(T2~T4 는 OTT 0건이라 스펙 내부 SKIP — 기존 설계). 신규 상태(저장소 비움) 다크·라이트로 첫 카드 힌트 → 3번째 카드 더블탭 힌트 → "찜!" 팝 → OTT 시트 → 저장 3개 뒤 취향 제안 → 좌우 탭 힌트 → 길게 누르기 메뉴·숨김·되돌리기 스크린샷 확인.

**빠른 연속 넘김 프레임 (Debug·Metro, 앱 안에서 프로그램으로 다음 작품 15회, UI `useFrameCallback`·JS rAF, 임시 계측 — 커밋 안 함)**
| 조건 | 간격 | UI 25ms 초과 / 15회 | UI 최악 | JS 25ms 초과 | JS 최악 | 실제 넘어간 수 |
|---|---|---|---|---|---|---|
| 전 (좌 스와이프, 3df2b02+49) | 450ms | 15 · 17 · 13 | 44~52ms | 38~41 | 112~121ms | 15 |
| 후 (세로 피드 pageSV) | 450ms | 1 · 5 · 4 | 45~65ms | 19~21 | 145~158ms | 15 |
| 전 | 200ms | 7 · 2 | 41~43ms | 18~20 | 89~92ms | ~8 (360ms 가드가 나머지 버림) |
| 후 | 200ms | 2 · 2 · 2 | 37~43ms | 17~21 | 131~140ms | 15 |
- UI 지연 프레임이 3~10배 줄었다 — 덱 전진 commit 이 더 이상 화면 위치를 움직이지 않아서(5단계 원인). 200ms 간격에서도 15번 모두 넘어간다.
- JS 최악 프레임은 늘었다(마운트 창 5장 + 화면 전체 재렌더). 위치가 UI 스레드라 움직임을 막지 않지만, 실기기에서 빠른 넘김 중 끊기면 5단계 "더 줄이려면 ①"(덱 컴포넌트 분리)이 다음 단계.
- 200ms "후" 실행의 UI 프레임 수가 201~222 로 기대(~234)보다 적다 — 시뮬 계측 편차로 보이나 원인 미확인. TestFlight 실기기 Instruments 로 다시 볼 것.

**발견한 것:** "찜!" 스티커가 카드(zIndex 10) 밑에 깔려 안 보였다 → zIndex 30. 힌트 알약(34%)과 스티커(30%)가 겹쳐 힌트를 44% 로.

**실기기에서 볼 것 (TestFlight, 제임스)**
1. 위·아래 넘김 손맛 — 80px·튕김 600px/s, 빠르게 연속으로 넘길 때 끊김(특히 iPhone 15 Plus). 첫 카드 아래 고무줄 + "첫 번째 작품이에요"
2. 한 번 탭 → 상세가 더블탭 대기(250ms)로 늦게 느껴지는지 (늦으면 `DOUBLE_TAP_MAX_DELAY` 200)
3. 더블탭 → "찜!" 팝·저장 버튼 번쩍·success 햅틱, 카드 제자리, 한 번 더 더블탭해도 저장 유지, 저장 버튼으로 취소
4. 좌우 → 발견 ↔ 큐 ↔ 저장(저장 끝·발견 끝에선 그대로), 큐 포스터 가로 줄·저장 장르 칩 줄 가로 스크롤과 안 부딪치는지, 저장 세로 스크롤 중 탭이 안 바뀌는지
5. 길게 누르기 → 메뉴 "관심 없음" → 가라앉기(뒤 카드가 밑에 보임) → 토스트 → 되돌리기. 큐 중에도 메뉴가 열리는지
6. 앱 삭제 후 새로 설치 → 온보딩 화면 없이 바로 카드, 힌트 순서(1·3·5·7번째 카드), 첫 저장 직후 OTT 시트 1회, 저장 3개 뒤 취향 제안 → 설문 → 발견 복귀
7. 1.0.4 에서 쓰던 기기 업데이트 → 저장·페르소나·온보딩 상태 그대로, OTT·취향 제안은 안 뜸(조작 힌트만)
8. PostHog: 이벤트에 `gesture_scheme=shortform_v1`, 새 설치 기기만 `onboarding_variant=A`(first_open 포함). `card_swiped` direction up/down, `card_saved` method, `tab_swiped`, `not_interested` source long_press, `tutorial_*` step·cards_seen, `first_card_viewed`·`first_save`·`ott_prompt_*`·`taste_prompt_*` 도착

### 1.1.0 출시 전 QA 결과 (2026-11-30, iPhone 17 Pro 시뮬 iOS 26.5 · Android 에뮬레이터 neq_test, 둘 다 Debug)

QA 표 전문: `~/.orca/bots/bot/reports/neq-qa-20261130.md`. 위 결정 기록 2026-11-30 행들.

**출시 조건 계측 4가지:** ① `$app_version`·`$app_build` 모든 이벤트 ✅ (Android 빌드 번호 수정) ② `is_internal_build` dev 빌드 ✅ (TestFlight 구분 불가는 그대로 — distinct_id 로 거름) ③ `card_saved` 저장 성공 뒤 1회·method double_tap/button/detail ✅, 이미 저장된 카드 더블탭 0건(단위 테스트 + 시뮬 이벤트) ④ 오류 수집 ✅ 새로 넣음 (`$exception`).

**검증:** tsc 네이티브·웹·core 0 · vitest 네이티브 100/100(새 16: save-card 5·error-capture 5·load-error 3·deadline 3)·웹 705/705·core 116/116 · Appium 새 `qa-first-session-2026-11-30` 6/6(새 설치) · regression 13/13 · onboarding-a 2/2 · not-interested 3/3 (최종 번들), 그 전 번들에서 refresh-race 4/4 · regression-swipe-loading 2/2 · light-mode 2/2 · extended 2/2. 장애 흉내(로컬 프록시): 429·503·끊김 → 다시 시도, 빈 응답 → 인기작 카드, +3초 7.4초, +6초 18.3초, 멈춤 → 20초에 다시 시도.

**새 설치 QA 주의:** iOS 시뮬에서 앱만 지우면 Supabase 세션(SecureStore=키체인)이 남아 동기화가 서버 저장분을 되살린다. 진짜 신규는 `xcrun simctl keychain <udid> reset` 까지.

### 1.1.0 제출 전 UI 개선 결과 (2026-12-01, iPhone 17 Pro 시뮬 iOS 26.5 Debug)

전후 스크린샷: `~/.orca/bots/bot/reports/neq-ui-20261201-shots/` (전 = `before-current.png` + 11-30 QA 폴더 `neq-qa-20261130-shots/`). 위 결정 기록 2026-12-01 행들.

**주지표 이벤트 불변 확인:** 새 설치 → `qa-first-session` + `regression` 실행 뒤 PostHog 시뮬 이벤트(`is_internal_build`)에서 `card_saved`(double_tap 2·button 1)·`card_viewed`·`card_swiped`(up·down)·`recommendation_loaded`·`detail_opened{card_tap}` 도착, `$` 아닌 속성 키 집합이 11-30 이벤트와 같음. 연속 더블탭 추가 저장 0건(기존 E2E).

**검증:** tsc 네이티브·웹·core 0 · vitest 네이티브 100/100 · 웹 705/705 · core 116/116 · Appium(새 dev client 빌드): regression 13/13 · qa-first-session 6/6(새 설치, 이전 빌드) · onboarding-a 2/2 · not-interested 3/3 · light-mode 2/2 · persona-taste-survey 3/3(이전 빌드) · refresh-race 4/4 · regression-swipe-loading 2/2 · extended 2/2.

### 빌드 51 피드백 반영 결과 (2026-12-01, iPhone 17 Pro 시뮬 iOS 26.5 Debug)

전후 스크린샷(다크·라이트 각 발견·상세·큐·저장·프로필, 테마마다 앱 재시작): `~/.orca/bots/bot/reports/neq-border-20261201-shots/` (`before-*` = cefb7af, `after-*` = 737bf1f). 런타임에 테마를 바꾸면 유리 버튼이 옛 테마로 남는 현상은 전후 공통(기존) — 재시작하면 정상.

**주지표 불변:** 2bb36b4..HEAD diff 에서 `card_saved`·`card_viewed`·`card_swiped`·`recommendation_loaded`·`detail_opened` track 호출 변경 0건(삭제는 `tab_swiped` 2곳뿐). 저장 버튼·더블탭 코드 미변경(저장 버튼은 테두리 스타일만).

**검증:** tsc 네이티브·웹·core 0 · vitest 네이티브 98/98 · 웹 705/705 · core 116/116 · design 25/25 · Appium: regression 13/13(좌우 = 무동작 스펙으로 교체) · light-mode 2/2 · not-interested 3/3 · refresh-race 4/4 · regression-swipe-loading 2/2 · extended 2/2 · onboarding-a 2/2.

### 빌드 52 피드백 — 버튼·칩 정리 결과 (2026-12-01, iPhone 17 Pro 시뮬 iOS 26.5 Debug)

전후 스크린샷: `~/.orca/bots/bot/reports/neq-ui3-20261201-shots/` — `after-{dark,light}-{discover,filter-open,discover-2nd,kebab-menu,detail,saved,search}.png`, `after-dark-dropdown.png`(페르소나 1개라 조건 임시 해제), 전 = `before-{dark,light}-discover.png` + 빌드 52 와 같은 화면인 `neq-border-20261201-shots/after-*`(737bf1f, 이후 커밋은 빌드 번호뿐).

**주지표 불변:** a81124e..HEAD diff 에서 `card_saved`·`card_viewed`·`card_swiped`·`recommendation_loaded` 호출 변경 0건. `detail_opened{source:'action_bar'}` 는 같은 속성으로 ⋮ 메뉴 '상세보기' 탭에서 발사(액션바 버튼이 메뉴로 이동). 저장 버튼(우측 하트)·더블탭·스와이프 매핑·탭바 코드 미변경. 추가 이벤트는 `filter_bar_toggled{open}` 하나.

**검증:** tsc 네이티브·웹·core·design 0 · vitest 네이티브 98/98 · 웹 705/705 · core 116/116 · design 25/25 · eslint 오류 0 · Appium: regression 13/13 · filters 6/6 · my-ott-toggle 4/4 · not-interested 3/3 · light-mode 2/2 · refresh-race 4/4 · regression-swipe-loading 2/2 · extended 9/9 · onboarding-a 2/2. (not-interested ②는 첫 실행에서 메뉴 항목 testID 가 iOS name 을 덮어 `~상세보기` 를 못 찾음 → `tapCardMenuItem` label predicate 로 고친 뒤 통과)

**1.1.1 로 넘김:** 맨 Pressable → JellyPressable 남은 97곳(온보딩 7파일·프로필·큐·PersonaSection·SavedFilterSheet·ReactionOverlay·MonthScrubber·공유 화면). 친구 메모 종이 톤은 제임스 확인 대기.
