# 선택형 Apple 로그인 — 제임스 설정 체크리스트 (1.2.0)

비밀값(.p8, 키 ID 등)은 저장소에 넣지 않아요. 아래 순서대로, 각 단계가 끝나야 다음이 동작해요.

## 1. Apple Developer
- [ ] Identifiers → `com.neq.app` → **Sign In with Apple** 체크 (Enable as a primary App ID) → 저장.
      프로비저닝 프로파일이 바뀌므로 EAS 가 다음 빌드 때 새로 만들어요 (`eas build` 시 credentials 갱신 확인).
- [ ] Keys → 새 키 → **Sign in with Apple** 체크 → Primary App ID `com.neq.app` → 다운로드한 `.p8` 보관
      (다시 받을 수 없음). **Key ID** 와 **Team ID** 메모.
- Services ID 는 **필요 없어요** — 네이티브(id_token) 전용이라 웹 리다이렉트 흐름을 쓰지 않아요.
  나중에 웹(PWA)에도 Apple 로그인을 넣을 때만 Services ID + Return URL 을 만들어요.

## 2. Supabase 대시보드 (유저 데이터 프로젝트 — 미러 프로젝트 아님)
- [ ] Authentication → Sign In / Providers → **Apple** 켜기
  - Client IDs: `com.neq.app` (네이티브 id_token 의 aud 가 번들 ID)
  - Secret Key (for OAuth): 비워 둬도 됨 (OAuth 흐름 미사용)
- [ ] Authentication → Sign In / Providers → **Allow manual linking** 켜기
      (익명 사용자에 Apple 신원을 붙이는 `linkIdentity` 가 이게 꺼져 있으면 `manual_linking_disabled` 로 실패)
- [ ] Anonymous sign-ins 는 그대로 켜 둠.
- [ ] **RLS 확인 (로그인 켜기 전 필수)** — SQL Editor 에서
  `select tablename, policyname, roles, qual from pg_policies where tablename in ('profiles','saved_items','watch_reports');`
  저장소에 서로 다른 정책 파일이 두 개 있어요: `supabase/002_anonymous_auth.sql` (auth.uid() 기준) 과
  `supabase/policies.sql` (`USING (true)` 전면 허용, 나중 커밋). 정책은 OR 로 합쳐지므로 `full access on …` 정책이
  살아 있으면 anon 키만으로 모든 사용자 행을 읽고 쓸 수 있어요. 로그인하면 이 데이터가 Apple 계정에 묶이니,
  `full access` 정책이 보이면 `drop policy` 하고 002 정책만 남겨요 (처리방침 '사용자 단위 격리' 문구의 전제).

## 3. Edge Function `delete-account`
- [ ] 시크릿 등록 (값은 터미널에서 직접, 저장소·채팅에 붙이지 않기):
  ```sh
  supabase secrets set --project-ref <유저 프로젝트 ref> \
    APPLE_TEAM_ID=<Team ID> \
    APPLE_KEY_ID=<Key ID> \
    APPLE_CLIENT_ID=com.neq.app \
    APPLE_PRIVATE_KEY="$(cat AuthKey_XXXX.p8)"
  ```
  `SUPABASE_URL`·`SUPABASE_SERVICE_ROLE_KEY` 는 Supabase 가 자동 주입.
- [ ] 배포: `supabase functions deploy delete-account --project-ref <유저 프로젝트 ref>` (JWT 검증 기본값 유지).
- [ ] 확인: 테스트 계정으로 앱에서 계정 삭제 → Authentication → Users 에서 사라졌는지,
      `profiles`·`saved_items`·`watch_reports` 에 그 사용자 행이 없는지,
      iPhone 설정 → Apple ID → 암호 및 보안 → Apple로 로그인 목록에서 neq 가 사라졌는지 (토큰 철회).

## 4. 마이그레이션
- 없음. 기존 `profiles`·`saved_items`·`watch_reports` 스키마 그대로 써요.
- 참고: 운영 DB 에서 `profiles.device_id` 가 UNIQUE 인지 확인 못 함 (스키마 파일이 저장소에 없음).
  UNIQUE 여도 앱이 로그아웃 뒤 새 익명 프로필을 `device_id:user_id` 로 만들어 피해 가요 (`lib/sync.ts`).

## 5. 빌드
- `expo-apple-authentication` 네이티브 모듈 + `ios.usesAppleSignIn` entitlement → **새 네이티브 빌드 필요 (OTA 불가)**.
- 1.1.x 앱에 OTA 로 이 JS 가 가면 안 돼요 — `runtimeVersion.policy = appVersion` 이라 1.2.0 으로 버전을 올리면 자동으로 분리돼요.

## 6. App Store Connect — App Privacy (영양 라벨) 변경점
현재 라벨에 아래를 **추가**해요 (기존 항목은 그대로).

| 데이터 유형 | 수집 | 사용자와 연결 | 추적 | 목적 |
|---|---|---|---|---|
| Identifiers → **User ID** (Apple 사용자 식별자, 로그인한 경우만) | 예 | **예** | 아니요 | App Functionality |
| User Content → Other User Content (저장 목록·시청 기록) | 기존 그대로 | **예 로 변경** (로그인 시 계정에 연결) | 아니요 | App Functionality |

- Contact Info(이름·이메일)는 **추가하지 않아요** — 앱이 Apple 로그인에서 이름·이메일 범위를 요청하지 않아요.
- 심사 메모(App Review Information → Notes)에 한 줄: "로그인은 선택이며 프로필 → 계정에서 Apple로 로그인·로그아웃·계정 삭제 가능. 로그인 없이 모든 기능 사용 가능."
- 가이드라인 4.8: Apple 로그인만 제공하므로 별도 대체 로그인 의무 없음. 5.1.1(v): 앱 안 계정 삭제 제공.

## 7. 처리방침·약관
- 웹 `/privacy`·`/terms` 문구는 이 PR 에 포함 (최종 갱신일 2026-12-14). 병합하면 바로 웹에 반영되니,
  1.2.0 출시와 시점이 크게 벌어지면 갱신일만 출시일로 바꿔요.
