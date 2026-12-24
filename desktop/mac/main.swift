import Cocoa
import WebKit
import ServiceManagement
import Carbon.HIToolbox

final class AppDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate, NSWindowDelegate {
    var window: NSWindow!
    var webView: WKWebView!
    var dragTimer: Timer?
    var dragStartMouse = NSPoint.zero
    var dragStartOrigin = NSPoint.zero
    var resizeTimer: Timer?
    var resizeStartMouse = NSPoint.zero
    var resizeStartFrame = NSRect.zero
    var statusItem: NSStatusItem!
    var watcher: DispatchSourceFileSystemObject?
    var watchPath: String?
    var writing = false
    var seeded = false
    var migratedReload = false
    var hotKeyRef: EventHotKeyRef?
    let dataDir: URL = {
        let root = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        let dir = root.appendingPathComponent("Daymark", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }()

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.regular)
        buildMenu()
        buildWindow()
        buildTray()
        registerHotKey()
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        showWindow()
        return true
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        return false
    }

    func buildMenu() {
        let menu = NSMenu()
        let appItem = NSMenuItem()
        menu.addItem(appItem)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "Show Daymark", action: #selector(showWindow), keyEquivalent: "")
        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(withTitle: "Quit Daymark", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        NSApp.mainMenu = menu
    }

    func buildWindow() {
        let bounds = loadBounds()
        window = NSWindow(
            contentRect: bounds,
            styleMask: [.borderless, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = "Daymark"
        window.isOpaque = false
        window.backgroundColor = .clear
        window.hasShadow = false
        window.level = .floating
        window.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        window.minSize = NSSize(width: 300, height: 480)
        window.maxSize = NSSize(width: 720, height: 980)
        window.delegate = self
        window.isMovableByWindowBackground = false

        let config = WKWebViewConfiguration()
        config.userContentController.add(self, name: "daymark")
        webView = WKWebView(frame: window.contentView!.bounds, configuration: config)
        webView.autoresizingMask = [.width, .height]
        webView.navigationDelegate = self
        webView.setValue(false, forKey: "drawsBackground")
        if #available(macOS 12.0, *) {
            webView.underPageBackgroundColor = NSColor(calibratedRed: 230/255, green: 224/255, blue: 212/255, alpha: 1)
        }

        let host = NSView(frame: window.contentView!.bounds)
        host.wantsLayer = true
        host.layer?.cornerRadius = 44
        host.layer?.masksToBounds = true
        host.layer?.backgroundColor = NSColor(calibratedRed: 230/255, green: 224/255, blue: 212/255, alpha: 1).cgColor
        host.autoresizingMask = [.width, .height]
        webView.frame = host.bounds
        host.addSubview(webView)
        window.contentView = host

        seedStorage()
        let appDir = Bundle.main.resourceURL!.appendingPathComponent("app", isDirectory: true)
        let index = appDir.appendingPathComponent("index.html")
        webView.loadFileURL(index, allowingReadAccessTo: appDir)
        window.makeKeyAndOrderFront(nil)
    }

    func buildTray() {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        if let button = statusItem.button {
            if let image = NSImage(contentsOf: Bundle.main.resourceURL!.appendingPathComponent("app/icon-512.png")) {
                image.size = NSSize(width: 18, height: 18)
                button.image = image
            } else {
                button.title = "Daymark"
            }
            button.toolTip = "Daymark"
        }
        let menu = NSMenu()
        menu.addItem(withTitle: "Show Daymark", action: #selector(showWindow), keyEquivalent: "")
        menu.addItem(NSMenuItem.separator())
        menu.addItem(withTitle: "Quit", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "")
        statusItem.menu = menu
    }

    func registerHotKey() {
        var hotKeyID = EventHotKeyID(signature: OSType(0x444D524B), id: 1)
        RegisterEventHotKey(UInt32(kVK_ANSI_D), UInt32(cmdKey | optionKey), hotKeyID, GetApplicationEventTarget(), 0, &hotKeyRef)
        var spec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        InstallEventHandler(GetApplicationEventTarget(), { (_, _, userData) -> OSStatus in
            let delegate = Unmanaged<AppDelegate>.fromOpaque(userData!).takeUnretainedValue()
            delegate.showWindow()
            delegate.emit(["event": "focus-add"])
            return noErr
        }, 1, &spec, Unmanaged.passUnretained(self).toOpaque(), nil)
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let text = message.body as? String,
              let data = text.data(using: .utf8),
              let payload = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let method = payload["method"] as? String else { return }
        let id = payload["id"] as? Int ?? 0
        let args = payload["args"] as? [Any] ?? []
        do {
            let result = try handle(method, args: args)
            reply(id: id, result: result, error: nil)
        } catch {
            reply(id: id, result: nil, error: error.localizedDescription)
        }
    }

    func seedStorage() {
        let migrate = dataDir.appendingPathComponent("migrate.json")
        guard FileManager.default.fileExists(atPath: migrate.path),
              let payload = try? String(contentsOf: migrate, encoding: .utf8) else { return }
        let source = "try{var cur=null;try{cur=JSON.parse(localStorage.getItem('daymark.v1')||'null')}catch(e){} if(!cur||!cur.tasks||!cur.tasks.length)localStorage.setItem('daymark.v1',\(jsString(payload)));}catch(e){}"
        let script = WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        webView.configuration.userContentController.addUserScript(script)
        seeded = true
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        let migrate = dataDir.appendingPathComponent("migrate.json")
        guard FileManager.default.fileExists(atPath: migrate.path) else { return }
        webView.evaluateJavaScript("(function(){try{var cur=JSON.parse(localStorage.getItem('daymark.v1')||'null');return cur&&cur.tasks?cur.tasks.length:0}catch(e){return 0}})()") { value, _ in
            let count = (value as? Int) ?? (value as? NSNumber)?.intValue ?? 0
            if count == 0, let payload = try? String(contentsOf: migrate, encoding: .utf8) {
                let script = "localStorage.setItem('daymark.v1', \(self.jsString(payload)));"
                webView.evaluateJavaScript(script) { _, _ in
                    if !self.migratedReload {
                        self.migratedReload = true
                        webView.reload()
                    }
                }
                return
            }
            let done = self.dataDir.appendingPathComponent("migrate.done.json")
            try? FileManager.default.removeItem(at: done)
            try? FileManager.default.moveItem(at: migrate, to: done)
        }
    }

    func handle(_ method: String, args: [Any]) throws -> Any? {
        switch method {
        case "window:minimize":
            window.miniaturize(nil)
        case "window:hide":
            window.orderOut(nil)
        case "app:quit":
            NSApp.terminate(nil)
        case "window:drag":
            beginDrag()
        case "window:on-top":
            window.level = flag(args, 0) ? .floating : .normal
        case "window:spaces":
            if flag(args, 0) {
                window.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
            } else {
                window.collectionBehavior = [.fullScreenAuxiliary]
            }
        case "window:opacity":
            let value = number(args, 0, 1)
            window.alphaValue = CGFloat(min(1, max(0.8, value)))
        case "window:background":
            let color = text(args, 0)
            let paper = color == "#141311"
                ? NSColor(calibratedRed: 20/255, green: 19/255, blue: 17/255, alpha: 1)
                : NSColor(calibratedRed: 230/255, green: 224/255, blue: 212/255, alpha: 1)
            window.contentView?.layer?.backgroundColor = paper.cgColor
        case "window:get-size":
            return ["width": Int(window.frame.width), "height": Int(window.frame.height)]
        case "window:set-size":
            let next = clamp(Int(number(args, 0, Double(window.frame.width))), Int(number(args, 1, Double(window.frame.height))))
            applySize(width: next.0, height: next.1)
            return ["width": next.0, "height": next.1]
        case "window:resize":
            beginResize()
        case "app:login":
            setLogin(flag(args, 0))
        case "tray:text":
            statusItem.button?.toolTip = text(args, 0).isEmpty ? "Daymark" : text(args, 0)
        case "sync:choose":
            return choose(text(args, 0))
        case "sync:read":
            return readSync(text(args, 0))
        case "sync:write":
            try writeSync(text(args, 0), contents: text(args, 1))
            return true
        case "sync:watch":
            return watch(text(args, 0))
        case "sync:unwatch":
            stopWatch()
            return true
        case "notify":
            let payload = args.first as? [String: Any]
            notify(payload?["title"] as? String ?? "Daymark", payload?["body"] as? String ?? "")
        default:
            throw NSError(domain: "Daymark", code: 1, userInfo: [NSLocalizedDescriptionKey: "Unknown command"])
        }
        return nil
    }

    func reply(id: Int, result: Any?, error: String?) {
        var payload: [String: Any] = ["id": id]
        payload["result"] = result ?? NSNull()
        payload["error"] = error ?? NSNull()
        emit(payload)
    }

    func emit(_ payload: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: payload),
              let text = String(data: data, encoding: .utf8) else { return }
        webView.evaluateJavaScript("window.daymarkReceive(\(jsString(text)))", completionHandler: nil)
    }

    func jsString(_ value: String) -> String {
        let data = try! JSONSerialization.data(withJSONObject: value, options: .fragmentsAllowed)
        return String(data: data, encoding: .utf8) ?? "\"\""
    }

    func flag(_ args: [Any], _ index: Int) -> Bool {
        guard args.count > index else { return false }
        if let value = args[index] as? Bool { return value }
        return false
    }

    func number(_ args: [Any], _ index: Int, _ fallback: Double) -> Double {
        guard args.count > index else { return fallback }
        if let value = args[index] as? Double { return value }
        if let value = args[index] as? Int { return Double(value) }
        if let value = args[index] as? NSNumber { return value.doubleValue }
        return fallback
    }

    func text(_ args: [Any], _ index: Int) -> String {
        guard args.count > index else { return "" }
        return args[index] as? String ?? ""
    }

    func choose(_ mode: String) -> String? {
        if mode == "open" {
            let panel = NSOpenPanel()
            panel.title = "Open a Daymark file"
            panel.allowedFileTypes = ["json"]
            panel.allowsMultipleSelection = false
            return panel.runModal() == .OK ? panel.url?.path : nil
        }
        let panel = NSSavePanel()
        panel.title = "Create a Daymark file"
        panel.allowedFileTypes = ["json"]
        panel.nameFieldStringValue = "daymark.json"
        return panel.runModal() == .OK ? panel.url?.path : nil
    }

    func safeJson(_ filePath: String) -> String? {
        if filePath.isEmpty || filePath.count > 1024 { return nil }
        let resolved = URL(fileURLWithPath: filePath).standardizedFileURL.path
        if !resolved.lowercased().hasSuffix(".json") { return nil }
        return resolved
    }

    func readSync(_ filePath: String) -> String? {
        guard let target = safeJson(filePath), FileManager.default.fileExists(atPath: target) else { return nil }
        return try? String(contentsOfFile: target, encoding: .utf8)
    }

    func writeSync(_ filePath: String, contents: String) throws {
        guard let target = safeJson(filePath) else {
            throw NSError(domain: "Daymark", code: 2, userInfo: [NSLocalizedDescriptionKey: "Bad sync file"])
        }
        writing = true
        let url = URL(fileURLWithPath: target)
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        let tmp = target + ".tmp"
        try contents.write(toFile: tmp, atomically: true, encoding: .utf8)
        if FileManager.default.fileExists(atPath: target) {
            try FileManager.default.removeItem(atPath: target)
        }
        try FileManager.default.moveItem(atPath: tmp, toPath: target)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { self.writing = false }
    }

    func watch(_ filePath: String) -> Bool {
        stopWatch()
        guard let target = safeJson(filePath) else { return false }
        watchPath = target
        let dir = URL(fileURLWithPath: target).deletingLastPathComponent().path
        let fd = open(dir, O_EVTONLY)
        if fd < 0 { return false }
        let source = DispatchSource.makeFileSystemObjectSource(fileDescriptor: fd, eventMask: [.write, .rename, .delete], queue: .main)
        source.setEventHandler { [weak self] in
            guard let self = self, !self.writing, let path = self.watchPath,
                  let contents = try? String(contentsOfFile: path, encoding: .utf8) else { return }
            self.emit(["event": "sync", "text": contents])
        }
        source.setCancelHandler { close(fd) }
        source.resume()
        watcher = source
        return true
    }

    func stopWatch() {
        watcher?.cancel()
        watcher = nil
    }

    func setLogin(_ enabled: Bool) {
        if #available(macOS 13.0, *) {
            do {
                if enabled { try SMAppService.mainApp.register() }
                else { try SMAppService.mainApp.unregister() }
            } catch { }
        }
    }

    func notify(_ title: String, _ body: String) {
        let note = NSUserNotification()
        note.title = title
        note.informativeText = body
        NSUserNotificationCenter.default.deliver(note)
    }

    @objc func showWindow() {
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    func windowDidMove(_ notification: Notification) { saveBounds() }
    func windowDidResize(_ notification: Notification) { saveBounds() }
    func windowShouldClose(_ sender: NSWindow) -> Bool {
        window.orderOut(nil)
        return false
    }

    func numberValue(_ value: Any?) -> Double? {
        if let number = value as? Double { return number }
        if let number = value as? Int { return Double(number) }
        if let number = value as? NSNumber { return number.doubleValue }
        return nil
    }

    func applySize(width: Int, height: Int) {
        var frame = window.frame
        let top = frame.origin.y + frame.size.height
        frame.size = NSSize(width: width, height: height)
        frame.origin.y = top - frame.size.height
        window.setFrame(frame, display: true)
    }

    func beginDrag() {
        endDrag()
        dragStartMouse = NSEvent.mouseLocation
        dragStartOrigin = window.frame.origin
        dragTimer = Timer.scheduledTimer(withTimeInterval: 0.016, repeats: true) { [weak self] _ in
            guard let self = self else { return }
            if NSEvent.pressedMouseButtons & 1 == 0 {
                self.endDrag()
                self.saveBounds()
                return
            }
            let now = NSEvent.mouseLocation
            var frame = self.window.frame
            frame.origin.x = self.dragStartOrigin.x + (now.x - self.dragStartMouse.x)
            frame.origin.y = self.dragStartOrigin.y + (now.y - self.dragStartMouse.y)
            self.window.setFrame(frame, display: true)
        }
        if let dragTimer = dragTimer {
            RunLoop.main.add(dragTimer, forMode: .common)
        }
    }

    func endDrag() {
        dragTimer?.invalidate()
        dragTimer = nil
    }

    func beginResize() {
        endResize()
        resizeStartMouse = NSEvent.mouseLocation
        resizeStartFrame = window.frame
        resizeTimer = Timer.scheduledTimer(withTimeInterval: 0.016, repeats: true) { [weak self] _ in
            guard let self = self else { return }
            if NSEvent.pressedMouseButtons & 1 == 0 {
                self.endResize()
                self.saveBounds()
                return
            }
            self.updateResize()
        }
        if let resizeTimer = resizeTimer {
            RunLoop.main.add(resizeTimer, forMode: .common)
        }
    }

    func updateResize() {
        let now = NSEvent.mouseLocation
        let next = clamp(
            Int(resizeStartFrame.width + (now.x - resizeStartMouse.x)),
            Int(resizeStartFrame.height - (now.y - resizeStartMouse.y))
        )
        var frame = resizeStartFrame
        let top = resizeStartFrame.origin.y + resizeStartFrame.size.height
        frame.size = NSSize(width: next.0, height: next.1)
        frame.origin.y = top - frame.size.height
        window.setFrame(frame, display: true)
    }

    func endResize() {
        resizeTimer?.invalidate()
        resizeTimer = nil
    }

    func clamp(_ width: Int, _ height: Int) -> (Int, Int) {
        let area = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1280, height: 800)
        let nextWidth = min(720, max(300, width), Int(area.width) - 16)
        let nextHeight = min(980, max(480, height), Int(area.height) - 16)
        return (nextWidth, nextHeight)
    }

    func loadBounds() -> NSRect {
        let area = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1280, height: 800)
        let width: CGFloat = 360
        let height = min(680, max(520, area.height - 48))
        let fallback = NSRect(x: area.maxX - width - 20, y: area.maxY - height - 20, width: width, height: height)
        let file = dataDir.appendingPathComponent("bounds.json")
        guard let data = try? Data(contentsOf: file),
              let saved = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let x = numberValue(saved["x"]),
              let y = numberValue(saved["y"]),
              let w = numberValue(saved["width"]),
              let h = numberValue(saved["height"]) else {
            return fallback
        }
        let size = clamp(Int(w), Int(h))
        return NSRect(x: x, y: y, width: CGFloat(size.0), height: CGFloat(size.1))
    }

    func saveBounds() {
        let frame = window.frame
        let saved: [String: Any] = [
            "x": frame.origin.x,
            "y": frame.origin.y,
            "width": frame.size.width,
            "height": frame.size.height
        ]
        if let data = try? JSONSerialization.data(withJSONObject: saved) {
            try? data.write(to: dataDir.appendingPathComponent("bounds.json"))
        }
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.run()
