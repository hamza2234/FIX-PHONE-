const http = require('http')
const fs = require('fs')
const path = require('path')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.pdf': 'application/pdf',
  '.wasm': 'application/wasm',
}

/*
 * بناء الويب يُصدَّر بـ experiments.baseUrl=/static، فكل الأصول في index.html
 * تُطلب من /static/... مع أن الملفات نفسها في جذر الحزمة. نزيل البادئة هنا
 * بدل إعادة بناء الحزمة بمسار مختلف.
 */
const BASE_PATH = '/static'

function handler(rootDir) {
  const root = path.resolve(rootDir)
  return (req, res) => {
    let urlPath = decodeURIComponent((req.url || '/').split('?')[0])
    if (urlPath === BASE_PATH) {
      res.writeHead(301, {Location: BASE_PATH + '/'}).end()
      return
    }
    if (urlPath.startsWith(BASE_PATH + '/')) {
      urlPath = urlPath.slice(BASE_PATH.length)
    }
    let file = path.join(root, urlPath)
    if (!file.startsWith(root)) {
      res.writeHead(403).end()
      return
    }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      file = path.join(root, 'index.html')
    }
    const ext = path.extname(file).toLowerCase()
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control':
        ext === '.html' ? 'no-store' : 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    })
    fs.createReadStream(file).pipe(res)
  }
}

function listen(root, port) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(handler(root))
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => resolve(server))
  })
}

module.exports = {listen}
