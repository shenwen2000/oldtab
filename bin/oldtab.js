#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { createInterface } from 'node:readline'
import { createDeployment } from '../src/index.cjs'
import { startDemo } from '../demo/server.js'

const help = `OldTab • test an open tab across a frontend deploy

  oldtab demo [--port 4173]
      Open the printed local URL to try four recovery strategies.
  oldtab serve <before> <after> [--retain] [--spa] [--base /app/] [--port 4173]
      Serve static build A. Press Enter once to switch to B on the same origin.

  --retain    Fall back to A for removed non-document assets
  --spa       Serve index.html on extensionless navigation routes
  --base      Mount both builds at a URL prefix. Default /
  --port      Local port on 127.0.0.1. Default random
  --help      Show this help

Both commands bind only to loopback. Stop with Ctrl+C.`

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      port: { type: 'string' },
      base: { type: 'string' },
      retain: { type: 'boolean' },
      spa: { type: 'boolean' }
    }
  })
  if (values.help || !positionals.length) return console.log(help)
  const [command, from, to] = positionals
  const port = values.port === undefined ? 0 : Number(values.port)
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid --port')

  let app
  let input
  if (command === 'demo') {
    if (positionals.length > 1 || values.retain || values.spa || values.base !== undefined) {
      throw new Error('Usage: oldtab demo [--port 4173]')
    }
    app = await startDemo({ port })
    console.log('OldTab demo  ' + app.url)
    console.log('Open this address in a browser. Press Ctrl+C to stop.')
  } else if (command === 'serve' && positionals.length === 3) {
    app = await createDeployment({
      from, to, port, spa: values.spa, basePath: values.base,
      scenario: values.retain ? 'retain' : 'replace'
    })
    console.log('Build A  ' + app.url)
    console.log('Open the page, then press Enter here to deploy B. Press Ctrl+C to stop.')
    input = createInterface({ input: process.stdin })
    input.on('line', async () => {
      if (app.activeBuild === 'A') {
        await app.swap()
        console.log('Build B  ' + app.url + '  •  Press Enter to list removed and retained paths.')
      } else {
        const { removed, retained, missing } = app.report()
        console.log(JSON.stringify({ removed, retained, missing }, null, 2))
      }
    })
  } else {
    throw new Error('Expected "demo" or "serve <before> <after>". See oldtab --help.')
  }

  let shuttingDown = false
  const shutdown = async () => {
    if (shuttingDown) return
    shuttingDown = true
    input?.close()
    await app.close()
  }
  process.once('SIGTERM', shutdown)
  process.once('SIGINT', shutdown)
  input?.once('SIGINT', shutdown)
  input?.once('close', shutdown)
}

main().catch(error => {
  console.error('OldTab: ' + error.message)
  process.exitCode = 1
})
