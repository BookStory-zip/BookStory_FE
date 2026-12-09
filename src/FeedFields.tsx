import { useEffect, useId, useRef, useState } from 'react'
import NotePhotoEditor from './NotePhotoEditor'
import FeedBookTagsEditor from './FeedBookTagsEditor'
import { validateNotePhoto } from './lib/notes'
import type { FeedBookTag, FeedVisibility } from './lib/feed'

export type ComposerPhoto = { key: string; id?: string; url: string | null; file?: File; clientId: string; noteId?: string; books?: FeedBookTag[] }
export type ComposerValue = { body: string; tags: string; visibility: FeedVisibility; photos: ComposerPhoto[] }
type Props = {
  value: ComposerValue
  disabled: boolean
  canEditBooks?: boolean
  onChange: (patch: Partial<ComposerValue>) => void
  onError: (message: string) => void
  onEditingChange: (editing: boolean) => void
}

export default function FeedFields({ value, disabled, canEditBooks = true, onChange, onError, onEditingChange }: Props) {
  const id = useId()
  const [queue, setQueue] = useState<File[]>([])
  const [tagPhotoKey, setTagPhotoKey] = useState<string | null>(null)
  const tagTrigger = useRef<HTMLButtonElement | null>(null)
  const tagPhoto = value.photos.find(photo => photo.key === tagPhotoKey)
  const urls = useRef<string[]>([])
  useEffect(() => {
    const previews = urls.current
    return () => previews.forEach(URL.revokeObjectURL)
  }, [])
  const advance = () => { setQueue(files => files.slice(1)); if (queue.length <= 1) onEditingChange(false) }
  return <>
    <fieldset disabled={disabled}><legend>사진 · 최대 5장</legend>
      <div className="feed-edit-photos">{value.photos.map((photo, index) => <div key={photo.key}>
        {photo.url ? <img src={photo.url} alt={`선택한 사진 ${index + 1}`} /> : <p>사진 주소를 불러오지 못했어요.</p>}
        <div><button type="button" className="secondary" disabled={index === 0 || tagPhotoKey !== null} aria-label={`${index + 1}번 사진 앞으로`} onClick={() => {
          const photos = [...value.photos]; [photos[index - 1], photos[index]] = [photos[index], photos[index - 1]]; onChange({ photos })
        }}>앞으로</button><button type="button" className="secondary" disabled={tagPhotoKey !== null} aria-label={`${index + 1}번 사진 삭제`} onClick={() => onChange({ photos: value.photos.filter(item => item.key !== photo.key) })}>빼기</button></div>
        <button type="button" className="secondary" disabled={tagPhotoKey !== null && tagPhotoKey !== photo.key || !canEditBooks} aria-expanded={tagPhotoKey === photo.key} aria-label={`${index + 1}번 사진 책 태그 편집`} onClick={event => { tagTrigger.current = event.currentTarget; setTagPhotoKey(photo.key); onEditingChange(true) }}>책 태그{photo.books?.length ? ` ${photo.books.length}` : ''}</button>
      </div>)}</div>
      <label htmlFor={`${id}-photo`}>사진 선택</label><input id={`${id}-photo`} type="file" accept="image/*" multiple disabled={value.photos.length >= 5 || queue.length > 0 || tagPhotoKey !== null} onChange={event => {
        const files = Array.from(event.target.files ?? []); event.target.value = ''
        const problem = files.map(validateNotePhoto).find(Boolean)
        if (problem || value.photos.length + files.length > 5) { onError(problem ?? '사진은 최대 5장까지 선택해주세요.'); return }
        setQueue(files); onError(''); onEditingChange(files.length > 0)
      }} />
    </fieldset>
    {tagPhoto && <fieldset disabled={disabled}><FeedBookTagsEditor key={tagPhoto.key} photo={tagPhoto} allBooks={value.photos.flatMap(photo => photo.books?.map(book => book.isbn13) ?? [])} onChange={books => onChange({ photos: value.photos.map(photo => photo.key === tagPhoto.key ? { ...photo, books } : photo) })} onClose={() => { setTagPhotoKey(null); onEditingChange(false); tagTrigger.current?.focus() }} /></fieldset>}
    <label htmlFor={`${id}-body`}>본문</label><textarea id={`${id}-body`} value={value.body} disabled={disabled} onChange={event => onChange({ body: event.target.value })} rows={6} /><small>{[...value.body].length}/2000</small>
    <label htmlFor={`${id}-tags`}>태그</label><input id={`${id}-tags`} value={value.tags} disabled={disabled} placeholder="쉼표로 구분해 입력" onChange={event => onChange({ tags: event.target.value })} />
    <label htmlFor={`${id}-visibility`}>공개 범위</label><select id={`${id}-visibility`} value={value.visibility} disabled={disabled} onChange={event => onChange({ visibility: event.target.value as FeedVisibility })}><option value="public">전체 공개</option><option value="followers">팔로워만</option></select>
    {queue[0] && <NotePhotoEditor aspectRatio={4 / 5} key={`${queue[0].name}-${queue.length}`} file={queue[0]} onCancel={advance} onConfirm={file => {
      const url = URL.createObjectURL(file); urls.current.push(url)
      onChange({ photos: [...value.photos, { key: crypto.randomUUID(), clientId: crypto.randomUUID(), file, url }] }); advance()
    }} />}
  </>
}
