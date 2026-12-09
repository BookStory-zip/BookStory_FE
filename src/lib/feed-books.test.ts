import { afterEach, expect, test, vi } from 'vitest'
import { ApiResponseError } from './api'
import { contentChanges, getDraft, photoBookTags, registerFeedBook } from './feed'

const book = { isbn13: '9788936434120', title: '소년이 온다', x: 0, y: 1 }
const draft = { id: 'd', body: null, tags: [], visibility: 'public' as const, photos: [{ id: 'p', url: null, books: [book] }], version: 1, created_at: '2026-12-08T00:00:00Z', updated_at: '2026-12-08T00:00:00Z' }
function respond(data: unknown, status = 200) {
  vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.test')
  const fetch = vi.fn().mockResolvedValue(Response.json(data, { status })); vi.stubGlobal('fetch', fetch); return fetch
}
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })
test('공통 책 등록은 개인 서재에 담지 않고 ISBN 경로 PUT을 사용한다', async () => {
  const data = { isbn13: book.isbn13, title: book.title, authors: ['한강'], thumbnail_url: null }
  const fetch = respond(data, 201)
  expect(await registerFeedBook('token', book.isbn13)).toEqual(data)
  expect(fetch.mock.calls[0][0]).toBe(`https://api.example.test/catalog/books/${book.isbn13}`)
  expect(fetch.mock.calls[0][1].method).toBe('PUT')
})
test('책 등록 응답의 ISBN이 다르면 태그로 사용하지 않는다', async () => {
  respond({ isbn13: '9791190000001', title: '다른 책', authors: [], thumbnail_url: null })
  await expect(registerFeedBook('token', book.isbn13)).rejects.toBeInstanceOf(ApiResponseError)
})
test.each([{ ...book, x: 1.01 }, { ...book, y: null }, { ...book, isbn13: 'bad' }, { ...book, title: null }])('잘못된 사진별 책 태그를 성공으로 읽지 않는다: %j', async invalid => {
  respond({ ...draft, photos: [{ ...draft.photos[0], books: [invalid] }] })
  await expect(getDraft('token', 'd')).rejects.toBeInstanceOf(ApiResponseError)
})
test('태그만 수정하거나 모두 지울 때만 book_tags를 PATCH에 포함한다', () => {
  const content = { body: null, tags: [], visibility: 'public' as const, photo_ids: ['p'], book_tags: [{ photo_id: 'p', isbn13: book.isbn13, x: 0, y: 1 }] }
  expect(contentChanges(draft, content)).toEqual({ version: 1 })
  expect(contentChanges(draft, { ...content, book_tags: [{ ...content.book_tags[0], x: 0.3 }] })).toEqual({ version: 1, book_tags: [{ ...content.book_tags[0], x: 0.3 }] })
  expect(contentChanges(draft, { ...content, book_tags: [] })).toEqual({ version: 1, book_tags: [] })
})
test('사진을 뺀 요청은 서버의 태그 자동 제거를 사용한다', () => {
  expect(contentChanges(draft, { body: null, tags: [], visibility: 'public', photo_ids: [], book_tags: [] })).toEqual({ version: 1, photo_ids: [] })
})

test('같은 10권을 사진 5장에 반복 태그한 최대 50개를 보존한다', async () => {
  const books = Array.from({ length: 10 }, (_, index) => ({ ...book, isbn13: `978000000${String(index).padStart(4, '0')}` }))
  const photos = Array.from({ length: 5 }, (_, index) => ({ id: `photo${index}`, url: null, books }))
  respond({ ...draft, photos })
  const loaded = await getDraft('token', draft.id)
  expect(photoBookTags(loaded.photos)).toHaveLength(50)
  expect(new Set(photoBookTags(loaded.photos).map(tag => tag.isbn13)).size).toBe(10)
})
