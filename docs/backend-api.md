# 백엔드 API 연동

FE가 사용하는 BookStory BE API 계약과 FE 반영 방식, BE 전달 사항입니다.
구현 전에는 BE `app/` 코드와 운영 [OpenAPI](https://bookstory-api-w31a.onrender.com/openapi.json)를 다시 대조합니다.
BE가 FE용으로 정리한 계약은 BE 저장소 `docs/frontend-api.md`에 있습니다.

- 운영 API: https://bookstory-api-w31a.onrender.com · [Swagger](https://bookstory-api-w31a.onrender.com/docs)
- 기준: BE 5차 main `e4aec03`(2026-11-05 사용자 전달: 서재 정렬·도서 검색 기준/정렬·계정 알림·과거 읽은 날 운영 반영), FE main `97a039c`(PR #21, 2026-11-04 자동 운영 배포). BE 5차 verify·운영 OpenAPI·로그인 점검 통과는 BE 회신이며, FE가 운영 인증 API나 Render 배포 SHA·DB를 직접 확인한 것은 아닙니다. 실제 FE 확인 범위는 plan.md에 기록합니다.

## 구매·대출 (2026-11-20 BE 계약·로컬 구현 대조, 운영 배포 확인 대기)

- 공개 `GET /regions`는 `[{code, name, districts:[{code, name}]}]`를 반환한다. 코드는 문자열로 다루며 시·도 → 시·군·구 선택에 사용한다. 폐지된 코드는 목록에서 빠질 수 있다.
- 공개 `GET /books/{isbn13}/where?district={code}`는 `{online:[{store,name,url}], district:{code,name}|null, libraries:[]|null}`을 반환한다. district 생략 시 온라인 링크만 조회하며 district=null, libraries=[]이다. 온라인 서점 목록·순서는 BE를 따르고 가격·재고는 표시하지 않는다.
- libraries 항목은 `{lib_code,name,address,tel,homepage,operating_time,closed,loan_available}`이다. address/tel/homepage/operating_time/closed는 nullable이며 주소가 없으면 주소 줄을 생략한다. 홈페이지가 잘못됐으면 링크만 생략하고 정상 도서관은 유지한다. 선택 필드의 누락·빈 값은 null, 잘못된 대출 상태는 미확인으로 처리하며 필수 식별자·이름 없는 행은 제외하고 중복 lib_code는 한 번만 표시한다. 원본이 비어 있지 않지만 정상 행이 하나도 없으면 조회 실패로 표시한다. homepage는 HTTP·HTTPS 외부 링크만 허용하고 새 창·noreferrer로 연다. 해당 지역의 소장 도서관 전체를 반환하며 페이지네이션은 없다.
- 소장 도서관을 이름순으로 정렬한 앞의 3곳만 대출 여부를 확인한다. `loan_available`은 true=대출 가능, false=대출 불가(사유 구분 불가), null=확인하지 않았거나 개별 조회 실패다. 최종 응답 순서는 대출 가능 → 대출 불가 → 미확인, 그룹 내 이름순이며 FE가 다시 정렬하지 않는다. 안내는 "전일 집계 자료 · 실시간 정보 아님"이다.
- 도서관 전체 조회 장애·서버 설정 누락·서비스 전체 또는 같은 접속 IP의 하루 조회 한도 초과는 200, libraries=null이며 online과 선택한 district는 유지된다. FE는 모두 불러오기 실패로 안내하고, libraries=[]는 소장 도서관 없음으로 구분한다.
- 오류: 422 validation_error/region_not_found, IP당 분당 30회 초과는 429 rate_limited이며 Retry-After(초)·X-Request-ID가 CORS에 노출된다. 자동 재전송하지 않고 재시도 대기 시간을 안내한다. 저장한 옛 지역으로 region_not_found가 오면 저장 지역을 지우고 다시 선택하도록 안내하되 온라인 링크는 유지한다.
- 정상 응답 Cache-Control은 public, max-age=3600이다. libraries=null 또는 대출 확인이 하나라도 실패한 응답은 no-store이므로 재시도 시 새로 조회된다. 지역 목록은 public, max-age=86400이며 시·도 17개·시·군·구 250개를 API에서 받아 표시한다(부천시는 시 단위). 주소 특수문자와 빈 값·하이픈의 null 정리는 BE가 한다. 별도로 BE가 책+지역 결과를 그날(KST) 동안 서버에 저장해 사용자 간 재사용한다. FE는 성공한 지역을 계정별로 기억해 미리 선택하고 로그아웃·계정 전환·탈퇴 때 삭제한다. 이전 기기 공용 키는 이관하지 않고 삭제한다. "도서관 찾기" 버튼을 누를 때만 지역 조회를 요청하며 개별 도서관 추가 조회 API는 1차 범위에서 제외한다.
- 카탈로그 책 소개 아래의 "구매·대출" 섹션에 온라인/도서관 탭을 제공한다(섹션 접기 없음). 서재 상세에서는 카탈로그로 연결한다. 새로고침·서재 담기 후에도 구매·대출의 마운트와 조회 결과를 유지한다. 온라인 자동 조회는 기존 계약대로 유지한다(온라인 조회도 같은 IP 한도 사용). 429 안내는 공통 상태 한 번만 표시하고 만료 시 요청별 제한 오류도 지우며 재시도는 자동으로 보내지 않는다. 대기는 책·계정 이동 후에도 유지하고 늦게 도착한 이전 요청의 429도 반영한다. BE 운영 배포·실제 연동은 아직 미확인이다. 사용자 확인에 따라 develop 대상 푸시·PR은 진행하며, main 배포 전에 BE 새 경로·실제 연동을 확인한다.

## 인기 도서 (2026-11-18 혼합 출처 계약, BE 변경 운영 배포 대기)

- `GET /discovery/popular?limit=10`은 인증 없이 호출하며 limit 기본 10, 범위 1~30이다. FE는 10·30만 요청한다. 잘못된 limit은 422 `validation_error`, IP 제한은 429 `rate_limited`·`Retry-After`(CORS 노출)다. 응답 Cache-Control은 public, max-age=600이다.
- 응답은 `{sources:["yes24","data4library"], collected_at, basis_date, monthly_basis, items}`다. sources는 목록에 실제 반영된 출처이며, 대출 수집 실패 또는 상위 30권에 대출 기여가 없으면 sources=["yes24"]일 수 있다. 판매와 최근 30일 대출을 같은 비중으로 반영한다. deprecated source는 표시에서 사용하지 않으며, 배포 전환 중 sources가 없는 기존 source="yes24" 응답만 sources=["yes24"]로 정규화한다. collected_at은 시간대 포함 ISO 마지막 성공 수집 시각, basis_date는 일간 YYYY-MM-DD, monthly_basis는 월간 YYYY-MM이다. 최초 수집 전은 세 날짜가 null, items=[]이며 200이다.
- 항목: rank(제외 후 1부터 연속), daily_rank/monthly_rank(원본 순위, 대출 전용 책은 둘 다 null 가능), isbn13(13자리), title, author(YES24 원문 또는 카카오 저자 문자열, null 가능), publisher/thumbnail_url(nullable, 이미지 HTTPS), source_url(YES24 또는 다음 HTTPS 주소)이다. authors/source_rank/rank_change는 사용하지 않는다.
- BE가 판매·대출을 같은 비중으로 종합한다. FE는 점수를 재계산하지 않고 rank 순서를 표시한다. 일부 분야·중복 ISBN·앱 상세 조회 불가 항목 등을 제외하므로 30권 미만도 정상이다. 월간 기준은 매월 1~6일 지난달, 이후 진행 중인 이번 달이며 메타데이터는 화면에 표시하지 않는다.
- FE는 검색 전 10권 가로 목록, 전체 보기는 30권 응답으로 전체 교체한다(수집본 혼합 금지). 접기는 로컬에서 10권만 표시한다. 제목은 "인기 도서", 목록 아래 작은 글씨로 sources에 따라 "자료: YES24 · 도서관 정보나루"만 표시한다. 각 항목에는 도서 정보 링크를 제공한다. 첫 빈 목록과 마지막 성공 수집 후 72시간 초과는 숨긴다.
- 인기 도서 429는 해당 섹션 재시도만 대기하고 일반 검색과 분리한다. 자동 재전송하지 않으며 기존 목록은 유지한다. 실제 검색을 실행하면 같은 화면에서는 인기 도서를 다시 띄우지 않는다.
- 앱 상세는 `/catalog/{isbn13}`로 이동한다. 404(Book not found)·502·504는 code 없이 올 수 있으며 오류·재시도·제공처 대체 링크를 제공하고 자동 외부 이동은 하지 않는다. 라우터 상태의 ISBN이 이동한 ISBN과 일치해야 하며, HTTPS·인증정보/사용자 지정 포트가 없는 yes24.com/www.yes24.com/m.yes24.com 또는 search.daum.net/search 주소만 허용한다. 공급처 URL 자체에 ISBN이 들어간다고 가정하지 않는다(카카오 책 식별자 주소도 허용).
- 혼합 출처는 사용자 전달 계약·모의 API 검증 범위다. 운영은 아직 sources 없는 source=yes24 응답임을 확인했다. 이전 FE는 다음 링크를 거부하므로 기존 응답과 호환되는 FE 수정본을 먼저 배포한 뒤 BE 혼합 차트를 배포하는 순서를 권장한다. source 제거는 FE 운영 전환 확인 후 진행한다.

## 인증

Supabase SDK로 로그인·세션 복원 → `session.access_token`으로 `GET /me` 성공 → 개인 화면을 엽니다.

- BE에는 `/login`·`/signup`이 없습니다. 요청은 `Authorization: Bearer <access_token>`만 씁니다.
- 401은 SDK로 한 번만 갱신해 다시 요청합니다. 503·연결 실패·60초 시간 초과는 로그아웃으로 처리하지 않습니다.
- 계정이 바뀌면 개인 화면을 새로 그려 이전 계정의 늦은 응답을 버립니다.
- 401 재시도는 최초 요청과 같은 사용자일 때만 허용합니다. 갱신 전·후에 계정이 바뀌거나 로그아웃됐으면 이전 동작을 재전송하지 않습니다.
- 세션 없는 가입 성공은 이메일 인증 대기입니다. 재설정 메일은 `/reset-password/update`로 돌아옵니다.

## 사용하는 API

| 메서드·경로 | 요점 | FE 반영 |
| --- | --- | --- |
| `GET /books/search?query=&page=` | 공개. 1~200자, 페이지당 10개, `page` 1~50. 항목별 `isbn13`(없으면 null), `meta.is_end` | "결과 더 보기"(50페이지 또는 `is_end`면 숨김). 표시 값의 누락·null 방어, 이전 검색 응답 차단 |
| `GET /me` | `{user_id}` | 개인 화면 진입 조건 |
| `GET /books/{isbn13}` | 공개. 책 메타데이터·`reviews` 집계. 없는 정보는 null, 평가 없으면 평균 null | 검색 제목 → 공통 상세. 소개는 일반 텍스트로 표시하며 출처는 http(s)만 링크 |
| `GET /books/{isbn13}/reviews?limit&offset` | Bearer 필수. 기본 20·최대 100. `id`, `author_name`, `memo`, nullable `rating`, `published_at`, `updated_at`, `is_mine` 배열 | 20개씩 더 보기, 오류 시 기존 페이지 보존. 내 후기만 수정 링크. 사용자 ID·이메일 없음 |
| `GET /library/books/by-isbn/{isbn13}` | Bearer 필수. 내 상세와 같은 응답, 미등록은 404 | 404만 미등록으로 처리. 다른 오류에는 담기 버튼을 표시하지 않음 |
| `POST /library/books` | `{isbn13}` → `{id, book_id, status}`. 새로 담으면 201, 이미 있으면 200과 기존 기록 | 201 "담았습니다", 200 "이미 서재에 있는 책(상태)". ISBN13 없는 결과는 담기 막음 |
| `GET /library/books?limit&offset&q&field&status` | 배열, 기본 20·최대 100, 서버 순서. 전체 건수 없음. 순서 API 반영 후 저장된 순서, 초기값은 최신 등록순. 검색·상태는 아래 서재 검색 참고 | 20개씩 더 보기. 부분 목록으로 통계를 만들지 않음 |
| `PATCH /library/books/{user_book_id}/position` | 필수 `{after_user_book_id: UUID 또는 null}`, 204·빈 본문. 운영 제공 | 개인 서재 ID로 드래그·앞/뒤 이동. 성공·결과 불명확 시 불러온 범위(최대 100개) 재조회 |
| `GET /library/books/{id}` | 상세. 날짜·별점·메모 등 null 가능. `allowed_statuses`(현재 상태 재요청 포함) | 고를 수 있는 상태를 `allowed_statuses`로 결정. 없는 값을 채우지 않음. 404는 타인 항목과 구분하지 않음 |
| `PATCH …/{id}/status` | `status` + 선택 `started_date`·`completed_date`(`YYYY-MM-DD`). 시각 필드도 받지만 같은 필드에 둘 다 보내면 422 | 고른 날짜만 날짜 필드로 전송. 아래 날짜 규칙 |
| `PATCH …/{id}/record` | 선택 `rating`(1~5)·`memo`(1만 자)·`stop_reason`(1천 자)·`is_review_public`(불리언, null 불가) | 바뀐 필드만 전송. 빈 값은 null(삭제), 별점 0은 보내지 않음. 공개 설정 생략은 현재 값 유지 |
| `DELETE …/{id}` | 204. 연결된 독서 체크도 삭제 | 확인창 후 삭제 |
| `PUT·DELETE …/{id}/reading-logs/today` | 체크는 읽는 중만, 취소는 상태 무관·기록 없어도 204. 날짜는 서버 KST | 오늘 체크 여부는 오늘 기록의 `user_book_id`로 판단 |
| `PUT·DELETE …/{id}/reading-logs/{read_date}` | `YYYY-MM-DD`, 서버 KST 오늘 포함 최근 7일. PUT 200·DELETE 204. 운영 제공 | 달력 날짜별 체크·취소. 상세의 과거 읽은 날도 `past_log_range` 안 날짜에 사용. 아래 계약 참고 |
| `POST …/{id}/reading-logs/range` | `{from, to}` 양 끝 포함 최대 366일, 204 | 상세의 과거 읽은 날 기간 저장. 아래 계약 참고 |
| `GET /reading-logs?start_date&end_date&limit&offset` | 양 끝 포함·최대 366일, 100개씩. 항목의 `completed_at`·`status`·`has_completed`는 현재 기록(체크 당시 아님) | 마지막 페이지까지 전부 조회. 체크한 날 표시에만 사용 |
| `GET /reading-completions?start_date&end_date&limit&offset` | 완독일이 알려진 완독. `completed_date`는 KST 날짜, 재독·상태 변경 후에도 저장된 완독일 | 마지막 페이지까지 조회해 같은 책·같은 날의 체크와 합치고 표지에 "완독" 라벨 |
| `GET /me/statistics?year&month` | `month` 생략 시 연간 합계. `library`(현재 서재 현황)·`period`(기간 활동, `reading_days`·`reading_minutes`·`goals`) | 기록 화면 통계 탭에서만 요청. 아래 통계·독서 목표 참고 |
| `PUT /me/goals/batch` | JSON `{year, month, goals}`, 204, 한 트랜잭션 | 통계 탭 목표 팝업의 일괄 저장. 단건 `PUT·DELETE /me/goals`는 BE에 남아 있지만 FE는 쓰지 않음. 아래 독서 목표 참고 |
| 독서 노트 5개 API | 책별 작성·목록·수정·삭제, 기간 타임라인. 운영 제공 | 책 상세 노트 카드·기록 노트 탭. 아래 독서 노트 참고 |
| `GET·PATCH /me/profile` | `{nickname: string \| null}`. PATCH는 null이면 삭제(공개 후기 이름 '독서가'), 규칙 위반 422 `invalid_nickname`. 운영 제공 | 계정 화면 닉네임. 아래 계정·안정성 참고 |
| `GET·PUT /me/review-settings` | GET `{enabled: boolean}`, PUT 같은 본문 → 204. 2026-11-10 합의, 운영 반영 확인 전 | 계정 전체 후기·별점 공개 |
| `DELETE /me` | 204. 비밀번호 인증 5분 이내 토큰만, 아니면 403 `recent_login_required`, 로그인 계정 삭제 실패 503 `account_deletion_failed`(재시도 가능) | 계정 화면 탈퇴. 비밀번호 재로그인 후 요청 |
| `GET /push/public-key` | 공개. `{public_key}`(base64url), 발송 키 미설정이면 503. 운영 200 확인 | 구독의 `applicationServerKey`. 아래 독서 알림 참고 |
| `PUT·DELETE /me/push-subscriptions` | PUT `{endpoint, keys: {p256dh, auth}}`, DELETE `{endpoint}`, 모두 204. endpoint는 https 푸시 서비스만, 형식 오류 422 | 켜진 계정의 기기 등록·앱 복귀 재등록·로그아웃 해제 |
| `GET·PUT /me/reminder-settings` | GET `{enabled: boolean}`, PUT 같은 본문 → 204 | 계정 전체 알림 켜기·끄기 |

| 값 | 의미 |
| --- | --- |
| `isbn13` | 등록용 ISBN. 검색 응답에서 BE가 고른 값(`97[89]`로 시작하는 13자리, 없으면 null)을 그대로 사용 |
| `book_id` | 사용자 공용 책 UUID |
| 서재 `id` | `user_book_id`. 상세·수정·체크·삭제 경로에 사용 |

## 책 찾기 검색 기준·정렬 (2026-11-05, BE develop 계약 기준)

- `GET /books/search?query=&page=&target=&sort=`의 선택 `target`은 `title`(제목)·`person`(저자·역자)·`publisher`(출판사)이며 생략하면 전체입니다. `sort`는 `accuracy`(기본, 정확도순)·`latest`(출간일 최신순)입니다. 카카오 순서를 그대로 쓰며 출간일이 같은 항목의 순서는 보장하지 않습니다. 잘못된 값은 422 `validation_error`입니다.
- 기존 documents·isbn13·meta.is_end·페이지당 10건·최대 50페이지를 유지합니다. FE는 ISBN13 없는 결과를 숨기되 다음 페이지 여부와 페이지 번호는 원래 응답으로 판단합니다.
- FE는 검색 전에 고른 조건을 첫 요청에 사용합니다. 검색 이후 조건 변경은 마지막으로 제출한 검색어로 1페이지부터 다시 조회하며, 입력 중인 미제출 검색어는 바꾸지 않습니다. 화면에 실제 적용된 검색어·기준·정렬을 표시하고 더 보기는 그 요청의 조건을 유지합니다. 새 결과는 누적 목록을 교체하고 이전 검색·더 보기의 늦은 응답은 버립니다. ISBN 숨김 권수·이유 안내는 표시하지 않습니다.
- 기본 검색은 기존 URL과 정확도순을 유지하고 429 대기 중에는 조건 선택도 잠급니다. 서재 안의 제목·저자 검색은 별도 기능으로 그대로 둡니다. 실제 BE/카카오 연동·운영 반영은 이번 가짜 API 기반 로컬 검증과 구분합니다.

## 개인 독서 통계

`GET /me/statistics?year=2026&month=10`은 월간, `month`를 생략하면 연간 합계입니다.

- `library`: 기간과 무관한 현재 서재 현황(`total_books`, 5개 상태의 `status_counts`, `completed_books`). 완독 경험은 재독 중인 책도 포함하고 회독 횟수를 세지 않습니다.
- `period`: 선택 기간 활동(`year`, 연간이면 null인 `month`, `start_date`, `end_date`, `reading_days`). 같은 날 여러 책을 체크해도 1일이며, 체크 취소·서재 삭제 후 수치가 달라질 수 있습니다. 타이머 API 반영 버전에는 `reading_minutes`가 추가됩니다(아래 독서 타이머 계약 참고).
- FE: 통계 탭은 달력과 선택 월을 공유하고, 연간·월간 전환과 이전 기간 이동을 지원합니다. 기간을 바꾸거나 화면을 떠나면 이전 응답을 버리고, 오류·로딩·실제 0일을 구분합니다. 12개월 추이 그래프는 없습니다.
- 상태: BE main `290da3e` 배포 후 사용자가 연간·월간 통계 조회 200과 서재 합계를 확인했습니다. FE 실제 운영 브라우저 통합 검증은 별도입니다.

## 책 상세와 공개 후기

- FE `/catalog/{isbn13}`에서 책 정보·내 기록·후기를 동시에 독립 조회합니다. 개인 편집은 기존 `/books/{user_book_id}`를 재사용합니다.
- 개인 상세의 `is_review_public`, `review_published_at`, `review_updated_at`은 필수 응답 필드입니다. 누락을 false로 보정하지 않습니다.
- 2026-11-10 BE 회신 수용 계약: 계정 `GET/PUT /me/review-settings`의 enabled로 기존·신규 기록 전체 공개 여부를 정합니다. 신규·기존 계정 초기 false, 기존 책별 공개값 미이관, GET만으로 저장하지 않습니다. PUT은 필수 boolean·204이며 잘못된 형식 422 validation_error, 미인증 401입니다. 계정 삭제 시 설정도 삭제합니다. 운영 OpenAPI 확인 당시 이 경로는 아직 없고 공개 memo는 string이므로, 최종 계약과 운영 상태를 구분합니다.
- 공개 조건은 계정 enabled AND (공백 아닌 memo 또는 rating 존재)이며 상태와 무관합니다. 별점만 있어도 공개하고, memo는 string|null입니다. FE는 null 본문을 숨기되 별점은 표시하며, 내용·별점 모두 없는 공개 항목은 형식 오류로 처리합니다. `total_reviews`는 별점만 포함한 공개 기록 수, `rating_count`는 공개 별점 수, 평균은 공개된 별점만 계산합니다.
- 계정 공개를 끄면 모든 목록·집계에서 제외하지만 개인 후기·별점은 보존하고, 다시 켜면 기존 기록도 공개합니다. 후기를 지워도 별점이 있으면 공개 상태를 유지하며 계정 설정은 바꾸지 않습니다. 상태·중단 사유는 공개되지 않습니다. FE 명칭은 후기, API 필드 memo는 유지합니다.
- FE의 RecordForm·PATCH에서 is_review_public은 제거합니다. BE는 한동안 boolean 검사 후 무시·deprecated 처리하고 DB 열은 후속 배포에서 제거합니다. 개인 상세 is_review_public 응답은 계산한 실제 공개 여부로 유지하고 두 후기 시각은 공개 중일 때만 값이 있습니다. review_memo_required는 새 계약에서 발생하지 않습니다.
- 저장 후 개인 상세를 다시 조회하고 공통 상세로 이동하면 집계·후기를 새로 조회합니다. 공유 캐시·브라우저 저장소에 개인 응답을 보관하지 않습니다.
- published_at은 후기·별점을 처음 작성한 시각, updated_at은 후기·별점을 마지막 변경한 시각입니다. 계정 토글이나 상태·진도·중단 사유 변경으로 바꾸지 않습니다. 목록은 published_at 최신순이며 기존 페이지네이션을 유지합니다. 실시간 변경 중 offset 누락 가능성은 기존 계약을 따르고 중복 표시는 제거합니다.
- 서재 삭제 시 공개 후기도 삭제됩니다. 완독 경험 없는 읽고 싶음 초기화는 후기·별점도 지우며, 완독 경험이 있으면 보존합니다. 계정 전체 공개 설정은 바꾸지 않습니다.

## 독서 상태와 날짜

| 상태 | 규칙 |
| --- | --- |
| `want_to_read` 읽고 싶음 | 되돌리면 시작일·중단일·사유 초기화. 완독 경험이 없으면 완독일·별점·메모도 초기화 |
| `reading` 읽는 중 | 읽고 싶음·완독·포기에서 오면 새 독서: 시작일을 미리 채우지 않고 빈칸이면 오늘 시작. 중단에서 재개·읽는 중 날짜 고치기는 기존 시작일 유지 |
| `completed` 완독 | 읽는 중·중단에서 오면 완독일 생략 시 지금. 완독일 null 가능. 재독을 시작해도 이전 완독일 보존 |
| `paused` 중단 | 읽는 중에서만 |
| `abandoned` 포기 | 읽는 중·중단에서만 |

- 사용자가 고른 날짜만 `started_date`·`completed_date`로 보냅니다. BE가 시작은 KST 00:00, 완독은 KST 23:59:59(오늘이면 서버 현재 시각)로 저장합니다.
- `started_date`·`completed_date`는 서버 KST 오늘 이후, `started_at`·`completed_at`은 서버 현재 시각 이후면 422 `future_date`로 거부하며 기존 기록은 바뀌지 않습니다. 허용 오차는 없고 오늘 완독·날짜 생략/null·날짜 순서·상태 전환 규칙은 유지합니다. FE는 날짜 필드만 보내며 `detail` 문자열 대신 `code`로 안내합니다. 날짜 선택기의 기기 기준 오늘 제한은 보조 수단이며 최종 판단은 서버가 합니다. BE main `1ffaa8a` 운영 반영·실제 미래 시작일 거부와 FE 운영 화면에서 오늘/어제 날짜 시작·완독 저장 후 새로고침 유지까지 사용자가 2026-11-02 확인했습니다. 미래 완독일·자정 경계의 실제 API 검증은 남아 있습니다.
- 고를 수 있는 상태는 상세의 `allowed_statuses`를 따릅니다. 현재 상태는 읽는 중·완독일 때 날짜 고치기용으로만 고릅니다.
- `read_date`·`published_date`는 문자열 그대로 다뤄 시간대 변환으로 하루가 밀리지 않게 합니다.
- 중단 7일 경과 포기와 도서 정보 갱신은 BE 배치 몫이며 FE 타이머로 처리하지 않습니다.

## 사용성 개선 FE 작업 (2026-11-05, 기존 API 재사용)

- 서재는 `limit/offset`을 유지해 무한 스크롤로 조회합니다. 최초 화면이 덜 차면 다음 페이지를 이어 받고, 드래그·순서 저장·책장 쓰기·결과 확인 중과 추가 조회 오류 후에는 자동 조회를 중지합니다. 순서 저장 후 이미 불러온 범위 전체를 100권 이하 요청으로 나눠 동시에 재조회하고, 앞 구간이 짧게 오면 뒤 구간은 버립니다.
- 책장 담기·빼기는 서재 선택 모드에서 기존 PUT·DELETE로 개인 서재 ID마다 호출합니다. 담을 책장을 고르면 기존 library/books?shelf_id의 모든 페이지로 소속을 확인해 이미 담긴 책을 체크·이미 담김으로 표시하고 신규 선택과 구분합니다. 기본 체크만으로 쓰거나 빼지 않습니다. 일부 성공은 보존하고 실패·결과 불명확을 구분하며, 목록·권수·소속 확인 실패 시 재확인 전 추가 쓰기를 막습니다.
- 측정·시간 기록은 상세에서 `/timer`로 이동합니다. 측정용 목록은 `status=reading`을 끝까지 조회하며, 시간 기록 모드는 전체 상태의 책을 선택해 기존 조회·삭제 API를 사용합니다. 로컬 측정과 세션 저장 계약은 유지합니다.
- 책 찾기는 응답의 isbn13=null 문서를 FE에서 조용히 숨깁니다. 다음 페이지 판단은 원래 meta.is_end·최대 50페이지를 사용하며, 필터 후 0건이어도 다음 페이지가 있으면 더 보기를 제공합니다. 기존 API 응답은 변경하지 않습니다.
- 서재 카드 제목 끝의 괄호 하나만 표시에서 제거하되 숫자·(상)(중)(하)·(N권)·(제N권)·(Vol. N) 같은 권 표시는 남기고 원문을 보존합니다. 중단·포기는 서재 필터 선택지에서만 숨기며 API 상태 값은 유지합니다.
- 별도 BE 계약인 서재 정렬·도서 검색 기준/정렬·계정 알림·과거 읽은 날은 이 FE 작업에 연결하지 않습니다. BE의 기능별 배포 및 최종 계약 확인 후 후속 작업으로 연결합니다.

## 서재 정렬 (2026-11-05 수용 계약, FE 구현·운영 연동 확인 대기)

- `GET /library/books`의 선택 `sort`: `custom`(기본)은 `position ASC, created_at DESC, id DESC`, `created`는 `created_at DESC, id DESC`, `started`는 `started_at DESC NULLS LAST, created_at DESC, id DESC`입니다. 조회만 바꾸고 저장된 position은 유지합니다. 기존 응답·limit/offset·검색/상태/책장 조합은 유지하며 잘못된 값은 422 `validation_error`입니다.
- FE는 정렬 변경 시 offset 0부터 다시 받고, 모든 추가 페이지·필터 변경·책장 작업 후 재조회에 선택 정렬을 유지합니다. 위치 편집은 custom이면서 검색·상태·책장 필터가 없을 때만 허용합니다. 정렬 422는 이전 조건으로 복귀하고 검색어 대신 정렬 선택에 안내합니다.
- FE 구현은 전달받은 확정 계약 기준입니다. BE 5차 main `e4aec03` 운영 반영 완료 안내를 받았습니다(2026-11-05). FE의 운영 OpenAPI 접근은 실패했으며 실제 인증 API 연동 검증은 남아 있습니다.

## 계정 알림 최종 계약 (BE 5차 main `e4aec03`, 2026-11-05)

- `GET /me/reminder-settings` → `{enabled: boolean}`, `PUT /me/reminder-settings {enabled: boolean}` → 204입니다. 필수 boolean 누락·null은 422 `validation_error`, 미인증은 401입니다.
- **구독 PUT·DELETE는 저장된 계정 설정을 바꾸지 않습니다.** 구독 PUT이 true를 켠다는 중간 전달 계약을 대체합니다. 설정을 저장한 적 없는 계정은 구독 여부를 따르며, GET에서 true를 읽으면 서버가 그 값을 저장해 이후 마지막 구독이 사라져도 켜짐을 유지합니다. 신규 계정은 구독이 없어 false입니다.
- `enabled=false`이면 모든 기기 발송을 막습니다. FE의 끄기는 설정 PUT만 보내며, 기기 구독을 지우지 않습니다. 로그아웃은 현재 기기의 구독만 해제하고 계정 설정은 유지합니다.
- FE 계정 화면에서 전역 켜짐과 현재 기기 수신 상태를 구분합니다. 지원하지 않거나 권한이 차단된 기기에서도 계정 설정을 바꿀 수 있고, 권한 요청은 별도 버튼을 누를 때만 합니다. 기록 화면은 설정 화면으로 연결합니다.
- 로그인·앱 복귀 시 설정이 true이고 권한이 granted일 때만 자동 구독합니다. 다른 계정·주인 불명 구독은 설정 조회 성공 여부와 관계없이 먼저 끊습니다. 설정·기기 변경은 순서대로 처리하고 계정 변경·이탈 뒤 늦은 쓰기를 막습니다. 권한 창은 이 대기열을 막지 않습니다.
- 저장 결과 불명확·기기 등록 실패 시 재전송하지 않고 계정 상태를 재조회합니다. 재조회 실패는 꺼짐으로 표시하지 않고 재확인 버튼만 제공합니다.

## 가져온 책의 과거 읽은 날 (BE 5차 main `e4aec03`, 2026-11-05)

BE `docs/frontend-api.md`와 `app/reading_logs.py`·`schemas.py`를 대조했습니다. 운영 반영은 사용자 전달이며 FE의 운영 인증 API 쓰기는 확인하지 않았습니다.

- 개인 상세 두 경로의 필수 `past_log_range`: 완독이고 완독일(KST)이 KST 오늘 - 7일 이하인 책만 `{start: "YYYY-MM-DD" | null, end: "YYYY-MM-DD"}`(양 끝 포함, start null은 하한 없음, end는 완독일), 아니면 null입니다. FE는 null이면 영역을 숨기고, 상태·날짜로 범위를 추정하지 않습니다.
- 하루씩은 기존 `PUT·DELETE …/reading-logs/{read_date}`를 범위 안 날짜에도 씁니다. 범위 밖 오래된 날짜는 PUT 422 `date_too_old`·409 `reading_check_not_allowed`, 취소는 422 `date_too_old`입니다. 범위가 바뀌어도 기존 기록은 지우지 않고 범위 밖 기록은 고칠 수 없습니다.
- `POST …/reading-logs/range {from, to}` → 204. 양 끝 포함 최대 366일, 이미 체크된 날 유지, 전부 저장 또는 전부 실패. 역전·366일 초과 422 `date_range`, 미래 422 `future_date`, 대상 아님 409 `reading_check_not_allowed`, 범위 밖 409 `date_order`, 없는·타인 404입니다.
- FE(`PastReadingDays`): 상세의 월 달력에서만 하루씩 체크·취소합니다. 완독일 달부터 범위 안만 활성화하고 실제 로그 read_date·user_book_id로 표시합니다. 2026-11-10 요청으로 설명 문구·기간 입력·기간 확인 UI를 제거했으며 기존 기간 API는 유지합니다.
- 쓰기 결과와 관계없이 다시 보내지 않습니다. 성공·404·409·`date_too_old`·결과 불명확 시 그 달 기록과 상세(`past_log_range`·`last_read_date`)를 재조회하고, 재조회 실패 시 재확인 전 쓰기를 막습니다. 실패 시 기간 입력은 보존합니다. 달력·통계는 진입할 때 새로 조회합니다.

## 지난 날짜 독서 체크 (운영 반영)

BE `feat/past-reading-check` `26903f5` 제공 안내와 로컬 코드·`docs/frontend-api.md`를 대조했습니다(2026-11-03). 운영 반영과 실제 연동 확인 범위는 plan.md에 별도로 기록합니다. 이 날짜 API 변경에는 스키마 변경·DB migration이 없습니다.

- 날짜는 서버 KST 오늘부터 6일 전까지 포함합니다. PUT은 현재 읽는 중인 책만 가능하며 현재 시작일 이전 날짜면 409 `date_order`입니다. 이미 체크한 날짜는 시작일이 뒤로 바뀌어도 기존 기록을 200으로 돌려주지만, 현재 읽는 중이 아니면 기존 체크에도 PUT은 409입니다.
- DELETE는 같은 날짜 범위에서 상태와 무관하게 가능하고 기록이 없어도 204입니다. 범위 검사는 상태보다 먼저 하며 미래는 422 `future_date`, 7일 전부터는 422 `date_too_old`, 형식 오류는 422 `validation_error`입니다. 실패는 기존 체크·상태·완독일을 바꾸지 않습니다.
- `created_at`은 실제 체크 요청 시각이고 활동 날짜는 `read_date`입니다. 개인 상세 두 경로의 필수 nullable `last_read_date`는 가장 최근 읽은 날짜입니다. 최근 날짜의 체크를 취소하면 남은 최신 날짜 또는 null이 됩니다. FE는 누락을 `last_read_at`으로 보정하지 않습니다.
- FE는 선택한 날짜의 실제 로그와 모든 서재 페이지를 조회합니다. 체크된 책에는 상태와 무관하게 취소 버튼, 미체크인 읽는 중 책에는 체크 버튼을 보여 줍니다. 시작일 검사를 FE에 복제하지 않습니다. 완료 기록만 있는 책은 체크된 것으로 간주하지 않습니다.
- 저장·재조회 중 중복 변경을 잠그고 성공·409·404·결과 불명확 시 날짜별 목록과 월 달력을 다시 조회합니다. 재조회 실패 시 이전 결과를 유지하고 최신 체크 확인 전 쓰기를 막습니다. 통계는 탭을 열 때 새로 조회합니다.
- FE 검증 → BE 병합·운영 배포 → FE 배포 순서입니다. 기존 `/today`는 유지하지만 날짜 경로·`last_read_date`를 쓰는 FE를 BE보다 먼저 배포하지 않습니다.

## 독서 타이머 (2026-11-04 확정, 운영 반영)

BE PR #25의 `docs/frontend-api.md`·구현과 사용자 회신을 대조했습니다. 시계 오차 5분 허용·계정 내 세션 겹침 거부까지 반영한 계약입니다.

| API | 계약 |
| --- | --- |
| `POST /library/books/{user_book_id}/reading-sessions` | `{client_session_id: UUID, started_at: 시간대 포함 ISO, duration_seconds: 정수 60~3600}`. 신규 201, 같은 책·시각·시간의 같은 ID 재전송 200 |
| `GET /library/books/{user_book_id}/reading-sessions?limit=20&offset=0` | 배열, 시작 시각 DESC·id DESC. limit 1~100 |
| `GET /reading-sessions?year=2026&month=11&limit=20&offset=0` | 인증 필수. 모든 책의 기간별 세션 배열에 `title: string`, `authors: string[]`, `thumbnail_url: string \| null` 추가. year 필수 1~9999, month 선택 1~12(생략 시 연간), limit 1~100(기본 20), offset 0 이상 |
| `DELETE /reading-sessions/{session_id}` | 204, 독서 체크는 남김 |

- 세션 응답은 `{id, user_book_id, client_session_id, started_at, duration_seconds, read_date, created_at}`. 시작 시각의 KST 날짜를 사용하며 자정을 넘겨도 나누지 않습니다.
- 기간별 목록은 2026-11-17 BE 확정·운영 반영 계약입니다. 시작 시각의 KST 날짜(`read_date`)로 기간을 필터링한 뒤 `started_at` DESC·`id` DESC로 페이지를 나눕니다. 상태와 관계없이 본인 세션만 반환하며, 마지막 페이지는 limit 미만, 기록이 없으면 `[]`입니다. 범위·형식 오류는 422 `validation_error`, 미인증은 401입니다. 삭제 후 목록과 통계를 다시 조회하고 총 시간은 `period.reading_minutes`를 사용합니다.
- 세션과 해당 날짜 독서 체크는 같은 트랜잭션입니다. 읽는 중·최근 7일·독서 시작일 이후 규칙을 통과해야 저장하며, 이미 체크돼 있으면 유지합니다. 서재 삭제·탈퇴는 연결된 세션도 삭제합니다.
- 동일 ID·동일 내용의 재전송은 책 상태가 바뀐 뒤에도 200입니다. 내용이나 책이 다르면 409 `session_conflict`. 다른 세션과 `[started_at, started_at + duration_seconds)`가 겹치면 다른 책도 409 `session_overlap`이며 세션·체크 모두 저장하지 않습니다. 끝 시각에 바로 이어지는 구간은 허용하고, 정확한 재전송은 겹침 검사를 하지 않습니다.
- 시작·끝 시각이 서버 현재 시각보다 5분을 넘게 앞서면 각각 422 `future_date`·`invalid_duration`. 그 밖에 422 `date_too_old`·`validation_error`, 409 `reading_check_not_allowed`·`date_order`, 미인증 401·없는/타인 항목 404입니다.
- `/me/statistics.period.reading_minutes`는 선택 기간에 시작한 세션 초를 모두 합한 뒤 분으로 내림합니다(90초 두 개는 3분). FE는 서버 값을 사용합니다.
- FE는 계정당 로컬 측정 하나를 보관하며 일시정지를 빼고 시각 차이로 시간을 복원합니다. 1시간에서 멈추고 직접 계속 읽기를 누르면 이전 구간을 저장한 뒤 새 시각·새 ID로 시작합니다. 확인 대기·서버 저장 대기는 새 구간에 포함하지 않습니다. 자동 서버 저장은 없습니다.
- 저장 전 종료 시간과 ID를 고정합니다. 결과 불명확·409 등 실패 시 보관하고 직접 재시도하게 하며 자동 재전송하지 않습니다. 겹침은 "이미 기록된 시간과 겹칩니다"로 안내합니다. 로그아웃·계정 변경은 측정을 정리하고 늦은 응답으로 복원하지 않습니다. 다른 책의 측정도 확인 후 버릴 수 있어 삭제된 책의 측정 때문에 막히지 않습니다.

## 읽기 진도 (BE 6차 main `8dda50e`, 2026-11-09 운영 반영)

BE 회신(2026-11-09)으로 확정한 계약입니다. 운영 OpenAPI(필수·nullable 네 필드, `ReadingProgress` 응답, `ReadingProgressUpdate` 본문)와 BE main `app/reading_progress.py`를 FE가 직접 대조했습니다. 기존 서재 책 23권 중 20권의 쪽수를 BE가 채웠습니다(BE 안내).

| API | 계약 |
| --- | --- |
| `GET /library/books`, `GET /library/books/{id}`, `GET /library/books/by-isbn/{isbn13}` | 필수·nullable `page_count`·`total_pages`·`current_page`·`progress_percent` |
| `GET /books/{isbn13}`(공개) | 필수·nullable `page_count` |
| `PATCH /library/books/{id}/progress` | `{current_page?, total_pages?}` → 200 `{id, page_count, total_pages, current_page, progress_percent}`. 생략은 그대로, null은 지우기 |

- `page_count`: 책이 처음 등록될 때 BE가 국립중앙도서관 ISBN 서지정보에서 한 번 가져온 쪽수(본문+부록, "1,024 p." → 1024). 여러 권 묶음("2책")이나 없는 책은 null이며, 정기 갱신으로 바뀌지 않습니다(2026-11-09 BE 리뷰 반영). 키는 BE 환경에만 둡니다.
- 전체 쪽수 = `total_pages` ?? `page_count`. `progress_percent`는 전체 쪽수를 모르면 null(완독 포함), 완독 100, 읽고 싶음 null, 현재 쪽이 없으면 null, 그 외 floor(current_page / 전체 쪽수 × 100)이며 100을 넘지 않습니다.
- 검사는 반영 후 값으로 합니다. `total_pages` 1~99999, `current_page` 0~전체 쪽수. 전체 쪽수가 없는데 현재 쪽을 보내거나, `total_pages`를 지워 기준이 사라지거나 현재 쪽보다 작아지는 경우도 422 `page_out_of_range`(영어 문자열 `detail`, `loc` 없음)이며 아무것도 바뀌지 않습니다. 정수가 아닌 값은 422 `validation_error`.
- `total_pages`는 모든 상태에서, `current_page`는 읽는 중·중단·포기에서만 바꿀 수 있습니다. 읽고 싶음·완독에서 `current_page`를 보내면 409 `progress_not_allowed`. 완독에서 `total_pages`를 바꾸면 현재 쪽을 새 전체 쪽수로 맞춥니다. 타인·없는 항목 404, 미인증 401.
- 상태 전환: 읽고 싶음 초기화, 재독(완독 → 읽는 중), 다시 시작(포기 → 읽는 중, 2026-11-09 BE 리뷰 반영)은 현재 쪽을 지우고 전체 쪽수를 유지합니다. 완독 전환은 전체 쪽수를 알면 현재 쪽을 맞춥니다. 재개(중단 → 읽는 중)와 읽는 중·중단 → 포기는 유지합니다.
- BE 7차 예정 계약: 읽는 중에 current_page가 늘면 BE가 오늘(KST)을 읽은 날로 체크합니다. 감소·동일 값·전체 쪽수만 변경·중단/포기는 체크하지 않습니다. FE는 진도 저장 후 상세와 오늘 기록을 재조회하며 별도 체크 요청은 보내지 않습니다. 실제 운영 반영 확인 전에는 배포하지 않습니다.
- 제외(다음 단계): 날짜별 진도 이력, 기간별 읽은 쪽수 통계.
- FE: 제공된 page_count가 있으면 유효 전체 쪽수를 기본 읽기 전용으로 표시하고 직접 수정 버튼으로 보정할 수 있습니다. 없으면 직접 입력하며 수동 입력값은 이후에도 수정 가능합니다. 표시용 쪽수만으로 total_pages PATCH를 만들지 않습니다. 완독이고 전체 쪽수를 알면 100%와 전체/전체 쪽을 표시하고, 모르면 쪽수를 만들지 않습니다. %는 반영 후 전체 쪽수로 올림해 보내며 전체 쪽수를 바꾸면 같은 %도 새 기준으로 환산합니다. 기존 범위 검증과 입력 보존·재조회 규칙은 유지합니다.

## 독서 목표 (2026-11-04 BE PR #26, 운영 반영)

BE PR #26(`110e215`)의 `app/schemas.py`·`app/reading_goals.py`·`docs/frontend-api.md` "독서 목표"와 BE 회신을 대조했습니다. 운영 OpenAPI에 `/me/goals`가 있음을 읽기 전용으로 확인했으며, 운영 DB의 migration `d4426d74f2e1` 적용은 확인하지 않았습니다.

| API | 계약 |
| --- | --- |
| `PUT /me/goals` | JSON `{metric, year, month, target}` → 204. 같은 기간은 덮어씀. `target: 0`은 그 기간부터 목표 끄기 |
| `DELETE /me/goals` | JSON `{metric, year, month}` → 204(대상 없어도). 월은 그 달 직접 설정 제거(이전 달 값을 다시 이어받음), 연(`month: null`)은 월 목표 합계로 복귀 |

- `metric`: `reading_days`·`completed_books`·`reading_minutes`(분). `month` 키는 필수이며 1~12 또는 null(연)이고, 빠지면 422 `validation_error`입니다. `year` 1~9999.
- 직접 입력 상한: `reading_days`는 그 달·해 일수(윤년 반영), `reading_minutes`는 일수 × 1440, `completed_books`는 9999. 넘거나 음수·소수면 422 `validation_error`이며 기존 목표는 유지됩니다.
- `GET /me/statistics`의 필수 `period.goals`: `[{metric, target, current, source}]`, 순서는 위 `metric` 순. `source`는 `set`, 월 응답의 `inherited`, 연 응답의 `sum`. 한 번도 정하지 않은 지표는 빠지고, 끈 목표는 `target: 0`으로 포함됩니다.
- 월 목표는 직접 설정이 없으면 가장 최근 이전 달(이전 해 포함) 값을 이어받고, 일수·분 목표는 그 달 상한으로 줄여 응답합니다. 연 목표는 직접 설정이 우선이며 없으면 12개월 적용 목표의 합계입니다. 응답 `target`에는 입력 상한을 적용하지 않으므로 연 완독 합계는 9999를 넘을 수 있습니다.
- `current`: 일수·분은 같은 응답의 `period` 값, 완독은 그 기간(KST)에 `completed_at`이 있는 완독 경험 책 수로 `library.completed_books`와 다릅니다.
- 일괄 저장 `PUT /me/goals/batch`(2026-11-09 BE 회신으로 확정, 운영 반영 전): JSON `{year, month, goals: [{metric, target}]}` → 204. 모든 항목을 검증한 뒤 한 트랜잭션으로 저장하므로 모두 저장되거나 하나도 저장되지 않습니다. `target` 정수는 직접 설정(0은 그 기간부터 끄기), `null`은 기존 DELETE와 같은 직접 설정 해제(대상 없어도 오류 없음), 목록에 없는 지표는 변경 없음입니다. 빈 `goals`, 알 수 없는 `metric`, 같은 `metric` 중복(`loc: ["body","goals"]`)은 422 `validation_error`입니다. 한도 초과는 `loc: ["body","goals",<index>,"target"]`로 오며, 단건 `PUT /me/goals`의 `loc: ["body"]`는 그대로입니다.
- FE: 기록 화면 통계 탭의 기존 월간·연간 선택에 붙입니다. 지표별 `current / target`, 100%에서 멈추는 진행 막대(실제 수치 유지), 출처(직접 설정·이전 달에서 이어받음·월 목표 합계), "목표 꺼짐"·"목표를 설정해보세요"를 구분합니다. 세 목표는 한 팝업에서 입력하고 일괄 저장으로 바뀐 지표만 보냅니다. 입력칸에는 그 기간에 직접 정한 값(`source: set`)만 채우며, 비우면 `null`(월은 이전 달 이어받기, 연은 월 목표 합계), 0이면 끄기입니다. 이어받은 값·합계는 입력칸 아래에 안내합니다. 입력 상한만 FE에서 계산하고(`src/lib/goals.ts`) 상속·합계는 서버 응답을 씁니다. 저장 중에는 기간·탭 이동과 팝업 닫기를 막고 성공 후 통계를 다시 조회합니다. 422·결과 불명확(자동 재전송 없음)·저장 후 재조회 실패("설정은 저장됐지만 최신 상태를 확인하지 못했습니다")에서 입력과 기존 통계를 보존하고 최신 상태 확인을 제공합니다. 확인 뒤 다시 저장하면 이미 반영된 지표는 보내지 않습니다. 422 항목 위치(`loc`)는 FE가 같은 상한으로 미리 검사하므로 읽지 않고 공통 안내를 띄웁니다. 화면을 떠난 뒤 늦게 끝난 저장은 재조회하지 않습니다.

## 서재 검색·상태 필터 (D-1, 2026-11-04 합의, 운영 반영)

BE 사전 합의 확정 회신(2026-11-04) 기준이며 BE `9ca25e1`에서 실제 연동을 확인했습니다(plan.md). BE는 D-1을 D-2(책장)와 따로 먼저 검증 환경에 올리고, 운영 반영은 C·D-1·D-2를 함께 합니다.

- `GET /library/books?q=&field=title|author&status=&limit=20&offset=0`. 대소문자를 구분하지 않는 포함 검색이며 `%`·`_`도 글자 그대로 찾습니다. 저자는 이름 하나하나에서 찾고, `field` 생략 시 title입니다.
- q는 앞뒤 공백 제거·NFC 정규화 뒤 코드 포인트 최대 200자(넘으면 422 `validation_error`, detail 배열), 정규화 전 원문도 1000자까지(BE 추가 통보), 공백만이면 422 `blank_query`(문자열 detail). 검색어를 지우면 q를 빼고 보냅니다. q 없는 field는 무시하고 허용하지 않는 field 값은 422입니다.
- q·field·status(·D-2의 shelf_id)는 함께 적용되고 정렬은 저장된 서재 순서, 전체 개수 헤더는 없습니다. 대소문자 무시는 DB 기준(영문·악센트 등 유니코드 대소문자, ß↔ss 같은 확장 변환 없음, 운영 DB 확인 후 확정).
- FE: 서재 화면에 제목/저자 선택·검색어·검색 버튼·검색 해제·읽기 상태 선택을 둡니다. 서버가 조건을 422로 거부하면 이전 조건으로 돌아가 입력란에 안내합니다. q를 모르는 BE는 전체 서재를 돌려주므로 FE는 BE 운영 반영 뒤에 배포합니다. q는 FE도 같은 규칙으로 먼저 검사해 공백만·200자 초과를 요청 전에 막고, 검색어가 있을 때만 field를 보냅니다. 조건이 바뀌면 offset 0부터 다시 조회하고 이전 조건의 늦은 응답을 버립니다. 결과 0건과 오류를 구분하고, 더 보기 실패 시 결과와 다음 offset을 유지합니다. 필터가 있으면 서재 순서 편집을 막고, 편집 중에는 조건을 바꾸지 않습니다. 불러온 일부 책으로 로컬 검색하지 않습니다.

## 서브 책장 (D-2, 2026-11-04 합의, 운영 반영)

BE 사전 합의 확정 회신(2026-11-04)과 BE PR #29 `c58af9b` 구현을 대조했고 검증 환경에서 실제 연동을 확인했습니다(plan.md). 이름의 제어 문자·보이지 않는 서식 문자·보이는 글자 없음은 422 `validation_error`(ZWJ 허용), 형식이 잘못된 `shelf_id`는 422입니다.

| API | 계약 |
| --- | --- |
| `GET /shelves` | 200 `[{id, name, book_count, position}]`, 책장 순서 |
| `POST /shelves {name}` | 201 같은 형식, 맨 뒤에 추가 |
| `PATCH /shelves/{id} {name}` | 200 같은 형식 |
| `PATCH /shelves/{id}/position {after_shelf_id}` | 204. 필수 키, null이면 맨 앞, 자기 자신이면 422 `invalid_position` |
| `DELETE /shelves/{id}` | 204. 책은 서재에 남음 |
| `PUT·DELETE /shelves/{id}/books/{user_book_id}` | 204. 이미 있어도·없어도 204 |
| `GET /library/books?...&shelf_id=` | 검색·상태와 함께 적용. 타인·없는 책장 404 |

- 사용자당 30개(초과 409 `shelf_limit_exceeded`). 이름은 앞뒤 공백 제거·NFC 뒤 1~30 코드 포인트, NFC·유니코드 casefold 중복은 409 `shelf_name_conflict`(자기 이름의 대소문자만 바꾸기는 허용). 책장당 책 수 상한 없음. `book_count`는 필터와 무관한 그 책장의 전체 권수입니다.
- 책 상세·by-isbn 응답에 필수 `shelves: [{id, name}]`(책장 순서, 없으면 []). 서재 목록 항목에는 없습니다. 서재에서 책을 삭제하면 연결이 정리되고 탈퇴하면 책장도 삭제됩니다.
- FE: 서재 화면 "책장" 선택(이름·서버 권수)과 "책장 관리"(만들기·이름 바꾸기·앞/뒤 순서·삭제 확인창의 책 보존 안내), 책 상세 "책장" 카드(체크로 여러 책장 넣기·빼기, 서버 상세 기준 표시). 책장 필터가 있으면 순서 편집을 막습니다. 쓰기 성공 뒤 책장 목록·상세를 다시 조회하고 `book_count`를 계산하지 않습니다. 결과 불명확·404는 다시 보내지 않고 목록만 재조회하며, 선택한 책장이 없어지면 책장 목록을 다시 받고 전체 책장으로 돌아갑니다. 상세 `shelves`를 필수로 검사하므로 FE는 BE 운영 반영 뒤에 배포합니다.

## 독서 노트 (2026-11-04 합의, 운영 반영)

### 사진 확장 (BE 7차 예정 계약, 2026-11-11 FE 구현)

기존 글 노트에 노트당 사진 한 장을 추가합니다. 아래는 사용자 전달로 확정한 계약이며 운영 반영은 아직 확인하지 않았습니다.

| API | 계약 |
| --- | --- |
| `POST /library/books/{user_book_id}/notes/photo` | multipart `photo`, `note_date`, `client_note_id`(UUID) 필수, `quote`·`thought`·`page` 선택. 첫 생성 201, 같은 계정·ID 재전송은 최초 노트 200 |
| `PUT /notes/{note_id}/photo` | multipart `photo` → 200 노트. 사진 추가·교체 |
| `DELETE /notes/{note_id}/photo` | 204. 사진 외 문구·생각이 없는 노트는 422 `validation_error`이며 노트 자체를 삭제 |

- 모든 노트 응답(목록·타임라인·작성·수정)에 필수 `has_photo: boolean`, `photo_url: string | null`이 추가됩니다. 사진이 있어도 URL 발급 실패 시 null이고 노트 조회는 성공합니다. URL은 1시간 유효하며 화면 표시에만 사용하고 저장·공유하지 않습니다.
- 문구·생각·사진 중 하나 이상이면 유효합니다. 사진이 있으면 PATCH로 문구·생각을 모두 지울 수 있습니다. FE는 URL 대신 has_photo로 판단합니다.
- JPEG·PNG·WebP, 10,485,760바이트 이하·4천만 픽셀 이하. BE가 회전 반영·EXIF 제거·긴 변 2048px 이하 JPEG로 저장합니다. FE는 파일 크기·알려진 형식만 먼저 검사하고 빈 MIME과 픽셀 검증은 BE에 맡깁니다.
- 오류: 422 `unsupported_image`·`invalid_image`, 413 `image_too_large`, 503 `photo_storage_unavailable`, 없는/타인 노트 404, 미인증 401. 한국어 안내와 선택 파일을 보존합니다.
- 사진 생성은 파일 업로드와 노트 저장 중 실패하면 노트가 생기지 않습니다. 교체 실패는 기존 사진·노트를 유지하며 성공 후 기존 파일 정리 실패는 성공 응답입니다. 삭제는 연결 해제 후 파일을 정리하고, 노트·책·계정 삭제 시 사진도 삭제합니다.
- FE는 새 사진 노트 요청의 파일·본문·UUID를 고정합니다. 결과 불명확(응답 해석 실패 포함) 시 목록을 확인하고 사용자가 같은 요청으로 재확인합니다. 자동 재전송이나 수정한 내용으로 같은 UUID 재사용은 하지 않습니다.
- 사진 업로드 요청만 5분, 일반 요청은 60초 제한입니다. 인증 단계에서 요청을 보내지 못한 실패와 확정된 저장소 503은 결과 불명으로 잠그지 않습니다. 삭제 422는 최신 노트를 재조회하며, 여러 사진의 동시 만료는 목록 재조회를 공유합니다. 새 URL 로드 중에는 이전 URL의 오류를 숨기고, 새 URL도 실패하는 동안 자동 재조회가 반복되지 않게 제한합니다.
- BE 최종 회신: 업로드 POST·PUT는 사용자당 분당 20회 제한이며 초과 시 429 `rate_limited`와 `Retry-After`를 반환합니다. 해당 헤더는 CORS에 이미 노출됩니다. FE는 유효한 양수 초를 올림해 대기 시간을 안내하고 헤더가 없거나 유효하지 않으면 일반 재시도를 안내합니다. 파일·입력은 보존하고 자동 재전송하지 않습니다. 사진 삭제의 422 안내는 `validation_error` 코드로 분기하며 detail 문자열에는 의존하지 않습니다. 사진이 이미 없으면 DELETE는 204입니다.
- 카메라/앨범 선택·미리보기, 기존 사진 추가·교체·삭제, 사진만 있는 노트, URL 발급 실패 안내·재조회·이미지 만료 시 한 번 자동 재조회와 수동 재시도를 제공합니다. 재조회는 이미 펼친 노트 목록을 보존합니다.
- 사진 선택 입력은 하나로 통합하고 촬영·앨범 메뉴는 기기에 맡깁니다. 새 사진·교체 사진 모두 FE 편집창에서 자르기·90도 회전·펜·형광펜(색·굵기·되돌리기)을 확정한 뒤 JPEG 파일로 전송합니다. 취소 시 기존 사진·노트 입력을 유지하고, 실패 재시도에는 이미 편집한 파일을 보존해 사용합니다. 선택 영역은 원본에서 출력한 뒤 긴 변 2048px로 제한하며 필기는 사진에 합쳐집니다. BE 계약 변경은 없습니다.

BE와 사전 합의(2026-11-04 확정 회신)한 계약입니다. BE `feat/reading-notes` `411347f` 구현과 대조했고 검증 환경에서 실제 연동을 확인했습니다(plan.md). BE 4차 `4c69319`와 FE `97a039c`로 운영 반영했습니다.

| API | 계약 |
| --- | --- |
| `POST /library/books/{user_book_id}/notes` | `{note_date, quote, thought, page}` → 201 노트. `note_date` 필수(생략 422) |
| `GET /library/books/{user_book_id}/notes?limit=20&offset=0` | 배열, limit 1~100(기본 20) |
| `PATCH /notes/{note_id}` | 200 노트. 생략은 유지, `quote`·`thought`·`page`의 null은 삭제, `note_date: null`은 422 |
| `DELETE /notes/{note_id}` | 204 |
| `GET /notes?start_date&end_date&limit&offset` | 기간 필수·최대 366일. 노트 필드에 `title`·`authors`·`thumbnail_url` 추가 |

- 노트: `id`, `user_book_id`, `note_date`(KST 날짜, 미래 422 `future_date`·과거 제한 없음), `quote`(1000자), `thought`(2000자), `page`(null 또는 1~99999), `created_at`, `updated_at`. 앞뒤 공백을 지워 저장하고 공백만 있으면 null이며, 결과적으로 둘 다 비면 422 `validation_error`(빈 노트 PATCH의 `detail`은 문자열)입니다.
- 목록은 `note_date`·`created_at`·`id` 내림차순의 평평한 배열이며 전체 개수는 없습니다. 상태와 무관하게 서재의 모든 책에 쓸 수 있고 독서 체크를 만들지 않습니다. 서재 삭제·탈퇴 시 함께 삭제됩니다. 없는/타인 책·노트는 404, 기간 역전·초과는 422 `date_order`·`date_range`입니다.
- FE: 책 상세의 "독서 노트" 카드(공개 후기 "나의 기록"과 별도)에서 20개씩 더 보기·작성·수정·삭제합니다. 입력 규칙을 같은 기준으로 먼저 검사하고(글자 수는 코드 포인트), PATCH는 바뀐 항목만 보냅니다. 저장 중 중복 요청을 막고, 실패 시 입력을 보존합니다. 결과 불명확·404는 다시 보내지 않고 목록만 재조회합니다. 기록 화면 "노트" 탭은 선택한 달을 기간으로 요청하고 서버 순서 그대로 같은 날짜끼리만 묶어 보여 주며, 달 변경·화면 이탈 뒤 늦은 응답을 버립니다.

## 독서 알림 (Web Push, 운영 반영)

BE `feat/reading-reminder` `affb334` 계약을 2026-11-03 확정했습니다. 필요한 DB migration `0f24f6f3a7bc`·발송 키를 포함한 BE 운영 반영 완료 안내를 받은 뒤 FE를 배포했습니다. 설정·migration 완료는 BE 전달 결과이며, 운영 공개 키 200과 서비스 워커·manifest 제공은 직접 확인했습니다. 실제 기기 수신·클릭 확인 범위는 plan.md에 둡니다.

- BE: 매일 21:00 KST에 모든 사용자 공통으로 발송합니다. 구독이 있고 읽는 중인 책 중 오늘(KST) 체크하지 않은 책이 하나라도 있는 사용자에게 하루 한 번 보냅니다. 실행이 늦어져도 자정 전까지만 보내며, 알림 유효 시간도 자정까지입니다.
- 내용은 `{"type": "reading_reminder", "date": "YYYY-MM-DD"}`입니다. 문구·이동 화면은 FE 서비스 워커(`public/sw.js`)가 정합니다: 제목 "BookStory", 본문 "오늘 아직 체크하지 않은 책이 있어요.", 클릭 시 새 창으로 `/records?check={date}`를 열어 그날 체크 편집기(읽는 중 책 체크·기존 체크 취소)를 바로 엽니다. 열린 창을 이동시키지 않아 작성 중인 입력이 사라지지 않습니다. 자정 뒤에 눌러도 알림 날짜를 쓰며, 최근 7일 밖이거나 형식이 틀리면 편집기 없이 기록 화면만 엽니다. 같은 날 알림은 `date`로 묶습니다.
- 서재 상태 필터 요청(2026-11-03 FE 수용): `GET /library/books?status=reading&limit&offset`. `status`는 선택·5개 상태 중 하나, 생략 시 전체, 저장된 서재 순서·기존 응답 형식 유지, 잘못된 값 422 `validation_error`. 체크 편집기가 이 필터로 요청하되, 필터를 모르는 서버가 전체를 돌려줘도 화면에서 다시 `reading`만 고르므로 BE 배포 순서와 무관하게 안전합니다.
- 켜기 여부는 위 계정 알림 설정을 따릅니다. 같은 endpoint를 다시 PUT하면 키만 갱신하고, 다른 계정이 같은 endpoint를 등록하면 그 계정으로 옮깁니다. DELETE는 본인 구독만 지우며 없어도 204입니다.
- BE는 404·410과 저장된 키를 쓸 수 없는 구독만 삭제합니다. 발송 키 교체 뒤 이전 키 구독의 403은 실패로만 세고 지우지 않습니다.
- FE: 계정 화면에서 알림을 켜고 끄며, 별도 기기 권한 버튼에서만 권한을 요청합니다. 서버 등록이 실패하면 브라우저 구독을 남기지 않습니다. 로그아웃은 DELETE 결과와 무관하게 브라우저 구독을 해제하며, 서버에 남은 구독은 다음 발송의 410으로 정리됩니다.
- 계정 보호: 구독한 계정을 브라우저 저장소에 기록합니다. 로그인·앱 복귀 시 다른 계정·주인 불명·권한 회수 구독은 먼저 끊고 현재 계정 설정을 확인합니다. 켜짐·권한 granted일 때 기존 구독을 재등록하거나, 구독이 없으면 새로 만듭니다. 공개 키가 바뀌면 이전 endpoint를 DELETE하고 다시 구독합니다.
- 503은 "지금은 알림을 사용할 수 없어요"로 안내하고 로그아웃하지 않습니다. 미지원 브라우저에는 iOS 16.4 이상 홈 화면 추가 안내와 계정 설정 버튼을 보여 줍니다. endpoint는 로그·화면에 출력하지 않습니다.
- 서비스 워커는 요청을 가로채거나 캐시하지 않습니다. `/sw.js`는 `Cache-Control: no-cache`로 배포하고, 로그인·앱 복귀 시 기존 워커의 update를 확인합니다. 새 워커는 skipWaiting·clients.claim으로 활성화하며 열린 FE 페이지를 강제로 새로고침하지 않습니다. manifest는 홈 화면 추가용 최소 구성입니다.

## 계정·안정성 (공개 가입 전, 운영 반영)

BE와 2026-11-03 확정했습니다. BE 2차 운영 반영 완료 안내 뒤 FE main `d066516`으로 배포했습니다. 검증 환경의 실제 데이터 쓰기와 운영 읽기 전용 확인은 plan.md에 구분해 기록합니다.

- 탈퇴 `DELETE /me`: 서재·개인 기록·공개 후기·독서 체크·알림 구독/발송 기록·Supabase 로그인 계정을 바로 삭제하고 공통 책 정보는 남깁니다. 유예 기간은 없습니다. BE는 JWT `amr`의 password 인증 시각이 5분 이내인지 보며, 토큰 갱신으로는 바뀌지 않습니다. 서비스 데이터를 먼저 지우고 로그인 계정을 지우며, 같은 요청을 다시 보내면 이어서 처리합니다(여러 번 보내도 안전). 503 뒤 재시도하지 않고 다시 로그인하면 빈 계정으로 보입니다.
  - FE: `/settings` 탈퇴 → 영향 범위 안내·확인창 → 비밀번호 재입력 → 현재 계정 이메일로 `signInWithPassword` → 같은 계정인지 확인한 새 토큰으로 `DELETE /me`. 204면 알림 해제·로컬 로그아웃 후 로그인 화면에 완료 안내. 로그아웃이 늦거나 실패해도 계정 화면에 완료를 남기고 다시 보내지 않습니다. 403·503·비밀번호 오류는 로그아웃하지 않고 안내하며, 결과가 불명확하면 자동 재전송하지 않고 사용자가 다시 시도하게 합니다. 결과가 불명확했거나 재시도의 재로그인이 비밀번호 오류면 Supabase `getUser`의 `user_not_found`로 로그인 계정이 이미 지워졌는지 확인해 완료로 처리합니다.
- 닉네임 `GET·PATCH /me/profile`: 앞뒤 공백 제거·NFC 정규화 뒤 2~20 코드 포인트, 완성형 한글·영문·숫자·`_`·`-`와 한 칸 공백만(자모·연속 공백 불가). 중복 허용, 빈 문자열은 422. 공개 후기 `author_name`에 바로 반영되며 FE 표시 수정은 없습니다.
  - FE: 같은 규칙으로 먼저 검사하고 정규화한 값을 보냅니다. 입력을 비우면 null을 보냅니다. 서버 응답 값으로 화면을 갱신하고, 결과가 불명확하면 입력을 둔 채 확인을 안내합니다.
- 요청 수 제한: `GET /books/search` 분당 30회(IP), `GET /books/{isbn13}` 60회(IP), `POST /library/books` 30회(사용자). 429 `rate_limited`와 `Retry-After`(초). 운영 IP는 Render 프록시 단계 수(`TRUSTED_PROXY_HOPS`)로 판별합니다.
  - FE: 검색·더 보기 429는 `Retry-After`(없거나 비어 있으면 60초) 동안 검색 버튼과 더 보기를 막고, 받은 시점의 대기 초를 안내합니다(카운트다운 없음). 차단은 검색 화면을 나갔다 와도 이어지고, 끝나면 안내를 지웁니다. 담기 429는 "요청이 많아 서재에 담지 못했습니다"로 저장되지 않았음을 알립니다. 자동 재시도는 하지 않습니다.
- 처리되지 않은 오류는 500 `internal_error`로 통일하고 모든 응답에 `X-Request-ID`를 붙입니다. CORS가 가장 바깥에서 동작해 429·500에도 CORS 헤더가 붙고, `Retry-After`·`X-Request-ID`는 `expose_headers`로 읽을 수 있습니다. FE는 X-Request-ID를 이번에는 표시하지 않습니다.
- `last_read_at`은 응답에 그대로 남습니다(가장 최근 체크 시각으로 계산, 없으면 null). FE는 필수 필드로 검사만 하고 화면에는 쓰지 않습니다.

## 오류 처리

| 상태 | FE 안내 |
| --- | --- |
| 401 | 다시 로그인 |
| 404 | 서재에서 찾을 수 없음 |
| 409·422 | 최상위 `code`별 한국어 안내(`invalid_transition`, `date_order`, `ambiguous_dates`, `invalid_date_fields`, `future_date`, `date_too_old`, `reading_check_not_allowed`, `date_range`, `blank_query`, `validation_error`, `review_memo_required`, `invalid_position`). 코드가 없으면 상태별 기본 안내. 영어 `detail`은 노출하지 않음 |
| 422 `date_too_old` | "오늘을 포함한 최근 7일만 체크하거나 취소할 수 있어요." |
| 409 `date_order` (독서 체크) | "현재 독서 시작일보다 이전 날짜에는 체크할 수 없어요.". 상태 변경의 같은 코드와 문구를 구분 |
| 422 `future_date` | "오늘 이후 날짜는 선택할 수 없어요." 표시, 선택한 날짜·상태·메모 유지. BE `1ffaa8a`·FE `aab40d0` 운영 반영 |
| 502·504 | 책 정보 제공처 문제·응답 지연 |
| 503 | 서버가 잠시 응답할 수 없음 |

쓰기 결과가 불명확하면(연결 실패·502·504·시간 초과) 다시 보내지 않고 서버 상태를 다시 조회합니다. 실패해도 입력은 보존합니다.
개인 상세 변경은 저장 후 재조회까지 잠금을 유지합니다. 재조회 실패 시 입력을 유지하고 추가 변경을 막으며, "최신 상태 다시 확인" 성공 후 다시 변경할 수 있습니다.

## BE 전달 사항

FE 작업 중 확인한 BE 제약과 최소 변경 제안입니다. BE 반영·배포 전에는 FE에서 대체 구현하지 않습니다.

| 우선순위 | 요청 | 현재 제약 | 제안 | FE 영향 |
| --- | --- | --- | --- | --- |
| 1 | 독서 기록에 완독 정보 | `/reading-logs`에 완독일·상태 없음 | `completed_at` 등 추가 | 달력 "완독" 라벨 |
| 2 | 검색 결과 10개 초과 | 카카오에 `size: 10`만 전달, `page` 없음 | `page`(1~50) 전달 | "결과 더 보기" |
| 3 | 신규·기존 등록 구분 | 신규·기존 모두 200 | 신규 201·기존 200 | "이미 서재에 있음" 정확한 안내 |
| 4 | 오류 코드 | 409·422 `detail`이 영어 문장 | 최상위 `code` | 원인별 한국어 안내 |
| 5 | 검색 `isbn13` | FE가 `isbn`에서 ISBN13을 고름 | 항목별 `isbn13` | FE 정리 로직 삭제 |
| 6 | 날짜만 받는 상태 변경 | FE가 KST 시각으로 변환해 전송 | `started_date`·`completed_date` | FE 시각 변환·자정 보정 삭제, 기기 시계 오차 해소 |
| 7 | 허용 전환 제공 | FE가 전환 규칙을 복제 | 상세 `allowed_statuses` | FE 규칙 삭제 |
| 반영 | 서재 순서 바꾸기 | FE main `a82c21a` 운영 반영·검증 환경 통합 확인 | 서버 순서 저장·단일 항목 이동 API(아래 계약, BE main `2c2b6e7` 운영 반영) | 드래그·키보드로 순서 변경 |
| 후속 | 실제 책등 이미지·판형 | 카카오는 앞표지만 제공 | 데이터 출처 조사 | 책등이 꽂힌 서재 |

**진행 상황(2026-11-02):** 1~7번이 운영에 배포되었고(운영 OpenAPI 확인), FE가 검색 더 보기·201/200 안내·날짜 필드 전송·`allowed_statuses`·완독 라벨·오류 코드 안내로 전환했습니다. FE의 `pickIsbn13`·KST 시각 변환·전환 규칙 복제는 삭제했습니다.

## 서재 순서 변경 계약 (운영 반영)

BE가 제시한 204 응답과 `invalid_position` 코드를 포함해 아래 계약을 FE에서 수용합니다(2026-11-02). 기존 공통 API는 204에서 JSON을 읽지 않습니다. BE `728f8e2` 구현과 로컬 검증 API를 대조했고, 검증 계정 A/B로 실제 로그인·이동·새로고침 유지·21권 페이지 경계·같은 브라우저 계정 전환을 확인했습니다. 이후 BE main `2c2b6e7`·FE main `a82c21a` 운영 반영을 확인했습니다. 운영 계정의 실제 순서 이동·새로고침 저장 유지는 아직 검증하지 않았습니다.

- `PATCH /library/books/{user_book_id}/position`, 본문 `{ "after_user_book_id": "바로 앞에 둘 서재 항목 UUID" }`. 필드는 필수이며 `null`이면 맨 앞으로 이동합니다. 생략은 422 `validation_error`입니다. 경로와 본문의 ID는 모두 개인 `user_book_id`입니다.
- 성공은 본문 없는 204입니다. 이미 같은 위치인 요청도 204로 처리합니다.
- 미인증은 401, 이동 대상·기준 항목이 없거나 다른 계정 소유면 404 `Library book not found`입니다. 기준 항목이 자기 자신이면 422 `invalid_position`입니다. FE에서는 자기 자신·동일 위치 이동 요청을 만들지 않고 해당 코드에 한국어 안내를 표시합니다. 404는 최신 목록을 다시 조회합니다.
- BE는 본인 서재 전체 순서에서 기준 항목 바로 뒤로 이동해 순서를 저장하며, 조회하지 않은 페이지의 책을 보존합니다. `GET /library/books`는 저장된 순서로 기존 limit·offset을 유지하고 응답 필드를 추가하지 않습니다. FE가 숫자 순위를 계산하거나 전체 ID 배열을 보내지 않습니다.
- 기존 책의 초기 순서는 최신 등록순 유지, 신규 등록은 맨 앞입니다. 기존 책 재등록(200)은 위치를 바꾸지 않습니다. 이동은 개인 상세 `updated_at`을 바꾸지 않고 상태·기록·독서 체크 변경은 순서에 영향을 주지 않습니다. 삭제 후 나머지 책의 순서는 유지합니다.
- 같은 사용자의 이동·등록은 순서대로 처리합니다. 기준 항목의 위치는 실제 처리 시점 기준이며 나중에 처리된 이동 결과가 남습니다. 다른 계정의 순서는 바뀌지 않습니다.
- FE는 불러온 책 사이에서 마우스·터치 손잡이 드래그와 앞/뒤 버튼(키보드 가능) 이동을 지원합니다. 드래그 중 화면 가장자리에 닿으면 자동 스크롤하고, Escape는 손잡이 포커스와 관계없이 드래그를 취소합니다. 이동마다 저장하며 성공 후 offset 0부터 불러온 개수(최대 100개)를 한 번에 다시 조회합니다. 저장·재조회 중 이동·더 보기를 잠그고 결과 불명확 시 쓰기를 자동 반복하지 않습니다. 재조회 실패 시 기존 목록을 유지하고 "최신 순서 다시 확인" 성공 전 추가 이동을 막습니다. 이동 후 해당 손잡이, 다시 불러온 범위 밖이면 편집 버튼, 재조회 실패 시 재확인 버튼으로 포커스를 복구합니다.
- 반영 순서는 FE 검증 → BE PR·develop·main 반영 → 운영 DB migration `57f75310c7d5` → BE 운영 배포 → FE 운영 배포입니다. 검증 DB의 migration 적용은 BE 전달 사항이며 운영 DB 적용 완료로 해석하지 않습니다.

## 피드 1A 연동 착수 (2026-12-04)

사용자 전달 계약과 로컬 BE `app/main.py`, `schemas.py`, `models.py`를 기준으로 `src/lib/feed.ts`와 피드 화면을 연결했다. 실제 요청 경로·필드는 mock 브라우저로 검증했고 운영 응답 확인은 아직 하지 않았다. 기존 공개 후기 API·개인 노트 공개 범위는 변경하지 않는다.

- 목록: `/feed`, `/tags/{tag}/posts`, `/users/{public_id}/posts`, 댓글·답글·팔로워·팔로잉 모두 `{items,next_cursor}`. 기본 20건, 다음 조회는 응답 커서를 그대로 보낸다. 페이지 길이로 마지막 페이지를 추정하지 않는다.
- 사진: `POST /feed/photos` multipart `photo`, `client_photo_id`. 노트 사진 복사는 `POST /feed/photos/from-note` JSON `note_id`, `client_photo_id`. 신규 201·재시도 200. 응답 `{id,url}`에서 url은 null일 수 있다. 미사용 사진은 24시간 이후 정리될 수 있으므로 UI는 성공 확정 전 원본을 보존해야 한다.
- 게시물: `POST /posts`에 `client_post_id,body,tags,visibility,photo_ids`. `PATCH /posts/{id}`는 version 필수, 생략 필드는 유지하고 body만 null 허용. 생성·수정 응답을 해석할 수 없으면 성공으로 표시하지 않는다. 409 `post_conflict`, 422 `invalid_photo`는 입력을 보존해 재확인해야 한다.
- 좋아요·팔로우는 PUT/DELETE 204. 게시물·댓글 삭제도 204. 댓글 작성은 `client_comment_id,body,parent_id?`, 응답 `parent_id`는 최상위 댓글 ID다. 삭제된 부모 댓글의 author·body는 null이다.
- 프로필: `/users/{public_id}`에는 bio, post_count, follower_count, following_count, is_following, is_me가 있다. 로그인 ID를 공개 경로로 사용하지 않는다.
- 내 프로필은 기존 `GET /me/profile`의 `public_id,nickname,bio`를 사용한다. 첫 활동 전 public_id는 null이며, 소개 수정은 기존 `PATCH /me/profile`에 bio만 보낸다. 닉네임 수정은 계정 화면을 재사용한다.
- 노트 가져오기: 책별 기존 노트 목록에서 ID를 찾아 문장·생각을 채운다. 원래 노트와 공개 후기는 변경하지 않는다. 1B부터 사진 복사는 계정 임시글을 저장할 때 수행한다. 사진 최소 1장은 새 게시와 사진 목록 변경에 적용하며, 기존 텍스트 게시물의 조회·사진을 보내지 않는 수정은 허용한다.
- BE 1A 최종 문서(PR #56 develop 병합)를 확인했다. 사진 필수 오류는 422 `photo_required`이며 `blank_post`는 제거한다. 피드 운영 배포는 1A~1C 완료 후다. 사진별 책 태그와 전체/팔로잉 조회 방식은 별도 확정이 필요하다.

## 피드 1B — 계정 임시글 (2026-12-04 전달 계약)

사용자에게 전달받은 BE 계약을 기준으로 구현하고, 작업 중 추가된 로컬 BE `main.py`·`schemas.py`·`drafts.py`의 경로·응답·version·게시 재시도 규칙과 대조했다. 운영 연동은 미확인이며 검증은 실제 운영 쓰기가 아닌 mock API로 진행한다.

- `POST /drafts`: `client_draft_id`와 선택 `body,tags,visibility,photo_ids`. 신규 201, 동일 UUID 재시도는 임시글이 남아 있을 때만 처음 임시글 200. 게시·삭제 후 같은 생성 UUID를 보내면 새 임시글이 생긴다. 게시 결과는 생성 UUID가 아니라 `client_post_id`로 확인한다. 빈 임시글도 허용한다.
- `GET /drafts`: 페이지 없는 `{items:[...]}`, 최근 수정순·계정당 최대 20개. `GET /drafts/{id}`는 본인 상세다. 응답은 `id,body,tags,visibility,photos[{id,url}],version,created_at,updated_at`.
- `PATCH /drafts/{id}`: version 필수, 바뀐 필드만 보낸다. 409 `draft_conflict`에는 편집 내용을 보존하고 GET으로 최신 버전을 확인한다. 결과 불명 PATCH도 GET 확인 전 재전송하지 않는다.
- `POST /drafts/{id}/publish`: version·client_post_id 필수, 선택 필드로 최종 내용을 덮어쓸 수 있다. 성공하면 게시물 생성·사진 이전·임시글 삭제가 한 트랜잭션이며 신규 201·동일 게시 UUID 재시도 200이다. 임시글이 지워진 뒤에도 동일 게시 UUID로 확인하므로 게시 결과 불명 시 GET 404를 실패로 단정하지 않는다.
- `DELETE /drafts/{id}`: 204. 삭제 결과 불명은 목록/상세 GET으로 확인한다. 마지막 수정 후 90일 정리·탈퇴에도 사진이 함께 삭제된다.
- 연결된 사진은 미사용 사진 24시간 정리에서 제외된다. 사진 제거 PATCH·임시글 삭제가 성공하면 파일도 지운다. 다른 임시글이나 게시물에 연결된 사진은 409 `photo_in_use`. FE가 사진 삭제 API를 별도로 호출하지 않는다.
- 자동저장: 입력 중단 후 3초, 연속 입력 중에는 최대 10초 간격. 동시에 한 요청만 보내며 저장 중 추가 입력은 응답 version으로 이어서 저장한다. 429·충돌·결과 불명은 자동저장을 멈추고 수동 확인 전까지 입력을 보존한다. 생성/수정/삭제 합산 사용자당 분당 60회, 게시는 기존 게시 분당 10회와 합산한다.
- 409 `draft_limit_exceeded`: 계정당 20개 초과. 게시할 때 또는 게시물 수정에서 `photo_ids`로 사진을 전부 뺄 때 422 `photo_required`, 5장 초과는 `too_many_photos`. 사진을 보내지 않는 기존 게시물의 본문·공개 범위·태그 수정은 사진 수를 검사하지 않는다. 임시글 저장에는 사진 필수가 아니다.
- 태그 추천은 BE 운영 비활성에 맞춰 버튼을 비활성화하고 요청하지 않는다. 활성 계약은 `POST /posts/tag-suggestions {body?,tags?}` → `{tags:[...]}`, 최대 5개·사용자당 분당 30회·FE 3초 제한·실패/초과/빈 목록이면 사용자가 누른 게시 흐름에서 추천을 건너뛴다. 현재 활성화 분기는 구현하지 않으며, 서버 활성화와 FE 전환 방식을 확인한 뒤 연결한다. 비활성 응답은 503 `tag_suggestions_disabled`다.

## 피드 1C — 사진별 책 태그 (2026-12-08 전달 계약)

사용자가 전달한 BE 계약으로 FE를 구현했으며 로컬 BE `main.py`·`schemas.py`·`docs/frontend-api.md`의 1C 경로·필드·검증 규칙과 대조했다. 1C PR 병합 후 develop 문서가 최종본이며 병합·실제 연동은 별도 확인이 필요하다. 책 등록은 개인 서재 추가가 아니며 기존 개인 기록·공개 후기를 바꾸지 않는다.

- `PUT /catalog/books/{isbn13}`: 로그인 후 공통 책 등록, 신규 201·기존 200. 응답 `isbn13,title,authors,thumbnail_url`. 공급자 없음 404, 장애 502·504, 설정 누락 503, 사용자당 분당 30회. 검색·내 서재에서 고른 책을 태그에 넣기 전에 호출한다.
- 게시물·임시글 생성/수정, 임시글 게시의 선택 `book_tags`는 `[{photo_id,isbn13,x,y}]`. 보내면 전체 교체, `[]`는 전체 삭제, 생략은 유지한다. 사진 제거 시 해당 사진의 태그는 서버가 제거하며 사진 순서만 바꾸면 태그를 유지한다.
- 목록·상세의 사진은 `{id,url,books:[{isbn13,title,x,y}]}`이며 books는 항상 배열이다. FE는 이전 1A/1B 응답·사진 업로드 응답의 books 생략도 허용하되 존재하는 잘못된 태그는 성공으로 읽지 않는다.
- 사진당 같은 책은 한 번·최대 10권, 글 전체 서로 다른 책 최대 30권. 요청의 전체 태그가 50개(5장 × 10개)를 초과해도 `too_many_book_tags`다. 같은 책은 다른 사진에도 연결 가능하다. 좌표는 이미지 원본 영역 왼쪽 위 0,0~오른쪽 아래 1,1이며 표시 지점 중심으로 사용한다. 레터박스 여백은 좌표에 포함하지 않는다.
- 오류 422: `too_many_book_tags`, `too_many_books`, `invalid_book_tag`, `book_not_registered`, `validation_error`. 기존 version 충돌(`post_conflict`,`draft_conflict`)에 책 태그도 포함된다.
- 임시글 자동저장·이어쓰기·게시·응답 유실 확인에 책 태그를 포함한다. 책 미등록 오류에는 입력을 유지하고 자동저장을 멈춘다. 다음 수동 저장에서 태그의 책을 재등록하며, 429에는 대기 후 수동 재시도한다. 게시 UUID는 동일 작성 화면에서 유지한다.
