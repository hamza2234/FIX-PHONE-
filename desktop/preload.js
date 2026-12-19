const {contextBridge} = require('electron')

contextBridge.exposeInMainWorld('phonexDesktop', {
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
  },
})
