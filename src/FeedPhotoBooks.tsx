import { useId, useState } from 'react'
import { Link } from 'react-router'
import type { FeedBookTag } from './lib/feed'

export default function FeedPhotoBooks({ books, label }: { books: FeedBookTag[]; label: string }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  if (!books.length) return null
  return <>
    <button type="button" className="feed-book-toggle" aria-label={`${label} 책 태그 ${open ? '숨기기' : '보기'}`} aria-expanded={open} aria-controls={id} onClick={() => setOpen(value => !value)}><svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M12 5C8 3 5 3 2 4v15c3-1 6-1 10 1 4-2 7-2 10-1V4c-3-1-6-1-10 1ZM12 5v15" /></svg><span>{books.length}</span></button>
    <div id={id} hidden={!open} className="feed-book-tags">
      <div className="feed-book-labels">{books.map(book => <Link key={book.isbn13} className="feed-book-label" title={book.title} style={{ left: `${book.x * 100}%`, top: `clamp(0px, calc(${book.y * 100}% - 22px), calc(100% - 44px))`, transform: `translateX(${book.x < .25 ? '0' : book.x > .75 ? '-100%' : '-50%'})` }} to={`/catalog/${encodeURIComponent(book.isbn13)}`}>{book.title}</Link>)}</div>
      {books.length > 1 && <ul className="feed-book-list" aria-label={`${label} 태그된 책 전체`}>{books.map(book => <li key={book.isbn13}><Link to={`/catalog/${encodeURIComponent(book.isbn13)}`}>{book.title}</Link></li>)}</ul>}
    </div>
  </>
}
