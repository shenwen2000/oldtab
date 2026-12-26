import { test, expect } from '@playwright/test'
import { startDemo } from '../demo/server.js'

const modes = [
  ['reload', false, false],
  ['save', true, false],
  ['resume', true, true],
  ['retain', true, true]
] as const

for (const [mode, draft, preview] of modes) {
  test('interactive demo / ' + mode, async ({ page }) => {
    const app = await startDemo()
    const errors: string[] = []
    page.on('pageerror', err => errors.push(err.message))
    try {
      await page.goto(app.url + '?lang=en&mode=' + mode)
      const frame = page.frameLocator('#editor')
      await expect(page.locator('#events li')).toHaveCount(1)
      const note = 'Remember my typed text <tag> & punctuation / ' + mode
      await frame.getByRole('textbox').fill(note)
      await frame.getByRole('button', { name: 'Deploy B' }).click()
      await expect(page.locator('#active')).toHaveText('Server B')
      await expect(frame.locator('#release')).toHaveText('Page A')
      await frame.getByRole('button', { name: 'Preview draft' }).click()
      await expect(page.locator('#hasDraft')).toHaveAttribute('data-ok', String(draft))
      await expect(page.locator('#hasPreview')).toHaveAttribute('data-ok', String(preview))
      await expect(frame.getByRole('textbox')).toHaveValue(draft ? note : '')
      await expect(frame.locator('output')).toHaveText(preview ? note : '')
      await expect(page.locator('#events li.bad')).toHaveCount(mode === 'retain' ? 0 : 1)
      await expect(page.locator('#events')).not.toContainText(note)
      await frame.getByRole('button', { name: 'Run again' }).click()
      await expect(page.locator('#events li')).toHaveCount(1)
      await expect(frame.getByRole('button', { name: 'Deploy B' })).toBeEnabled()
      expect(errors).toEqual([])
    } finally { await page.close(); await app.close() }
  })
}

test('mobile layout, switching strategies, language and restart', async ({ page }) => {
  const app = await startDemo()
  try {
    await page.setViewportSize({ width: 320, height: 745 })
    await page.goto(app.url + '?lang=en')
    await expect(page.locator('#events li')).toHaveCount(1)
    await page.getByRole('button', { name: '中文' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toContainText('草稿')
    const frame = page.frameLocator('#editor')
    await expect(frame.getByRole('button', { name: '发布 B' })).toBeVisible()
    await page.getByRole('button', { name: '恢复草稿与预览' }).click()
    await expect(page.locator('#editor')).toHaveAttribute('src', /mode=resume/)
    await expect(page.locator('#events li')).toHaveCount(1)
    const content = '测试一下长文本和换行。'.repeat(10)
    await frame.getByRole('textbox').fill(content)
    await frame.getByRole('button', { name: '发布 B' }).click()
    await frame.getByRole('button', { name: '预览草稿' }).click()
    await expect(page.locator('#hasPreview')).toHaveText('已打开')
    await expect(frame.locator('#preview')).toHaveText(content)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await expect.poll(() => frame.locator('main').evaluate(node => {
      const box = node.getBoundingClientRect()
      return box.width <= window.innerWidth && box.height <= window.innerHeight + 1
    })).toBe(true)
    await page.locator('#reset').click()
    await expect(page.locator('#events li')).toHaveCount(1)
  } finally { await page.close(); await app.close() }
})
