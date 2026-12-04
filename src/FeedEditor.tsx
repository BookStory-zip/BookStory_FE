import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import NotePhotoEditor from './NotePhotoEditor'
import { withAccessToken } from './lib/auth'
import { ApiError, getReadingNotes } from './lib/api'
import { commonErrorMessage, isUnclearWrite } from './lib/errors'
import { validateNotePhoto, notePhotoError } from './lib/notes'
import { createPost, updatePost, deletePost, getPost, uploadFeedPhoto, copyNotePhoto, validatePost, normalizePostTags } from './lib/feed'
import type { FeedPost, FeedVisibility, PostContent, PostUpdate } from './lib/feed'
import useFeedCooldown from './useFeedCooldown'
import ConfirmDialog from './ConfirmDialog'

type Photo = { key: string; id?: string; url: string | null; file?: File; clientId: string; noteId?: string }
function changedFields(post: FeedPost, content: PostContent): PostUpdate {
  const patch: PostUpdate = { version: post.version }
  if (post.body !== content.body) patch.body = content.body
  if (JSON.stringify(post.tags) !== JSON.stringify(content.tags)) patch.tags = content.tags
  if (post.visibility !== content.visibility) patch.visibility = content.visibility
  if (JSON.stringify(post.photos.map(photo => photo.id)) !== JSON.stringify(content.photo_ids)) patch.photo_ids = content.photo_ids
  return patch
}
export default function FeedEditor() {
  const { postId } = useParams()
  const [query] = useSearchParams()
  const sourceBook = query.get('book')
  const sourceNote = query.get('note')
  const navigate = useNavigate()
  const [original, setOriginal] = useState<FeedPost | null>(null)
  const [ready, setReady] = useState(!postId && !sourceNote)
  const [body, setBody] = useState('')
  const [tags, setTags] = useState('')
  const [visibility, setVisibility] = useState<FeedVisibility>('public')
  const [photos, setPhotos] = useState<Photo[]>([])
  const [queue, setQueue] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(sourceNote && !sourceBook ? '가져올 노트의 책 정보가 없어요. 서재에서 다시 선택해주세요.' : '')
  const [unclear, setUnclear] = useState(false)
  const [conflict, setConflict] = useState<FeedPost | null>(null)
  const [confirming, setConfirming] = useState<'leave' | 'delete' | null>(null)
  const [leaveTarget, setLeaveTarget] = useState('/feed')
  const locked = useRef(false)
  const active = useRef(false)
  const clientId = useRef(crypto.randomUUID())
  const pending = useRef<PostContent | null>(null)
  const urls = useRef<string[]>([])
  const dirty = useRef(false)
  const cooldown = useFeedCooldown()
  useEffect(() => {
    active.current = true
    const previews = urls.current
    if (!postId && sourceBook && sourceNote) void (async () => {
      for (let offset = 0; active.current; offset += 100) {
        const notes = await withAccessToken(token => getReadingNotes(token, sourceBook, 100, offset))
        if (!active.current) return
        const note = notes.find(item => item.id === sourceNote)
        if (note) {
          setBody([note.quote, note.thought].filter(Boolean).join('\n\n'))
          if (note.has_photo) setPhotos([{ key: note.id, noteId: note.id, clientId: crypto.randomUUID(), url: note.photo_url }])
          dirty.current = true; setReady(true); return
        }
        if (notes.length < 100) throw new Error('Note not found')
      }
    })().catch(failure => { if (active.current) setError(commonErrorMessage(failure, '노트를 가져오지 못했어요.')) })
    if (postId) void withAccessToken(token => getPost(token, postId)).then(post => {
      if (!active.current) return
      if (!post.is_mine) { setError('본인의 게시물만 수정할 수 있어요.'); return }
      setOriginal(post); setBody(post.body ?? ''); setTags(post.tags.join(', ')); setVisibility(post.visibility)
      setPhotos(post.photos.map(photo => ({ ...photo, key: photo.id, clientId: crypto.randomUUID() }))); setReady(true)
    }).catch(failure => { if (active.current) setError(commonErrorMessage(failure, '게시물을 불러오지 못했어요.')) })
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
    return () => { active.current = false; window.removeEventListener('beforeunload', leave); document.removeEventListener('click', followLink, true); previews.forEach(URL.revokeObjectURL) }
  }, [postId, sourceBook, sourceNote])
  const disabled = busy || unclear || !ready
  const save = async () => {
    if (locked.current || !ready || cooldown.blocked) return
    const problem = validatePost(body, photos.map(photo => photo.key))
    const enteredTags = normalizePostTags(tags)
    if (problem || enteredTags.length > 10 || enteredTags.some(tag => !/^[\p{L}\p{N}_]+$/u.test(tag) || [...tag].length > 30)) { setError(problem ?? '태그는 30자 이하의 글자·숫자·밑줄로 최대 10개까지 입력해주세요.'); return }
    locked.current = true; setBusy(true); setError('')
    let checking = Boolean(postId && unclear)
    let uploading = false
    try {
      if (checking && postId && pending.current && original) {
        const latest = await withAccessToken(token => getPost(token, postId))
        if (!active.current) return
        if (latest.version !== original.version) {
          if (Object.keys(changedFields(latest, pending.current)).length === 1) {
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
          const result = await withAccessToken(token => photo.noteId ? copyNotePhoto(token, photo.noteId, photo.clientId) : uploadFeedPhoto(token, photo.file!, photo.clientId))
          uploading = false
          uploaded[index] = { ...photo, id: result.id }
          if (!active.current) return
          setPhotos([...uploaded])
        }
        pending.current = { body: body.trim() || null, tags: enteredTags, visibility, photo_ids: uploaded.map(photo => photo.id!) }
      }
      const patch = postId && original ? changedFields(original, pending.current) : null
      if (patch && Object.keys(patch).length === 1) {
        dirty.current = false; navigate(`/feed/posts/${encodeURIComponent(postId!)}`, { replace: true }); return
      }
      const result = await withAccessToken(token => postId
        ? updatePost(token, postId, patch!)
        : createPost(token, { ...pending.current!, client_post_id: clientId.current }))
      if (active.current) { dirty.current = false; navigate(`/feed/posts/${encodeURIComponent(result.id)}`, { replace: true }) }
    } catch (failure) {
      if (!active.current) return
      cooldown.block(failure)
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
  return <section className="feed-editor"><header className="feed-top"><button className="secondary" disabled={busy} onClick={back}>돌아가기</button><h1>{postId ? '게시물 수정' : '독서 이야기 쓰기'}</h1></header>
    {!ready && !error && <p role="status">불러오는 중…</p>}
    {!ready && error && <button className="secondary" onClick={() => navigate(0)}>다시 불러오기</button>}
    <form onSubmit={event => { event.preventDefault(); void save() }} onChange={() => { dirty.current = true }}>
      <fieldset disabled={disabled}><legend>사진 · 최대 5장</legend><div className="feed-edit-photos">{photos.map((photo, index) => <div key={photo.key}>{photo.url ? <img src={photo.url} alt={`선택한 사진 ${index + 1}`} /> : <p>사진 주소를 불러오지 못했어요.</p>}<div><button type="button" className="secondary" disabled={index === 0} aria-label={`${index + 1}번 사진 앞으로`} onClick={() => { dirty.current = true; setPhotos(items => { const next = [...items]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; return next }) }}>앞으로</button><button type="button" className="secondary" aria-label={`${index + 1}번 사진 삭제`} onClick={() => { dirty.current = true; setPhotos(items => items.filter(item => item.key !== photo.key)) }}>빼기</button></div></div>)}</div>
        <label>사진 선택<input type="file" accept="image/*" multiple disabled={photos.length >= 5 || queue.length > 0} onChange={event => {
          const files = Array.from(event.target.files ?? []); event.target.value = ''
          const problem = files.map(validateNotePhoto).find(Boolean)
          if (problem || photos.length + files.length > 5) { setError(problem ?? '사진은 최대 5장까지 선택해주세요.'); return }
          setQueue(files); setError('')
        }} /></label></fieldset>
      <label>본문<textarea value={body} disabled={disabled} onChange={event => setBody(event.target.value)} rows={6} /></label><small>{[...body].length}/2000</small>
      <label>태그<input value={tags} disabled={disabled} placeholder="쉼표로 구분해 입력" onChange={event => setTags(event.target.value)} /></label>
      <label>공개 범위<select value={visibility} disabled={disabled} onChange={event => setVisibility(event.target.value as FeedVisibility)}><option value="public">전체 공개</option><option value="followers">팔로워만</option></select></label>
      {error && <p role="alert">{error}</p>}
      {conflict && <div><p>최신 게시물: {conflict.body ?? '사진 게시물'}</p><Link to={`/feed/posts/${encodeURIComponent(postId!)}`} target="_blank" rel="noreferrer">최신 게시물 보기</Link><button type="button" disabled={busy} onClick={() => { setOriginal(conflict); setConflict(null); setPhotos(items => items.filter(photo => photo.file || conflict.photos.some(latest => latest.id === photo.id))); setError('최신 버전을 기준으로 저장할 준비가 됐어요. 빠진 사진과 내용을 확인한 후 저장해주세요.') }}>내 내용 유지하고 최신 버전 기준으로 저장 준비</button></div>}
      {cooldown.blocked && <p role="status">요청이 많아요. 잠시 후 다시 시도해주세요.</p>}
      <button disabled={busy || !ready || !!conflict || queue.length > 0 || cooldown.blocked}>{busy ? '저장 중…' : unclear ? '같은 요청으로 결과 확인' : postId ? '수정 저장' : '게시'}</button>
      {postId && <button className="danger" type="button" disabled={busy || unclear || !ready || !original} onClick={() => setConfirming('delete')}>게시물 삭제</button>}
    </form>
    {queue[0] && <NotePhotoEditor aspectRatio={4 / 5} key={`${queue[0].name}-${queue.length}`} file={queue[0]} onCancel={() => setQueue(files => files.slice(1))} onConfirm={file => { const url = URL.createObjectURL(file); urls.current.push(url); dirty.current = true; setPhotos(items => [...items, { key: crypto.randomUUID(), clientId: crypto.randomUUID(), file, url }]); setQueue(files => files.slice(1)) }} />}
    <ConfirmDialog open={confirming !== null} title={confirming === 'delete' ? '게시물을 삭제할까요?' : '작성을 그만둘까요?'} message={confirming === 'delete' ? '게시물과 사진, 댓글이 함께 삭제되고 되돌릴 수 없어요.' : unclear ? '게시됐을 수 있어요. 결과 확인 없이 나가면 작성 내용은 보존되지 않아요.' : '작성 중인 내용은 저장되지 않습니다.'} confirmLabel={confirming === 'delete' ? '게시물 삭제' : '나가기'} danger onCancel={() => setConfirming(null)} onConfirm={() => { if (confirming === 'delete') void remove(); else { dirty.current = false; navigate(leaveTarget) } }} />
  </section>
}
