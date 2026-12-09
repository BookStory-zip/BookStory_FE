// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import DraftList from './DraftList'
import { StrictMode } from 'react'
const mocks = vi.hoisted(() => ({ getDrafts: vi.fn(), deleteDraft: vi.fn() }))
vi.mock('./lib/supabase', () => ({ supabase: { auth: {} } }))
vi.mock('./lib/auth', async original => ({ ...await original<typeof import('./lib/auth')>(), withAccessToken: (request: (token: string) => Promise<unknown>) => request('token') }))
vi.mock('./lib/feed', async original => ({ ...await original<typeof import('./lib/feed')>(), ...mocks }))
const draft = { id: 'draft/1', body: '이어 쓸 글', tags: [], visibility: 'public', photos: [], version: 1, created_at: '2026-12-04T00:00:00Z', updated_at: '2026-12-04T00:00:00Z' }
beforeEach(() => { vi.resetAllMocks(); mocks.getDrafts.mockResolvedValue({ items: [draft] }) })
afterEach(cleanup)
test('StrictMode의 늦은 초기 목록이 이미 삭제한 항목을 복원하지 않는다', async () => {
  let finish!: (value: unknown) => void
  mocks.getDrafts.mockImplementationOnce(() => new Promise(resolve => { finish = resolve })).mockResolvedValueOnce({ items: [draft] })
  mocks.deleteDraft.mockResolvedValue(undefined)
  render(<StrictMode><MemoryRouter><DraftList /></MemoryRouter></StrictMode>)
  fireEvent.click(await screen.findByRole('button', { name: '이어 쓸 글 삭제' })); fireEvent.click(screen.getByRole('button', { name: '임시글 삭제' }))
  await screen.findByText('아직 임시글이 없어요.')
  await act(async () => finish({ items: [draft] }))
  expect(screen.queryByRole('link', { name: '이어 쓸 글' })).toBeNull()
})
test('페이지 없는 계정 목록과 인코딩한 이어쓰기 링크를 표시한다', async () => {
  render(<MemoryRouter><DraftList /></MemoryRouter>)
  expect((await screen.findByRole('link', { name: '이어 쓸 글' })).getAttribute('href')).toBe('/feed/drafts/draft%2F1/edit')
  expect(screen.getByText('1/20')).toBeTruthy()
})
test('사진까지 삭제됨을 확인한 후 한 번만 삭제하고 목록에서 제거한다', async () => {
  let finish!: () => void
  mocks.deleteDraft.mockImplementation(() => new Promise<void>(resolve => { finish = resolve }))
  render(<MemoryRouter><DraftList /></MemoryRouter>)
  fireEvent.click(await screen.findByRole('button', { name: '이어 쓸 글 삭제' }))
  const confirm = screen.getByRole('button', { name: '임시글 삭제' })
  fireEvent.click(confirm); fireEvent.click(confirm)
  expect(mocks.deleteDraft).toHaveBeenCalledTimes(1)
  await act(async () => finish())
  expect(await screen.findByText('아직 임시글이 없어요.')).toBeTruthy()
})
test('삭제 결과 불명은 삭제를 재전송하지 않고 목록 재조회로 확인한다', async () => {
  mocks.deleteDraft.mockRejectedValue(new TypeError('offline'))
  mocks.getDrafts.mockResolvedValueOnce({ items: [draft] }).mockResolvedValueOnce({ items: [] })
  render(<MemoryRouter><DraftList /></MemoryRouter>)
  fireEvent.click(await screen.findByRole('button', { name: '이어 쓸 글 삭제' })); fireEvent.click(screen.getByRole('button', { name: '임시글 삭제' }))
  await screen.findByRole('alert')
  expect(screen.getByRole('button', { name: '이어 쓸 글 삭제' }).hasAttribute('disabled')).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: '목록 새로고침' }))
  await waitFor(() => expect(screen.getByText('아직 임시글이 없어요.')).toBeTruthy())
  expect(mocks.deleteDraft).toHaveBeenCalledTimes(1)
})
