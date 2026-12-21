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

## 결정 변경 (2026-12-21): API 없이 Claude 세션이 직접 음역

제임스가 API 비용 없이 하길 원해서 OpenAI 호출 대신 Claude Code 세션(Claude Opus)이 직접 음역해요. 규칙은 위 프롬프트와 같고, 세부는 작업 공간 밖 `RULES.md`에 있어요(`/Volumes/Workspace/DevCaches/neq-translit/`). 외부 LLM API 호출은 0이에요. `--batch`·gpt-5.5 경로는 코드에 남겨 뒀지만 쓰지 않아요.

### 같은 샘플 26명 비교 (Claude 직접 vs gpt-5.5)

| person_id | 로마자 | gpt-5.5 | Claude | 판정 |
|---|---|---|---|---|
| 9607 | Grigori Aleksandrov | 그리고리 알렉산드로프 | 그리고리 알렉산드로프 | 둘 다 맞음 |
| 40402 | Buzz Kulik | 버즈 쿨릭 | 버즈 쿨릭 | 둘 다 맞음 |
| 68338 | Neele Leana Vollmar | 넬레 레아나 폴마르 | 넬레 레아나 폴마르 | 둘 다 맞음 |
| 77458 | David Von Ancken | 데이비드 본 앤켄 ✗ | 데이비드 본 앵컨 | Claude 맞음 |
| 78107 | Takashi Koizumi | 고이즈미 다카시 | 고이즈미 다카시 | 둘 다 맞음 |
| 121047 | Edward Killy | 에드워드 킬리 | 에드워드 킬리 | 둘 다 맞음 |
| 137660 | Jaak Kilmi | 야크 킬미 | 야크 킬미 | 둘 다 맞음 |
| 548006 | Fumihiro Yoshimura | 요시무라 후미히로 | 요시무라 후미히로 | 둘 다 맞음 |
| 1060540 | Mitsuo Hashimoto | 하시모토 미쓰오 | 하시모토 미쓰오 | 둘 다 맞음 |
| 1164588 | A.J. Edwards | A.J. 에드워즈 | A.J. 에드워즈 | 둘 다 맞음 |
| 1224425 | Rob Thomas | 롭 토머스 | 롭 토머스 | 둘 다 맞음 |
| 1377594 | Leonardo Lacca | 레오나르두 라카 | 레오나르두 라카 | 둘 다 맞음 |
| 1388653 | Anthony O'Brien | 앤서니 오브라이언 | 앤서니 오브라이언 | 둘 다 맞음 |
| 1674431 | Steve Chan Chi Fat | 스티브 찬 | 스티브 찬 | 둘 다 맞음 |
| 1832880 | Thane Economou | 세인 이코노무 | 세인 이코노무 | 둘 다 맞음 |
| 1996772 | Rafael Monserrate | 라파엘 몬세라테 | 라파엘 몬세라테 | 둘 다 맞음 |
| 2340138 | Naoki Uesugi | 우에스기 나오키 | 우에스기 나오키 | 둘 다 맞음 |
| 2362325 | Aamir Yousuf | 아미르 유수프 | 아미르 유수프 | 둘 다 맞음 |
| 2363198 | Jeff Mednikow | 제프 메드니코 | 제프 메드니코 | 둘 다 맞음 |
| 2431745 | Eva Cools | 에바 콜스 | 에바 콜스 | 둘 다 맞음 |
| 2790362 | Tang Yajie | 탕 야제 | 탕야제 | 둘 다 맞음 (중국어 이름 붙여 쓰기로 통일) |
| 3489642 | Jing Xiaoyao | 징 샤오야오 | 징샤오야오 | 둘 다 맞음 |
| 3910280 | Ma Yingxin | 마 잉신 | 마잉신 | 둘 다 맞음 |
| 4603624 | Jason Holman | 제이슨 홀먼 | 제이슨 홀먼 | 둘 다 맞음 |
| 4741861 | Caitlyn Wilson | 케이틀린 윌슨 | 케이틀린 윌슨 | 둘 다 맞음 |
| 4966418 | Nao Enomoto | 에노모토 나오 | 에노모토 나오 | 둘 다 맞음 |

- **오역: Claude 0 / 26, gpt-5.5 1 / 26.** 멈춤 기준(3명 이상 오역)에 걸리지 않아 전체 진행했어요.
- 판정은 같은 세션이 했어요(자기 채점 편향 가능). 독립 확인은 아래 무작위 50명 표본표로 해요.

### 전체 결과 무작위 50명 표본 (Claude 직접 음역, 시드 777)

| person_id | 로마자 | 결과 | 출생지(추정) | 판정 |
|---|---|---|---|---|
| 14614 | Joseph Vilsmaier | 요제프 필스마이어 | 독일 | 맞음 |
| 45919 | Byron Vaughns | 바이런 본스 | — | 맞음 |
| 63943 | Rowdy Herrington | 라우디 헤링턴 | 미국 | 맞음 |
| 73399 | Dario Piana | 다리오 피아나 | 이탈리아 | 맞음 |
| 78914 | Noam Murro | 노암 머로 | 이스라엘 | 맞음 (국내 관행 '노암 머로') |
| 82641 | Paul Fox | 폴 폭스 | 캐나다 | 맞음 |
| 89914 | Elliott Nugent | 엘리엇 뉴전트 | 미국 | 맞음 |
| 90558 | Julia Max | 줄리아 맥스 | — | 맞음 |
| 116750 | Yoshiaki Iwasaki | 이와사키 요시아키 | 일본 | 맞음 |
| 122842 | Rich Christiano | 리치 크리스티아노 | — | 맞음 |
| 126263 | Masahiro Aizawa | 아이자와 마사히로 | 일본 | 맞음 |
| 140151 | William Bindley | 윌리엄 빈들리 | 프랑스 | 맞음 |
| 234646 | Shimako Satō | 사토 시마코 | 일본 | 맞음 |
| 239479 | Mario Imperoli | 마리오 임페롤리 | 이탈리아 | 맞음 |
| 255350 | Brad Watson | 브래드 왓슨 | — | 맞음 |
| 928167 | Guus Verstraete jr. | 휘스 페르스트라테 주니어 | 네덜란드 | 맞음 |
| 930699 | Sally El Hosaini | 샐리 엘 호사이니 | 영국 | 맞음 |
| 1064049 | Alli Haapasalo | 알리 하파살로 | 핀란드 | 맞음 |
| 1144652 | M. F. Husain | M. F. 후사인 | 인도 | 맞음 |
| 1184285 | Jacob Seth Fransson | 야코브 세트 프란손 | 스웨덴 | 맞음 |
| 1231571 | Noah Luke | 노아 루크 | — | 맞음 |
| 1286622 | Armands Zvirbulis | 아르만스 즈비르불리스 | — (라트비아) | **틀림 의심** (-nds → 아르만즈) |
| 1319463 | Chi-Yuk Cheung | 장지욱 | — (홍콩) | 맞음 (한자음 관행) |
| 1351965 | Hans-Joachim Hildebrandt | 한스요아힘 힐데브란트 | 독일 | 맞음 |
| 1351972 | Stefan Lukschy | 슈테판 루크시 | 독일 | 맞음 |
| 1388021 | Emil Justitz | 에밀 유스티츠 | — | 맞음 |
| 1395864 | Jim Simon | 짐 사이먼 | — | 맞음 |
| 1453540 | Shannon Tindle | 섀넌 틴들 | 미국 | 맞음 |
| 1489275 | Alejo Moreno | 알레호 모레노 | — | 맞음 |
| 1564691 | Sophie Kargman | 소피 카그먼 | — | 맞음 |
| 1568889 | Ohmkar | 옴카르 | 인도 | 맞음 |
| 1637531 | Masataka Takamaru | 다카마루 마사타카 | — (일본) | 맞음 |
| 1745964 | Abigail Fuller | 애비게일 풀러 | — | 맞음 |
| 1862084 | Yasuhiro Tanabe | 다나베 야스히로 | — (일본) | 맞음 |
| 2005726 | Chris Blake | 크리스 블레이크 | — | 맞음 |
| 2028578 | Kat Hess | 캣 헤스 | 미국 | 맞음 |
| 2180136 | Mark Sicat Dela Cruz | 마크 시캇 델라 크루스 | — (필리핀) | 맞음 |
| 2192867 | Akira Ishida | 이시다 아키라 | 일본 | 맞음 |
| 2241692 | Thomas Elley | 토머스 엘리 | — | 맞음 |
| 2258099 | Yuzo Yamada | 야마다 유조 | — (일본) | 맞음 |
| 2303686 | Ryosuke Fukawa | 후카와 료스케 | — (일본) | 맞음 |
| 2338756 | Rodrigo Curiel | 로드리고 쿠리엘 | — | 맞음 |
| 2431138 | Rob Petit | 롭 프티 | — | **틀림 의심** (영어권이면 '롭 페팃') |
| 2534482 | Xiaobing Zhou | 저우샤오빙 | — (중국) | 맞음 |
| 2718615 | Thomas Smith | 토머스 스미스 | — | 맞음 |
| 3210787 | Carlos Santos | 카를로스 산토스 | 멕시코 | 맞음 |
| 3415379 | Nicoletta Vegezzi | 니콜레타 베제치 | — (이탈리아) | 맞음 |
| 3491492 | Karan Boolani | 카란 불라니 | — (인도) | 맞음 |
| 3945481 | Yida Chen | 천이다 | 중국 | 맞음 |
| 5030433 | Eilish Cooney-DeNobile | 에일리시 쿠니디노빌레 | — | 맞음 |

- **표본 오역(의심 포함): 2 / 50 (4%)** → 전체 26,569명 중 약 1,000명 안팎으로 추정해요. 대부분 출생지가 없는 무명 감독의 언어 추정 문제예요.
- 작업: 54묶음(500명 단위)을 서브에이전트 9개가 RULES.md로 직접 음역했고, `check.js`로 id·순서·줄 수·문자 형식을 전부 통과했어요(26,569줄). 외부 API 호출 0, 비용 $0.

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
2. 대상 추출(이미 함, 2026-12-21): `... person-names --export /Volumes/Workspace/DevCaches/neq-translit/targets.jsonl` — 28,115명, 음역 필요 26,569명(한글 번역 18 · 한글 별칭 1,075 · 로마자 없음 453).
3. 직접 음역 결과(`/Volumes/Workspace/DevCaches/neq-translit/out/chunk-*.jsonl`, `{id, roman, ko}`)를 반영해요. LLM 호출이 없고 기본은 dry-run이에요.
   - 로컬 dry-run: `node --env-file=apps/web/.env --import tsx scripts/local-tmdb-batch.ts person-names --import /Volumes/Workspace/DevCaches/neq-translit/out`
   - 로컬 저장: 위 명령 + `--apply`
   - 호스팅 저장: `TMDB_BATCH_TARGET=hosted MIRROR_SUPABASE_URL=… MIRROR_SUPABASE_SERVICE_ROLE_KEY=… TMDB_API_KEY=… npx tsx scripts/tmdb-backfill-person-names.ts --import /Volumes/Workspace/DevCaches/neq-translit/out --apply`
   - import는 TMDB person을 다시 조회해 ko 번역·한글 별칭을 먼저 쓰고, 로마자 이름이 결과 파일의 `roman`과 같을 때만 음역을 써요(약 16분).
4. 새로 들어오는 감독: `--export`로 표에 없는 감독만 다시 뽑아(증분) 같은 방식으로 음역한 뒤 `--import`해요. 일일 배치에 넣을지는 결정이 필요해요.
