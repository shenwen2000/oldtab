import { test, expect } from 'oldtab/playwright'
import { build } from 'vite'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

test.use({
  oldtab: async ({}, use) => {
    const root = await mkdtemp(join(tmpdir(), 'oldtab-vite-'))
    try {
      await writeFile(join(root, 'index.html'), `
        <link rel="icon" href="data:,">
        <label>Note<input autofocus autocomplete="off"></label><button>View</button>
        <output></output><script type="module" src="./main.js"></script>
      `)
      await writeFile(join(root, 'main.js'), `
        const field = document.querySelector('input')
        const output = document.querySelector('output')
        field.value = sessionStorage.getItem('saved') || ''
        window.addEventListener('vite:preloadError', event => {
          event.preventDefault()
          if (sessionStorage.getItem('retry')) return
          sessionStorage.setItem('saved', field.value)
          sessionStorage.setItem('retry', 'true')
          location.reload()
        })
        async function preview() {
          const mod = await import('./view.js')
          if (mod) output.textContent = mod.format(field.value)
        }
        document.querySelector('button').onclick = preview
        if (sessionStorage.getItem('retry')) preview()
      `)
      for (const name of ['A', 'B']) {
        await writeFile(join(root, 'view.js'), 'export const format = s => "' + name + ' / " + s')
        await build({
          configFile: false, publicDir: false, envDir: false, logLevel: 'error', root,
          base: '/notes/', build: { outDir: join(root, name), reportCompressedSize: false }
        })
      }
      await use({ from: join(root, 'A'), to: join(root, 'B'), basePath: '/notes/', assetMaxAge: 600 })
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  }
})

test('real Vite lazy import emits a preload error and restores the draft on B', async ({ page, deploy }) => {
  await page.goto(deploy.url)
  await page.getByLabel('Note').fill('Draft with spaces · 你好')
  await deploy.swap()
  await page.getByRole('button', { name: 'View' }).click()
  await expect(page.locator('output')).toHaveText('B / Draft with spaces · 你好')
  await expect(page.getByLabel('Note')).toHaveValue('Draft with spaces · 你好')
  const report = deploy.report()
  expect(report.removed).toHaveLength(1)
  expect(report.removed[0]).toMatch(/^\/notes\/assets\/view-[\w-]+\.js$/)
  expect(report.events.filter(e => e.type === 'request' && e.document)).toHaveLength(2)
  expect(await page.evaluate(() => (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming).type)).toBe('reload')
})
