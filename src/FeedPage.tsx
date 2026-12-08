import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, Route, Routes, useLocation, useParams } from 'react-router'
import { withAccessToken } from './lib/auth'
import { commonErrorMessage, isUnclearWrite } from './lib/errors'
import { getFeed, getPost, getTagPosts, getUserPosts, getUserProfile, getFollowUsers, setPostLike, setUserFollow, getComments, getReplies, createComment, deleteComment, getMyFeedProfile, updateFeedBio } from './lib/feed'
import type { CursorPage, FeedPost, FeedProfile, FeedUser, FeedComment } from './lib/feed'
import FeedEditor from './FeedEditor'
import DraftEditor from './DraftEditor'
import DraftList from './DraftList'
import FeedPhotoBooks from './FeedPhotoBooks'
import type { FeedPhoto, MyFeedProfile } from './lib/feed'
import ConfirmDialog from './ConfirmDialog'
import useFeedCooldown from './useFeedCooldown'
import { ApiError } from './lib/api'

type Loader<T> = (token: string, cursor?: string) => Promise<CursorPage<T>>
function usePage<T>(load: Loader<T>, identity: (item: T) => string) {
  const [items, setItems] = useState<T[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const active = useRef(false)
  const busy = useRef(false)
  const failedCursor = useRef<string | undefined>(undefined)
  const pageCount = useRef(1)
  const generation = useRef(0)
  const retryRefresh = useRef(false)
  const identify = useRef(identity)
  const fetchPage = useCallback(async (next?: string, refresh = false) => {
    if (busy.current && !refresh) return
    const request = ++generation.current
    busy.current = true
    setLoading(true)
    setError('')
    try {
      let cursor = next
      let page: CursorPage<T>
      const fresh: T[] = []
      const count = refresh ? pageCount.current : 1
      let fetched = 0
      do {
        page = await withAccessToken(token => load(token, cursor))
        if (!active.current || generation.current !== request) return
        if (page.next_cursor !== null && page.next_cursor === cursor) throw new Error('Repeated cursor')
        fresh.push(...page.items)
        cursor = page.next_cursor ?? undefined
        fetched++
      } while (fetched < count && page.next_cursor !== null)
      setItems(previous => {
        const merged = next === undefined ? fresh : [...previous, ...fresh]
        return [...new Map(merged.map(item => [identify.current(item), item])).values()]
      })
      setCursor(page.next_cursor)
      pageCount.current = next === undefined ? fetched : pageCount.current + fetched
    } catch (failure) {
      if (!active.current || generation.current !== request) return
      retryRefresh.current = refresh
      failedCursor.current = failure instanceof ApiError && failure.code === 'invalid_cursor' ? undefined : next
      if (active.current) setError(commonErrorMessage(failure, '목록을 불러오지 못했어요.'))
    } finally {
      if (generation.current === request) {
        busy.current = false
        if (active.current) setLoading(false)
      }
    }
  }, [load])
  useEffect(() => {
    active.current = true
    void fetchPage()
    return () => { active.current = false }
  }, [fetchPage])
  return { items, setItems, loading, error, refresh: () => fetchPage(undefined, true), retry: () => fetchPage(failedCursor.current, retryRefresh.current), more: cursor !== null ? () => fetchPage(cursor) : null }
}

function PageEnd({ page }: { page: { loading: boolean; error: string; retry: () => Promise<void>; more: (() => Promise<void>) | null } }) {
  return <>{page.error && <p role="alert">{page.error}</p>}{page.loading && <p role="status">불러오는 중…</p>}
    {page.error ? <button disabled={page.loading} onClick={() => void page.retry()}>다시 불러오기</button> : page.more && <button className="secondary" disabled={page.loading} onClick={() => void page.more?.()}>더 보기</button>}</>
}

function Photo({ photo, label, refresh }: { photo: FeedPhoto; label: string; refresh: () => Promise<void> }) {
  const { url } = photo
  const [ratio, setRatio] = useState(4 / 5)
  const [failed, setFailed] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const busy = useRef(false)
  const attempted = useRef(false)
  const reload = async () => {
    if (busy.current) return
    busy.current = true
    setPending(true)
    try { await refresh(); setFailed(null) } finally { busy.current = false; setPending(false) }
  }
  return <div className="feed-photo">{url && failed !== url ? <div className="feed-photo-content" style={{ width: `${Math.min(1, ratio / .8) * 100}%`, height: `${Math.min(1, .8 / ratio) * 100}%` }}><img src={url} alt={label} loading="lazy" onLoad={event => { attempted.current = false; const image = event.currentTarget; if (image.naturalWidth && image.naturalHeight) setRatio(image.naturalWidth / image.naturalHeight) }} onError={() => { setFailed(url); if (!attempted.current) { attempted.current = true; void reload() } }} /><FeedPhotoBooks books={photo.books ?? []} label={label} /></div> : <div><p>사진을 불러오지 못했어요.</p><button className="secondary" disabled={pending} onClick={() => void reload()}>{pending ? '불러오는 중…' : '사진 다시 불러오기'}</button></div>}</div>
}

function PostCard({ post, onChange, onUnavailable }: { post: FeedPost; onChange: (post: FeedPost) => void; onUnavailable?: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [unconfirmed, setUnconfirmed] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const cooldown = useFeedCooldown()
  const locked = useRef(false)
  const active = useRef(true)
  const inFlight = useRef<Promise<void> | null>(null)
  useEffect(() => { active.current = true; return () => { active.current = false } }, [])
  const refresh = () => {
    if (inFlight.current) return inFlight.current
    const request = (async () => {
    try {
      const latest = await withAccessToken(token => getPost(token, post.id))
      if (active.current) { onChange(latest); setError(''); setUnconfirmed(false) }
    } catch (failure) { if (active.current) { if (failure instanceof ApiError && failure.status === 404) { setUnavailable(true); onUnavailable?.() } setError(commonErrorMessage(failure, '게시물을 다시 확인하지 못했어요.')) } }
    })()
    inFlight.current = request.finally(() => { inFlight.current = null })
    return inFlight.current
  }
  const like = async () => {
    if (locked.current || unconfirmed || cooldown.blocked) return
    locked.current = true; setBusy(true); setError('')
    try { if (inFlight.current) await inFlight.current; if (!active.current) return; await withAccessToken(token => setPostLike(token, post.id, !post.liked_by_me)); if (active.current) setUnconfirmed(true); await refresh() }
    catch (failure) { if (active.current) { if (failure instanceof ApiError && failure.status === 404) { setUnavailable(true); onUnavailable?.() } cooldown.block(failure); setUnconfirmed(isUnclearWrite(failure)); setError(commonErrorMessage(failure, '좋아요를 반영하지 못했어요. 다시 확인해주세요.')) } }
    finally { locked.current = false; if (active.current) setBusy(false) }
  }
  if (unavailable) return <p role="status">삭제되었거나 볼 수 없는 게시물이에요.</p>
  return <article className="feed-card" aria-label={`${post.author.nickname}의 게시물`}>
    <header><Link to={`/feed/users/${encodeURIComponent(post.author.public_id)}`}>{post.author.nickname}</Link><span>{post.visibility === 'followers' ? '팔로워 공개' : '전체 공개'}</span></header>
    {post.photos.length > 0 && <div className="feed-photos" aria-label={`게시물 사진 ${post.photos.length}장`} tabIndex={0}>{post.photos.map((photo, index) => <div className="feed-slide" key={photo.id}><Photo photo={photo} label={`${post.author.nickname}의 게시물 사진 ${index + 1}`} refresh={refresh} /><span className="feed-photo-index">{index + 1}/{post.photos.length}</span></div>)}</div>}
    <div className="feed-card-content"><div className="feed-actions"><button className="secondary" aria-pressed={post.liked_by_me} disabled={busy || unconfirmed || cooldown.blocked} onClick={() => void like()}>{post.liked_by_me ? '♥' : '♡'} 좋아요 {post.like_count}</button><Link to={`/feed/posts/${encodeURIComponent(post.id)}`}>댓글 {post.comment_count}</Link>{post.is_mine && <Link to={`/feed/posts/${encodeURIComponent(post.id)}/edit`}>수정</Link>}</div>
      {error && <p role="alert">{error} <button className="secondary" disabled={busy} onClick={() => void refresh()}>상태 다시 확인</button></p>}
      {post.body && <><p className={`feed-body${!expanded && [...post.body].length > 140 ? ' feed-body-collapsed' : ''}`}>{post.body}</p>{[...post.body].length > 140 && <button className="link-button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? '본문 접기' : '본문 더 보기'}</button>}</>}<div className="feed-tags">{post.tags.map(tag => <Link key={tag} to={`/feed/tags/${encodeURIComponent(tag)}`}>#{tag}</Link>)}</div><time dateTime={post.created_at}>{new Date(post.created_at).toLocaleDateString('ko-KR')}</time></div>
  </article>
}

function Posts({ user, tag }: { user?: string; tag?: string }) {
  const load = useCallback((token: string, cursor?: string) => user ? getUserPosts(token, user, cursor) : tag ? getTagPosts(token, tag, cursor) : getFeed(token, cursor), [user, tag])
  const page = usePage(load, post => post.id)
  return <>{!page.loading && !page.error && !page.items.length && <p>아직 게시물이 없어요. 첫 독서 이야기를 남겨보세요.</p>}{page.items.map(post => <PostCard key={post.id} post={post} onChange={latest => page.setItems(items => items.map(item => item.id === latest.id ? latest : item))} />)}<PageEnd page={page} /></>
}

function CommentForm({ postId, parentId, onSaved }: { postId: string; parentId?: string; onSaved: (comment: FeedComment) => void }) {
  const [body, setBody] = useState('')
  const [pending, setPending] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const cooldown = useFeedCooldown()
  const [error, setError] = useState('')
  const request = useRef<{ client_comment_id: string; body: string; parent_id?: string } | null>(null)
  const busy = useRef(false)
  const submit = async () => {
    if (busy.current || cooldown.blocked || !body.trim() || [...body.trim()].length > 500) return
    busy.current = true; setPending(true); setError('')
    request.current ??= { client_comment_id: crypto.randomUUID(), body: body.trim(), ...(parentId ? { parent_id: parentId } : {}) }
    try { const comment = await withAccessToken(token => createComment(token, postId, request.current!)); request.current = null; setRetrying(false); setBody(''); onSaved(comment) }
    catch (failure) { cooldown.block(failure); const unknown = isUnclearWrite(failure); setRetrying(unknown); if (!unknown) request.current = null; setError(commonErrorMessage(failure, '댓글을 저장하지 못했어요. 같은 내용으로 다시 시도할 수 있어요.')) }
    finally { busy.current = false; setPending(false) }
  }
  return <form onSubmit={event => { event.preventDefault(); void submit() }}><label> {parentId ? '답글' : '댓글'}<textarea value={body} readOnly={retrying} disabled={pending} onChange={event => setBody(event.target.value)} /></label><small>{[...body].length}/500</small>{error && <p role="alert">{error}</p>}<button disabled={pending || cooldown.blocked || !body.trim() || [...body.trim()].length > 500}>{pending ? '저장 중…' : retrying ? '같은 내용으로 다시 시도' : parentId ? '답글 등록' : '댓글 등록'}</button></form>
}

function Comments({ postId, parentId, onChanged }: { postId: string; parentId?: string; onChanged: () => void }) {
  const load = useCallback((token: string, cursor?: string) => parentId ? getReplies(token, parentId, cursor) : getComments(token, postId, cursor), [postId, parentId])
  const page = usePage(load, comment => comment.id)
  const changed = () => { void page.refresh(); onChanged() }
  const ordered = [...page.items].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
  return <div className={parentId ? 'feed-replies' : 'feed-comments'}>{ordered.map(comment => <Comment key={comment.id} comment={comment} postId={postId} onChanged={changed} />)}<PageEnd page={page} /><CommentForm postId={postId} parentId={parentId} onSaved={comment => { page.setItems(items => [...items.filter(item => item.id !== comment.id), comment]); onChanged() }} /></div>
}
function Comment({ comment, postId, onChanged }: { comment: FeedComment; postId: string; onChanged: () => void }) {
  const [expanded, setExpanded] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const busy = useRef(false)
  const remove = async () => {
    if (busy.current) return
    setConfirming(false)
    busy.current = true; setPending(true)
    try { await withAccessToken(token => deleteComment(token, comment.id)); onChanged() }
    catch (failure) { setError(commonErrorMessage(failure, '댓글을 삭제하지 못했어요.')) }
    finally { busy.current = false; setPending(false) }
  }
  return <article className="feed-comment">{comment.author && <Link to={`/feed/users/${encodeURIComponent(comment.author.public_id)}`}>{comment.author.nickname}</Link>}<p className="feed-body">{comment.is_deleted ? '삭제된 댓글입니다.' : comment.body}</p>{error && <p role="alert">{error}</p>}{comment.can_delete && !comment.is_deleted && <button className="link-button" disabled={pending} onClick={() => setConfirming(true)}>삭제</button>}{!comment.parent_id && <><button className="link-button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? '답글 접기' : `답글 ${comment.reply_count}개 보기 · 답글 쓰기`}</button>{expanded && <Comments postId={postId} parentId={comment.id} onChanged={onChanged} />}</>}<ConfirmDialog open={confirming} title="댓글을 삭제할까요?" message="삭제한 댓글은 되돌릴 수 없어요. 답글이 있으면 삭제된 댓글로 남아요." confirmLabel="댓글 삭제" danger onCancel={() => setConfirming(false)} onConfirm={() => void remove()} /></article>
}

function PostDetail() {
  const { postId = '' } = useParams()
  const [post, setPost] = useState<FeedPost | null>(null)
  const [error, setError] = useState('')
  const active = useRef(false)
  const load = useCallback(async () => {
    try { const item = await withAccessToken(token => getPost(token, postId)); if (active.current) { setPost(item); setError('') } }
    catch (failure) { if (active.current) { if (failure instanceof ApiError && failure.status === 404) setPost(null); setError(commonErrorMessage(failure, '게시물을 볼 수 없거나 불러오지 못했어요.')) } }
  }, [postId])
  useEffect(() => {
    active.current = true
    void withAccessToken(token => getPost(token, postId)).then(item => { if (active.current) setPost(item) }).catch(failure => { if (active.current) setError(commonErrorMessage(failure, '게시물을 불러오지 못했어요.')) })
    return () => { active.current = false }
  }, [postId])
  return <><h1>독서 이야기</h1>{error && <p role="alert">{error}<button onClick={() => void load()}>다시 불러오기</button></p>}{post ? <><PostCard post={post} onChange={setPost} onUnavailable={() => { setPost(null); setError('삭제되었거나 볼 수 없는 게시물이에요.') }} /><h2>댓글</h2><Comments postId={postId} onChanged={() => void load()} /></> : !error && <p role="status">불러오는 중…</p>}</>
}

function Profile() {
  const { publicId = '' } = useParams()
  const [profile, setProfile] = useState<FeedProfile | null>(null)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [unconfirmed, setUnconfirmed] = useState(false)
  const cooldown = useFeedCooldown()
  const active = useRef(false)
  const busy = useRef(false)
  const load = useCallback(async () => {
    try { const result = await withAccessToken(token => getUserProfile(token, publicId)); if (active.current) { setProfile(result); setError(''); setUnconfirmed(false) } }
    catch (failure) { if (active.current) { if (failure instanceof ApiError && failure.status === 404) setProfile(null); setError(commonErrorMessage(failure, '프로필을 불러오지 못했어요.')) } }
  }, [publicId])
  useEffect(() => {
    active.current = true
    void withAccessToken(token => getUserProfile(token, publicId)).then(result => { if (active.current) setProfile(result) }).catch(failure => { if (active.current) setError(commonErrorMessage(failure, '프로필을 불러오지 못했어요.')) })
    return () => { active.current = false }
  }, [publicId])
  const follow = async () => {
    if (busy.current || !profile || unconfirmed || cooldown.blocked) return
    busy.current = true; setPending(true)
    try { await withAccessToken(token => setUserFollow(token, publicId, !profile.is_following)); if (active.current) setUnconfirmed(true); await load() }
    catch (failure) { if (active.current) { cooldown.block(failure); setUnconfirmed(isUnclearWrite(failure)); setError(commonErrorMessage(failure, '팔로우 상태를 변경하지 못했어요.')) } }
    finally { busy.current = false; if (active.current) setPending(false) }
  }
  return <>{error && <p role="alert">{error}<button disabled={pending} onClick={() => void load()}>다시 확인</button></p>}{profile ? <><header className="feed-profile"><h1>{profile.nickname}</h1><p>{profile.bio}</p><p>게시물 {profile.post_count} · <Link to="followers">팔로워 {profile.follower_count}</Link> · <Link to="following">팔로잉 {profile.following_count}</Link></p>{!profile.is_me && <button disabled={pending || unconfirmed || cooldown.blocked} aria-pressed={profile.is_following} onClick={() => void follow()}>{profile.is_following ? '팔로잉 취소' : '팔로우'}</button>}</header><Posts key={`${publicId}-${profile.is_following}`} user={publicId} /></> : !error && <p role="status">불러오는 중…</p>}</>
}
function Users({ kind }: { kind: 'followers' | 'following' }) {
  const { publicId = '' } = useParams()
  const load = useCallback((token: string, cursor?: string) => getFollowUsers(token, publicId, kind, cursor), [publicId, kind])
  const page = usePage<FeedUser>(load, user => user.public_id)
  return <><h1>{kind === 'followers' ? '팔로워' : '팔로잉'}</h1>{page.items.map(user => <p key={user.public_id}><Link to={`/feed/users/${encodeURIComponent(user.public_id)}`}>{user.nickname}</Link> {user.bio}</p>)}{!page.loading && !page.error && !page.items.length && <p>아직 목록이 비어 있어요.</p>}<PageEnd page={page} /></>
}
function TagPosts() { const { tag = '' } = useParams(); return <><h1>#{tag}</h1><Posts tag={tag} /></> }

function MyProfile() {
  const [profile, setProfile] = useState<MyFeedProfile | null>(null)
  const [bio, setBio] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const busy = useRef(false)
  const active = useRef(false)
  useEffect(() => {
    active.current = true
    void withAccessToken(getMyFeedProfile).then(result => { if (active.current) { setProfile(result); setBio(result.bio ?? '') } }).catch(failure => { if (active.current) setError(commonErrorMessage(failure, '프로필을 불러오지 못했어요.')) })
    return () => { active.current = false }
  }, [])
  const save = async () => {
    if (busy.current || [...bio].length > 100) return
    busy.current = true; setPending(true); setError('')
    try { const result = await withAccessToken(token => updateFeedBio(token, bio.trim() || null)); if (active.current) { setProfile(result); setBio(result.bio ?? '') } }
    catch (failure) { if (active.current) setError(commonErrorMessage(failure, '소개를 저장하지 못했어요.')) }
    finally { busy.current = false; if (active.current) setPending(false) }
  }
  return <><h1>내 프로필</h1>{error && <p role="alert">{error}</p>}{profile && <><h2>{profile.nickname ?? '독서가'}</h2><form onSubmit={event => { event.preventDefault(); void save() }}><label>한 줄 소개<textarea value={bio} disabled={pending} onChange={event => setBio(event.target.value)} /></label><small>{[...bio].length}/100</small><button disabled={pending || [...bio].length > 100}>{pending ? '저장 중…' : '소개 저장'}</button></form><p><Link to="/settings">계정에서 닉네임 변경</Link></p>{profile.public_id ? <Link to={`/feed/users/${encodeURIComponent(profile.public_id)}`}>내 게시물과 팔로워 보기</Link> : <p>첫 활동을 시작하면 공개 프로필이 만들어져요.</p>}</>}</>
}

export default function FeedPage() {
  const location = useLocation()
  const editing = location.pathname.endsWith('/new') || location.pathname.endsWith('/edit')
  return <section className="feed-page">{!editing && <nav className="feed-top"><Link to="/feed">피드</Link><Link to="/feed/me">내 프로필</Link><Link to="/feed/drafts">임시글</Link><Link to="/feed/new">글쓰기</Link></nav>}<Routes key={location.pathname + location.search}><Route index element={<><h1>독서 이야기</h1><Posts /></>} /><Route path="me" element={<MyProfile />} /><Route path="new" element={<DraftEditor />} /><Route path="drafts" element={<DraftList />} /><Route path="drafts/:draftId/edit" element={<DraftEditor />} /><Route path="posts/:postId/edit" element={<FeedEditor />} /><Route path="posts/:postId" element={<PostDetail />} /><Route path="users/:publicId" element={<Profile />} /><Route path="users/:publicId/followers" element={<Users kind="followers" />} /><Route path="users/:publicId/following" element={<Users kind="following" />} /><Route path="tags/:tag" element={<TagPosts />} /></Routes></section>
}
