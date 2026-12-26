'use strict'
const { createReadStream } = require('node:fs')
const { lstat, realpath, stat } = require('node:fs/promises')
const { extname, join } = require('node:path')
const { pipeline } = require('node:stream/promises')

const types = new Map(Object.entries({
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json', '.map': 'application/json', '.xml': 'application/xml',
  '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.png': 'image/png',
  '.webp': 'image/webp', '.avif': 'image/avif', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.mp4': 'video/mp4',
  '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.pdf': 'application/pdf'
}))

function parsePath(raw) {
  if (typeof raw !== 'string' || !raw.startsWith('/')) return null
  let path
  try { path = decodeURIComponent(raw.split(/[?#]/, 1)[0]) } catch { return null }
  if (/[\\:\x00-\x1f\x7f]/.test(path) || path.includes('//')) return null
  for (const part of path.split('/')) {
    // Keep hidden files, traversal, Windows device names and aliases out of the served tree.
    if (part.startsWith('.') || /[. ]$/.test(part) ||
        /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i.test(part)) return null
  }
  return path
}

function basePath(input) {
  if (parsePath(input) !== input || !/^\/[a-zA-Z0-9._~/-]*$/.test(input)) {
    throw new TypeError('basePath must be an absolute URL path such as /app/')
  }
  return input.endsWith('/') ? input : input + '/'
}

// Walk each component instead of following symbolic links out of a build directory.
async function lookup(root, relative) {
  let path = root
  const nodes = relative.split('/').filter(Boolean)
  if (!nodes.length || relative.endsWith('/')) nodes.push('index.html')
  try {
    for (let index = 0; index < nodes.length; index++) {
      path = join(path, nodes[index])
      const info = await lstat(path)
      if (info.isSymbolicLink()) return null
      if (index < nodes.length - 1) {
        if (!info.isDirectory()) return null
        continue
      }
      if (info.isDirectory()) {
        if (nodes[index] === 'index.html') return null
        nodes.push('index.html')
        continue
      }
      if (!info.isFile()) return null
      const extension = extname(path).toLowerCase()
      return {
        path,
        size: info.size,
        html: extension === '.html' || extension === '.htm',
        type: types.get(extension) ?? 'application/octet-stream'
      }
    }
  } catch (error) {
    if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error
  }
  return null
}

async function readBuild(dir, key) {
  if (typeof dir !== 'string' || !dir.trim()) throw new TypeError(key + ' must be a build directory')
  try {
    const root = await realpath(dir)
    if (!(await stat(root)).isDirectory() || !(await lookup(root, 'index.html'))) throw new Error()
    return root
  } catch (cause) {
    throw new Error('OldTab needs a readable index.html in ' + key + ' (' + dir + ')', { cause })
  }
}

function reply(res, status, text) {
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  })
  res.end(text)
}

async function sendFile(req, res, file, source, maxAge) {
  res.writeHead(200, {
    'Content-Type': file.type,
    'Content-Length': file.size,
    'Cache-Control': !file.html && maxAge > 0 ? 'public, max-age=' + maxAge : 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-OldTab-Build': source
  })
  if (req.method === 'HEAD' || !file.size) return res.end()
  await pipeline(createReadStream(file.path), res)
}

async function listen(server, port) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new RangeError('port must be an integer between 0 and 65535')
  }
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject)
      resolve()
    })
  })
  return 'http://127.0.0.1:' + server.address().port
}

function stop(server) {
  return new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve())
    server.closeAllConnections()
  })
}

exports.parsePath = parsePath
exports.basePath = basePath
exports.lookup = lookup
exports.readBuild = readBuild
exports.reply = reply
exports.sendFile = sendFile
exports.listen = listen
exports.stop = stop
