// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, test } from 'vitest'
import FeedPhotoBooks from './FeedPhotoBooks'
afterEach(cleanup)
test('사진별 책 아이콘으로 태그를 펼치고 공통 책 상세로 이동한다', () => {
  render(<MemoryRouter><FeedPhotoBooks label="사진 1" books={[{ isbn13: '9788936434120', title: '소년이 온다', x: 0, y: 1 }]} /><FeedPhotoBooks label="사진 2" books={[]} /></MemoryRouter>)
  expect(screen.queryByRole('link')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '사진 1 책 태그 보기' }))
  expect(screen.getAllByRole('link', { name: '소년이 온다' }).every(link => link.getAttribute('href') === '/catalog/9788936434120')).toBe(true)
  expect(screen.getByRole('button', { name: '사진 1 책 태그 숨기기' }).getAttribute('aria-expanded')).toBe('true')
  fireEvent.click(screen.getByRole('button', { name: '사진 1 책 태그 숨기기' }))
  expect(screen.queryByRole('link')).toBeNull()
})

test('같은 좌표의 10권도 전체 목록에서 각각 선택할 수 있고 닫으면 목록을 숨긴다', () => {
  const books = Array.from({ length: 10 }, (_, index) => ({ isbn13: `978000000${String(index).padStart(4, '0')}`, title: `겹친 책 ${index + 1}`, x: .5, y: .5 }))
  render(<MemoryRouter><FeedPhotoBooks label="사진 1" books={books} /></MemoryRouter>)
  expect(screen.queryByRole('list', { name: '사진 1 태그된 책 전체' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '사진 1 책 태그 보기' }))
  const list = screen.getByRole('list', { name: '사진 1 태그된 책 전체' })
  expect(within(list).getAllByRole('link')).toHaveLength(10)
  for (const book of books) expect(within(list).getByRole('link', { name: book.title }).getAttribute('href')).toBe(`/catalog/${book.isbn13}`)
  fireEvent.click(screen.getByRole('button', { name: '사진 1 책 태그 숨기기' }))
  expect(screen.queryByRole('list', { name: '사진 1 태그된 책 전체' })).toBeNull()
})
