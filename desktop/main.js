const {app, BrowserWindow, Menu, shell, session} = require('electron')
const path = require('path')
const {listen} = require('./server')

const WEB_ROOT = path.join(__dirname, 'web')
const FIXED_PORT = 47321

let server = null
let origin = ''

async function serve() {
  let s
  try {
    s = await listen(WEB_ROOT, FIXED_PORT)
  } catch {
    // المنفذ مشغول بتطبيق آخر: نرضى بمنفذ عشوائي ولو فقدنا الجلسة المحفوظة.
    s = await listen(WEB_ROOT, 0)
  }
  server = s
  /*
   * أصل ثابت هو مفتاح localStorage والجلسة؛ تغيّر رقم المنفذ في كل تشغيل
   * يعني خسارة تسجيل الدخول مع كل إعادة فتح.
   */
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
