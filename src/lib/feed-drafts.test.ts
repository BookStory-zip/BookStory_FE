import { afterEach, expect, test, vi } from 'vitest'
import { ApiError, ApiResponseError } from './api'
import { getDrafts, getDraft, createDraft, updateDraft, deleteDraft, publishDraft } from './feed'
const draft = { id: 'draft/1', body: null, tags: [], visibility: 'public', photos: [], version: 1, created_at: '2026-12-04T00:00:00Z', updated_at: '2026-12-04T00:00:00Z' }
function response(data: unknown, status = 200) {
  vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.test')
  const fetch = vi.fn().mockImplementation(async () => status === 204 ? new Response(null, { status }) : Response.json(data, { status }))
  vi.stubGlobal('fetch', fetch)
  return fetch
}
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })
test('빈 임시글과 페이지 없는 목록·서명 실패 사진을 허용한다', async () => {
  response({ items: [draft, { ...draft, id: 'another', photos: [{ id: 'photo', url: null }] }] })
  expect((await getDrafts('token')).items).toHaveLength(2)
})
test.each([null, [], { items: [{}] }, { items: [{ ...draft, version: 0 }] }, { items: [{ ...draft, photos: [{ id: 'p', url: 'javascript:alert(1)' }] }] }])('잘못된 임시글 목록을 빈 목록으로 숨기지 않는다: %j', async data => {
  response(data); await expect(getDrafts('token')).rejects.toBeInstanceOf(ApiResponseError)
})
test('생성 재시도에 같은 UUID를 보내고 200·201을 모두 허용한다', async () => {
  const fetch = response(draft, 201)
  const input = { client_draft_id: 'uuid', body: null, photo_ids: [] }
  await createDraft('token', input)
  fetch.mockResolvedValueOnce(Response.json(draft))
  await createDraft('token', input)
  expect(fetch.mock.calls[0][1].body).toBe(fetch.mock.calls[1][1].body)
})
test('수정은 version·보낸 필드만 전송하고 경로 ID를 인코딩한다', async () => {
  const fetch = response(draft)
  await updateDraft('token', draft.id, { version: 1, body: null })
  expect(fetch.mock.calls[0][0]).toBe('https://api.example.test/drafts/draft%2F1')
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ version: 1, body: null })
})
test('상세와 수정 응답 ID가 다르면 성공으로 처리하지 않는다', async () => {
  response({ ...draft, id: 'wrong' })
  await expect(getDraft('token', 'requested')).rejects.toBeInstanceOf(ApiResponseError)
  await expect(updateDraft('token', 'requested', { version: 1 })).rejects.toBeInstanceOf(ApiResponseError)
})
test('삭제 204에는 JSON을 읽지 않는다', async () => {
  const fetch = response(null, 204)
  await deleteDraft('token', draft.id)
  expect(fetch.mock.calls[0][1].method).toBe('DELETE')
})
test('게시 재시도는 임시글 GET 없이 같은 client_post_id로 요청한다', async () => {
  const post = { ...draft, id: 'post', photos: [{ id: 'p', url: null }], author: { public_id: 'reader', nickname: '독서가' }, like_count: 0, liked_by_me: false, comment_count: 0, is_mine: true }
  const fetch = response(post)
  await publishDraft('token', draft.id, { version: 1, client_post_id: 'same-uuid' })
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(fetch.mock.calls[0][0]).toContain('/drafts/draft%2F1/publish')
})
test.each([[409, 'draft_conflict'], [409, 'draft_limit_exceeded'], [409, 'photo_in_use'], [422, 'photo_required'], [429, 'rate_limited']])('계약 오류를 유지하고 자동 재전송하지 않는다: %s %s', async (status, code) => {
  const fetch = response({ code }, status as number)
  await expect(updateDraft('token', draft.id, { version: 1 })).rejects.toMatchObject({ status, code } satisfies Partial<ApiError>)
  expect(fetch).toHaveBeenCalledTimes(1)
})
