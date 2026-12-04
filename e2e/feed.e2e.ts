import { expect, test } from '@playwright/test'
import { json, mockBackend, signInWithMockSession } from './fixtures'

test('모바일 피드에서 사진·좋아요·댓글·프로필을 사용하고 4:5 사진을 편집해 게시한다', async ({ page }) => {
  const post = { id: 'post1', author: { public_id: 'reader', nickname: '숲속 독서가' }, body: '오늘은 나무 그늘 아래에서 책을 읽었어요.', tags: ['독서'], visibility: 'public', photos: [{ id: 'photo1', url: 'https://photos.e2e.test/cover.svg' }], like_count: 0, liked_by_me: false, comment_count: 0, is_mine: false, version: 1, created_at: '2026-12-04T00:00:00Z', updated_at: '2026-12-04T00:00:00Z' }
  const comments: unknown[] = []
  let created = false
  let savedDraft = { id: 'draft1', body: null as string | null, tags: [] as string[], visibility: 'public', photos: [] as { id: string; url: string | null }[], version: 1, created_at: post.created_at, updated_at: post.updated_at }
  await page.route('https://photos.e2e.test/**', route => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000"><rect width="800" height="1000" fill="#9aab79"/><text x="80" y="470" font-size="76" fill="#1c3025">A quiet read</text></svg>' }))
  await mockBackend(page, async (route, url, method) => {
    if (url.pathname === '/feed') { await json(route, { items: [post], next_cursor: null }); return true }
    if (url.pathname === '/posts/post1/like') { post.liked_by_me = method === 'PUT'; post.like_count = post.liked_by_me ? 1 : 0; await route.fulfill({ status: 204 }); return true }
    if (url.pathname === '/posts/post1') { await json(route, created ? { ...post, is_mine: true } : post); return true }
    if (url.pathname === '/posts/post1/comments') {
      if (method === 'POST') { const body = route.request().postDataJSON(); const comment = { id: 'comment1', parent_id: null, author: post.author, body: body.body, is_deleted: false, reply_count: 0, is_mine: true, can_delete: true, created_at: post.created_at }; comments.push(comment); post.comment_count++; await json(route, comment, 201) }
      else await json(route, { items: comments, next_cursor: null })
      return true
    }
    if (url.pathname === '/users/reader') { await json(route, { ...post.author, bio: '매일 조금씩 읽어요.', post_count: 1, follower_count: 0, following_count: 0, is_following: false, is_me: false }); return true }
    if (url.pathname === '/users/reader/posts') { await json(route, { items: [post], next_cursor: null }); return true }
    if (url.pathname === '/feed/photos') { expect(route.request().postData()).toContain('client_photo_id'); await json(route, { id: 'uploaded', url: null }, 201); return true }
    if (url.pathname === '/drafts' && method === 'POST') { const body = route.request().postDataJSON(); expect(body.photo_ids).toEqual(['uploaded']); expect(body.client_draft_id).toBeTruthy(); savedDraft = { ...savedDraft, body: body.body, tags: body.tags, visibility: body.visibility, photos: body.photo_ids.map((id: string) => ({ id, url: null })) }; await json(route, savedDraft, 201); return true }
    if (url.pathname === '/drafts/draft1/publish' && method === 'POST') { const body = route.request().postDataJSON(); expect(body.client_post_id).toBeTruthy(); expect(body.version).toBe(savedDraft.version); created = true; await json(route, { ...post, body: savedDraft.body, photos: savedDraft.photos, is_mine: true }, 201); return true }
    return false
  })
  await signInWithMockSession(page)
  await page.goto('/feed')
  await expect(page.getByText(post.body)).toBeVisible()
  await expect(page.getByRole('navigation', { name: '주요 메뉴' }).getByRole('link')).toHaveCount(5)
  await page.getByRole('button', { name: /좋아요 0/ }).click()
  await expect(page.getByRole('button', { name: /좋아요 1/ })).toHaveAttribute('aria-pressed', 'true')
  const image = await page.locator('.feed-photo').boundingBox()
  expect(image!.width / image!.height).toBeCloseTo(.8, 2)
  await page.screenshot({ path: '.playwright-mcp/feed-prototype/feed-mobile-implemented.png', fullPage: true })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await expect(page.locator('.feed-page')).toHaveCSS('max-width', '620px')
  const desktopPhoto = await page.locator('.feed-photo').boundingBox()
  expect(desktopPhoto!.width / desktopPhoto!.height).toBeCloseTo(.8, 2)
  await page.screenshot({ path: '.playwright-mcp/feed-prototype/feed-desktop-implemented.png', fullPage: true })
  await page.setViewportSize({ width: 393, height: 851 })
  await page.getByRole('link', { name: '숲속 독서가', exact: true }).click()
  await expect(page.getByRole('heading', { name: '숲속 독서가' })).toBeVisible()
  await page.getByRole('link', { name: '피드', exact: true }).first().click()
  await page.getByRole('link', { name: '댓글 0' }).click()
  await page.getByRole('textbox', { name: '댓글', exact: true }).fill('좋은 독서 시간이네요.')
  await page.getByRole('button', { name: '댓글 등록' }).click()
  await expect(page.getByText('좋은 독서 시간이네요.')).toBeVisible()
  await page.getByRole('link', { name: '글쓰기', exact: true }).click()
  const bytes = await page.evaluate(async () => { const canvas = document.createElement('canvas'); canvas.width = 400; canvas.height = 300; const context = canvas.getContext('2d')!; context.fillStyle = '#8fa875'; context.fillRect(0, 0, 400, 300); return Array.from(new Uint8Array(await (await new Promise<Blob>(resolve => canvas.toBlob(blob => resolve(blob!), 'image/png'))).arrayBuffer())) })
  await page.getByLabel('사진 선택').setInputFiles({ name: 'book.png', mimeType: 'image/png', buffer: Buffer.from(bytes) })
  const crop = page.getByRole('button', { name: '자를 영역', exact: true })
  await expect(crop).toBeVisible()
  const initialCrop = await crop.boundingBox()
  await crop.press('Shift+ArrowLeft')
  await expect.poll(async () => (await crop.boundingBox())!.width).toBeLessThan(initialCrop!.width)
  await crop.press('Shift+ArrowRight')
  await expect.poll(async () => Math.abs((await crop.boundingBox())!.width - initialCrop!.width)).toBeLessThan(1)
  await page.getByRole('button', { name: '이 사진 사용' }).click()
  await expect.poll(() => page.getByAltText('선택한 사진 1').evaluate((element: HTMLImageElement) => element.naturalWidth / element.naturalHeight)).toBe(.8)
  await page.getByLabel('본문', { exact: true }).fill('새로운 독서 이야기')
  await page.screenshot({ path: '.playwright-mcp/feed-prototype/feed-editor-implemented.png', fullPage: true })
  await page.getByRole('button', { name: '게시', exact: true }).click()
  await expect(page.getByRole('heading', { name: '독서 이야기', exact: true })).toBeVisible()
  expect(created).toBe(true)
})
