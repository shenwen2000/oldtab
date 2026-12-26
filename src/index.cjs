'use strict'
const { createServer } = require('node:http')
const { extname } = require('node:path')
const { basePath, listen, lookup, parsePath, readBuild, reply, sendFile, stop } = require('./static.cjs')

const scenarios = ['before', 'after', 'replace', 'retain']

/** Start one isolated local deployment. Both directories must stay unchanged until close(). */
async function createDeployment(options = {}) {
  const { from, to, scenario = 'replace', spa = false, port = 0, assetMaxAge = 0 } = options
  if (!scenarios.includes(scenario)) throw new TypeError('scenario must be ' + scenarios.join(', '))
  if (typeof spa !== 'boolean') throw new TypeError('spa must be a boolean')
  if (!Number.isSafeInteger(assetMaxAge) || assetMaxAge < 0) {
    throw new RangeError('assetMaxAge must be a non-negative integer in seconds')
  }
  const prefix = basePath(options.basePath ?? '/')
  const [A, B] = await Promise.all([readBuild(from, 'from'), readBuild(to, 'to')])
  const builds = { A, B }
  const started = performance.now()
  const events = []
  const elapsed = () => Math.round(performance.now() - started)
  let current = scenario === 'after' ? 'B' : 'A'
  let swapped = false
  let closing

  async function handle(req, res) {
    if (req.headers.host !== serverHost) return reply(res, 403, 'Unexpected host')
    if (req.method !== 'HEAD' && req.method !== 'GET') {
      res.setHeader('Allow', 'GET, HEAD')
      return reply(res, 405, 'Read-only static build')
    }
    const path = parsePath(req.url)
    if (path === null) return reply(res, 400, 'Invalid path')
    if (prefix !== '/' && path === prefix.slice(0, -1)) {
      res.writeHead(308, { Location: prefix, 'Cache-Control': 'no-store' })
      return res.end()
    }
    if (!path.startsWith(prefix)) return reply(res, 404, 'Outside the configured basePath')

    // Capture the release before any filesystem await. In-flight requests finish on that release.
    const build = current
    const document = ['document', 'iframe'].includes(req.headers['sec-fetch-dest']) ||
      (!req.headers['sec-fetch-dest'] && !!req.headers.accept?.includes('text/html'))
    const relative = path.slice(prefix.length)
    const event = {
      type: 'request', atMs: elapsed(), method: req.method, path, build, document,
      phase: swapped ? 'after' : 'before', status: null, source: null, outcome: 'pending'
    }
    events.push(event)
    try {
      let file = await lookup(builds[build], relative)
      let source = build
      let outcome = 'served'
      if (!file && spa && document && !extname(relative)) {
        file = await lookup(builds[build], 'index.html')
        outcome = 'spa'
      }
      if (!file && event.phase === 'after' && build === 'B' && scenario !== 'after' && !document) {
        const previous = await lookup(A, relative)
        if (previous && !previous.html) {
          if (scenario === 'retain') {
            file = previous
            source = 'A'
            outcome = 'retained'
          } else {
            outcome = 'removed'
          }
        }
      }
      if (!file) {
        event.status = 404
        event.outcome = outcome === 'removed' ? outcome : 'missing'
        return reply(res, 404, 'File not found')
      }
      Object.assign(event, { status: 200, source, outcome })
      await sendFile(req, res, file, source, assetMaxAge)
    } catch (error) {
      if (req.aborted || error.code === 'ERR_STREAM_PREMATURE_CLOSE') {
        event.outcome = 'aborted'
        return
      }
      event.status = res.headersSent ? event.status : 500
      event.outcome = 'error'
      if (!res.headersSent) return reply(res, 500, 'Unable to serve file')
      res.destroy()
    }
  }

  const server = createServer((request, response) => {
    handle(request, response).catch(() => response.destroy())
  })
  const origin = await listen(server, port)
  const serverHost = new URL(origin).host

  return {
    origin,
    url: origin + prefix,
    get activeBuild() { return current },
    async swap() {
      if (closing) throw new Error('Cannot swap a closed deployment')
      if (swapped) throw new Error('Already swapped. Start a new deployment for another run.')
      const previous = current
      swapped = true
      current = scenario === 'before' ? 'A' : 'B'
      events.push({ type: 'swap', atMs: elapsed(), from: previous, to: current })
    },
    report() {
      const unique = outcome => [...new Set(events.filter(e => e.outcome === outcome).map(e => e.path))]
      return {
        scenario, swapped, activeBuild: current,
        removed: unique('removed'), retained: unique('retained'), missing: unique('missing'),
        events: events.map(event => ({ ...event }))
      }
    },
    close() {
      closing ??= stop(server)
      return closing
    }
  }
}

exports.createDeployment = createDeployment
