// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import FeedEditor from './FeedEditor'
import { ApiError } from './lib/api'
const mocks = vi.hoisted(() => ({ getPost: vi.fn(), createPost: vi.fn(), updatePost: vi.fn(), uploadFeedPhoto: vi.fn(), getReadingNotes: vi.fn(), copyNotePhoto: vi.fn() }))
vi.mock('./lib/supabase', () => ({ supabase: { auth: {} } }))
vi.mock('./lib/auth', async original => ({ ...await original<typeof import('./lib/auth')>(), withAccessToken: (request: (token: string) => Promise<unknown>) => request('token') }))
vi.mock('./lib/feed', async original => ({ ...await original<typeof import('./lib/feed')>(), ...mocks }))
vi.mock('./lib/api', async original => ({ ...await original<typeof import('./lib/api')>(), getReadingNotes: mocks.getReadingNotes }))
vi.mock('./NotePhotoEditor', () => ({ default: ({ file, onConfirm }: { file: File; onConfirm: (file: File) => void }) => <button onClick={() => onConfirm(file)}>이 사진 사용</button> }))
const post = { id: 'post1', author: { public_id: 'me', nickname: '독서가' }, body: '기존 본문', tags: ['독서'], visibility: 'public', photos: [{ id: 'oldphoto', url: null }], like_count: 0, liked_by_me: false, comment_count: 0, is_mine: true, version: 1, created_at: '2026-12-04T00:00:00Z', updated_at: '2026-12-04T00:00:00Z' }
function mount(edit = false) { render(<MemoryRouter initialEntries={[edit ? '/feed/posts/post1/edit' : '/feed/new']}><Routes><Route path="/feed/new" element={<FeedEditor />} /><Route path="/feed/posts/:postId/edit" element={<FeedEditor />} /><Route path="/feed/posts/:postId" element={<p>게시물 상세</p>} /></Routes></MemoryRouter>) }
async function photo(name = 'photo.jpg') {
  fireEvent.change(screen.getByLabelText('사진 선택'), { target: { files: [new File(['image'], name, { type: 'image/jpeg' })] } })
  fireEvent.click(await screen.findByRole('button', { name: '이 사진 사용' }))
}
beforeEach(() => { vi.resetAllMocks(); vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:photo'), revokeObjectURL: vi.fn() })); mocks.getPost.mockResolvedValue(post); mocks.createPost.mockResolvedValue(post); mocks.updatePost.mockResolvedValue(post); mocks.uploadFeedPhoto.mockResolvedValue({ id: 'newphoto', url: null }) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

test('수정 응답 유실 뒤 이미 저장된 글이면 GET으로 확인하고 PATCH를 반복하지 않는다', async () => {
  mocks.getPost.mockResolvedValueOnce(post).mockResolvedValueOnce({ ...post, version: 2, body: '내 수정' })
  mocks.updatePost.mockRejectedValueOnce(new TypeError('offline'))
  mount(true); await screen.findByText('기존 본문', { selector: 'textarea' })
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
  mount(true); await screen.findByText('기존 본문', { selector: 'textarea' })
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
  mount(true); await screen.findByText('기존 본문', { selector: 'textarea' })
  fireEvent.change(screen.getByLabelText('공개 범위'), { target: { value: 'followers' } })
  fireEvent.click(screen.getByRole('button', { name: '수정 저장' }))
  fireEvent.click(await screen.findByRole('button', { name: '같은 요청으로 결과 확인' }))
  await screen.findByText('게시물 상세')
  expect(mocks.updatePost.mock.calls[1][2]).toEqual({ version: 1, visibility: 'followers' })
  expect(mocks.getPost.mock.invocationCallOrder[1]).toBeLessThan(mocks.updatePost.mock.invocationCallOrder[1])
})
test('사진이 없으면 게시를 막고 본문과 공개 범위를 유지한다', async () => {
  mount(); fireEvent.change(screen.getByLabelText('본문'), { target: { value: '사진을 곧 추가' } }); fireEvent.click(screen.getByRole('button', { name: '게시' }))
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', '사진을 한 장 이상 선택해주세요.')
  expect(mocks.createPost).not.toHaveBeenCalled(); expect((screen.getByLabelText('공개 범위') as HTMLSelectElement).value).toBe('public')
})
test('사진 업로드 성공 뒤 게시가 실패해도 사진을 다시 올리지 않고 같은 게시 UUID로 확인한다', async () => {
  mocks.createPost.mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce(post)
  mount(); await photo(); fireEvent.change(screen.getByLabelText('본문'), { target: { value: '내 이야기' } }); fireEvent.click(screen.getByRole('button', { name: '게시' }))
  fireEvent.click(await screen.findByRole('button', { name: '같은 요청으로 결과 확인' }))
  await screen.findByText('게시물 상세'); expect(mocks.uploadFeedPhoto).toHaveBeenCalledTimes(1)
  expect(mocks.createPost.mock.calls[0]).toEqual(mocks.createPost.mock.calls[1])
})
test('업로드 실패는 원본 파일과 사진 UUID를 유지해 재시도한다', async () => {
  mocks.uploadFeedPhoto.mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce({ id: 'newphoto', url: null })
  mount(); await photo(); fireEvent.click(screen.getByRole('button', { name: '게시' })); await screen.findByRole('alert')
  fireEvent.click(screen.getByRole('button', { name: '게시' })); await screen.findByText('게시물 상세')
  expect(mocks.uploadFeedPhoto.mock.calls[0]).toEqual(mocks.uploadFeedPhoto.mock.calls[1])
})
test('수정 충돌은 내용을 보존하고 사용자가 최신 버전을 선택한 후에만 다시 저장한다', async () => {
  mocks.getPost.mockResolvedValueOnce(post).mockResolvedValueOnce({ ...post, version: 2, body: '다른 기기 본문' })
  mocks.updatePost.mockRejectedValueOnce(new ApiError(409, 'conflict', 'post_conflict')).mockResolvedValueOnce({ ...post, version: 3 })
  mount(true); await screen.findByText('기존 본문', { selector: 'textarea' }); fireEvent.change(screen.getByLabelText('본문'), { target: { value: '내 수정' } }); fireEvent.click(screen.getByRole('button', { name: '수정 저장' }))
  fireEvent.click(await screen.findByRole('button', { name: /최신 버전 기준으로 저장 준비/ }))
  expect((screen.getByLabelText('본문') as HTMLTextAreaElement).value).toBe('내 수정')
  fireEvent.click(screen.getByRole('button', { name: '수정 저장' })); await screen.findByText('게시물 상세')
  expect(mocks.updatePost.mock.calls[1][2]).toMatchObject({ version: 2, body: '내 수정' })
})
test('업로드 429는 입력을 유지하고 대기 중 다시 보내지 않는다', async () => {
  mocks.uploadFeedPhoto.mockRejectedValue(new ApiError(429, 'rate', 'rate_limited', 5))
  mount(); await photo(); fireEvent.click(screen.getByRole('button', { name: '게시' })); await screen.findByRole('status')
  const button = screen.getByRole('button', { name: '게시' }); expect(button.hasAttribute('disabled')).toBe(true)
  fireEvent.click(button); expect(mocks.uploadFeedPhoto).toHaveBeenCalledTimes(1)
  await waitFor(() => expect(screen.getByAltText('선택한 사진 1')).toBeTruthy())
})
test('노트는 현재 계정 API로 가져오고 게시할 때만 사진을 복사한다', async () => {
  mocks.getReadingNotes.mockResolvedValue([{ id: 'note1', quote: '좋아하는 문장', thought: '나의 생각', has_photo: true, photo_url: null }])
  mocks.copyNotePhoto.mockResolvedValue({ id: 'copied-photo', url: null })
  render(<MemoryRouter initialEntries={['/feed/new?book=book1&note=note1']}><Routes><Route path="/feed/new" element={<FeedEditor />} /><Route path="/feed/posts/:postId" element={<p>게시물 상세</p>} /></Routes></MemoryRouter>)
  await screen.findByText('좋아하는 문장\n\n나의 생각', { selector: 'textarea', normalizer: value => value })
  expect(mocks.getReadingNotes).toHaveBeenCalledWith('token', 'book1', 100, 0)
  expect(mocks.copyNotePhoto).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: '게시' })); await screen.findByText('게시물 상세')
  expect(mocks.copyNotePhoto.mock.calls[0].slice(0, 2)).toEqual(['token', 'note1'])
  expect(mocks.createPost.mock.calls[0][1].photo_ids).toEqual(['copied-photo'])
})
