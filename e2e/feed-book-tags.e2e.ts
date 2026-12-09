import { expect, test } from '@playwright/test'
import { json, mockBackend, signInWithMockSession } from './fixtures'

test('사진별 책 태그를 선택·배치해 임시저장하고 이어쓰기·게시·상세 링크를 확인한다', async ({ page }) => {
  const original = { isbn13: '9788936434120', title: '소년이 온다', x: .5, y: .5 }
  const added = { isbn13: '9788936433598', title: '다른 독서 이야기', authors: ['독서가'], thumbnail_url: null }
  let draft = { id: 'draft1', body: '사진 속에서 만난 책', tags: [], visibility: 'public', photos: [{ id: 'p1', url: 'https://photos.e2e.test/portrait.svg', books: [original] }, { id: 'p2', url: 'https://photos.e2e.test/landscape.svg', books: [] as typeof original[] }], version: 1, created_at: '2026-12-08T00:00:00Z', updated_at: '2026-12-08T00:00:00Z' }
  let writes = 0, registrations = 0
  const post = () => ({ ...draft, id: 'post1', author: { public_id: 'reader', nickname: '숲속 독서가' }, like_count: 0, liked_by_me: false, comment_count: 0, is_mine: true })
  await page.route('https://photos.e2e.test/**', route => {
    const landscape = route.request().url().includes('landscape')
    return route.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="${landscape ? 1200 : 800}" height="${landscape ? 700 : 1000}"><rect width="100%" height="100%" fill="#829774"/><text x="70" y="240" font-size="50" fill="#102218">Books in the forest</text></svg>` })
  })
  await mockBackend(page, async (route, url, method) => {
    if (url.pathname === '/books/search') { await json(route, { documents: [{ ...added, thumbnail: null }], meta: { is_end: true } }); return true }
    if (url.pathname === `/catalog/books/${added.isbn13}`) { expect(method).toBe('PUT'); registrations++; await json(route, added, 201); return true }
    if (url.pathname === '/drafts/draft1') {
      if (method === 'PATCH') {
        const input = route.request().postDataJSON()
        expect(input.version).toBe(draft.version)
        writes++
        const ids: string[] = input.photo_ids ?? draft.photos.map(photo => photo.id)
        draft = { ...draft, ...input, version: draft.version + 1, photos: ids.map(id => {
          const photo = draft.photos.find(item => item.id === id)!
          return { ...photo, books: input.book_tags === undefined ? photo.books : input.book_tags.filter((tag: { photo_id: string }) => tag.photo_id === id).map((tag: typeof original) => ({ isbn13: tag.isbn13, title: tag.isbn13 === added.isbn13 ? added.title : original.title, x: tag.x, y: tag.y })) }
        }) }
      }
      await json(route, draft); return true
    }
    if (url.pathname === '/drafts/draft1/publish') { expect(route.request().postDataJSON().version).toBe(draft.version); await json(route, post(), 201); return true }
    if (url.pathname === '/posts/post1') { await json(route, post()); return true }
    if (url.pathname === '/posts/post1/comments') { await json(route, { items: [], next_cursor: null }); return true }
    return false
  })
  await signInWithMockSession(page)
  await page.goto('/feed/drafts/draft1/edit')
  await page.getByRole('button', { name: '1번 사진 책 태그 편집' }).click()
  await page.getByLabel('책 검색어', { exact: true }).fill('다른 독서')
  await page.getByRole('button', { name: '책 찾기', exact: true }).click()
  await page.getByRole('button', { name: `${added.title} 선택`, exact: true }).click()
  await expect(page.getByRole('button', { name: `${added.title} 위치 선택`, exact: true })).toBeVisible()
  const canvas = page.getByRole('button', { name: '사진에서 태그 위치 선택', exact: true })
  const bounds = await canvas.boundingBox(); expect(bounds).not.toBeNull()
  await canvas.click({ position: { x: bounds!.width * .25, y: bounds!.height * .7 } })
  await expect(page.getByLabel('가로 위치', { exact: true })).toHaveValue('25')
  await expect(page.getByLabel('세로 위치', { exact: true })).toHaveValue('70')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: '.playwright-mcp/feed-prototype/book-tags-editor-mobile.png', fullPage: true })
  await page.getByRole('button', { name: '태그 편집 완료', exact: true }).click()
  await expect(page.getByRole('button', { name: '1번 사진 책 태그 편집' })).toBeFocused()
  await expect(page.getByText('임시저장됨', { exact: true })).toBeVisible()
  expect(registrations).toBe(1); expect(writes).toBe(1)
  expect(draft.photos[0].books).toHaveLength(2)
  await page.reload()
  await page.getByRole('button', { name: '1번 사진 책 태그 편집' }).click()
  await page.getByRole('button', { name: `${added.title} 위치 선택`, exact: true }).click()
  await expect(page.getByLabel('가로 위치', { exact: true })).toHaveValue('25')
  await page.getByRole('button', { name: '태그 편집 완료', exact: true }).click()
  // 사진 순서가 바뀌어도 태그는 같은 사진 ID를 따라간다.
  await page.getByRole('button', { name: '2번 사진 앞으로', exact: true }).click()
  await expect(page.getByText('임시저장됨', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '게시', exact: true }).click()
  await expect(page).toHaveURL(/\/feed\/posts\/post1$/)
  const slides = page.locator('.feed-slide')
  await expect(slides.nth(0).getByRole('button', { name: /책 태그 보기/ })).toHaveCount(0)
  const tagged = slides.nth(1)
  await tagged.scrollIntoViewIfNeeded()
  await tagged.getByRole('button', { name: /책 태그 보기/ }).click()
  await expect(tagged.locator('.feed-book-labels').getByRole('link', { name: added.title, exact: true })).toHaveAttribute('href', `/catalog/${added.isbn13}`)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: '.playwright-mcp/feed-prototype/book-tags-post-mobile.png', fullPage: true })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await tagged.scrollIntoViewIfNeeded()
  await expect(tagged.locator('.feed-book-labels').getByRole('link', { name: added.title, exact: true })).toBeVisible()
  const imageBox = await tagged.locator('.feed-photo-content').boundingBox()
  const labelBox = await tagged.locator('.feed-book-labels').getByRole('link', { name: added.title, exact: true }).boundingBox()
  expect(imageBox).not.toBeNull(); expect(labelBox).not.toBeNull()
  expect(labelBox!.x).toBeGreaterThanOrEqual(imageBox!.x)
  expect(labelBox!.x + labelBox!.width).toBeLessThanOrEqual(imageBox!.x + imageBox!.width + 1)
  await page.screenshot({ path: '.playwright-mcp/feed-prototype/book-tags-post-desktop.png', fullPage: true })
})

test('모바일에서 같은 위치에 겹친 책 10권을 전체 목록으로 각각 터치해 연다', async ({ page }) => {
  const books = Array.from({ length: 10 }, (_, index) => ({ isbn13: `978000000${String(index).padStart(4, '0')}`, title: `겹친 책 ${index + 1}`, x: .5, y: .5 }))
  const post = { id: 'overlap', author: { public_id: 'reader', nickname: '독서가' }, body: null, tags: [], visibility: 'public', photos: [{ id: 'p', url: 'https://photos.e2e.test/overlap.svg', books }], version: 1, like_count: 0, liked_by_me: false, comment_count: 0, is_mine: false, created_at: '2026-12-08T00:00:00Z', updated_at: '2026-12-08T00:00:00Z' }
  await page.route('https://photos.e2e.test/**', route => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000"><rect width="800" height="1000" fill="#829774"/></svg>' }))
  await mockBackend(page, async (route, url) => {
    if (url.pathname === '/posts/overlap') { await json(route, post); return true }
    if (url.pathname === '/posts/overlap/comments') { await json(route, { items: [], next_cursor: null }); return true }
    return false
  })
  await signInWithMockSession(page)
  await page.goto('/feed/posts/overlap')
  for (const book of books) {
    const toggle = page.getByRole('button', { name: /책 태그 (보기|숨기기)$/ })
    if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.tap()
    const list = page.getByRole('list', { name: /태그된 책 전체$/ })
    const link = list.getByRole('link', { name: book.title, exact: true })
    await link.scrollIntoViewIfNeeded()
    await link.tap()
    await expect(page).toHaveURL(`/catalog/${book.isbn13}`)
    await page.goBack()
    await expect(page).toHaveURL('/feed/posts/overlap')
  }
  const toggle = page.getByRole('button', { name: /책 태그 (보기|숨기기)$/ })
  if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.tap()
  await page.screenshot({ path: '.playwright-mcp/feed-prototype/book-tags-overlap-mobile.png', fullPage: true })
})
