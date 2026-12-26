// Check the actual npm tarball in an unrelated, offline consumer with no Playwright install.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const npm = process.env.npm_execpath
if (!npm) throw new Error('Run with npm run test:pack')
const temp = await mkdtemp(join(tmpdir(), 'oldtab-consumer-'))
const run = (args, cwd = temp) => execFileSync(process.execPath, args, { encoding: 'utf8', cwd })
try {
  const [pkg] = JSON.parse(run([npm, 'pack', '--pack-destination', temp,
    '--cache', join(temp, 'pack-cache'), '--ignore-scripts', '--json'], process.cwd()))
  const contents = pkg.files.map(file => file.path)
  for (const name of ['src/index.cjs', 'src/index.d.cts', 'src/playwright.cjs', 'src/playwright.d.cts',
    'bin/oldtab.js', 'demo/index.html', 'demo/editor.js', 'README.md', 'README.zh-CN.md', 'LICENSE']) {
    assert.ok(contents.includes(name), name + ' missing from archive')
  }
  assert.ok(contents.every(file => /^(src\/|demo\/|bin\/|package\.json$|LICENSE$|README.*\.md$)/.test(file)))
  await writeFile(join(temp, 'package.json'), '{"private":true,"type":"module"}')
  run([npm, 'install', '--no-save', '--ignore-scripts', '--no-fund', '--no-audit', '--offline',
    '--cache', join(temp, 'cache'), join(temp, pkg.filename)])
  assert.match(run(['node_modules/oldtab/bin/oldtab.js', '--help']), /oldtab demo/)
  run(['--input-type=commonjs', '-e',
    "require('node:assert/strict').equal(typeof require('oldtab').createDeployment, 'function')"])
  for (const release of ['A', 'B']) {
    await mkdir(join(temp, release))
    await writeFile(join(temp, release, 'index.html'), release)
  }
  run(['--input-type=module', '-e', [
    "import assert from 'node:assert/strict'",
    "import { createDeployment } from 'oldtab'",
    "const app = await createDeployment({ from: 'A', to: 'B' })",
    "try {",
    "  assert.equal(await (await fetch(app.url)).text(), 'A')",
    "  await app.swap()",
    "  assert.equal(await (await fetch(app.url)).text(), 'B')",
    "} finally { await app.close() }"
  ].join('\n')])
  console.log(pkg.filename + ' · ' + contents.length + ' files · ' + pkg.size + ' bytes · offline consumer passed')
} finally {
  await rm(temp, { recursive: true, force: true })
}
