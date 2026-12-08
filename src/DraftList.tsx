import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import ConfirmDialog from './ConfirmDialog'
import useFeedCooldown from './useFeedCooldown'
import { withAccessToken } from './lib/auth'
import { ApiError } from './lib/api'
import { commonErrorMessage, isUnclearWrite } from './lib/errors'
import { deleteDraft, getDrafts } from './lib/feed'
import type { FeedDraft } from './lib/feed'

export default function DraftList() {
  const [items, setItems] = useState<FeedDraft[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState<FeedDraft | null>(null)
  const [unclear, setUnclear] = useState(false)
  const [failedImages, setFailedImages] = useState<string[]>([])
  const active = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const busy = useRef(false)
  const { blocked, block } = useFeedCooldown()
  useEffect(() => {
    active.current = true
    let live = true
    const isCurrent = () => active.current && live
    void withAccessToken(getDrafts).then(result => { if (isCurrent()) setItems(result.items) }).catch(failure => { if (isCurrent()) { block(failure); setError(commonErrorMessage(failure, '임시글 목록을 불러오지 못했어요.')) } }).finally(() => { if (isCurrent()) setLoading(false) })
    return () => { live = false; active.current = false }
  }, [block])
  const reload = async () => {
    if (busy.current || loading || blocked) return
    busy.current = true; setLoading(true); setError('')
    try {
      const result = await withAccessToken(getDrafts)
      if (active.current) { setItems(result.items); setFailedImages([]); setUnclear(false) }
    } catch (failure) { if (active.current) { block(failure); setError(commonErrorMessage(failure, '임시글 목록을 불러오지 못했어요.')) } }
    finally { busy.current = false; if (active.current) setLoading(false) }
  }
  const remove = async () => {
    if (!confirming || busy.current || loading || blocked || unclear) return
    const id = confirming.id
    busy.current = true; setLoading(true); setConfirming(null); setError('')
    try { await withAccessToken(token => deleteDraft(token, id)); if (active.current) { setItems(previous => previous?.filter(item => item.id !== id) ?? []); heading.current?.focus() } }
    catch (failure) {
      if (!active.current) return
      if (failure instanceof ApiError && failure.status === 404) { setItems(previous => previous?.filter(item => item.id !== id) ?? []); heading.current?.focus() }
      else { block(failure); setUnclear(isUnclearWrite(failure)); setError(commonErrorMessage(failure, '삭제 결과를 확인하지 못했어요. 목록을 새로고침한 뒤 확인해주세요.')) }
    } finally { busy.current = false; if (active.current) setLoading(false) }
  }
  return <section className="feed-drafts"><h1 ref={heading} tabIndex={-1}>임시글</h1><p className="result-note">계정에 최대 20개까지 보관해요. 마지막 수정 후 90일이 지나면 사진과 함께 삭제됩니다.</p>
    <div className="feed-actions"><Link to="/feed/new">새 글 쓰기</Link><button className="secondary" disabled={loading || blocked} onClick={() => void reload()}>목록 새로고침</button>{items && <span>{items.length}/20</span>}</div>
    {error && <p role="alert">{error}</p>}{loading && <p role="status">불러오는 중…</p>}
    {items?.length === 0 && <p>아직 임시글이 없어요.</p>}
    <ul className="feed-draft-list">{items?.map(draft => <li key={draft.id} className="detail-card">
      <Link to={`/feed/drafts/${encodeURIComponent(draft.id)}/edit`}><h2>{draft.body?.trim() ? [...draft.body.trim()].slice(0, 60).join('') : draft.photos.length ? '사진이 있는 임시글' : '빈 임시글'}</h2></Link>
      {draft.photos[0] && (draft.photos[0].url && !failedImages.includes(draft.id) ? <img src={draft.photos[0].url} alt="임시글 첫 사진" loading="lazy" onError={() => setFailedImages(previous => [...previous, draft.id])} /> : <p className="result-note">사진을 불러오지 못했어요. 목록을 새로고침해주세요.</p>)}
      <p>사진 {draft.photos.length}장 · {draft.visibility === 'public' ? '전체 공개 예정' : '팔로워 공개 예정'}</p><div className="feed-draft-meta"><time dateTime={draft.updated_at}>{new Date(draft.updated_at).toLocaleString('ko-KR')}</time>
      <button type="button" className="link-button" disabled={loading || unclear || blocked} aria-label={`${draft.body?.trim() || '빈 임시글'} 삭제`} onClick={() => setConfirming(draft)}>삭제</button></div>
    </li>)}</ul>
    <ConfirmDialog open={confirming !== null} title="임시글을 삭제할까요?" message="모든 기기에서 임시글과 사진이 삭제되고 되돌릴 수 없어요." confirmLabel="임시글 삭제" danger onCancel={() => setConfirming(null)} onConfirm={() => void remove()} />
  </section>
}
