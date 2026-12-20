const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  dialog,
  globalShortcut,
  nativeImage,
  Notification,
  screen,
} = require("electron");
const fs = require("fs");
const path = require("path");

let win = null;
let tray = null;
let watcher = null;
let writing = false;
let watchTimer = null;
let lastPushed = "";
let boundsTimer = null;

function boundsFile() {
  return path.join(app.getPath("userData"), "bounds.json");
}

function loadBounds() {
  try {
    const bounds = JSON.parse(fs.readFileSync(boundsFile(), "utf8"));
    if (!bounds || ![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite)) return null;
    const visible = screen.getAllDisplays().some((display) => {
      const area = display.workArea;
      const x = bounds.x + 24;
      const y = bounds.y + 16;
      return x >= area.x && x < area.x + area.width && y >= area.y && y < area.y + area.height;
    });
    return visible ? bounds : null;
  } catch (error) {
    return null;
  }
}

function defaultBounds() {
  const area = screen.getPrimaryDisplay().workArea;
  const width = 360;
  const height = Math.min(680, Math.max(520, area.height - 48));
  return {
    width,
    height,
    x: Math.round(area.x + area.width - width - 20),
    y: Math.round(area.y + 20),
  };
}

function saveBounds() {
  if (!win || win.isDestroyed()) return;
  clearTimeout(boundsTimer);
  boundsTimer = setTimeout(() => {
    if (!win || win.isDestroyed() || win.isMinimized() || !win.isVisible()) return;
    try {
      fs.mkdirSync(path.dirname(boundsFile()), { recursive: true });
      fs.writeFileSync(boundsFile(), JSON.stringify(win.getBounds()));
    } catch (error) {
      console.error(error);
    }
  }, 250);
}

function applyRoundedShape() {
  if (!win || win.isDestroyed() || process.platform !== "win32" || typeof win.setShape !== "function") return;
  const bounds = win.getBounds();
  const width = bounds.width;
  const height = bounds.height;
  const radius = Math.min(44, Math.floor(width / 2), Math.floor(height / 2));
  const rects = [{ x: 0, y: radius, width, height: height - radius * 2 }];
  for (let y = 0; y < radius; y += 1) {
    const dy = radius - y - 0.5;
    const dx = Math.ceil(radius - Math.sqrt(Math.max(0, radius * radius - dy * dy)));
    const rowWidth = Math.max(1, width - dx * 2);
    rects.push({ x: dx, y, width: rowWidth, height: 1 });
    rects.push({ x: dx, y: height - 1 - y, width: rowWidth, height: 1 });
  }
  win.setShape(rects);
}

function createWindow() {
  const bounds = loadBounds() || defaultBounds();
  win = new BrowserWindow({
    ...bounds,
    minWidth: 300,
    minHeight: 480,
    maxWidth: 720,
    maxHeight: 980,
    frame: false,
    transparent: true,
    thickFrame: false,
    resizable: true,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: false,
    hasShadow: false,
    roundedCorners: true,
    show: false,
    icon: path.join(__dirname, "..", "icon-512.png"),
    backgroundColor: "#00000000",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  win.setAlwaysOnTop(true, "floating");
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: false });
  win.loadFile(path.join(__dirname, "..", "index.html"));
  win.once("ready-to-show", () => {
    applyRoundedShape();
    win.show();
  });
  win.on("resize", () => {
    applyRoundedShape();
    saveBounds();
  });
  win.on("move", saveBounds);
  win.on("close", (event) => {
    if (!app.isQuitting) {
      event.preventDefault();
      win.hide();
    }
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event, url) => {
    if (url !== win.webContents.getURL()) event.preventDefault();
  });
}

function createTray() {
  const image = nativeImage.createFromPath(path.join(__dirname, "tray.png"));
  if (image.isEmpty()) return;
  tray = new Tray(image);
  tray.setToolTip("Daymark");
  const menu = Menu.buildFromTemplate([
    {
      label: "Show Daymark",
      click: () => showWindow(),
    },
    { type: "separator" },
    {
      label: "Quit",
      click: () => app.quit(),
    },
  ]);
  tray.setContextMenu(menu);
  tray.on("click", () => {
    if (!win) return;
    if (win.isVisible()) win.hide();
    else showWindow();
  });
}

function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function registerShortcut() {
  try {
    globalShortcut.register("CommandOrControl+Alt+D", () => {
      showWindow();
      if (win) win.webContents.send("focus-add");
    });
  } catch (error) {
    console.error(error);
  }
}

function safeJsonPath(filePath) {
  if (typeof filePath !== "string" || filePath.length > 1024) return null;
  const resolved = path.resolve(filePath);
  if (!resolved.toLowerCase().endsWith(".json")) return null;
  return resolved;
}

function stopWatch() {
  clearTimeout(watchTimer);
  if (watcher) {
    watcher.close();
    watcher = null;
  }
}

function startWatch(filePath) {
  stopWatch();
  const target = safeJsonPath(filePath);
  if (!target) return false;
  const dir = path.dirname(target);
  const base = path.basename(target);
  try {
    watcher = fs.watch(dir, { persistent: false }, (_event, filename) => {
      if (filename && filename !== base && filename !== base + ".tmp") return;
      clearTimeout(watchTimer);
      watchTimer = setTimeout(() => {
        if (writing || !win || win.isDestroyed()) return;
        try {
          const contents = fs.readFileSync(target, "utf8");
          if (contents === lastPushed) return;
          lastPushed = contents;
          win.webContents.send("sync:changed", contents);
        } catch (error) {
          console.error(error);
        }
      }, 250);
    });
  } catch (error) {
    console.error(error);
    return false;
  }
  return true;
}

ipcMain.on("window:minimize", () => win && win.minimize());
ipcMain.on("window:hide", () => win && win.hide());
ipcMain.on("app:quit", () => app.quit());

ipcMain.handle("window:on-top", (_event, value) => {
  if (win) win.setAlwaysOnTop(!!value, "floating");
});

ipcMain.handle("window:spaces", (_event, value) => {
  if (win) win.setVisibleOnAllWorkspaces(!!value, { visibleOnFullScreen: false });
});

ipcMain.handle("window:opacity", (_event, value) => {
  const number = Number(value);
  if (win && Number.isFinite(number)) win.setOpacity(Math.min(1, Math.max(0.8, number)));
});

ipcMain.handle("window:background", () => {
  if (win) win.setBackgroundColor("#00000000");
});

function clampWindowSize(width, height) {
  const bounds = win.getBounds();
  const area = screen.getDisplayMatching(bounds).workArea;
  const nextWidth = Math.min(720, Math.max(300, Math.round(width)), area.width - 16);
  const nextHeight = Math.min(980, Math.max(480, Math.round(height)), area.height - 16);
  let x = bounds.x;
  let y = bounds.y;
  if (x + nextWidth > area.x + area.width) x = area.x + area.width - nextWidth;
  if (y + nextHeight > area.y + area.height) y = area.y + area.height - nextHeight;
  if (x < area.x) x = area.x;
  if (y < area.y) y = area.y;
  return { x: Math.round(x), y: Math.round(y), width: nextWidth, height: nextHeight };
}

ipcMain.handle("window:get-size", () => {
  if (!win) return null;
  const bounds = win.getBounds();
  return { width: bounds.width, height: bounds.height };
});

ipcMain.handle("window:set-size", (_event, width, height) => {
  if (!win || !Number.isFinite(Number(width)) || !Number.isFinite(Number(height))) return null;
  const next = clampWindowSize(Number(width), Number(height));
  win.setBounds(next);
  return { width: next.width, height: next.height };
});

ipcMain.handle("app:login", (_event, value) => {
  app.setLoginItemSettings({ openAtLogin: !!value });
});

ipcMain.handle("tray:text", (_event, text) => {
  if (tray && typeof text === "string") tray.setToolTip(text.slice(0, 80));
});

ipcMain.handle("sync:choose", async (_event, mode) => {
  if (!win) return null;
  if (mode === "open") {
    const result = await dialog.showOpenDialog(win, {
      title: "Open a Daymark file",
      filters: [{ name: "Daymark", extensions: ["json"] }],
      properties: ["openFile"],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    return result.filePaths[0];
  }
  const result = await dialog.showSaveDialog(win, {
    title: "Create a Daymark file",
    defaultPath: path.join(app.getPath("documents"), "daymark.json"),
    filters: [{ name: "Daymark", extensions: ["json"] }],
  });
  if (result.canceled || !result.filePath) return null;
  return result.filePath;
});

ipcMain.handle("sync:read", async (_event, filePath) => {
  const target = safeJsonPath(filePath);
  if (!target || !fs.existsSync(target)) return null;
  return fs.readFileSync(target, "utf8");
});

ipcMain.handle("sync:write", async (_event, filePath, contents) => {
  const target = safeJsonPath(filePath);
  if (!target || typeof contents !== "string") throw new Error("Bad sync file");
  writing = true;
  lastPushed = contents;
  const tmp = target + ".tmp";
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(tmp, contents, "utf8");
  fs.renameSync(tmp, target);
  setTimeout(() => {
    writing = false;
  }, 500);
  return true;
});

ipcMain.handle("sync:watch", async (_event, filePath) => startWatch(filePath));
ipcMain.handle("sync:unwatch", async () => {
  stopWatch();
  return true;
});

ipcMain.handle("notify", (_event, payload) => {
  const title = payload && typeof payload.title === "string" ? payload.title.slice(0, 80) : "Daymark";
  const body = payload && typeof payload.body === "string" ? payload.body.slice(0, 180) : "";
  if (Notification.isSupported()) new Notification({ title, body }).show();
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => showWindow());
  app.on("before-quit", () => {
    app.isQuitting = true;
  });
  app.whenReady().then(() => {
    if (process.platform !== "darwin") Menu.setApplicationMenu(null);
    app.setAppUserModelId("com.daymark.widget");
    createWindow();
    createTray();
    registerShortcut();
    app.on("activate", () => {
      if (!win) createWindow();
      else showWindow();
    });
  });
  app.on("will-quit", () => {
    globalShortcut.unregisterAll();
    stopWatch();
  });
}
