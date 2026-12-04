import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { json, mockBackend, signInWithMockSession } from './fixtures'

test('계정 임시글을 자동저장하고 다른 화면에서 이어 쓰며 두 기기 충돌을 확인한다', async ({ page }) => {
  let draft = { id: 'draft1', body: null as string | null, tags: [] as string[], visibility: 'public', photos: [], version: 1, created_at: '2026-12-04T00:00:00Z', updated_at: '2026-12-04T00:00:00Z' }
  let exists = false, creates = 0, updates = 0
  const setup = async (target: Page) => {
    await mockBackend(target, async (route, url, method) => {
      if (url.pathname === '/drafts') {
        if (method === 'POST') { const body = route.request().postDataJSON(); expect(body.client_draft_id).toBeTruthy(); creates++; draft = { ...draft, body: body.body }; exists = true; await json(route, draft, 201) }
        else await json(route, { items: exists ? [draft] : [] })
        return true
      }
      if (url.pathname === '/drafts/draft1') {
        if (!exists) { await json(route, { detail: 'not found' }, 404); return true }
        if (method === 'PATCH') {
          const body = route.request().postDataJSON()
          if (body.version !== draft.version) { await json(route, { code: 'draft_conflict', detail: 'conflict' }, 409); return true }
          updates++; draft = { ...draft, ...body, version: draft.version + 1 }; await json(route, draft)
        } else if (method === 'DELETE') { exists = false; await route.fulfill({ status: 204 }) }
        else await json(route, draft)
        return true
      }
      return false
    })
    await signInWithMockSession(target)
  }
  await setup(page)
  await page.goto('/feed/new')
  await page.getByLabel('본문', { exact: true }).fill('어느 기기에서든 이어 쓸 글')
  await expect(page.getByText('임시저장됨', { exact: true })).toBeVisible()
  expect(creates).toBe(1)
  await page.getByRole('link', { name: '임시글 목록' }).click()
  await page.getByRole('link', { name: '어느 기기에서든 이어 쓸 글', exact: true }).click()
  await expect(page.getByLabel('본문', { exact: true })).toHaveValue('어느 기기에서든 이어 쓸 글')

  const other = await page.context().newPage()
  await setup(other); await other.goto('/feed/drafts/draft1/edit')
  await expect(other.getByText('임시저장됨', { exact: true })).toBeVisible()
  await page.getByLabel('본문', { exact: true }).fill('첫 기기에서 수정')
  await page.getByRole('button', { name: '임시저장', exact: true }).click()
  await expect(page.getByText('임시저장됨', { exact: true })).toBeVisible()
  await other.getByLabel('본문', { exact: true }).fill('다른 기기의 작성 내용')
  await other.getByRole('button', { name: '임시저장', exact: true }).click()
  await expect(other.getByText('첫 기기에서 수정', { exact: true })).toBeVisible()
  await expect(other.getByLabel('본문', { exact: true })).toHaveValue('다른 기기의 작성 내용')
  expect(await other.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await other.screenshot({ path: '.playwright-mcp/feed-prototype/draft-conflict-mobile.png', fullPage: true })
  await other.getByRole('button', { name: /최신 버전 기준으로 저장 준비/ }).click()
  await other.getByRole('button', { name: '임시저장', exact: true }).click()
  await expect(other.getByText('임시저장됨', { exact: true })).toBeVisible()
  expect(updates).toBe(2)
  await page.goto('/feed/drafts')
  await expect(page.getByRole('link', { name: '다른 기기의 작성 내용', exact: true })).toBeVisible()
  await page.screenshot({ path: '.playwright-mcp/feed-prototype/drafts-mobile.png', fullPage: true })
  await page.getByRole('button', { name: '다른 기기의 작성 내용 삭제' }).click()
  await page.getByRole('button', { name: '임시글 삭제', exact: true }).click()
  await expect(page.getByText('아직 임시글이 없어요.')).toBeVisible()
  await other.close()
})
