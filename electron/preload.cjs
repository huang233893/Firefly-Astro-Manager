const { contextBridge, ipcRenderer } = require("electron");

/**
 * 暴露给前端的桌面能力（仅在 Electron 窗口里存在；浏览器访问时 window.desktop 为 undefined）
 */
contextBridge.exposeInMainWorld("desktop", {
  isDesktop: true,
  pickFolder: (options) => ipcRenderer.invoke("desktop:pick-folder", options || {}),
  openExternal: (url) => ipcRenderer.invoke("desktop:open-external", url),
  openPath: (target) => ipcRenderer.invoke("desktop:open-path", target),
  restart: () => ipcRenderer.invoke("desktop:restart"),
  appInfo: () => ipcRenderer.invoke("desktop:app-info"),
  getConfig: () => ipcRenderer.invoke("desktop:get-config"),
  setConfig: (patch) => ipcRenderer.invoke("desktop:set-config", patch || {}),
  setLocale: (localeSetting) => ipcRenderer.invoke("desktop:set-locale", localeSetting || "auto"),
  setWindowBackground: (color) => ipcRenderer.invoke("desktop:set-window-background", color),
  update: {
    getState: () => ipcRenderer.invoke("update:get-state"),
    check: () => ipcRenderer.invoke("update:check"),
    download: () => ipcRenderer.invoke("update:download"),
    install: () => ipcRenderer.invoke("update:install"),
    launchNew: () => ipcRenderer.invoke("update:launch-new"),
    openFolder: () => ipcRenderer.invoke("update:open-folder"),
    setConfig: (patch) => ipcRenderer.invoke("update:set-config", patch || {}),
    skip: (version) => ipcRenderer.invoke("update:skip", version),
    /** 订阅主进程推送的更新状态，返回取消订阅函数 */
    onState: (callback) => {
      const listener = (_event, state) => callback(state);
      ipcRenderer.on("update:state", listener);
      return () => ipcRenderer.removeListener("update:state", listener);
    },
  },
});
