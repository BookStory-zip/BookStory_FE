import { expect, test } from '@playwright/test'
import { json, mockBackend, signInWithMockSession } from './fixtures'

const draft = {
  id: 'draft1', body: '복구해야 하는 독서 이야기', tags: ['독서'], visibility: 'followers',
  photos: [{ id: 'photo1', url: null }], version: 1,
  created_at: '2026-12-04T00:00:00Z', updated_at: '2026-12-04T00:00:00Z',
}
const post = { ...draft, id: 'post1', author: { public_id: 'reader', nickname: '독서가' }, like_count: 0, liked_by_me: false, comment_count: 0, is_mine: true }

for (const rejectedStatus of [429, 503, 409, 404]) {
  test(`게시 응답 유실 후 확인 ${rejectedStatus}에도 원래 UUID로 게시물 하나를 복구한다`, async ({ page }) => {
    const requests: { version: number; client_post_id: string }[] = []
    let postsCreated = 0, draftReads = 0, draftExists = true
    await mockBackend(page, async (route, url, method) => {
      if (url.pathname === '/drafts/draft1' && method === 'GET') {
        draftReads++
        await json(route, draftExists ? draft : { detail: 'Draft not found' }, draftExists ? 200 : 404)
        return true
      }
      if (url.pathname === '/drafts/draft1/publish' && method === 'POST') {
        requests.push(route.request().postDataJSON())
        if (requests.length === 1) {
          postsCreated++; draftExists = false
          await route.abort('failed')
        } else if (requests.length === 2) {
          await route.fulfill({
            status: rejectedStatus,
            headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'Retry-After', 'content-type': 'application/json', ...(rejectedStatus === 429 ? { 'Retry-After': '2' } : {}) },
            body: JSON.stringify({ detail: 'Confirmation rejected', ...(rejectedStatus === 429 ? { code: 'rate_limited' } : {}) }),
          })
        } else {
          expect(requests[requests.length - 1]).toEqual(requests[0])
          await json(route, post)
        }
        return true
      }
      if (url.pathname === '/posts/post1' && method === 'GET') { await json(route, post); return true }
      if (url.pathname === '/posts/post1/comments') { await json(route, { items: [], next_cursor: null }); return true }
      return false
    })
    await signInWithMockSession(page)
    await page.goto('/feed/drafts/draft1/edit')
    await expect(page.getByText('임시저장됨', { exact: true })).toBeVisible()
    const initialReads = draftReads
    await page.getByRole('button', { name: '게시', exact: true }).click()
    const retry = page.getByRole('button', { name: '게시 결과 다시 확인', exact: true })
    await expect(retry).toBeVisible()
    await retry.click()
    await expect(page.getByRole('alert')).toContainText('이전 게시 결과는 아직 확인되지 않았어요.')
    await expect(page.getByLabel('본문', { exact: true })).toBeDisabled()
    await expect(page.getByRole('button', { name: '입력을 새 임시글로 보관하기' })).toHaveCount(0)
    if (rejectedStatus === 429) await expect(retry).toBeDisabled()
    await expect(retry).toBeEnabled()
    expect(requests).toHaveLength(2)
    await retry.click()
    await expect(page).toHaveURL(/\/feed\/posts\/post1$/)
    await expect(page.getByText(draft.body, { exact: true })).toBeVisible()
    expect(requests).toHaveLength(3)
    expect(requests[1]).toEqual(requests[0]); expect(requests[2]).toEqual(requests[0])
    expect(postsCreated).toBe(1); expect(draftReads).toBe(initialReads)
  })
}

test('다른 기기가 삭제한 임시글의 최초 게시 404에서 내용을 새 임시글로 복구한다', async ({ page }) => {
  let exists = true, saved: Record<string, unknown> | null = null, patches = 0, publishes = 0
  await mockBackend(page, async (route, url, method) => {
    if (url.pathname === '/drafts/draft1') {
      if (method === 'PATCH') patches++
      await json(route, exists ? draft : { detail: 'Draft not found' }, exists ? 200 : 404)
      return true
    }
    if (url.pathname === '/drafts/draft1/publish' && method === 'POST') {
      publishes++; await json(route, { detail: 'Draft not found' }, 404); return true
    }
    if (url.pathname === '/drafts') {
      if (method === 'POST') {
        const input = route.request().postDataJSON()
        expect(input.client_draft_id).toBeTruthy()
        expect(input.photo_ids).toEqual([])
        saved = { ...draft, id: 'draft2', body: input.body, tags: input.tags, visibility: input.visibility, photos: [] }
        await json(route, saved, 201)
      } else await json(route, { items: saved ? [saved] : [] })
      return true
    }
    return false
  })
  await signInWithMockSession(page)
  await page.goto('/feed/drafts/draft1/edit')
  await expect(page.getByText('임시저장됨', { exact: true })).toBeVisible()
  exists = false
  await page.getByRole('button', { name: '게시', exact: true }).click()
  await page.getByRole('button', { name: '입력을 새 임시글로 보관하기' }).click()
  await expect(page.getByLabel('본문', { exact: true })).toHaveValue(draft.body)
  await expect(page.getByLabel('태그', { exact: true })).toHaveValue('독서')
  await expect(page.getByLabel('공개 범위', { exact: true })).toHaveValue('followers')
  await expect(page.getByRole('button', { name: '1번 사진 삭제' })).toHaveCount(0)
  await page.getByRole('button', { name: '임시저장', exact: true }).click()
  await expect(page.getByText('임시저장됨', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: '임시글 목록', exact: true }).click()
  await expect(page.getByRole('link', { name: draft.body, exact: true })).toHaveAttribute('href', '/feed/drafts/draft2/edit')
  expect(patches).toBe(0); expect(publishes).toBe(1)
  expect(saved).toMatchObject({ body: draft.body, tags: draft.tags, visibility: draft.visibility, photos: [] })
})
