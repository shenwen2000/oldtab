import { randomUUID } from 'node:crypto'
import { mkdtemp, mkdir, readFile, rmdir, unlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createDeployment } from '../src/index.cjs'
import { listen, lookup, reply, sendFile, stop } from '../src/static.cjs'

const here = fileURLToPath(new URL('./', import.meta.url))

// Materialize the two tiny releases in a private temp directory. The browser loads them
// through precisely the same deployment server that an application under test uses.
export async function sampleBuilds() {
  const [html, js, css] = await Promise.all(['editor.html', 'editor.js', 'editor.css']
    .map(file => readFile(join(here, file), 'utf8')))
  const folder = await mkdtemp(join(tmpdir(), 'oldtab-'))
  const paths = []
  const directories = [folder]
  const close = async () => {
    for (const file of paths) await unlink(file)
    for (const dir of directories.toReversed()) await rmdir(dir)
  }
  try {
    for (const release of ['A', 'B']) {
      const dir = join(folder, release)
      await mkdir(dir)
      directories.push(dir)
      const contents = {
        'index.html': html.replaceAll('__RELEASE__', release),
        'editor.js': js,
        'editor.css': css,
        ['preview-' + release + '.js']: "export const version = '" + release + "'"
      }
      for (const [name, content] of Object.entries(contents)) {
        const file = join(dir, name)
        await writeFile(file, content, { flag: 'wx' })
        paths.push(file)
      }
    }
    return { from: join(folder, 'A'), to: join(folder, 'B'), close }
  } catch (error) {
    await close()
    throw error
  }
}

export async function startDemo({ port = 0 } = {}) {
  const builds = await sampleBuilds()
  const sessions = new Map()
  const running = new Set()
  const scripts = new Set(['/index.html', '/lab.js', '/lab.css', '/mark.svg'])
  const server = createServer((req, res) => {
    const task = handle(req, res)
      .catch(() => {
        if (!res.headersSent) reply(res, 500, 'Demo failed')
        else res.destroy()
      })
      .finally(() => running.delete(task))
    running.add(task)
  })
  let origin
  try {
    origin = await listen(server, port)
  } catch (error) {
    await builds.close()
    throw error
  }

  async function handle(req, res) {
    if (req.headers.host !== new URL(origin).host) return reply(res, 403, 'Unexpected host')
    const url = new URL(req.url, origin)
    const path = url.pathname === '/' ? '/index.html' : url.pathname
    if (req.method === 'GET' && scripts.has(path)) {
      res.setHeader('Content-Security-Policy',
        "default-src 'self'; frame-src http://127.0.0.1:*; frame-ancestors 'none'; base-uri 'none'")
      return sendFile(req, res, await lookup(here, path.slice(1)), 'demo', 0)
    }
    if (req.method !== 'POST' || req.headers.origin !== origin || req.headers['x-oldtab'] !== 'lab') {
      return reply(res, 403, 'Local demo controls only')
    }
    const respond = value => {
      res.writeHead(200, { 'Cache-Control': 'no-store', 'Content-Type': 'application/json' })
      res.end(JSON.stringify(value))
    }
    const id = req.headers['x-session']
    const previous = sessions.get(id)
    if (path === '/start') {
      if (previous) {
        sessions.delete(id)
        await previous.close()
      }
      const scenario = url.searchParams.get('mode') === 'retain' ? 'retain' : 'replace'
      const app = await createDeployment({ from: builds.from, to: builds.to, scenario })
      const token = randomUUID()
      sessions.set(token, app)
      // Bound resources even if tabs are closed without notifying the demo server.
      if (sessions.size > 12) {
        const [oldest, retired] = sessions.entries().next().value
        sessions.delete(oldest)
        await retired.close()
      }
      return respond({ id: token, url: app.url })
    }
    if (!previous) return reply(res, 404, 'Session ended. Restart the demo.')
    if (path === '/swap') {
      if (previous.activeBuild === 'A') await previous.swap()
    } else if (path !== '/report') return reply(res, 404, 'Unknown action')
    respond(previous.report())
  }

  let closing
  async function shutdown() {
    await stop(server)
    await Promise.allSettled(running)
    await Promise.all([...sessions.values()].map(app => app.close()))
    await builds.close()
  }
  return { url: origin + '/', close: () => closing ??= shutdown() }
}
