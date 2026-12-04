import { afterEach, expect, test, vi } from 'vitest'
import { ApiError, ApiResponseError, PHOTO_UPLOAD_TIMEOUT_MS } from './api'
import { normalizePostTags } from './feed'
import { createPost, getFeed, getPost, getComments, createComment, uploadFeedPhoto, updatePost, setPostLike, getUserProfile, getFollowUsers, validatePost, getMyFeedProfile, updateFeedBio } from './feed'

const post = { id: 'post-1', author: { public_id: 'reader-1', nickname: '독서가' }, body: null, tags: ['독서'], visibility: 'public', photos: [{ id: 'photo-1', url: null }], like_count: 0, liked_by_me: false, comment_count: 0, is_mine: true, version: 1, created_at: '2026-12-04T00:00:00Z', updated_at: '2026-12-04T00:00:00Z' }
function respond(body: unknown) {
  vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.test')
  const fetch = vi.fn().mockResolvedValue(Response.json(body))
  vi.stubGlobal('fetch', fetch)
  return fetch
}
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks() })

test('태그는 정규화 후 중복을 합치고 처음 입력한 순서를 유지한다', () => {
  expect(normalizePostTags('＃Ｂｏｏｋ, book, # 소년이 온다 , 독서_기록')).toEqual(['book', '소년이온다', '독서_기록'])
  expect(normalizePostTags('#')).toEqual([''])
})

test('첫 활동 전 공개 ID가 없는 내 프로필을 허용하고 소개만 수정한다', async () => {
  const fetch = respond({ public_id: null, nickname: null, bio: null })
  await expect(getMyFeedProfile('token')).resolves.toEqual({ public_id: null, nickname: null, bio: null })
  fetch.mockResolvedValueOnce(Response.json({ public_id: null, nickname: null, bio: '매일 읽어요' }))
  await updateFeedBio('token', '매일 읽어요')
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ bio: '매일 읽어요' })
})

test('목록이 짧거나 비어도 서버의 불투명 커서를 보존하고 그대로 인코딩한다', async () => {
  const fetch = respond({ items: [], next_cursor: 'next/+=' })
  await expect(getFeed('token', 'previous/+ =')).resolves.toEqual({ items: [], next_cursor: 'next/+=' })
  expect(fetch.mock.calls[0][0]).toBe('https://api.example.test/feed?limit=20&cursor=previous%2F%2B+%3D')
  expect(fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer token')
})

test.each([null, [], { items: [], next_cursor: 2 }, { items: [{}], next_cursor: null }, { items: [{ ...post, version: 0 }], next_cursor: null }, { items: [{ ...post, photos: [{ id: 'photo-1', url: 'javascript:alert(1)' }] }], next_cursor: null }])('잘못된 피드 응답을 빈 목록으로 바꾸지 않는다: %j', async data => {
  respond(data)
  await expect(getFeed('token')).rejects.toThrow('피드 응답')
})

test('사진 URL 발급 실패는 사진 자체가 없는 것으로 처리하지 않는다', async () => {
  respond(post)
  await expect(getPost('token', 'post-1')).resolves.toEqual(post)
})

test('다른 게시물의 상세 응답은 쓰기·사진 갱신 대상으로 사용하지 않는다', async () => {
  respond(post)
  await expect(getPost('token', 'post-2')).rejects.toThrow('피드 응답')
})

test.each([200, 201])('글 생성 재시도는 같은 client_post_id와 사진 순서를 유지한다: %i', async status => {
  const fetch = respond(post)
  fetch.mockResolvedValueOnce(Response.json(post, { status }))
  const input = { client_post_id: 'client-1', body: null, tags: ['독서'], visibility: 'public' as const, photo_ids: ['photo-2', 'photo-1'] }
  await expect(createPost('token', input)).resolves.toEqual(post)
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual(input)
})

test('생성 성공 뒤 잘못된 응답은 결과 불명으로 구분한다', async () => {
  respond({ id: 'post-1' })
  await expect(createPost('token', { client_post_id: 'client-1', body: null, tags: [], visibility: 'public', photo_ids: ['photo-1'] })).rejects.toBeInstanceOf(ApiResponseError)
})

test('사진 업로드는 UUID·파일만 multipart로 보내고 긴 업로드 제한을 재사용한다', async () => {
  const fetch = respond({ id: 'photo-1', url: null })
  const timeout = vi.spyOn(AbortSignal, 'timeout')
  const file = new File(['image'], 'book.jpg', { type: 'image/jpeg' })
  await uploadFeedPhoto('token', file, 'client-photo-1')
  const init = fetch.mock.calls[0][1]
  expect(init.body.get('client_photo_id')).toBe('client-photo-1')
  expect(init.body.get('photo')).toBe(file)
  expect(init.headers['Content-Type']).toBeUndefined()
  expect(timeout).toHaveBeenCalledWith(PHOTO_UPLOAD_TIMEOUT_MS)
})

test('수정은 version을 필수로 보내며 생략한 필드를 null로 채우지 않는다', async () => {
  const fetch = respond(post)
  await updatePost('token', 'post-1', { version: 3, body: null })
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ version: 3, body: null })
})

test.each([[409, 'post_conflict'], [422, 'invalid_photo'], [429, 'rate_limited']] as const)('쓰기 실패 %i %s를 숨기거나 자동으로 재전송하지 않는다', async (status, code) => {
  const fetch = respond(post)
  fetch.mockImplementation(() => Promise.resolve(Response.json({ detail: 'Write failed', code }, { status, headers: { 'Retry-After': '30' } })))
  await expect(updatePost('token', 'post-1', { version: 1, photo_ids: ['expired'] })).rejects.toMatchObject({ status, code, retryAfter: 30 })
  expect(fetch).toHaveBeenCalledTimes(1)
})

test('좋아요 설정·해제의 204는 JSON을 읽지 않는다', async () => {
  const fetch = respond(null)
  fetch.mockImplementation(() => Promise.resolve(new Response(null, { status: 204 })))
  await setPostLike('token', 'post-1', true)
  await setPostLike('token', 'post-1', false)
  expect(fetch.mock.calls.map(([, init]) => init.method)).toEqual(['PUT', 'DELETE'])
})

test('삭제된 부모 댓글은 작성자·본문 null과 답글 수를 보존한다', async () => {
  const comment = { id: 'comment-1', parent_id: null, author: null, body: null, is_deleted: true, reply_count: 1, is_mine: false, can_delete: false, created_at: post.created_at }
  respond({ items: [comment], next_cursor: null })
  await expect(getComments('token', 'post-1')).resolves.toEqual({ items: [comment], next_cursor: null })
})

test('답글 작성은 같은 UUID와 최상위 parent_id로 보낸다', async () => {
  const comment = { id: 'reply-1', parent_id: 'parent-1', author: post.author, body: '좋은 문장', is_deleted: false, reply_count: 0, is_mine: true, can_delete: true, created_at: post.created_at }
  const fetch = respond(comment)
  const input = { client_comment_id: 'client-comment-1', body: '좋은 문장', parent_id: 'parent-1' }
  await expect(createComment('token', 'post-1', input)).resolves.toEqual(comment)
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual(input)
})

test('프로필·팔로워 목록은 public_id를 경로에 쓰고 인증 ID를 가정하지 않는다', async () => {
  const profile = { public_id: 'public/reader', nickname: '독서가', bio: null, post_count: 2, follower_count: 3, following_count: 1, is_following: true, is_me: false }
  const fetch = respond(profile)
  await expect(getUserProfile('token', 'public/reader')).resolves.toEqual(profile)
  fetch.mockResolvedValueOnce(Response.json({ items: [profile], next_cursor: 'more' }))
  await getFollowUsers('token', 'public/reader', 'followers')
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(['https://api.example.test/users/public%2Freader', 'https://api.example.test/users/public%2Freader/followers?limit=20'])
})

test('피드 작성은 사진 1~5장 필수·본문 2000자이며 이모지도 한 글자로 센다', () => {
  expect(validatePost('', [])).toContain('사진')
  expect(validatePost('', ['photo-1'])).toBeNull()
  expect(validatePost('📚'.repeat(2000), ['photo-1'])).toBeNull()
  expect(validatePost('📚'.repeat(2001), ['photo-1'])).toContain('2000')
  expect(validatePost('', Array.from({ length: 6 }, (_, i) => String(i)))).toContain('5')
  expect(validatePost('', ['same', 'same'])).toContain('중복')
})

test('잘못된 커서는 서버 오류를 유지해 재시작 안내를 할 수 있게 한다', async () => {
  const fetch = respond(null)
  fetch.mockResolvedValueOnce(Response.json({ detail: 'Invalid cursor', code: 'invalid_cursor' }, { status: 422 }))
  await expect(getFeed('token', 'bad')).rejects.toBeInstanceOf(ApiError)
})
