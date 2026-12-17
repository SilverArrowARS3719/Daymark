const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("daymark", {
  platform: process.platform,
  minimize: () => ipcRenderer.send("window:minimize"),
  hide: () => ipcRenderer.send("window:hide"),
  quit: () => ipcRenderer.send("app:quit"),
  setAlwaysOnTop: (value) => ipcRenderer.invoke("window:on-top", value),
  setAllSpaces: (value) => ipcRenderer.invoke("window:spaces", value),
  setOpacity: (value) => ipcRenderer.invoke("window:opacity", value),
  setBackground: (color) => ipcRenderer.invoke("window:background", color),
  getSize: () => ipcRenderer.invoke("window:get-size"),
  setSize: (width, height) => ipcRenderer.invoke("window:set-size", width, height),
  setOpenAtLogin: (value) => ipcRenderer.invoke("app:login", value),
  setTray: (text) => ipcRenderer.invoke("tray:text", text),
  chooseSync: (mode) => ipcRenderer.invoke("sync:choose", mode),
  readSync: (filePath) => ipcRenderer.invoke("sync:read", filePath),
  writeSync: (filePath, contents) => ipcRenderer.invoke("sync:write", filePath, contents),
  watchSync: (filePath) => ipcRenderer.invoke("sync:watch", filePath),
  clearWatch: () => ipcRenderer.invoke("sync:unwatch"),
  notify: (title, body) => ipcRenderer.invoke("notify", { title, body }),
  onSync: (callback) => {
    ipcRenderer.on("sync:changed", (_event, contents) => callback(contents));
  },
  onFocusAdd: (callback) => {
    ipcRenderer.on("focus-add", () => callback());
  },
});
