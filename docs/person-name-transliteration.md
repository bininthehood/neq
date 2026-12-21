# 감독 이름 한글 음역 — 방법·샘플·비용 (2026-12-21)

제임스 결정(2026-12-21): 감독 이름은 TMDB ko 번역 → 한글 별칭 → 한글 음역 → 그래도 한글이 없으면 이름을 숨기고 이름 없는 문구("이 감독의 다른 작품", "이 감독 큐").

## 대상 규모 (로컬 미러, 2026-12-21)

| 구분 | 감독 수 |
|---|---|
| `director_tmdb_id` 있는 감독 | 31,544 |
| 미러 `director` 가 한글 아님 | 28,115 |
| └ 로마자 표기 | 27,667 |
| └ 한자·가나 등 원문 표기 (PR #102 백필 이후 남은 것) | 448 |
| (참고) 그중 KR 스트리밍 작품(`providers` 있음)의 감독 | 8,558 |

전부 **감독**이에요. 출연진은 들어 있지 않아요. 모두 미러 `tmdb_metadata.director_tmdb_id`(= 화면의 `director`)의 고유 인물 수예요. 스크립트와 `getCredits` 저장값 조회, 이름 숨김도 감독에만 적용해요. 출연 이름은 PR #102 동작(ko → 한글 별칭 → en → 원문) 그대로예요.
PR #102의 '감독 5,635명'은 이 중 **한자·가나 표기 감독**만 센 숫자예요. 그때 로마자 표기 감독은 대상이 아니었어요.

## 방법: LLM 배치 (OpenAI `gpt-5.5`)

- 규칙 기반은 제외했어요. 일본어 로마자 → 한글은 규칙으로 되지만, 대상의 대부분은 영어·독일어·포르투갈어·에스토니아어·중국어 병음 등 섞여 있고, 같은 철자도 언어마다 읽기가 달라요(Neele → 독일어 '넬레'). 국내 관행 표기(왕가위, 크리스토퍼 놀란)도 규칙으로는 못 맞춰요.
- 입력: 로마자 이름 + TMDB `place_of_birth`(언어·성 먼저 판단) + 미러의 원문 표기. 출력은 JSON.
- 프롬프트 규칙: 국내 관행 표기 우선 → 없으면 국립국어원 외래어 표기법 / 일·중·대만·홍콩·한·베트남은 성 먼저(Osamu Dezaki → 데자키 오사무) / 일본어 어두 거센소리 금지(쓰쓰미, 가토) / 홍콩식 영문 이름은 '영어 이름 + 성'(스티브 찬).
- 한 번 생성해 미러 `tmdb_person_names` 에 저장, 서비스는 읽기만 해요. 결과는 캐시 JSONL 에도 쌓여 로컬·호스팅 두 번 적용해도 LLM 은 한 번만 불러요.
- 로마자 이름도 없는 감독(한자만 등)은 저장하지 않고 화면에서 숨겨요.

### 모델 비교 (같은 샘플 30명, 음역 대상 26명)

| 모델 | 오역 | 비고 |
|---|---|---|
| gpt-4.1 | 6 / 26 (23%) | 네엘레(→넬레), 본 안켄(→앵컨), 찬 즈파트, 테인(→세인), 메드니코우(→메드니코), 레오나르도(포르투갈어 → 레오나르두) |
| gpt-5.4-mini | 7+ / 26 | 일본인 이름 순서 틀림(후미히로 요시무라), 코이즈미(어두 거센소리), 자크 킬미 |
| **gpt-5.5** | **1 / 26 (3.8%)** (첫 실행 2 / 26) | 홍콩식 이름 규칙 추가 후 최종 실행 기준 |

## 샘플 30명 (gpt-5.5 최종 실행, 결정적 셔플 시드 20261221)

`node --env-file=apps/web/.env --import tsx scripts/local-tmdb-batch.ts person-names --sample 30` (dry-run)

| person_id | 미러 표기(원문) | 로마자 | 결과 | 출처 | 출생지(국적) | 판정 |
|---|---|---|---|---|---|---|
| 9607 | Grigori Aleksandrov | Grigori Aleksandrov | 그리고리 알렉산드로프 | 음역 | 러시아 | 맞음 |
| 40402 | Buzz Kulik | Buzz Kulik | 버즈 쿨릭 | 음역 | 미국 | 맞음 |
| 68338 | Neele Leana Vollmar | Neele Leana Vollmar | 넬레 레아나 폴마르 | 음역 | 독일 | 맞음 |
| 77458 | David Von Ancken | David Von Ancken | 데이비드 본 앤켄 | 음역 | 미국 | **틀림** (영어 발음 → 본 앵컨) |
| 78107 | Takashi Koizumi | Takashi Koizumi | 고이즈미 다카시 | 음역 | 일본 | 맞음 |
| 121047 | Edward Killy | Edward Killy | 에드워드 킬리 | 음역 | 미국 | 맞음 |
| 137660 | Jaak Kilmi | Jaak Kilmi | 야크 킬미 | 음역 | 에스토니아 | 맞음 |
| 548006 | Fumihiro Yoshimura | Fumihiro Yoshimura | 요시무라 후미히로 | 음역 | (없음, 일본) | 맞음 |
| 1060540 | Mitsuo Hashimoto | Mitsuo Hashimoto | 하시모토 미쓰오 | 음역 | 일본 | 맞음 |
| 1164588 | A.J. Edwards | A.J. Edwards | A.J. 에드워즈 | 음역 | 미국 | 맞음 |
| 1224425 | Rob Thomas | Rob Thomas | 롭 토머스 | 음역 | 미국 | 맞음 |
| 1377594 | Leonardo Lacca | Leonardo Lacca | 레오나르두 라카 | 음역 | 브라질 | 맞음 |
| 1388653 | Anthony O'Brien | Anthony O'Brien | 앤서니 오브라이언 | 음역 | (없음) | 맞음 |
| 1674431 | Steve Chan Chi Fat | Steve Chan Chi Fat | 스티브 찬 | 음역 | (없음, 홍콩) | 맞음 |
| 1832880 | Thane Economou | Thane Economou | 세인 이코노무 | 음역 | (없음) | 맞음 |
| 1996772 | Rafael Monserrate | Rafael Monserrate | 라파엘 몬세라테 | 음역 | (없음) | 맞음 |
| 2340138 | Naoki Uesugi | Naoki Uesugi | 우에스기 나오키 | 음역 | 일본 | 맞음 |
| 2362325 | Aamir Yousuf | Aamir Yousuf | 아미르 유수프 | 음역 | (없음) | 맞음 |
| 2363198 | Jeff Mednikow | Jeff Mednikow | 제프 메드니코 | 음역 | (없음) | 맞음 |
| 2431745 | Eva Cools | Eva Cools | 에바 콜스 | 음역 | (없음, 벨기에) | 맞음 |
| 2627660 | Yoo Hyeon-gi | — | 유현기 | 한글 별칭 | (없음, 한국) | 맞음 |
| 2790362 | Tang Yajie | Tang Yajie | 탕 야제 | 음역 | (없음, 중국) | 맞음 |
| 3332345 | 张轩南 | — | (숨김) | — | (없음, 중국) | 맞음 (로마자 없음) |
| 3489642 | Jing Xiaoyao | Jing Xiaoyao | 징 샤오야오 | 음역 | (없음, 중국) | 맞음 |
| 3824364 | 林铭浩 | — | (숨김) | — | (없음, 중국) | 맞음 (로마자 없음) |
| 3910280 | Ma Yingxin | Ma Yingxin | 마 잉신 | 음역 | (없음, 중국) | 맞음 |
| 4603624 | Jason Holman | Jason Holman | 제이슨 홀먼 | 음역 | (없음) | 맞음 |
| 4741861 | Caitlyn Wilson | Caitlyn Wilson | 케이틀린 윌슨 | 음역 | (없음) | 맞음 |
| 4823525 | 郭映嘉 | — | (숨김) | — | (없음, 중국) | 맞음 (로마자 없음) |
| 4966418 | Nao Enomoto | Nao Enomoto | 에노모토 나오 | 음역 | (없음, 일본) | 맞음 |

- **오역 비율: 1 / 26 음역 (3.8%), 샘플 전체 1 / 30 (3.3%).** 첫 gpt-5.5 실행(홍콩 규칙 전)은 2 / 26 (네레 폴마어, 찬 치팟 스티브). 같은 입력도 실행마다 조금 달라요(추론 모델이라 temperature 고정 불가).
- 판정 기준: 국립국어원 외래어 표기법(언어별) + 국내 관행. 출생지가 비어 있으면 이름으로 국적을 추정했어요(괄호).
- 샘플이 무명 감독 위주예요(무작위). 유명 감독은 대부분 TMDB ko 번역이 이미 있어 음역 대상이 아니에요.
- 2627660 은 TMDB ko 번역 칸에 로마자('Yoo Hyeon-gi')가 들어 있었어요 — ko 번역도 한글일 때만 쓰도록 고쳤어요.

## 비용

| | 토큰 | 비용 |
|---|---|---|
| 샘플 (gpt-5.5, 26명 음역 1회) | in 1,031 / out 2,472 | **$0.079** |
| 비교 실행 포함 샘플 총액 | gpt-4.1 1회 $0.005 + gpt-5.5 2회 + gpt-5.4-mini 1회 | 약 $0.2 (추정) |
| 전체 추정 (gpt-5.5, 일반 호출) | 음역 ≈ 27,000명 × 이름당 약 $0.003 | 약 $80 |
| **전체 추정 (gpt-5.5, `--batch` Batch API 50% 할인)** | | **약 $40** (최대 24시간) |
| (선택지) KR 스트리밍 작품 감독만 8,558명 | | 약 $26 / Batch 약 $13 |
| (참고) gpt-4.1, 오역 23% | | 약 $6 |

단가: gpt-5.5 $5 / $30 per 1M (in/out), gpt-4.1 $2 / $8. 출력 대부분은 추론 토큰이에요. TMDB person 조회(28,115회)는 무료, rps 30 기준 약 16분.

## 적용 순서 (제임스 승인 후)

1. 마이그레이션: `supabase/migrations/20261221_tmdb_person_names.sql` (표 + `tmdb_metadata` 트리거) — 로컬·호스팅 둘 다. 로컬은 `supabase/local-mirror-reader.sql` 도 다시 실행하고 PostgREST 스키마 리로드(`NOTIFY pgrst, 'reload schema'`).
2. 로컬 생성·저장: `node --env-file=apps/web/.env --import tsx scripts/local-tmdb-batch.ts person-names --batch --apply`. Batch API로 최대 24시간 걸려요. 끊기면 같은 명령을 다시 실행하면 이어서 기다려요(배치 id를 `~/.cache/neq/person-names-ko.jsonl.batch.json`에 저장해요). 일반 호출로 하려면 `--batch`를 빼요.
3. 호스팅 저장(같은 캐시 재사용, LLM 추가 호출 없음): `TMDB_BATCH_TARGET=hosted MIRROR_SUPABASE_URL=… MIRROR_SUPABASE_SERVICE_ROLE_KEY=… TMDB_API_KEY=… OPENAI_API_KEY=… npx tsx scripts/tmdb-backfill-person-names.ts --apply`
4. 새로 들어오는 감독: 같은 명령을 다시 돌리면 표에 없는 감독만 처리해요(증분). 일일 로컬 배치에 넣을지는 결정 필요.
