// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { useState } from 'react'
import FeedBookTagsEditor from './FeedBookTagsEditor'
import type { FeedBookTag } from './lib/feed'
const mocks = vi.hoisted(() => ({ searchBooks: vi.fn(), registerFeedBook: vi.fn() }))
vi.mock('./lib/supabase', () => ({ supabase: { auth: {} } }))
vi.mock('./lib/auth', async original => ({ ...await original<typeof import('./lib/auth')>(), withAccessToken: (run: (token: string) => unknown) => run('token') }))
vi.mock('./lib/api', async original => ({ ...await original<typeof import('./lib/api')>(), searchBooks: mocks.searchBooks }))
vi.mock('./lib/feed', async original => ({ ...await original<typeof import('./lib/feed')>(), registerFeedBook: mocks.registerFeedBook }))
const book = { isbn13: '9788936434120', title: '소년이 온다', authors: ['한강'], thumbnail_url: null }
afterEach(() => { cleanup(); vi.resetAllMocks() })
function Editor({ initial = [] }: { initial?: FeedBookTag[] }) {
  const [books, setBooks] = useState(initial)
  return <FeedBookTagsEditor photo={{ key: 'p', url: '/photo.jpg', books }} allBooks={books.map(item => item.isbn13)} onChange={setBooks} onClose={() => {}} />
}
test('검색한 책을 공통 책으로 등록한 뒤 사진에 붙이고 키보드로 좌표를 바꾼다', async () => {
  mocks.searchBooks.mockResolvedValue({ books: [{ ...book, thumbnail: null }], isEnd: true }); mocks.registerFeedBook.mockResolvedValue(book)
  render(<Editor />)
  fireEvent.change(screen.getByLabelText('책 검색어'), { target: { value: '소년' } })
  fireEvent.click(screen.getByRole('button', { name: '책 찾기' }))
  fireEvent.click(await screen.findByRole('button', { name: '소년이 온다 선택' }))
  await screen.findByRole('button', { name: '소년이 온다 위치 선택' })
  expect(mocks.registerFeedBook).toHaveBeenCalledWith('token', book.isbn13)
  fireEvent.change(screen.getByLabelText('가로 위치'), { target: { value: '75' } })
  expect(screen.getByLabelText('가로 위치')).toHaveProperty('value', '75')
  fireEvent.click(screen.getByRole('button', { name: '사진에서 태그 위치 선택' }), { detail: 0 })
  expect(document.activeElement).toBe(screen.getByLabelText('가로 위치'))
  expect(screen.getByLabelText('가로 위치')).toHaveProperty('value', '75')
  fireEvent.click(screen.getByRole('button', { name: '소년이 온다 태그 삭제' }))
  expect(screen.queryByRole('button', { name: '소년이 온다 위치 선택' })).toBeNull()
})
test('숨겨진 ISBN 결과만 있어도 isEnd가 false이면 다음 검색 페이지를 받는다', async () => {
  mocks.searchBooks.mockResolvedValueOnce({ books: [{ ...book, isbn13: null }], isEnd: false }).mockResolvedValueOnce({ books: [{ ...book, thumbnail: null }], isEnd: true })
  render(<Editor />)
  fireEvent.change(screen.getByLabelText('책 검색어'), { target: { value: '소년' } })
  fireEvent.click(screen.getByRole('button', { name: '책 찾기' }))
  fireEvent.click(await screen.findByRole('button', { name: '책 더 보기' }))
  await screen.findByRole('button', { name: '소년이 온다 선택' })
  expect(mocks.searchBooks).toHaveBeenLastCalledWith('소년', 2)
})
test('이미 붙인 책은 다시 등록하지 않는다', async () => {
  mocks.searchBooks.mockResolvedValue({ books: [{ ...book, thumbnail: null }], isEnd: true }); mocks.registerFeedBook.mockRejectedValue(new Error('offline'))
  render(<Editor initial={[{ ...book, x: 0, y: 1 }]} />)
  fireEvent.change(screen.getByLabelText('책 검색어'), { target: { value: '소년' } })
  fireEvent.click(screen.getByRole('button', { name: '책 찾기' }))
  await waitFor(() => expect(screen.getByRole('button', { name: '소년이 온다 선택' })).toHaveProperty('disabled', true))
  expect(mocks.registerFeedBook).not.toHaveBeenCalled()
})

test('등록 실패는 기존 태그를 지우지 않고 같은 선택으로 다시 시도할 수 있다', async () => {
  mocks.searchBooks.mockResolvedValue({ books: [{ ...book, thumbnail: null }], isEnd: true })
  mocks.registerFeedBook.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(book)
  render(<Editor initial={[{ isbn13: '9788936433598', title: '기존 책', x: 0, y: 1 }]} />)
  fireEvent.change(screen.getByLabelText('책 검색어'), { target: { value: '소년' } })
  fireEvent.click(screen.getByRole('button', { name: '책 찾기' }))
  fireEvent.click(await screen.findByRole('button', { name: '소년이 온다 선택' }))
  await screen.findByRole('alert')
  expect(screen.getByRole('button', { name: '기존 책 위치 선택' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '소년이 온다 선택' }))
  await screen.findByRole('button', { name: '소년이 온다 위치 선택' })
  expect(mocks.registerFeedBook).toHaveBeenCalledTimes(2)
})

test.each([10, 30])('사진당 10권·전체 30권 제한에서 추가 등록을 막는다: %s', async count => {
  mocks.searchBooks.mockResolvedValue({ books: [{ ...book, thumbnail: null }], isEnd: true })
  const existing = Array.from({ length: count }, (_, index) => ({ isbn13: `978000000${String(index).padStart(4, '0')}`, title: `책 ${index}`, x: .5, y: .5 }))
  render(<FeedBookTagsEditor photo={{ key: 'p', url: null, books: existing.slice(0, count === 10 ? 10 : 1) }} allBooks={existing.map(item => item.isbn13)} onChange={() => {}} onClose={() => {}} />)
  fireEvent.change(screen.getByLabelText('책 검색어'), { target: { value: '소년' } })
  fireEvent.click(screen.getByRole('button', { name: '책 찾기' }))
  await waitFor(() => expect(screen.getByRole('button', { name: '소년이 온다 선택' })).toHaveProperty('disabled', true))
  expect(mocks.registerFeedBook).not.toHaveBeenCalled()
})
