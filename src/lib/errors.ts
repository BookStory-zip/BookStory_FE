import { isAuthError, isAuthRetryableFetchError } from '@supabase/supabase-js'
import { ApiError, ApiResponseError } from './api'
import { SessionMissingError } from './auth'

export const isTimeout = (error: unknown) =>
  error instanceof DOMException && (error.name === 'TimeoutError' || error.name === 'AbortError')

// 연결 실패·시간 초과·SDK의 재시도 가능 오류는 인증 실패가 아니라 연결 문제다.
export const isNetworkFailure = (error: unknown) =>
  error instanceof TypeError || isTimeout(error) || isAuthRetryableFetchError(error)

export const isAuthFailure = (error: unknown) =>
  !isNetworkFailure(error) &&
  (error instanceof SessionMissingError ||
    isAuthError(error) ||
    (error instanceof ApiError && error.status === 401))

// 서버에 반영됐는지 알 수 없는 쓰기 실패. 다시 보내지 않고 서버 상태를 확인한다.
export const isUnclearWrite = (error: unknown) =>
  error instanceof TypeError ||
  error instanceof ApiResponseError ||
  error instanceof SyntaxError ||
  isTimeout(error) ||
  (error instanceof ApiError && [500, 502, 504].includes(error.status))

export const RELOGIN_MESSAGE = '로그인 정보를 확인할 수 없습니다. 다시 로그인해주세요.'

// 담기 429는 서버가 저장하지 않은 상태다. 다시 보내도 되는지 분명히 알린다.
export const ADD_RATE_LIMITED = '요청이 많아 서재에 담지 못했습니다. 잠시 후 다시 시도해주세요.'

export const NICKNAME_RULE = '닉네임은 2~20자의 한글·영문·숫자와 공백(한 칸)·_·-만 쓸 수 있어요.'

// BE가 409·422에 붙이는 원인 코드별 안내. 영어 detail은 보여 주지 않는다.
const CODE_MESSAGES: Record<string, string> = {
  photo_required: '사진을 한 장 이상 선택해주세요.',
  too_many_book_tags: '사진 한 장에는 책을 최대 10권까지 태그할 수 있어요.',
  too_many_books: '한 글에는 서로 다른 책을 최대 30권까지 태그할 수 있어요.',
  invalid_book_tag: '사진의 책 태그와 위치를 확인해주세요.',
  book_not_registered: '등록되지 않은 책이 있어요. 입력은 유지했으며 다시 저장하면 책을 재등록합니다.',
  draft_conflict: '다른 기기에서 임시글을 수정했어요. 최신 내용을 확인해주세요.',
  draft_limit_exceeded: '임시글은 20개까지 보관할 수 있어요. 기존 임시글을 정리해주세요.',
  too_many_photos: '사진은 최대 5장까지 올릴 수 있어요.',
  invalid_photo: '사용할 수 없는 사진이 있어요. 사진을 다시 선택해주세요.',
  too_many_tags: '태그는 최대 10개까지 입력해주세요.',
  invalid_tag: '태그는 30자 이하의 글자·숫자·밑줄만 입력해주세요.',
  cannot_follow_self: '본인은 팔로우할 수 없어요.',
  invalid_parent: '답글을 남길 댓글을 확인해주세요.',
  invalid_cursor: '목록을 다시 불러온 뒤 이어서 확인해주세요.',
  photo_in_use: '다른 게시물이나 임시글에서 사용 중인 사진이에요. 다시 선택해주세요.',
  post_conflict: '다른 기기에서 수정했어요. 최신 게시물을 확인해주세요.',
  invalid_transition: '지금 상태에서는 이 상태로 바꿀 수 없습니다. 최신 상태를 확인해주세요.',
  // 상태 날짜와 달력·통계 조회 범위가 같은 코드를 쓴다.
  date_order: '날짜 순서가 올바르지 않습니다. 날짜를 확인해주세요.',
  future_date: '오늘 이후 날짜는 선택할 수 없어요.',
  date_too_old: '오늘을 포함한 최근 7일만 체크하거나 취소할 수 있어요.',
  ambiguous_dates: '날짜 입력이 겹쳤습니다. 다시 시도해주세요.',
  invalid_date_fields: '이 상태에서는 고른 날짜를 저장할 수 없습니다.',
  reading_check_not_allowed: '읽는 중인 책만 오늘 체크할 수 있습니다.',
  date_range: '조회 기간이 너무 깁니다. 366일 이내로 조회해주세요.',
  blank_query: '검색어를 입력해주세요.',
  validation_error: '입력값을 확인해주세요.',
  review_memo_required: '공개 후기를 남기려면 메모를 입력해주세요.',
  invalid_position: '책을 자기 자신 뒤로 옮길 수 없습니다. 순서를 다시 확인해주세요.',
  rate_limited: '요청이 많습니다. 잠시 후 다시 시도해주세요.',
  invalid_nickname: NICKNAME_RULE,
  shelf_limit_exceeded: '책장은 30개까지 만들 수 있어요.',
  shelf_name_conflict: '같은 이름의 책장이 이미 있어요. 다른 이름을 입력해주세요.',
  recent_login_required: '보안을 위해 비밀번호를 다시 입력해주세요.',
  account_deletion_failed: '계정 삭제를 마치지 못했습니다. 기록은 이미 지워졌으니 다시 시도해주세요.',
  internal_error: '서버에 문제가 생겼습니다. 잠시 후 다시 시도해주세요.',
  page_out_of_range: '쪽수 범위를 확인해주세요. 현재 쪽은 전체 쪽수를 넘을 수 없어요.',
  progress_not_allowed: '읽는 중·중단·포기 상태에서만 현재 쪽을 기록할 수 있어요. 최신 상태를 불러왔습니다.',
}

export function codeMessage(error: unknown): string | undefined {
  return error instanceof ApiError && error.code ? CODE_MESSAGES[error.code] : undefined
}

// 화면 공통 안내. 404·409처럼 화면마다 뜻이 다른 상태는 호출하는 쪽에서 먼저 처리한다.
export function commonErrorMessage(error: unknown, failed: string): string {
  if (isAuthFailure(error)) return RELOGIN_MESSAGE
  if (isTimeout(error)) return '서버 응답이 없습니다. 잠시 후 다시 시도해주세요.'
  if (isNetworkFailure(error)) {
    return '서버에 연결하지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.'
  }
  const byCode = codeMessage(error)
  if (byCode) return byCode
  if (error instanceof ApiError && error.status === 503) {
    return '서버가 잠시 응답할 수 없습니다. 잠시 후 다시 시도해주세요.'
  }
  if (error instanceof ApiError) return `${failed}. (${error.status})`
  return `${failed}. 잠시 후 다시 시도해주세요.`
}
