const {app, BrowserWindow, Menu, shell, session} = require('electron')
const http = require('http')
const fs = require('fs')
const path = require('path')

const WEB_ROOT = path.join(__dirname, 'web')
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

const FIXED_PORT = 47321

let server = null
let origin = ''

function handleRequest(req, res) {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0])
  let file = path.join(WEB_ROOT, urlPath)
  if (!file.startsWith(WEB_ROOT)) {
    res.writeHead(403).end()
    return
  }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    file = path.join(WEB_ROOT, 'index.html')
  }
  const ext = path.extname(file).toLowerCase()
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
  })
  fs.createReadStream(file).pipe(res)
}

function listen(port) {
  return new Promise((resolve, reject) => {
    const s = http.createServer(handleRequest)
    s.once('error', reject)
    s.listen(port, '127.0.0.1', () => resolve(s))
  })
}

async function serve() {
  let s
  try {
    s = await listen(FIXED_PORT)
  } catch {
    // المنفذ مشغول بتطبيق آخر: نرضى بمنفذ عشوائي ولو فقدنا الجلسة المحفوظة.
    s = await listen(0)
  }
  server = s
  origin = `http://127.0.0.1:${s.address().port}`
  return origin
}

function buildMenu(win) {
  const template = [
    {
      label: 'PhoneX',
      submenu: [
        {label: 'إعادة التحميل', role: 'reload'},
        {label: 'تكبير', role: 'zoomIn'},
        {label: 'تصغير', role: 'zoomOut'},
        {label: 'الحجم الأصلي', role: 'resetZoom'},
        {type: 'separator'},
        {label: 'ملء الشاشة', role: 'togglefullscreen'},
        {type: 'separator'},
        {label: 'خروج', role: 'quit'},
      ],
    },
    {
      label: 'تعديل',
      submenu: [
        {label: 'تراجع', role: 'undo'},
        {label: 'إعادة', role: 'redo'},
        {type: 'separator'},
        {label: 'قص', role: 'cut'},
        {label: 'نسخ', role: 'copy'},
        {label: 'لصق', role: 'paste'},
        {label: 'تحديد الكل', role: 'selectAll'},
      ],
    },
    {
      label: 'عرض',
      submenu: [
        {label: 'تكبير النافذة', click: () => win.maximize()},
        {label: 'أدوات المطوّر', role: 'toggleDevTools'},
      ],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
  return win
}

async function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 980,
    minHeight: 640,
    backgroundColor: '#0b0b12',
    show: false,
    autoHideMenuBar: false,
    title: 'PhoneX',
    icon: path.join(__dirname, 'build', 'icon.ico'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
      preload: path.join(__dirname, 'preload.js'),
    },
  })

  win.once('ready-to-show', () => win.show())
  buildMenu(win)

  // روابط خارجية تُفتح في متصفح النظام، لا داخل التطبيق.
  win.webContents.setWindowOpenHandler(({url}) => {
    if (/^https?:\/\//i.test(url) && !url.startsWith(origin)) shell.openExternal(url)
    return {action: 'deny'}
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(origin)) {
      event.preventDefault()
      if (/^https?:\/\//i.test(url)) shell.openExternal(url)
    }
  })

  await win.loadURL(origin)
  return win
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0]
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  app.whenReady().then(async () => {
    app.setAppUserModelId('com.xapphamza.phonex.desktop')
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => {
      cb(['media', 'notifications', 'clipboard-sanitized-write'].includes(permission))
    })
    await serve()
    await createWindow()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) void createWindow()
    })
  })

  app.on('window-all-closed', () => {
    if (server) server.close()
    app.quit()
  })
}
