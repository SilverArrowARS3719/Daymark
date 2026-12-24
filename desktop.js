(function () {
  const host = window.chrome && window.chrome.webview
    ? "windows"
    : window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.daymark
      ? "mac"
      : "";
  if (!host) return;

  let nextId = 1;
  const pending = new Map();
  const listeners = { sync: [], focus: [] };
  const interactive = "button, input, textarea, select, a, .resize-grip, .task, .chip, #settings, #popover, .composer, .panel";
  let dragStart = null;

  function send(payload) {
    const text = JSON.stringify(payload);
    if (host === "windows") window.chrome.webview.postMessage(text);
    else window.webkit.messageHandlers.daymark.postMessage(text);
  }

  function receive(raw) {
    let message = raw;
    if (typeof raw === "string") {
      try { message = JSON.parse(raw); } catch (error) { return; }
    }
    if (!message || typeof message !== "object") return;
    if (message.event === "sync") {
      listeners.sync.forEach((callback) => callback(message.text || ""));
      return;
    }
    if (message.event === "focus-add") {
      listeners.focus.forEach((callback) => callback());
      return;
    }
    if (!message.id || !pending.has(message.id)) return;
    const waiter = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) waiter.reject(new Error(message.error));
    else waiter.resolve(message.result);
  }

  if (host === "windows") {
    window.chrome.webview.addEventListener("message", (event) => receive(event.data));
  } else {
    window.daymarkReceive = receive;
  }

  function call(method, args) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      send({ id, method, args: args || [] });
    });
  }

  window.daymark = {
    platform: host === "mac" ? "darwin" : "win32",
    minimize: () => { call("window:minimize"); },
    hide: () => { call("window:hide"); },
    quit: () => { call("app:quit"); },
    setAlwaysOnTop: (value) => call("window:on-top", [!!value]),
    setAllSpaces: (value) => call("window:spaces", [!!value]),
    setOpacity: (value) => call("window:opacity", [value]),
    setBackground: () => call("window:background"),
    getSize: () => call("window:get-size"),
    setSize: (width, height) => call("window:set-size", [width, height]),
    resize: () => call("window:resize"),
    setOpenAtLogin: (value) => call("app:login", [!!value]),
    setTray: (text) => call("tray:text", [text]),
    chooseSync: (mode) => call("sync:choose", [mode]),
    readSync: (filePath) => call("sync:read", [filePath]),
    writeSync: (filePath, contents) => call("sync:write", [filePath, contents]),
    watchSync: (filePath) => call("sync:watch", [filePath]),
    clearWatch: () => call("sync:unwatch"),
    notify: (title, body) => call("notify", [{ title, body }]),
    onSync: (callback) => { listeners.sync.push(callback); },
    onFocusAdd: (callback) => { listeners.focus.push(callback); },
  };

  document.addEventListener("mousedown", (event) => {
    if (event.button !== 0) return;
    if (event.target.closest(interactive)) return;
    event.preventDefault();
    const selection = window.getSelection();
    if (selection) selection.removeAllRanges();
    dragStart = { x: event.screenX, y: event.screenY };
  });

  document.addEventListener("mousemove", (event) => {
    if (!dragStart || event.buttons !== 1) return;
    if (Math.hypot(event.screenX - dragStart.x, event.screenY - dragStart.y) < 3) return;
    dragStart = null;
    call("window:drag");
  });

  document.addEventListener("mouseup", () => { dragStart = null; });
  document.addEventListener("dragstart", (event) => event.preventDefault());
})();
