import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import test from 'node:test'
import { sampleBuilds } from '../demo/server.js'

test('help and malformed options return useful exit codes', () => {
  const help = spawnSync(process.execPath, ['bin/oldtab.js', '--help'], { encoding: 'utf8' })
  assert.equal(help.status, 0)
  assert.match(help.stdout, /oldtab serve/)
  const invalid = spawnSync(process.execPath, ['bin/oldtab.js', 'serve', 'a'], { encoding: 'utf8' })
  assert.equal(invalid.status, 1)
  assert.match(invalid.stderr, /serve <before> <after>/)
})

test('serve swaps files on Enter, reports retained modules and exits on EOF', { timeout: 15000 }, async t => {
  const builds = await sampleBuilds()
  const child = spawn(process.execPath,
    ['bin/oldtab.js', 'serve', builds.from, builds.to, '--retain', '--base', '/site/'],
    { stdio: ['pipe', 'pipe', 'inherit'] })
  const exited = once(child, 'close')
  t.after(async () => {
    if (child.exitCode === null) child.kill()
    await exited
    await builds.close()
  })
  const output = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  const line = async () => {
    const result = await output.next()
    assert.ok(!result.done, 'CLI stopped unexpectedly')
    return result.value
  }
  const url = (await line()).split('  ')[1]
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/site\/$/)
  assert.match(await line(), /Enter/)
  assert.equal((await fetch(url)).headers.get('x-oldtab-build'), 'A')
  child.stdin.write('\n')
  assert.match(await line(), /Build B/)
  assert.equal((await fetch(url)).headers.get('x-oldtab-build'), 'B')
  assert.equal((await fetch(url + 'preview-A.js')).headers.get('x-oldtab-build'), 'A')
  child.stdin.write('\n')
  const summary = []
  while (summary.at(-1) !== '}') summary.push(await line())
  assert.deepEqual(JSON.parse(summary.join('\n')).retained, ['/site/preview-A.js'])
  child.stdin.end()
  assert.equal((await exited)[0], 0)
})
