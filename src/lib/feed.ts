import { apiRequest, ApiResponseError } from './api'

export type FeedBookTag = { isbn13: string; title: string; x: number; y: number }
// 1A/1B 서버와 업로드 응답에는 books가 없다. 1C 조회부터 배열로 제공된다.
export type FeedPhoto = { id: string; url: string | null; books?: FeedBookTag[] }
export type BookTagInput = Omit<FeedBookTag, 'title'> & { photo_id: string }
export type RegisteredFeedBook = { isbn13: string; title: string; authors: string[]; thumbnail_url: string | null }
export type FeedAuthor = { public_id: string; nickname: string }
export type FeedVisibility = 'public' | 'followers'
export type FeedPost = {
  id: string; author: FeedAuthor; body: string | null; tags: string[]; visibility: FeedVisibility
  photos: FeedPhoto[]; like_count: number; liked_by_me: boolean; comment_count: number
  is_mine: boolean; version: number; created_at: string; updated_at: string
}
export type FeedComment = {
  id: string; parent_id: string | null; author: FeedAuthor | null; body: string | null
  is_deleted: boolean; reply_count: number; is_mine: boolean; can_delete: boolean; created_at: string
}
export type FeedUser = FeedAuthor & { bio: string | null; is_following: boolean; is_me: boolean }
export type FeedProfile = FeedUser & { post_count: number; follower_count: number; following_count: number }
export type CursorPage<T> = { items: T[]; next_cursor: string | null }
export type PostContent = { body: string | null; tags: string[]; visibility: FeedVisibility; photo_ids: string[]; book_tags?: BookTagInput[] }
export type PostCreate = PostContent & { client_post_id: string }
export type PostUpdate = Partial<PostContent> & { version: number }
export type FeedDraft = Pick<FeedPost, 'id' | 'body' | 'tags' | 'visibility' | 'photos' | 'version' | 'created_at' | 'updated_at'>
export type DraftCreate = Partial<PostContent> & { client_draft_id: string }
export type DraftPublish = PostUpdate & { client_post_id: string }
export type CommentCreate = { client_comment_id: string; body: string; parent_id?: string | null }

const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const nonblank = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0
const nullableText = (v: unknown): v is string | null => v === null || typeof v === 'string'
const count = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
const time = (v: unknown) => nonblank(v) && Number.isFinite(Date.parse(v))
const visibility = (v: unknown): v is FeedVisibility => v === 'public' || v === 'followers'
function photoUrl(value: unknown): value is string | null {
  if (value === null) return true
  if (!nonblank(value)) return false
  try {
    const url = new URL(value)
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password
  } catch { return false }
}
const isbn = (v: unknown): v is string => typeof v === 'string' && /^97[89]\d{10}$/.test(v)
const coordinate = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1
function isBookTag(v: unknown): v is FeedBookTag { return object(v) && isbn(v.isbn13) && nonblank(v.title) && coordinate(v.x) && coordinate(v.y) }
function isPhoto(v: unknown): v is FeedPhoto {
  return object(v) && nonblank(v.id) && photoUrl(v.url) && (v.books === undefined ||
    Array.isArray(v.books) && v.books.length <= 10 && v.books.every(isBookTag) && new Set(v.books.map(book => book.isbn13)).size === v.books.length)
}
function isAuthor(v: unknown): v is FeedAuthor { return object(v) && nonblank(v.public_id) && nonblank(v.nickname) }
function isDraft(v: unknown): v is FeedDraft {
  return object(v) && nonblank(v.id) && nullableText(v.body) &&
    Array.isArray(v.tags) && v.tags.length <= 10 && v.tags.every(tag => nonblank(tag) && [...tag].length <= 30) &&
    visibility(v.visibility) && Array.isArray(v.photos) && v.photos.length <= 5 && v.photos.every(isPhoto) &&
    new Set(v.photos.map(photo => photo.id)).size === v.photos.length &&
    new Set(v.photos.flatMap(photo => photo.books?.map(book => book.isbn13) ?? [])).size <= 30 &&
    count(v.version) && v.version > 0 && time(v.created_at) && time(v.updated_at)
}
function isPost(v: unknown): v is FeedPost {
  return object(v) && isAuthor(v.author) && count(v.like_count) && typeof v.liked_by_me === 'boolean' &&
    count(v.comment_count) && typeof v.is_mine === 'boolean' && isDraft(v)
}
function isComment(v: unknown): v is FeedComment {
  return object(v) && nonblank(v.id) && (v.parent_id === null || nonblank(v.parent_id)) &&
    typeof v.is_deleted === 'boolean' && (v.is_deleted
      ? v.author === null && v.body === null
      : isAuthor(v.author) && nonblank(v.body)) &&
    count(v.reply_count) && typeof v.is_mine === 'boolean' && typeof v.can_delete === 'boolean' && time(v.created_at)
}
function isUser(v: unknown): v is FeedUser {
  return object(v) && nullableText(v.bio) && typeof v.is_following === 'boolean' && typeof v.is_me === 'boolean' && isAuthor(v)
}
function isProfile(v: unknown): v is FeedProfile {
  return object(v) && count(v.post_count) && count(v.follower_count) && count(v.following_count) && isUser(v)
}
function read<T>(value: unknown, valid: (value: unknown) => value is T): T {
  if (!valid(value)) throw new ApiResponseError('피드 응답 형식이 올바르지 않습니다.')
  return value
}
function readPage<T>(value: unknown, valid: (value: unknown) => value is T): CursorPage<T> {
  if (!object(value) || !Array.isArray(value.items) || !value.items.every(valid) ||
      !(value.next_cursor === null || nonblank(value.next_cursor))) {
    throw new ApiResponseError('피드 응답 형식이 올바르지 않습니다.')
  }
  return { items: value.items, next_cursor: value.next_cursor }
}
function pageQuery(cursor?: string) {
  const query = new URLSearchParams({ limit: '20' })
  if (cursor !== undefined) query.set('cursor', cursor)
  return query
}
const postPath = (id: string) => `/posts/${encodeURIComponent(id)}`
const userPath = (id: string) => `/users/${encodeURIComponent(id)}`

export async function getFeed(token: string, cursor?: string): Promise<CursorPage<FeedPost>> {
  return readPage(await apiRequest(`/feed?${pageQuery(cursor)}`, token), isPost)
}
export async function getTagPosts(token: string, tag: string, cursor?: string): Promise<CursorPage<FeedPost>> {
  return readPage(await apiRequest(`/tags/${encodeURIComponent(tag)}/posts?${pageQuery(cursor)}`, token), isPost)
}
export async function getUserPosts(token: string, publicId: string, cursor?: string): Promise<CursorPage<FeedPost>> {
  return readPage(await apiRequest(`${userPath(publicId)}/posts?${pageQuery(cursor)}`, token), isPost)
}
export async function getPost(token: string, id: string): Promise<FeedPost> {
  const post = read(await apiRequest(postPath(id), token), isPost)
  if (post.id !== id) throw new ApiResponseError('피드 응답의 게시물이 일치하지 않습니다.')
  return post
}
export async function createPost(token: string, input: PostCreate): Promise<FeedPost> {
  return read(await apiRequest('/posts', token, { method: 'POST', body: input }), isPost)
}
export async function updatePost(token: string, id: string, patch: PostUpdate): Promise<FeedPost> {
  const post = read(await apiRequest(postPath(id), token, { method: 'PATCH', body: patch }), isPost)
  if (post.id !== id) throw new ApiResponseError('피드 응답의 게시물이 일치하지 않습니다.')
  return post
}
export async function deletePost(token: string, id: string): Promise<void> {
  await apiRequest(postPath(id), token, { method: 'DELETE' })
}
export async function uploadFeedPhoto(token: string, file: File, clientPhotoId: string): Promise<FeedPhoto> {
  const form = new FormData()
  form.set('photo', file)
  form.set('client_photo_id', clientPhotoId)
  return read(await apiRequest('/feed/photos', token, { method: 'POST', body: form }), isPhoto)
}
export async function copyNotePhoto(token: string, noteId: string, clientPhotoId: string): Promise<FeedPhoto> {
  return read(await apiRequest('/feed/photos/from-note', token, {
    method: 'POST', body: { note_id: noteId, client_photo_id: clientPhotoId },
  }), isPhoto)
}
export async function setPostLike(token: string, id: string, enabled: boolean): Promise<void> {
  await apiRequest(`${postPath(id)}/like`, token, { method: enabled ? 'PUT' : 'DELETE' })
}
export async function getComments(token: string, id: string, cursor?: string): Promise<CursorPage<FeedComment>> {
  return readPage(await apiRequest(`${postPath(id)}/comments?${pageQuery(cursor)}`, token), isComment)
}
export async function getReplies(token: string, id: string, cursor?: string): Promise<CursorPage<FeedComment>> {
  return readPage(await apiRequest(`/comments/${encodeURIComponent(id)}/replies?${pageQuery(cursor)}`, token), isComment)
}
export async function createComment(token: string, id: string, input: CommentCreate): Promise<FeedComment> {
  return read(await apiRequest(`${postPath(id)}/comments`, token, { method: 'POST', body: input }), isComment)
}
export async function deleteComment(token: string, id: string): Promise<void> {
  await apiRequest(`/comments/${encodeURIComponent(id)}`, token, { method: 'DELETE' })
}
export async function getUserProfile(token: string, id: string): Promise<FeedProfile> {
  const profile = read(await apiRequest(userPath(id), token), isProfile)
  if (profile.public_id !== id) throw new ApiResponseError('피드 응답의 프로필이 일치하지 않습니다.')
  return profile
}
export async function setUserFollow(token: string, id: string, enabled: boolean): Promise<void> {
  await apiRequest(`${userPath(id)}/follow`, token, { method: enabled ? 'PUT' : 'DELETE' })
}
export async function getFollowUsers(token: string, id: string, kind: 'followers' | 'following', cursor?: string): Promise<CursorPage<FeedUser>> {
  return readPage(await apiRequest(`${userPath(id)}/${kind}?${pageQuery(cursor)}`, token), isUser)
}

export type MyFeedProfile = { public_id: string | null; nickname: string | null; bio: string | null }
function isMyProfile(value: unknown): value is MyFeedProfile {
  return object(value) && (value.public_id === null || nonblank(value.public_id)) && nullableText(value.nickname) && nullableText(value.bio)
}
export async function getMyFeedProfile(token: string): Promise<MyFeedProfile> {
  return read(await apiRequest('/me/profile', token), isMyProfile)
}
export async function updateFeedBio(token: string, bio: string | null): Promise<MyFeedProfile> {
  return read(await apiRequest('/me/profile', token, { method: 'PATCH', body: { bio } }), isMyProfile)
}

// 기존 글 조회는 호환성을 유지하되, 새 작성·사진 수정에서는 합의한 사진 필수를 적용한다.
export function validatePost(body: string, photoIds: string[]): string | null {
  if (!photoIds.length) return '사진을 한 장 이상 선택해주세요.'
  return validateDraft(body, photoIds)
}
export function validateDraft(body: string, photoIds: string[]): string | null {
  if (photoIds.length > 5) return '사진은 최대 5장까지 올릴 수 있어요.'
  if (new Set(photoIds).size !== photoIds.length) return '같은 사진을 중복으로 선택할 수 없어요.'
  if ([...body].length > 2000) return '본문은 2000자까지 작성할 수 있어요.'
  return null
}

const draftPath = (id: string) => `/drafts/${encodeURIComponent(id)}`
function readDraft(value: unknown, id: string): FeedDraft {
  const draft = read(value, isDraft)
  if (draft.id !== id) throw new ApiResponseError('피드 응답의 임시글이 일치하지 않습니다.')
  return draft
}
export async function getDrafts(token: string): Promise<{ items: FeedDraft[] }> {
  const data = await apiRequest('/drafts', token)
  if (!object(data) || !Array.isArray(data.items) || !data.items.every(isDraft) || new Set(data.items.map(item => item.id)).size !== data.items.length) throw new ApiResponseError('임시글 목록 형식이 올바르지 않습니다.')
  return { items: data.items }
}
export async function getDraft(token: string, id: string): Promise<FeedDraft> {
  return readDraft(await apiRequest(draftPath(id), token), id)
}
export async function createDraft(token: string, input: DraftCreate): Promise<FeedDraft> {
  return read(await apiRequest('/drafts', token, { method: 'POST', body: input }), isDraft)
}
export async function updateDraft(token: string, id: string, patch: PostUpdate): Promise<FeedDraft> {
  return readDraft(await apiRequest(draftPath(id), token, { method: 'PATCH', body: patch }), id)
}
export async function deleteDraft(token: string, id: string): Promise<void> {
  await apiRequest(draftPath(id), token, { method: 'DELETE' })
}
export async function publishDraft(token: string, id: string, input: DraftPublish): Promise<FeedPost> {
  return read(await apiRequest(`${draftPath(id)}/publish`, token, { method: 'POST', body: input }), isPost)
}

export function contentChanges(post: FeedDraft, content: PostContent): PostUpdate {
  const patch: PostUpdate = { version: post.version }
  if (post.body !== content.body) patch.body = content.body
  if (JSON.stringify(post.tags) !== JSON.stringify(content.tags)) patch.tags = content.tags
  if (post.visibility !== content.visibility) patch.visibility = content.visibility
  if (JSON.stringify(post.photos.map(photo => photo.id)) !== JSON.stringify(content.photo_ids)) patch.photo_ids = content.photo_ids
  if (content.book_tags !== undefined) {
    const previous = photoBookTags(post.photos.filter(photo => content.photo_ids.includes(photo.id)))
    // 사진 순서 변경은 태그 변경이 아니다. 사진별 태그 순서는 보존한다.
    const ordered = (tags: BookTagInput[]) => tags.map(({ photo_id, isbn13, x, y }) => ({ photo_id, isbn13, x, y })).sort((a, b) => a.photo_id.localeCompare(b.photo_id))
    if (JSON.stringify(ordered(previous)) !== JSON.stringify(ordered(content.book_tags))) patch.book_tags = content.book_tags
  }
  return patch
}

export function photoBookTags(photos: { id?: string; books?: FeedBookTag[] }[]): BookTagInput[] {
  return photos.flatMap(photo => (photo.books ?? []).map(({ isbn13, x, y }) => ({ photo_id: photo.id!, isbn13, x, y })))
}

export async function registerFeedBook(token: string, isbn13: string): Promise<RegisteredFeedBook> {
  if (!isbn(isbn13)) throw new ApiResponseError('ISBN을 확인해주세요.')
  const data = await apiRequest(`/catalog/books/${encodeURIComponent(isbn13)}`, token, { method: 'PUT' })
  if (!object(data) || data.isbn13 !== isbn13 || !nonblank(data.title) || !Array.isArray(data.authors) ||
      !data.authors.every(author => typeof author === 'string') || !photoUrl(data.thumbnail_url)) throw new ApiResponseError('책 등록 응답 형식이 올바르지 않습니다.')
  return data as RegisteredFeedBook
}

export async function registerTaggedBooks(token: string, tags: BookTagInput[]): Promise<void> {
  for (const isbn13 of new Set(tags.map(tag => tag.isbn13))) await registerFeedBook(token, isbn13)
}

export function normalizePostTags(value: string): string[] {
  return [...new Set(value.split(',').map(tag => tag.trim()).filter(Boolean).map(tag => tag.normalize('NFKC').replace(/\s/g, '').replace(/^#+/, '').toLowerCase()))]
}
