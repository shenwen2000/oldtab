const { test, expect } = require('oldtab/playwright')
const { createDeployment } = require('oldtab')
const { mkdtemp, mkdir, writeFile, rm } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')

test.use({
  oldtab: async ({}, use) => {
    const root = await mkdtemp(join(tmpdir(), 'oldtab-commonjs-'))
    try {
      for (const release of ['A', 'B']) {
        await mkdir(join(root, release))
        await writeFile(join(root, release, 'index.html'), '<h1>' + release + '</h1>')
      }
      await use({ from: join(root, 'A'), to: join(root, 'B') })
    } finally { await rm(root, { recursive: true, force: true }) }
  }
})

test('CommonJS projects can use both public entry points', async ({ page, deploy }) => {
  expect(typeof createDeployment).toBe('function')
  await page.goto(deploy.url)
  await expect(page.getByRole('heading')).toHaveText('A')
  await deploy.swap()
  await page.reload()
  await expect(page.getByRole('heading')).toHaveText('B')
})
