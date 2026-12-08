// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { StrictMode } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import FeedEditor from './FeedEditor'
import { ApiError } from './lib/api'
const mocks = vi.hoisted(() => ({ getPost: vi.fn(), updatePost: vi.fn() }))
vi.mock('./lib/supabase', () => ({ supabase: { auth: {} } }))
vi.mock('./lib/auth', async original => ({ ...await original<typeof import('./lib/auth')>(), withAccessToken: (request: (token: string) => Promise<unknown>) => request('token') }))
vi.mock('./lib/feed', async original => ({ ...await original<typeof import('./lib/feed')>(), ...mocks }))
const post = { id: 'post1', author: { public_id: 'me', nickname: '독서가' }, body: '기존 본문', tags: ['독서'], visibility: 'public', photos: [{ id: 'oldphoto', url: null }], like_count: 0, liked_by_me: false, comment_count: 0, is_mine: true, version: 1, created_at: '2026-12-04T00:00:00Z', updated_at: '2026-12-04T00:00:00Z' }
function mount() { render(<MemoryRouter initialEntries={['/feed/posts/post1/edit']}><Routes><Route path="/feed/posts/:postId/edit" element={<FeedEditor />} /><Route path="/feed/posts/:postId" element={<p>게시물 상세</p>} /></Routes></MemoryRouter>) }
beforeEach(() => { vi.resetAllMocks(); mocks.getPost.mockResolvedValue(post); mocks.updatePost.mockResolvedValue(post) })
afterEach(cleanup)

test('사진 없는 기존 글도 사진을 보내지 않는 본문 수정은 허용한다', async () => {
  mocks.getPost.mockResolvedValue({ ...post, photos: [] })
  mount(); await screen.findByText('기존 본문', { selector: 'textarea' })
  fireEvent.change(screen.getByLabelText('본문'), { target: { value: '사진 없이 본문만 수정' } })
  fireEvent.click(screen.getByRole('button', { name: '수정 저장' }))
  await screen.findByText('게시물 상세')
  expect(mocks.updatePost.mock.calls[0][2]).toEqual({ version: 1, body: '사진 없이 본문만 수정' })
})

test('태그 좌표만 수정해도 PATCH에 포함하고 응답 유실 뒤 GET으로 확인한다', async () => {
  const tagged = { ...post, photos: [{ id: 'oldphoto', url: null, books: [{ isbn13: '9788936434120', title: '소년이 온다', x: .5, y: .5 }] }] }
  mocks.getPost.mockResolvedValueOnce(tagged).mockResolvedValueOnce({ ...tagged, version: 2, photos: [{ ...tagged.photos[0], books: [{ ...tagged.photos[0].books[0], x: .75 }] }] })
  mocks.updatePost.mockRejectedValueOnce(new TypeError('offline'))
  mount(); await screen.findByText('기존 본문', { selector: 'textarea' })
  fireEvent.click(screen.getByRole('button', { name: '1번 사진 책 태그 편집' }))
  fireEvent.change(screen.getByLabelText('가로 위치'), { target: { value: '75' } })
  fireEvent.click(screen.getByRole('button', { name: '태그 편집 완료' }))
  fireEvent.click(screen.getByRole('button', { name: '수정 저장' }))
  fireEvent.click(await screen.findByRole('button', { name: '같은 요청으로 결과 확인' }))
  await screen.findByText('게시물 상세')
  expect(mocks.updatePost).toHaveBeenCalledTimes(1)
  expect(mocks.updatePost.mock.calls[0][2]).toEqual({ version: 1, book_tags: [{ photo_id: 'oldphoto', isbn13: '9788936434120', x: .75, y: .5 }] })
})

test('StrictMode의 늦은 첫 조회가 게시물 수정 입력을 덮지 않는다', async () => {
  let finish!: (value: unknown) => void
  mocks.getPost.mockImplementationOnce(() => new Promise(resolve => { finish = resolve })).mockResolvedValueOnce({ ...post, body: '최신 본문', version: 2 })
  render(<StrictMode><MemoryRouter initialEntries={['/feed/posts/post1/edit']}><Routes><Route path="/feed/posts/:postId/edit" element={<FeedEditor />} /></Routes></MemoryRouter></StrictMode>)
  await screen.findByText('최신 본문', { selector: 'textarea' })
  fireEvent.change(screen.getByLabelText('본문'), { target: { value: '작성 중인 수정' } })
  await act(async () => finish(post))
  expect((screen.getByLabelText('본문') as HTMLTextAreaElement).value).toBe('작성 중인 수정')
})

test('수정 응답 유실 뒤 이미 저장된 글이면 GET으로 확인하고 PATCH를 반복하지 않는다', async () => {
  mocks.getPost.mockResolvedValueOnce(post).mockResolvedValueOnce({ ...post, version: 2, body: '내 수정' })
  mocks.updatePost.mockRejectedValueOnce(new TypeError('offline'))
  mount(); await screen.findByText('기존 본문', { selector: 'textarea' })
  fireEvent.change(screen.getByLabelText('본문'), { target: { value: '내 수정' } })
  fireEvent.click(screen.getByRole('button', { name: '수정 저장' }))
  fireEvent.click(await screen.findByRole('button', { name: '같은 요청으로 결과 확인' }))
  await screen.findByText('게시물 상세')
  expect(mocks.updatePost).toHaveBeenCalledTimes(1)
  expect(mocks.updatePost.mock.calls[0][2]).toEqual({ version: 1, body: '내 수정' })
})
test('수정 결과 조회가 실패하면 입력을 잠근 채 PATCH를 다시 보내지 않는다', async () => {
  mocks.getPost.mockResolvedValueOnce(post).mockRejectedValueOnce(new TypeError('offline'))
  mocks.updatePost.mockRejectedValueOnce(new TypeError('offline'))
  mount(); await screen.findByText('기존 본문', { selector: 'textarea' })
  fireEvent.change(screen.getByLabelText('본문'), { target: { value: '내 수정' } })
  fireEvent.click(screen.getByRole('button', { name: '수정 저장' }))
  fireEvent.click(await screen.findByRole('button', { name: '같은 요청으로 결과 확인' }))
  await waitFor(() => expect(mocks.getPost).toHaveBeenCalledTimes(2))
  expect(mocks.updatePost).toHaveBeenCalledTimes(1)
  expect((screen.getByLabelText('본문') as HTMLTextAreaElement).value).toBe('내 수정')
})
test('수정 응답 유실 후 원래 버전이면 GET 확인 뒤에만 변경 필드를 재전송한다', async () => {
  mocks.getPost.mockResolvedValue(post)
  mocks.updatePost.mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce({ ...post, version: 2, visibility: 'followers' })
  mount(); await screen.findByText('기존 본문', { selector: 'textarea' })
  fireEvent.change(screen.getByLabelText('공개 범위'), { target: { value: 'followers' } })
  fireEvent.click(screen.getByRole('button', { name: '수정 저장' }))
  fireEvent.click(await screen.findByRole('button', { name: '같은 요청으로 결과 확인' }))
  await screen.findByText('게시물 상세')
  expect(mocks.updatePost.mock.calls[1][2]).toEqual({ version: 1, visibility: 'followers' })
  expect(mocks.getPost.mock.invocationCallOrder[1]).toBeLessThan(mocks.updatePost.mock.invocationCallOrder[1])
})
test('수정 충돌은 내용을 보존하고 사용자가 최신 버전을 선택한 후에만 다시 저장한다', async () => {
  mocks.getPost.mockResolvedValueOnce(post).mockResolvedValueOnce({ ...post, version: 2, body: '다른 기기 본문' })
  mocks.updatePost.mockRejectedValueOnce(new ApiError(409, 'conflict', 'post_conflict')).mockResolvedValueOnce({ ...post, version: 3 })
  mount(); await screen.findByText('기존 본문', { selector: 'textarea' }); fireEvent.change(screen.getByLabelText('본문'), { target: { value: '내 수정' } }); fireEvent.click(screen.getByRole('button', { name: '수정 저장' }))
  fireEvent.click(await screen.findByRole('button', { name: /최신 버전 기준으로 저장 준비/ }))
  expect((screen.getByLabelText('본문') as HTMLTextAreaElement).value).toBe('내 수정')
  fireEvent.click(screen.getByRole('button', { name: '수정 저장' })); await screen.findByText('게시물 상세')
  expect(mocks.updatePost.mock.calls[1][2]).toMatchObject({ version: 2, body: '내 수정' })
})
