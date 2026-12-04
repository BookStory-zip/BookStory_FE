// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import FeedPage from './FeedPage'
import type { FeedPost } from './lib/feed'
import { ApiError } from './lib/api'
const mocks = vi.hoisted(() => ({ getFeed: vi.fn(), getPost: vi.fn(), setPostLike: vi.fn(), getComments: vi.fn(), getReplies: vi.fn(), createComment: vi.fn(), deleteComment: vi.fn(), getUserProfile: vi.fn(), getUserPosts: vi.fn(), setUserFollow: vi.fn() }))
vi.mock('./lib/supabase', () => ({ supabase: { auth: {} } }))
vi.mock('./lib/auth', async original => ({ ...await original<typeof import('./lib/auth')>(), withAccessToken: (request: (token: string) => Promise<unknown>) => request('token') }))
vi.mock('./lib/feed', async original => ({ ...await original<typeof import('./lib/feed')>(), ...mocks }))
const post: FeedPost = { id: 'post1', author: { public_id: 'reader', nickname: '독서가' }, body: '오늘의 독서', tags: ['책'], visibility: 'public', photos: [{ id: 'photo1', url: null }], like_count: 0, liked_by_me: false, comment_count: 0, is_mine: false, version: 1, created_at: '2026-12-04T01:00:00Z', updated_at: '2026-12-04T01:00:00Z' }
function mount(path = '/feed') { render(<MemoryRouter initialEntries={[path]}><Routes><Route path="feed/*" element={<FeedPage />} /></Routes></MemoryRouter>) }
beforeEach(() => { vi.resetAllMocks(); mocks.getComments.mockResolvedValue({ items: [], next_cursor: null }); mocks.getPost.mockResolvedValue(post) })
afterEach(cleanup)
const comment = (id: string) => ({ id, parent_id: null, author: post.author, body: `댓글 ${id}`, created_at: post.created_at, is_deleted: false, is_mine: true, can_delete: true, reply_count: 0 })
test('두 번째 페이지 댓글 삭제 후에도 나머지 댓글과 펼친 스레드를 유지한다', async () => {
  mocks.getComments.mockResolvedValueOnce({ items: [comment('a')], next_cursor: 'second' }).mockResolvedValueOnce({ items: [comment('b'), comment('c')], next_cursor: null }).mockResolvedValueOnce({ items: [comment('a')], next_cursor: 'fresh-second' }).mockResolvedValueOnce({ items: [comment('c')], next_cursor: null })
  mocks.getReplies.mockResolvedValue({ items: [], next_cursor: null }); mocks.deleteComment.mockResolvedValue(undefined)
  mount('/feed/posts/post1'); await screen.findByText('댓글 a'); fireEvent.click(screen.getByRole('button', { name: '더 보기' }))
  const c = (await screen.findByText('댓글 c')).closest('article')!
  fireEvent.click(within(c).getByRole('button', { name: /답글 0개/ }))
  fireEvent.click(within(screen.getByText('댓글 b').closest('article')!).getByRole('button', { name: '삭제' }))
  fireEvent.click(screen.getByRole('button', { name: '댓글 삭제' }))
  await waitFor(() => expect(mocks.getComments).toHaveBeenCalledTimes(4))
  expect(screen.getByText('댓글 c')).toBeTruthy(); expect(screen.queryByText('댓글 b')).toBeNull()
  expect(within(screen.getByText('댓글 c').closest('article')!).getByRole('button', { name: '답글 접기' })).toBeTruthy()
})
test('더 보기 중 삭제하면 새로고침으로 대체하고 늦은 이전 페이지를 버린다', async () => {
  let release!: (value: unknown) => void
  mocks.getComments.mockResolvedValueOnce({ items: [comment('a')], next_cursor: 'second' }).mockImplementationOnce(() => new Promise(resolve => { release = resolve })).mockResolvedValueOnce({ items: [comment('new')], next_cursor: null })
  mocks.deleteComment.mockResolvedValue(undefined)
  mount('/feed/posts/post1'); await screen.findByText('댓글 a'); fireEvent.click(screen.getByRole('button', { name: '더 보기' }))
  fireEvent.click(within(screen.getByText('댓글 a').closest('article')!).getByRole('button', { name: '삭제' }))
  fireEvent.click(screen.getByRole('button', { name: '댓글 삭제' }))
  await screen.findByText('댓글 new')
  await act(async () => release({ items: [comment('stale')], next_cursor: null }))
  expect(screen.queryByText('댓글 a')).toBeNull(); expect(screen.queryByText('댓글 stale')).toBeNull()
})
test('두 번째 페이지에 답글을 달아도 펼친 댓글과 서버 답글 수가 유지된다', async () => {
  mocks.getComments.mockResolvedValueOnce({ items: [comment('a')], next_cursor: 'second' }).mockResolvedValueOnce({ items: [comment('b')], next_cursor: null }).mockResolvedValueOnce({ items: [comment('a')], next_cursor: 'fresh' }).mockResolvedValueOnce({ items: [{ ...comment('b'), reply_count: 1 }], next_cursor: null })
  mocks.getReplies.mockResolvedValue({ items: [], next_cursor: null })
  mocks.createComment.mockResolvedValue({ ...comment('reply'), parent_id: 'b', body: '새 답글' })
  mount('/feed/posts/post1'); await screen.findByText('댓글 a'); fireEvent.click(screen.getByRole('button', { name: '더 보기' }))
  const b = (await screen.findByText('댓글 b')).closest('article')!
  fireEvent.click(within(b).getByRole('button', { name: /답글 0개/ }))
  fireEvent.change(await within(b).findByRole('textbox'), { target: { value: '새 답글' } })
  fireEvent.click(within(b).getByRole('button', { name: '답글 등록' }))
  await waitFor(() => expect(mocks.getComments).toHaveBeenCalledTimes(4))
  expect(screen.getByText('댓글 b')).toBeTruthy(); expect(await screen.findByText('새 답글')).toBeTruthy()
  fireEvent.click(within(screen.getByText('댓글 b').closest('article')!).getByRole('button', { name: '답글 접기' }))
  expect(screen.getByRole('button', { name: /답글 1개/ })).toBeTruthy()
})
test('여러 사진 주소 갱신은 게시물 조회 하나를 공유한다', async () => {
  let release!: (value: unknown) => void
  mocks.getFeed.mockResolvedValue({ items: [{ ...post, photos: [{ id: 'one', url: null }, { id: 'two', url: null }] }], next_cursor: null })
  mocks.getPost.mockImplementation(() => new Promise(resolve => { release = resolve }))
  mount(); const buttons = await screen.findAllByRole('button', { name: '사진 다시 불러오기' })
  fireEvent.click(buttons[0]); fireEvent.click(buttons[1]); expect(mocks.getPost).toHaveBeenCalledTimes(1)
  await act(async () => release(post))
})
test('짧거나 빈 페이지도 커서가 있으면 이어서 조회하고 중복 글은 한 번만 보인다', async () => {
  mocks.getFeed.mockResolvedValueOnce({ items: [post], next_cursor: 'second' }).mockResolvedValueOnce({ items: [], next_cursor: 'third' }).mockResolvedValueOnce({ items: [post, { ...post, id: 'post2', body: '두 번째 글' }], next_cursor: null })
  mount(); await screen.findByText('오늘의 독서')
  fireEvent.click(screen.getByRole('button', { name: '더 보기' }))
  await waitFor(() => expect(mocks.getFeed).toHaveBeenCalledWith('token', 'second'))
  await waitFor(() => expect(screen.getByRole('button', { name: '더 보기' }).hasAttribute('disabled')).toBe(false))
  fireEvent.click(screen.getByRole('button', { name: '더 보기' }))
  await screen.findByText('두 번째 글'); expect(screen.getAllByText('오늘의 독서')).toHaveLength(1)
  expect(screen.queryByRole('button', { name: '더 보기' })).toBeNull()
})
test('사진 주소 실패는 게시물 하나만 다시 조회한다', async () => {
  mocks.getFeed.mockResolvedValue({ items: [post], next_cursor: null }); mount()
  fireEvent.click(await screen.findByRole('button', { name: '사진 다시 불러오기' }))
  await waitFor(() => expect(mocks.getPost).toHaveBeenCalledWith('token', 'post1'))
  expect(mocks.getFeed).toHaveBeenCalledTimes(1)
})
test('좋아요는 중복 클릭을 막고 서버 결과를 표시한다', async () => {
  let finish!: () => void
  mocks.getFeed.mockResolvedValue({ items: [post], next_cursor: null })
  mocks.setPostLike.mockImplementation(() => new Promise<void>(resolve => { finish = resolve }))
  mocks.getPost.mockResolvedValue({ ...post, liked_by_me: true, like_count: 1 })
  mount(); const button = await screen.findByRole('button', { name: /좋아요 0/ })
  fireEvent.click(button); fireEvent.click(button); expect(mocks.setPostLike).toHaveBeenCalledTimes(1)
  finish(); await screen.findByRole('button', { name: /좋아요 1/ })
})
test('댓글 실패 뒤 같은 UUID와 내용으로 재시도한다', async () => {
  mocks.createComment.mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce({ id: 'comment', parent_id: null, author: post.author, body: '좋은 책이에요', created_at: post.created_at, is_deleted: false, is_mine: true, can_delete: true, reply_count: 0 })
  mount('/feed/posts/post1'); const input = await screen.findByRole('textbox')
  fireEvent.change(input, { target: { value: '좋은 책이에요' } }); fireEvent.click(screen.getByRole('button', { name: '댓글 등록' }))
  fireEvent.click(await screen.findByRole('button', { name: '같은 내용으로 다시 시도' }))
  await waitFor(() => expect(mocks.createComment).toHaveBeenCalledTimes(2))
  expect(mocks.createComment.mock.calls[0]).toEqual(mocks.createComment.mock.calls[1])
})
test('다음 페이지 실패를 재시도해도 기존 글과 커서를 잃지 않는다', async () => {
  mocks.getFeed.mockResolvedValueOnce({ items: [post], next_cursor: 'second' }).mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce({ items: [{ ...post, id: 'post2', body: '다음 글' }], next_cursor: null })
  mount(); await screen.findByText('오늘의 독서'); fireEvent.click(screen.getByRole('button', { name: '더 보기' }))
  fireEvent.click(await screen.findByRole('button', { name: '다시 불러오기' }))
  await screen.findByText('다음 글'); expect(screen.getByText('오늘의 독서')).toBeTruthy()
  expect(mocks.getFeed.mock.calls[2]).toEqual(['token', 'second'])
})
test('사진 주소 갱신에서 접근 불가 404가 오면 캐시된 사진과 본문을 숨긴다', async () => {
  mocks.getFeed.mockResolvedValue({ items: [post], next_cursor: null }); mocks.getPost.mockRejectedValue(new ApiError(404))
  mount(); fireEvent.click(await screen.findByRole('button', { name: '사진 다시 불러오기' }))
  await screen.findByText('삭제되었거나 볼 수 없는 게시물이에요.')
  expect(screen.queryByText('오늘의 독서')).toBeNull()
})
test('좋아요 결과가 불명확하면 다시 보내지 않고 조회로 확인한다', async () => {
  mocks.getFeed.mockResolvedValue({ items: [post], next_cursor: null }); mocks.setPostLike.mockRejectedValue(new TypeError('offline'))
  mount(); fireEvent.click(await screen.findByRole('button', { name: /좋아요 0/ }))
  await screen.findByRole('button', { name: '상태 다시 확인' })
  expect(screen.getByRole('button', { name: /좋아요 0/ }).hasAttribute('disabled')).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: '상태 다시 확인' }))
  await waitFor(() => expect(screen.getByRole('button', { name: /좋아요 0/ }).hasAttribute('disabled')).toBe(false))
  expect(mocks.setPostLike).toHaveBeenCalledTimes(1)
})
test('팔로우 결과는 서버 프로필로 확인하고 내 서재 기록은 조회하지 않는다', async () => {
  const profile = { public_id: 'reader', nickname: '독서가', bio: '소개', post_count: 0, follower_count: 0, following_count: 0, is_me: false, is_following: false }
  mocks.getUserProfile.mockResolvedValueOnce(profile).mockResolvedValueOnce({ ...profile, is_following: true, follower_count: 1 })
  mocks.getUserPosts.mockResolvedValue({ items: [], next_cursor: null })
  mocks.setUserFollow.mockResolvedValue(undefined)
  mount('/feed/users/reader'); fireEvent.click(await screen.findByRole('button', { name: '팔로우' }))
  await screen.findByRole('button', { name: '팔로잉 취소' }); expect(mocks.setUserFollow).toHaveBeenCalledWith('token', 'reader', true)
})
