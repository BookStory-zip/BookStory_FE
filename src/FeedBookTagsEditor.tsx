import { useEffect, useId, useRef, useState } from 'react'
import { getLibraryBooks, searchBooks, SEARCH_LAST_PAGE } from './lib/api'
import { withAccessToken } from './lib/auth'
import { commonErrorMessage } from './lib/errors'
import { registerFeedBook } from './lib/feed'
import type { FeedBookTag } from './lib/feed'
import useFeedCooldown from './useFeedCooldown'

type Props = {
  photo: { key: string; url: string | null; books?: FeedBookTag[] }
  allBooks: string[]
  onChange: (books: FeedBookTag[]) => void
  onClose: () => void
}
type Choice = { isbn13: string; title: string; authors: string[] }

export default function FeedBookTagsEditor({ photo, allBooks, onChange, onClose }: Props) {
  const id = useId()
  const books = photo.books ?? []
  const [selected, setSelected] = useState<string | null>(books[0]?.isbn13 ?? null)
  const [source, setSource] = useState<'search' | 'library'>('search')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Choice[] | null>(null)
  const [next, setNext] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const active = useRef(false)
  const locked = useRef(false)
  const xInput = useRef<HTMLInputElement>(null)
  const searched = useRef({ source, query: '' })
  const cooldown = useFeedCooldown()
  useEffect(() => { active.current = true; return () => { active.current = false } }, [])
  const find = async (page = 1) => {
    if (locked.current || cooldown.blocked) return
    const request = page === 1 ? { source, query: query.trim() } : searched.current
    if (request.source === 'search' && (!request.query || request.query.length > 200)) { setError('책 검색어를 1~200자로 입력해주세요.'); return }
    locked.current = true; setBusy(true); setError('')
    if (page === 1) { searched.current = request; setResults(null); setNext(null) }
    try {
      let choices: Choice[], more: boolean
      if (request.source === 'search') {
        const result = await searchBooks(request.query, page)
        choices = result.books.filter((book): book is typeof book & { isbn13: string } => book.isbn13 !== null)
        more = !result.isEnd && page < SEARCH_LAST_PAGE
      } else {
        const result = await withAccessToken(token => getLibraryBooks(token, 20, (page - 1) * 20, request.query ? { q: request.query } : {}))
        choices = result; more = result.length === 20
      }
      if (!active.current) return
      setResults(previous => [...new Map([...(page === 1 ? [] : previous ?? []), ...choices].map(book => [book.isbn13, book])).values()]); setNext(more ? page + 1 : null)
    } catch (failure) { if (active.current) { cooldown.block(failure); setError(commonErrorMessage(failure, '책을 찾지 못했어요. 다시 시도해주세요.')) } }
    finally { locked.current = false; if (active.current) setBusy(false) }
  }
  const choose = async (book: Choice) => {
    if (locked.current || cooldown.blocked || books.some(item => item.isbn13 === book.isbn13)) return
    if (books.length >= 10 || (!allBooks.includes(book.isbn13) && new Set(allBooks).size >= 30)) { setError('사진당 10권, 글 전체 서로 다른 책 30권까지 태그할 수 있어요.'); return }
    locked.current = true; setBusy(true); setError('')
    try {
      const registered = await withAccessToken(token => registerFeedBook(token, book.isbn13))
      if (active.current) { onChange([...books, { isbn13: registered.isbn13, title: registered.title, x: .5, y: .5 }]); setSelected(registered.isbn13) }
    } catch (failure) { if (active.current) { cooldown.block(failure); setError(commonErrorMessage(failure, '책을 등록하지 못했어요. 선택한 사진과 태그는 유지됩니다.')) } }
    finally { locked.current = false; if (active.current) setBusy(false) }
  }
  const tag = books.find(book => book.isbn13 === selected)
  const move = (x: number, y: number) => { if (!busy && tag) onChange(books.map(book => book.isbn13 === tag.isbn13 ? { ...book, x, y } : book)) }
  return <section className="feed-book-editor" aria-labelledby={`${id}-heading`}>
    <div className="feed-top"><h2 id={`${id}-heading`}>사진의 책 태그</h2><button type="button" className="secondary" disabled={busy} onClick={onClose}>태그 편집 완료</button></div>
    {photo.url && <button type="button" className="feed-tag-canvas" aria-label="사진에서 태그 위치 선택" disabled={!tag || busy} onClick={event => {
      if (event.detail === 0) { xInput.current?.focus(); return }
      const rect = event.currentTarget.getBoundingClientRect()
      move(Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)), Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)))
    }}><img src={photo.url} alt="책 태그 편집 사진" />{books.map(book => <span key={book.isbn13} className={`feed-book-marker ${selected === book.isbn13 ? 'is-selected' : ''}`} style={{ left: `${book.x * 100}%`, top: `${book.y * 100}%` }} />)}</button>}
    <ul className="feed-book-selections">{books.map(book => <li key={book.isbn13}><button type="button" className="secondary" aria-label={`${book.title} 위치 선택`} aria-pressed={selected === book.isbn13} disabled={busy} onClick={() => setSelected(book.isbn13)}>{book.title}</button><button type="button" className="link-button" disabled={busy} aria-label={`${book.title} 태그 삭제`} onClick={() => { onChange(books.filter(item => item.isbn13 !== book.isbn13)); if (selected === book.isbn13) setSelected(books.find(item => item.isbn13 !== book.isbn13)?.isbn13 ?? null) }}>삭제</button></li>)}</ul>
    {tag && <div className="feed-tag-position"><p>{tag.title} · 위치 조절</p><label htmlFor={`${id}-x`}>가로 위치</label><input ref={xInput} id={`${id}-x`} type="range" min="0" max="100" step="1" value={Math.round(tag.x * 100)} disabled={busy} onChange={event => move(Number(event.target.value) / 100, tag.y)} /><label htmlFor={`${id}-y`}>세로 위치</label><input id={`${id}-y`} type="range" min="0" max="100" step="1" value={Math.round(tag.y * 100)} disabled={busy} onChange={event => move(tag.x, Number(event.target.value) / 100)} /></div>}
    <label htmlFor={`${id}-source`}>책을 찾을 곳</label><select id={`${id}-source`} value={source} disabled={busy} onChange={event => { setSource(event.target.value as typeof source); setResults(null); setNext(null); setError('') }}><option value="search">도서 검색</option><option value="library">내 서재</option></select>
    <label htmlFor={`${id}-query`}>책 검색어</label><input id={`${id}-query`} value={query} disabled={busy} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void find() } }} />
    <button type="button" disabled={busy || cooldown.blocked} onClick={() => void find()}>책 찾기</button>
    {busy && <p role="status">책을 확인하는 중…</p>}{error && <p role="alert">{error}</p>}{cooldown.blocked && <p role="status">요청이 많아요. 잠시 후 다시 시도해주세요.</p>}
    {results?.length === 0 && <p>{next ? '이 페이지에 선택할 수 있는 책이 없어요. 더 보기를 눌러주세요.' : '검색 결과가 없습니다.'}</p>}
    <ul className="feed-book-results">{results?.map(book => <li key={book.isbn13}><button type="button" className="secondary" aria-label={`${book.title} 선택`} disabled={busy || cooldown.blocked || books.length >= 10 || books.some(item => item.isbn13 === book.isbn13) || (!allBooks.includes(book.isbn13) && new Set(allBooks).size >= 30)} onClick={() => void choose(book)}><span>{book.title}</span><small>{book.authors.join(', ')}</small></button></li>)}</ul>
    {next !== null && <button type="button" className="secondary" disabled={busy || cooldown.blocked} onClick={() => void find(next)}>책 더 보기</button>}
  </section>
}
