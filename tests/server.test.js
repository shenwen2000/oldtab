import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { createDeployment } from 'oldtab'

const root = await mkdtemp(join(tmpdir(), 'oldtab-unit-'))
const from = join(root, 'a')
const to = join(root, 'b')

before(async () => {
  for (const [dir, name] of [[from, 'A'], [to, 'B']]) {
    await mkdir(join(dir, 'docs'), { recursive: true })
    await writeFile(join(dir, 'index.html'), name)
    await writeFile(join(dir, 'docs', 'index.html'), 'Docs ' + name)
    await writeFile(join(dir, 'common.js'), 'common ' + name)
    await writeFile(join(dir, 'chunk-' + name + '.js'), 'module ' + name)
    await writeFile(join(dir, 'a b.css'), 'body{}')
    await writeFile(join(dir, '.env'), 'should not be served')
  }
  await writeFile(join(from, 'gone.html'), 'old page')
  await writeFile(join(from, 'empty.txt'), '')
  await writeFile(join(root, 'outside.txt'), 'outside')
})

after(() => rm(root, { recursive: true, force: true }))

async function start(t, options) {
  const app = await createDeployment({ from, to, ...options })
  t.after(() => app.close())
  return app
}

function raw(origin, path, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = request(origin, { path, headers }, res => {
      res.resume()
      res.on('end', () => resolve(res.statusCode))
    })
    req.on('error', reject)
    req.end()
  })
}

for (const [scenario, before, after] of [
  ['replace', 'A', 'B'], ['retain', 'A', 'B'], ['before', 'A', 'A'], ['after', 'B', 'B']
]) {
  test(scenario + ' keeps one origin and switches exactly once', async t => {
    const app = await start(t, { scenario })
    const url = app.url
    assert.equal(await (await fetch(url)).text(), before)
    assert.equal(app.activeBuild, before)
    await app.swap()
    assert.equal(app.url, url)
    assert.equal(app.activeBuild, after)
    assert.equal(await (await fetch(url)).text(), after)
    assert.equal((await fetch(url + 'common.js')).headers.get('x-oldtab-build'), after)
    await assert.rejects(app.swap(), /Already swapped/)
    assert.deepEqual(app.report().events.map(e => e.type), ['request', 'swap', 'request', 'request'])
    assert.equal(app.report().swapped, true)
  })
}

test('reports only genuine removed files, strips query strings and returns isolated snapshots', async t => {
  const app = await start(t)
  await fetch(app.url + 'typo.js?token=secret-value')
  await app.swap()
  for (let i = 0; i < 2; i++) {
    const res = await fetch(app.url + 'chunk-A.js?key=secret-value')
    assert.equal(res.status, 404)
    assert.equal(res.headers.get('cache-control'), 'no-store')
  }
  assert.equal((await fetch(app.url + 'typo.js')).status, 404)
  const snapshot = app.report()
  assert.deepEqual(snapshot.removed, ['/chunk-A.js'])
  assert.deepEqual(snapshot.missing, ['/typo.js'])
  assert.equal(snapshot.events[2].phase, 'after')
  assert.doesNotMatch(JSON.stringify(snapshot), /secret-value|token=|key=/)
  snapshot.events[0].path = 'changed'
  snapshot.removed.length = 0
  assert.equal(app.report().events[0].path, '/typo.js')
  assert.equal(app.report().removed.length, 1)
})

test('retention can recover an old subresource but never an old page', async t => {
  const app = await start(t, { scenario: 'retain' })
  await app.swap()
  const file = await fetch(app.url + 'chunk-A.js')
  assert.equal(await file.text(), 'module A')
  assert.equal(file.headers.get('x-oldtab-build'), 'A')
  assert.equal(await (await fetch(app.url + 'common.js')).text(), 'common B')
  assert.equal((await fetch(app.url + 'gone.html')).status, 404)
  assert.equal(await raw(app.origin, '/chunk-A.js', { 'Sec-Fetch-Dest': 'document' }), 404)
  assert.deepEqual(app.report().retained, ['/chunk-A.js'])
  assert.deepEqual(app.report().removed, [])
})

test('after baseline never calls a missing path a removed asset', async t => {
  const app = await start(t, { scenario: 'after' })
  await app.swap()
  await fetch(app.url + 'chunk-A.js')
  assert.deepEqual(app.report().missing, ['/chunk-A.js'])
  assert.deepEqual(app.report().removed, [])
})

test('HTML stays uncached, while non-HTML caching is opt-in and HEAD has no body', async t => {
  const app = await start(t, { assetMaxAge: 300 })
  const index = await fetch(app.url)
  assert.equal(index.headers.get('cache-control'), 'no-store')
  const js = await fetch(app.url + 'common.js', { method: 'HEAD' })
  assert.equal(js.headers.get('cache-control'), 'public, max-age=300')
  assert.equal(js.headers.get('content-length'), '8')
  assert.match(js.headers.get('content-type'), /^text\/javascript/)
  assert.equal(await js.text(), '')
  assert.equal(await (await fetch(app.url + 'empty.txt')).text(), '')
  const css = await fetch(app.url + 'a%20b.css')
  assert.match(css.headers.get('content-type'), /^text\/css/)
  assert.equal(await css.text(), 'body{}')
})

test('SPA fallback applies only to document navigations within the base path', async t => {
  const app = await start(t, { basePath: '/app', spa: true })
  assert.equal(app.url, app.origin + '/app/')
  assert.equal((await fetch(app.origin + '/app', { redirect: 'manual' })).status, 308)
  assert.equal((await fetch(app.origin + '/')).status, 404)
  assert.equal(await (await fetch(app.url + 'docs/')).text(), 'Docs A')
  const nav = { headers: { Accept: 'text/html' } }
  assert.equal(await (await fetch(app.url + 'orders/42', nav)).text(), 'A')
  assert.equal((await fetch(app.url + 'orders/42')).status, 404)
  assert.equal((await fetch(app.url + 'missing.js', nav)).status, 404)
  await app.swap()
  assert.equal(await (await fetch(app.url + 'deep/new', nav)).text(), 'B')
  assert.equal((await fetch(app.url + 'chunk-A.js')).status, 404)
  assert.deepEqual(app.report().removed, ['/app/chunk-A.js'])
})

test('read-only loopback origin rejects unsafe paths, hidden files and unexpected hosts', async t => {
  const app = await start(t)
  assert.match(app.origin, /^http:\/\/127\.0\.0\.1:\d+$/)
  for (const path of ['/../outside.txt', '/%2e%2e/outside.txt', '/.env', '/%2eenv', '/a%5Cb',
    '/x%00y', '/bad%escape', '/c%3A/test', '/a//b', '/foo/./bar', '/NUL.js']) {
    assert.equal(await raw(app.origin, path), 400, path)
  }
  assert.equal(await raw(app.origin, '/', { Host: 'wrong.local' }), 403)
  const res = await fetch(app.url + 'index.html', { method: 'POST', body: 'not recorded' })
  assert.equal(res.status, 405)
  assert.equal(res.headers.get('allow'), 'GET, HEAD')
  assert.equal(app.report().events.length, 0)
})

test('does not follow a directory link outside the build', async t => {
  const other = await mkdtemp(join(root, 'other-'))
  await writeFile(join(other, 'hidden.txt'), 'outside')
  await symlink(other, join(from, 'linked'), process.platform === 'win32' ? 'junction' : 'dir')
  const app = await start(t)
  assert.equal((await fetch(app.url + 'linked/hidden.txt')).status, 404)
})

test('concurrent deployments are isolated and cleanup releases their ports', async t => {
  const [one, two] = await Promise.all([start(t), start(t)])
  assert.notEqual(one.origin, two.origin)
  await one.swap()
  assert.equal(await (await fetch(one.url)).text(), 'B')
  assert.equal(await (await fetch(two.url)).text(), 'A')
  const port = Number(new URL(one.url).port)
  await assert.rejects(createDeployment({ from, to, port }), { code: 'EADDRINUSE' })
  await Promise.all([one.close(), one.close()])
  await assert.rejects(one.swap(), /closed/)
  const reused = await start(t, { port })
  assert.equal(reused.origin, one.origin)
})

test('bad options fail before serving files', async () => {
  await assert.rejects(createDeployment(), /from/)
  for (const [overrides, pattern] of [
    [{ to: root }, /index.html in to/],
    [{ from: ' ' }, /from/],
    [{ scenario: 'oops' }, /scenario/],
    [{ basePath: '/%2e%2e' }, /basePath/],
    [{ basePath: 'docs/' }, /basePath/],
    [{ spa: 'yes' }, /spa/],
    [{ assetMaxAge: -1 }, /assetMaxAge/],
    [{ port: 100000 }, /port/]
  ]) {
    await assert.rejects(createDeployment({ from, to, ...overrides }), pattern)
  }
})
