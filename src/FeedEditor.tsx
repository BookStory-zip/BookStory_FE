import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import FeedFields from './FeedFields'
import type { ComposerPhoto } from './FeedFields'
import { withAccessToken } from './lib/auth'
import { ApiError } from './lib/api'
import { commonErrorMessage, isUnclearWrite } from './lib/errors'
import { notePhotoError } from './lib/notes'
import { updatePost, deletePost, getPost, uploadFeedPhoto, validateDraft, normalizePostTags, contentChanges, photoBookTags, registerTaggedBooks } from './lib/feed'
import type { FeedPost, FeedVisibility, PostContent } from './lib/feed'
import useFeedCooldown from './useFeedCooldown'
import ConfirmDialog from './ConfirmDialog'

export default function FeedEditor() {
  const { postId = '' } = useParams()
  const navigate = useNavigate()
  const [original, setOriginal] = useState<FeedPost | null>(null)
  const [ready, setReady] = useState(false)
  const [body, setBody] = useState('')
  const [tags, setTags] = useState('')
  const [visibility, setVisibility] = useState<FeedVisibility>('public')
  const [photos, setPhotos] = useState<ComposerPhoto[]>([])
  const [photoEditing, setPhotoEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [unclear, setUnclear] = useState(false)
  const [conflict, setConflict] = useState<FeedPost | null>(null)
  const [confirming, setConfirming] = useState<'leave' | 'delete' | null>(null)
  const [leaveTarget, setLeaveTarget] = useState('/feed')
  const locked = useRef(false)
  const active = useRef(false)
  const pending = useRef<PostContent | null>(null)
  const dirty = useRef(false)
  const needsBookRegistration = useRef(false)
  const cooldown = useFeedCooldown()
  useEffect(() => {
    active.current = true
    let live = true
    const isCurrent = () => active.current && live
    if (postId) void withAccessToken(token => getPost(token, postId)).then(post => {
      if (!isCurrent()) return
      if (!post.is_mine) { setError('본인의 게시물만 수정할 수 있어요.'); return }
      setOriginal(post); setBody(post.body ?? ''); setTags(post.tags.join(', ')); setVisibility(post.visibility)
      setPhotos(post.photos.map(photo => ({ ...photo, key: photo.id, clientId: crypto.randomUUID() }))); setReady(true)
    }).catch(failure => { if (isCurrent()) setError(commonErrorMessage(failure, '게시물을 불러오지 못했어요.')) })
    const leave = (event: BeforeUnloadEvent) => { if (dirty.current || locked.current) event.preventDefault() }
    const followLink = (event: MouseEvent) => {
      const anchor = event.target instanceof Element ? event.target.closest('a') : null
      if (!anchor || anchor.target === '_blank' || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const target = new URL(anchor.href)
      if (target.origin !== window.location.origin || (!dirty.current && !locked.current)) return
      event.preventDefault(); event.stopPropagation()
      if (!locked.current) { setLeaveTarget(target.pathname + target.search + target.hash); setConfirming('leave') }
    }
    window.addEventListener('beforeunload', leave)
    document.addEventListener('click', followLink, true)
    return () => { live = false; active.current = false; window.removeEventListener('beforeunload', leave); document.removeEventListener('click', followLink, true) }
  }, [postId])
  const disabled = busy || unclear || !ready
  const save = async () => {
    if (locked.current || !ready || cooldown.blocked) return
    const photosChanged = JSON.stringify(photos.map(photo => photo.id)) !== JSON.stringify(original?.photos.map(photo => photo.id))
    const problem = photosChanged && !photos.length ? '사진을 한 장 이상 선택해주세요.' : validateDraft(body, photos.map(photo => photo.key))
    const enteredTags = normalizePostTags(tags)
    if (problem || enteredTags.length > 10 || enteredTags.some(tag => !/^[\p{L}\p{N}_]+$/u.test(tag) || [...tag].length > 30)) { setError(problem ?? '태그는 30자 이하의 글자·숫자·밑줄로 최대 10개까지 입력해주세요.'); return }
    locked.current = true; setBusy(true); setError('')
    let checking = Boolean(postId && unclear)
    let uploading = false
    let registering = false
    try {
      if (checking && postId && pending.current && original) {
        const latest = await withAccessToken(token => getPost(token, postId))
        if (!active.current) return
        if (latest.version !== original.version) {
          if (Object.keys(contentChanges(latest, pending.current)).length === 1) {
            dirty.current = false; navigate(`/feed/posts/${encodeURIComponent(latest.id)}`, { replace: true })
          } else {
            setConflict(latest); pending.current = null; setUnclear(false)
            setError('게시물이 변경됐어요. 작성 내용은 보존했으니 최신 버전과 비교해주세요.')
          }
          return
        }
        checking = false
      }
      if (!pending.current) {
        const uploaded = [...photos]
        for (let index = 0; index < uploaded.length; index++) {
          const photo = uploaded[index]
          if (photo.id) continue
          uploading = true
          const result = await withAccessToken(token => uploadFeedPhoto(token, photo.file!, photo.clientId))
          uploading = false
          uploaded[index] = { ...photo, id: result.id }
          if (!active.current) return
          setPhotos([...uploaded])
        }
        pending.current = { body: body.trim() || null, tags: enteredTags, visibility, photo_ids: uploaded.map(photo => photo.id!), book_tags: photoBookTags(uploaded) }
      }
      if (needsBookRegistration.current) {
        registering = true
        await withAccessToken(token => registerTaggedBooks(token, pending.current!.book_tags ?? []))
        registering = false; needsBookRegistration.current = false
        if (!active.current) return
      }
      const patch = postId && original ? contentChanges(original, pending.current) : null
      if (patch && Object.keys(patch).length === 1) {
        dirty.current = false; navigate(`/feed/posts/${encodeURIComponent(postId!)}`, { replace: true }); return
      }
      const result = await withAccessToken(token => updatePost(token, postId, patch!))
      if (active.current) { dirty.current = false; navigate(`/feed/posts/${encodeURIComponent(result.id)}`, { replace: true }) }
    } catch (failure) {
      if (!active.current) return
      cooldown.block(failure)
      if (registering || failure instanceof ApiError && failure.code === 'book_not_registered') {
        needsBookRegistration.current = true; pending.current = null; setUnclear(false)
        setError(commonErrorMessage(failure, '책을 다시 등록하지 못했어요. 입력은 유지했으며 다음 저장 때 재등록합니다.')); return
      }
      if (checking) {
        setUnclear(true); setError(commonErrorMessage(failure, '저장 여부를 확인하지 못했어요. 내용을 보존했으며 수정을 다시 보내지 않았어요.')); return
      }
      if (failure instanceof ApiError && failure.code === 'post_conflict' && postId) {
        pending.current = null; setUnclear(false)
        try { setConflict(await withAccessToken(token => getPost(token, postId))) } catch { /* 입력은 보존하고 수동 확인을 허용한다. */ }
        setError('다른 기기에서 수정했어요. 작성 내용은 보존했어요. 최신 버전을 확인해주세요.')
      } else if (failure instanceof ApiError && failure.code === 'invalid_photo') {
        pending.current = null; setUnclear(false)
        setPhotos(items => items.map(photo => photo.file || photo.noteId ? { ...photo, id: undefined } : photo))
        setError('사용할 수 없는 사진이 있어요. 새로 선택한 사진은 다시 업로드합니다. 기존 사진이 삭제됐다면 사진을 빼고 다시 선택해주세요.')
      } else {
        const unknown = pending.current !== null && isUnclearWrite(failure)
        setUnclear(unknown)
        if (!unknown) pending.current = null
        let message = uploading ? notePhotoError(failure) : commonErrorMessage(failure, '게시물을 저장하지 못했어요.')
        if (uploading && isUnclearWrite(failure)) message = '사진 업로드 결과를 확인하지 못했어요. 선택한 사진을 유지했으니 다시 시도해주세요.'
        if (unknown) message = '게시 결과를 확인하지 못했어요. 입력을 유지한 채 같은 요청으로 다시 확인할 수 있어요.'
        else if (failure instanceof ApiError && failure.status === 429) message = ''
        else if (failure instanceof ApiError && failure.status === 404) message = '게시물이나 원본 노트를 찾을 수 없어요.'
        setError(message)
      }
    } finally { locked.current = false; if (active.current) setBusy(false) }
  }
  const back = () => { if (!locked.current) { if (dirty.current) { setLeaveTarget('/feed'); setConfirming('leave') } else navigate('/feed') } }
  const remove = async () => {
    if (!postId || locked.current || !ready || !original) return
    setConfirming(null)
    locked.current = true; setBusy(true)
    try { await withAccessToken(token => deletePost(token, postId)); if (active.current) { dirty.current = false; navigate('/feed', { replace: true }) } }
    catch (failure) { if (active.current) setError(commonErrorMessage(failure, '삭제 결과를 확인하지 못했어요. 게시물을 다시 확인해주세요.')) }
    finally { locked.current = false; if (active.current) setBusy(false) }
  }
  return <section className="feed-editor"><header className="feed-top"><button className="secondary" disabled={busy} onClick={back}>돌아가기</button><h1>게시물 수정</h1></header>
    {!ready && !error && <p role="status">불러오는 중…</p>}
    {!ready && error && <button className="secondary" onClick={() => navigate(0)}>다시 불러오기</button>}
    <form onSubmit={event => { event.preventDefault(); void save() }} onChange={() => { dirty.current = true }}>
      <FeedFields value={{ body, tags, visibility, photos }} disabled={disabled} onEditingChange={setPhotoEditing} onError={setError} onChange={patch => {
        dirty.current = true
        if (patch.body !== undefined) setBody(patch.body)
        if (patch.tags !== undefined) setTags(patch.tags)
        if (patch.visibility !== undefined) setVisibility(patch.visibility)
        if (patch.photos !== undefined) setPhotos(patch.photos)
      }} />
      {error && <p role="alert">{error}</p>}
      {conflict && <div><p>최신 게시물: {conflict.body ?? '사진 게시물'}</p><Link to={`/feed/posts/${encodeURIComponent(postId!)}`} target="_blank" rel="noreferrer">최신 게시물 보기</Link><button type="button" disabled={busy} onClick={() => { setOriginal(conflict); setConflict(null); setPhotos(items => items.filter(photo => photo.file || conflict.photos.some(latest => latest.id === photo.id))); setError('최신 버전을 기준으로 저장할 준비가 됐어요. 빠진 사진과 내용을 확인한 후 저장해주세요.') }}>내 내용 유지하고 최신 버전 기준으로 저장 준비</button></div>}
      {cooldown.blocked && <p role="status">요청이 많아요. 잠시 후 다시 시도해주세요.</p>}
      <button disabled={busy || !ready || !!conflict || photoEditing || cooldown.blocked}>{busy ? '저장 중…' : unclear ? '같은 요청으로 결과 확인' : '수정 저장'}</button>
      {postId && <button className="danger" type="button" disabled={busy || unclear || !ready || !original} onClick={() => setConfirming('delete')}>게시물 삭제</button>}
    </form>
    <ConfirmDialog open={confirming !== null} title={confirming === 'delete' ? '게시물을 삭제할까요?' : '작성을 그만둘까요?'} message={confirming === 'delete' ? '게시물과 사진, 댓글이 함께 삭제되고 되돌릴 수 없어요.' : unclear ? '게시됐을 수 있어요. 결과 확인 없이 나가면 작성 내용은 보존되지 않아요.' : '작성 중인 내용은 저장되지 않습니다.'} confirmLabel={confirming === 'delete' ? '게시물 삭제' : '나가기'} danger onCancel={() => setConfirming(null)} onConfirm={() => { if (confirming === 'delete') void remove(); else { dirty.current = false; navigate(leaveTarget) } }} />
  </section>
}
