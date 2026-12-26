import { test, expect, oldtabFixtures } from 'oldtab/playwright'
import { test as base } from '@playwright/test'
import type { OldTabFixtures, Scenario } from 'oldtab/playwright'
import { sampleBuilds } from '../demo/server.js'

const inputs: [Scenario, string, boolean, boolean, string][] = [
  ['before', 'reload', true, true, 'A'],
  ['after', 'reload', true, true, 'B'],
  ['replace', 'reload', false, false, 'B'],
  ['replace', 'save', true, false, 'B'],
  ['replace', 'resume', true, true, 'B'],
  ['retain', 'reload', true, true, 'A']
]

for (const [scenario, mode, draftSurvives, previewOpens, release] of inputs) {
  test.describe(scenario + ' / ' + mode, () => {
    test.use({
      oldtab: async ({}, use) => {
        const builds = await sampleBuilds()
        try { await use({ from: builds.from, to: builds.to, scenario }) }
        finally { await builds.close() }
      }
    })
    test('checks the original text and click across the deploy', async ({ page, deploy }) => {
      const text = 'Bonjour · 你好 · test #' + mode
      await page.goto(deploy.url + '?mode=' + mode + '&lang=en&private=do-not-log')
      await page.getByRole('textbox').fill(text)
      expect(deploy.report().events.some(e => e.type === 'request' && e.path.includes('preview-'))).toBe(false)
      await deploy.swap()
      await page.getByRole('button', { name: 'Preview draft' }).click()
      await expect(page.getByRole('button', { name: 'Run again' })).toBeVisible()
      await expect(page.locator('html')).toHaveAttribute('data-release', release)
      await expect(page.getByRole('textbox')).toHaveValue(draftSurvives ? text : '')
      await expect(page.locator('#preview')).toHaveText(previewOpens ? text : '')
      const report = deploy.report()
      expect(report.removed).toEqual(scenario === 'replace' ? ['/preview-A.js'] : [])
      expect(report.retained).toEqual(scenario === 'retain' ? ['/preview-A.js'] : [])
      expect(report.events.filter(e => e.type === 'request' && e.document)).toHaveLength(
        scenario === 'replace' ? 2 : 1
      )
      expect(JSON.stringify(report)).not.toContain(text)
      expect(JSON.stringify(report)).not.toContain('do-not-log')
    })
  })
}

// A custom Playwright test can extend the fixture directly, without losing its own fixtures.
const custom = base.extend<{ greeting: string }>({ greeting: 'Hi' })
  .extend<OldTabFixtures>(oldtabFixtures)

custom.use({
  oldtab: async ({}, use) => {
    const builds = await sampleBuilds()
    try { await use({ from: builds.from, to: builds.to, scenario: 'retain', basePath: '/editor/' }) }
    finally { await builds.close() }
  }
})

custom('custom test fixtures and nested mounts', async ({ greeting, page, deploy }) => {
  await page.goto(deploy.url + '?lang=en')
  await page.getByRole('textbox').fill(greeting)
  await deploy.swap()
  await page.getByRole('button', { name: 'Preview draft' }).click()
  await expect(page.locator('#preview')).toHaveText(greeting)
  expect(deploy.report().retained).toContain('/editor/preview-A.js')
})
