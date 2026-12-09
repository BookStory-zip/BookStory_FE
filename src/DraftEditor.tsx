import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import FeedFields from './FeedFields'
import type { ComposerValue } from './FeedFields'
import ConfirmDialog from './ConfirmDialog'
import useFeedCooldown from './useFeedCooldown'
import { ApiError, getReadingNotes } from './lib/api'
import { withAccessToken } from './lib/auth'
import { commonErrorMessage, isUnclearWrite } from './lib/errors'
import { notePhotoError } from './lib/notes'
import { contentChanges, copyNotePhoto, createDraft, deleteDraft, getDraft, normalizePostTags, photoBookTags, publishDraft, registerTaggedBooks, updateDraft, uploadFeedPhoto, validateDraft, validatePost } from './lib/feed'
import type { FeedDraft, PostContent } from './lib/feed'

type Phase = 'idle' | 'saving' | 'error' | 'invalid' | 'unclear' | 'conflict' | 'missing' | 'deleting'
type Attempt = { content: PostContent; revision: number; base: FeedDraft | null }
const blank = (): ComposerValue => ({ body: '', tags: '', visibility: 'public', photos: [] })
function fields(draft: FeedDraft): ComposerValue {
  return { body: draft.body ?? '', tags: draft.tags.join(', '), visibility: draft.visibility, photos: draft.photos.map(photo => ({ ...photo, key: photo.id, clientId: crypto.randomUUID() })) }
}
function problem(value: ComposerValue, publishing = false): string | null {
  const tags = normalizePostTags(value.tags)
  return (publishing ? validatePost : validateDraft)(value.body, value.photos.map(photo => photo.key)) ??
    (tags.length > 10 || tags.some(tag => !/^[\p{L}\p{N}_]+$/u.test(tag) || [...tag].length > 30) ? '태그는 30자 이하의 글자·숫자·밑줄로 최대 10개까지 입력해주세요.' : null)
}

export default function DraftEditor() {
  const { draftId } = useParams()
  const [query] = useSearchParams()
  const sourceBook = query.get('book'), sourceNote = query.get('note')
  const navigate = useNavigate()
  const [value, setValue] = useState<ComposerValue>(blank)
  const [ready, setReady] = useState(!draftId && !sourceNote)
  const [phase, setPhase] = useState<Phase>('idle')
  const [revision, setRevision] = useState(0)
  const [savedRevision, setSavedRevision] = useState(0)
  const [savedDraft, setSavedDraft] = useState<FeedDraft | null>(null)
  const [conflict, setConflict] = useState<FeedDraft | null>(null)
  const [error, setError] = useState(sourceNote && !sourceBook ? '가져올 노트의 책 정보가 없어요.' : '')
  const [photoEditing, setPhotoEditing] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [publishUnknown, setPublishUnknown] = useState(false)
  const [deleteUnknown, setDeleteUnknown] = useState(false)
  const [confirming, setConfirming] = useState<'leave' | 'delete' | null>(null)
  const [leaveTarget, setLeaveTarget] = useState('/feed')
  const active = useRef(false)
  const current = useRef(value)
  const server = useRef<FeedDraft | null>(null)
  const editRevision = useRef(0)
  const confirmedRevision = useRef(0)
  const dirtySince = useRef<number | null>(null)
  const writing = useRef(false)
  const posting = useRef(false)
  const clientDraftId = useRef(crypto.randomUUID())
  const pending = useRef<Attempt | null>(null)
  const pendingPublish = useRef<{ id: string; version: number; client_post_id: string } | null>(null)
  const clientPostId = useRef(crypto.randomUUID())
  const needsBookRegistration = useRef(false)
  const { blocked, block } = useFeedCooldown()

  const confirmSaved = useCallback((draft: FeedDraft, attempt: Attempt) => {
    server.current = draft; setSavedDraft(draft)
    confirmedRevision.current = attempt.revision; setSavedRevision(attempt.revision)
    pending.current = null
    current.current = { ...current.current, photos: current.current.photos.map(photo => {
      const latest = draft.photos.find(item => item.id === photo.id)
      return latest && !photo.file ? { ...photo, url: latest.url } : photo
    }) }
    setValue(current.current)
    if (editRevision.current === attempt.revision) dirtySince.current = null
    setPhase('idle'); setError('')
  }, [])

  const save = useCallback(async (): Promise<FeedDraft | null> => {
    if (writing.current || blocked || !active.current) return null
    const invalid = pending.current ? null : problem(current.current)
    if (invalid) { setError(invalid); setPhase('invalid'); return null }
    writing.current = true; setPhase('saving'); setError('')
    let uploading = false
    let registering = false
    let checking = Boolean(pending.current?.base)
    try {
      let attempt = pending.current
      if (attempt?.base) {
        const latest = await withAccessToken(token => getDraft(token, attempt!.base!.id))
        if (!active.current) return null
        if (latest.version !== attempt.base.version) {
          if (Object.keys(contentChanges(latest, attempt.content)).length === 1) { confirmSaved(latest, attempt); return latest }
          pending.current = null; setConflict(latest); setPhase('conflict'); setError('다른 기기에서 수정했어요. 작성 내용은 보존했으니 최신 내용과 비교해주세요.'); return null
        }
        checking = false
      }
      if (!attempt) {
        const snapshot = current.current, snapshotRevision = editRevision.current, base = server.current
        dirtySince.current = null
        const photos = [...snapshot.photos]
        for (let index = 0; index < photos.length; index++) {
          const photo = photos[index]
          if (photo.id) continue
          uploading = true
          const uploaded = await withAccessToken(token => photo.noteId ? copyNotePhoto(token, photo.noteId, photo.clientId) : uploadFeedPhoto(token, photo.file!, photo.clientId))
          uploading = false
          if (!active.current) return null
          photos[index] = { ...photo, id: uploaded.id }
          current.current = { ...current.current, photos: current.current.photos.map(item => item.key === photo.key ? { ...item, id: uploaded.id } : item) }
          setValue(current.current)
        }
        attempt = { base, revision: snapshotRevision, content: { body: snapshot.body.trim() || null, tags: normalizePostTags(snapshot.tags), visibility: snapshot.visibility, photo_ids: photos.map(photo => photo.id!), book_tags: photoBookTags(photos) } }
        pending.current = attempt
      }
      if (needsBookRegistration.current) {
        registering = true
        await withAccessToken(token => registerTaggedBooks(token, attempt!.content.book_tags ?? []))
        registering = false; needsBookRegistration.current = false
        if (!active.current) return null
      }
      const patch = attempt.base ? contentChanges(attempt.base, attempt.content) : null
      const result = patch && Object.keys(patch).length === 1 ? attempt.base! : await withAccessToken(token => attempt!.base
        ? updateDraft(token, attempt!.base.id, patch!)
        : createDraft(token, { ...attempt!.content, client_draft_id: clientDraftId.current }))
      if (!active.current) return null
      confirmSaved(result, attempt)
      return result
    } catch (failure) {
      if (!active.current) return null
      block(failure)
      if (registering || failure instanceof ApiError && failure.code === 'book_not_registered') {
        needsBookRegistration.current = true; pending.current = null; setPhase('error')
        setError(commonErrorMessage(failure, '책을 다시 등록하지 못했어요. 입력은 유지했으며 다음 저장 때 재등록합니다.'))
      } else if (checking && !(failure instanceof ApiError && failure.status === 404)) {
        setPhase('unclear'); setError(commonErrorMessage(failure, '저장 여부를 확인하지 못했어요. 변경을 다시 보내지 않았고 입력은 보존했어요.'))
      } else if (failure instanceof ApiError && failure.code === 'draft_conflict' && pending.current?.base) {
        try {
          const latest = await withAccessToken(token => getDraft(token, pending.current!.base!.id))
          if (!active.current) return null
          if (Object.keys(contentChanges(latest, pending.current.content)).length === 1) { confirmSaved(latest, pending.current); return latest }
          pending.current = null; setConflict(latest); setPhase('conflict'); setError('다른 기기에서 수정했어요. 작성 내용은 보존했으니 최신 내용과 비교해주세요.')
        } catch (lookupFailure) { if (active.current) { setPhase('unclear'); setError(commonErrorMessage(lookupFailure, '최신 임시글을 확인하지 못했어요. 입력은 보존했어요.')) } }
      } else if (failure instanceof ApiError && failure.status === 404 && server.current && !uploading) {
        pending.current = null; setPhase('missing'); setError('이 임시글은 삭제됐거나 만료됐어요. 입력을 새 임시글로 보관할 수 있어요.')
      } else if (failure instanceof ApiError && failure.code === 'invalid_photo') {
        const linked = new Set(server.current?.photos.map(photo => photo.id))
        current.current = { ...current.current, photos: current.current.photos.map(photo => photo.id && !linked.has(photo.id) && (photo.file || photo.noteId) ? { ...photo, id: undefined, clientId: crypto.randomUUID() } : photo) }
        setValue(current.current); pending.current = null; setPhase('error'); setError('사용할 수 없는 사진이 있어요. 새 사진은 다음 저장 때 다시 올립니다. 기존 사진이 삭제됐다면 다시 선택해주세요.')
      } else if (pending.current && isUnclearWrite(failure)) {
        setPhase('unclear'); setError('저장 결과를 확인하지 못했어요. 입력을 보존했으며 자동저장을 멈췄어요.')
      } else {
        pending.current = null; setPhase('error')
        setError(uploading ? isUnclearWrite(failure) ? '사진 업로드 결과를 확인하지 못했어요. 선택한 사진으로 다시 시도해주세요.' : notePhotoError(failure) : commonErrorMessage(failure, '임시글을 저장하지 못했어요. 입력은 보존했어요.'))
      }
      return null
    } finally { writing.current = false }
  }, [blocked, block, confirmSaved])

  useEffect(() => {
    active.current = true
    let live = true
    const isCurrent = () => active.current && live
    if (draftId) void withAccessToken(token => getDraft(token, draftId)).then(draft => {
      if (!isCurrent()) return
      server.current = draft; setSavedDraft(draft); current.current = fields(draft); setValue(current.current); setReady(true)
    }).catch(failure => { if (isCurrent()) setError(commonErrorMessage(failure, '임시글을 불러오지 못했어요. 삭제되거나 만료됐을 수 있어요.')) })
    else if (sourceBook && sourceNote) void (async () => {
      for (let offset = 0; isCurrent(); offset += 100) {
        const notes = await withAccessToken(token => getReadingNotes(token, sourceBook, 100, offset))
        if (!isCurrent()) return
        const note = notes.find(item => item.id === sourceNote)
        if (note) {
          current.current = { ...blank(), body: [note.quote, note.thought].filter(Boolean).join('\n\n'), photos: note.has_photo ? [{ key: note.id, noteId: note.id, clientId: crypto.randomUUID(), url: note.photo_url }] : [] }
          setValue(current.current); editRevision.current = 1; setRevision(1); dirtySince.current = Date.now(); setReady(true); return
        }
        if (notes.length < 100) throw new Error('Note not found')
      }
    })().catch(failure => { if (isCurrent()) setError(commonErrorMessage(failure, '노트를 가져오지 못했어요.')) })
    const warn = (event: BeforeUnloadEvent) => { if (editRevision.current !== confirmedRevision.current || writing.current || posting.current) event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => { live = false; active.current = false; window.removeEventListener('beforeunload', warn) }
  }, [draftId, sourceBook, sourceNote])

  useEffect(() => {
    if (!ready || phase !== 'idle' || blocked || photoEditing || publishing || revision === savedRevision) return
    const first = dirtySince.current ?? Date.now()
    const delay = Math.min(3000, Math.max(0, 10000 - (Date.now() - first)))
    const timer = window.setTimeout(() => { if (!posting.current) void save() }, delay)
    return () => window.clearTimeout(timer)
  }, [ready, phase, blocked, photoEditing, publishing, revision, savedRevision, save])

  const change = (patch: Partial<ComposerValue>) => {
    if (posting.current) return
    current.current = { ...current.current, ...patch }; setValue(current.current)
    editRevision.current++; setRevision(editRevision.current)
    if (dirtySince.current === null) dirtySince.current = Date.now()
    if (phase === 'invalid') { setPhase('idle'); setError('') }
  }
  const leave = useCallback(async (target: string) => {
    if (writing.current || posting.current) return
    if (editRevision.current !== confirmedRevision.current) {
      const draft = await save()
      if (!draft || editRevision.current !== confirmedRevision.current) return
    }
    if (active.current) navigate(target)
  }, [save, navigate])
  useEffect(() => {
    const intercept = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest('a') : null
      if (!link || link.target === '_blank' || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const target = new URL(link.href)
      if (target.origin !== window.location.origin) return
      if (target.pathname === window.location.pathname && target.search === window.location.search && target.hash) return
      if (writing.current || posting.current || editRevision.current !== confirmedRevision.current) {
        event.preventDefault(); event.stopPropagation(); void leave(target.pathname + target.search + target.hash)
      }
    }
    document.addEventListener('click', intercept, true)
    return () => document.removeEventListener('click', intercept, true)
  }, [leave])

  const publish = async () => {
    if (writing.current || posting.current || blocked) return
    const invalid = problem(current.current, true)
    if (invalid) { setError(invalid); return }
    posting.current = true; setPublishing(true); setError('')
    try {
      if (!pendingPublish.current) {
        const draft = await save()
        if (!draft || !active.current) return
        pendingPublish.current = { id: draft.id, version: draft.version, client_post_id: clientPostId.current }
      }
      const request = pendingPublish.current
      const post = await withAccessToken(token => publishDraft(token, request.id, { version: request.version, client_post_id: request.client_post_id }))
      if (active.current) { confirmedRevision.current = editRevision.current; navigate(`/feed/posts/${encodeURIComponent(post.id)}`, { replace: true }) }
    } catch (failure) {
      if (!active.current) return
      block(failure)
      if (isUnclearWrite(failure) || publishUnknown) {
        setPublishUnknown(true)
        setError(isUnclearWrite(failure) ? '게시 결과를 확인하지 못했어요. 같은 요청으로 다시 확인해주세요.' : `${commonErrorMessage(failure, '게시 결과 확인 요청이 실패했어요.')} 이전 게시 결과는 아직 확인되지 않았어요. 같은 요청으로 확인해주세요.`)
      }
      else {
        pendingPublish.current = null; setPublishUnknown(false); setPhase('error')
        if (failure instanceof ApiError && failure.code === 'book_not_registered') needsBookRegistration.current = true
        if (failure instanceof ApiError && failure.status === 404) {
          setPhase('missing'); setError('이 임시글은 삭제됐거나 만료됐어요. 입력을 새 임시글로 보관할 수 있어요.'); return
        }
        if (failure instanceof ApiError && failure.code === 'draft_conflict' && server.current) {
          try { setConflict(await withAccessToken(token => getDraft(token, server.current!.id))); setPhase('conflict') } catch { setError('최신 임시글을 확인하지 못했어요. 입력은 보존했어요.') }
        }
        setError(commonErrorMessage(failure, '게시하지 못했어요. 임시글은 유지됩니다.'))
      }
    } finally { posting.current = false; if (active.current) setPublishing(false) }
  }

  const remove = async () => {
    if (!server.current || writing.current || posting.current) return
    setConfirming(null); writing.current = true; setPhase('deleting'); setError('')
    try {
      await withAccessToken(token => deleteDraft(token, server.current!.id))
      if (active.current) { confirmedRevision.current = editRevision.current; navigate('/feed/drafts', { replace: true }) }
    } catch (failure) {
      if (!active.current) return
      block(failure)
      if (failure instanceof ApiError && failure.status === 404) { confirmedRevision.current = editRevision.current; navigate('/feed/drafts', { replace: true }) }
      else { setDeleteUnknown(isUnclearWrite(failure)); setPhase(isUnclearWrite(failure) ? 'unclear' : 'error'); setError(commonErrorMessage(failure, '삭제 결과를 확인하지 못했어요. 입력은 보존했어요.')) }
    } finally { writing.current = false }
  }
  const checkRemoval = async () => {
    if (!server.current || writing.current) return
    writing.current = true; setPhase('saving')
    try {
      await withAccessToken(token => getDraft(token, server.current!.id))
      if (active.current) { setDeleteUnknown(false); setPhase('error'); setError('임시글이 남아 있어요. 확인 후 다시 삭제할 수 있어요.') }
    } catch (failure) {
      if (!active.current) return
      if (failure instanceof ApiError && failure.status === 404) { confirmedRevision.current = editRevision.current; navigate('/feed/drafts', { replace: true }) }
      else { block(failure); setPhase('unclear'); setError(commonErrorMessage(failure, '삭제 여부를 확인하지 못했어요.')) }
    } finally { writing.current = false }
  }
  const adoptVersion = () => {
    if (!conflict) return
    const previous = new Set(server.current?.photos.map(photo => photo.id))
    current.current = { ...current.current, photos: current.current.photos.flatMap(photo => {
      if (!photo.id || !previous.has(photo.id) || conflict.photos.some(item => item.id === photo.id)) return [photo]
      return photo.file || photo.noteId ? [{ ...photo, id: undefined, clientId: crypto.randomUUID() }] : []
    }) }
    server.current = conflict; setSavedDraft(conflict); setValue(current.current); setConflict(null); setPhase('error')
    editRevision.current++; setRevision(editRevision.current)
    setError('내 내용을 유지했어요. 다른 기기에서 삭제한 사진은 원본이 있을 때 다시 올립니다. 사진과 내용을 확인한 뒤 임시저장해주세요.')
  }
  const startFresh = () => {
    current.current = { ...current.current, photos: current.current.photos.filter(photo => photo.file || photo.noteId).map(photo => ({ ...photo, id: undefined, clientId: crypto.randomUUID() })) }
    server.current = null; setSavedDraft(null); clientDraftId.current = crypto.randomUUID(); pending.current = null
    setValue(current.current); editRevision.current++; setRevision(editRevision.current); setPhase('error'); setError('입력을 유지했어요. 복구할 원본이 없는 사진은 다시 선택한 뒤 임시저장해주세요.')
  }
  const busy = phase === 'saving' || phase === 'deleting' || publishing
  const dirty = revision !== savedRevision
  const locked = !ready || phase === 'unclear' || phase === 'deleting' || publishUnknown || deleteUnknown || publishing
  return <section className="feed-editor"><header className="feed-top"><button className="secondary" disabled={busy} onClick={() => void leave('/feed')}>돌아가기</button><h1>{draftId ? '임시글 이어쓰기' : '독서 이야기 쓰기'}</h1><Link to="/feed/drafts">임시글 목록</Link></header>
    {!ready && !error && <p role="status">불러오는 중…</p>}
    {!ready && error && <button onClick={() => navigate(0)}>다시 불러오기</button>}
    <p role="status">{publishUnknown ? '게시 결과 확인이 필요해요.' : phase === 'saving' ? '임시글 저장 중…' : savedDraft && !dirty && phase === 'idle' ? '임시저장됨' : phase !== 'idle' && phase !== 'invalid' ? '자동저장을 멈췄어요. 내용을 확인한 뒤 다시 저장해주세요.' : dirty ? '저장하지 않은 변경사항이 있어요.' : '작성 중'}</p>
    <form onSubmit={event => { event.preventDefault(); void publish() }}>
      <FeedFields value={value} disabled={locked} canEditBooks={phase !== 'saving'} onChange={change} onError={setError} onEditingChange={setPhotoEditing} />
      <button type="button" className="secondary" disabled>태그 추천 · 준비 중</button>
      {error && <p role="alert">{error}</p>}
      {blocked && <p className="result-note">대기 후 버튼을 눌러 다시 시도해주세요. 자동으로 요청하지 않습니다.</p>}
      {conflict && <div className="detail-card"><h2>최신 임시글</h2><p className="feed-body">{conflict.body ?? '본문 없음'}</p><p>사진 {conflict.photos.length}장</p><button type="button" disabled={busy} onClick={adoptVersion}>내 내용 유지하고 최신 버전 기준으로 저장 준비</button></div>}
      {phase === 'missing' && <button type="button" onClick={startFresh}>입력을 새 임시글로 보관하기</button>}
      <div className="feed-actions"><button type="button" className="secondary" disabled={!ready || busy || blocked || photoEditing || !!conflict || phase === 'missing' || publishUnknown} onClick={() => { if (!posting.current) void (deleteUnknown ? checkRemoval() : save()) }}>{deleteUnknown ? '삭제 여부 다시 확인' : phase === 'unclear' ? '저장 여부 다시 확인' : '임시저장'}</button>
        <button disabled={!ready || busy || blocked || photoEditing || !!conflict || phase === 'missing' || phase === 'unclear'}>{publishing ? '게시 중…' : publishUnknown ? '게시 결과 다시 확인' : '게시'}</button></div>
      {savedDraft && <button type="button" className="danger" disabled={busy || locked || blocked} onClick={() => setConfirming('delete')}>임시글 삭제</button>}
      {dirty && <button type="button" className="link-button" disabled={busy} onClick={() => { setLeaveTarget('/feed/drafts'); setConfirming('leave') }}>변경 버리고 나가기</button>}
      {phase === 'error' && <p><Link to="/feed/drafts" target="_blank" rel="noreferrer">새 창에서 임시글 관리</Link></p>}
    </form>
    <ConfirmDialog open={confirming !== null} title={confirming === 'delete' ? '임시글을 삭제할까요?' : '변경사항을 버릴까요?'} message={confirming === 'delete' ? '모든 기기에서 임시글과 사진이 삭제되고 되돌릴 수 없어요.' : '아직 저장하지 않은 변경사항을 버립니다. 마지막으로 저장된 임시글은 남습니다.'} confirmLabel={confirming === 'delete' ? '임시글 삭제' : '변경 버리고 나가기'} danger onCancel={() => setConfirming(null)} onConfirm={() => { if (confirming === 'delete') void remove(); else { confirmedRevision.current = editRevision.current; navigate(leaveTarget) } }} />
  </section>
}
